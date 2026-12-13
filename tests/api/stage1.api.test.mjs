import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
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
    server,
    baseUrl,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

test('health endpoint works on root and subpath mount prefix', async () => {
  const ctx = await startTestServer();
  try {
    const res1 = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.ok, true);
    assert.equal(data1.households, 1);

    const res2 = await fetch(`${ctx.baseUrl}/preview/backpackbrief/api/health`);
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.ok, true);
  } finally {
    await ctx.close();
  }
});

test('seeded Miller Family demo session returns realistic family week data', async () => {
  const ctx = await startTestServer();
  try {
    const demoRes = await fetch(`${ctx.baseUrl}/api/auth/demo`, { method: 'POST' });
    assert.equal(demoRes.status, 200);
    const demo = await demoRes.json();

    assert.ok(demo.token);
    assert.equal(demo.household.name, 'Miller Family');
    assert.equal(demo.household.forwardingEmail, 'miller-family@in.backpackbrief.app');
    assert.equal(demo.parents.length, 2);
    assert.equal(demo.kids.length, 2);
    assert.equal(demo.activities.length, 5);
    assert.equal(demo.confirmedEvents.length, 6);
    assert.equal(demo.pendingReviewEvents.length, 2);
    assert.equal(demo.dispatches.length, 4);
    assert.equal(demo.sharedFeeds.length, 2);
    assert.equal(demo.subscription.planTier, 'trial');

    // Verify X-Session-Token works WITHOUT cookies or Authorization headers
    const meRes = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { 'X-Session-Token': demo.token },
    });
    assert.equal(meRes.status, 200);
    const me = await meRes.json();
    assert.equal(me.household.id, demo.household.id);
  } finally {
    await ctx.close();
  }
});

test('signup, login, cookie auth, and full 2-minute onboarding persistence', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Signup a brand new household
    const signupRes = await fetch(`${ctx.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Jordan Carter',
        householdName: 'Carter Family',
        email: 'jordan.carter@example.com',
        password: 'StrongPassword123',
        phone: '(555) 310-1001',
      }),
    });
    assert.equal(signupRes.status, 201);
    const setCookieHeader = signupRes.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('bb_session='));

    const created = await signupRes.json();
    assert.ok(created.token);
    assert.equal(created.household.name, 'Carter Family');
    assert.equal(created.household.forwardingEmail, 'carter-family@in.backpackbrief.app');
    assert.equal(created.household.onboardingCompleted, false);

    // 2. Duplicate email is rejected
    const dupRes = await fetch(`${ctx.baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Jordan Carter',
        email: 'jordan.carter@example.com',
        password: 'StrongPassword123',
      }),
    });
    assert.equal(dupRes.status, 409);

    // 3. Cookie auth works on localhost
    const cookieValue = setCookieHeader.split(';')[0];
    const cookieMeRes = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieValue },
    });
    assert.equal(cookieMeRes.status, 200);

    // 4. Forwarding address collision with seeded Miller Family returns 409
    const headers = {
      'Content-Type': 'application/json',
      'X-Session-Token': created.token,
    };
    const conflictRes = await fetch(`${ctx.baseUrl}/api/household`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ forwardingLocalPart: 'miller-family' }),
    });
    assert.equal(conflictRes.status, 409);

    // 5. Update Step 1: Household & unique forwarding handle
    const step1Res = await fetch(`${ctx.baseUrl}/api/household`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        name: 'The Carter Crew',
        forwardingLocalPart: 'carter-crew',
        timezone: 'America/Chicago',
        briefTime: '06:45',
        onboardingStep: 2,
      }),
    });
    assert.equal(step1Res.status, 200);
    const step1 = await step1Res.json();
    assert.equal(step1.household.forwardingEmail, 'carter-crew@in.backpackbrief.app');
    assert.equal(step1.household.briefTime, '06:45');

    // 6. Update Step 2: Configure both Parent 1 & Parent 2
    const step2Res = await fetch(`${ctx.baseUrl}/api/household/parents`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        parents: [
          {
            slot: 1,
            name: 'Jordan Carter',
            email: 'jordan.carter@example.com',
            phone: '(555) 310-1001',
            receiveInvites: true,
            receiveBriefSms: true,
            receiveBriefEmail: true,
          },
          {
            slot: 2,
            name: 'Alex Carter',
            email: 'alex.carter@example.com',
            phone: '(555) 310-1002',
            receiveInvites: true,
            receiveBriefSms: true,
            receiveBriefEmail: false,
          },
        ],
      }),
    });
    assert.equal(step2Res.status, 200);
    const step2 = await step2Res.json();
    assert.equal(step2.parents.length, 2);
    assert.equal(step2.parents[1].name, 'Alex Carter');
    assert.equal(step2.parents[1].receiveBriefEmail, false);

    // 7. Update Step 3: Add kid & activity, then complete onboarding
    const kidRes = await fetch(`${ctx.baseUrl}/api/household/kids`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Emma Carter',
        gradeOrAge: '4th Grade',
        schoolName: 'Lincoln Elementary',
      }),
    });
    assert.equal(kidRes.status, 201);
    const kidData = await kidRes.json();
    assert.equal(kidData.kids.length, 1);

    const actRes = await fetch(`${ctx.baseUrl}/api/household/activities`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'U10 Comets Soccer',
        category: 'sports',
        kidId: kidData.createdKidId,
        organization: 'Westside Youth League',
        feedUrl: 'webcal://teamsnap.example/u10-comets.ics',
      }),
    });
    assert.equal(actRes.status, 201);

    const completeRes = await fetch(`${ctx.baseUrl}/api/household/onboarding/complete`, {
      method: 'POST',
      headers,
    });
    assert.equal(completeRes.status, 200);
    const completed = await completeRes.json();
    assert.equal(completed.household.onboardingCompleted, true);
    assert.equal(completed.kids.length, 1);
    assert.equal(completed.activities.length, 1);
    assert.equal(completed.activities[0].feedUrl, 'webcal://teamsnap.example/u10-comets.ics');

    // 8. Logout revokes session, and Login re-authenticates cleanly
    const logoutRes = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers,
    });
    assert.equal(logoutRes.status, 200);

    const revokedRes = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { 'X-Session-Token': created.token },
    });
    assert.equal(revokedRes.status, 401);

    const loginRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'jordan.carter@example.com',
        password: 'StrongPassword123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loggedIn = await loginRes.json();
    assert.equal(loggedIn.household.name, 'The Carter Crew');
    assert.equal(loggedIn.parents.length, 2);
  } finally {
    await ctx.close();
  }
});

test('deep subpath route serves SPA HTML and relative nested asset lookup succeeds', async () => {
  const ctx = await startTestServer();
  try {
    const htmlRes = await fetch(`${ctx.baseUrl}/preview/backpackbrief/join/ms-carter-3rd-grade`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('BackpackBrief'));
    assert.ok(html.includes('./assets/'));

    const assetsDir = path.resolve(process.cwd(), 'dist/client/assets');
    const jsAsset = fs.readdirSync(assetsDir).find((f) => f.endsWith('.js'));
    assert.ok(jsAsset, 'Expected built JS asset in dist/client/assets');

    // Simulate browser resolving ./assets/<js> from /join/ms-carter-3rd-grade
    const nestedAssetRes = await fetch(`${ctx.baseUrl}/join/assets/${jsAsset}`);
    assert.equal(nestedAssetRes.status, 200);
    const ct = nestedAssetRes.headers.get('content-type') || '';
    assert.ok(ct.includes('javascript'));
  } finally {
    await ctx.close();
  }
});
