import { Router } from 'express';
import { createId, requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { buildDemoSamples, resolveDemoFeedIcs } from '../lib/demoSamples.mjs';
import { extractTextFromPdfBuffer } from '../lib/parsers/pdfExtract.mjs';
import { parseWithOptionalLlm, getActiveParserMode } from '../lib/parsers/llmUpgrade.mjs';
import { parseIcsContent, diffIcsEventsAgainstExisting } from '../lib/parsers/icsParser.mjs';
import { dispatchEventToParents } from '../lib/dispatchEngine.mjs';

function stripDataUrlPrefix(b64) {
  const s = String(b64 || '').trim();
  const idx = s.indexOf('base64,');
  return idx !== -1 ? s.slice(idx + 7) : s;
}

function extractTextFromSvgDataUrl(dataUrl) {
  const raw = String(dataUrl || '');
  if (!raw.startsWith('data:image/svg+xml')) return '';
  try {
    let svgText = '';
    if (raw.includes('base64,')) {
      svgText = Buffer.from(stripDataUrlPrefix(raw), 'base64').toString('utf8');
    } else {
      svgText = decodeURIComponent(raw.slice(raw.indexOf(',') + 1));
    }
    const matches = [];
    const re = /<text[^>]*>([\s\S]*?)<\/text>/gi;
    let m;
    while ((m = re.exec(svgText)) !== null) {
      const cleaned = m[1]
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned) matches.push(cleaned);
    }
    return matches.join('\n');
  } catch {
    return '';
  }
}

function loadHouseholdContext(db, householdId) {
  const kids = db
    .prepare('SELECT id, name, grade_or_age, school_name, color_hex FROM kids WHERE household_id = ?')
    .all(householdId);
  const activities = db
    .prepare('SELECT id, kid_id, name, category, organization, feed_url FROM activities WHERE household_id = ?')
    .all(householdId);
  return { kids, activities };
}

function findMatchingActivityForFeed(activities, feedUrl, explicitActivityId) {
  if (explicitActivityId) {
    return activities.find((a) => a.id === explicitActivityId) || null;
  }
  if (!feedUrl) return null;
  const norm = feedUrl.trim().toLowerCase();
  return (
    activities.find((a) => (a.feed_url || '').trim().toLowerCase() === norm) ||
    activities.find(
      (a) =>
        (norm.includes('wildcats') && /wildcat|soccer/i.test(a.name)) ||
        (norm.includes('athletics') && /athletic|baseball|league/i.test(a.name))
    ) ||
    null
  );
}

function persistExtractedTextEvents(db, { householdId, ingestionId, events, now }) {
  const insertEvent = db.prepare(`
    INSERT INTO extracted_events (
      id, household_id, ingestion_item_id, shared_feed_id, kid_id, activity_id,
      ics_uid, ics_sequence, ics_method, title, event_type, start_at, end_at, all_day,
      location, action_required, description, source_quote, confidence, review_status,
      diff_summary, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const created = [];
  for (const ev of events) {
    const id = createId('evt');
    insertEvent.run(
      id,
      householdId,
      ingestionId,
      null,
      ev.kidId || null,
      ev.activityId || null,
      ev.icsUid,
      ev.icsSequence || 0,
      ev.icsMethod || 'REQUEST',
      ev.title,
      ev.eventType || 'event',
      ev.startAt,
      ev.endAt || null,
      ev.allDay ? 1 : 0,
      ev.location || '',
      ev.actionRequired || '',
      ev.description || '',
      ev.sourceQuote || '',
      ev.confidence,
      ev.reviewStatus,
      ev.diffSummary || '',
      now,
      now
    );
    created.push({ id, ...ev });
  }
  return created;
}

export function createIngestRouter(db) {
  const router = Router();
  router.use(requireAuth(db));

  router.get('/samples', (_req, res) => {
    res.json({
      parserMode: getActiveParserMode(),
      samples: buildDemoSamples(),
    });
  });

  router.get('/history', (req, res) => {
    const rows = db
      .prepare(`
        SELECT i.id, i.pipe_type, i.source_label, i.sender, i.subject, i.file_name,
               i.parse_status, i.parser_mode, i.created_at,
               COUNT(e.id) AS total_events,
               SUM(CASE WHEN e.review_status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_events,
               SUM(CASE WHEN e.review_status = 'pending_review' THEN 1 ELSE 0 END) AS pending_events
        FROM ingestion_items i
        LEFT JOIN extracted_events e ON e.ingestion_item_id = i.id
        WHERE i.household_id = ?
        GROUP BY i.id
        ORDER BY i.created_at DESC
        LIMIT 25
      `)
      .all(req.auth.householdId);

    res.json({
      items: rows.map((row) => ({
        id: row.id,
        pipeType: row.pipe_type,
        sourceLabel: row.source_label,
        sender: row.sender,
        subject: row.subject,
        fileName: row.file_name,
        parseStatus: row.parse_status,
        parserMode: row.parser_mode,
        createdAt: row.created_at,
        totalEvents: Number(row.total_events || 0),
        confirmedEvents: Number(row.confirmed_events || 0),
        pendingEvents: Number(row.pending_events || 0),
      })),
    });
  });

  // Pipe 1: Inbound Email & PDF Newsletter Parser
  router.post('/email', async (req, res) => {
    const {
      subject = '',
      sender = '',
      sourceLabel = '',
      rawText = '',
      fileName = '',
      fileContentBase64 = '',
      pipeType = 'email',
      kidId,
      activityId,
    } = req.body || {};

    let combinedText = String(rawText || '').trim();
    let effectivePipeType = pipeType === 'pdf' ? 'pdf' : 'email';
    const cleanFileName = String(fileName || '').trim();

    if (fileContentBase64) {
      try {
        const buf = Buffer.from(stripDataUrlPrefix(fileContentBase64), 'base64');
        const isPdf =
          cleanFileName.toLowerCase().endsWith('.pdf') ||
          buf.subarray(0, 8).toString('latin1').includes('%PDF-');
        const extracted = isPdf
          ? extractTextFromPdfBuffer(buf)
          : buf.toString('utf8').trim();
        if (isPdf) effectivePipeType = 'pdf';
        if (extracted) {
          combinedText = combinedText ? `${combinedText}\n\n${extracted}` : extracted;
        }
      } catch {
        return res.status(400).json({ error: 'Unable to decode uploaded file.' });
      }
    }

    if (!combinedText) {
      return res
        .status(400)
        .json({ error: 'Please paste email/newsletter text or upload a PDF/text file to parse.' });
    }

    const { kids, activities } = loadHouseholdContext(db, req.auth.householdId);
    const parsed = await parseWithOptionalLlm({
      rawText: combinedText,
      subject: String(subject || '').trim(),
      sender: String(sender || '').trim(),
      sourceLabel: String(sourceLabel || cleanFileName || subject || 'Inbound Newsletter').trim(),
      pipeType: effectivePipeType,
      kids,
      activities,
      defaultKidId: kidId || undefined,
      defaultActivityId: activityId || undefined,
    });

    const now = new Date().toISOString();
    const ingestionId = createId('ing');
    const resolvedLabel =
      String(sourceLabel || cleanFileName || subject || 'Inbound Email Newsletter').trim();

    db.prepare(`
      INSERT INTO ingestion_items (
        id, household_id, shared_feed_id, pipe_type, source_label, sender, subject,
        raw_content, file_name, parse_status, parser_mode, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ingestionId,
      req.auth.householdId,
      null,
      effectivePipeType,
      resolvedLabel,
      String(sender || '').trim(),
      String(subject || '').trim(),
      combinedText,
      cleanFileName,
      'parsed',
      parsed.parserMode,
      now
    );

    const created = persistExtractedTextEvents(db, {
      householdId: req.auth.householdId,
      ingestionId,
      events: parsed.events,
      now,
    });

    const autoDispatches = [];
    for (const ev of created) {
      if (ev.reviewStatus === 'confirmed') {
        const dispatchRes = await dispatchEventToParents(db, {
          householdId: req.auth.householdId,
          eventId: ev.id,
          methodOverride: ev.icsMethod || 'REQUEST',
          bumpSequence: false,
        });
        autoDispatches.push(...dispatchRes.dispatches);
      }
    }

    const confirmedCount = created.filter((e) => e.reviewStatus === 'confirmed').length;
    const pendingCount = created.filter((e) => e.reviewStatus === 'pending_review').length;

    return res.status(201).json({
      ingestionItem: {
        id: ingestionId,
        pipeType: effectivePipeType,
        sourceLabel: resolvedLabel,
        sender: String(sender || '').trim(),
        subject: String(subject || '').trim(),
        fileName: cleanFileName,
        parserMode: parsed.parserMode,
        createdAt: now,
      },
      extractedEvents: created,
      dispatches: autoDispatches,
      summary: {
        total: created.length,
        confirmed: confirmedCount,
        pendingReview: pendingCount,
        dispatched: autoDispatches.length,
      },
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  // Pipe 2: Universal .ics / webcal:// Sports Feed Poller + Change/Rainout Diff Detection
  router.post('/ics', async (req, res) => {
    const {
      feedUrl = '',
      rawIcs = '',
      sourceLabel = '',
      activityId = null,
      kidId = null,
      simulateRainout = false,
    } = req.body || {};

    let icsText = String(rawIcs || '').trim();
    let resolvedLabel = String(sourceLabel || '').trim();
    const trimmedUrl = String(feedUrl || '').trim();

    if (!icsText && trimmedUrl) {
      const demoFeed = resolveDemoFeedIcs(trimmedUrl, Boolean(simulateRainout));
      if (demoFeed) {
        icsText = demoFeed.rawIcs;
        if (!resolvedLabel) resolvedLabel = demoFeed.sourceLabel;
      } else if (/^(?:webcal|https?):\/\//i.test(trimmedUrl)) {
        const fetchUrl = trimmedUrl.replace(/^webcal:\/\//i, 'https://');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(fetchUrl, {
            signal: controller.signal,
            headers: { Accept: 'text/calendar, text/plain, */*' },
          });
          if (!resp.ok) {
            return res
              .status(400)
              .json({ error: `Could not fetch feed URL (HTTP ${resp.status}). Paste .ics content or use a demo feed.` });
          }
          icsText = (await resp.text()).trim();
        } catch {
          return res.status(400).json({
            error: 'Unable to reach remote .ics feed URL within 8s. Paste raw .ics content or run a 1-click demo feed.',
          });
        } finally {
          clearTimeout(timer);
        }
      } else {
        return res
          .status(400)
          .json({ error: 'Feed URL must start with webcal://, https://, or http://.' });
      }
    }

    if (!icsText) {
      return res
        .status(400)
        .json({ error: 'Provide a sports feed URL (webcal:// or https://) or paste .ics calendar data.' });
    }

    const parsed = parseIcsContent(icsText);
    if (parsed.events.length === 0) {
      return res
        .status(400)
        .json({ error: 'No valid VEVENT entries were found in the provided .ics calendar.' });
    }

    const { activities } = loadHouseholdContext(db, req.auth.householdId);
    const matchedActivity = findMatchingActivityForFeed(activities, trimmedUrl, activityId);
    const resolvedActivityId = activityId || matchedActivity?.id || null;
    const resolvedKidId = kidId || matchedActivity?.kid_id || null;

    if (!resolvedLabel) {
      resolvedLabel = parsed.calendarName || matchedActivity?.name || trimmedUrl || 'Sports .ics Feed';
    }

    const existingRows = db
      .prepare('SELECT * FROM extracted_events WHERE household_id = ?')
      .all(req.auth.householdId);

    const { actions, diffReport } = diffIcsEventsAgainstExisting(parsed.events, existingRows);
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
      null,
      'ics_feed',
      resolvedLabel,
      trimmedUrl || 'Uploaded .ics file',
      parsed.calendarName || resolvedLabel,
      icsText,
      '',
      'parsed',
      'deterministic',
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

    const updateEvent = db.prepare(`
      UPDATE extracted_events
      SET ingestion_item_id = ?,
          ics_sequence = ?,
          ics_method = ?,
          title = ?,
          event_type = ?,
          start_at = ?,
          end_at = ?,
          all_day = ?,
          location = ?,
          action_required = ?,
          description = ?,
          source_quote = ?,
          confidence = ?,
          review_status = ?,
          diff_summary = ?,
          updated_at = ?
      WHERE id = ? AND household_id = ?
    `);

    const persistedChanges = [];

    for (const action of actions) {
      const ev = action.event;
      if (action.changeType === 'unchanged') {
        persistedChanges.push({
          id: action.existingId,
          changeType: 'unchanged',
          ...ev,
        });
        continue;
      }

      if (action.existingId) {
        updateEvent.run(
          ingestionId,
          ev.icsSequence,
          ev.icsMethod,
          ev.title,
          ev.eventType,
          ev.startAt,
          ev.endAt,
          ev.allDay ? 1 : 0,
          ev.location,
          ev.actionRequired,
          ev.description,
          ev.sourceQuote,
          ev.confidence,
          ev.reviewStatus,
          ev.diffSummary,
          now,
          action.existingId,
          req.auth.householdId
        );
        persistedChanges.push({
          id: action.existingId,
          changeType: action.changeType,
          ...ev,
        });
      } else {
        const newId = createId('evt');
        insertEvent.run(
          newId,
          req.auth.householdId,
          ingestionId,
          null,
          resolvedKidId,
          resolvedActivityId,
          ev.icsUid,
          ev.icsSequence,
          ev.icsMethod,
          ev.title,
          ev.eventType,
          ev.startAt,
          ev.endAt,
          ev.allDay ? 1 : 0,
          ev.location,
          ev.actionRequired,
          ev.description,
          ev.sourceQuote,
          ev.confidence,
          ev.reviewStatus,
          ev.diffSummary,
          now,
          now
        );
        persistedChanges.push({
          id: newId,
          changeType: action.changeType,
          ...ev,
        });
      }
    }

    if (resolvedActivityId) {
      db.prepare(
        'UPDATE activities SET feed_last_synced_at = ?, updated_at = ? WHERE id = ? AND household_id = ?'
      ).run(now, now, resolvedActivityId, req.auth.householdId);
    }

    const autoDispatches = [];
    for (const ch of persistedChanges) {
      if (ch.changeType !== 'unchanged' && ch.reviewStatus === 'confirmed') {
        const dispatchRes = await dispatchEventToParents(db, {
          householdId: req.auth.householdId,
          eventId: ch.id,
          methodOverride: ch.icsMethod || 'REQUEST',
          bumpSequence: false,
        });
        autoDispatches.push(...dispatchRes.dispatches);
      }
    }

    return res.status(201).json({
      ingestionItem: {
        id: ingestionId,
        pipeType: 'ics_feed',
        sourceLabel: resolvedLabel,
        feedUrl: trimmedUrl,
        calendarName: parsed.calendarName,
        parserMode: 'deterministic',
        createdAt: now,
      },
      diffReport,
      changes: persistedChanges,
      dispatches: autoDispatches,
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  // Pipe 3: Paper Flyer & Team-Chat Screenshot Capture
  router.post('/flyer', async (req, res) => {
    const {
      sourceLabel = '',
      sender = '',
      captureType = 'flyer',
      rawText = '',
      imageName = '',
      imageDataUrl = '',
      kidId,
      activityId,
    } = req.body || {};

    let textToParse = String(rawText || '').trim();
    const cleanImageName = String(imageName || '').trim();

    if (!textToParse && imageDataUrl) {
      const svgText = extractTextFromSvgDataUrl(imageDataUrl);
      if (svgText) {
        textToParse = svgText;
      }
    }

    if (!textToParse && !imageDataUrl) {
      return res
        .status(400)
        .json({ error: 'Please paste flyer/team-chat text or upload a screenshot image.' });
    }

    const resolvedLabel =
      String(
        sourceLabel ||
          cleanImageName ||
          (captureType === 'chat_screenshot' ? 'Team-Chat Screenshot Capture' : 'Paper Flyer Capture')
      ).trim();

    const { kids, activities } = loadHouseholdContext(db, req.auth.householdId);

    let parsed;
    if (textToParse) {
      parsed = await parseWithOptionalLlm({
        rawText: textToParse,
        subject: resolvedLabel,
        sender: String(sender || '').trim(),
        sourceLabel: resolvedLabel,
        pipeType: 'flyer',
        kids,
        activities,
        defaultKidId: kidId || undefined,
        defaultActivityId: activityId || undefined,
      });
    } else {
      // Uploaded raster image in local deterministic mode without OCR transcript
      const fallbackStart = new Date(Date.now() + 2 * 86400000);
      fallbackStart.setHours(9, 0, 0, 0);
      const fallbackEnd = new Date(fallbackStart.getTime() + 60 * 60 * 1000);
      const labelFromFile = cleanImageName
        .replace(/\.[^.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      textToParse = `Uploaded image capture: ${cleanImageName || 'screenshot.png'} (local mode — add caption/OCR text or edit details in Review Queue)`;
      parsed = {
        parserMode: 'deterministic',
        events: [
          {
            icsUid: `bb-flyer-${createId('img')}@backpackbrief.app`,
            icsSequence: 0,
            icsMethod: 'REQUEST',
            kidId: kidId || null,
            activityId: activityId || null,
            title: labelFromFile ? `Review Capture: ${labelFromFile}` : 'Review Uploaded Flyer / Screenshot',
            eventType: 'event',
            startAt: fallbackStart.toISOString(),
            endAt: fallbackEnd.toISOString(),
            allDay: false,
            location: '',
            actionRequired: 'Verify date, time, and location from uploaded image',
            description: 'Image uploaded without live Vision API key; held in 1-tap Review Queue for quick edit.',
            sourceQuote: textToParse,
            confidence: 60,
            reviewStatus: 'pending_review',
            diffSummary: 'Image uploaded in deterministic sandbox mode — edit date/details before confirming',
          },
        ],
      };
    }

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
      null,
      'flyer',
      resolvedLabel,
      String(sender || '').trim(),
      captureType === 'chat_screenshot' ? 'Team-Chat Screenshot' : 'Paper Flyer',
      textToParse,
      cleanImageName,
      'parsed',
      parsed.parserMode,
      now
    );

    const created = persistExtractedTextEvents(db, {
      householdId: req.auth.householdId,
      ingestionId,
      events: parsed.events,
      now,
    });

    const autoDispatches = [];
    for (const ev of created) {
      if (ev.reviewStatus === 'confirmed') {
        const dispatchRes = await dispatchEventToParents(db, {
          householdId: req.auth.householdId,
          eventId: ev.id,
          methodOverride: ev.icsMethod || 'REQUEST',
          bumpSequence: false,
        });
        autoDispatches.push(...dispatchRes.dispatches);
      }
    }

    const confirmedCount = created.filter((e) => e.reviewStatus === 'confirmed').length;
    const pendingCount = created.filter((e) => e.reviewStatus === 'pending_review').length;

    return res.status(201).json({
      ingestionItem: {
        id: ingestionId,
        pipeType: 'flyer',
        sourceLabel: resolvedLabel,
        sender: String(sender || '').trim(),
        fileName: cleanImageName,
        parserMode: parsed.parserMode,
        createdAt: now,
      },
      extractedEvents: created,
      dispatches: autoDispatches,
      summary: {
        total: created.length,
        confirmed: confirmedCount,
        pendingReview: pendingCount,
        dispatched: autoDispatches.length,
      },
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  return router;
}
