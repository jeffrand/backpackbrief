import { Router } from 'express';
import { requireAuth } from '../lib/auth.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import {
  activatePlanInDb,
  cancelSubscriptionInDb,
  createStripeCheckoutSession,
  createStripePortalSession,
  getBillingOverview,
  getBillingProviderStatus,
  resetTrialInDb,
  verifyStripeWebhookSignature,
} from '../lib/billing.mjs';

export function createBillingRouter(db) {
  const router = Router();

  // Stripe Webhook handler (unauthenticated, verified via Stripe-Signature when STRIPE_WEBHOOK_SECRET is set)
  router.post('/webhook', (req, res) => {
    const secret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    const sigHeader = req.get('stripe-signature') || '';

    if (secret && !verifyStripeWebhookSignature(rawBody, sigHeader, secret)) {
      return res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
    }

    const event = req.body || {};
    const type = String(event.type || '');
    const obj = event.data?.object || {};
    const householdId = obj.client_reference_id || obj.metadata?.household_id || null;

    if (type === 'checkout.session.completed' && householdId) {
      const planTier = obj.metadata?.plan_tier === 'annual' ? 'annual' : 'monthly';
      const hh = db.prepare('SELECT id FROM households WHERE id = ?').get(householdId);
      if (hh) {
        activatePlanInDb(db, {
          householdId,
          planTier,
          providerMode: 'stripe',
          stripeCustomerId: obj.customer || null,
          stripeSubscriptionId: obj.subscription || null,
          eventType: 'stripe_checkout_completed',
          summary: `Stripe Checkout completed for ${planTier === 'annual' ? '$49/yr Annual' : '$6/mo Monthly'} plan.`,
        });
      }
    } else if (type === 'customer.subscription.deleted') {
      const subRow = obj.id
        ? db.prepare('SELECT household_id FROM subscriptions WHERE stripe_subscription_id = ?').get(obj.id)
        : householdId
          ? { household_id: householdId }
          : null;
      if (subRow?.household_id) {
        cancelSubscriptionInDb(db, {
          householdId: subRow.household_id,
          providerMode: 'stripe',
          reason: 'Stripe webhook subscription.deleted',
        });
      }
    }

    return res.json({ received: true, type });
  });

  // Authenticated Billing & Subscription Endpoints
  router.use(requireAuth(db));

  router.get('/', (req, res) => {
    return res.json(getBillingOverview(db, req.auth.householdId));
  });

  router.post('/checkout', async (req, res) => {
    const planTier = req.body?.planTier === 'annual' ? 'annual' : req.body?.planTier === 'monthly' ? 'monthly' : null;
    if (!planTier) {
      return res.status(400).json({ error: 'Select either the "monthly" ($6/mo) or "annual" ($49/yr) plan.' });
    }

    const providerStatus = getBillingProviderStatus();
    const forceSandbox = Boolean(req.body?.forceSandbox);

    if (providerStatus.stripeConfigured && !forceSandbox) {
      const household = db
        .prepare('SELECT * FROM households WHERE id = ?')
        .get(req.auth.householdId);
      try {
        const session = await createStripeCheckoutSession({
          planTier,
          household,
          user: { email: req.auth.email, fullName: req.auth.fullName },
          returnUrl: req.body?.returnUrl,
        });
        return res.json({
          mode: 'stripe',
          checkoutCompleted: false,
          checkoutUrl: session.checkoutUrl,
          sessionId: session.sessionId,
          overview: getBillingOverview(db, req.auth.householdId),
        });
      } catch (err) {
        return res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to create Stripe Checkout session.',
        });
      }
    }

    // Billing Sandbox mode (default when live Stripe env vars are absent)
    const subscription = activatePlanInDb(db, {
      householdId: req.auth.householdId,
      planTier,
      providerMode: 'sandbox',
      eventType: 'sandbox_checkout_completed',
    });

    return res.json({
      mode: 'sandbox',
      checkoutCompleted: true,
      subscription,
      overview: getBillingOverview(db, req.auth.householdId),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/switch-plan', (req, res) => {
    const planTier = req.body?.planTier === 'annual' ? 'annual' : req.body?.planTier === 'monthly' ? 'monthly' : null;
    if (!planTier) {
      return res.status(400).json({ error: 'Target plan must be "monthly" or "annual".' });
    }

    const subscription = activatePlanInDb(db, {
      householdId: req.auth.householdId,
      planTier,
      providerMode: getBillingProviderStatus().mode,
      eventType: 'plan_switched',
      summary:
        planTier === 'annual'
          ? 'Switched to Household Annual ($49/yr · saves $23/yr).'
          : 'Switched to Household Monthly ($6/mo).',
    });

    return res.json({
      subscription,
      overview: getBillingOverview(db, req.auth.householdId),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/cancel', (req, res) => {
    const reason = String(req.body?.reason || '').trim();
    const subscription = cancelSubscriptionInDb(db, {
      householdId: req.auth.householdId,
      providerMode: getBillingProviderStatus().mode,
      reason,
    });

    return res.json({
      subscription,
      overview: getBillingOverview(db, req.auth.householdId),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/reactivate', (req, res) => {
    const planTier = req.body?.planTier === 'monthly' ? 'monthly' : 'annual';
    const subscription = activatePlanInDb(db, {
      householdId: req.auth.householdId,
      planTier,
      providerMode: getBillingProviderStatus().mode,
      eventType: 'subscription_reactivated',
      summary: `Reactivated ${planTier === 'annual' ? 'Household Annual ($49/yr)' : 'Household Monthly ($6/mo)'}.`,
    });

    return res.json({
      subscription,
      overview: getBillingOverview(db, req.auth.householdId),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/reset-trial', (req, res) => {
    const subscription = resetTrialInDb(db, { householdId: req.auth.householdId });
    return res.json({
      subscription,
      overview: getBillingOverview(db, req.auth.householdId),
      snapshot: getHouseholdSnapshot(db, req.auth.householdId),
    });
  });

  router.post('/portal', async (req, res) => {
    const providerStatus = getBillingProviderStatus();
    const overview = getBillingOverview(db, req.auth.householdId);
    if (providerStatus.stripeConfigured && overview.subscription?.stripeCustomerId && !overview.subscription.stripeCustomerId.startsWith('cus_sandbox_')) {
      try {
        const portal = await createStripePortalSession({
          stripeCustomerId: overview.subscription.stripeCustomerId,
          returnUrl: req.body?.returnUrl,
        });
        return res.json({ mode: 'stripe', portalUrl: portal.portalUrl });
      } catch (err) {
        return res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to open Stripe Billing Portal.',
        });
      }
    }

    return res.json({
      mode: 'sandbox',
      portalUrl: null,
      message:
        'Billing Sandbox is active — manage upgrades, switches, and cancellations directly below without live Stripe keys.',
    });
  });

  return router;
}
