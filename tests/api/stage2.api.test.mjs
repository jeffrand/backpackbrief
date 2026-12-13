import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../../server/db/index.mjs';
import { createApp } from '../../server/app.mjs';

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

async function getDemoToken(baseUrl) {
  const res = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
  assert.equal(res.status, 200);
  const data = await res.json();
  return data.token;
}

test('Stage 2 Pipe 1: Email & PDF ingestion extracts events, citations, and splits review queue', async () => {
  const ctx = await startTestServer();
  try {
    const token = await getDemoToken(ctx.baseUrl);
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': token,
    };

    const samplesRes = await fetch(`${ctx.baseUrl}/api/ingest/samples`, { headers });
    assert.equal(samplesRes.status, 200);
    const samplesPayload = await samplesRes.json();
    assert.ok(samplesPayload.samples.email.length >= 2);
    assert.ok(samplesPayload.samples.ics.length >= 2);
    assert.ok(samplesPayload.samples.flyer.length >= 2);

    // 1. Ingest messy PTA newsletter
    const pta = samplesPayload.samples.email.find((s) => s.id === 'pta_newsletter');
    const emailRes = await fetch(`${ctx.baseUrl}/api/ingest/email`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sender: pta.sender,
        subject: pta.subject,
        sourceLabel: pta.sourceLabel,
        rawText: pta.rawText,
        pipeType: 'email',
      }),
    });
    assert.equal(emailRes.status, 201);
    const emailData = await emailRes.json();
    assert.ok(emailData.summary.total >= 4);
    assert.ok(emailData.summary.confirmed >= 2);
    assert.ok(emailData.summary.pendingReview >= 1);
    assert.ok(emailData.snapshot.recentIngestions.some((i) => i.id === emailData.ingestionItem.id));

    // 2. Ingest binary PDF base64 attachment (without rawText)
    const pdfSample = samplesPayload.samples.email.find((s) => s.id === 'pdf_field_trip_packet');
    const pdfRes = await fetch(`${ctx.baseUrl}/api/ingest/email`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sender: pdfSample.sender,
        subject: pdfSample.subject,
        fileName: pdfSample.fileName,
        fileContentBase64: pdfSample.fileContentBase64,
        pipeType: 'pdf',
      }),
    });
    assert.equal(pdfRes.status, 201);
    const pdfData = await pdfRes.json();
    assert.equal(pdfData.ingestionItem.pipeType, 'pdf');
    assert.ok(pdfData.extractedEvents.some((e) => /planetarium/i.test(e.title)));
    assert.ok(pdfData.extractedEvents.some((e) => e.reviewStatus === 'pending_review'));
  } finally {
    await ctx.close();
  }
});

test('Stage 2 Pipe 2: ICS sports feed poller diffs baseline vs rainout update without duplicating events', async () => {
  const ctx = await startTestServer();
  try {
    const token = await getDemoToken(ctx.baseUrl);
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': token,
    };

    // Baseline sync via demo webcal URL
    const baseRes = await fetch(`${ctx.baseUrl}/api/ingest/ics`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        feedUrl: 'webcal://demo.teamsnap.local/u10-wildcats.ics',
        activityId: 'act_demo_wildcats',
        simulateRainout: false,
      }),
    });
    assert.equal(baseRes.status, 201);
    const baseData = await baseRes.json();
    assert.equal(baseData.diffReport.added, 3);
    assert.equal(baseData.diffReport.updated, 0);
    assert.equal(baseData.diffReport.cancelled, 0);

    // Rainout update sync against same feed URL
    const rainRes = await fetch(`${ctx.baseUrl}/api/ingest/ics`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        feedUrl: 'webcal://demo.teamsnap.local/u10-wildcats.ics',
        activityId: 'act_demo_wildcats',
        simulateRainout: true,
      }),
    });
    assert.equal(rainRes.status, 201);
    const rainData = await rainRes.json();
    assert.equal(rainData.diffReport.cancelled, 1);
    assert.equal(rainData.diffReport.updated, 1);
    assert.equal(rainData.diffReport.unchanged, 1);
    assert.equal(rainData.diffReport.added, 1);
    assert.equal(rainData.diffReport.heldForReview, 2);

    const moved = rainData.changes.find((c) => c.changeType === 'updated');
    assert.ok(moved);
    assert.equal(moved.icsSequence, 1);
    assert.equal(moved.reviewStatus, 'pending_review');
    assert.ok(moved.diffSummary.includes('Westside Turf Complex'));

    const cancelled = rainData.changes.find((c) => c.changeType === 'cancelled');
    assert.ok(cancelled);
    assert.equal(cancelled.icsMethod, 'CANCEL');
    assert.equal(cancelled.reviewStatus, 'pending_review');

    // Re-syncing the exact same rainout feed again produces 4 unchanged and 0 duplicates
    const repeatRes = await fetch(`${ctx.baseUrl}/api/ingest/ics`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        feedUrl: 'webcal://demo.teamsnap.local/u10-wildcats.ics',
        activityId: 'act_demo_wildcats',
        simulateRainout: true,
      }),
    });
    assert.equal(repeatRes.status, 201);
    const repeatData = await repeatRes.json();
    assert.equal(repeatData.diffReport.unchanged, 4);
    assert.equal(repeatData.diffReport.added, 0);
    assert.equal(repeatData.diffReport.updated, 0);
  } finally {
    await ctx.close();
  }
});

test('Stage 2 Pipe 3 & Review Queue transitions: flyer capture, edit, approve, dismiss, restore, and tenant isolation', async () => {
  const ctx = await startTestServer();
  try {
    const token = await getDemoToken(ctx.baseUrl);
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': token,
    };

    const samplesRes = await fetch(`${ctx.baseUrl}/api/ingest/samples`, { headers });
    const { samples } = await samplesRes.json();
    const chatSample = samples.flyer.find((s) => s.id === 'coach_groupme_screenshot');

    const flyerRes = await fetch(`${ctx.baseUrl}/api/ingest/flyer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        captureType: chatSample.captureType,
        sender: chatSample.sender,
        sourceLabel: chatSample.sourceLabel,
        rawText: chatSample.rawText,
        imageName: chatSample.imageName,
        imageDataUrl: chatSample.imageDataUrl,
      }),
    });
    assert.equal(flyerRes.status, 201);
    const flyerData = await flyerRes.json();
    assert.ok(flyerData.summary.total >= 3);
    assert.ok(flyerData.summary.pendingReview >= 1);

    // Fetch review queue
    const queueRes = await fetch(`${ctx.baseUrl}/api/review`, { headers });
    assert.equal(queueRes.status, 200);
    const queue = await queueRes.json();
    assert.ok(queue.pendingEvents.length >= 3);

    const target = queue.pendingEvents[0];
    assert.ok(target.sourceQuote.length > 0);
    assert.ok(target.sourceRawContent.length > 0);

    // Edit draft without approving
    const patchRes = await fetch(`${ctx.baseUrl}/api/review/${target.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        title: 'Confirmed Carpool — East Lot',
        location: 'Oakridge East Lot (Confirmed)',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.event.title, 'Confirmed Carpool — East Lot');
    assert.equal(patched.event.reviewStatus, 'pending_review');

    // Approve with inline edit
    const approveRes = await fetch(`${ctx.baseUrl}/api/review/${target.id}/approve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        actionRequired: 'Text Sarah by 7:30 AM if joining carpool',
      }),
    });
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.event.reviewStatus, 'confirmed');
    assert.ok(approved.snapshot.confirmedEvents.some((e) => e.id === target.id));
    assert.ok(!approved.snapshot.pendingReviewEvents.some((e) => e.id === target.id));

    // Dismiss second item, then restore it
    const second = queue.pendingEvents[1];
    const dismissRes = await fetch(`${ctx.baseUrl}/api/review/${second.id}/dismiss`, {
      method: 'POST',
      headers,
    });
    assert.equal(dismissRes.status, 200);
    const dismissed = await dismissRes.json();
    assert.equal(dismissed.event.reviewStatus, 'dismissed');
    assert.ok(!dismissed.snapshot.pendingReviewEvents.some((e) => e.id === second.id));

    const restoreRes = await fetch(`${ctx.baseUrl}/api/review/${second.id}/restore`, {
      method: 'POST',
      headers,
    });
    assert.equal(restoreRes.status, 200);
    const restored = await restoreRes.json();
    assert.equal(restored.event.reviewStatus, 'pending_review');
    assert.ok(restored.snapshot.pendingReviewEvents.some((e) => e.id === second.id));

    // Cross-household isolation check
    const otherSignup = await fetch(`${ctx.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Other Parent',
        email: 'other.parent@example.com',
        password: 'OtherPassword2026!',
      }),
    });
    const otherData = await otherSignup.json();
    const forbiddenRes = await fetch(`${ctx.baseUrl}/api/review/${second.id}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': otherData.token,
      },
      body: JSON.stringify({}),
    });
    assert.equal(forbiddenRes.status, 404);
  } finally {
    await ctx.close();
  }
});
