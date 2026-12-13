import crypto from 'node:crypto';

function unescapeIcsText(value) {
  return String(value || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

export function unfoldIcsLines(rawIcs) {
  return String(rawIcs || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
}

export function parseIcsDateTime(rawValue, params = {}) {
  const val = String(rawValue || '').trim();
  const isDateOnly =
    params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(val);

  if (isDateOnly) {
    const m = val.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const dt = new Date(year, month, day, 8, 0, 0, 0);
    return { iso: dt.toISOString(), allDay: true };
  }

  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  const isUtc = Boolean(m[7]);

  const dt = isUtc
    ? new Date(Date.UTC(year, month, day, hour, min, sec))
    : new Date(year, month, day, hour, min, sec);

  return { iso: dt.toISOString(), allDay: false };
}

function parsePropertyLine(line) {
  const colonIdx = line.indexOf(':');
  if (colonIdx === -1) return null;
  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const parts = left.split(';');
  const name = parts[0].trim().toUpperCase();
  const params = {};
  for (let i = 1; i < parts.length; i += 1) {
    const eq = parts[i].indexOf('=');
    if (eq !== -1) {
      params[parts[i].slice(0, eq).trim().toUpperCase()] = parts[i]
        .slice(eq + 1)
        .trim()
        .replace(/^"|"$/g, '');
    }
  }
  return { name, params, value };
}

function extractActionFromDescription(description) {
  const text = String(description || '');
  const m = text.match(
    /(?:bring|wear|arrive|pack|note|uniform|reminder|jerseys?)[^.\n!]{3,140}/i
  );
  return m ? m[0].trim() : '';
}

function formatShortTime(iso, allDay) {
  if (allDay) return 'All day';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatShortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Parse RFC 5545 VCALENDAR text into structured event records with verbatim VEVENT citations.
 */
export function parseIcsContent(rawIcs) {
  const lines = unfoldIcsLines(rawIcs);
  const events = [];
  let calendarName = '';
  let inEvent = false;
  let currentProps = {};
  let currentRawLines = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.toUpperCase() === 'BEGIN:VEVENT') {
      inEvent = true;
      currentProps = {};
      currentRawLines = [line];
      continue;
    }

    if (line.toUpperCase() === 'END:VEVENT') {
      if (inEvent) {
        currentRawLines.push(line);
        const startParsed = parseIcsDateTime(
          currentProps.DTSTART?.value,
          currentProps.DTSTART?.params
        );
        if (startParsed) {
          const endParsed = currentProps.DTEND
            ? parseIcsDateTime(currentProps.DTEND.value, currentProps.DTEND.params)
            : null;
          const title = unescapeIcsText(currentProps.SUMMARY?.value || 'Untitled Calendar Event');
          const location = unescapeIcsText(currentProps.LOCATION?.value || '');
          const description = unescapeIcsText(currentProps.DESCRIPTION?.value || '');
          const status = String(currentProps.STATUS?.value || 'CONFIRMED').trim().toUpperCase();
          const sequence = Number.parseInt(currentProps.SEQUENCE?.value || '0', 10) || 0;
          const uid =
            String(currentProps.UID?.value || '').trim() ||
            `ics-${crypto
              .createHash('sha1')
              .update(`${title}|${startParsed.iso}|${location}`)
              .digest('hex')
              .slice(0, 12)}@backpackbrief.app`;

          const isCancelled =
            status === 'CANCELLED' ||
            /\b(cancel(?:led|ed)?|rained\s*out|rainout\s*cancel)\b/i.test(`${title} ${description}`);
          const isTentative =
            status === 'TENTATIVE' ||
            /\b(tbd|tentative|weather\s*permitting|pending|maybe|if\s+rain)\b/i.test(
              `${title} ${location} ${description}`
            );
          const isRainoutOrMoved =
            /\b(rainout|rain\s*out|moved|relocated|rescheduled|time\s*change|field\s*change)\b/i.test(
              `${title} ${location} ${description}`
            );

          // Concise verbatim VEVENT snippet for source citation (exact lines from raw ICS)
          const quoteLines = currentRawLines.filter((l) =>
            /^(SUMMARY|DTSTART|DTEND|LOCATION|STATUS|SEQUENCE|DESCRIPTION)/i.test(l)
          );
          const sourceQuote = quoteLines.slice(0, 6).join('\n');

          let confidence = 98;
          if (isTentative) confidence = 74;
          else if (isCancelled || isRainoutOrMoved) confidence = 80;
          else if (!location) confidence = 92;

          events.push({
            icsUid: uid,
            icsSequence: sequence,
            icsMethod: isCancelled ? 'CANCEL' : 'REQUEST',
            status,
            title,
            startAt: startParsed.iso,
            endAt: endParsed
              ? endParsed.iso
              : new Date(new Date(startParsed.iso).getTime() + 60 * 60 * 1000).toISOString(),
            allDay: startParsed.allDay,
            location,
            description,
            actionRequired: extractActionFromDescription(description),
            sourceQuote,
            confidence,
            isCancelled,
            isTentative,
            isRainoutOrMoved,
          });
        }
      }
      inEvent = false;
      currentProps = {};
      currentRawLines = [];
      continue;
    }

    const parsed = parsePropertyLine(line);
    if (!parsed) continue;

    if (!inEvent) {
      if (parsed.name === 'X-WR-CALNAME') {
        calendarName = unescapeIcsText(parsed.value);
      }
      continue;
    }

    currentRawLines.push(line);
    if (!currentProps[parsed.name]) {
      currentProps[parsed.name] = parsed;
    }
  }

  return {
    calendarName,
    events,
  };
}

function isSameTime(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) < 60 * 1000;
}

/**
 * Diff incoming parsed ICS events against previously synced household events.
 * Detects added, updated (time/location/title/rainout), cancelled, and unchanged items.
 */
export function diffIcsEventsAgainstExisting(incomingEvents, existingRows = []) {
  const byUid = new Map();
  for (const row of existingRows) {
    if (row.ics_uid) {
      byUid.set(row.ics_uid, row);
    }
  }

  const actions = [];
  const diffReport = {
    totalParsed: incomingEvents.length,
    added: 0,
    updated: 0,
    cancelled: 0,
    unchanged: 0,
    heldForReview: 0,
  };

  for (const ev of incomingEvents) {
    const existing = byUid.get(ev.icsUid);

    if (!existing) {
      const needsReview = ev.confidence < 85 || ev.isCancelled || ev.isTentative || ev.isRainoutOrMoved;
      const reviewStatus = needsReview ? 'pending_review' : 'confirmed';
      const eventType = ev.isCancelled || ev.isRainoutOrMoved
        ? 'change_alert'
        : ev.actionRequired
          ? 'action_item'
          : 'event';

      let diffSummary = '';
      if (ev.isCancelled) {
        diffSummary = 'Feed event marked CANCELLED — confirm before sending calendar cancellation';
      } else if (ev.isRainoutOrMoved) {
        diffSummary = 'Rainout / schedule change detected in sports feed — confirm update';
      } else if (ev.isTentative) {
        diffSummary = 'Tentative / TBD schedule details in feed (<85% confidence)';
      }

      if (ev.isCancelled) diffReport.cancelled += 1;
      else diffReport.added += 1;
      if (reviewStatus === 'pending_review') diffReport.heldForReview += 1;

      actions.push({
        changeType: ev.isCancelled ? 'cancelled' : 'added',
        existingId: null,
        event: {
          ...ev,
          eventType,
          reviewStatus,
          diffSummary,
        },
      });
      continue;
    }

    // Compare against previously stored event
    const changes = [];
    const wasCancelled = existing.ics_method === 'CANCEL';
    const becameCancelled = ev.isCancelled && !wasCancelled;

    if (!isSameTime(existing.start_at, ev.startAt)) {
      const oldDay = formatShortDate(existing.start_at);
      const newDay = formatShortDate(ev.startAt);
      const oldTime = formatShortTime(existing.start_at, Boolean(existing.all_day));
      const newTime = formatShortTime(ev.startAt, ev.allDay);
      if (oldDay !== newDay) {
        changes.push(`Date/time moved: ${oldDay} ${oldTime} -> ${newDay} ${newTime}`);
      } else {
        changes.push(`Time changed: ${oldTime} -> ${newTime}`);
      }
    }

    const oldLoc = (existing.location || '').trim();
    const newLoc = (ev.location || '').trim();
    if (oldLoc !== newLoc && (oldLoc || newLoc)) {
      changes.push(`Location changed: ${oldLoc || 'TBD'} -> ${newLoc || 'TBD'}`);
    }

    const oldTitle = (existing.title || '').trim();
    const newTitle = (ev.title || '').trim();
    if (oldTitle !== newTitle) {
      changes.push(`Title updated: "${oldTitle}" -> "${newTitle}"`);
    }

    if (becameCancelled) {
      changes.unshift('Event CANCELLED in sports feed (rainout/cancellation)');
    }

    const nextSequence = Math.max(
      Number(existing.ics_sequence || 0) + (changes.length > 0 ? 1 : 0),
      ev.icsSequence
    );

    if (changes.length === 0) {
      diffReport.unchanged += 1;
      actions.push({
        changeType: 'unchanged',
        existingId: existing.id,
        event: {
          ...ev,
          icsSequence: Number(existing.ics_sequence || 0),
          eventType: existing.event_type,
          reviewStatus: existing.review_status,
          diffSummary: existing.diff_summary || '',
        },
      });
      continue;
    }

    const diffSummary = changes.join(' · ');
    const changeConfidence = becameCancelled ? 78 : ev.isRainoutOrMoved ? 76 : 80;

    if (becameCancelled) {
      diffReport.cancelled += 1;
    } else {
      diffReport.updated += 1;
    }
    diffReport.heldForReview += 1;

    actions.push({
      changeType: becameCancelled ? 'cancelled' : 'updated',
      existingId: existing.id,
      event: {
        ...ev,
        icsSequence: nextSequence,
        icsMethod: becameCancelled || ev.isCancelled ? 'CANCEL' : 'REQUEST',
        eventType: 'change_alert',
        confidence: changeConfidence,
        reviewStatus: 'pending_review',
        diffSummary,
      },
    });
  }

  return { actions, diffReport };
}
