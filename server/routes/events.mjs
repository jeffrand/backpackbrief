import { Router } from 'express';
import { requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { generateEventIcs } from '../lib/icsGenerator.mjs';
import {
  dispatchEventToParents,
  loadEventWithContext,
} from '../lib/dispatchEngine.mjs';

function loadHouseholdAndParents(db, householdId) {
  const household = db.prepare('SELECT * FROM households WHERE id = ?').get(householdId);
  const parents = db
    .prepare('SELECT * FROM parents WHERE household_id = ? ORDER BY slot ASC')
    .all(householdId);
  return { household, parents };
}

function formatEventOutput(row) {
  return {
    id: row.id,
    kidId: row.kid_id,
    kidName: row.kid_name || 'All Family',
    kidColor: row.kid_color || '#475569',
    activityId: row.activity_id,
    activityName: row.activity_name || '',
    icsUid: row.ics_uid,
    icsSequence: row.ics_sequence,
    icsMethod: row.ics_method,
    title: row.title,
    eventType: row.event_type,
    startAt: row.start_at,
    endAt: row.end_at,
    allDay: Boolean(row.all_day),
    location: row.location,
    actionRequired: row.action_required,
    description: row.description,
    sourceQuote: row.source_quote,
    confidence: row.confidence,
    reviewStatus: row.review_status,
    diffSummary: row.diff_summary,
    updatedAt: row.updated_at,
  };
}

export function createEventsRouter(db) {
  const router = Router();
  router.use(requireAuth(db));

  // Direct RFC 5545 .ics file download for a household event
  router.get('/:eventId/invite.ics', (req, res) => {
    const eventRow = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!eventRow) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const { household, parents } = loadHouseholdAndParents(db, req.auth.householdId);
    const inviteParents = parents
      .filter((p) => Boolean(p.receive_invites) && String(p.email || '').trim())
      .map((p) => ({ id: p.id, name: p.name, email: p.email }));

    const methodOverride =
      req.query.method === 'CANCEL' || req.query.method === 'REQUEST'
        ? String(req.query.method)
        : undefined;

    const bundle = generateEventIcs({
      event: eventRow,
      household,
      parents: inviteParents,
      method: methodOverride,
    });

    res.setHeader(
      'Content-Type',
      `text/calendar; charset=utf-8; method=${bundle.method}`
    );
    res.setHeader('Content-Disposition', `attachment; filename="${bundle.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(bundle.icsContent);
  });

  // JSON preview of the RFC 5545 .ics invite for inspection in the UI
  router.get('/:eventId/invite', (req, res) => {
    const eventRow = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!eventRow) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const { household, parents } = loadHouseholdAndParents(db, req.auth.householdId);
    const inviteParents = parents
      .filter((p) => Boolean(p.receive_invites) && String(p.email || '').trim())
      .map((p) => ({ id: p.id, name: p.name, email: p.email }));

    const bundle = generateEventIcs({
      event: eventRow,
      household,
      parents: inviteParents,
    });

    return res.json({
      event: formatEventOutput(eventRow),
      ...bundle,
    });
  });

  // Edit a confirmed event and optionally bump SEQUENCE + dispatch updated METHOD:REQUEST invite
  router.patch('/:eventId', async (req, res) => {
    const existing = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const body = req.body || {};
    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!title) {
      return res.status(400).json({ error: 'Event title cannot be empty.' });
    }

    let startAt = existing.start_at;
    if (body.startAt !== undefined) {
      const d = new Date(body.startAt);
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Invalid start date/time.' });
      }
      startAt = d.toISOString();
    }

    let endAt = existing.end_at;
    if (body.endAt !== undefined) {
      if (!body.endAt) {
        endAt = null;
      } else {
        const d = new Date(body.endAt);
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ error: 'Invalid end date/time.' });
        }
        endAt = d.toISOString();
      }
    }

    const allDay = body.allDay !== undefined ? (body.allDay ? 1 : 0) : existing.all_day;
    const location =
      body.location !== undefined ? String(body.location).trim() : existing.location;
    const actionRequired =
      body.actionRequired !== undefined
        ? String(body.actionRequired).trim()
        : existing.action_required;
    const description =
      body.description !== undefined
        ? String(body.description).trim()
        : existing.description;

    const changes = [];
    if (title !== existing.title) changes.push(`Title -> "${title}"`);
    if (startAt !== existing.start_at) changes.push('Time updated');
    if (location !== existing.location) {
      changes.push(`Location -> ${location || 'TBD'}`);
    }
    if (actionRequired !== existing.action_required && actionRequired) {
      changes.push(`Action updated: ${actionRequired}`);
    }

    const reason = String(body.reason || '').trim() || changes.join(' · ') || 'Event details updated';
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE extracted_events
      SET title = ?,
          start_at = ?,
          end_at = ?,
          all_day = ?,
          location = ?,
          action_required = ?,
          description = ?,
          diff_summary = ?,
          event_type = ?,
          updated_at = ?
      WHERE id = ? AND household_id = ?
    `).run(
      title,
      startAt,
      endAt,
      allDay,
      location,
      actionRequired,
      description,
      reason,
      changes.length > 0 ? 'change_alert' : existing.event_type,
      now,
      existing.id,
      req.auth.householdId
    );

    const dispatchUpdate = body.dispatchUpdate !== false;
    if (dispatchUpdate) {
      const result = await dispatchEventToParents(db, {
        householdId: req.auth.householdId,
        eventId: existing.id,
        methodOverride: 'REQUEST',
        bumpSequence: true,
        reason,
      });

      return res.json({
        event: formatEventOutput(result.event),
        icsContent: result.icsBundle.icsContent,
        fileName: result.icsBundle.fileName,
        dispatches: result.dispatches,
        snapshot: getHouseholdSnapshot(db, req.auth.householdId),
      });
    }

    const updated = loadEventWithContext(db, req.auth.householdId, existing.id);
    return res.json({
      event: formatEventOutput(updated),
      dispatches: [],
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  // Dispatch (or re-dispatch update with bumped SEQUENCE) an RFC 5545 METHOD:REQUEST invite to parents
  router.post('/:eventId/dispatch', async (req, res) => {
    const existing = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const body = req.body || {};
    const methodOverride =
      body.method === 'CANCEL' || body.method === 'REQUEST' ? body.method : null;

    const result = await dispatchEventToParents(db, {
      householdId: req.auth.householdId,
      eventId: existing.id,
      methodOverride,
      bumpSequence: Boolean(body.bumpSequence),
      reason: String(body.reason || '').trim(),
      parentIds: Array.isArray(body.parentIds) ? body.parentIds : null,
    });

    return res.status(201).json({
      event: formatEventOutput(result.event),
      icsContent: result.icsBundle.icsContent,
      fileName: result.icsBundle.fileName,
      method: result.icsBundle.method,
      sequence: result.icsBundle.sequence,
      dispatches: result.dispatches,
      providerStatus: result.providerStatus,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  // Cancel an event (rainout/cancellation): bumps SEQUENCE and dispatches RFC 5545 METHOD:CANCEL
  router.post('/:eventId/cancel', async (req, res) => {
    const existing = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const reason =
      String(req.body?.reason || '').trim() ||
      'Rainout / cancellation — removed from parent calendars';

    const result = await dispatchEventToParents(db, {
      householdId: req.auth.householdId,
      eventId: existing.id,
      methodOverride: 'CANCEL',
      bumpSequence: true,
      reason,
    });

    return res.status(201).json({
      event: formatEventOutput(result.event),
      icsContent: result.icsBundle.icsContent,
      fileName: result.icsBundle.fileName,
      method: result.icsBundle.method,
      sequence: result.icsBundle.sequence,
      dispatches: result.dispatches,
      providerStatus: result.providerStatus,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  // Reinstate a cancelled event back to METHOD:REQUEST with bumped SEQUENCE
  router.post('/:eventId/reinstate', async (req, res) => {
    const existing = loadEventWithContext(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    const reason =
      String(req.body?.reason || '').trim() ||
      'Event reinstated — updated calendar invite sent';

    const result = await dispatchEventToParents(db, {
      householdId: req.auth.householdId,
      eventId: existing.id,
      methodOverride: 'REQUEST',
      bumpSequence: true,
      reason,
    });

    return res.status(201).json({
      event: formatEventOutput(result.event),
      icsContent: result.icsBundle.icsContent,
      fileName: result.icsBundle.fileName,
      method: result.icsBundle.method,
      sequence: result.icsBundle.sequence,
      dispatches: result.dispatches,
      providerStatus: result.providerStatus,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  return router;
}
