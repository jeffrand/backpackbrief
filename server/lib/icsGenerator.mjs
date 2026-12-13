import crypto from 'node:crypto';

const PRODID = '-//BackpackBrief//Family Calendar Engine 1.0//EN';

/**
 * Format a JS Date (or ISO string) into RFC 5545 UTC DATE-TIME: YYYYMMDDTHHMMSSZ
 */
export function formatIcsUtcDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value for ICS UTC DATE-TIME: ${value}`);
  }
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}` +
    `${pad(d.getUTCMonth() + 1)}` +
    `${pad(d.getUTCDate())}T` +
    `${pad(d.getUTCHours())}` +
    `${pad(d.getUTCMinutes())}` +
    `${pad(d.getUTCSeconds())}Z`
  );
}

/**
 * Format a JS Date (or ISO string) into RFC 5545 DATE: YYYYMMDD
 */
export function formatIcsDateOnly(value, addDays = 0) {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value for ICS DATE: ${value}`);
  }
  if (addDays !== 0) {
    d.setDate(d.getDate() + addDays);
  }
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/**
 * Escape RFC 5545 TEXT property values (Section 3.3.11).
 */
export function escapeIcsText(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Escape RFC 5545 parameter values (e.g. CN="..."), stripping CR/LF and quotes.
 */
export function formatIcsParamValue(value) {
  const cleaned = String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .trim();
  if (!cleaned) return '';
  if (/[:;, ]/.test(cleaned)) {
    return `"${cleaned}"`;
  }
  return cleaned;
}

/**
 * Fold a single RFC 5545 content line at 75 octets (UTF-8 bytes) using CRLF + single SPACE (Section 3.1).
 */
export function foldIcsLine(line) {
  const str = String(line || '').replace(/\r?\n/g, '');
  if (Buffer.byteLength(str, 'utf8') <= 75) {
    return str;
  }

  const chunks = [];
  let current = '';
  let currentBytes = 0;
  let maxBytes = 75;

  for (const ch of str) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
      maxBytes = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.join('\r\n');
}

/**
 * Build a clean, deterministic download filename for an .ics calendar invite.
 */
export function sanitizeIcsFilename(title, method = 'REQUEST', sequence = 0) {
  const slug = String(title || 'backpackbrief-event')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'backpackbrief-event';
  const suffix = method === 'CANCEL' ? `-cancel-seq${sequence}` : sequence > 0 ? `-update-seq${sequence}` : '';
  return `${slug}${suffix}.ics`;
}

/**
 * Build a structured plain-text DESCRIPTION block containing action items, context, and verbatim source citation.
 */
function buildEventDescription(event, { householdName = '', method = 'REQUEST', reason = '' } = {}) {
  const sections = [];

  if (method === 'CANCEL') {
    sections.push(
      reason
        ? `CANCELLED: ${reason}`
        : event.diffSummary
          ? `CANCELLED: ${event.diffSummary}`
          : 'This event has been cancelled. Calendar clients supporting RFC 5545 METHOD:CANCEL will automatically remove it.'
    );
  } else if (reason || event.diffSummary) {
    sections.push(`Schedule Update: ${reason || event.diffSummary}`);
  }

  if (event.actionRequired) {
    sections.push(`Action Required: ${event.actionRequired}`);
  }

  const metaParts = [];
  if (event.kidName && event.kidName !== 'All Family') {
    metaParts.push(`Child: ${event.kidName}`);
  }
  if (event.activityName) {
    metaParts.push(`Activity: ${event.activityName}`);
  }
  if (metaParts.length > 0) {
    sections.push(metaParts.join(' | '));
  }

  if (event.description) {
    sections.push(event.description);
  }

  if (event.sourceQuote) {
    sections.push(`Source Citation: "${event.sourceQuote}"`);
  }

  sections.push(
    `Sent by BackpackBrief${householdName ? ` for ${householdName}` : ''} (UID: ${event.icsUid}, SEQ: ${Number(event.icsSequence || 0)}).`
  );

  return sections.join('\n\n');
}

/**
 * Generate a standards-compliant RFC 5545 / RFC 5546 (iTIP) VCALENDAR invite or cancellation.
 *
 * Supports:
 * - METHOD:REQUEST (new events & SEQUENCE-bumped updates)
 * - METHOD:CANCEL (rainouts & cancellations with STATUS:CANCELLED and SEQUENCE bumping)
 * - Persistent UID across lifecycle updates
 * - ORGANIZER using the household forwarding email
 * - ATTENDEE entries for both parents
 * - Proper all-day DATE (exclusive DTEND) and timed UTC DATE-TIME formatting
 * - Strict CRLF line endings and 75-octet line folding
 */
export function generateEventIcs({
  event,
  household,
  parents = [],
  method,
  sequence,
  dtstamp = new Date(),
  reason = '',
}) {
  if (!event) {
    throw new Error('Cannot generate .ics without an event.');
  }

  const effectiveMethod = (method || event.icsMethod || event.ics_method || 'REQUEST').toUpperCase() === 'CANCEL'
    ? 'CANCEL'
    : 'REQUEST';

  const rawSeq = sequence !== undefined ? sequence : (event.icsSequence ?? event.ics_sequence ?? 0);
  const effectiveSequence = Math.max(0, Number.parseInt(String(rawSeq), 10) || 0);

  const uid = String(event.icsUid || event.ics_uid || '').trim() ||
    `bb-${crypto.randomBytes(8).toString('hex')}@backpackbrief.app`;

  const startAt = event.startAt || event.start_at;
  const endAt = event.endAt || event.end_at;
  const allDay = Boolean(event.allDay ?? event.all_day);
  const title = String(event.title || 'BackpackBrief Event').trim();
  const location = String(event.location || '').trim();
  const actionRequired = String(event.actionRequired ?? event.action_required ?? '').trim();
  const descriptionRaw = String(event.description || '').trim();
  const sourceQuote = String(event.sourceQuote ?? event.source_quote ?? '').trim();
  const diffSummary = String(event.diffSummary ?? event.diff_summary ?? '').trim();
  const kidName = String(event.kidName || event.kid_name || '').trim();
  const activityName = String(event.activityName || event.activity_name || '').trim();

  const normalizedEvent = {
    icsUid: uid,
    icsSequence: effectiveSequence,
    title,
    location,
    actionRequired,
    description: descriptionRaw,
    sourceQuote,
    diffSummary,
    kidName,
    activityName,
  };

  const organizerEmail = String(
    household?.forwardingEmail || household?.forwarding_email || 'calendar@in.backpackbrief.app'
  ).trim();
  const householdName = String(household?.name || 'BackpackBrief Household').trim();
  const organizerCn = formatIcsParamValue(`BackpackBrief (${householdName})`);

  const startDate = new Date(startAt);
  if (Number.isNaN(startDate.getTime())) {
    throw new Error(`Event "${title}" has an invalid startAt timestamp.`);
  }
  const endDate = endAt ? new Date(endAt) : new Date(startDate.getTime() + 60 * 60 * 1000);
  const validEndDate =
    !Number.isNaN(endDate.getTime()) && endDate.getTime() > startDate.getTime()
      ? endDate
      : new Date(startDate.getTime() + 60 * 60 * 1000);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    `METHOD:${effectiveMethod}`,
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsUtcDateTime(dtstamp)}`,
    `SEQUENCE:${effectiveSequence}`,
    `STATUS:${effectiveMethod === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
  ];

  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(startDate, 0)}`);
    // RFC 5545 Section 3.6.1: DTEND is non-inclusive for DATE values (next calendar day)
    const startDayStr = formatIcsDateOnly(startDate, 0);
    const endDayStr = formatIcsDateOnly(validEndDate, 0);
    const exclusiveEnd =
      endDayStr > startDayStr ? endDayStr : formatIcsDateOnly(startDate, 1);
    lines.push(`DTEND;VALUE=DATE:${exclusiveEnd}`);
  } else {
    lines.push(`DTSTART:${formatIcsUtcDateTime(startDate)}`);
    lines.push(`DTEND:${formatIcsUtcDateTime(validEndDate)}`);
  }

  const summaryText =
    effectiveMethod === 'CANCEL' && !/^cancel/i.test(title)
      ? `CANCELLED: ${title}`
      : title;
  lines.push(`SUMMARY:${escapeIcsText(summaryText)}`);

  if (location) {
    lines.push(`LOCATION:${escapeIcsText(location)}`);
  }

  const description = buildEventDescription(normalizedEvent, {
    householdName,
    method: effectiveMethod,
    reason,
  });
  lines.push(`DESCRIPTION:${escapeIcsText(description)}`);

  const categories = [kidName && kidName !== 'All Family' ? kidName : '', activityName]
    .filter(Boolean)
    .map(escapeIcsText);
  if (categories.length > 0) {
    lines.push(`CATEGORIES:${categories.join(',')}`);
  }

  lines.push(`TRANSP:${effectiveMethod === 'CANCEL' ? 'TRANSPARENT' : 'OPAQUE'}`);
  lines.push(`ORGANIZER;CN=${organizerCn}:mailto:${organizerEmail}`);

  const seenEmails = new Set();
  const attendeeParents = (parents || []).filter((p) => {
    const email = String(p?.email || '').trim().toLowerCase();
    if (!email || seenEmails.has(email)) return false;
    seenEmails.add(email);
    return true;
  });

  for (const parent of attendeeParents) {
    const parentEmail = String(parent.email).trim();
    const parentCn = formatIcsParamValue(parent.name || parentEmail);
    if (effectiveMethod === 'CANCEL') {
      lines.push(
        `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=${parentCn}:mailto:${parentEmail}`
      );
    } else {
      lines.push(
        `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=${parentCn}:mailto:${parentEmail}`
      );
    }
  }

  if (effectiveMethod === 'REQUEST') {
    const alarmDesc = actionRequired
      ? `${title} — ${actionRequired}`
      : `${title}${location ? ` at ${location}` : ''}`;
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push('TRIGGER:-PT30M');
    lines.push(`DESCRIPTION:${escapeIcsText(alarmDesc)}`);
    lines.push('END:VALARM');
  }

  lines.push('END:VEVENT');
  lines.push('END:VCALENDAR');

  const folded = lines.map(foldIcsLine).join('\r\n') + '\r\n';
  return {
    icsContent: folded,
    fileName: sanitizeIcsFilename(title, effectiveMethod, effectiveSequence),
    method: effectiveMethod,
    sequence: effectiveSequence,
    uid,
    organizerEmail,
    attendees: attendeeParents.map((p) => ({
      id: p.id || null,
      name: p.name,
      email: String(p.email).trim(),
    })),
  };
}

/**
 * Validate structural RFC 5545 compliance of a generated .ics string.
 */
export function validateRfc5545Ics(icsContent) {
  const errors = [];
  const raw = String(icsContent || '');

  if (!raw.includes('\r\n')) {
    errors.push('Missing CRLF (\\r\\n) line endings.');
  }
  if (/(?<!\r)\n/.test(raw)) {
    errors.push('Found bare LF line ending without CR.');
  }

  const rawLines = raw.split('\r\n');
  if (rawLines[rawLines.length - 1] !== '') {
    errors.push('ICS payload must terminate with trailing CRLF.');
  }

  for (let i = 0; i < rawLines.length - 1; i += 1) {
    const lineBytes = Buffer.byteLength(rawLines[i], 'utf8');
    if (lineBytes > 75) {
      errors.push(`Line ${i + 1} exceeds 75 octets (${lineBytes} bytes).`);
    }
  }

  const unfolded = raw.replace(/\r\n[ \t]/g, '').split('\r\n').filter(Boolean);
  if (unfolded[0] !== 'BEGIN:VCALENDAR') errors.push('Must begin with BEGIN:VCALENDAR.');
  if (unfolded[unfolded.length - 1] !== 'END:VCALENDAR') errors.push('Must end with END:VCALENDAR.');

  const hasPrefix = (prefix) => unfolded.some((l) => l.startsWith(prefix));
  for (const required of [
    'VERSION:2.0',
    'PRODID:',
    'METHOD:',
    'BEGIN:VEVENT',
    'UID:',
    'DTSTAMP:',
    'SEQUENCE:',
    'DTSTART',
    'SUMMARY:',
    'ORGANIZER',
    'END:VEVENT',
  ]) {
    if (!hasPrefix(required)) {
      errors.push(`Missing required property: ${required}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    unfoldedLines: unfolded,
  };
}
