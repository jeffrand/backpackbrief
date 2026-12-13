import { Router } from 'express';
import { requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { sanitizeIcsFilename } from '../lib/icsGenerator.mjs';
import {
  dispatchEventToParents,
  formatDispatchRow,
  getDeliveryProviderStatus,
} from '../lib/dispatchEngine.mjs';

export function createDispatchesRouter(db) {
  const router = Router();
  router.use(requireAuth(db));

  // List Parent Dispatch Log entries with filtering and provider status
  router.get('/', (req, res) => {
    const channel = String(req.query.channel || 'all');
    const method = String(req.query.method || 'all').toUpperCase();
    const parentId = String(req.query.parentId || 'all');
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '60'), 10) || 60));

    const whereClauses = ['d.household_id = ?'];
    const params = [req.auth.householdId];

    if (['ics_email', 'brief_email', 'brief_sms'].includes(channel)) {
      whereClauses.push('d.channel = ?');
      params.push(channel);
    }
    if (method === 'REQUEST' || method === 'CANCEL') {
      whereClauses.push('d.ics_method = ?');
      params.push(method);
    }
    if (parentId && parentId !== 'all') {
      whereClauses.push('d.parent_id = ?');
      params.push(parentId);
    }

    const rows = db
      .prepare(`
        SELECT d.*, p.name AS parent_name, e.title AS event_title, e.ics_uid AS event_uid
        FROM calendar_dispatches d
        LEFT JOIN parents p ON p.id = d.parent_id
        LEFT JOIN extracted_events e ON e.id = d.event_id
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY d.created_at DESC, d.rowid DESC
        LIMIT ?
      `)
      .all(...params, limit)
      .map(formatDispatchRow);

    const summaryRow = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN channel = 'ics_email' AND ics_method = 'REQUEST' THEN 1 ELSE 0 END) AS ics_requests,
          SUM(CASE WHEN channel = 'ics_email' AND ics_method = 'CANCEL' THEN 1 ELSE 0 END) AS ics_cancels,
          SUM(CASE WHEN channel = 'brief_sms' THEN 1 ELSE 0 END) AS brief_sms,
          SUM(CASE WHEN channel = 'brief_email' THEN 1 ELSE 0 END) AS brief_email
        FROM calendar_dispatches
        WHERE household_id = ?
      `)
      .get(req.auth.householdId);

    return res.json({
      dispatches: rows,
      summary: {
        total: Number(summaryRow?.total || 0),
        icsRequests: Number(summaryRow?.ics_requests || 0),
        icsCancels: Number(summaryRow?.ics_cancels || 0),
        briefSms: Number(summaryRow?.brief_sms || 0),
        briefEmail: Number(summaryRow?.brief_email || 0),
      },
      providerStatus: getDeliveryProviderStatus(),
    });
  });

  // Download the exact historical .ics snapshot recorded for a specific dispatch entry
  router.get('/:dispatchId/invite.ics', (req, res) => {
    const row = db
      .prepare(`
        SELECT d.*, e.title AS event_title
        FROM calendar_dispatches d
        LEFT JOIN extracted_events e ON e.id = d.event_id
        WHERE d.id = ? AND d.household_id = ?
      `)
      .get(req.params.dispatchId, req.auth.householdId);

    if (!row) {
      return res.status(404).json({ error: 'Dispatch record not found.' });
    }
    if (!row.ics_content) {
      return res.status(400).json({ error: 'This dispatch record does not contain an .ics attachment.' });
    }

    const method = row.ics_method || 'REQUEST';
    const fileName = sanitizeIcsFilename(row.event_title || row.subject, method, row.ics_sequence);

    res.setHeader('Content-Type', `text/calendar; charset=utf-8; method=${method}`);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(row.ics_content);
  });

  // Batch-dispatch RFC 5545 invites for all confirmed week events that have not been dispatched yet
  router.post('/batch-week', async (req, res) => {
    const includeAlreadyDispatched = Boolean(req.body?.includeAlreadyDispatched);

    const confirmedEvents = db
      .prepare(`
        SELECT id, ics_method
        FROM extracted_events
        WHERE household_id = ? AND review_status = 'confirmed'
        ORDER BY start_at ASC
      `)
      .all(req.auth.householdId);

    const dispatchedEventIds = new Set(
      db
        .prepare(`
          SELECT DISTINCT event_id
          FROM calendar_dispatches
          WHERE household_id = ? AND channel = 'ics_email' AND event_id IS NOT NULL
        `)
        .all(req.auth.householdId)
        .map((r) => r.event_id)
    );

    const targets = includeAlreadyDispatched
      ? confirmedEvents
      : confirmedEvents.filter((ev) => !dispatchedEventIds.has(ev.id));

    const createdDispatches = [];
    for (const ev of targets) {
      const result = await dispatchEventToParents(db, {
        householdId: req.auth.householdId,
        eventId: ev.id,
        methodOverride: ev.ics_method,
        bumpSequence: includeAlreadyDispatched && dispatchedEventIds.has(ev.id),
      });
      createdDispatches.push(...result.dispatches);
    }

    return res.status(201).json({
      eventsDispatched: targets.length,
      dispatchesCreated: createdDispatches.length,
      dispatches: createdDispatches,
      providerStatus: getDeliveryProviderStatus(),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  return router;
}
