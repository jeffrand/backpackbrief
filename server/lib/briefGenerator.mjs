function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toLocalDateKey(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKeyToLocalDate(dateKey) {
  const m = String(dateKey || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function formatBriefTimeLabel(hhmm = '07:00') {
  const [hStr, mStr] = String(hhmm || '07:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return '7:00 AM';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${pad2(m)} ${period}`;
}

function formatTimeRange(startAt, endAt, allDay) {
  if (allDay) return 'All day';
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return '';
  const startStr = start.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!endAt) return startStr;
  const end = new Date(endAt);
  if (Number.isNaN(end.getTime())) return startStr;
  const endStr = end.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${startStr}–${endStr}`;
}

function formatStartTimeOnly(startAt, allDay) {
  if (allDay) return 'All day';
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return '';
  return start.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function computeSmsSegments(text) {
  const len = String(text || '').length;
  if (len === 0) return 0;
  if (len <= 160) return 1;
  return Math.ceil(len / 153);
}

function normalizeEvent(ev) {
  return {
    id: ev.id,
    kidId: ev.kidId ?? ev.kid_id ?? null,
    kidName: ev.kidName || ev.kid_name || 'All Family',
    kidColor: ev.kidColor || ev.kid_color || '#475569',
    activityName: ev.activityName || ev.activity_name || '',
    icsUid: ev.icsUid || ev.ics_uid || '',
    icsSequence: Number(ev.icsSequence ?? ev.ics_sequence ?? 0),
    icsMethod: (ev.icsMethod || ev.ics_method || 'REQUEST').toUpperCase(),
    title: ev.title || 'Untitled Event',
    eventType: ev.eventType || ev.event_type || 'event',
    startAt: ev.startAt || ev.start_at,
    endAt: ev.endAt || ev.end_at || null,
    allDay: Boolean(ev.allDay ?? ev.all_day),
    location: ev.location || '',
    actionRequired: ev.actionRequired ?? ev.action_required ?? '',
    sourceQuote: ev.sourceQuote ?? ev.source_quote ?? '',
    confidence: Number(ev.confidence ?? 95),
    reviewStatus: ev.reviewStatus || ev.review_status || 'confirmed',
    diffSummary: ev.diffSummary ?? ev.diff_summary ?? '',
  };
}

function formatDayChip(dateObj, todayDateObj) {
  const diffDays = Math.round(
    (dateObj.getTime() - todayDateObj.getTime()) / (24 * 60 * 60 * 1000)
  );
  const weekdayShort = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
  const monthDay = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (diffDays === 0) {
    return { label: 'Today', shortLabel: `Today · ${monthDay}`, fullLabel: `Today, ${weekdayShort} ${monthDay}` };
  }
  if (diffDays === 1) {
    return { label: 'Tomorrow', shortLabel: `Tomorrow · ${monthDay}`, fullLabel: `Tomorrow, ${weekdayShort} ${monthDay}` };
  }
  return { label: weekdayShort, shortLabel: `${weekdayShort} · ${monthDay}`, fullLabel: `${weekdayShort}, ${monthDay}` };
}

/**
 * Generate the interactive 7:00 AM Action Brief digest (structured data, concise SMS, and rich email)
 * summarizing the target day's schedule, items to pack/bring/wear, recent changes/rainouts, and tomorrow heads-up.
 */
export function generateActionBrief({
  household,
  parents = [],
  kids = [],
  events = [],
  targetDate = null,
  kidId = 'all',
  includePending = true,
  now = new Date(),
}) {
  const todayLocal = new Date(now.getTime());
  todayLocal.setHours(0, 0, 0, 0);

  const selectedDate = targetDate ? parseDateKeyToLocalDate(targetDate) : new Date(todayLocal.getTime());
  const dateKey = toLocalDateKey(selectedDate);

  const tomorrowDate = new Date(selectedDate.getTime());
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowKey = toLocalDateKey(tomorrowDate);

  const windowEndMs = selectedDate.getTime() + 4 * 24 * 60 * 60 * 1000;
  const windowStartMs = selectedDate.getTime() - 1 * 24 * 60 * 60 * 1000;

  const normalized = events.map(normalizeEvent).filter((e) => e.reviewStatus !== 'dismissed');
  const kidScoped =
    kidId && kidId !== 'all'
      ? normalized.filter((e) => e.kidId === kidId || e.kidId === null)
      : normalized;

  const confirmed = kidScoped.filter((e) => e.reviewStatus === 'confirmed');
  const pendingReview = kidScoped.filter((e) => e.reviewStatus === 'pending_review');

  // Build 7-day selector strip anchored at today
  const availableDates = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const d = new Date(todayLocal.getTime());
    d.setDate(d.getDate() + offset);
    const k = toLocalDateKey(d);
    const dayConfirmed = confirmed.filter((e) => toLocalDateKey(e.startAt) === k);
    const chip = formatDayChip(d, todayLocal);
    availableDates.push({
      dateKey: k,
      label: chip.label,
      shortLabel: chip.shortLabel,
      fullLabel: chip.fullLabel,
      eventCount: dayConfirmed.length,
      actionCount: dayConfirmed.filter((e) => Boolean(e.actionRequired) && e.icsMethod !== 'CANCEL').length,
      changeCount: dayConfirmed.filter(
        (e) => e.icsMethod === 'CANCEL' || e.eventType === 'change_alert' || e.icsSequence > 0 || Boolean(e.diffSummary)
      ).length,
    });
  }

  const dayEvents = confirmed
    .filter((e) => toLocalDateKey(e.startAt) === dateKey)
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
    });

  const scheduleItems = dayEvents.map((e) => ({
    id: e.id,
    title: e.title,
    kidId: e.kidId,
    kidName: e.kidName,
    kidColor: e.kidColor,
    activityName: e.activityName,
    startAt: e.startAt,
    endAt: e.endAt,
    allDay: e.allDay,
    timeLabel: formatTimeRange(e.startAt, e.endAt, e.allDay),
    shortTime: formatStartTimeOnly(e.startAt, e.allDay),
    location: e.location,
    actionRequired: e.actionRequired,
    icsMethod: e.icsMethod,
    icsSequence: e.icsSequence,
    isCancelled: e.icsMethod === 'CANCEL',
    diffSummary: e.diffSummary,
    sourceQuote: e.sourceQuote,
  }));

  const packItems = scheduleItems
    .filter((item) => Boolean(item.actionRequired) && !item.isCancelled)
    .map((item) => ({
      eventId: item.id,
      kidName: item.kidName,
      kidColor: item.kidColor,
      title: item.title,
      timeLabel: item.shortTime,
      actionRequired: item.actionRequired,
    }));

  // Recent changes, rainouts, cancellations & sequence-bumped updates within selected window
  const changeAlerts = confirmed
    .filter((e) => {
      const t = new Date(e.startAt).getTime();
      const inWindow = !Number.isNaN(t) && t >= windowStartMs && t <= windowEndMs;
      const isChange =
        e.icsMethod === 'CANCEL' ||
        e.eventType === 'change_alert' ||
        e.icsSequence > 0 ||
        Boolean(e.diffSummary);
      return isChange && (inWindow || toLocalDateKey(e.startAt) === dateKey);
    })
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
    .map((e) => {
      const d = new Date(e.startAt);
      const dayTag = toLocalDateKey(e.startAt) === dateKey
        ? 'Today'
        : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      return {
        eventId: e.id,
        title: e.title,
        kidName: e.kidName,
        dayTag,
        timeLabel: formatStartTimeOnly(e.startAt, e.allDay),
        location: e.location,
        icsMethod: e.icsMethod,
        icsSequence: e.icsSequence,
        summary:
          e.diffSummary ||
          (e.icsMethod === 'CANCEL'
            ? 'Cancelled — removed from parent calendars (METHOD:CANCEL)'
            : `Updated invite (SEQ ${e.icsSequence})`),
      };
    });

  const tomorrowPreview = confirmed
    .filter((e) => toLocalDateKey(e.startAt) === tomorrowKey && e.icsMethod !== 'CANCEL')
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
    .slice(0, 3)
    .map((e) => ({
      eventId: e.id,
      title: e.title,
      kidName: e.kidName,
      timeLabel: formatStartTimeOnly(e.startAt, e.allDay),
      actionRequired: e.actionRequired,
    }));

  const pendingItems = includePending
    ? pendingReview.map((e) => ({
        eventId: e.id,
        title: e.title,
        confidence: e.confidence,
        diffSummary: e.diffSummary || e.sourceQuote,
      }))
    : [];

  const briefTimeLabel = formatBriefTimeLabel(household?.briefTime || household?.brief_time || '07:00');
  const householdName = household?.name || 'Your Household';
  const selectedChip = formatDayChip(selectedDate, todayLocal);
  const longDateLabel = selectedDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const shortDateLabel = selectedDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const isQuietDay =
    scheduleItems.length === 0 && packItems.length === 0 && changeAlerts.length === 0;

  // Build concise SMS digest
  const smsLines = [`BackpackBrief ${briefTimeLabel} — ${shortDateLabel} (${householdName})`];

  if (packItems.length > 0) {
    smsLines.push('');
    smsLines.push('PACK / DO TODAY:');
    for (const p of packItems) {
      const who = p.kidName === 'All Family' ? 'Family' : p.kidName.split(' ')[0];
      smsLines.push(`• ${who}: ${p.actionRequired}`);
    }
  }

  if (scheduleItems.length > 0) {
    smsLines.push('');
    smsLines.push('SCHEDULE:');
    for (const s of scheduleItems) {
      const who = s.kidName === 'All Family' ? 'Family' : s.kidName.split(' ')[0];
      const prefix = s.isCancelled ? '[CANCELLED] ' : '';
      const loc = s.location ? ` @ ${s.location.split('(')[0].trim()}` : '';
      smsLines.push(`• ${s.shortTime} ${who} — ${prefix}${s.title}${loc}`);
    }
  } else {
    smsLines.push('');
    smsLines.push('Quiet day — no confirmed school or sports events today.');
  }

  if (changeAlerts.length > 0) {
    smsLines.push('');
    smsLines.push('CHANGES & RAINOUTS:');
    for (const c of changeAlerts.slice(0, 3)) {
      const tag = c.icsMethod === 'CANCEL' ? 'CANCELLED' : `UPDATED (SEQ ${c.icsSequence})`;
      smsLines.push(`• ${tag} (${c.dayTag}): ${c.title} — ${c.summary}`);
    }
  }

  if (pendingItems.length > 0) {
    smsLines.push('');
    smsLines.push(
      `REVIEW: ${pendingItems.length} tentative item${pendingItems.length === 1 ? '' : 's'} waiting in 1-tap Review Queue.`
    );
  }

  if (tomorrowPreview.length > 0) {
    const first = tomorrowPreview[0];
    const who = first.kidName === 'All Family' ? 'Family' : first.kidName.split(' ')[0];
    smsLines.push('');
    smsLines.push(
      `TOMORROW: ${first.timeLabel} ${who} — ${first.title}${
        tomorrowPreview.length > 1 ? ` (+${tomorrowPreview.length - 1} more)` : ''
      }`
    );
  }

  const smsText = smsLines.join('\n');
  const smsCharCount = smsText.length;
  const smsSegmentCount = computeSmsSegments(smsText);

  // Build Email subject, plain text, and clean HTML
  const headlineBits = [];
  if (changeAlerts.some((c) => c.icsMethod === 'CANCEL')) headlineBits.push('Rainout/Cancel Alert');
  else if (changeAlerts.length > 0) headlineBits.push(`${changeAlerts.length} Schedule Change${changeAlerts.length === 1 ? '' : 's'}`);
  if (packItems.length > 0) headlineBits.push(`${packItems.length} to pack`);
  if (scheduleItems.length > 0) headlineBits.push(`${scheduleItems.length} event${scheduleItems.length === 1 ? '' : 's'}`);
  if (headlineBits.length === 0) headlineBits.push('Quiet Day');

  const emailSubject = `${briefTimeLabel} Action Brief — ${shortDateLabel} (${headlineBits.join(', ')})`;

  const emailTextLines = [
    `BackpackBrief ${briefTimeLabel} Action Brief`,
    `${householdName} · ${longDateLabel}`,
    '='.repeat(48),
    '',
  ];

  if (packItems.length > 0) {
    emailTextLines.push('PACK / BRING / WEAR TODAY');
    for (const p of packItems) {
      emailTextLines.push(`  [ ] ${p.kidName} (${p.timeLabel}): ${p.actionRequired}`);
    }
    emailTextLines.push('');
  }

  emailTextLines.push("TODAY'S SCHEDULE");
  if (scheduleItems.length === 0) {
    emailTextLines.push('  No confirmed events on the calendar for this day.');
  } else {
    for (const s of scheduleItems) {
      emailTextLines.push(
        `  - ${s.timeLabel} | ${s.kidName}: ${s.isCancelled ? '[CANCELLED] ' : ''}${s.title}${
          s.location ? ` (${s.location})` : ''
        }`
      );
      if (s.actionRequired && !s.isCancelled) {
        emailTextLines.push(`    Action: ${s.actionRequired}`);
      }
    }
  }
  emailTextLines.push('');

  if (changeAlerts.length > 0) {
    emailTextLines.push('RECENT CHANGES & RAINOUTS');
    for (const c of changeAlerts) {
      emailTextLines.push(
        `  ! [${c.icsMethod} SEQ ${c.icsSequence}] ${c.dayTag} — ${c.title}: ${c.summary}`
      );
    }
    emailTextLines.push('');
  }

  if (pendingItems.length > 0) {
    emailTextLines.push(`WAITING IN 1-TAP REVIEW QUEUE (${pendingItems.length})`);
    for (const p of pendingItems) {
      emailTextLines.push(`  ? ${p.title} (${p.confidence}% match)`);
    }
    emailTextLines.push('');
  }

  if (tomorrowPreview.length > 0) {
    emailTextLines.push('HEADS-UP FOR TOMORROW');
    for (const t of tomorrowPreview) {
      emailTextLines.push(
        `  - ${t.timeLabel} | ${t.kidName}: ${t.title}${t.actionRequired ? ` — ${t.actionRequired}` : ''}`
      );
    }
    emailTextLines.push('');
  }

  emailTextLines.push(
    `Forward flyers/newsletters anytime to ${household?.forwardingEmail || household?.forwarding_email || 'your family address'}.`
  );

  const emailText = emailTextLines.join('\n');

  const htmlPackSection =
    packItems.length > 0
      ? `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:14px 16px;margin-bottom:16px;">
          <h2 style="margin:0 0 8px;font-size:14px;text-transform:uppercase;letter-spacing:0.04em;color:#92400e;">Pack, Bring &amp; Wear Today</h2>
          <ul style="margin:0;padding-left:18px;color:#17202a;">
            ${packItems
              .map(
                (p) =>
                  `<li style="margin-bottom:6px;"><strong>${escapeHtml(p.kidName)}:</strong> ${escapeHtml(p.actionRequired)} <span style="color:#64748b;font-size:12px;">(${escapeHtml(p.timeLabel)})</span></li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const htmlChangesSection =
    changeAlerts.length > 0
      ? `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px 16px;margin-bottom:16px;">
          <h2 style="margin:0 0 8px;font-size:14px;text-transform:uppercase;letter-spacing:0.04em;color:#991b1b;">Recent Changes &amp; Rainouts</h2>
          <ul style="margin:0;padding-left:18px;color:#17202a;">
            ${changeAlerts
              .map(
                (c) =>
                  `<li style="margin-bottom:6px;"><strong>[${escapeHtml(c.icsMethod)} SEQ ${c.icsSequence}] ${escapeHtml(c.dayTag)} — ${escapeHtml(c.title)}:</strong> ${escapeHtml(c.summary)}</li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const htmlScheduleItems =
    scheduleItems.length === 0
      ? `<p style="margin:0;color:#475569;">Quiet day — no confirmed school or sports events scheduled.</p>`
      : scheduleItems
          .map(
            (s) =>
              `<div style="border-left:4px solid ${escapeHtml(s.isCancelled ? '#b91c1c' : s.kidColor)};padding:8px 12px;margin-bottom:10px;background:#faf8f4;border-radius:6px;">
                <div style="font-size:12px;color:#475569;font-weight:700;">${escapeHtml(s.timeLabel)} · ${escapeHtml(s.kidName)}${s.activityName ? ` · ${escapeHtml(s.activityName)}` : ''}</div>
                <div style="font-size:15px;font-weight:700;color:#17202a;${s.isCancelled ? 'text-decoration:line-through;color:#991b1b;' : ''}">${escapeHtml(s.isCancelled ? `CANCELLED: ${s.title}` : s.title)}</div>
                ${s.location ? `<div style="font-size:13px;color:#475569;margin-top:2px;">Location: ${escapeHtml(s.location)}</div>` : ''}
                ${s.actionRequired && !s.isCancelled ? `<div style="font-size:13px;color:#0f766e;font-weight:600;margin-top:4px;">Action: ${escapeHtml(s.actionRequired)}</div>` : ''}
              </div>`
          )
          .join('');

  const htmlTomorrowSection =
    tomorrowPreview.length > 0
      ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid #e5dfd3;">
          <h2 style="margin:0 0 8px;font-size:14px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Heads-Up Tomorrow</h2>
          <ul style="margin:0;padding-left:18px;color:#334155;">
            ${tomorrowPreview
              .map(
                (t) =>
                  `<li style="margin-bottom:4px;"><strong>${escapeHtml(t.timeLabel)} (${escapeHtml(t.kidName)}):</strong> ${escapeHtml(t.title)}</li>`
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const emailHtml = `<!doctype html>
<html>
  <body style="margin:0;padding:20px;background:#faf8f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#17202a;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5dfd3;border-radius:14px;overflow:hidden;">
      <div style="background:#0f5c56;color:#ffffff;padding:18px 20px;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.85;">BackpackBrief · ${escapeHtml(briefTimeLabel)} Action Brief</div>
        <h1 style="margin:4px 0 0;font-size:20px;">${escapeHtml(householdName)} — ${escapeHtml(longDateLabel)}</h1>
      </div>
      <div style="padding:18px 20px;">
        ${htmlChangesSection}
        ${htmlPackSection}
        <h2 style="margin:0 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:0.04em;color:#0f766e;">Today&apos;s Schedule</h2>
        ${htmlScheduleItems}
        ${htmlTomorrowSection}
      </div>
    </div>
  </body>
</html>`;

  const smsParents = (parents || [])
    .filter((p) => Boolean(p.receiveBriefSms ?? p.receive_brief_sms) && String(p.phone || '').trim())
    .map((p) => ({ id: p.id, name: p.name, phone: p.phone, email: p.email }));

  const emailParents = (parents || [])
    .filter((p) => Boolean(p.receiveBriefEmail ?? p.receive_brief_email) && String(p.email || '').trim())
    .map((p) => ({ id: p.id, name: p.name, email: p.email, phone: p.phone }));

  return {
    dateKey,
    dateLabel: selectedChip.fullLabel,
    longDateLabel,
    shortDateLabel,
    briefTime: household?.briefTime || household?.brief_time || '07:00',
    briefTimeLabel,
    timezone: household?.timezone || 'America/New_York',
    householdName,
    selectedKidId: kidId || 'all',
    includePending: Boolean(includePending),
    isQuietDay,
    scheduleItems,
    packItems,
    changeAlerts,
    pendingItems,
    tomorrowPreview,
    availableDates,
    smsText,
    smsCharCount,
    smsSegmentCount,
    emailSubject,
    emailText,
    emailHtml,
    recipients: {
      smsParents,
      emailParents,
    },
    kids: (kids || []).map((k) => ({
      id: k.id,
      name: k.name,
      colorHex: k.colorHex || k.color_hex || '#0F766E',
    })),
  };
}
