import net from 'node:net';
import tls from 'node:tls';
import { createId } from './auth.mjs';
import { generateEventIcs } from './icsGenerator.mjs';

/**
 * Inspect active outbound delivery providers based on environment variables.
 * Never exposes secret credentials — only provider mode & setup hints.
 */
export function getDeliveryProviderStatus(env = process.env) {
  const hasResend = Boolean(env.RESEND_API_KEY && env.RESEND_API_KEY.trim());
  const hasSmtp = Boolean(env.SMTP_HOST && env.SMTP_HOST.trim());
  const hasTwilio = Boolean(
    env.TWILIO_ACCOUNT_SID &&
      env.TWILIO_AUTH_TOKEN &&
      env.TWILIO_FROM_NUMBER
  );

  const emailMode = hasResend ? 'resend' : hasSmtp ? 'smtp' : 'sandbox';
  const smsMode = hasTwilio ? 'twilio' : 'sandbox';

  return {
    emailMode,
    smsMode,
    isSandboxDefault: emailMode === 'sandbox' && smsMode === 'sandbox',
    emailFrom:
      (env.EMAIL_FROM && env.EMAIL_FROM.trim()) || 'invites@in.backpackbrief.app',
    providers: {
      resend: {
        configured: hasResend,
        envVars: ['RESEND_API_KEY', 'EMAIL_FROM'],
      },
      smtp: {
        configured: hasSmtp,
        envVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE', 'EMAIL_FROM'],
      },
      twilio: {
        configured: hasTwilio,
        envVars: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'],
      },
    },
  };
}

/**
 * Build a standards-compliant MIME message carrying text + HTML + text/calendar (.ics) invite part.
 */
export function buildCalendarMimeMessage({
  from,
  to,
  subject,
  textBody,
  htmlBody,
  icsContent,
  icsFileName,
  icsMethod = 'REQUEST',
}) {
  const boundary = `bb_mixed_${createId('mime')}`;
  const altBoundary = `bb_alt_${createId('mime')}`;
  const safeSubject = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
  const encodedIcs = Buffer.from(icsContent || '', 'utf8').toString('base64');
  const wrappedIcsB64 = encodedIcs.match(/.{1,76}/g)?.join('\r\n') || '';

  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${createId('msg')}@backpackbrief.app>`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    String(textBody || '').replace(/\r?\n/g, '\r\n'),
    '',
  ];

  if (htmlBody) {
    lines.push(
      `--${altBoundary}`,
      'Content-Type: text/html; charset="utf-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      String(htmlBody).replace(/\r?\n/g, '\r\n'),
      ''
    );
  }

  if (icsContent) {
    lines.push(
      `--${altBoundary}`,
      `Content-Type: text/calendar; charset="utf-8"; method=${icsMethod}`,
      'Content-Transfer-Encoding: 8bit',
      '',
      icsContent.replace(/\r?\n/g, '\r\n'),
      ''
    );
  }

  lines.push(`--${altBoundary}--`, '');

  if (icsContent) {
    lines.push(
      `--${boundary}`,
      `Content-Type: application/ics; name="${icsFileName || 'invite.ics'}"`,
      `Content-Disposition: attachment; filename="${icsFileName || 'invite.ics'}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrappedIcsB64,
      ''
    );
  }

  lines.push(`--${boundary}--`, '');
  return lines.join('\r\n');
}

/**
 * Lightweight zero-dependency SMTP sender for optional SMTP_HOST environments.
 */
async function sendViaSmtp({ from, to, rawMime }, env = process.env) {
  const host = env.SMTP_HOST.trim();
  const port = Number.parseInt(env.SMTP_PORT || '587', 10) || 587;
  const secure = env.SMTP_SECURE === 'true' || port === 465;
  const user = (env.SMTP_USER || '').trim();
  const pass = env.SMTP_PASS || '';

  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host, timeout: 8000 })
      : net.connect({ host, port, timeout: 8000 });

    let buffer = '';
    let settled = false;
    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      try {
        socket.end();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(result);
    };

    const readResponse = () =>
      new Promise((res, rej) => {
        const onData = (chunk) => {
          buffer += chunk.toString('utf8');
          const lines = buffer.split('\r\n');
          for (let i = 0; i < lines.length - 1; i += 1) {
            if (/^\d{3} /.test(lines[i])) {
              const code = Number.parseInt(lines[i].slice(0, 3), 10);
              const full = lines.slice(0, i + 1).join('\n');
              buffer = lines.slice(i + 1).join('\r\n');
              socket.off('data', onData);
              socket.off('error', onErr);
              res({ code, text: full });
              return;
            }
          }
        };
        const onErr = (err) => {
          socket.off('data', onData);
          rej(err);
        };
        socket.on('data', onData);
        socket.once('error', onErr);
      });

    const sendCmd = async (cmd, expectedPrefix = 2) => {
      socket.write(`${cmd}\r\n`);
      const reply = await readResponse();
      if (Math.floor(reply.code / 100) !== expectedPrefix) {
        throw new Error(`SMTP error (${reply.code}): ${reply.text}`);
      }
      return reply;
    };

    socket.once('timeout', () => finish(new Error('SMTP connection timed out after 8s.')));
    socket.once('error', (err) => finish(err));

    socket.once(secure ? 'secureConnect' : 'connect', async () => {
      try {
        const greeting = await readResponse();
        if (Math.floor(greeting.code / 100) !== 2) {
          throw new Error(`SMTP greeting rejected (${greeting.code})`);
        }
        await sendCmd('EHLO backpackbrief.app', 2);
        if (user && pass) {
          const authToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
          await sendCmd(`AUTH PLAIN ${authToken}`, 2);
        }
        const fromAddr = from.match(/<([^>]+)>/)?.[1] || from;
        await sendCmd(`MAIL FROM:<${fromAddr}>`, 2);
        await sendCmd(`RCPT TO:<${to}>`, 2);
        await sendCmd('DATA', 3);
        const dotStuffed = rawMime.replace(/\r\n\./g, '\r\n..');
        socket.write(`${dotStuffed}\r\n.\r\n`);
        const dataReply = await readResponse();
        if (Math.floor(dataReply.code / 100) !== 2) {
          throw new Error(`SMTP DATA failed (${dataReply.code})`);
        }
        try {
          await sendCmd('QUIT', 2);
        } catch {
          // ignore quit errors
        }
        finish(null, { ok: true, provider: 'smtp' });
      } catch (err) {
        finish(err);
      }
    });
  });
}

async function sendViaResend(
  { from, to, subject, textBody, htmlBody, icsContent, icsFileName, icsMethod },
  env = process.env
) {
  const payload = {
    from,
    to: [to],
    subject,
    text: textBody,
    ...(htmlBody ? { html: htmlBody } : {}),
  };

  if (icsContent) {
    payload.attachments = [
      {
        filename: icsFileName || 'invite.ics',
        content: Buffer.from(icsContent, 'utf8').toString('base64'),
        content_type: `text/calendar; charset=utf-8; method=${icsMethod || 'REQUEST'}`,
      },
    ];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Resend HTTP ${resp.status}: ${errText.slice(0, 180)}`);
    }
    const data = await resp.json().catch(() => ({}));
    return { ok: true, provider: 'resend', externalId: data?.id || null };
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaTwilio({ to, body }, env = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID.trim();
  const token = env.TWILIO_AUTH_TOKEN.trim();
  const from = env.TWILIO_FROM_NUMBER.trim();
  const authHeader = `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`;

  const params = new URLSearchParams({
    From: from,
    To: to,
    Body: body,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      }
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Twilio HTTP ${resp.status}: ${errText.slice(0, 180)}`);
    }
    return { ok: true, provider: 'twilio' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deliver an outbound email via configured provider (Resend / SMTP) or record in Sandbox mode.
 */
export async function deliverEmailPayload(
  { from, to, subject, textBody, htmlBody = '', icsContent = '', icsFileName = '', icsMethod = 'REQUEST' },
  env = process.env
) {
  const providerStatus = getDeliveryProviderStatus(env);
  if (providerStatus.emailMode === 'sandbox') {
    return {
      deliveryMode: 'sandbox',
      status: 'sandbox_recorded',
      detail: 'Recorded locally in Sandbox mode (set RESEND_API_KEY or SMTP_HOST for live email).',
    };
  }

  try {
    if (providerStatus.emailMode === 'resend') {
      await sendViaResend(
        { from, to, subject, textBody, htmlBody, icsContent, icsFileName, icsMethod },
        env
      );
      return { deliveryMode: 'resend', status: 'sent', detail: 'Delivered via Resend API.' };
    }
    if (providerStatus.emailMode === 'smtp') {
      const rawMime = buildCalendarMimeMessage({
        from,
        to,
        subject,
        textBody,
        htmlBody,
        icsContent,
        icsFileName,
        icsMethod,
      });
      await sendViaSmtp({ from, to, rawMime }, env);
      return { deliveryMode: 'smtp', status: 'sent', detail: 'Delivered via SMTP.' };
    }
  } catch (err) {
    return {
      deliveryMode: providerStatus.emailMode,
      status: 'provider_error_fallback',
      detail: err instanceof Error ? err.message : 'Outbound email provider error.',
    };
  }

  return { deliveryMode: 'sandbox', status: 'sandbox_recorded', detail: 'Sandbox mode.' };
}

/**
 * Deliver an outbound SMS via configured Twilio provider or record in Sandbox mode.
 */
export async function deliverSmsPayload({ to, body }, env = process.env) {
  const providerStatus = getDeliveryProviderStatus(env);
  if (providerStatus.smsMode === 'sandbox') {
    return {
      deliveryMode: 'sandbox',
      status: 'sandbox_recorded',
      detail: 'Recorded locally in Sandbox mode (set TWILIO_* env vars for live SMS).',
    };
  }

  try {
    await sendViaTwilio({ to, body }, env);
    return { deliveryMode: 'twilio', status: 'sent', detail: 'Delivered via Twilio SMS.' };
  } catch (err) {
    return {
      deliveryMode: 'twilio',
      status: 'provider_error_fallback',
      detail: err instanceof Error ? err.message : 'Twilio SMS error.',
    };
  }
}

export function formatDispatchRow(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    parentId: row.parent_id || null,
    parentName: row.parent_name || '',
    eventTitle: row.event_title || '',
    eventUid: row.event_uid || '',
    recipientEmail: row.recipient_email,
    recipientPhone: row.recipient_phone,
    channel: row.channel,
    icsMethod: row.ics_method,
    icsSequence: row.ics_sequence,
    deliveryMode: row.delivery_mode,
    status: row.status,
    subject: row.subject,
    payloadPreview: row.payload_preview,
    hasIcs: Boolean(row.ics_content && row.ics_content.length > 0),
    icsContent: row.ics_content || '',
    createdAt: row.created_at,
  };
}

export function loadEventWithContext(db, householdId, eventId) {
  return db
    .prepare(`
      SELECT e.*, k.name AS kid_name, k.color_hex AS kid_color,
             a.name AS activity_name, a.category AS activity_category
      FROM extracted_events e
      LEFT JOIN kids k ON k.id = e.kid_id
      LEFT JOIN activities a ON a.id = e.activity_id
      WHERE e.id = ? AND e.household_id = ?
    `)
    .get(eventId, householdId);
}

/**
 * Generate RFC 5545 .ics (METHOD:REQUEST or METHOD:CANCEL) with monotonic SEQUENCE bumping
 * and dispatch it to all eligible parents in the household, recording every send in calendar_dispatches.
 */
export async function dispatchEventToParents(
  db,
  {
    householdId,
    eventId,
    methodOverride = null,
    bumpSequence = false,
    reason = '',
    parentIds = null,
    env = process.env,
  }
) {
  const household = db.prepare('SELECT * FROM households WHERE id = ?').get(householdId);
  if (!household) {
    throw new Error('Household not found.');
  }

  const eventRow = loadEventWithContext(db, householdId, eventId);
  if (!eventRow) {
    throw new Error('Event not found.');
  }

  const allParents = db
    .prepare('SELECT * FROM parents WHERE household_id = ? ORDER BY slot ASC')
    .all(householdId);

  let targetParents = allParents.filter(
    (p) => Boolean(p.receive_invites) && String(p.email || '').trim().length > 0
  );
  if (Array.isArray(parentIds) && parentIds.length > 0) {
    const idSet = new Set(parentIds);
    targetParents = targetParents.filter((p) => idSet.has(p.id));
  }

  const priorDispatch = db
    .prepare(`
      SELECT MAX(ics_sequence) AS max_seq, COUNT(*) AS cnt
      FROM calendar_dispatches
      WHERE household_id = ? AND event_id = ? AND channel = 'ics_email'
    `)
    .get(householdId, eventId);

  const priorCount = Number(priorDispatch?.cnt || 0);
  const lastDispatchedSeq = priorCount > 0 ? Number(priorDispatch.max_seq || 0) : -1;
  const currentEventSeq = Number(eventRow.ics_sequence || 0);

  const targetMethod = (methodOverride || eventRow.ics_method || 'REQUEST').toUpperCase() === 'CANCEL'
    ? 'CANCEL'
    : 'REQUEST';

  const alreadyAheadOfLastDispatch = priorCount > 0 && currentEventSeq > lastDispatchedSeq;
  const shouldBump =
    Boolean(bumpSequence) ||
    (priorCount > 0 && !alreadyAheadOfLastDispatch) ||
    (targetMethod === 'CANCEL' &&
      priorCount === 0 &&
      currentEventSeq === 0 &&
      eventRow.ics_method !== 'CANCEL');

  const nextSequence = shouldBump
    ? Math.max(currentEventSeq, lastDispatchedSeq) + 1
    : Math.max(currentEventSeq, 0);

  const now = new Date().toISOString();
  const nextDiffSummary = reason
    ? reason
    : targetMethod === 'CANCEL' && !eventRow.diff_summary
      ? 'Event cancelled — METHOD:CANCEL dispatched to parents'
      : eventRow.diff_summary || '';
  const nextEventType =
    targetMethod === 'CANCEL'
      ? 'change_alert'
      : shouldBump && priorCount > 0
        ? 'change_alert'
        : eventRow.event_type;

  db.prepare(`
    UPDATE extracted_events
    SET ics_sequence = ?,
        ics_method = ?,
        event_type = ?,
        diff_summary = ?,
        updated_at = ?
    WHERE id = ? AND household_id = ?
  `).run(nextSequence, targetMethod, nextEventType, nextDiffSummary, now, eventId, householdId);

  const updatedRow = loadEventWithContext(db, householdId, eventId);

  // Include all invite-enabled parents as ATTENDEEs so both parents see each other on the calendar invite
  const attendeeList = allParents
    .filter((p) => Boolean(p.receive_invites) && String(p.email || '').trim().length > 0)
    .map((p) => ({ id: p.id, name: p.name, email: p.email }));

  const icsBundle = generateEventIcs({
    event: updatedRow,
    household,
    parents: attendeeList,
    method: targetMethod,
    sequence: nextSequence,
    reason,
  });

  const subjectPrefix =
    targetMethod === 'CANCEL'
      ? 'Calendar Cancellation'
      : nextSequence > 0
        ? 'Updated Calendar Invite'
        : 'Calendar Invite';
  const subject = `${subjectPrefix}: ${updatedRow.title}`;

  const textBodyLines = [
    subject,
    updatedRow.location ? `Location: ${updatedRow.location}` : null,
    updatedRow.action_required ? `Action Required: ${updatedRow.action_required}` : null,
    nextDiffSummary ? `Update Note: ${nextDiffSummary}` : null,
    `RFC 5545 METHOD:${targetMethod} · SEQUENCE:${nextSequence} · UID:${updatedRow.ics_uid}`,
  ].filter(Boolean);
  const textBody = textBodyLines.join('\n');

  const fromHeader = `BackpackBrief (${household.name}) <${
    getDeliveryProviderStatus(env).emailFrom || household.forwarding_email
  }>`;

  const insertDispatch = db.prepare(`
    INSERT INTO calendar_dispatches (
      id, household_id, event_id, parent_id, recipient_email, recipient_phone,
      channel, ics_method, ics_sequence, delivery_mode, status, subject,
      payload_preview, ics_content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const createdDispatches = [];
  for (const parent of targetParents) {
    const delivery = await deliverEmailPayload(
      {
        from: fromHeader,
        to: parent.email,
        subject,
        textBody,
        icsContent: icsBundle.icsContent,
        icsFileName: icsBundle.fileName,
        icsMethod: targetMethod,
      },
      env
    );

    const dispatchId = createId('dsp');
    const preview =
      `RFC 5545 METHOD:${targetMethod} (SEQ ${nextSequence}) dispatched to ${parent.name}` +
      (reason ? ` — ${reason}` : '');

    insertDispatch.run(
      dispatchId,
      householdId,
      eventId,
      parent.id,
      parent.email,
      parent.phone || '',
      'ics_email',
      targetMethod,
      nextSequence,
      delivery.deliveryMode,
      delivery.status,
      subject,
      preview,
      icsBundle.icsContent,
      now
    );

    createdDispatches.push({
      id: dispatchId,
      eventId,
      parentId: parent.id,
      parentName: parent.name,
      eventTitle: updatedRow.title,
      eventUid: updatedRow.ics_uid,
      recipientEmail: parent.email,
      recipientPhone: parent.phone || '',
      channel: 'ics_email',
      icsMethod: targetMethod,
      icsSequence: nextSequence,
      deliveryMode: delivery.deliveryMode,
      status: delivery.status,
      subject,
      payloadPreview: preview,
      hasIcs: true,
      icsContent: icsBundle.icsContent,
      createdAt: now,
    });
  }

  return {
    event: updatedRow,
    icsBundle,
    dispatches: createdDispatches,
    providerStatus: getDeliveryProviderStatus(env),
  };
}
