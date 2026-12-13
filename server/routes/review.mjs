import { Router } from 'express';
import { requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { dispatchEventToParents } from '../lib/dispatchEngine.mjs';
import { broadcastEventToSharedFeed } from '../lib/sharedFeeds.mjs';

function formatReviewEventRow(row) {
  return {
    id: row.id,
    ingestionItemId: row.ingestion_item_id,
    kidId: row.kid_id,
    kidName: row.kid_name || 'All Family',
    kidColor: row.kid_color || '#475569',
    activityId: row.activity_id,
    activityName: row.activity_name || '',
    activityCategory: row.activity_category || 'school',
    sourcePipeType: row.source_pipe_type || null,
    sourceLabel: row.source_label || '',
    sourceSender: row.source_sender || '',
    sourceRawContent: row.source_raw_content || '',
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

function getEventById(db, householdId, eventId) {
  return db
    .prepare(`
      SELECT e.*, k.name AS kid_name, k.color_hex AS kid_color,
             a.name AS activity_name, a.category AS activity_category,
             i.pipe_type AS source_pipe_type, i.source_label AS source_label,
             i.sender AS source_sender, i.raw_content AS source_raw_content
      FROM extracted_events e
      LEFT JOIN kids k ON k.id = e.kid_id
      LEFT JOIN activities a ON a.id = e.activity_id
      LEFT JOIN ingestion_items i ON i.id = e.ingestion_item_id
      WHERE e.id = ? AND e.household_id = ?
    `)
    .get(eventId, householdId);
}

function applyOptionalEdits(db, householdId, existing, body, nextReviewStatus) {
  const title =
    body.title !== undefined ? String(body.title).trim() : existing.title;
  if (!title) {
    return { error: 'Event title cannot be empty.' };
  }

  let startAt = existing.start_at;
  if (body.startAt !== undefined) {
    const d = new Date(body.startAt);
    if (Number.isNaN(d.getTime())) {
      return { error: 'Invalid start date/time.' };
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
        return { error: 'Invalid end date/time.' };
      }
      endAt = d.toISOString();
    }
  }

  const allDay =
    body.allDay !== undefined ? (body.allDay ? 1 : 0) : existing.all_day;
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

  const allowedEventTypes = new Set(['event', 'action_item', 'change_alert']);
  const eventType =
    body.eventType && allowedEventTypes.has(body.eventType)
      ? body.eventType
      : existing.event_type;

  const icsMethod =
    body.icsMethod === 'CANCEL' || body.icsMethod === 'REQUEST'
      ? body.icsMethod
      : existing.ics_method;

  let kidId = existing.kid_id;
  if (body.kidId !== undefined) {
    if (!body.kidId) {
      kidId = null;
    } else {
      const kidRow = db
        .prepare('SELECT id FROM kids WHERE id = ? AND household_id = ?')
        .get(body.kidId, householdId);
      if (!kidRow) return { error: 'Selected child was not found in this household.' };
      kidId = kidRow.id;
    }
  }

  let activityId = existing.activity_id;
  if (body.activityId !== undefined) {
    if (!body.activityId) {
      activityId = null;
    } else {
      const actRow = db
        .prepare('SELECT id FROM activities WHERE id = ? AND household_id = ?')
        .get(body.activityId, householdId);
      if (!actRow) return { error: 'Selected activity was not found in this household.' };
      activityId = actRow.id;
    }
  }

  const now = new Date().toISOString();
  const reviewStatus = nextReviewStatus || existing.review_status;

  db.prepare(`
    UPDATE extracted_events
    SET title = ?,
        start_at = ?,
        end_at = ?,
        all_day = ?,
        location = ?,
        action_required = ?,
        description = ?,
        event_type = ?,
        ics_method = ?,
        kid_id = ?,
        activity_id = ?,
        review_status = ?,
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
    eventType,
    icsMethod,
    kidId,
    activityId,
    reviewStatus,
    now,
    existing.id,
    householdId
  );

  return { ok: true };
}

export function createReviewRouter(db) {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const rows = db
      .prepare(`
        SELECT e.*, k.name AS kid_name, k.color_hex AS kid_color,
               a.name AS activity_name, a.category AS activity_category,
               i.pipe_type AS source_pipe_type, i.source_label AS source_label,
               i.sender AS source_sender, i.raw_content AS source_raw_content
        FROM extracted_events e
        LEFT JOIN kids k ON k.id = e.kid_id
        LEFT JOIN activities a ON a.id = e.activity_id
        LEFT JOIN ingestion_items i ON i.id = e.ingestion_item_id
        WHERE e.household_id = ? AND e.review_status IN ('pending_review', 'dismissed')
        ORDER BY e.updated_at DESC, e.start_at ASC
      `)
      .all(req.auth.householdId)
      .map(formatReviewEventRow);

    const pendingEvents = rows.filter((r) => r.reviewStatus === 'pending_review');
    const dismissedEvents = rows.filter((r) => r.reviewStatus === 'dismissed').slice(0, 15);

    res.json({
      pendingEvents,
      dismissedEvents,
      counts: {
        pending: pendingEvents.length,
        dismissed: dismissedEvents.length,
      },
    });
  });

  router.patch('/:eventId', (req, res) => {
    const existing = getEventById(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Review event not found.' });
    }

    const result = applyOptionalEdits(db, req.auth.householdId, existing, req.body || {}, null);
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }

    const updated = getEventById(db, req.auth.householdId, existing.id);
    return res.json({
      event: formatReviewEventRow(updated),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/:eventId/approve', async (req, res) => {
    const existing = getEventById(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Review event not found.' });
    }

    const result = applyOptionalEdits(
      db,
      req.auth.householdId,
      existing,
      req.body || {},
      'confirmed'
    );
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }

    const approvedBeforeDispatch = getEventById(db, req.auth.householdId, existing.id);
    const dispatchResult = await dispatchEventToParents(db, {
      householdId: req.auth.householdId,
      eventId: existing.id,
      methodOverride: approvedBeforeDispatch.ics_method,
      bumpSequence: false,
      reason: approvedBeforeDispatch.diff_summary || '',
    });

    // Stage 4: If this held event belongs to a Shared Feed owned by this household, broadcast to subscribed families too!
    let sharedFeedBroadcast = null;
    if (approvedBeforeDispatch.shared_feed_id) {
      const ownedFeed = db
        .prepare('SELECT id FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
        .get(approvedBeforeDispatch.shared_feed_id, req.auth.householdId);
      if (ownedFeed) {
        const bRes = await broadcastEventToSharedFeed(db, {
          feedId: ownedFeed.id,
          eventId: existing.id,
          methodOverride: approvedBeforeDispatch.ics_method,
          bumpSequence: false,
          reason: approvedBeforeDispatch.diff_summary || '',
        });
        sharedFeedBroadcast = bRes.broadcast;
      }
    }

    const updated = getEventById(db, req.auth.householdId, existing.id);
    return res.json({
      event: formatReviewEventRow(updated),
      dispatches: dispatchResult.dispatches,
      sharedFeedBroadcast,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/:eventId/dismiss', (req, res) => {
    const existing = getEventById(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Review event not found.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE extracted_events SET review_status = 'dismissed', updated_at = ? WHERE id = ? AND household_id = ?"
    ).run(now, existing.id, req.auth.householdId);

    const updated = getEventById(db, req.auth.householdId, existing.id);
    return res.json({
      event: formatReviewEventRow(updated),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/:eventId/restore', (req, res) => {
    const existing = getEventById(db, req.auth.householdId, req.params.eventId);
    if (!existing) {
      return res.status(404).json({ error: 'Review event not found.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE extracted_events SET review_status = 'pending_review', updated_at = ? WHERE id = ? AND household_id = ?"
    ).run(now, existing.id, req.auth.householdId);

    const updated = getEventById(db, req.auth.householdId, existing.id);
    return res.json({
      event: formatReviewEventRow(updated),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  return router;
}
