import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import type { BillingOverviewResponse, HouseholdSnapshot } from '../types';

interface BillingViewProps {
  snapshot: HouseholdSnapshot;
  hrefFor: (route: string) => string;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
}

function formatMoney(cents: number): string {
  return `$${(Number(cents || 0) / 100).toFixed(2)}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function BillingView({ snapshot, hrefFor, onUpdated }: BillingViewProps) {
  const [overview, setOverview] = useState<BillingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Sandbox Checkout modal/dialog state using native <dialog>
  const [pendingSandboxPlan, setPendingSandboxPlan] = useState<'monthly' | 'annual' | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // Cancel confirmation inline state
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getBillingOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load billing status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pendingSandboxPlan && !dialog.open) {
      dialog.showModal();
    } else if (!pendingSandboxPlan && dialog.open) {
      dialog.close();
    }
  }, [pendingSandboxPlan]);

  // Surface Stripe return query status if redirected back from live Stripe Checkout
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    if (checkout === 'success') {
      setStatusMessage('Stripe Checkout completed! Your household subscription is now active.');
    } else if (checkout === 'canceled') {
      setStatusMessage('Checkout was canceled — no charge was made.');
    }
  }, []);

  const handlePlanSelect = async (planTier: 'monthly' | 'annual') => {
    if (!overview) return;
    setError(null);
    setStatusMessage(null);

    const sub = overview.subscription;
    // If already on the other paid plan, switch directly
    if (sub.status === 'active' && (sub.planTier === 'monthly' || sub.planTier === 'annual')) {
      setBusyAction(`switch-${planTier}`);
      try {
        const res = await api.switchBillingPlan(planTier);
        setOverview(res.overview);
        onUpdated(res.snapshot);
        setStatusMessage(
          `Switched household plan to ${planTier === 'annual' ? 'Household Annual ($49/yr)' : 'Household Monthly ($6/mo)'}.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to switch plan.');
      } finally {
        setBusyAction(null);
      }
      return;
    }

    // If live Stripe is configured, launch Stripe Checkout directly
    if (overview.providerStatus.stripeConfigured) {
      setBusyAction(`checkout-${planTier}`);
      try {
        const returnUrl = `${window.location.origin}${hrefFor('/billing')}`;
        const res = await api.startBillingCheckout({ planTier, returnUrl });
        if (res.mode === 'stripe' && res.checkoutUrl) {
          window.location.assign(res.checkoutUrl);
          return;
        }
        setOverview(res.overview);
        if (res.snapshot) onUpdated(res.snapshot);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to start Stripe Checkout.');
      } finally {
        setBusyAction(null);
      }
      return;
    }

    // Sandbox mode: open interactive Sandbox Checkout dialog
    setPendingSandboxPlan(planTier);
  };

  const handleConfirmSandboxCheckout = async () => {
    if (!pendingSandboxPlan) return;
    const planTier = pendingSandboxPlan;
    setBusyAction('sandbox-confirm');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.startBillingCheckout({ planTier, forceSandbox: true });
      setOverview(res.overview);
      if (res.snapshot) onUpdated(res.snapshot);
      setPendingSandboxPlan(null);
      setStatusMessage(
        `Billing Sandbox Checkout complete — ${
          planTier === 'annual' ? 'Household Annual ($49/yr)' : 'Household Monthly ($6/mo)'
        } is now active.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sandbox checkout failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelSubscription = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusyAction('cancel');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.cancelBillingSubscription(cancelReason.trim());
      setOverview(res.overview);
      onUpdated(res.snapshot);
      setShowCancelConfirm(false);
      setCancelReason('');
      setStatusMessage('Subscription canceled. You can reactivate anytime without losing family data.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel subscription.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReactivate = async (planTier: 'monthly' | 'annual') => {
    setBusyAction(`reactivate-${planTier}`);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.reactivateBillingSubscription(planTier);
      setOverview(res.overview);
      onUpdated(res.snapshot);
      setStatusMessage(
        `Subscription reactivated on ${
          planTier === 'annual' ? 'Household Annual ($49/yr)' : 'Household Monthly ($6/mo)'
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reactivate subscription.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetTrial = async () => {
    setBusyAction('reset-trial');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.resetBillingTrial();
      setOverview(res.overview);
      onUpdated(res.snapshot);
      setStatusMessage('Sandbox reset complete — household is back on the 7-Day Free Trial.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset trial.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenPortal = async () => {
    setBusyAction('portal');
    setError(null);
    setStatusMessage(null);
    try {
      const returnUrl = `${window.location.origin}${hrefFor('/billing')}`;
      const res = await api.openBillingPortal(returnUrl);
      if (res.portalUrl) {
        window.location.assign(res.portalUrl);
        return;
      }
      if (res.message) setStatusMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open Stripe Billing Portal.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading || !overview) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '2.2rem 1rem' }}>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : (
          'Loading household plan and billing status…'
        )}
      </div>
    );
  }

  const { subscription, plans, providerStatus, billingHistory } = overview;
  const tierLabel =
    subscription.planTier === 'annual'
      ? 'Household Annual ($49/yr)'
      : subscription.planTier === 'monthly'
        ? 'Household Monthly ($6/mo)'
        : subscription.planTier === 'canceled'
          ? 'Canceled'
          : '7-Day Free Trial';

  const statusBadgeClass =
    subscription.status === 'active'
      ? 'badge-teal'
      : subscription.status === 'canceled'
        ? 'badge-crimson'
        : 'badge-amber';

  return (
    <div className="stage2-stack">
      <section className="card">
        <div className="card-header">
          <div>
            <span className="badge badge-teal" style={{ marginBottom: '0.45rem' }}>
              <CreditCard size={12} aria-hidden="true" />
              One Simple Price per Household
            </span>
            <h1 style={{ margin: 0, fontSize: '1.45rem', letterSpacing: '-0.02em' }}>
              Household Plan &amp; Billing
            </h1>
            <p className="card-subtitle" style={{ marginTop: '0.25rem' }}>
              Covers both parents, all kids, every school &amp; youth sports feed, 7:00 AM action
              briefs, and unlimited Shared Classroom/Team Feeds.
            </p>
          </div>
          <div className="inline-actions">
            {providerStatus.stripeConfigured && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyAction === 'portal'}
                onClick={handleOpenPortal}
              >
                <ExternalLink size={14} aria-hidden="true" />
                Stripe Portal
              </button>
            )}
            {providerStatus.isSandbox && subscription.planTier !== 'trial' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busyAction === 'reset-trial'}
                onClick={handleResetTrial}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Reset to 7-Day Trial
              </button>
            )}
          </div>
        </div>

        {/* Provider Mode Strip */}
        <div className="provider-strip" data-testid="billing-provider-strip" style={{ marginTop: '0.85rem' }}>
          <div className="provider-strip-badges">
            <span className={`badge ${providerStatus.isSandbox ? 'badge-amber' : 'badge-teal'}`}>
              <ShieldCheck size={12} aria-hidden="true" />
              Billing Mode: {providerStatus.mode.toUpperCase()}
            </span>
            <span className="badge badge-neutral">
              Stripe Checkout: {providerStatus.stripeConfigured ? 'Live Ready' : 'Sandbox Simulator'}
            </span>
          </div>
          <div className="provider-strip-hint">
            {providerStatus.isSandbox
              ? 'Full Billing Sandbox active — test $6/mo & $49/yr upgrades, switches, and cancellations locally. Set STRIPE_SECRET_KEY + STRIPE_PRICE_MONTHLY + STRIPE_PRICE_ANNUAL for live Stripe Checkout.'
              : 'Live Stripe Checkout enabled via configured environment variables.'}
          </div>
        </div>

        {/* Current Subscription Summary */}
        <div className="billing-status-card" data-testid="current-subscription-card">
          <div>
            <div className="kpi-label">Active Household Plan ({snapshot.household.name})</div>
            <div className="billing-current-title" data-testid="current-plan-label">
              {tierLabel}
              <span className={`badge ${statusBadgeClass}`} data-testid="current-plan-status">
                {subscription.status.toUpperCase()}
              </span>
            </div>
            <div className="roster-sub" style={{ marginTop: '0.25rem' }}>
              {subscription.status === 'trialing' && (
                <>Free trial ends {formatDate(subscription.trialEndsAt)} · Full V1 features unlocked</>
              )}
              {subscription.status === 'active' && (
                <>
                  Renews {formatDate(subscription.currentPeriodEnd)} ·{' '}
                  {formatMoney(subscription.priceCents)} / {subscription.billingInterval}
                  {subscription.stripeSubscriptionId
                    ? ` · Ref: ${subscription.stripeSubscriptionId}`
                    : ''}
                </>
              )}
              {subscription.status === 'canceled' && (
                <>Subscription canceled · Choose a plan below to reactivate anytime</>
              )}
            </div>
          </div>

          <div className="inline-actions">
            {subscription.status === 'active' && !showCancelConfirm && (
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() => setShowCancelConfirm(true)}
              >
                <XCircle size={14} aria-hidden="true" />
                Cancel Subscription
              </button>
            )}
            {subscription.status === 'canceled' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busyAction === 'reactivate-annual'}
                onClick={() => handleReactivate('annual')}
              >
                <RefreshCw size={14} aria-hidden="true" />
                Reactivate Annual ($49/yr)
              </button>
            )}
          </div>
        </div>

        {showCancelConfirm && (
          <form
            onSubmit={handleCancelSubscription}
            className="cancel-confirm-box"
            aria-label="Confirm subscription cancellation"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#991b1b' }}>
              <AlertTriangle size={16} aria-hidden="true" />
              Confirm cancellation of {tierLabel}
            </div>
            <p className="card-subtitle" style={{ margin: '0.3rem 0 0.7rem' }}>
              Your family schedule, forwarding address, and shared feeds stay saved if you return later.
            </p>
            <div className="form-field" style={{ marginBottom: '0.7rem' }}>
              <label htmlFor="cancel-reason-input">Optional cancellation note</label>
              <input
                id="cancel-reason-input"
                type="text"
                className="input"
                placeholder="e.g. Summer break, switching plans"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
            <div className="inline-actions">
              <button
                type="submit"
                className="btn btn-danger btn-sm"
                disabled={busyAction === 'cancel'}
              >
                {busyAction === 'cancel' ? 'Canceling…' : 'Confirm Cancel Plan'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowCancelConfirm(false)}
              >
                Keep My Plan
              </button>
            </div>
          </form>
        )}
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {statusMessage && (
        <div className="alert alert-success" role="status" aria-live="polite">
          <CheckCircle2 size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Pricing Tier Cards ($6/mo & $49/yr) */}
      <section className="pricing-grid" aria-label="Household subscription tiers">
        {plans.map((plan) => {
          const isCurrent =
            subscription.status === 'active' && subscription.planTier === plan.id;
          const isSwitch =
            subscription.status === 'active' && subscription.planTier !== plan.id;
          const isCanceled = subscription.status === 'canceled';
          const shortPrice = `${plan.priceDisplay}${plan.id === 'annual' ? '/yr' : '/mo'}`;
          const buttonLabel = isCurrent
            ? 'Current Active Plan'
            : isSwitch
              ? `Switch to ${plan.name} (${shortPrice})`
              : isCanceled
                ? `Reactivate ${shortPrice}`
                : `Upgrade — Pay ${shortPrice}`;

          return (
            <article
              key={plan.id}
              data-testid={`pricing-card-${plan.id}`}
              className={`pricing-card${plan.recommended ? ' is-recommended' : ''}${
                isCurrent ? ' is-current' : ''
              }`}
            >
              <div className="roster-item-top">
                <span className={`badge ${plan.recommended ? 'badge-teal' : 'badge-neutral'}`}>
                  {plan.recommended && <Sparkles size={12} aria-hidden="true" />}
                  {plan.badge}
                </span>
                {isCurrent && <span className="badge badge-teal">Active</span>}
              </div>

              <h2 className="pricing-title">{plan.name}</h2>
              <div className="pricing-price-row">
                <span className="pricing-price">{plan.priceDisplay}</span>
                <span className="pricing-interval">{plan.intervalLabel}</span>
              </div>
              {plan.monthlyEquivalent && (
                <div className="pricing-equiv">
                  Just {plan.monthlyEquivalent} billed annually · Save $23/yr
                </div>
              )}
              <p className="card-subtitle" style={{ margin: '0.5rem 0 0.9rem' }}>
                {plan.description}
              </p>

              <ul className="pricing-feature-list">
                {plan.features.map((feat) => (
                  <li key={feat}>
                    <Check size={15} aria-hidden="true" color="#0F766E" style={{ flexShrink: 0 }} />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <div style={{ marginTop: 'auto', paddingTop: '1rem' }}>
                <button
                  type="button"
                  className={`btn ${plan.recommended ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ width: '100%' }}
                  disabled={isCurrent || Boolean(busyAction)}
                  onClick={() =>
                    isCanceled ? handleReactivate(plan.id as 'monthly' | 'annual') : handlePlanSelect(plan.id as 'monthly' | 'annual')
                  }
                >
                  <CreditCard size={16} aria-hidden="true" />
                  {buttonLabel}
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Billing History Audit Log */}
      <section className="card" aria-labelledby="billing-history-heading">
        <div className="card-header">
          <h2 id="billing-history-heading" className="card-title">
            <Receipt size={18} aria-hidden="true" color="#0F766E" />
            Billing Activity &amp; Receipts ({billingHistory.length})
          </h2>
          <span className="badge badge-neutral">Persisted in SQLite</span>
        </div>

        {billingHistory.length === 0 ? (
          <p className="card-subtitle" style={{ margin: 0 }}>
            No billing activity recorded yet.
          </p>
        ) : (
          <div className="roster-list" data-testid="billing-history-list">
            {billingHistory.map((item) => (
              <div key={item.id} className="roster-item">
                <div className="roster-item-top">
                  <span className="roster-name" style={{ fontSize: '0.9rem' }}>
                    {item.summary}
                  </span>
                  <div className="tag-row">
                    <span className="badge badge-neutral">{item.providerMode.toUpperCase()}</span>
                    <span className="badge badge-teal">{formatMoney(item.amountCents)}</span>
                  </div>
                </div>
                <div className="roster-sub">
                  {formatDate(item.createdAt)} · Tier: {item.planTier}
                  {item.externalRef ? ` · Ref: ${item.externalRef}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Native <dialog> for Interactive Billing Sandbox Checkout */}
      <dialog
        ref={dialogRef}
        className="sandbox-checkout-dialog"
        aria-labelledby="sandbox-checkout-title"
        onCancel={(e) => {
          e.preventDefault();
          setPendingSandboxPlan(null);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            setPendingSandboxPlan(null);
          }
        }}
      >
        {pendingSandboxPlan && (
          <div className="sandbox-dialog-inner" data-testid="sandbox-checkout-dialog">
            <div className="roster-item-top" style={{ marginBottom: '0.65rem' }}>
              <span className="badge badge-amber">Stripe Billing Sandbox</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPendingSandboxPlan(null)}
              >
                Close
              </button>
            </div>
            <h2 id="sandbox-checkout-title" style={{ margin: '0 0 0.35rem', fontSize: '1.25rem' }}>
              Confirm {pendingSandboxPlan === 'annual' ? 'Household Annual' : 'Household Monthly'}
            </h2>
            <p className="card-subtitle" style={{ margin: '0 0 1rem' }}>
              Simulated Stripe Checkout session — no real card is charged in Sandbox mode.
            </p>

            <div className="sandbox-summary-box">
              <div className="roster-item-top">
                <span>Household</span>
                <strong>{snapshot.household.name}</strong>
              </div>
              <div className="roster-item-top">
                <span>Plan</span>
                <strong>
                  {pendingSandboxPlan === 'annual'
                    ? 'Household Annual ($49.00 / year)'
                    : 'Household Monthly ($6.00 / month)'}
                </strong>
              </div>
              <div className="roster-item-top">
                <span>Sandbox Test Card</span>
                <code>VISA •••• 4242</code>
              </div>
            </div>

            <div className="inline-actions" style={{ marginTop: '1.1rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPendingSandboxPlan(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction === 'sandbox-confirm'}
                onClick={handleConfirmSandboxCheckout}
              >
                <CheckCircle2 size={16} aria-hidden="true" />
                {busyAction === 'sandbox-confirm'
                  ? 'Completing checkout…'
                  : `Pay ${pendingSandboxPlan === 'annual' ? '$49/yr' : '$6/mo'} (Sandbox)`}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
