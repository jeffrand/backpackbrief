import crypto from 'node:crypto';
import { createId } from './auth.mjs';

export const BILLING_PLANS = {
  trial: {
    id: 'trial',
    name: '7-Day Free Trial',
    priceCents: 0,
    priceDisplay: '$0',
    intervalLabel: 'for 7 days',
    billingInterval: null,
    badge: 'Try free',
    description: 'Full household access with zero credit card required during sandbox trial.',
    features: [
      'Unique family forwarding email (@in.backpackbrief.app)',
      'Instant RFC 5545 .ics invites for both parents',
      'All 3 ingestion pipes (Email/PDF, .ics sports poller, Flyer/Chat)',
      '7:00 AM daily Action Brief (SMS + Email)',
      'Unlimited Shared Classroom & Team Feeds (20+ families)',
    ],
  },
  monthly: {
    id: 'monthly',
    name: 'Household Monthly',
    priceCents: 600,
    priceDisplay: '$6',
    intervalLabel: '/ month',
    billingInterval: 'month',
    badge: 'Flexible',
    description: 'One low price covers both parents, all kids, and unlimited shared class/team feeds.',
    features: [
      'Both parents receive instant .ics invites & 7:00 AM briefs',
      'Unlimited kids, schools, and youth sports .ics feeds',
      'Rainout & schedule change diff alerts (SEQUENCE bumping + CANCEL)',
      'Unlimited Shared Class & Team Feeds via ./join/:slug',
      'Cancel anytime in one click',
    ],
  },
  annual: {
    id: 'annual',
    name: 'Household Annual',
    priceCents: 4900,
    priceDisplay: '$49',
    intervalLabel: '/ year',
    billingInterval: 'year',
    badge: 'Best Value · Save 32%',
    recommended: true,
    savingsCents: 2300,
    monthlyEquivalent: '$4.08/mo',
    description: 'Save $23/year compared to monthly — built for the whole school year & sports seasons.',
    features: [
      'Everything in Household Monthly for one full year',
      'Saves $23/yr (32% off $72/yr monthly rate)',
      'Priority rainout diff & multi-family classroom broadcasts',
      'Unlimited Shared Class & Team Feeds (20+ families each)',
      'Switch or cancel anytime with zero hidden fees',
    ],
  },
};

export function getBillingProviderStatus(env = process.env) {
  const hasSecret = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_SECRET_KEY.trim());
  const hasMonthlyPrice = Boolean(env.STRIPE_PRICE_MONTHLY && env.STRIPE_PRICE_MONTHLY.trim());
  const hasAnnualPrice = Boolean(env.STRIPE_PRICE_ANNUAL && env.STRIPE_PRICE_ANNUAL.trim());
  const hasWebhookSecret = Boolean(env.STRIPE_WEBHOOK_SECRET && env.STRIPE_WEBHOOK_SECRET.trim());

  const liveStripeReady = hasSecret && (hasMonthlyPrice || hasAnnualPrice);
  return {
    mode: liveStripeReady ? 'stripe' : 'sandbox',
    isSandbox: !liveStripeReady,
    stripeConfigured: liveStripeReady,
    hasMonthlyPrice,
    hasAnnualPrice,
    hasWebhookSecret,
    envVars: [
      'STRIPE_SECRET_KEY',
      'STRIPE_PRICE_MONTHLY',
      'STRIPE_PRICE_ANNUAL',
      'STRIPE_WEBHOOK_SECRET',
    ],
  };
}

export function formatSubscriptionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    planTier: row.plan_tier,
    status: row.status,
    priceCents: Number(row.price_cents || 0),
    billingInterval: row.billing_interval || null,
    trialEndsAt: row.trial_ends_at || null,
    currentPeriodEnd: row.current_period_end || null,
    providerMode: row.provider_mode || 'sandbox',
    stripeCustomerId: row.stripe_customer_id || null,
    stripeSubscriptionId: row.stripe_subscription_id || null,
    updatedAt: row.updated_at || null,
  };
}

export function formatBillingEventRow(row) {
  return {
    id: row.id,
    eventType: row.event_type,
    planTier: row.plan_tier,
    amountCents: Number(row.amount_cents || 0),
    providerMode: row.provider_mode,
    externalRef: row.external_ref || '',
    summary: row.summary || '',
    createdAt: row.created_at,
  };
}

export function ensureHouseholdSubscription(db, householdId) {
  let row = db.prepare('SELECT * FROM subscriptions WHERE household_id = ?').get(householdId);
  if (row) return row;

  const now = new Date().toISOString();
  const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const subId = createId('sub');
  db.prepare(`
    INSERT INTO subscriptions (
      id, household_id, plan_tier, status, price_cents, billing_interval,
      trial_ends_at, current_period_end, provider_mode, created_at, updated_at
    ) VALUES (?, ?, 'trial', 'trialing', 0, NULL, ?, ?, 'sandbox', ?, ?)
  `).run(subId, householdId, trialEndsAt, trialEndsAt, now, now);

  row = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(subId);
  return row;
}

export function recordBillingEvent(
  db,
  { householdId, eventType, planTier, amountCents = 0, providerMode = 'sandbox', externalRef = '', summary = '' }
) {
  const id = createId('bevt');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO billing_events (
      id, household_id, event_type, plan_tier, amount_cents, provider_mode, external_ref, summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, householdId, eventType, planTier, amountCents, providerMode, externalRef, summary, now);
  return db.prepare('SELECT * FROM billing_events WHERE id = ?').get(id);
}

export function activatePlanInDb(
  db,
  {
    householdId,
    planTier,
    providerMode = 'sandbox',
    stripeCustomerId = null,
    stripeSubscriptionId = null,
    eventType = 'checkout_completed',
    summary = '',
  }
) {
  if (planTier !== 'monthly' && planTier !== 'annual') {
    throw new Error('Plan tier must be "monthly" or "annual".');
  }

  const existing = ensureHouseholdSubscription(db, householdId);
  const plan = BILLING_PLANS[planTier];
  const now = new Date();
  const periodDays = planTier === 'annual' ? 365 : 30;
  const periodEnd = new Date(now.getTime() + periodDays * 24 * 60 * 60 * 1000).toISOString();

  const custId =
    stripeCustomerId ||
    existing.stripe_customer_id ||
    (providerMode === 'sandbox' ? `cus_sandbox_${householdId.slice(-8)}` : null);
  const subExtId =
    stripeSubscriptionId ||
    existing.stripe_subscription_id ||
    (providerMode === 'sandbox' ? `sub_sandbox_${crypto.randomBytes(4).toString('hex')}` : null);

  db.prepare(`
    UPDATE subscriptions
    SET plan_tier = ?,
        status = 'active',
        price_cents = ?,
        billing_interval = ?,
        current_period_end = ?,
        provider_mode = ?,
        stripe_customer_id = ?,
        stripe_subscription_id = ?,
        updated_at = ?
    WHERE household_id = ?
  `).run(
    planTier,
    plan.priceCents,
    plan.billingInterval,
    periodEnd,
    providerMode,
    custId,
    subExtId,
    now.toISOString(),
    householdId
  );

  const eventSummary =
    summary ||
    `Activated ${plan.name} (${plan.priceDisplay}${plan.intervalLabel}) via ${
      providerMode === 'stripe' ? 'Stripe Checkout' : 'Billing Sandbox'
    }.`;

  recordBillingEvent(db, {
    householdId,
    eventType,
    planTier,
    amountCents: plan.priceCents,
    providerMode,
    externalRef: subExtId || existing.id,
    summary: eventSummary,
  });

  return formatSubscriptionRow(
    db.prepare('SELECT * FROM subscriptions WHERE household_id = ?').get(householdId)
  );
}

export function cancelSubscriptionInDb(db, { householdId, providerMode = 'sandbox', reason = '' }) {
  const existing = ensureHouseholdSubscription(db, householdId);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE subscriptions
    SET plan_tier = 'canceled',
        status = 'canceled',
        price_cents = 0,
        billing_interval = NULL,
        provider_mode = ?,
        updated_at = ?
    WHERE household_id = ?
  `).run(providerMode, now, householdId);

  recordBillingEvent(db, {
    householdId,
    eventType: 'subscription_canceled',
    planTier: 'canceled',
    amountCents: 0,
    providerMode,
    externalRef: existing.stripe_subscription_id || existing.id,
    summary: reason
      ? `Subscription canceled (${reason}).`
      : 'Subscription canceled. Household can reactivate anytime.',
  });

  return formatSubscriptionRow(
    db.prepare('SELECT * FROM subscriptions WHERE household_id = ?').get(householdId)
  );
}

export function resetTrialInDb(db, { householdId }) {
  const existing = ensureHouseholdSubscription(db, householdId);
  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    UPDATE subscriptions
    SET plan_tier = 'trial',
        status = 'trialing',
        price_cents = 0,
        billing_interval = NULL,
        trial_ends_at = ?,
        current_period_end = ?,
        provider_mode = 'sandbox',
        updated_at = ?
    WHERE household_id = ?
  `).run(trialEndsAt, trialEndsAt, now.toISOString(), householdId);

  recordBillingEvent(db, {
    householdId,
    eventType: 'trial_reset',
    planTier: 'trial',
    amountCents: 0,
    providerMode: 'sandbox',
    externalRef: existing.id,
    summary: 'Sandbox QA reset to 7-Day Free Trial.',
  });

  return formatSubscriptionRow(
    db.prepare('SELECT * FROM subscriptions WHERE household_id = ?').get(householdId)
  );
}

export function getBillingOverview(db, householdId, env = process.env) {
  const subRow = ensureHouseholdSubscription(db, householdId);
  const subscription = formatSubscriptionRow(subRow);
  const billingHistory = db
    .prepare(
      'SELECT * FROM billing_events WHERE household_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20'
    )
    .all(householdId)
    .map(formatBillingEventRow);

  const isActiveOrTrial = subscription.status === 'active' || subscription.status === 'trialing';
  return {
    subscription,
    plans: [BILLING_PLANS.monthly, BILLING_PLANS.annual],
    trialPlan: BILLING_PLANS.trial,
    providerStatus: getBillingProviderStatus(env),
    billingHistory,
    entitlements: {
      active: isActiveOrTrial,
      maxParents: 2,
      unlimitedKids: isActiveOrTrial,
      unlimitedSharedFeeds: isActiveOrTrial,
      dailyActionBrief: isActiveOrTrial,
      icsAutoDispatch: isActiveOrTrial,
    },
  };
}

/**
 * Create a live Stripe Checkout Session using Stripe REST API (zero external packages).
 */
export async function createStripeCheckoutSession({ planTier, household, user, returnUrl, env = process.env }) {
  const secretKey = String(env.STRIPE_SECRET_KEY || '').trim();
  const priceId =
    planTier === 'annual'
      ? String(env.STRIPE_PRICE_ANNUAL || '').trim()
      : String(env.STRIPE_PRICE_MONTHLY || '').trim();

  if (!secretKey || !priceId) {
    throw new Error(`Stripe price ID for "${planTier}" is not configured.`);
  }

  const baseReturn = String(returnUrl || 'http://127.0.0.1:3000/billing').replace(/\?.*$/, '');
  const params = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': '1',
    success_url: `${baseReturn}?checkout=success&plan=${encodeURIComponent(planTier)}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseReturn}?checkout=canceled`,
    client_reference_id: household.id,
    customer_email: user.email,
    'metadata[household_id]': household.id,
    'metadata[plan_tier]': planTier,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error?.message || `Stripe Checkout HTTP ${resp.status}`);
    }
    return {
      sessionId: data.id,
      checkoutUrl: data.url,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function createStripePortalSession({ stripeCustomerId, returnUrl, env = process.env }) {
  const secretKey = String(env.STRIPE_SECRET_KEY || '').trim();
  if (!secretKey || !stripeCustomerId) {
    throw new Error('Stripe customer ID or secret key is missing.');
  }

  const params = new URLSearchParams({
    customer: stripeCustomerId,
    return_url: String(returnUrl || 'http://127.0.0.1:3000/billing'),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error?.message || `Stripe Portal HTTP ${resp.status}`);
    }
    return { portalUrl: data.url };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verify Stripe-Signature header (t=<timestamp>,v1=<hex_hmac_sha256>) with timing-safe comparison.
 */
export function verifyStripeWebhookSignature(rawPayload, signatureHeader, webhookSecret) {
  if (!webhookSecret) return true;
  if (!signatureHeader) return false;

  const parts = String(signatureHeader)
    .split(',')
    .map((p) => p.trim().split('='));
  const timestamp = parts.find(([k]) => k === 't')?.[1];
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!timestamp || signatures.length === 0) return false;

  const signedPayload = `${timestamp}.${rawPayload}`;
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');

  for (const sig of signatures) {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return true;
      }
    } catch {
      // invalid hex
    }
  }
  return false;
}
