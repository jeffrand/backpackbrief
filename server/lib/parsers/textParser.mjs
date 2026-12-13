import crypto from 'node:crypto';

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAYS = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const HEDGE_PATTERNS = [
  { regex: /\bmight\b/i, label: 'might' },
  { regex: /\bmay\s+(?:move|shift|open|start|change|cancel|reschedule|be|need|happen)\b/i, label: 'may' },
  { regex: /\bmaybe\b/i, label: 'maybe' },
  { regex: /\btentative(?:ly)?\b/i, label: 'tentative' },
  { regex: /\bpending\b/i, label: 'pending' },
  { regex: /\btbd\b/i, label: 'TBD' },
  { regex: /\bto be determined\b/i, label: 'to be determined' },
  { regex: /\bweather\s+permitting\b/i, label: 'weather permitting' },
  { regex: /\bif\s+(?:heavy\s+)?(?:rain|storms?|weather|traffic|possible|confirmed)\b/i, label: 'conditional ("if ...")' },
  { regex: /\bpossibly\b/i, label: 'possibly' },
  { regex: /\bsubject to change\b/i, label: 'subject to change' },
  { regex: /\bnot yet confirmed\b/i, label: 'not yet confirmed' },
  { regex: /\baround\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/i, label: 'approximate time ("around ...")' },
];

const CHANGE_KEYWORDS = /\b(rainout|rained\s*out|cancel(?:led|ed)?|rescheduled|moved|relocated|delayed|shifted|early\s+dismissal|time\s+change|field\s+change)\b/i;

const ACTION_KEYWORDS = /\b(bring|wear|pack|return|turn\s+in|submit|due|deadline|permission\s+slip|order\s+form|sign\s+up|rsvp|pay|\$\d+|shirt|jersey|jerseys|cleats|shin\s+guards|lunch|volunteer|donate|books?\s+to\s+swap)\b/i;

const EVENT_SIGNAL_KEYWORDS = /\b(field\s+trip|excursion|spirit\s+day|picture\s+day|book\s+fair|science\s+night|book\s+swap|concert|recital|assembly|practice|game|match|tournament|scrimmage|meeting|orientation|chaperone|carnival|conference|dismissal|early\s+release|deadline|due|fundraiser|parade|showcase|night|club|lesson|carpool|raffle|yearbook|tie-dye|pizza\s+friday|open\s+house|tryouts?|clinic|workshop|banquet|picnic|ceremony)\b/i;

const NOISE_ONLY_REGEX = /^(?:hi|hello|dear|thanks|thank you|best|warmly|sincerely|cheers|unsubscribe|sent from|from:|to:|subject:|date:|cc:|oakridge weekly|weekly newsletter|quick reminder|have a great|see you)/i;

function normalizeDateAtLocal(year, month, day, hour = 9, minute = 0) {
  const d = new Date(year, month, day, hour, minute, 0, 0);
  return d;
}

function parseClockTime(hourStr, minStr, meridiem) {
  let hour = Number.parseInt(hourStr, 10);
  const minute = minStr ? Number.parseInt(minStr, 10) : 0;
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute > 59 || hour > 23) return null;

  if (meridiem) {
    const m = meridiem.toLowerCase();
    if (m === 'pm' && hour < 12) hour += 12;
    if (m === 'am' && hour === 12) hour = 0;
  }
  return { hour, minute };
}

export function extractTimeRange(text) {
  // Range: 5:30 PM - 7:00 PM or 9:00-11:30am or 6pm–8pm
  const rangeRegex =
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
  const rangeMatch = text.match(rangeRegex);
  if (rangeMatch) {
    const endMeridiem = rangeMatch[6];
    const startMeridiem = rangeMatch[3] || endMeridiem;
    const start = parseClockTime(rangeMatch[1], rangeMatch[2], startMeridiem);
    const end = parseClockTime(rangeMatch[4], rangeMatch[5], endMeridiem);
    if (start && end) {
      return { start, end, explicitTime: true, vagueTime: false };
    }
  }

  // Single explicit clock time: 10:00 AM, 7:45am, 12:30 PM, 6pm
  const singleRegex = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
  const singleMatch = text.match(singleRegex);
  if (singleMatch) {
    const start = parseClockTime(singleMatch[1], singleMatch[2], singleMatch[3]);
    if (start) {
      const endHour = Math.min(23, start.hour + 1);
      return {
        start,
        end: { hour: endHour, minute: start.minute },
        explicitTime: true,
        vagueTime: false,
      };
    }
  }

  // Vague time hints
  if (/\b(?:evening|night)\b/i.test(text)) {
    return { start: { hour: 18, minute: 0 }, end: { hour: 19, minute: 30 }, explicitTime: false, vagueTime: true };
  }
  if (/\b(?:afternoon|after\s+school)\b/i.test(text)) {
    return { start: { hour: 15, minute: 30 }, end: { hour: 16, minute: 30 }, explicitTime: false, vagueTime: true };
  }
  if (/\bmorning\b/i.test(text)) {
    return { start: { hour: 8, minute: 30 }, end: { hour: 10, minute: 0 }, explicitTime: false, vagueTime: true };
  }

  return { start: null, end: null, explicitTime: false, vagueTime: false };
}

export function extractDateInfo(text, referenceDate = new Date()) {
  const ref = new Date(referenceDate);
  ref.setHours(0, 0, 0, 0);

  // 1. ISO date: 2026-12-18
  const isoMatch = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    return {
      date: normalizeDateAtLocal(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])),
      explicitDate: true,
      matchedText: isoMatch[0],
    };
  }

  // 2. Month name + day (+ optional year): Dec 18, December 18th, Mar 14, 2026
  const monthNames = Object.keys(MONTHS).join('|');
  const monthDayRegex = new RegExp(
    `\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b`,
    'i'
  );
  const mdMatch = text.match(monthDayRegex);
  if (mdMatch) {
    const month = MONTHS[mdMatch[1].toLowerCase()];
    const day = Number(mdMatch[2]);
    let year = mdMatch[3] ? Number(mdMatch[3]) : ref.getFullYear();
    if (!mdMatch[3]) {
      const candidate = normalizeDateAtLocal(year, month, day);
      // If more than 60 days in the past, assume next year
      if (candidate.getTime() < ref.getTime() - 60 * 86400000) {
        year += 1;
      }
    }
    return {
      date: normalizeDateAtLocal(year, month, day),
      explicitDate: true,
      matchedText: mdMatch[0],
    };
  }

  // 3. Numeric slash date: 12/18 or 12/18/2026
  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slashMatch) {
    const month = Number(slashMatch[1]) - 1;
    const day = Number(slashMatch[2]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let year = ref.getFullYear();
      if (slashMatch[3]) {
        year = slashMatch[3].length === 2 ? 2000 + Number(slashMatch[3]) : Number(slashMatch[3]);
      }
      return {
        date: normalizeDateAtLocal(year, month, day),
        explicitDate: true,
        matchedText: slashMatch[0],
      };
    }
  }

  // 4. Today / Tomorrow
  if (/\btoday\b/i.test(text)) {
    return { date: new Date(ref), explicitDate: true, matchedText: 'today' };
  }
  if (/\btomorrow\b/i.test(text)) {
    const d = new Date(ref);
    d.setDate(d.getDate() + 1);
    return { date: d, explicitDate: true, matchedText: 'tomorrow' };
  }

  // 5. Weekday reference: (next|this) Monday..Sunday
  const weekdayNames = Object.keys(WEEKDAYS).join('|');
  const wdRegex = new RegExp(`\\b(?:(next|this)\\s+)?(${weekdayNames})\\b`, 'i');
  const wdMatch = text.match(wdRegex);
  if (wdMatch) {
    const modifier = (wdMatch[1] || '').toLowerCase();
    const targetDay = WEEKDAYS[wdMatch[2].toLowerCase()];
    const currentDay = ref.getDay();
    let delta = (targetDay - currentDay + 7) % 7;
    if (delta === 0 && modifier === 'next') delta = 7;
    else if (modifier === 'next' && delta < 4) delta += 7;
    const d = new Date(ref);
    d.setDate(d.getDate() + delta);
    return {
      date: d,
      explicitDate: true,
      matchedText: wdMatch[0],
    };
  }

  return {
    date: new Date(ref.getTime() + 2 * 86400000),
    explicitDate: false,
    matchedText: '',
  };
}

function extractLocation(text) {
  const labeled = text.match(/\b(?:Location|Where|Field|Venue)\s*:\s*([^;\n.]{3,90})/i);
  if (labeled) return labeled[1].trim();

  const prep = text.match(
    /\b(?:at|in|@|from|to)\s+((?:the\s+)?(?:[A-Z0-9][\w'&-]*\s*){1,6}(?:Gym|Cafeteria|Library|Field(?:\s*\d+)?|Park|Complex(?:\s+Field\s*\d+)?|Diamond(?:\s*[A-Z0-9]+)?|School|Elementary|Museum|Studio|Room(?:\s*[A-Z0-9]+)?|Lot|Auditorium|Center|Hall|Arena|Pool))/i
  );
  if (prep) return prep[1].trim().replace(/[.,;]+$/, '');

  const standalone = text.match(
    /\b((?:[A-Z][\w'&-]+\s+){1,4}(?:Elementary|Gym|Field\s*\d+|Park|Museum|Cafeteria|Library|Auditorium|Turf\s+Field\s*\d+|Diamond\s+[A-Z0-9]+|East\s+Lot|West\s+Lot))/i
  );
  if (standalone) return standalone[1].trim();

  return '';
}

function extractActionRequired(text) {
  const patterns = [
    /\b((?:please\s+)?(?:bring|wear|pack|return|turn\s+in|submit|rsvp|sign\s+up|order|pay|arrive)[^.\n!]{4,140})/i,
    /\b([^.\n!]{0,60}(?:permission\s+slip|order\s+form|\$\d+[^.\n!]{0,60}|due\s+by[^.\n!]{0,60}))/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      return m[1].trim().replace(/^please\s+/i, '').replace(/[.!]+$/, '');
    }
  }
  return '';
}

function cleanChatPrefix(line) {
  return line
    .replace(/^[-•*▪︎▸]\s*/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/^[A-Za-z .'-]{2,28}\s*\(\d{1,2}:\d{2}\s*(?:AM|PM)?\)\s*:\s*/i, '')
    .replace(/^(?:Coach\s+[A-Za-z]+|Room Parent|Principal\s+[A-Za-z]+|PTA)\s*:\s*/i, '')
    .trim();
}

function deriveTitle(segment, subject = '') {
  const lines = segment.split('\n').map((l) => l.trim()).filter(Boolean);
  if (
    lines.length >= 2 &&
    lines.slice(1).some((l) => /^(?:Date|When|Time|Where|Location|What to bring|Action)\s*:/i.test(l))
  ) {
    const headline = cleanChatPrefix(lines[0]);
    if (headline === headline.toUpperCase() && headline.length > 6) {
      return headline
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
        .replace(/\bPta\b/g, 'PTA')
        .replace(/\bStem\b/g, 'STEM')
        .slice(0, 82);
    }
    return headline.slice(0, 82);
  }

  const cleaned = cleanChatPrefix(segment);

  // If segment uses "Title: details..." or "Title — details..."
  const colonSplit = cleaned.match(/^([^:—–\n]{4,72})(?:\s*[:—–]\s+)/);
  if (colonSplit) {
    const lead = colonSplit[1].trim();
    if (!/^(note|reminder|heads up|quick heads up|update|fyi|ps|p\.s|hi|hello|important)$/i.test(lead)) {
      return lead.replace(/^\*+|\*+$/g, '').trim();
    }
  }

  // Remove leading weekday/date boilerplate to get a punchy event title
  let candidate = cleaned
    .replace(/^(?:reminder|heads up|quick heads up|important|fyi|update|note|please note|don't forget)\s*[:,!-]*\s*/i, '')
    .replace(/^(?:this|next)\s+(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\s*[,:-]*\s*/i, '')
    .replace(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*(?:is|at|morning|afternoon|evening)?\s*[,:-]*\s*/i, '');

  const firstClause = candidate.split(/(?:[.;!?]\s+|\s+—\s+|\s+-\s+bring\b)/i)[0].trim();
  if (firstClause.length >= 6 && firstClause.length <= 82) {
    return firstClause.charAt(0).toUpperCase() + firstClause.slice(1);
  }
  if (firstClause.length > 82) {
    return `${firstClause.slice(0, 79).trim()}…`;
  }
  return subject ? subject.slice(0, 75) : cleaned.slice(0, 75);
}

function matchKidAndActivity(text, context = {}) {
  const hay = text.toLowerCase();
  const kids = context.kids || [];
  const activities = context.activities || [];

  let matchedActivity = null;
  let matchedKid = null;

  // 1. Direct activity name or strong keyword match
  for (const act of activities) {
    const actName = (act.name || '').toLowerCase();
    if (actName && hay.includes(actName)) {
      matchedActivity = act;
      break;
    }
    const tokens = actName.split(/[^a-z0-9]+/).filter((t) => t.length >= 4 && !['grade', 'club'].includes(t));
    if (tokens.some((tok) => new RegExp(`\\b${tok}\\b`, 'i').test(hay))) {
      matchedActivity = act;
      break;
    }
  }

  // 2. Category keyword fallback if activity not matched directly
  if (!matchedActivity) {
    if (/\b(soccer|kickoff|cleats|shin guards|wildcats|turf|field)\b/i.test(hay)) {
      matchedActivity = activities.find((a) => a.category === 'sports' && /soccer|wildcat/i.test(a.name)) ||
        activities.find((a) => a.category === 'sports') || null;
    } else if (/\b(baseball|batting|diamond|little league|athletics)\b/i.test(hay)) {
      matchedActivity = activities.find((a) => /baseball|athletic|league/i.test(a.name)) ||
        activities.find((a) => a.category === 'sports') || null;
    } else if (/\b(piano|recital|music|sheet music)\b/i.test(hay)) {
      matchedActivity = activities.find((a) => a.category === 'music') || null;
    } else if (/\b(3rd\s*grade|ms\.\s*carter)\b/i.test(hay)) {
      matchedActivity = activities.find((a) => /3rd|carter/i.test(a.name)) || null;
    } else if (/\b(5th\s*grade)\b/i.test(hay)) {
      matchedActivity = activities.find((a) => /5th/i.test(a.name)) || null;
    }
  }

  // 3. Direct kid match by first name or grade
  for (const kid of kids) {
    const firstName = (kid.name || '').split(/\s+/)[0]?.toLowerCase();
    const grade = (kid.gradeOrAge || kid.grade_or_age || '').toLowerCase();
    if (firstName && new RegExp(`\\b${firstName}\\b`, 'i').test(hay)) {
      matchedKid = kid;
      break;
    }
    if (grade && hay.includes(grade)) {
      matchedKid = kid;
      break;
    }
  }

  // If activity matched and has a kidId, inherit that kid unless event is explicitly all-school
  if (!matchedKid && matchedActivity && (matchedActivity.kidId || matchedActivity.kid_id)) {
    const isAllSchool = /\b(all[\s-]school|all\s+oakridge|entire\s+school|all\s+families)\b/i.test(hay);
    if (!isAllSchool) {
      const targetId = matchedActivity.kidId || matchedActivity.kid_id;
      matchedKid = kids.find((k) => k.id === targetId) || null;
    }
  }

  return {
    kidId: context.defaultKidId !== undefined ? context.defaultKidId : (matchedKid?.id || null),
    activityId: context.defaultActivityId !== undefined ? context.defaultActivityId : (matchedActivity?.id || null),
    matchedKid: Boolean(matchedKid),
    matchedActivity: Boolean(matchedActivity),
  };
}

function splitIntoCandidateSegments(rawText) {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');
  const blocks = [];
  let currentBlock = [];

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock.join('\n'));
        currentBlock = [];
      }
      continue;
    }

    const isFieldContinuation = /^(?:Date|When|Time|Where|Location|What to bring|Action|Bring|Cost|Fee|RSVP)\s*:/i.test(trimmed);
    const looksLikeTitledLine =
      !isFieldContinuation &&
      /^[A-Z0-9][^:\n]{3,60}:\s+.+/.test(trimmed);
    const isAllCapsHeading =
      trimmed.length >= 8 &&
      trimmed.length <= 72 &&
      trimmed === trimmed.toUpperCase() &&
      /[A-Z]{4}/.test(trimmed) &&
      !trimmed.includes(':');

    const startsNewBulletOrChat =
      /^[-•*▪︎▸]\s+/.test(trimmed) ||
      /^\d+[.)]\s+/.test(trimmed) ||
      /^[A-Za-z .'-]{2,28}\s*\(\d{1,2}:\d{2}\s*(?:AM|PM)?\)\s*:/.test(trimmed) ||
      /^(?:EVENT|DEADLINE|ACTION|UPDATE|REMINDER|NOTE)\s*:/i.test(trimmed) ||
      looksLikeTitledLine;

    if (startsNewBulletOrChat && currentBlock.length > 0) {
      // Drop standalone section banner headers (like "OAKRIDGE ELEMENTARY SPRING PACKET") before titled items
      const prevOnlyBanner =
        currentBlock.length === 1 &&
        currentBlock[0] === currentBlock[0].toUpperCase() &&
        !currentBlock[0].includes(':') &&
        !extractDateInfo(currentBlock[0]).explicitDate;
      if (!prevOnlyBanner) {
        blocks.push(currentBlock.join('\n'));
      }
      currentBlock = [trimmed];
    } else if (isAllCapsHeading && currentBlock.length > 0) {
      blocks.push(currentBlock.join('\n'));
      currentBlock = [trimmed];
    } else {
      currentBlock.push(trimmed);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock.join('\n'));
  }

  // For long multi-sentence paragraphs, split into sentences while preserving exact substrings
  const segments = [];
  for (const block of blocks) {
    const linesInBlock = block.split('\n');
    const isStructuredFlyerBlock =
      linesInBlock.length >= 2 &&
      linesInBlock.some((l) => /^(?:Date|When|Time|Where|Location|What to bring|Action)\s*:/i.test(l.trim()));

    if (isStructuredFlyerBlock || block.length <= 240) {
      segments.push(block);
    } else {
      // Split on sentence boundaries so each distinct event/action in a messy paragraph becomes its own candidate
      const sentences = block.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter((s) => s.trim().length > 10);
      if (sentences.length > 1) {
        segments.push(...sentences);
      } else {
        segments.push(block);
      }
    }
  }

  return segments
    .map((s) => s.trim())
    .filter((s) => s.length >= 14 && !NOISE_ONLY_REGEX.test(s));
}

function scoreSegmentConfidence({
  explicitDate,
  explicitTime,
  vagueTime,
  location,
  actionRequired,
  matchedKidOrAct,
  hedges,
  isChangeAlert,
  isQuestion,
  allDayEventKeyword,
}) {
  let score = 70;
  const reasons = [];

  if (explicitDate) {
    score += 14;
  } else {
    score -= 16;
    reasons.push('No explicit date detected');
  }

  if (explicitTime) {
    score += 10;
  } else if (vagueTime) {
    score -= 6;
    reasons.push('Approximate time window only');
  } else if (allDayEventKeyword) {
    score += 6;
  } else {
    score -= 4;
  }

  if (location) score += 5;
  if (actionRequired) score += 4;
  if (matchedKidOrAct) score += 4;

  if (hedges.length > 0) {
    score -= Math.min(26, 15 + (hedges.length - 1) * 6);
    reasons.push(`Tentative phrasing (${hedges.map((h) => `"${h}"`).join(', ')})`);
  }

  if (isQuestion) {
    score -= 10;
    reasons.push('Phrased as question');
  }

  if (isChangeAlert && hedges.length > 0) {
    score = Math.min(score, 76);
  } else if (isChangeAlert) {
    // Concrete schedule change alerts still pause below 85 for parent review if uncertain, or stay 80 for explicit confirmation
    score = Math.min(score, 81);
    reasons.push('Schedule change/rainout alert — verify before notifying both parents');
  }

  const clamped = Math.max(25, Math.min(99, Math.round(score)));
  return {
    confidence: clamped,
    diffSummary: reasons.join(' · '),
  };
}

/**
 * Deterministically parse messy PTA emails, PDF flyers, and coach chat screenshots
 * into structured events with verbatim source citations and 0-100 confidence scores.
 */
export function parseTextIngestion({
  rawText,
  subject = '',
  sender = '',
  sourceLabel = '',
  pipeType = 'email',
  referenceDate = new Date(),
  kids = [],
  activities = [],
  defaultKidId,
  defaultActivityId,
}) {
  const fullText = String(rawText || '').trim();
  if (!fullText) {
    return { events: [], parserMode: 'deterministic' };
  }

  const segments = splitIntoCandidateSegments(fullText);
  const extracted = [];
  const seenKeys = new Set();

  for (const segment of segments) {
    const dateInfo = extractDateInfo(segment, referenceDate);
    const timeInfo = extractTimeRange(segment);
    const hasEventSignal = EVENT_SIGNAL_KEYWORDS.test(segment);
    const hasActionSignal = ACTION_KEYWORDS.test(segment);
    const hasChangeSignal = CHANGE_KEYWORDS.test(segment);

    // Filter out non-schedule chatter (must have date/time OR strong event/action/change signal)
    const signalCount =
      (dateInfo.explicitDate ? 1 : 0) +
      (timeInfo.explicitTime ? 1 : 0) +
      (hasEventSignal ? 1 : 0) +
      (hasActionSignal ? 1 : 0) +
      (hasChangeSignal ? 1 : 0);

    if (signalCount < 2 && !(dateInfo.explicitDate && (hasEventSignal || hasActionSignal || hasChangeSignal))) {
      continue;
    }

    const hedges = HEDGE_PATTERNS.filter((h) => h.regex.test(segment)).map((h) => h.label);
    const isQuestion = /\?\s*$/.test(segment);
    const allDayEventKeyword = /\b(spirit\s+day|picture\s+day|tie-dye|deadline|due\s+by|order\s+due|no\s+school|holiday)\b/i.test(segment);
    const allDay = !timeInfo.explicitTime && !timeInfo.vagueTime;

    const startDate = new Date(dateInfo.date);
    let endDate = new Date(dateInfo.date);
    if (timeInfo.start) {
      startDate.setHours(timeInfo.start.hour, timeInfo.start.minute, 0, 0);
      if (timeInfo.end) {
        endDate.setHours(timeInfo.end.hour, timeInfo.end.minute, 0, 0);
        if (endDate <= startDate) {
          endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
        }
      } else {
        endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
      }
    } else {
      startDate.setHours(8, 0, 0, 0);
      endDate.setHours(15, 0, 0, 0);
    }

    const location = extractLocation(segment);
    const actionRequired = extractActionRequired(segment);
    const title = deriveTitle(segment, subject || sourceLabel);
    const match = matchKidAndActivity(`${subject} ${sourceLabel} ${segment}`, {
      kids,
      activities,
      defaultKidId,
      defaultActivityId,
    });

    const isCancelled = /\b(cancel(?:led|ed)?|rained\s*out)\b/i.test(segment) && hedges.length === 0;
    const isChangeAlert = hasChangeSignal;
    const eventType = isChangeAlert
      ? 'change_alert'
      : actionRequired || hasActionSignal
        ? 'action_item'
        : 'event';

    const { confidence, diffSummary } = scoreSegmentConfidence({
      explicitDate: dateInfo.explicitDate,
      explicitTime: timeInfo.explicitTime,
      vagueTime: timeInfo.vagueTime,
      location,
      actionRequired,
      matchedKidOrAct: match.matchedKid || match.matchedActivity,
      hedges,
      isChangeAlert,
      isQuestion,
      allDayEventKeyword,
    });

    // Guarantee verbatim source citation from rawText
    const verbatimQuote = fullText.includes(segment)
      ? segment
      : segment.slice(0, 240);

    const dedupeKey = `${title.toLowerCase().slice(0, 32)}|${startDate.toISOString().slice(0, 13)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const uidHash = crypto
      .createHash('sha1')
      .update(`${pipeType}|${title}|${startDate.toISOString()}|${verbatimQuote.slice(0, 48)}`)
      .digest('hex')
      .slice(0, 12);

    extracted.push({
      icsUid: `bb-${pipeType}-${uidHash}@backpackbrief.app`,
      icsSequence: 0,
      icsMethod: isCancelled ? 'CANCEL' : 'REQUEST',
      kidId: match.kidId,
      activityId: match.activityId,
      title,
      eventType,
      startAt: startDate.toISOString(),
      endAt: endDate.toISOString(),
      allDay,
      location,
      actionRequired,
      description: sender
        ? `Extracted from ${sourceLabel || subject || pipeType} (${sender}).`
        : `Extracted from ${sourceLabel || subject || pipeType}.`,
      sourceQuote: verbatimQuote,
      confidence,
      reviewStatus: confidence >= 85 ? 'confirmed' : 'pending_review',
      diffSummary,
    });
  }

  // Fallback: if input was short and had meaningful text but yielded 0 items, emit 1 low-confidence review item
  if (extracted.length === 0 && fullText.length >= 12) {
    const dateInfo = extractDateInfo(fullText, referenceDate);
    const timeInfo = extractTimeRange(fullText);
    const startDate = new Date(dateInfo.date);
    if (timeInfo.start) {
      startDate.setHours(timeInfo.start.hour, timeInfo.start.minute, 0, 0);
    } else {
      startDate.setHours(9, 0, 0, 0);
    }
    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);
    const match = matchKidAndActivity(`${subject} ${sourceLabel} ${fullText}`, {
      kids,
      activities,
      defaultKidId,
      defaultActivityId,
    });
    const uidHash = crypto
      .createHash('sha1')
      .update(`${pipeType}|fallback|${fullText.slice(0, 80)}`)
      .digest('hex')
      .slice(0, 12);

    extracted.push({
      icsUid: `bb-${pipeType}-${uidHash}@backpackbrief.app`,
      icsSequence: 0,
      icsMethod: 'REQUEST',
      kidId: match.kidId,
      activityId: match.activityId,
      title: deriveTitle(fullText, subject || sourceLabel || 'Review Extracted Note'),
      eventType: ACTION_KEYWORDS.test(fullText) ? 'action_item' : 'event',
      startAt: startDate.toISOString(),
      endAt: endDate.toISOString(),
      allDay: !timeInfo.explicitTime,
      location: extractLocation(fullText),
      actionRequired: extractActionRequired(fullText),
      description: `Needs parent confirmation — limited date/time cues in ${sourceLabel || pipeType}.`,
      sourceQuote: fullText.slice(0, 260),
      confidence: 62,
      reviewStatus: 'pending_review',
      diffSummary: 'Limited structured date/time cues detected — review details before confirming',
    });
  }

  return {
    events: extracted,
    parserMode: 'deterministic',
  };
}
