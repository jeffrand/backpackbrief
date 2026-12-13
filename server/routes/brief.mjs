import { Router } from 'express';
import { createId, requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { generateActionBrief } from '../lib/briefGenerator.mjs';
import {
  deliverEmailPayload,
  deliverSmsPayload,
  getDeliveryProviderStatus,
} from '../lib/dispatchEngine.mjs';

function loadBriefData(db, householdId) {
  const snapshot = getHouseholdSnapshot(db, householdId);
  if (!snapshot) return null;
  const allEvents = [...snapshot.confirmedEvents, ...snapshot.pendingReviewEvents];
  return {
    household: snapshot.household,
    parents: snapshot.parents,
    kids: snapshot.kids,
    events: allEvents,
  };
}

export function createBriefRouter(db) {
  const router = Router();
  router.use(requireAuth(db));

  // Generate live 7:00 AM Action Brief SMS & Email preview for any selected date / kid filter
  router.get('/preview', (req, res) => {
    const data = loadBriefData(db, req.auth.householdId);
    if (!data) {
      return res.status(404).json({ error: 'Household not found.' });
    }

    const targetDate = req.query.date ? String(req.query.date) : null;
    const kidId = req.query.kidId ? String(req.query.kidId) : 'all';
    const includePending = req.query.includePending !== 'false';

    const brief = generateActionBrief({
      household: data.household,
      parents: data.parents,
      kids: data.kids,
      events: data.events,
      targetDate,
      kidId,
      includePending,
    });

    return res.json({
      brief,
      providerStatus: getDeliveryProviderStatus(),
    });
  });

  // Send (Sandbox default or live SMTP/Resend/Twilio) the 7:00 AM Action Brief to enabled parents
  router.post('/send', async (req, res) => {
    const data = loadBriefData(db, req.auth.householdId);
    if (!data) {
      return res.status(404).json({ error: 'Household not found.' });
    }

    const {
      date = null,
      kidId = 'all',
      includePending = true,
      channel = 'both',
    } = req.body || {};

    const normalizedChannel = ['sms', 'email', 'both'].includes(channel) ? channel : 'both';

    const brief = generateActionBrief({
      household: data.household,
      parents: data.parents,
      kids: data.kids,
      events: data.events,
      targetDate: date,
      kidId,
      includePending: Boolean(includePending),
    });

    const now = new Date().toISOString();
    const providerStatus = getDeliveryProviderStatus();
    const fromHeader = `BackpackBrief (${data.household.name}) <${
      providerStatus.emailFrom || data.household.forwardingEmail
    }>`;

    const insertDispatch = db.prepare(`
      INSERT INTO calendar_dispatches (
        id, household_id, event_id, parent_id, recipient_email, recipient_phone,
        channel, ics_method, ics_sequence, delivery_mode, status, subject,
        payload_preview, ics_content, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const createdDispatches = [];

    if (normalizedChannel === 'both' || normalizedChannel === 'sms') {
      for (const parent of brief.recipients.smsParents) {
        const delivery = await deliverSmsPayload({
          to: parent.phone,
          body: brief.smsText,
        });
        const id = createId('dsp');
        const subject = `${brief.briefTimeLabel} SMS Brief — ${brief.shortDateLabel}`;
        insertDispatch.run(
          id,
          req.auth.householdId,
          null,
          parent.id || null,
          parent.email || '',
          parent.phone || '',
          'brief_sms',
          null,
          0,
          delivery.deliveryMode,
          delivery.status,
          subject,
          brief.smsText,
          '',
          now
        );
        createdDispatches.push({
          id,
          eventId: null,
          parentId: parent.id || null,
          parentName: parent.name,
          recipientEmail: parent.email || '',
          recipientPhone: parent.phone || '',
          channel: 'brief_sms',
          icsMethod: null,
          icsSequence: 0,
          deliveryMode: delivery.deliveryMode,
          status: delivery.status,
          subject,
          payloadPreview: brief.smsText,
          hasIcs: false,
          createdAt: now,
        });
      }
    }

    if (normalizedChannel === 'both' || normalizedChannel === 'email') {
      for (const parent of brief.recipients.emailParents) {
        const delivery = await deliverEmailPayload({
          from: fromHeader,
          to: parent.email,
          subject: brief.emailSubject,
          textBody: brief.emailText,
          htmlBody: brief.emailHtml,
        });
        const id = createId('dsp');
        insertDispatch.run(
          id,
          req.auth.householdId,
          null,
          parent.id || null,
          parent.email || '',
          parent.phone || '',
          'brief_email',
          null,
          0,
          delivery.deliveryMode,
          delivery.status,
          brief.emailSubject,
          brief.emailText,
          '',
          now
        );
        createdDispatches.push({
          id,
          eventId: null,
          parentId: parent.id || null,
          parentName: parent.name,
          recipientEmail: parent.email || '',
          recipientPhone: parent.phone || '',
          channel: 'brief_email',
          icsMethod: null,
          icsSequence: 0,
          deliveryMode: delivery.deliveryMode,
          status: delivery.status,
          subject: brief.emailSubject,
          payloadPreview: brief.emailText,
          hasIcs: false,
          createdAt: now,
        });
      }
    }

    if (createdDispatches.length === 0) {
      return res.status(400).json({
        error:
          'No eligible parent recipients are enabled for the selected channel. Enable SMS or Email in Household Settings.',
      });
    }

    return res.status(201).json({
      brief,
      dispatches: createdDispatches,
      providerStatus,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  return router;
}
