import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  createSimplePdfBuffer,
  extractTextFromPdfBuffer,
} from '../../server/lib/parsers/pdfExtract.mjs';
import { parseTextIngestion } from '../../server/lib/parsers/textParser.mjs';
import {
  parseIcsContent,
  diffIcsEventsAgainstExisting,
} from '../../server/lib/parsers/icsParser.mjs';
import { buildDemoSamples } from '../../server/lib/demoSamples.mjs';

test('PDF text extractor reads uncompressed and FlateDecode PDF streams', () => {
  const sampleText =
    '5th Grade Planetarium Excursion: Dec 18, 2026 9:00 AM - 1:30 PM at City Science Planetarium.\nReturn signed $15 permission slip.';
  const pdfBuf = createSimplePdfBuffer(sampleText);
  assert.ok(pdfBuf.toString('latin1').startsWith('%PDF-1.4'));

  const extracted = extractTextFromPdfBuffer(pdfBuf);
  assert.ok(extracted.includes('5th Grade Planetarium Excursion'));
  assert.ok(extracted.includes('$15 permission slip'));

  // Verify FlateDecode stream extraction as well
  const streamContent = 'BT /F1 12 Tf (Flate Compressed PTA Flyer: Friday 6:00 PM at Oakridge Gym) Tj ET';
  const compressed = zlib.deflateSync(Buffer.from(streamContent, 'latin1'));
  const flatePdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ' + compressed.length + ' >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
  ]);
  const flateText = extractTextFromPdfBuffer(flatePdf);
  assert.ok(flateText.includes('Flate Compressed PTA Flyer'));
});

test('Newsletter parser extracts structured events, action items, verbatim quotes, and confidence gating', () => {
  const refDate = new Date(2026, 11, 13, 8, 0, 0);
  const samples = buildDemoSamples(refDate);
  const pta = samples.email.find((s) => s.id === 'pta_newsletter');
  assert.ok(pta);

  const parsed = parseTextIngestion({
    rawText: pta.rawText,
    subject: pta.subject,
    sender: pta.sender,
    sourceLabel: pta.sourceLabel,
    pipeType: 'email',
    referenceDate: refDate,
    kids: [
      { id: 'kid_maya', name: 'Maya Miller', gradeOrAge: '3rd Grade' },
      { id: 'kid_leo', name: 'Leo Miller', gradeOrAge: '5th Grade' },
    ],
    activities: [
      { id: 'act_3rd', kidId: 'kid_maya', name: "Ms. Carter's 3rd Grade", category: 'school' },
    ],
  });

  assert.equal(parsed.parserMode, 'deterministic');
  assert.ok(parsed.events.length >= 4, `Expected >=4 events, got ${parsed.events.length}`);

  // Every extracted item must have a verbatim sourceQuote from rawText and 0-100 confidence
  for (const ev of parsed.events) {
    assert.ok(ev.confidence >= 0 && ev.confidence <= 100);
    assert.ok(ev.sourceQuote.length > 10);
    assert.ok(
      pta.rawText.includes(ev.sourceQuote),
      `sourceQuote must be verbatim substring of rawText: ${ev.sourceQuote}`
    );
  }

  const confirmed = parsed.events.filter((e) => e.reviewStatus === 'confirmed');
  const pending = parsed.events.filter((e) => e.reviewStatus === 'pending_review');
  assert.ok(confirmed.length >= 2, 'Expected clear items to auto-confirm >=85%');
  assert.ok(pending.length >= 1, 'Expected hedged/change items to route to pending_review (<85%)');

  // Verify the Spring Carnival tentative item landed in pending_review
  const carnival = parsed.events.find((e) => /carnival/i.test(e.title));
  assert.ok(carnival);
  assert.equal(carnival.reviewStatus, 'pending_review');
  assert.ok(carnival.confidence < 85);
  assert.ok(carnival.diffSummary.length > 0);

  // Verify Maya matched on the Tie-Dye Spirit Day item
  const tieDye = parsed.events.find((e) => /tie-dye/i.test(e.title));
  assert.ok(tieDye);
  assert.equal(tieDye.kidId, 'kid_maya');
  assert.ok(/white t-shirt/i.test(tieDye.actionRequired));
});

test('Flyer & coach GroupMe parser splits clear events from tentative carpool note', () => {
  const refDate = new Date(2026, 11, 13, 8, 0, 0);
  const samples = buildDemoSamples(refDate);

  const chat = samples.flyer.find((s) => s.id === 'coach_groupme_screenshot');
  const chatParsed = parseTextIngestion({
    rawText: chat.rawText,
    sourceLabel: chat.sourceLabel,
    sender: chat.sender,
    pipeType: 'flyer',
    referenceDate: refDate,
  });
  assert.ok(chatParsed.events.length >= 3);
  const carpool = chatParsed.events.find((e) => /carpool/i.test(e.title) || /carpool/i.test(e.sourceQuote));
  assert.ok(carpool);
  assert.equal(carpool.reviewStatus, 'pending_review');
  assert.ok(carpool.confidence < 85);

  const flyer = samples.flyer.find((s) => s.id === 'backpack_paper_flyer');
  const flyerParsed = parseTextIngestion({
    rawText: flyer.rawText,
    sourceLabel: flyer.sourceLabel,
    pipeType: 'flyer',
    referenceDate: refDate,
  });
  assert.ok(flyerParsed.events.length >= 2);
  const scienceNight = flyerParsed.events.find((e) => /science night/i.test(e.title));
  assert.ok(scienceNight);
  assert.equal(scienceNight.reviewStatus, 'confirmed');
  assert.ok(scienceNight.confidence >= 85);
  assert.ok(/gym/i.test(scienceNight.location));
  assert.ok(/2 gently used/i.test(scienceNight.actionRequired));

  const raffle = flyerParsed.events.find((e) => /raffle/i.test(e.title));
  assert.ok(raffle);
  assert.equal(raffle.reviewStatus, 'pending_review');
});

test('ICS parser & diff engine detects baseline add, rainout move, cancellation, and unchanged events', () => {
  const refDate = new Date(2026, 11, 13, 8, 0, 0);
  const samples = buildDemoSamples(refDate);
  const baseline = samples.ics.find((s) => s.id === 'wildcats_baseline');
  const rainout = samples.ics.find((s) => s.id === 'wildcats_rainout_update');

  const parsedBaseline = parseIcsContent(baseline.rawIcs);
  assert.equal(parsedBaseline.calendarName, 'U10 Wildcats Soccer (TeamSnap)');
  assert.equal(parsedBaseline.events.length, 3);

  // First sync against empty DB -> 3 added
  const firstDiff = diffIcsEventsAgainstExisting(parsedBaseline.events, []);
  assert.equal(firstDiff.diffReport.added, 3);
  assert.equal(firstDiff.diffReport.updated, 0);
  assert.equal(firstDiff.diffReport.cancelled, 0);

  // Simulate DB rows created from baseline sync
  const storedRows = firstDiff.actions.map((a, idx) => ({
    id: `evt_stored_${idx}`,
    ics_uid: a.event.icsUid,
    ics_sequence: a.event.icsSequence,
    ics_method: a.event.icsMethod,
    title: a.event.title,
    event_type: a.event.eventType,
    start_at: a.event.startAt,
    end_at: a.event.endAt,
    all_day: a.event.allDay ? 1 : 0,
    location: a.event.location,
    review_status: a.event.reviewStatus,
    diff_summary: a.event.diffSummary,
  }));

  // Second sync with rainout update against stored baseline rows
  const parsedRainout = parseIcsContent(rainout.rawIcs);
  assert.equal(parsedRainout.events.length, 4);

  const secondDiff = diffIcsEventsAgainstExisting(parsedRainout.events, storedRows);
  assert.equal(secondDiff.diffReport.cancelled, 1);
  assert.equal(secondDiff.diffReport.updated, 1);
  assert.equal(secondDiff.diffReport.unchanged, 1);
  assert.equal(secondDiff.diffReport.added, 1);
  assert.equal(secondDiff.diffReport.heldForReview, 2);

  const cancelledAction = secondDiff.actions.find((a) => a.changeType === 'cancelled');
  assert.ok(cancelledAction);
  assert.equal(cancelledAction.event.icsMethod, 'CANCEL');
  assert.equal(cancelledAction.event.icsSequence, 1);
  assert.equal(cancelledAction.event.reviewStatus, 'pending_review');

  const movedAction = secondDiff.actions.find((a) => a.changeType === 'updated');
  assert.ok(movedAction);
  assert.equal(movedAction.event.icsSequence, 1);
  assert.equal(movedAction.event.reviewStatus, 'pending_review');
  assert.ok(movedAction.event.diffSummary.includes('Time changed'));
  assert.ok(movedAction.event.diffSummary.includes('Location changed'));
  assert.ok(movedAction.event.location.includes('Westside Turf Complex'));
});
