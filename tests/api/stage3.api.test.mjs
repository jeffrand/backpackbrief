import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../../server/db/index.mjs';
import { createApp } from '../../server/app.mjs';
import { validateRfc5545Ics } from '../../server/lib/icsGenerator.mjs';

async function startTestServer() {
  const db = openDatabase(':memory:');
  const app = createApp({ db });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    db,
    baseUrl,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

async function getDemoSession(baseUrl) {
  const res = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
  assert.equal(res.status, 200);
  return res.json();
}

test('Stage 3 RFC 5545 lifecycle: direct .ics download, SEQUENCE bump on update, METHOD:CANCEL rainout, and reinstate', async () => {
  const ctx = await startTestServer();
  try {
    const demo = await getDemoSession(ctx.baseUrl);
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': demo.token,
    };

    // 1. Seeded dispatch already has downloadable RFC 5545 .ics
    const seededIcsRes = await fetch(`${ctx.baseUrl}/api/dispatches/dsp_demo_1/invite.ics`, {
      headers: { 'X-Session-Token': demo.token },
    });
    assert.equal(seededIcsRes.status, 200);
    assert.ok((seededIcsRes.headers.get('content-type') || '').includes('text/calendar'));
    const seededIcs = await seededIcsRes.text();
    const seededCheck = validateRfc5545Ics(seededIcs);
    assert.equal(seededCheck.valid, true, seededCheck.errors.join('; '));
    assert.ok(seededCheck.unfoldedLines.join('\n').includes('METHOD:REQUEST'));

    // 2. Direct .ics download for evt_demo_2 (U10 Wildcats Soccer Practice, initially SEQ 0)
    const evt2IcsRes = await fetch(`${ctx.baseUrl}/api/events/evt_demo_2/invite.ics`, {
      headers: { 'X-Session-Token': demo.token },
    });
    assert.equal(evt2IcsRes.status, 200);
    const evt2Ics = await evt2IcsRes.text();
    const evt2Check = validateRfc5545Ics(evt2Ics);
    assert.equal(evt2Check.valid, true, evt2Check.errors.join('; '));
    const evt2Unfolded = evt2Check.unfoldedLines.join('\n');
    assert.ok(evt2Unfolded.includes('UID:evt-demo-2@backpackbrief.app'));
    assert.ok(evt2Unfolded.includes('SEQUENCE:0'));
    assert.ok(evt2Unfolded.includes('mailto:sarah.miller@example.com'));
    assert.ok(evt2Unfolded.includes('mailto:david.miller@example.com'));

    // 3. Initial dispatch of evt_demo_2 records SEQ 0 to both parents
    const firstDispatchRes = await fetch(`${ctx.baseUrl}/api/events/evt_demo_2/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(firstDispatchRes.status, 201);
    const firstDispatch = await firstDispatchRes.json();
    assert.equal(firstDispatch.method, 'REQUEST');
    assert.equal(firstDispatch.sequence, 0);
    assert.equal(firstDispatch.dispatches.length, 2);
    assert.equal(firstDispatch.dispatches[0].deliveryMode, 'sandbox');
    assert.equal(firstDispatch.dispatches[0].status, 'sandbox_recorded');

    // 4. Edit evt_demo_2 location -> bumps SEQUENCE to 1 and dispatches updated METHOD:REQUEST
    const patchRes = await fetch(`${ctx.baseUrl}/api/events/evt_demo_2`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        location: 'Westside Turf Complex — Field 4',
        reason: 'Moved from grass field due to rain',
        dispatchUpdate: true,
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.event.icsSequence, 1);
    assert.equal(patched.event.icsMethod, 'REQUEST');
    assert.equal(patched.dispatches.length, 2);
    const patchedCheck = validateRfc5545Ics(patched.icsContent);
    assert.equal(patchedCheck.valid, true, patchedCheck.errors.join('; '));
    const patchedUnfolded = patchedCheck.unfoldedLines.join('\n');
    assert.ok(patchedUnfolded.includes('UID:evt-demo-2@backpackbrief.app'));
    assert.ok(patchedUnfolded.includes('SEQUENCE:1'));
    assert.ok(patchedUnfolded.includes('Westside Turf Complex'));

    // 5. Cancel evt_demo_2 -> bumps SEQUENCE to 2 and dispatches METHOD:CANCEL to both parents
    const cancelRes = await fetch(`${ctx.baseUrl}/api/events/evt_demo_2/cancel`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'Lightning warning — practice rained out' }),
    });
    assert.equal(cancelRes.status, 201);
    const cancelled = await cancelRes.json();
    assert.equal(cancelled.method, 'CANCEL');
    assert.equal(cancelled.sequence, 2);
    assert.equal(cancelled.event.icsMethod, 'CANCEL');
    assert.equal(cancelled.event.icsSequence, 2);
    assert.equal(cancelled.dispatches.length, 2);

    const cancelCheck = validateRfc5545Ics(cancelled.icsContent);
    assert.equal(cancelCheck.valid, true, cancelCheck.errors.join('; '));
    const cancelUnfolded = cancelCheck.unfoldedLines.join('\n');
    assert.ok(cancelUnfolded.includes('UID:evt-demo-2@backpackbrief.app'));
    assert.ok(cancelUnfolded.includes('METHOD:CANCEL'));
    assert.ok(cancelUnfolded.includes('STATUS:CANCELLED'));
    assert.ok(cancelUnfolded.includes('SEQUENCE:2'));

    // 6. Reinstate evt_demo_2 -> bumps SEQUENCE to 3 and restores METHOD:REQUEST
    const reinstateRes = await fetch(`${ctx.baseUrl}/api/events/evt_demo_2/reinstate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'Storm cleared — practice back on' }),
    });
    assert.equal(reinstateRes.status, 201);
    const reinstated = await reinstateRes.json();
    assert.equal(reinstated.method, 'REQUEST');
    assert.equal(reinstated.sequence, 3);
    assert.equal(reinstated.event.icsMethod, 'REQUEST');

    // 7. Parent Dispatch Log filtering & summary counts
    const logRes = await fetch(`${ctx.baseUrl}/api/dispatches?method=CANCEL`, {
      headers: { 'X-Session-Token': demo.token },
    });
    assert.equal(logRes.status, 200);
    const logData = await logRes.json();
    assert.equal(logData.dispatches.length, 2);
    assert.equal(logData.summary.icsCancels, 2);
    assert.equal(logData.providerStatus.emailMode, 'sandbox');
    assert.equal(logData.providerStatus.smsMode, 'sandbox');
  } finally {
    await ctx.close();
  }
});

test('Stage 3 7:00 AM Action Brief preview, delivery to Parent Dispatch Log, batch dispatch, and tenant isolation', async () => {
  const ctx = await startTestServer();
  try {
    const demo = await getDemoSession(ctx.baseUrl);
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': demo.token,
    };

    // Cancel evt_demo_2 first so it appears in Recent Changes & Rainouts
    await fetch(`${ctx.baseUrl}/api/events/evt_demo_2/cancel`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'Rainout: field flooded' }),
    });

    // 1. Live 7:00 AM Action Brief preview for today
    const previewRes = await fetch(`${ctx.baseUrl}/api/brief/preview`, {
      headers: { 'X-Session-Token': demo.token },
    });
    assert.equal(previewRes.status, 200);
    const { brief, providerStatus } = await previewRes.json();
    assert.equal(providerStatus.emailMode, 'sandbox');
    assert.equal(brief.availableDates.length, 7);
    assert.ok(brief.scheduleItems.some((i) => /Discovery Science Museum/i.test(i.title)));
    assert.ok(brief.packItems.some((p) => /\$10 permission slip/i.test(p.actionRequired)));
    assert.ok(brief.changeAlerts.some((c) => c.icsMethod === 'CANCEL' && /Wildcats/i.test(c.title)));
    assert.ok(brief.smsText.includes('PACK / DO TODAY:'));
    assert.ok(brief.smsText.includes('CHANGES & RAINOUTS:'));
    assert.ok(brief.emailSubject.includes('7:00 AM Action Brief'));
    assert.equal(brief.recipients.smsParents.length, 2);
    assert.equal(brief.recipients.emailParents.length, 2);

    // 2. Send 7:00 AM Action Brief (SMS + Email) -> records 4 Sandbox dispatches (2 SMS + 2 Email)
    const sendRes = await fetch(`${ctx.baseUrl}/api/brief/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ date: brief.dateKey, channel: 'both' }),
    });
    assert.equal(sendRes.status, 201);
    const sent = await sendRes.json();
    assert.equal(sent.dispatches.length, 4);
    assert.equal(sent.dispatches.filter((d) => d.channel === 'brief_sms').length, 2);
    assert.equal(sent.dispatches.filter((d) => d.channel === 'brief_email').length, 2);

    // Verify they appear in Parent Dispatch Log filtered by brief_sms
    const smsLogRes = await fetch(`${ctx.baseUrl}/api/dispatches?channel=brief_sms`, {
      headers: { 'X-Session-Token': demo.token },
    });
    const smsLog = await smsLogRes.json();
    assert.equal(smsLog.dispatches.length, 2);
    assert.equal(smsLog.summary.briefSms, 2);
    assert.equal(smsLog.summary.briefEmail, 2);

    // 3. Batch dispatch remaining unsent confirmed week events
    const batchRes = await fetch(`${ctx.baseUrl}/api/dispatches/batch-week`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeAlreadyDispatched: false }),
    });
    assert.equal(batchRes.status, 201);
    const batch = await batchRes.json();
    // evt_demo_1, evt_demo_6 (seeded), and evt_demo_2 (cancelled above) were already dispatched -> 3 remaining
    assert.equal(batch.eventsDispatched, 3);
    assert.equal(batch.dispatchesCreated, 6);

    // Running batch again with includeAlreadyDispatched=false dispatches 0
    const batchRepeatRes = await fetch(`${ctx.baseUrl}/api/dispatches/batch-week`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ includeAlreadyDispatched: false }),
    });
    const batchRepeat = await batchRepeatRes.json();
    assert.equal(batchRepeat.eventsDispatched, 0);

    // 4. Cross-household isolation check
    const otherSignup = await fetch(`${ctx.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Outside Parent',
        email: 'outside.parent@example.com',
        password: 'OutsidePassword2026!',
      }),
    });
    const other = await otherSignup.json();
    const otherHeaders = {
      'Content-Type': 'application/json',
      'X-Session-Token': other.token,
    };

    const forbiddenIcs = await fetch(`${ctx.baseUrl}/api/events/evt_demo_1/invite.ics`, {
      headers: otherHeaders,
    });
    assert.equal(forbiddenIcs.status, 404);

    const forbiddenCancel = await fetch(`${ctx.baseUrl}/api/events/evt_demo_1/cancel`, {
      method: 'POST',
      headers: otherHeaders,
      body: JSON.stringify({ reason: 'Unauthorized attempt' }),
    });
    assert.equal(forbiddenCancel.status, 404);

    const forbiddenDispatch = await fetch(`${ctx.baseUrl}/api/dispatches/dsp_demo_1/invite.ics`, {
      headers: otherHeaders,
    });
    assert.equal(forbiddenDispatch.status, 404);
  } finally {
    await ctx.close();
  }
});
