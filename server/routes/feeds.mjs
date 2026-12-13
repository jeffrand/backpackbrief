import { Router } from 'express';
import { createId, extractSessionToken, requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { parseWithOptionalLlm } from '../lib/parsers/llmUpgrade.mjs';
import { generateEventIcs } from '../lib/icsGenerator.mjs';
import {
  ALLOWED_FEED_CATEGORIES,
  broadcastEventToSharedFeed,
  buildFeedForwardingEmail,
  buildSharedFeedDemoBroadcasts,
  formatFeedBroadcastRow,
  formatFeedEventRow,
  formatSharedFeedRow,
  formatSubscriberRow,
  generateSharedFeedCalendarIcs,
  generateUniqueFeedSlug,
  isValidFeedSlug,
  normalizeFeedSlug,
  shouldHoldSharedFeedEvent,
  syncFeedMemberCount,
} from '../lib/sharedFeeds.mjs';

function hydrateOwnedFeed(db, feedRow) {
  const feed = formatSharedFeedRow(feedRow);
  const subscribers = db
    .prepare(
      'SELECT * FROM shared_feed_subscriptions WHERE shared_feed_id = ? ORDER BY created_at DESC'
    )
    .all(feed.id)
    .map(formatSubscriberRow);

  const events = db
    .prepare(`
      SELECT * FROM extracted_events
      WHERE shared_feed_id = ? AND review_status != 'dismissed'
      ORDER BY start_at ASC
    `)
    .all(feed.id)
    .map(formatFeedEventRow);

  const broadcasts = db
    .prepare(`
      SELECT b.*, e.title AS event_title
      FROM shared_feed_broadcasts b
      LEFT JOIN extracted_events e ON e.id = b.event_id
      WHERE b.shared_feed_id = ?
      ORDER BY b.created_at DESC, b.rowid DESC
      LIMIT 15
    `)
    .all(feed.id)
    .map(formatFeedBroadcastRow);

  return {
    ...feed,
    subscribers,
    confirmedEvents: events.filter((e) => e.reviewStatus === 'confirmed'),
    pendingEvents: events.filter((e) => e.reviewStatus === 'pending_review'),
    broadcasts,
  };
}

function getPublicFeedPayload(db, slug) {
  const feedRow = db
    .prepare('SELECT * FROM shared_feeds WHERE slug = ?')
    .get(String(slug || '').trim().toLowerCase());
  if (!feedRow) return null;

  const feed = formatSharedFeedRow(feedRow);
  const confirmedEvents = db
    .prepare(`
      SELECT * FROM extracted_events
      WHERE shared_feed_id = ? AND review_status = 'confirmed'
      ORDER BY start_at ASC
    `)
    .all(feed.id)
    .map(formatFeedEventRow);

  const broadcastCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM shared_feed_broadcasts WHERE shared_feed_id = ?')
    .get(feed.id);

  return {
    feed: {
      id: feed.id,
      slug: feed.slug,
      name: feed.name,
      category: feed.category,
      organization: feed.organization,
      organizerName: feed.organizerName,
      forwardingEmail: feed.forwardingEmail,
      autoDispatchThreshold: feed.autoDispatchThreshold,
      memberCount: feed.memberCount,
      broadcastCount: Number(broadcastCountRow?.cnt || 0),
    },
    upcomingEvents: confirmedEvents,
  };
}

export function createFeedsRouter(db) {
  const router = Router();

  // --- PUBLIC VIRAL ONBOARDING ENDPOINTS (/join/:slug — no auth required) ---

  router.get('/public/:slug', (req, res) => {
    const payload = getPublicFeedPayload(db, req.params.slug);
    if (!payload) {
      return res.status(404).json({ error: 'Shared classroom or team feed not found.' });
    }
    return res.json(payload);
  });

  router.post('/public/:slug/join', (req, res) => {
    const feedRow = db
      .prepare('SELECT * FROM shared_feeds WHERE slug = ?')
      .get(String(req.params.slug || '').trim().toLowerCase());
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared classroom or team feed not found.' });
    }

    const parentName = String(req.body?.parentName || '').trim();
    const parentEmail = String(req.body?.parentEmail || '').trim().toLowerCase();
    const parentPhone = String(req.body?.parentPhone || '').trim();
    const kidName = String(req.body?.kidName || '').trim();
    const coParentName = String(req.body?.coParentName || '').trim();
    const coParentEmail = String(req.body?.coParentEmail || '').trim().toLowerCase();

    if (!parentName || parentName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name to join this feed.' });
    }
    if (!parentEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address for calendar invites.' });
    }
    if (coParentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(coParentEmail)) {
      return res.status(400).json({ error: 'Co-parent email address does not look valid.' });
    }

    // Optional session linking if visitor happens to be signed in
    const token = extractSessionToken(req);
    let linkedHouseholdId = null;
    if (token) {
      const sess = db
        .prepare('SELECT household_id, expires_at FROM sessions WHERE token = ?')
        .get(token);
      if (sess && new Date(sess.expires_at).getTime() > Date.now()) {
        linkedHouseholdId = sess.household_id;
      }
    }
    const now = new Date().toISOString();

    const upsertSubscriber = (name, email, phone) => {
      const existing = db
        .prepare(
          'SELECT * FROM shared_feed_subscriptions WHERE shared_feed_id = ? AND LOWER(parent_email) = ?'
        )
        .get(feedRow.id, email);

      if (existing) {
        db.prepare(`
          UPDATE shared_feed_subscriptions
          SET parent_name = ?,
              parent_phone = ?,
              kid_name = ?,
              household_id = COALESCE(household_id, ?)
          WHERE id = ?
        `).run(
          name,
          phone || existing.parent_phone,
          kidName || existing.kid_name,
          linkedHouseholdId,
          existing.id
        );
        const updated = db
          .prepare('SELECT * FROM shared_feed_subscriptions WHERE id = ?')
          .get(existing.id);
        return { row: formatSubscriberRow(updated), alreadySubscribed: true };
      }

      const subId = createId('fsub');
      db.prepare(`
        INSERT INTO shared_feed_subscriptions (
          id, shared_feed_id, household_id, parent_name, parent_email, parent_phone, kid_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(subId, feedRow.id, linkedHouseholdId, name, email, phone, kidName, now);

      const created = db
        .prepare('SELECT * FROM shared_feed_subscriptions WHERE id = ?')
        .get(subId);
      return { row: formatSubscriberRow(created), alreadySubscribed: false };
    };

    const primary = upsertSubscriber(parentName, parentEmail, parentPhone);
    let coParent = null;
    if (coParentEmail && coParentEmail !== parentEmail) {
      coParent = upsertSubscriber(coParentName || `${parentName} (Co-Parent)`, coParentEmail, '');
    }

    syncFeedMemberCount(db, feedRow.id);
    const updatedPayload = getPublicFeedPayload(db, feedRow.slug);

    return res.status(primary.alreadySubscribed ? 200 : 201).json({
      subscribed: true,
      alreadySubscribed: primary.alreadySubscribed,
      subscriber: primary.row,
      coParentSubscriber: coParent?.row || null,
      welcomeIcsCount: updatedPayload.upcomingEvents.length,
      feed: updatedPayload.feed,
      upcomingEvents: updatedPayload.upcomingEvents,
    });
  });

  router.get('/public/:slug/events/:eventId/invite.ics', (req, res) => {
    const feedRow = db
      .prepare('SELECT * FROM shared_feeds WHERE slug = ?')
      .get(String(req.params.slug || '').trim().toLowerCase());
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }

    const eventRow = db
      .prepare(
        "SELECT * FROM extracted_events WHERE id = ? AND shared_feed_id = ? AND review_status = 'confirmed'"
      )
      .get(req.params.eventId, feedRow.id);
    if (!eventRow) {
      return res.status(404).json({ error: 'Confirmed feed event not found.' });
    }

    const ics = generateEventIcs({
      event: { ...eventRow, activity_name: feedRow.name },
      household: {
        name: `${feedRow.name} (${feedRow.organizer_name || 'Organizer'})`,
        forwardingEmail: feedRow.forwarding_email,
      },
      parents: [],
      method: eventRow.ics_method || 'REQUEST',
      sequence: Number(eventRow.ics_sequence || 0),
    });

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8; method=' + ics.method);
    res.setHeader('Content-Disposition', `attachment; filename="${ics.fileName}"`);
    return res.send(ics.icsContent);
  });

  router.get('/public/:slug/calendar.ics', (req, res) => {
    const payload = getPublicFeedPayload(db, req.params.slug);
    if (!payload) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }
    const calendar = generateSharedFeedCalendarIcs(payload.feed, payload.upcomingEvents);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${calendar.fileName}"`);
    return res.send(calendar.icsContent);
  });

  // --- AUTHENTICATED ORGANIZER FEED HUB ENDPOINTS ---

  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    const ownedRows = db
      .prepare('SELECT * FROM shared_feeds WHERE owner_household_id = ? ORDER BY created_at ASC')
      .all(req.auth.householdId);
    const ownedFeeds = ownedRows.map((row) => hydrateOwnedFeed(db, row));

    const joinedRows = db
      .prepare(`
        SELECT DISTINCT f.*
        FROM shared_feeds f
        INNER JOIN shared_feed_subscriptions s ON s.shared_feed_id = f.id
        WHERE s.household_id = ? AND f.owner_household_id != ?
        ORDER BY f.name ASC
      `)
      .all(req.auth.householdId, req.auth.householdId)
      .map(formatSharedFeedRow);

    return res.json({
      ownedFeeds,
      joinedFeeds: joinedRows,
      demoBroadcasts: buildSharedFeedDemoBroadcasts(),
    });
  });

  router.post('/', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const organization = String(req.body?.organization || '').trim();
    const organizerName = String(req.body?.organizerName || '').trim() || req.auth.fullName;
    const rawCategory = String(req.body?.category || 'school').trim().toLowerCase();
    const category = ALLOWED_FEED_CATEGORIES.has(rawCategory) ? rawCategory : 'school';
    const rawThreshold = Number.parseInt(String(req.body?.autoDispatchThreshold ?? 85), 10);
    const autoDispatchThreshold = Number.isFinite(rawThreshold)
      ? Math.min(99, Math.max(50, rawThreshold))
      : 85;

    if (!name || name.length < 3) {
      return res.status(400).json({ error: 'Feed name must be at least 3 characters.' });
    }

    let slug;
    let forwardingEmail;
    if (req.body?.slug && String(req.body.slug).trim()) {
      const normalized = normalizeFeedSlug(req.body.slug);
      if (!isValidFeedSlug(normalized)) {
        return res.status(400).json({
          error: 'Slug must be 3–48 lowercase letters, numbers, or hyphens.',
        });
      }
      const existing = db.prepare('SELECT id FROM shared_feeds WHERE slug = ?').get(normalized);
      if (existing) {
        return res.status(409).json({ error: `Feed link "./join/${normalized}" is already taken.` });
      }
      slug = normalized;
      forwardingEmail = buildFeedForwardingEmail(slug);
    } else {
      const generated = generateUniqueFeedSlug(db, name);
      slug = generated.slug;
      forwardingEmail = generated.forwardingEmail;
    }

    const feedId = createId('feed');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO shared_feeds (
        id, owner_household_id, slug, name, category, organization,
        forwarding_email, organizer_name, auto_dispatch_threshold, member_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      feedId,
      req.auth.householdId,
      slug,
      name,
      category,
      organization,
      forwardingEmail,
      organizerName,
      autoDispatchThreshold,
      1,
      now,
      now
    );

    // Seed owner parent as first subscribed family
    const ownerParent = db
      .prepare('SELECT * FROM parents WHERE household_id = ? ORDER BY slot ASC LIMIT 1')
      .get(req.auth.householdId);
    if (ownerParent && ownerParent.email) {
      db.prepare(`
        INSERT INTO shared_feed_subscriptions (
          id, shared_feed_id, household_id, parent_name, parent_email, parent_phone, kid_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        createId('fsub'),
        feedId,
        req.auth.householdId,
        ownerParent.name,
        ownerParent.email,
        ownerParent.phone || '',
        '',
        now
      );
      syncFeedMemberCount(db, feedId);
    }

    const createdRow = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(feedId);
    return res.status(201).json({
      feed: hydrateOwnedFeed(db, createdRow),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.patch('/:feedId', (req, res) => {
    const existing = db
      .prepare('SELECT * FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    if (!name || name.length < 3) {
      return res.status(400).json({ error: 'Feed name must be at least 3 characters.' });
    }

    const organization =
      req.body?.organization !== undefined
        ? String(req.body.organization).trim()
        : existing.organization;
    const organizerName =
      req.body?.organizerName !== undefined
        ? String(req.body.organizerName).trim()
        : existing.organizer_name;
    const rawCat =
      req.body?.category !== undefined ? String(req.body.category).trim().toLowerCase() : existing.category;
    const category = ALLOWED_FEED_CATEGORIES.has(rawCat) ? rawCat : existing.category;
    const rawThreshold =
      req.body?.autoDispatchThreshold !== undefined
        ? Number.parseInt(String(req.body.autoDispatchThreshold), 10)
        : existing.auto_dispatch_threshold;
    const autoDispatchThreshold = Number.isFinite(rawThreshold)
      ? Math.min(99, Math.max(50, rawThreshold))
      : existing.auto_dispatch_threshold;

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE shared_feeds
      SET name = ?, category = ?, organization = ?, organizer_name = ?, auto_dispatch_threshold = ?, updated_at = ?
      WHERE id = ? AND owner_household_id = ?
    `).run(
      name,
      category,
      organization,
      organizerName,
      autoDispatchThreshold,
      now,
      existing.id,
      req.auth.householdId
    );

    const updated = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(existing.id);
    return res.json({
      feed: hydrateOwnedFeed(db, updated),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.delete('/:feedId', (req, res) => {
    const existing = db
      .prepare('SELECT id FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!existing) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }
    db.prepare('DELETE FROM shared_feeds WHERE id = ? AND owner_household_id = ?').run(
      existing.id,
      req.auth.householdId
    );
    return res.json({
      deleted: true,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.delete('/:feedId/subscribers/:subId', (req, res) => {
    const feedRow = db
      .prepare('SELECT * FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }

    const sub = db
      .prepare('SELECT id FROM shared_feed_subscriptions WHERE id = ? AND shared_feed_id = ?')
      .get(req.params.subId, feedRow.id);
    if (!sub) {
      return res.status(404).json({ error: 'Subscriber not found.' });
    }

    db.prepare('DELETE FROM shared_feed_subscriptions WHERE id = ?').run(sub.id);
    syncFeedMemberCount(db, feedRow.id);

    const updated = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(feedRow.id);
    return res.json({
      feed: hydrateOwnedFeed(db, updated),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  /**
   * Parse an update into a Shared Feed with Trust Gating:
   * - High-confidence (>= feed.auto_dispatch_threshold) non-rainout items auto-broadcast to all subscribed families.
   * - Low-confidence (< threshold) or rainout/change alerts hold in the organizer 1-tap Review Queue.
   */
  router.post('/:feedId/broadcast', async (req, res) => {
    const feedRow = db
      .prepare('SELECT * FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }

    const rawText = String(req.body?.rawText || '').trim();
    const sourceLabel = String(req.body?.sourceLabel || `${feedRow.name} Organizer Update`).trim();
    if (!rawText || rawText.length < 10) {
      return res.status(400).json({ error: 'Please paste an update message to parse and broadcast.' });
    }

    const kids = db
      .prepare('SELECT id, name, grade_or_age, school_name, color_hex FROM kids WHERE household_id = ?')
      .all(req.auth.householdId);
    const activities = db
      .prepare('SELECT id, kid_id, name, category, organization, feed_url FROM activities WHERE household_id = ?')
      .all(req.auth.householdId);

    const parsed = await parseWithOptionalLlm({
      rawText,
      subject: sourceLabel,
      sender: feedRow.organizer_name || req.auth.fullName,
      pipeType: 'email',
      kids,
      activities,
    });

    const now = new Date().toISOString();
    const ingestionId = createId('ing');
    db.prepare(`
      INSERT INTO ingestion_items (
        id, household_id, shared_feed_id, pipe_type, source_label, sender, subject,
        raw_content, file_name, parse_status, parser_mode, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ingestionId,
      req.auth.householdId,
      feedRow.id,
      'email',
      sourceLabel,
      feedRow.organizer_name || req.auth.fullName,
      sourceLabel,
      rawText,
      '',
      'parsed',
      parsed.parserMode || 'deterministic',
      now
    );

    const insertEvent = db.prepare(`
      INSERT INTO extracted_events (
        id, household_id, ingestion_item_id, shared_feed_id, kid_id, activity_id,
        ics_uid, ics_sequence, ics_method, title, event_type, start_at, end_at, all_day,
        location, action_required, description, source_quote, confidence, review_status,
        diff_summary, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const autoDispatched = [];
    const heldForReview = [];
    const threshold = Number(feedRow.auto_dispatch_threshold ?? 85);

    for (const ev of parsed.events) {
      const gate = shouldHoldSharedFeedEvent(ev, threshold);
      const reviewStatus = gate.hold ? 'pending_review' : 'confirmed';
      const eventId = createId('evt');
      const diffSummary = ev.diffSummary || (gate.hold ? gate.reason : '');

      insertEvent.run(
        eventId,
        req.auth.householdId,
        ingestionId,
        feedRow.id,
        ev.kidId || null,
        ev.activityId || null,
        ev.icsUid || `${eventId}@backpackbrief.app`,
        0,
        ev.icsMethod || 'REQUEST',
        ev.title,
        ev.eventType || (gate.hold ? 'change_alert' : 'event'),
        ev.startAt,
        ev.endAt || null,
        ev.allDay ? 1 : 0,
        ev.location || '',
        ev.actionRequired || '',
        ev.description || '',
        ev.sourceQuote || '',
        Number(ev.confidence || 80),
        reviewStatus,
        diffSummary,
        now,
        now
      );

      if (gate.hold) {
        const heldRow = db.prepare('SELECT * FROM extracted_events WHERE id = ?').get(eventId);
        heldForReview.push(formatFeedEventRow(heldRow));
      } else {
        const broadcastResult = await broadcastEventToSharedFeed(db, {
          feedId: feedRow.id,
          eventId,
          methodOverride: ev.icsMethod || 'REQUEST',
        });
        const confirmedRow = db.prepare('SELECT * FROM extracted_events WHERE id = ?').get(eventId);
        autoDispatched.push({
          event: formatFeedEventRow(confirmedRow),
          broadcast: broadcastResult.broadcast,
        });
      }
    }

    const refreshedFeed = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(feedRow.id);
    return res.status(201).json({
      feed: hydrateOwnedFeed(db, refreshedFeed),
      autoDispatched,
      heldForReview,
      summary: {
        totalParsed: parsed.events.length,
        autoBroadcastCount: autoDispatched.length,
        heldCount: heldForReview.length,
        recipientCount: refreshedFeed.member_count,
      },
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  /**
   * Organizer 1-tap approve & broadcast a held feed event (or re-broadcast an updated/cancelled event)
   * to all subscribed families.
   */
  router.post('/:feedId/events/:eventId/broadcast', async (req, res) => {
    const feedRow = db
      .prepare('SELECT * FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }

    const eventRow = db
      .prepare('SELECT * FROM extracted_events WHERE id = ? AND shared_feed_id = ?')
      .get(req.params.eventId, feedRow.id);
    if (!eventRow) {
      return res.status(404).json({ error: 'Feed event not found.' });
    }

    const method = req.body?.method === 'CANCEL' ? 'CANCEL' : 'REQUEST';
    const reason = String(req.body?.reason || eventRow.diff_summary || '').trim();
    const bumpSequence = Boolean(req.body?.bumpSequence);

    const result = await broadcastEventToSharedFeed(db, {
      feedId: feedRow.id,
      eventId: eventRow.id,
      methodOverride: method,
      bumpSequence,
      reason,
    });

    const refreshedFeed = db.prepare('SELECT * FROM shared_feeds WHERE id = ?').get(feedRow.id);
    return res.json({
      feed: hydrateOwnedFeed(db, refreshedFeed),
      broadcast: result.broadcast,
      recipientCount: result.recipientCount,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.get('/:feedId/broadcasts/:broadcastId/invite.ics', (req, res) => {
    const feedRow = db
      .prepare('SELECT id FROM shared_feeds WHERE id = ? AND owner_household_id = ?')
      .get(req.params.feedId, req.auth.householdId);
    if (!feedRow) {
      return res.status(404).json({ error: 'Shared feed not found.' });
    }
    const row = db
      .prepare('SELECT * FROM shared_feed_broadcasts WHERE id = ? AND shared_feed_id = ?')
      .get(req.params.broadcastId, feedRow.id);
    if (!row || !row.ics_content) {
      return res.status(404).json({ error: 'Broadcast .ics payload not found.' });
    }
    res.setHeader('Content-Type', `text/calendar; charset=utf-8; method=${row.ics_method}`);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="feed-broadcast-${row.ics_method.toLowerCase()}-seq${row.ics_sequence}.ics"`
    );
    return res.send(row.ics_content);
  });

  return router;
}
