import crypto from 'node:crypto';
import { createId } from './auth.mjs';
import { FORWARDING_DOMAIN } from './forwarding.mjs';
import {
  escapeIcsText,
  foldIcsLine,
  formatIcsDateOnly,
  formatIcsUtcDateTime,
  generateEventIcs,
  sanitizeIcsFilename,
} from './icsGenerator.mjs';
import { deliverEmailPayload, getDeliveryProviderStatus } from './dispatchEngine.mjs';

export const ALLOWED_FEED_CATEGORIES = new Set(['school', 'sports', 'music', 'other']);

export function normalizeFeedSlug(rawInput) {
  const cleaned = String(rawInput || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'family-feed';
}

export function isValidFeedSlug(slug) {
  return /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(String(slug || ''));
}

export function buildFeedForwardingEmail(slug) {
  const local = `feed-${slug}`.slice(0, 56);
  return `${local}@${FORWARDING_DOMAIN}`;
}

export function generateUniqueFeedSlug(db, rawNameOrSlug, excludeFeedId = null) {
  const base = normalizeFeedSlug(rawNameOrSlug);
  const isTaken = (candidate) => {
    const email = buildFeedForwardingEmail(candidate);
    const row = excludeFeedId
      ? db
          .prepare('SELECT id FROM shared_feeds WHERE (slug = ? OR forwarding_email = ?) AND id != ?')
          .get(candidate, email, excludeFeedId)
      : db
          .prepare('SELECT id FROM shared_feeds WHERE slug = ? OR forwarding_email = ?')
          .get(candidate, email);
    return Boolean(row);
  };

  if (isValidFeedSlug(base) && !isTaken(base)) {
    return {
      slug: base,
      forwardingEmail: buildFeedForwardingEmail(base),
    };
  }

  for (let i = 0; i < 20; i += 1) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const candidate = `${base.slice(0, 40)}-${suffix}`;
    if (isValidFeedSlug(candidate) && !isTaken(candidate)) {
      return {
        slug: candidate,
        forwardingEmail: buildFeedForwardingEmail(candidate),
      };
    }
  }

  const fallback = `feed-${crypto.randomBytes(4).toString('hex')}`;
  return {
    slug: fallback,
    forwardingEmail: buildFeedForwardingEmail(fallback),
  };
}

export function syncFeedMemberCount(db, feedId) {
  const row = db
    .prepare('SELECT COUNT(DISTINCT LOWER(parent_email)) AS cnt FROM shared_feed_subscriptions WHERE shared_feed_id = ?')
    .get(feedId);
  const count = Number(row?.cnt || 0);
  const now = new Date().toISOString();
  db.prepare('UPDATE shared_feeds SET member_count = ?, updated_at = ? WHERE id = ?').run(
    count,
    now,
    feedId
  );
  return count;
}

export function formatSharedFeedRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerHouseholdId: row.owner_household_id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    organization: row.organization,
    forwardingEmail: row.forwarding_email,
    organizerName: row.organizer_name,
    autoDispatchThreshold: Number(row.auto_dispatch_threshold ?? 85),
    memberCount: Number(row.member_count || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function formatSubscriberRow(row) {
  return {
    id: row.id,
    sharedFeedId: row.shared_feed_id,
    householdId: row.household_id || null,
    parentName: row.parent_name,
    parentEmail: row.parent_email,
    parentPhone: row.parent_phone || '',
    kidName: row.kid_name || '',
    createdAt: row.created_at,
  };
}

export function formatFeedBroadcastRow(row) {
  let recipientSample = [];
  try {
    recipientSample = JSON.parse(row.recipient_sample_json || '[]');
  } catch {
    recipientSample = [];
  }
  return {
    id: row.id,
    sharedFeedId: row.shared_feed_id,
    eventId: row.event_id || null,
    eventTitle: row.event_title || '',
    icsMethod: row.ics_method,
    icsSequence: Number(row.ics_sequence || 0),
    recipientCount: Number(row.recipient_count || 0),
    recipientSample,
    deliveryMode: row.delivery_mode,
    status: row.status,
    subject: row.subject,
    hasIcs: Boolean(row.ics_content && row.ics_content.length > 0),
    createdAt: row.created_at,
  };
}

export function formatFeedEventRow(row) {
  return {
    id: row.id,
    sharedFeedId: row.shared_feed_id,
    icsUid: row.ics_uid,
    icsSequence: Number(row.ics_sequence || 0),
    icsMethod: row.ics_method,
    title: row.title,
    eventType: row.event_type,
    startAt: row.start_at,
    endAt: row.end_at,
    allDay: Boolean(row.all_day),
    location: row.location || '',
    actionRequired: row.action_required || '',
    description: row.description || '',
    sourceQuote: row.source_quote || '',
    confidence: Number(row.confidence || 0),
    reviewStatus: row.review_status,
    diffSummary: row.diff_summary || '',
    updatedAt: row.updated_at,
  };
}

/**
 * Determine if an extracted event for a Shared Feed should be held in the Organizer Review Queue
 * rather than auto-dispatched immediately to all 20+ families.
 * Clarified Rule #4: Auto-dispatch >= threshold (default 85%) non-rainout events; hold < threshold or rainout-diff items.
 */
export function shouldHoldSharedFeedEvent(ev, threshold = 85) {
  const confidence = Number(ev.confidence ?? 0);
  if (confidence < threshold) {
    return {
      hold: true,
      reason: `Confidence ${confidence}% is below auto-dispatch threshold (${threshold}%).`,
    };
  }

  const combined = `${ev.title || ''} ${ev.diffSummary || ''} ${ev.sourceQuote || ''} ${ev.description || ''}`;
  const isRainoutOrTentative =
    ev.eventType === 'change_alert' ||
    ev.icsMethod === 'CANCEL' ||
    /\b(rainout|rain\s*out|weather\s+move|might\s+shift|tentative|pending|moved\s+to|cancelled|canceled|rescheduled)\b/i.test(
      combined
    );

  if (isRainoutOrTentative) {
    return {
      hold: true,
      reason: 'Rainout or schedule change alert — requires organizer 1-tap approval before broadcasting to all families.',
    };
  }

  return { hold: false, reason: '' };
}

/**
 * Broadcast a confirmed Shared Feed event to every subscribed family via RFC 5545 .ics invite.
 */
export async function broadcastEventToSharedFeed(
  db,
  { feedId, eventId, methodOverride = null, bumpSequence = false, reason = '', env = process.env }
) {
  const feed = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(feedId);
  if (!feed) {
    throw new Error('Shared feed not found.');
  }

  const eventRow = db
    .prepare('SELECT * FROM extracted_events WHERE id = ? AND shared_feed_id = ?')
    .get(eventId, feedId);
  if (!eventRow) {
    throw new Error('Shared feed event not found.');
  }

  const subscribers = db
    .prepare(
      'SELECT * FROM shared_feed_subscriptions WHERE shared_feed_id = ? ORDER BY created_at ASC'
    )
    .all(feedId);

  const priorBroadcast = db
    .prepare(
      'SELECT MAX(ics_sequence) AS max_seq, COUNT(*) AS cnt FROM shared_feed_broadcasts WHERE shared_feed_id = ? AND event_id = ?'
    )
    .get(feedId, eventId);

  const priorCount = Number(priorBroadcast?.cnt || 0);
  const lastSeq = priorCount > 0 ? Number(priorBroadcast.max_seq || 0) : -1;
  const currentSeq = Number(eventRow.ics_sequence || 0);

  const targetMethod =
    (methodOverride || eventRow.ics_method || 'REQUEST').toUpperCase() === 'CANCEL'
      ? 'CANCEL'
      : 'REQUEST';

  const shouldBump =
    Boolean(bumpSequence) ||
    (priorCount > 0 && currentSeq <= lastSeq) ||
    (targetMethod === 'CANCEL' && priorCount === 0 && currentSeq === 0 && eventRow.ics_method !== 'CANCEL');

  const nextSequence = shouldBump ? Math.max(currentSeq, lastSeq) + 1 : Math.max(currentSeq, 0);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE extracted_events
    SET ics_sequence = ?,
        ics_method = ?,
        review_status = 'confirmed',
        diff_summary = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    nextSequence,
    targetMethod,
    reason || eventRow.diff_summary || '',
    now,
    eventRow.id
  );

  const updatedEvent = db.prepare('SELECT * FROM extracted_events WHERE id = ?').get(eventRow.id);

  // Deduplicate subscribers by lowercase email
  const uniqueSubs = [];
  const seenEmails = new Set();
  for (const sub of subscribers) {
    const norm = String(sub.parent_email || '').trim().toLowerCase();
    if (norm && !seenEmails.has(norm)) {
      seenEmails.add(norm);
      uniqueSubs.push(sub);
    }
  }

  const icsBundle = generateEventIcs({
    event: {
      ...updatedEvent,
      activity_name: feed.name,
    },
    household: {
      name: `${feed.name} (${feed.organizer_name || 'Organizer'})`,
      forwardingEmail: feed.forwarding_email,
    },
    parents: uniqueSubs.slice(0, 50).map((s) => ({
      id: s.id,
      name: s.parent_name,
      email: s.parent_email,
    })),
    method: targetMethod,
    sequence: nextSequence,
    reason,
  });

  const prefix =
    targetMethod === 'CANCEL'
      ? 'Feed Cancellation'
      : nextSequence > 0
        ? 'Updated Feed Invite'
        : feed.category === 'sports'
          ? 'Team Invite'
          : 'Classroom Invite';
  const subject = `${prefix}: ${updatedEvent.title}`;

  const providerStatus = getDeliveryProviderStatus(env);
  let deliveryMode = providerStatus.emailMode;
  let status = deliveryMode === 'sandbox' ? 'sandbox_broadcast' : 'sent';

  // In live provider mode, dispatch email invites (capped safely for preview latency); in sandbox, record immediately.
  if (deliveryMode !== 'sandbox' && uniqueSubs.length > 0) {
    const fromHeader = `${feed.name} via BackpackBrief <${providerStatus.emailFrom || feed.forwarding_email}>`;
    const textBody = [
      subject,
      updatedEvent.location ? `Location: ${updatedEvent.location}` : null,
      updatedEvent.action_required ? `Action Required: ${updatedEvent.action_required}` : null,
      `Shared Feed: ${feed.name} (${uniqueSubs.length} subscribed families)`,
    ]
      .filter(Boolean)
      .join('\n');

    let anyError = false;
    for (const sub of uniqueSubs.slice(0, 25)) {
      const res = await deliverEmailPayload(
        {
          from: fromHeader,
          to: sub.parent_email,
          subject,
          textBody,
          icsContent: icsBundle.icsContent,
          icsFileName: icsBundle.fileName,
          icsMethod: targetMethod,
        },
        env
      );
      if (res.status === 'provider_error_fallback') {
        anyError = true;
      }
    }
    if (anyError) {
      status = 'provider_error_fallback';
    }
  }

  const broadcastId = createId('fb');
  const recipientSample = uniqueSubs.slice(0, 6).map((s) => s.parent_email);
  const recipientCount = Math.max(uniqueSubs.length, Number(feed.member_count || 0));

  db.prepare(`
    INSERT INTO shared_feed_broadcasts (
      id, shared_feed_id, event_id, ics_method, ics_sequence, recipient_count,
      recipient_sample_json, delivery_mode, status, subject, ics_content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    broadcastId,
    feedId,
    updatedEvent.id,
    targetMethod,
    nextSequence,
    recipientCount,
    JSON.stringify(recipientSample),
    deliveryMode,
    status,
    subject,
    icsBundle.icsContent,
    now
  );

  const row = db
    .prepare(`
      SELECT b.*, e.title AS event_title
      FROM shared_feed_broadcasts b
      LEFT JOIN extracted_events e ON e.id = b.event_id
      WHERE b.id = ?
    `)
    .get(broadcastId);

  return {
    broadcast: formatFeedBroadcastRow(row),
    icsContent: icsBundle.icsContent,
    fileName: icsBundle.fileName,
    recipientCount,
    providerStatus,
  };
}

/**
 * Generate a multi-event RFC 5545 VCALENDAR (METHOD:PUBLISH) for all confirmed events in a Shared Feed.
 */
export function generateSharedFeedCalendarIcs(feed, events) {
  const dtstamp = formatIcsUtcDateTime(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BackpackBrief//Shared Feed Calendar 1.0//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(feed.name)}`,
    `X-WR-CALDESC:${escapeIcsText(`${feed.organization || 'BackpackBrief'} — Shared feed managed by ${feed.organizerName || feed.organizer_name || 'Organizer'}`)}`,
  ];

  for (const ev of events) {
    const isAllDay = Boolean(ev.allDay ?? ev.all_day);
    const startAt = ev.startAt ?? ev.start_at;
    const endAt = ev.endAt ?? ev.end_at;
    const method = (ev.icsMethod ?? ev.ics_method ?? 'REQUEST').toUpperCase();
    const status = method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED';

    const descParts = [
      ev.actionRequired || ev.action_required
        ? `ACTION REQUIRED: ${ev.actionRequired || ev.action_required}`
        : null,
      ev.description || null,
      ev.sourceQuote || ev.source_quote
        ? `Source Citation: "${ev.sourceQuote || ev.source_quote}"`
        : null,
    ].filter(Boolean);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.icsUid || ev.ics_uid || `${ev.id}@backpackbrief.app`}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`SEQUENCE:${Number(ev.icsSequence ?? ev.ics_sequence ?? 0)}`);
    lines.push(`STATUS:${status}`);
    if (isAllDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(startAt, 0)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDateOnly(endAt || startAt, 1)}`);
    } else {
      const startDate = new Date(startAt);
      const endDate =
        endAt && !Number.isNaN(new Date(endAt).getTime()) && new Date(endAt) > startDate
          ? new Date(endAt)
          : new Date(startDate.getTime() + 60 * 60 * 1000);
      lines.push(`DTSTART:${formatIcsUtcDateTime(startDate)}`);
      lines.push(`DTEND:${formatIcsUtcDateTime(endDate)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  const icsContent = `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
  return {
    icsContent,
    fileName: sanitizeIcsFilename(feed.slug || feed.name, 'REQUEST', 0),
  };
}

export function buildSharedFeedDemoBroadcasts() {
  return [
    {
      id: 'sample_feed_classroom',
      label: 'Classroom Weekly Update (Auto-Broadcast + Held Item)',
      category: 'school',
      sourceLabel: "Ms. Carter's 3rd Grade Weekly Note",
      rawText:
        'Hi 3rd Grade Families! Next Wednesday 10:00 AM–11:30 AM is our Author Visit & Poetry Showcase in the Oakridge Library—please send a snack to share! Also, optional Pizza Party setup volunteers may meet Thursday afternoon around 2:30 PM pending cafeteria availability.',
    },
    {
      id: 'sample_feed_rainout',
      label: 'Coach Rainout Field Shift (Held for Organizer 1-Tap Approval)',
      category: 'sports',
      sourceLabel: 'Coach Rivera Weather Alert',
      rawText:
        'Weather alert Wildcats families: Heavy rain tonight — Thursday 5:00 PM soccer practice is moved to Westside Turf Complex Field 4 (bring turf shoes & extra water).',
    },
  ];
}
