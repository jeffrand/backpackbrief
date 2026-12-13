import { createSimplePdfBuffer } from './parsers/pdfExtract.mjs';

function formatMonthDay(dayOffset, refDate = new Date()) {
  const d = new Date(refDate);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatIcsLocalDateTime(dayOffset, hour, minute = 0, refDate = new Date()) {
  const d = new Date(refDate);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${y}${m}${day}T${hh}${mm}00`;
}

export function buildDemoSamples(refDate = new Date()) {
  const d1 = formatMonthDay(1, refDate);
  const d2 = formatMonthDay(2, refDate);
  const d3 = formatMonthDay(3, refDate);
  const d4 = formatMonthDay(4, refDate);
  const d5 = formatMonthDay(5, refDate);
  const d6 = formatMonthDay(6, refDate);

  const ptaNewsletterBody = [
    'Hi Oakridge Elementary Families!',
    '',
    'Here is your jam-packed PTA & Principal Weekly Roundup:',
    `- Yearbook Order Deadline: ${d1} by 3:00 PM at Oakridge Front Office — please return the $12 yearbook order form for 3rd Grade and 5th Grade students.`,
    `- Tie-Dye Spirit Day: ${d2} at Oakridge Elementary — wear a plain white t-shirt for Maya's 3rd Grade art block!`,
    `- Early Dismissal Reminder: ${d3} at 12:30 PM at Oakridge Elementary — buses depart right after lunch, please arrange pickup.`,
    `- Spring Carnival Planning Meeting: might move to ${d4} evening around 6:30 PM pending Oakridge Library booking confirmation.`,
    '',
    'Warmly,',
    'Principal Adams & Oakridge PTA',
  ].join('\n');

  const pdfFlyerText = [
    'OAKRIDGE ELEMENTARY SPRING PACKET',
    `5th Grade Planetarium Excursion: ${d2} 9:00 AM - 1:30 PM at City Science Planetarium. Return signed $15 permission slip and pack a nut-free sack lunch.`,
    `Oakridge Orchestra & Piano Showcase: ${d4} 6:00 PM - 7:30 PM in Oakridge Auditorium. Students wear black pants and white shirt.`,
    `Parent Chaperone Orientation: tentative for ${d5} afternoon TBD depending on room availability.`,
  ].join('\n');

  const pdfSampleBase64 = createSimplePdfBuffer(pdfFlyerText).toString('base64');

  const wildcatsBaselineIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TeamSnap Demo//U10 Wildcats Soccer//EN',
    'X-WR-CALNAME:U10 Wildcats Soccer (TeamSnap)',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-practice-thu@demo.teamsnap.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(2, 17, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(2, 18, 15, refDate)}`,
    'SUMMARY:U10 Wildcats Thursday Skills Practice',
    'LOCATION:Meadowbrook Park - Field 2',
    'DESCRIPTION:Bring shin guards, cleats, size 4 ball, and water bottle.',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-match-sat@demo.teamsnap.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(4, 10, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(4, 11, 15, refDate)}`,
    'SUMMARY:U10 Wildcats vs. Harbor United',
    'LOCATION:Meadowbrook Park - Field 2',
    'DESCRIPTION:Arrive 20 minutes early. Wear navy jersey and bring white backup jersey.',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-team-photo@demo.teamsnap.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(6, 9, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(6, 9, 45, refDate)}`,
    'SUMMARY:U10 Wildcats Team Photo Morning',
    'LOCATION:Meadowbrook Park - Pavilion A',
    'DESCRIPTION:Wear full navy kit for individual and team photos.',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const wildcatsRainoutUpdateIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TeamSnap Demo//U10 Wildcats Soccer//EN',
    'X-WR-CALNAME:U10 Wildcats Soccer (TeamSnap)',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-practice-thu@demo.teamsnap.local',
    'SEQUENCE:1',
    'STATUS:CANCELLED',
    `DTSTART:${formatIcsLocalDateTime(2, 17, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(2, 18, 15, refDate)}`,
    'SUMMARY:CANCELLED (Rainout): U10 Wildcats Thursday Skills Practice',
    'LOCATION:Meadowbrook Park - Field 2',
    'DESCRIPTION:Fields closed by Parks Dept due to standing water.',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-match-sat@demo.teamsnap.local',
    'SEQUENCE:1',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(4, 11, 30, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(4, 12, 45, refDate)}`,
    'SUMMARY:U10 Wildcats vs. Harbor United (Rainout Turf Move)',
    'LOCATION:Westside Turf Complex - Field 4',
    'DESCRIPTION:Moved to turf due to rainout! Arrive 20 minutes early. Wear navy jersey.',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-team-photo@demo.teamsnap.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(6, 9, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(6, 9, 45, refDate)}`,
    'SUMMARY:U10 Wildcats Team Photo Morning',
    'LOCATION:Meadowbrook Park - Pavilion A',
    'DESCRIPTION:Wear full navy kit for individual and team photos.',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:teamsnap-wildcats-makeup-scrimmage@demo.teamsnap.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(5, 16, 30, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(5, 17, 45, refDate)}`,
    'SUMMARY:U10 Wildcats Makeup Scrimmage vs. Comets',
    'LOCATION:Westside Turf Complex - Field 1',
    'DESCRIPTION:Added makeup scrimmage. Bring navy & white jerseys.',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const athleticsGameChangerIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GameChanger Demo//Eastside Little League//EN',
    'X-WR-CALNAME:Little League Athletics (GameChanger)',
    'BEGIN:VEVENT',
    'UID:gc-athletics-game-wed@demo.gamechanger.local',
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(3, 18, 0, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(3, 19, 45, refDate)}`,
    'SUMMARY:Little League Athletics vs. Tigers',
    'LOCATION:Eastside Diamond B',
    'DESCRIPTION:Warmups start 5:30 PM. Pack batting helmet, glove, and green cap.',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const athleticsRainoutIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GameChanger Demo//Eastside Little League//EN',
    'X-WR-CALNAME:Little League Athletics (GameChanger)',
    'BEGIN:VEVENT',
    'UID:gc-athletics-game-wed@demo.gamechanger.local',
    'SEQUENCE:1',
    'STATUS:CONFIRMED',
    `DTSTART:${formatIcsLocalDateTime(3, 18, 30, refDate)}`,
    `DTEND:${formatIcsLocalDateTime(3, 20, 15, refDate)}`,
    'SUMMARY:Little League Athletics vs. Tigers (Diamond Change)',
    'LOCATION:Eastside Diamond D (Lighted)',
    'DESCRIPTION:Moved to lighted Diamond D due to wet infield. Pack batting helmet and green cap.',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const coachGroupMeText = [
    `Coach Rivera (7:48 AM): Hey U10 Wildcats parents! Tournament opener is ${d5} 8:30 AM - 10:00 AM at Northside Soccer Complex Field 3 — bring both white & navy jerseys, shin guards, and extra socks.`,
    `Coach Rivera (7:49 AM): Team Pizza & Jersey Check-in is ${d3} 5:45 PM - 6:45 PM at Meadowbrook Pavilion.`,
    `Sarah M (7:52 AM): Carpool might leave from Oakridge East Lot around 7:45 AM on ${d5} if highway traffic looks heavy — tentative until Friday night.`,
  ].join('\n');

  const paperFlyerText = [
    'OAKRIDGE ELEMENTARY FAMILY SCIENCE NIGHT & BOOK SWAP',
    `Date: ${d4} 6:00 PM - 7:45 PM at Oakridge Elementary Gym`,
    'What to bring: Bring 2 gently used kids books to swap and wear sneakers for the gym robotics station.',
    '',
    `Optional STEM Raffle Drawing: may start around 7:30 PM pending PTA prize table setup on ${d4}.`,
  ].join('\n');

  // Crisp lightweight SVG data URL so screenshot demo shows a genuine visual preview in the UI
  const chatScreenshotSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="230" viewBox="0 0 520 230"><rect width="520" height="230" rx="14" fill="#13222d"/><rect x="0" y="0" width="520" height="40" rx="14" fill="#0f766e"/><text x="18" y="25" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="700">GroupMe · U10 Wildcats Parents (18 members)</text><rect x="16" y="54" width="488" height="62" rx="10" fill="#1e3445"/><text x="28" y="74" fill="#99f6e4" font-family="sans-serif" font-size="12" font-weight="700">Coach Rivera · 7:48 AM</text><text x="28" y="92" fill="#f8fafc" font-family="sans-serif" font-size="12">Tournament opener ${d5} 8:30 AM at Northside Complex Field 3.</text><text x="28" y="108" fill="#fde68a" font-family="sans-serif" font-size="11">Bring both white &amp; navy jerseys, shin guards, extra socks!</text><rect x="16" y="128" width="488" height="40" rx="10" fill="#1e3445"/><text x="28" y="152" fill="#e2e8f0" font-family="sans-serif" font-size="12">Team Pizza &amp; Check-in: ${d3} 5:45 PM at Meadowbrook Pavilion</text><rect x="16" y="178" width="488" height="38" rx="10" fill="#2a2417"/><text x="28" y="201" fill="#fcd34d" font-family="sans-serif" font-size="11">Sarah M: Carpool might leave East Lot around 7:45 AM (tentative)</text></svg>`;
  const chatScreenshotDataUrl = `data:image/svg+xml;base64,${Buffer.from(chatScreenshotSvg, 'utf8').toString('base64')}`;

  return {
    email: [
      {
        id: 'pta_newsletter',
        label: 'Messy PTA Weekly Newsletter',
        pipeType: 'email',
        sender: 'pta-president@oakridge-elem.org',
        subject: 'Oakridge PTA Weekly — Yearbook Deadline, Tie-Dye Spirit Day & Early Dismissal',
        sourceLabel: 'Oakridge PTA Weekly Newsletter',
        rawText: ptaNewsletterBody,
        fileName: '',
      },
      {
        id: 'pdf_field_trip_packet',
        label: 'Spring Activities PDF Flyer Packet',
        pipeType: 'pdf',
        sender: 'office@oakridge-elem.org',
        subject: 'Oakridge Spring Packet (PDF Attachment)',
        sourceLabel: 'Oakridge_Spring_Packet.pdf',
        rawText: pdfFlyerText,
        fileName: 'Oakridge_Spring_Packet.pdf',
        fileContentBase64: pdfSampleBase64,
      },
    ],
    ics: [
      {
        id: 'wildcats_baseline',
        label: '1. U10 Wildcats Baseline Feed (TeamSnap)',
        feedUrl: 'webcal://demo.teamsnap.local/u10-wildcats.ics',
        sourceLabel: 'U10 Wildcats Soccer (TeamSnap .ics)',
        rawIcs: wildcatsBaselineIcs,
        simulateRainout: false,
      },
      {
        id: 'wildcats_rainout_update',
        label: '2. U10 Wildcats Rainout & Turf Move Update',
        feedUrl: 'webcal://demo.teamsnap.local/u10-wildcats.ics',
        sourceLabel: 'U10 Wildcats Soccer — Rainout Feed Update',
        rawIcs: wildcatsRainoutUpdateIcs,
        simulateRainout: true,
      },
      {
        id: 'athletics_gamechanger',
        label: 'Little League Athletics (GameChanger)',
        feedUrl: 'webcal://demo.gamechanger.local/eastside-athletics.ics',
        sourceLabel: 'Little League Athletics (GameChanger .ics)',
        rawIcs: athleticsGameChangerIcs,
        simulateRainout: false,
      },
      {
        id: 'athletics_rainout',
        label: 'Little League Diamond Change Update',
        feedUrl: 'webcal://demo.gamechanger.local/eastside-athletics.ics',
        sourceLabel: 'Little League Athletics — Diamond Change',
        rawIcs: athleticsRainoutIcs,
        simulateRainout: true,
      },
    ],
    flyer: [
      {
        id: 'coach_groupme_screenshot',
        label: 'Coach GroupMe Screenshot',
        captureType: 'chat_screenshot',
        sender: 'Coach Rivera (GroupMe)',
        sourceLabel: 'U10 Wildcats GroupMe Screenshot',
        rawText: coachGroupMeText,
        imageName: 'wildcats-groupme-screenshot.svg',
        imageDataUrl: chatScreenshotDataUrl,
      },
      {
        id: 'backpack_paper_flyer',
        label: 'Backpack Paper Flyer (Science Night)',
        captureType: 'flyer',
        sender: 'Oakridge PTA Paper Flyer',
        sourceLabel: 'Oakridge Science Night & Book Swap Flyer',
        rawText: paperFlyerText,
        imageName: '',
        imageDataUrl: '',
      },
    ],
  };
}

/**
 * Resolve virtual demo webcal:// URLs locally without outbound network dependencies.
 */
export function resolveDemoFeedIcs(feedUrl, simulateRainout = false, refDate = new Date()) {
  const url = String(feedUrl || '').toLowerCase();
  const samples = buildDemoSamples(refDate);

  if (url.includes('demo.teamsnap.local') || url.includes('wildcats')) {
    const sample = samples.ics.find((s) =>
      s.id === (simulateRainout ? 'wildcats_rainout_update' : 'wildcats_baseline')
    );
    return sample ? { rawIcs: sample.rawIcs, sourceLabel: sample.sourceLabel } : null;
  }

  if (url.includes('demo.gamechanger.local') || url.includes('athletics')) {
    const sample = samples.ics.find((s) =>
      s.id === (simulateRainout ? 'athletics_rainout' : 'athletics_gamechanger')
    );
    return sample ? { rawIcs: sample.rawIcs, sourceLabel: sample.sourceLabel } : null;
  }

  return null;
}
