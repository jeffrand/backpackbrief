import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateEventIcs,
  validateRfc5545Ics,
  foldIcsLine,
  sanitizeIcsFilename,
} from '../../server/lib/icsGenerator.mjs';
import {
  buildCalendarMimeMessage,
  getDeliveryProviderStatus,
} from '../../server/lib/dispatchEngine.mjs';
import { generateActionBrief, toLocalDateKey } from '../../server/lib/briefGenerator.mjs';

const sampleHousehold = {
  id: 'hh_test',
  name: 'Miller Family',
  forwardingEmail: 'miller-family@in.backpackbrief.app',
  timezone: 'America/New_York',
  briefTime: '07:00',
};

const sampleParents = [
  {
    id: 'par_1',
    name: 'Sarah Miller',
    email: 'sarah.miller@example.com',
    phone: '(555) 234-8910',
    receiveInvites: true,
    receiveBriefSms: true,
    receiveBriefEmail: true,
  },
  {
    id: 'par_2',
    name: 'David Miller',
    email: 'david.miller@example.com',
    phone: '(555) 234-8911',
    receiveInvites: true,
    receiveBriefSms: true,
    receiveBriefEmail: true,
  },
];

test('RFC 5545 generator emits valid METHOD:REQUEST with CRLF, 75-octet folding, ORGANIZER, and both ATTENDEEs', () => {
  const event = {
    id: 'evt_1',
    icsUid: 'evt-field-trip-1@backpackbrief.app',
    icsSequence: 0,
    icsMethod: 'REQUEST',
    title: '3rd Grade Discovery Science Museum Field Trip',
    startAt: '2026-12-15T13:30:00.000Z',
    endAt: '2026-12-15T19:15:00.000Z',
    allDay: false,
    location: 'Discovery Science Museum, 400 Oakridge Blvd; West Entrance',
    actionRequired: 'Bring signed $10 permission slip & disposable sack lunch',
    description:
      'Buses depart Oakridge Elementary promptly at 8:30 AM and return before regular dismissal. Chaperones meet in front lobby.',
    sourceQuote:
      '3rd Grade visits the Discovery Science Museum this week; please return the signed $10 field trip permission slip and pack a disposable sack lunch.',
    kidName: 'Maya Miller',
    activityName: "Ms. Carter's 3rd Grade",
  };

  const bundle = generateEventIcs({
    event,
    household: sampleHousehold,
    parents: sampleParents,
    dtstamp: new Date('2026-12-13T12:00:00.000Z'),
  });

  const validation = validateRfc5545Ics(bundle.icsContent);
  assert.equal(validation.valid, true, `RFC 5545 validation errors: ${validation.errors.join('; ')}`);

  const unfolded = validation.unfoldedLines.join('\n');
  assert.ok(unfolded.includes('METHOD:REQUEST'));
  assert.ok(unfolded.includes('STATUS:CONFIRMED'));
  assert.ok(unfolded.includes('UID:evt-field-trip-1@backpackbrief.app'));
  assert.ok(unfolded.includes('SEQUENCE:0'));
  assert.ok(unfolded.includes('DTSTART:20261215T133000Z'));
  assert.ok(unfolded.includes('DTEND:20261215T191500Z'));
  assert.ok(
    unfolded.includes(
      'ORGANIZER;CN="BackpackBrief (Miller Family)":mailto:miller-family@in.backpackbrief.app'
    )
  );
  assert.ok(unfolded.includes('mailto:sarah.miller@example.com'));
  assert.ok(unfolded.includes('mailto:david.miller@example.com'));
  assert.ok(unfolded.includes('BEGIN:VALARM'));
  assert.ok(bundle.fileName.endsWith('.ics'));
});

test('RFC 5545 generator handles SEQUENCE increments and METHOD:CANCEL with persistent UID', () => {
  const baseEvent = {
    id: 'evt_match',
    icsUid: 'wildcats-match-42@backpackbrief.app',
    icsSequence: 0,
    icsMethod: 'REQUEST',
    title: 'U10 Wildcats vs. Strikers',
    startAt: '2026-12-19T15:00:00.000Z',
    endAt: '2026-12-19T16:15:00.000Z',
    allDay: false,
    location: 'Meadowbrook Field 2',
    actionRequired: 'Bring white & navy jerseys',
  };

  const updateBundle = generateEventIcs({
    event: { ...baseEvent, location: 'Westside Turf Complex — Field 4' },
    household: sampleHousehold,
    parents: sampleParents,
    method: 'REQUEST',
    sequence: 1,
    reason: 'Moved due to heavy rain',
  });

  const updateCheck = validateRfc5545Ics(updateBundle.icsContent);
  assert.equal(updateCheck.valid, true, updateCheck.errors.join('; '));
  const updateUnfolded = updateCheck.unfoldedLines.join('\n');
  assert.ok(updateUnfolded.includes('UID:wildcats-match-42@backpackbrief.app'));
  assert.ok(updateUnfolded.includes('METHOD:REQUEST'));
  assert.ok(updateUnfolded.includes('SEQUENCE:1'));
  assert.ok(updateUnfolded.includes('Westside Turf Complex'));

  const cancelBundle = generateEventIcs({
    event: baseEvent,
    household: sampleHousehold,
    parents: sampleParents,
    method: 'CANCEL',
    sequence: 2,
    reason: 'Field closed — rained out',
  });

  const cancelCheck = validateRfc5545Ics(cancelBundle.icsContent);
  assert.equal(cancelCheck.valid, true, cancelCheck.errors.join('; '));
  const cancelUnfolded = cancelCheck.unfoldedLines.join('\n');
  assert.ok(cancelUnfolded.includes('UID:wildcats-match-42@backpackbrief.app'));
  assert.ok(cancelUnfolded.includes('METHOD:CANCEL'));
  assert.ok(cancelUnfolded.includes('STATUS:CANCELLED'));
  assert.ok(cancelUnfolded.includes('SEQUENCE:2'));
  assert.ok(cancelUnfolded.includes('TRANSP:TRANSPARENT'));
  assert.ok(!cancelUnfolded.includes('BEGIN:VALARM'));
  assert.ok(cancelUnfolded.includes('SUMMARY:CANCELLED: U10 Wildcats vs. Strikers'));
  assert.equal(
    sanitizeIcsFilename('U10 Wildcats vs. Strikers', 'CANCEL', 2),
    'u10-wildcats-vs-strikers-cancel-seq2.ics'
  );
});

test('RFC 5545 all-day events use VALUE=DATE with exclusive next-day DTEND and 75-octet folding handles UTF-8', () => {
  const allDayBundle = generateEventIcs({
    event: {
      icsUid: 'spirit-day@backpackbrief.app',
      icsSequence: 0,
      title: 'Oakridge Green & Gold Spirit Day',
      startAt: new Date(2026, 11, 18, 8, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 18, 15, 0, 0).toISOString(),
      allDay: true,
      location: 'Oakridge Elementary',
      actionRequired: 'Wear green shirt',
    },
    household: sampleHousehold,
    parents: sampleParents,
  });

  const check = validateRfc5545Ics(allDayBundle.icsContent);
  assert.equal(check.valid, true, check.errors.join('; '));
  const unfolded = check.unfoldedLines.join('\n');
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20261218'));
  assert.ok(unfolded.includes('DTEND;VALUE=DATE:20261219'));

  const longLine = `DESCRIPTION:${'🎒 Bring signed slip — '.repeat(12)}`;
  const folded = foldIcsLine(longLine);
  for (const part of folded.split('\r\n')) {
    assert.ok(Buffer.byteLength(part, 'utf8') <= 75, `Line exceeded 75 bytes: ${part}`);
  }
});

test('MIME builder and delivery provider detection respect Sandbox default and env overrides', () => {
  const sandboxStatus = getDeliveryProviderStatus({});
  assert.equal(sandboxStatus.emailMode, 'sandbox');
  assert.equal(sandboxStatus.smsMode, 'sandbox');
  assert.equal(sandboxStatus.isSandboxDefault, true);

  const resendStatus = getDeliveryProviderStatus({ RESEND_API_KEY: 're_test_123' });
  assert.equal(resendStatus.emailMode, 'resend');
  assert.equal(resendStatus.smsMode, 'sandbox');

  const smtpTwilioStatus = getDeliveryProviderStatus({
    SMTP_HOST: 'smtp.example.org',
    TWILIO_ACCOUNT_SID: 'AC123',
    TWILIO_AUTH_TOKEN: 'tok',
    TWILIO_FROM_NUMBER: '+15550001111',
  });
  assert.equal(smtpTwilioStatus.emailMode, 'smtp');
  assert.equal(smtpTwilioStatus.smsMode, 'twilio');

  const mime = buildCalendarMimeMessage({
    from: 'BackpackBrief <invites@in.backpackbrief.app>',
    to: 'sarah.miller@example.com',
    subject: 'Calendar Invite: Test',
    textBody: 'Hello',
    icsContent: 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nEND:VCALENDAR\r\n',
    icsFileName: 'test.ics',
    icsMethod: 'REQUEST',
  });
  assert.ok(mime.includes('Content-Type: text/calendar; charset="utf-8"; method=REQUEST'));
  assert.ok(mime.includes('Content-Disposition: attachment; filename="test.ics"'));
});

test('7:00 AM Action Brief generator summarizes schedule, pack/bring items, rainouts, tomorrow heads-up, and escapes HTML', () => {
  const baseNow = new Date(2026, 11, 13, 6, 30, 0);
  const todayKey = toLocalDateKey(baseNow);
  const tomorrow = new Date(2026, 11, 14, 17, 0, 0);

  const events = [
    {
      id: 'e1',
      kidId: 'kid_maya',
      kidName: 'Maya Miller',
      kidColor: '#0F766E',
      activityName: "Ms. Carter's 3rd Grade",
      title: 'Science Museum <Field Trip>',
      eventType: 'action_item',
      startAt: new Date(2026, 11, 13, 8, 30, 0).toISOString(),
      endAt: new Date(2026, 11, 13, 14, 15, 0).toISOString(),
      allDay: false,
      location: 'Discovery Science Museum',
      actionRequired: 'Bring signed $10 permission slip & sack lunch',
      icsMethod: 'REQUEST',
      icsSequence: 0,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'e2',
      kidId: 'kid_leo',
      kidName: 'Leo Miller',
      kidColor: '#B45309',
      activityName: 'Little League',
      title: 'Batting Practice',
      eventType: 'change_alert',
      startAt: new Date(2026, 11, 13, 17, 30, 0).toISOString(),
      endAt: new Date(2026, 11, 13, 19, 0, 0).toISOString(),
      allDay: false,
      location: 'Eastside Diamond B',
      actionRequired: 'Pack helmet',
      icsMethod: 'CANCEL',
      icsSequence: 1,
      reviewStatus: 'confirmed',
      diffSummary: 'Rained out — fields closed',
    },
    {
      id: 'e3',
      kidId: 'kid_maya',
      kidName: 'Maya Miller',
      kidColor: '#0F766E',
      activityName: 'U10 Wildcats',
      title: 'Wildcats Soccer Practice',
      eventType: 'event',
      startAt: tomorrow.toISOString(),
      endAt: new Date(2026, 11, 14, 18, 15, 0).toISOString(),
      allDay: false,
      location: 'Meadowbrook Field 2',
      actionRequired: 'Bring shin guards',
      icsMethod: 'REQUEST',
      icsSequence: 0,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'e4',
      kidId: 'kid_maya',
      kidName: 'Maya Miller',
      title: 'Tentative Book Fair Shift',
      eventType: 'action_item',
      startAt: tomorrow.toISOString(),
      icsMethod: 'REQUEST',
      icsSequence: 0,
      confidence: 76,
      reviewStatus: 'pending_review',
      diffSummary: 'Tentative time',
    },
  ];

  const brief = generateActionBrief({
    household: sampleHousehold,
    parents: sampleParents,
    kids: [
      { id: 'kid_maya', name: 'Maya Miller', colorHex: '#0F766E' },
      { id: 'kid_leo', name: 'Leo Miller', colorHex: '#B45309' },
    ],
    events,
    targetDate: todayKey,
    now: baseNow,
  });

  assert.equal(brief.dateKey, todayKey);
  assert.equal(brief.scheduleItems.length, 2);
  // Cancelled event's actionRequired should NOT be in packItems!
  assert.equal(brief.packItems.length, 1);
  assert.ok(brief.packItems[0].actionRequired.includes('$10 permission slip'));
  assert.equal(brief.changeAlerts.length, 1);
  assert.equal(brief.changeAlerts[0].icsMethod, 'CANCEL');
  assert.equal(brief.tomorrowPreview.length, 1);
  assert.equal(brief.pendingItems.length, 1);
  assert.equal(brief.recipients.smsParents.length, 2);
  assert.equal(brief.recipients.emailParents.length, 2);

  assert.ok(brief.smsText.includes('PACK / DO TODAY:'));
  assert.ok(brief.smsText.includes('CHANGES & RAINOUTS:'));
  assert.ok(brief.smsText.includes('CANCELLED'));
  assert.ok(brief.smsText.includes('TOMORROW:'));
  assert.ok(brief.smsSegmentCount >= 1);

  assert.ok(brief.emailSubject.includes('7:00 AM Action Brief'));
  assert.ok(brief.emailSubject.includes('Rainout/Cancel Alert'));
  assert.ok(brief.emailHtml.includes('Science Museum &lt;Field Trip&gt;'));
  assert.ok(!brief.emailHtml.includes('<Field Trip>'));

  // Quiet day check (day + 5 with no events)
  const quietDate = toLocalDateKey(new Date(2026, 11, 18, 0, 0, 0));
  const quietBrief = generateActionBrief({
    household: sampleHousehold,
    parents: sampleParents,
    kids: [],
    events,
    targetDate: quietDate,
    now: baseNow,
  });
  assert.equal(quietBrief.isQuietDay, true);
  assert.ok(quietBrief.smsText.includes('Quiet day'));
});
