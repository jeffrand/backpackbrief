import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { openDatabase } from '../../server/db/index.mjs';
import { createApp } from '../../server/app.mjs';

async function startTestServer() {
  const db = openDatabase(':memory:');
  const app = createApp({ db });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    db,
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

async function apiJson(baseUrl, path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { 'X-Session-Token': token } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Stage 4 Shared Feeds: public /join/:slug (20+ families), trust-gated broadcast, 1-tap approval, and tenant isolation', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Health reports stage 4
    const health = await apiJson(ctx.baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.stage, 4);

    // 2. Public feed works unauthenticated & exposes 22 seeded families without leaking subscriber emails
    const pub = await apiJson(ctx.baseUrl, '/api/feeds/public/ms-carter-3rd-grade');
    assert.equal(pub.status, 200);
    assert.equal(pub.data.feed.memberCount, 22);
    assert.ok(pub.data.upcomingEvents.length >= 2);
    assert.equal(pub.data.subscribers, undefined);

    // 3. Unauthenticated parent + co-parent join increments member count from 22 -> 24
    const joined = await apiJson(ctx.baseUrl, '/api/feeds/public/ms-carter-3rd-grade/join', {
      method: 'POST',
      body: {
        parentName: 'Jordan Taylor',
        parentEmail: 'jordan.taylor@example.com',
        parentPhone: '(555) 890-1234',
        kidName: 'Sam Taylor',
        coParentName: 'Casey Taylor',
        coParentEmail: 'casey.taylor@example.com',
      },
    });
    assert.equal(joined.status, 201);
    assert.equal(joined.data.subscribed, true);
    assert.equal(joined.data.alreadySubscribed, false);
    assert.equal(joined.data.feed.memberCount, 24);
    assert.equal(joined.data.coParentSubscriber.parentEmail, 'casey.taylor@example.com');

    // Duplicate email join is idempotent (does not inflate count)
    const dupJoin = await apiJson(ctx.baseUrl, '/api/feeds/public/ms-carter-3rd-grade/join', {
      method: 'POST',
      body: {
        parentName: 'Jordan Taylor',
        parentEmail: 'jordan.taylor@example.com',
      },
    });
    assert.equal(dupJoin.status, 200);
    assert.equal(dupJoin.data.alreadySubscribed, true);
    assert.equal(dupJoin.data.feed.memberCount, 24);

    // 4. Public .ics downloads return valid RFC 5545 text/calendar
    const calRes = await fetch(`${ctx.baseUrl}/api/feeds/public/ms-carter-3rd-grade/calendar.ics`);
    assert.equal(calRes.status, 200);
    assert.ok(calRes.headers.get('content-type')?.includes('text/calendar'));
    const calText = await calRes.text();
    assert.ok(calText.includes('BEGIN:VCALENDAR'));
    assert.ok(calText.includes('METHOD:PUBLISH'));

    const evtIcsRes = await fetch(
      `${ctx.baseUrl}/api/feeds/public/ms-carter-3rd-grade/events/evt_demo_1/invite.ics`
    );
    assert.equal(evtIcsRes.status, 200);
    const evtIcsText = await evtIcsRes.text();
    assert.ok(evtIcsText.includes('METHOD:REQUEST'));
    assert.ok(evtIcsText.includes('Discovery Science Museum'));

    // 5. Authenticated organizer hub: create feed, trust-gated broadcast, 1-tap approval
    const demo = await apiJson(ctx.baseUrl, '/api/auth/demo', { method: 'POST' });
    const token = demo.data.token;

    const hub = await apiJson(ctx.baseUrl, '/api/feeds', { token });
    assert.equal(hub.status, 200);
    assert.equal(hub.data.ownedFeeds.length, 2);
    assert.equal(hub.data.ownedFeeds[0].subscribers.length, 24);

    // Broadcast mixed classroom update: 1 high-confidence auto-dispatched + 1 tentative held
    const broadcastRes = await apiJson(ctx.baseUrl, '/api/feeds/feed_demo_carter/broadcast', {
      method: 'POST',
      token,
      body: {
        sourceLabel: "Ms. Carter's Weekly Note",
        rawText:
          'Hi 3rd Grade Families! Next Wednesday 10:00 AM-11:30 AM is our Author Visit & Poetry Showcase in the Oakridge Library—please send a snack to share! Also, optional Pizza Party setup volunteers may meet Thursday afternoon around 2:30 PM pending cafeteria availability.',
      },
    });
    assert.equal(broadcastRes.status, 201);
    assert.ok(broadcastRes.data.summary.autoBroadcastCount >= 1);
    assert.ok(broadcastRes.data.summary.heldCount >= 1);
    assert.equal(broadcastRes.data.summary.recipientCount, 24);

    // Approve & broadcast one held item to all 24 families
    const heldEventId = broadcastRes.data.heldForReview[0].id;
    const approveRes = await apiJson(
      ctx.baseUrl,
      `/api/feeds/feed_demo_carter/events/${heldEventId}/broadcast`,
      {
        method: 'POST',
        token,
        body: { method: 'REQUEST' },
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.recipientCount, 24);
    assert.equal(approveRes.data.broadcast.icsMethod, 'REQUEST');

    // Create a brand-new shared feed
    const createdFeed = await apiJson(ctx.baseUrl, '/api/feeds', {
      method: 'POST',
      token,
      body: {
        name: 'Oakridge 5th Grade Band',
        slug: 'oakridge-5th-band',
        category: 'music',
        organization: 'Oakridge Elementary',
        organizerName: 'David Miller',
      },
    });
    assert.equal(createdFeed.status, 201);
    assert.equal(createdFeed.data.feed.slug, 'oakridge-5th-band');
    assert.equal(createdFeed.data.feed.memberCount, 1);

    // Tenant isolation: another household cannot edit or delete Miller Family's feed
    const otherSignup = await apiJson(ctx.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        fullName: 'Alex Kim',
        email: 'alex.kim@example.com',
        password: 'Password123!',
      },
    });
    assert.equal(otherSignup.status, 201);
    const forbiddenDel = await apiJson(ctx.baseUrl, '/api/feeds/feed_demo_carter', {
      method: 'DELETE',
      token: otherSignup.data.token,
    });
    assert.equal(forbiddenDel.status, 404);
  } finally {
    await ctx.close();
  }
});

test('Stage 4 Billing: $6/mo & $49/yr Sandbox checkout, switch, cancel, reactivate, reset, and Stripe webhook', async () => {
  const ctx = await startTestServer();
  try {
    const demo = await apiJson(ctx.baseUrl, '/api/auth/demo', { method: 'POST' });
    const token = demo.data.token;
    const householdId = demo.data.household.id;

    // 1. Initial billing overview defaults to Sandbox 7-day trial
    const initial = await apiJson(ctx.baseUrl, '/api/billing', { token });
    assert.equal(initial.status, 200);
    assert.equal(initial.data.providerStatus.mode, 'sandbox');
    assert.equal(initial.data.subscription.planTier, 'trial');
    assert.equal(initial.data.subscription.status, 'trialing');
    assert.equal(initial.data.plans.length, 2);
    assert.equal(initial.data.plans[0].priceCents, 600);
    assert.equal(initial.data.plans[1].priceCents, 4900);

    // 2. Sandbox checkout -> $6/mo Monthly
    const monthly = await apiJson(ctx.baseUrl, '/api/billing/checkout', {
      method: 'POST',
      token,
      body: { planTier: 'monthly' },
    });
    assert.equal(monthly.status, 200);
    assert.equal(monthly.data.mode, 'sandbox');
    assert.equal(monthly.data.checkoutCompleted, true);
    assert.equal(monthly.data.subscription.planTier, 'monthly');
    assert.equal(monthly.data.subscription.status, 'active');
    assert.equal(monthly.data.subscription.priceCents, 600);

    // 3. Switch to $49/yr Annual
    const annual = await apiJson(ctx.baseUrl, '/api/billing/switch-plan', {
      method: 'POST',
      token,
      body: { planTier: 'annual' },
    });
    assert.equal(annual.status, 200);
    assert.equal(annual.data.subscription.planTier, 'annual');
    assert.equal(annual.data.subscription.priceCents, 4900);
    assert.equal(annual.data.subscription.billingInterval, 'year');

    // 4. Cancel subscription
    const canceled = await apiJson(ctx.baseUrl, '/api/billing/cancel', {
      method: 'POST',
      token,
      body: { reason: 'Summer break test' },
    });
    assert.equal(canceled.status, 200);
    assert.equal(canceled.data.subscription.planTier, 'canceled');
    assert.equal(canceled.data.subscription.status, 'canceled');

    // 5. Reactivate onto Annual
    const reactivated = await apiJson(ctx.baseUrl, '/api/billing/reactivate', {
      method: 'POST',
      token,
      body: { planTier: 'annual' },
    });
    assert.equal(reactivated.status, 200);
    assert.equal(reactivated.data.subscription.status, 'active');
    assert.equal(reactivated.data.subscription.planTier, 'annual');

    // 6. Reset back to 7-day trial
    const reset = await apiJson(ctx.baseUrl, '/api/billing/reset-trial', {
      method: 'POST',
      token,
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.data.subscription.planTier, 'trial');
    assert.equal(reset.data.subscription.status, 'trialing');
    assert.ok(reset.data.overview.billingHistory.length >= 6);

    // 7. Stripe webhook verification (with STRIPE_WEBHOOK_SECRET set)
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_stage4_test';
    try {
      const webhookPayload = {
        type: 'checkout.session.completed',
        data: {
          object: {
            client_reference_id: householdId,
            customer: 'cus_live_123',
            subscription: 'sub_live_456',
            metadata: { household_id: householdId, plan_tier: 'annual' },
          },
        },
      };
      const raw = JSON.stringify(webhookPayload);
      const ts = String(Math.floor(Date.now() / 1000));
      const validSig = crypto
        .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
        .update(`${ts}.${raw}`, 'utf8')
        .digest('hex');

      const badWebhook = await fetch(`${ctx.baseUrl}/api/billing/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${ts},v1=0000`,
        },
        body: raw,
      });
      assert.equal(badWebhook.status, 400);

      const goodWebhook = await fetch(`${ctx.baseUrl}/api/billing/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': `t=${ts},v1=${validSig}`,
        },
        body: raw,
      });
      assert.equal(goodWebhook.status, 200);

      const afterWebhook = await apiJson(ctx.baseUrl, '/api/billing', { token });
      assert.equal(afterWebhook.data.subscription.planTier, 'annual');
      assert.equal(afterWebhook.data.subscription.providerMode, 'stripe');
      assert.equal(afterWebhook.data.subscription.stripeSubscriptionId, 'sub_live_456');
    } finally {
      delete process.env.STRIPE_WEBHOOK_SECRET;
    }
  } finally {
    await ctx.close();
  }
});
