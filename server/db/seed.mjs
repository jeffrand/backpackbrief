import { hashPassword } from '../lib/auth.mjs';
import { generateEventIcs } from '../lib/icsGenerator.mjs';

export const DEMO_HOUSEHOLD_ID = 'hh_demo_miller';
export const DEMO_USER_ID = 'usr_demo_miller';
export const DEMO_EMAIL = 'demo@backpackbrief.app';
export const DEMO_PASSWORD = 'demo1234';

function makeLocalIso(dayOffset, hour, minute = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export function seedDemoHousehold(db) {
  const existing = db
    .prepare('SELECT id FROM households WHERE id = ?')
    .get(DEMO_HOUSEHOLD_ID);

  if (existing) {
    return;
  }

  const now = new Date().toISOString();
  const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO households (
      id, name, forwarding_local_part, forwarding_email, timezone, brief_time,
      onboarding_completed, onboarding_step, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    DEMO_HOUSEHOLD_ID,
    'Miller Family',
    'miller-family',
    'miller-family@in.backpackbrief.app',
    'America/New_York',
    '07:00',
    1,
    3,
    1,
    now,
    now
  );

  db.prepare(`
    INSERT INTO users (id, household_id, email, password_hash, full_name, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    DEMO_USER_ID,
    DEMO_HOUSEHOLD_ID,
    DEMO_EMAIL,
    hashPassword(DEMO_PASSWORD),
    'Sarah Miller',
    'owner',
    now
  );

  const insertParent = db.prepare(`
    INSERT INTO parents (
      id, household_id, slot, name, email, phone,
      receive_invites, receive_brief_sms, receive_brief_email, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertParent.run(
    'par_demo_sarah',
    DEMO_HOUSEHOLD_ID,
    1,
    'Sarah Miller',
    'sarah.miller@example.com',
    '(555) 234-8910',
    1,
    1,
    1,
    now,
    now
  );

  insertParent.run(
    'par_demo_david',
    DEMO_HOUSEHOLD_ID,
    2,
    'David Miller',
    'david.miller@example.com',
    '(555) 234-8911',
    1,
    1,
    1,
    now,
    now
  );

  const insertKid = db.prepare(`
    INSERT INTO kids (id, household_id, name, grade_or_age, school_name, color_hex, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertKid.run(
    'kid_demo_maya',
    DEMO_HOUSEHOLD_ID,
    'Maya Miller',
    '3rd Grade',
    'Oakridge Elementary',
    '#0F766E',
    now,
    now
  );

  insertKid.run(
    'kid_demo_leo',
    DEMO_HOUSEHOLD_ID,
    'Leo Miller',
    '5th Grade',
    'Oakridge Elementary',
    '#B45309',
    now,
    now
  );

  const insertActivity = db.prepare(`
    INSERT INTO activities (
      id, household_id, kid_id, name, category, organization, feed_url, feed_last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertActivity.run(
    'act_demo_ms_carter',
    DEMO_HOUSEHOLD_ID,
    'kid_demo_maya',
    "Ms. Carter's 3rd Grade",
    'school',
    'Oakridge Elementary',
    '',
    null,
    now,
    now
  );

  insertActivity.run(
    'act_demo_wildcats',
    DEMO_HOUSEHOLD_ID,
    'kid_demo_maya',
    'U10 Wildcats Soccer',
    'sports',
    'Metro Youth Soccer',
    'webcal://demo.teamsnap.local/u10-wildcats.ics',
    now,
    now,
    now
  );

  insertActivity.run(
    'act_demo_5th_grade',
    DEMO_HOUSEHOLD_ID,
    'kid_demo_leo',
    'Oakridge 5th Grade',
    'school',
    'Oakridge Elementary',
    '',
    null,
    now,
    now
  );

  insertActivity.run(
    'act_demo_baseball',
    DEMO_HOUSEHOLD_ID,
    'kid_demo_leo',
    'Little League Athletics',
    'sports',
    'Eastside Little League',
    'webcal://demo.gamechanger.local/eastside-athletics.ics',
    now,
    now,
    now
  );

  insertActivity.run(
    'act_demo_piano',
    DEMO_HOUSEHOLD_ID,
    'kid_demo_leo',
    'Piano Lessons',
    'music',
    'Cedar Music Studio',
    '',
    null,
    now,
    now
  );

  const insertFeed = db.prepare(`
    INSERT INTO shared_feeds (
      id, owner_household_id, slug, name, category, organization,
      forwarding_email, organizer_name, auto_dispatch_threshold, member_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertFeed.run(
    'feed_demo_carter',
    DEMO_HOUSEHOLD_ID,
    'ms-carter-3rd-grade',
    "Ms. Carter's 3rd Grade",
    'school',
    'Oakridge Elementary',
    'feed-ms-carter-3rd@in.backpackbrief.app',
    'Sarah Miller (Room Parent)',
    85,
    22,
    now,
    now
  );

  insertFeed.run(
    'feed_demo_wildcats',
    DEMO_HOUSEHOLD_ID,
    'u10-wildcats-soccer',
    'U10 Wildcats Soccer',
    'sports',
    'Metro Youth Soccer',
    'feed-u10-wildcats@in.backpackbrief.app',
    'Coach Rivera',
    85,
    18,
    now,
    now
  );

  const insertFeedSub = db.prepare(`
    INSERT INTO shared_feed_subscriptions (
      id, shared_feed_id, household_id, parent_name, parent_email, parent_phone, kid_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertFeedSub.run(
    'fsub_demo_1',
    'feed_demo_carter',
    DEMO_HOUSEHOLD_ID,
    'Sarah Miller',
    'sarah.miller@example.com',
    '(555) 234-8910',
    'Maya Miller',
    now
  );

  const seededCarterFamilies = [
    ['Elena Alvarez', 'elena.alvarez@example.com', '(555) 310-1001', 'Mateo Alvarez'],
    ['Marcus Bennett', 'marcus.bennett@example.com', '(555) 310-1002', 'Chloe Bennett'],
    ['Priya Chakraborty', 'priya.c@example.com', '(555) 310-1003', 'Rohan Chakraborty'],
    ['Hannah Donovan', 'hannah.donovan@example.com', '(555) 310-1004', 'Owen Donovan'],
    ['Devon Ellis', 'devon.ellis@example.com', '(555) 310-1005', 'Nora Ellis'],
    ['Keiko Fujimoto', 'keiko.fujimoto@example.com', '(555) 310-1006', 'Kenji Fujimoto'],
    ['Carlos Gomez', 'carlos.gomez@example.com', '(555) 310-1007', 'Sofia Gomez'],
    ['Rachel Harper', 'rachel.harper@example.com', '(555) 310-1008', 'Liam Harper'],
    ['Tariq Ibrahim', 'tariq.ibrahim@example.com', '(555) 310-1009', 'Layla Ibrahim'],
    ['Lauren Jenkins', 'lauren.jenkins@example.com', '(555) 310-1010', 'Caleb Jenkins'],
    ['Min-Jae Kim', 'minjae.kim@example.com', '(555) 310-1011', 'Hana Kim'],
    ['Natalie Brooks', 'natalie.brooks@example.com', '(555) 310-1012', 'Ethan Brooks'],
    ['Omar Mansour', 'omar.mansour@example.com', '(555) 310-1013', 'Zaid Mansour'],
    ['Tessa Nguyen', 'tessa.nguyen@example.com', '(555) 310-1014', 'Linh Nguyen'],
    ['Patrick OConnor', 'patrick.oconnor@example.com', '(555) 310-1015', 'Clara OConnor'],
    ['Meera Patel', 'meera.patel@example.com', '(555) 310-1016', 'Diya Patel'],
    ['Jordan Quinn', 'jordan.quinn@example.com', '(555) 310-1017', 'Avery Quinn'],
    ['Monica Rivera', 'monica.rivera@example.com', '(555) 310-1018', 'Lucas Rivera'],
    ['Daniel Stewart', 'daniel.stewart@example.com', '(555) 310-1019', 'Ella Stewart'],
    ['Grace Thompson', 'grace.thompson@example.com', '(555) 310-1020', 'Henry Thompson'],
    ['Wei-Lin Zhou', 'weilin.zhou@example.com', '(555) 310-1021', 'Mila Zhou'],
  ];

  seededCarterFamilies.forEach(([parentName, parentEmail, parentPhone, kidName], idx) => {
    insertFeedSub.run(
      `fsub_demo_carter_${idx + 2}`,
      'feed_demo_carter',
      null,
      parentName,
      parentEmail,
      parentPhone,
      kidName,
      now
    );
  });

  const seededWildcatsFamilies = [
    ['Sarah Miller', 'sarah.miller@example.com', '(555) 234-8910', 'Maya Miller', DEMO_HOUSEHOLD_ID],
    ['Coach Carlos Rivera', 'coach.rivera@example.com', '(555) 410-2001', 'Lucas Rivera', null],
    ['Elena Alvarez', 'elena.alvarez@example.com', '(555) 310-1001', 'Mateo Alvarez', null],
    ['Brian Callahan', 'brian.callahan@example.com', '(555) 410-2003', 'Ruby Callahan', null],
    ['Sonia Desai', 'sonia.desai@example.com', '(555) 410-2004', 'Anaya Desai', null],
    ['Trevor Foster', 'trevor.foster@example.com', '(555) 410-2005', 'Miles Foster', null],
    ['Alicia Grant', 'alicia.grant@example.com', '(555) 410-2006', 'Zoe Grant', null],
    ['Kevin Huang', 'kevin.huang@example.com', '(555) 410-2007', 'Chloe Huang', null],
    ['Danielle Kowalski', 'danielle.k@example.com', '(555) 410-2008', 'Mila Kowalski', null],
    ['Samir Lahlou', 'samir.lahlou@example.com', '(555) 410-2009', 'Nadia Lahlou', null],
    ['Megan Morales', 'megan.morales@example.com', '(555) 410-2010', 'Isabella Morales', null],
    ['Chris Nelson', 'chris.nelson@example.com', '(555) 410-2011', 'Harper Nelson', null],
    ['Yuki Sato', 'yuki.sato@example.com', '(555) 410-2012', 'Ren Sato', null],
    ['Vanessa Scott', 'vanessa.scott@example.com', '(555) 410-2013', 'Aria Scott', null],
    ['Greg Turner', 'greg.turner@example.com', '(555) 410-2014', 'Wyatt Turner', null],
    ['Amara Mensah', 'amara.mensah@example.com', '(555) 410-2015', 'Nia Mensah', null],
    ['Peter Walsh', 'peter.walsh@example.com', '(555) 410-2016', 'Finn Walsh', null],
    ['Linnea Young', 'linnea.young@example.com', '(555) 410-2017', 'Freya Young', null],
  ];

  seededWildcatsFamilies.forEach(([parentName, parentEmail, parentPhone, kidName, hhId], idx) => {
    insertFeedSub.run(
      `fsub_demo_wildcats_${idx + 1}`,
      'feed_demo_wildcats',
      hhId,
      parentName,
      parentEmail,
      parentPhone,
      kidName,
      now
    );
  });

  db.prepare(`
    INSERT INTO ingestion_items (
      id, household_id, shared_feed_id, pipe_type, source_label, sender, subject,
      raw_content, file_name, parse_status, parser_mode, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ing_demo_newsletter',
    DEMO_HOUSEHOLD_ID,
    'feed_demo_carter',
    'email',
    'Oakridge Elementary Friday Newsletter',
    'principal@oakridge-elem.org',
    'Oakridge Weekly — Field Trip Slips, Spirit Day & Book Fair',
    'Hi Oakridge Families! 3rd Grade visits the Discovery Science Museum this week; please return the signed $10 field trip permission slip and pack a disposable sack lunch. Friday is Green & Gold Spirit Day—wear green Oakridge shirts! Book Fair volunteer sign-ups may open Thursday afternoon pending gym availability.',
    '',
    'parsed',
    'deterministic',
    now
  );

  db.prepare(`
    INSERT INTO ingestion_items (
      id, household_id, shared_feed_id, pipe_type, source_label, sender, subject,
      raw_content, file_name, parse_status, parser_mode, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ing_demo_wildcats_chat',
    DEMO_HOUSEHOLD_ID,
    'feed_demo_wildcats',
    'flyer',
    'U10 Wildcats GroupMe Update',
    'Coach Rivera',
    'Saturday Match + Rainout Backup Plan',
    'Quick heads up parents: Saturday 10:00 AM kickoff vs. Strikers at Meadowbrook Field 2—bring both white & navy jerseys plus shin guards. If heavy rain hits Thursday, we might shift Thursday practice over to Turf Field 4.',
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

  const seededEvents = [
    {
      id: 'evt_demo_1',
      ingestionId: 'ing_demo_newsletter',
      feedId: 'feed_demo_carter',
      kidId: 'kid_demo_maya',
      activityId: 'act_demo_ms_carter',
      uid: 'evt-demo-1@backpackbrief.app',
      title: '3rd Grade Discovery Science Museum Field Trip',
      eventType: 'action_item',
      startAt: makeLocalIso(0, 8, 30),
      endAt: makeLocalIso(0, 14, 15),
      allDay: 0,
      location: 'Discovery Science Museum (Bus departs Oakridge 8:30 AM)',
      actionRequired: 'Bring signed $10 permission slip & disposable sack lunch',
      description: '3rd Grade field trip to Discovery Science Museum. Buses return before regular dismissal.',
      sourceQuote: '3rd Grade visits the Discovery Science Museum this week; please return the signed $10 field trip permission slip and pack a disposable sack lunch.',
      confidence: 97,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_2',
      ingestionId: 'ing_demo_wildcats_chat',
      feedId: 'feed_demo_wildcats',
      kidId: 'kid_demo_maya',
      activityId: 'act_demo_wildcats',
      uid: 'evt-demo-2@backpackbrief.app',
      title: 'U10 Wildcats Soccer Practice',
      eventType: 'event',
      startAt: makeLocalIso(1, 17, 0),
      endAt: makeLocalIso(1, 18, 15),
      allDay: 0,
      location: 'Meadowbrook Park — Field 2',
      actionRequired: 'Bring shin guards, cleats & full water bottle',
      description: 'Regular mid-week practice ahead of Saturday match.',
      sourceQuote: 'U10 Wildcats weekly training at Meadowbrook Field 2, 5:00 PM–6:15 PM.',
      confidence: 96,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_3',
      ingestionId: null,
      feedId: null,
      kidId: 'kid_demo_leo',
      activityId: 'act_demo_baseball',
      uid: 'evt-demo-3@backpackbrief.app',
      title: 'Little League Athletics Batting Practice',
      eventType: 'event',
      startAt: makeLocalIso(2, 17, 30),
      endAt: makeLocalIso(2, 19, 0),
      allDay: 0,
      location: 'Eastside Diamond B',
      actionRequired: 'Pack batting helmet & cleats',
      description: 'Synced from Eastside Little League GameChanger feed.',
      sourceQuote: 'DTSTART: Eastside Diamond B — Athletics Batting Practice 5:30 PM',
      confidence: 99,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_4',
      ingestionId: null,
      feedId: null,
      kidId: 'kid_demo_leo',
      activityId: 'act_demo_piano',
      uid: 'evt-demo-4@backpackbrief.app',
      title: 'Leo Piano Lesson (Recital Piece Check)',
      eventType: 'event',
      startAt: makeLocalIso(3, 16, 0),
      endAt: makeLocalIso(3, 16, 45),
      allDay: 0,
      location: 'Cedar Music Studio — Room 3',
      actionRequired: 'Bring Blue Book & spring recital sheet music',
      description: 'Weekly 45-minute piano session with Ms. Lin.',
      sourceQuote: 'Reminder: bring the Blue Book and spring recital sheets on Thursday at 4:00 PM.',
      confidence: 94,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_5',
      ingestionId: 'ing_demo_newsletter',
      feedId: 'feed_demo_carter',
      kidId: null,
      activityId: 'act_demo_5th_grade',
      uid: 'evt-demo-5@backpackbrief.app',
      title: 'Oakridge Green & Gold Spirit Day',
      eventType: 'action_item',
      startAt: makeLocalIso(4, 8, 0),
      endAt: makeLocalIso(4, 15, 0),
      allDay: 1,
      location: 'Oakridge Elementary',
      actionRequired: 'Wear green Oakridge shirt (both Maya & Leo)',
      description: 'All-school assembly at 9:15 AM in the main gym.',
      sourceQuote: 'Friday is Green & Gold Spirit Day—wear green Oakridge shirts!',
      confidence: 95,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_6',
      ingestionId: 'ing_demo_wildcats_chat',
      feedId: 'feed_demo_wildcats',
      kidId: 'kid_demo_maya',
      activityId: 'act_demo_wildcats',
      uid: 'evt-demo-6@backpackbrief.app',
      title: 'U10 Wildcats vs. Strikers (Home Match)',
      eventType: 'event',
      startAt: makeLocalIso(5, 10, 0),
      endAt: makeLocalIso(5, 11, 15),
      allDay: 0,
      location: 'Meadowbrook Park — Field 2',
      actionRequired: 'Arrive 20 min early; bring both white & navy jerseys + shin guards',
      description: 'Weekend league fixture. Snack duty: Alvarez family.',
      sourceQuote: 'Saturday 10:00 AM kickoff vs. Strikers at Meadowbrook Field 2—bring both white & navy jerseys plus shin guards.',
      confidence: 98,
      reviewStatus: 'confirmed',
      diffSummary: '',
    },
    {
      id: 'evt_demo_review_1',
      ingestionId: 'ing_demo_wildcats_chat',
      feedId: 'feed_demo_wildcats',
      kidId: 'kid_demo_maya',
      activityId: 'act_demo_wildcats',
      uid: 'evt-demo-review-1@backpackbrief.app',
      title: 'Possible Rainout Move: Practice -> Turf Field 4',
      eventType: 'change_alert',
      startAt: makeLocalIso(3, 17, 0),
      endAt: makeLocalIso(3, 18, 15),
      allDay: 0,
      location: 'Meadowbrook Turf Field 4 (Tentative)',
      actionRequired: 'Confirm before bumping parent calendar invites',
      description: 'Conditional weather update detected in coach chat; held below 85% confidence threshold.',
      sourceQuote: 'If heavy rain hits Thursday, we might shift Thursday practice over to Turf Field 4.',
      confidence: 74,
      reviewStatus: 'pending_review',
      diffSummary: 'Location tentative: Field 2 -> Turf Field 4 (conditional on rain)',
    },
    {
      id: 'evt_demo_review_2',
      ingestionId: 'ing_demo_newsletter',
      feedId: 'feed_demo_carter',
      kidId: 'kid_demo_maya',
      activityId: 'act_demo_ms_carter',
      uid: 'evt-demo-review-2@backpackbrief.app',
      title: 'Oakridge Book Fair Volunteer Sign-Up Window',
      eventType: 'action_item',
      startAt: makeLocalIso(3, 13, 30),
      endAt: makeLocalIso(3, 15, 0),
      allDay: 0,
      location: 'Oakridge Elementary Gym (Pending)',
      actionRequired: 'Confirm if you want this added to parent calendars',
      description: 'Optional PTA volunteer shift with tentative time.',
      sourceQuote: 'Book Fair volunteer sign-ups may open Thursday afternoon pending gym availability.',
      confidence: 78,
      reviewStatus: 'pending_review',
      diffSummary: 'Tentative phrasing ("may open... pending gym availability")',
    },
  ];

  for (const ev of seededEvents) {
    insertEvent.run(
      ev.id,
      DEMO_HOUSEHOLD_ID,
      ev.ingestionId,
      ev.feedId,
      ev.kidId,
      ev.activityId,
      ev.uid,
      0,
      'REQUEST',
      ev.title,
      ev.eventType,
      ev.startAt,
      ev.endAt,
      ev.allDay,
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
  }

  const demoHouseholdObj = {
    name: 'Miller Family',
    forwardingEmail: 'miller-family@in.backpackbrief.app',
  };
  const demoParentsList = [
    { id: 'par_demo_sarah', name: 'Sarah Miller', email: 'sarah.miller@example.com' },
    { id: 'par_demo_david', name: 'David Miller', email: 'david.miller@example.com' },
  ];

  const evt1Ics = generateEventIcs({
    event: {
      ...seededEvents[0],
      icsUid: seededEvents[0].uid,
      icsSequence: 0,
      icsMethod: 'REQUEST',
      kidName: 'Maya Miller',
      activityName: "Ms. Carter's 3rd Grade",
    },
    household: demoHouseholdObj,
    parents: demoParentsList,
    method: 'REQUEST',
    sequence: 0,
  }).icsContent;

  const evt6Ics = generateEventIcs({
    event: {
      ...seededEvents[5],
      icsUid: seededEvents[5].uid,
      icsSequence: 0,
      icsMethod: 'REQUEST',
      kidName: 'Maya Miller',
      activityName: 'U10 Wildcats Soccer',
    },
    household: demoHouseholdObj,
    parents: demoParentsList,
    method: 'REQUEST',
    sequence: 0,
  }).icsContent;

  const insertDispatch = db.prepare(`
    INSERT INTO calendar_dispatches (
      id, household_id, event_id, parent_id, recipient_email, recipient_phone,
      channel, ics_method, ics_sequence, delivery_mode, status, subject, payload_preview, ics_content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertDispatch.run(
    'dsp_demo_1',
    DEMO_HOUSEHOLD_ID,
    'evt_demo_1',
    'par_demo_sarah',
    'sarah.miller@example.com',
    '(555) 234-8910',
    'ics_email',
    'REQUEST',
    0,
    'sandbox',
    'sandbox_recorded',
    'Calendar Invite: 3rd Grade Discovery Science Museum Field Trip',
    'RFC 5545 METHOD:REQUEST (SEQ 0) dispatched to Sarah Miller',
    evt1Ics,
    now
  );

  insertDispatch.run(
    'dsp_demo_2',
    DEMO_HOUSEHOLD_ID,
    'evt_demo_1',
    'par_demo_david',
    'david.miller@example.com',
    '(555) 234-8911',
    'ics_email',
    'REQUEST',
    0,
    'sandbox',
    'sandbox_recorded',
    'Calendar Invite: 3rd Grade Discovery Science Museum Field Trip',
    'RFC 5545 METHOD:REQUEST (SEQ 0) dispatched to David Miller',
    evt1Ics,
    now
  );

  insertDispatch.run(
    'dsp_demo_3',
    DEMO_HOUSEHOLD_ID,
    'evt_demo_6',
    'par_demo_sarah',
    'sarah.miller@example.com',
    '(555) 234-8910',
    'ics_email',
    'REQUEST',
    0,
    'sandbox',
    'sandbox_recorded',
    'Calendar Invite: U10 Wildcats vs. Strikers (Home Match)',
    'RFC 5545 METHOD:REQUEST (SEQ 0) dispatched to Sarah Miller',
    evt6Ics,
    now
  );

  insertDispatch.run(
    'dsp_demo_4',
    DEMO_HOUSEHOLD_ID,
    'evt_demo_6',
    'par_demo_david',
    'david.miller@example.com',
    '(555) 234-8911',
    'ics_email',
    'REQUEST',
    0,
    'sandbox',
    'sandbox_recorded',
    'Calendar Invite: U10 Wildcats vs. Strikers (Home Match)',
    'RFC 5545 METHOD:REQUEST (SEQ 0) dispatched to David Miller',
    evt6Ics,
    now
  );

  db.prepare(`
    INSERT INTO shared_feed_broadcasts (
      id, shared_feed_id, event_id, ics_method, ics_sequence, recipient_count,
      recipient_sample_json, delivery_mode, status, subject, ics_content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'fb_demo_carter_1',
    'feed_demo_carter',
    'evt_demo_1',
    'REQUEST',
    0,
    22,
    JSON.stringify(['sarah.miller@example.com', 'elena.alvarez@example.com', 'marcus.bennett@example.com']),
    'sandbox',
    'sandbox_broadcast',
    'Classroom Invite: 3rd Grade Discovery Science Museum Field Trip',
    evt1Ics,
    now
  );

  db.prepare(`
    INSERT INTO shared_feed_broadcasts (
      id, shared_feed_id, event_id, ics_method, ics_sequence, recipient_count,
      recipient_sample_json, delivery_mode, status, subject, ics_content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'fb_demo_wildcats_1',
    'feed_demo_wildcats',
    'evt_demo_6',
    'REQUEST',
    0,
    18,
    JSON.stringify(['sarah.miller@example.com', 'coach.rivera@example.com', 'elena.alvarez@example.com']),
    'sandbox',
    'sandbox_broadcast',
    'Team Invite: U10 Wildcats vs. Strikers (Home Match)',
    evt6Ics,
    now
  );

  db.prepare(`
    INSERT INTO subscriptions (
      id, household_id, plan_tier, status, price_cents, billing_interval,
      trial_ends_at, current_period_end, provider_mode, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'sub_demo_miller',
    DEMO_HOUSEHOLD_ID,
    'trial',
    'trialing',
    0,
    null,
    trialEndsAt,
    trialEndsAt,
    'sandbox',
    now,
    now
  );

  db.prepare(`
    INSERT INTO billing_events (
      id, household_id, event_type, plan_tier, amount_cents, provider_mode, external_ref, summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'bevt_demo_trial',
    DEMO_HOUSEHOLD_ID,
    'trial_started',
    'trial',
    0,
    'sandbox',
    'sub_demo_miller',
    'Started 7-day Household Free Trial (unlimited parents, kids & shared feeds).',
    now
  );
}
