import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  MailCheck,
  Phone,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react';
import { api, setStoredSessionToken } from './lib/api';
import { useAppRouter } from './lib/routing';
import type { AuthResponse, HouseholdSnapshot, User } from './types';
import { Navbar } from './components/Navbar';
import { ForwardingBanner } from './components/ForwardingBanner';
import { WeekSchedule } from './components/WeekSchedule';
import { OnboardingWizard } from './components/OnboardingWizard';
import { HouseholdSettings } from './components/HouseholdSettings';
import { AuthView } from './components/AuthView';
import { IngestionHub } from './components/IngestionHub';
import { ReviewQueue } from './components/ReviewQueue';
import { DispatchLog } from './components/DispatchLog';
import { ActionBriefView } from './components/ActionBriefView';
import { SharedFeedsHub } from './components/SharedFeedsHub';
import { PublicJoinFeedView } from './components/PublicJoinFeedView';
import { BillingView } from './components/BillingView';

export function App() {
  const { route, navigate, hrefFor } = useAppRouter();
  const [user, setUser] = useState<User | null>(null);
  const [snapshot, setSnapshot] = useState<HouseholdSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const applyAuthResponse = useCallback((res: AuthResponse) => {
    setUser(res.user);
    setSnapshot({
      household: res.household,
      parents: res.parents,
      kids: res.kids,
      activities: res.activities,
      subscription: res.subscription,
      confirmedEvents: res.confirmedEvents,
      pendingReviewEvents: res.pendingReviewEvents,
      recentIngestions: res.recentIngestions || [],
      dispatches: res.dispatches,
      sharedFeeds: res.sharedFeeds,
      stats: res.stats,
    });
  }, []);

  const loadDemoWorkspace = useCallback(async () => {
    const demo = await api.startDemoSession();
    applyAuthResponse(demo);
    navigate('/');
  }, [applyAuthResponse, navigate]);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      setLoading(true);
      setBootError(null);
      try {
        const session = await api.getSession();
        if (session.authenticated) {
          if (active) {
            applyAuthResponse(session);
            setLoading(false);
          }
          return;
        }

        setStoredSessionToken(null);
        const demo = await api.startDemoSession();
        if (active) {
          applyAuthResponse(demo);
        }
      } catch (err) {
        if (active) {
          setBootError(
            err instanceof Error ? err.message : 'Unable to connect to BackpackBrief server.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [applyAuthResponse]);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setSnapshot(null);
    navigate('/login');
  };

  const handleAuthSuccess = (res: AuthResponse, isNewSignup: boolean) => {
    applyAuthResponse(res);
    if (isNewSignup || !res.household.onboardingCompleted) {
      navigate('/onboarding');
    } else {
      navigate('/');
    }
  };

  const isJoinRoute = route.startsWith('/join/');
  const joinSlug = isJoinRoute ? route.slice('/join/'.length) : '';

  useEffect(() => {
    const titleMap: Record<string, string> = {
      '/': 'Week Overview | BackpackBrief',
      '/inbox': 'Universal Ingestion Hub | BackpackBrief',
      '/review': '1-Tap Review Queue | BackpackBrief',
      '/dispatches': 'Parent Dispatch Log | BackpackBrief',
      '/brief': '7:00 AM Action Brief | BackpackBrief',
      '/feeds': 'Shared Classroom & Team Feeds | BackpackBrief',
      '/billing': 'Plan & Billing | BackpackBrief',
      '/onboarding': '2-Minute Household Setup | BackpackBrief',
      '/household': 'Household Settings | BackpackBrief',
      '/login': 'Sign In | BackpackBrief',
      '/signup': 'Create Household | BackpackBrief',
    };
    if (isJoinRoute) {
      document.title = `Join ${joinSlug} | BackpackBrief`;
    } else {
      document.title = titleMap[route] || 'BackpackBrief — Zero-App Family Calendar';
    }
  }, [route, isJoinRoute, joinSlug]);

  const planTierDisplay =
    snapshot?.subscription?.planTier === 'annual'
      ? '$49/yr Annual'
      : snapshot?.subscription?.planTier === 'monthly'
        ? '$6/mo Monthly'
        : snapshot?.subscription?.planTier === 'canceled'
          ? 'Canceled'
          : '7-Day Trial';

  return (
    <>
      <Navbar
        route={route}
        user={user}
        household={snapshot?.household || null}
        pendingReviewCount={snapshot?.stats.pendingReviewCount || 0}
        hrefFor={hrefFor}
        onNavigate={navigate}
        onLogout={handleLogout}
      />

      <main id="main-content" className="page-shell">
        {isJoinRoute ? (
          <PublicJoinFeedView
            slug={joinSlug}
            isAuthenticated={Boolean(user && snapshot)}
            hrefFor={hrefFor}
            onNavigate={navigate}
          />
        ) : loading ? (
          <div className="card" style={{ textAlign: 'center', padding: '2.25rem 1rem' }}>
            <h1 style={{ margin: '0 0 0.35rem', fontSize: '1.35rem', letterSpacing: '-0.02em' }}>
              BackpackBrief — Zero-App Family Calendar
            </h1>
            <p style={{ margin: 0, color: 'var(--ink-secondary)', fontWeight: 600 }}>
              Loading your family schedule…
            </p>
          </div>
        ) : bootError ? (
          <div className="alert alert-error" role="alert">
            {bootError}
          </div>
        ) : route === '/login' || route === '/signup' ? (
          <AuthView
            mode={route === '/signup' ? 'signup' : 'login'}
            onSwitchMode={(next) => navigate(next === 'signup' ? '/signup' : '/login')}
            onAuthSuccess={handleAuthSuccess}
            onLoadDemo={loadDemoWorkspace}
          />
        ) : !snapshot ? (
          <AuthView
            mode="login"
            onSwitchMode={(next) => navigate(next === 'signup' ? '/signup' : '/login')}
            onAuthSuccess={handleAuthSuccess}
            onLoadDemo={loadDemoWorkspace}
          />
        ) : route === '/onboarding' ? (
          <OnboardingWizard
            snapshot={snapshot}
            onUpdated={setSnapshot}
            onFinished={() => navigate('/')}
          />
        ) : route === '/inbox' ? (
          <IngestionHub
            snapshot={snapshot}
            onUpdated={setSnapshot}
            onOpenReview={() => navigate('/review')}
            onOpenWeek={() => navigate('/')}
          />
        ) : route === '/review' ? (
          <ReviewQueue
            snapshot={snapshot}
            onUpdated={setSnapshot}
            onOpenIngest={() => navigate('/inbox')}
            onOpenWeek={() => navigate('/')}
          />
        ) : route === '/dispatches' ? (
          <DispatchLog
            snapshot={snapshot}
            onUpdated={setSnapshot}
            onOpenBrief={() => navigate('/brief')}
            onOpenWeek={() => navigate('/')}
          />
        ) : route === '/brief' ? (
          <ActionBriefView
            snapshot={snapshot}
            onUpdated={setSnapshot}
            onOpenDispatches={() => navigate('/dispatches')}
            onOpenHousehold={() => navigate('/household')}
            onOpenReview={() => navigate('/review')}
          />
        ) : route === '/feeds' ? (
          <SharedFeedsHub
            snapshot={snapshot}
            hrefFor={hrefFor}
            onUpdated={setSnapshot}
            onNavigate={navigate}
          />
        ) : route === '/billing' ? (
          <BillingView
            snapshot={snapshot}
            hrefFor={hrefFor}
            onUpdated={setSnapshot}
          />
        ) : route === '/household' ? (
          <HouseholdSettings snapshot={snapshot} onUpdated={setSnapshot} />
        ) : (
          <>
            {snapshot.household.isDemo && (
              <div className="demo-strip" role="region" aria-label="Demo mode notice">
                <div>
                  <strong>Live Demo Workspace:</strong> Viewing the seeded{' '}
                  <strong>Miller Family</strong> week (Maya 3rd Grade &amp; Leo 5th Grade).
                </div>
                <div className="demo-strip-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => navigate('/signup')}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    Start Your Own Household
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => navigate('/onboarding')}
                  >
                    Walk Through 2-Min Setup
                  </button>
                </div>
              </div>
            )}

            <ForwardingBanner
              household={snapshot.household}
              parentCount={snapshot.stats.parentCount}
              onOpenOnboarding={() => navigate('/onboarding')}
              onOpenIngest={() => navigate('/inbox')}
            />

            <section className="kpi-grid" aria-label="Household summary metrics">
              <div className="kpi-card">
                <div className="kpi-label">This Week</div>
                <div className="kpi-value">{snapshot.stats.confirmedCount}</div>
                <div className="kpi-sub">Confirmed events</div>
              </div>
              <button
                type="button"
                className="kpi-card kpi-card-button"
                onClick={() => navigate('/brief')}
              >
                <div className="kpi-label">Action Items</div>
                <div className="kpi-value">{snapshot.stats.actionItemsCount}</div>
                <div className="kpi-sub">Preview 7:00 AM Brief &rarr;</div>
              </button>
              <button
                type="button"
                className="kpi-card kpi-card-button"
                onClick={() => navigate('/review')}
              >
                <div className="kpi-label">Needs Review</div>
                <div className="kpi-value">{snapshot.stats.pendingReviewCount}</div>
                <div className="kpi-sub">Open 1-tap queue &rarr;</div>
              </button>
              <button
                type="button"
                className="kpi-card kpi-card-button"
                onClick={() => navigate('/billing')}
              >
                <div className="kpi-label">Plan &amp; Billing</div>
                <div className="kpi-value" data-testid="dashboard-plan-kpi">
                  {planTierDisplay}
                </div>
                <div className="kpi-sub">
                  {snapshot.stats.parentCount} parents · Manage plan &rarr;
                </div>
              </button>
            </section>

            <div className="dashboard-grid">
              <div>
                <WeekSchedule
                  events={snapshot.confirmedEvents}
                  kids={snapshot.kids}
                  onStartOnboarding={() => navigate('/onboarding')}
                  onSnapshotUpdated={setSnapshot}
                  onOpenDispatches={() => navigate('/dispatches')}
                />
              </div>

              <aside aria-label="Household roster and previews">
                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">
                      <Users size={18} aria-hidden="true" />
                      Parents &amp; Zero-App Delivery
                    </h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => navigate('/household')}
                    >
                      Edit
                    </button>
                  </div>
                  <div className="roster-list">
                    {snapshot.parents.map((p) => (
                      <div key={p.id || p.slot} className="roster-item">
                        <div className="roster-item-top">
                          <span className="roster-name">{p.name}</span>
                          <span className="badge badge-teal">Parent {p.slot}</span>
                        </div>
                        <div className="roster-sub">{p.email}</div>
                        {p.phone && (
                          <div className="roster-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Phone size={12} aria-hidden="true" />
                            {p.phone}
                          </div>
                        )}
                        <div className="tag-row">
                          {p.receiveInvites && (
                            <span className="badge badge-neutral">
                              <MailCheck size={12} aria-hidden="true" /> .ics Invites
                            </span>
                          )}
                          {p.receiveBriefSms && (
                            <span className="badge badge-neutral">
                              <BellRing size={12} aria-hidden="true" /> 7am SMS
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">Kids &amp; Activities</h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => navigate('/onboarding')}
                    >
                      Manage
                    </button>
                  </div>
                  {snapshot.kids.length === 0 ? (
                    <p className="card-subtitle">No kids added yet. Open the 2-minute setup wizard.</p>
                  ) : (
                    <div className="roster-list">
                      {snapshot.kids.map((kid) => {
                        const kidActs = snapshot.activities.filter((a) => a.kidId === kid.id);
                        return (
                          <div key={kid.id} className="roster-item">
                            <div className="roster-item-top">
                              <span className="roster-name" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span className="kid-dot" style={{ backgroundColor: kid.colorHex }} aria-hidden="true" />
                                {kid.name}
                              </span>
                              <span className="badge badge-neutral">{kid.gradeOrAge}</span>
                            </div>
                            {kid.schoolName && <div className="roster-sub">{kid.schoolName}</div>}
                            {kidActs.length > 0 && (
                              <div className="tag-row">
                                {kidActs.map((act) => (
                                  <span key={act.id} className="badge badge-neutral">
                                    {act.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {snapshot.pendingReviewEvents.length > 0 && (
                  <section className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        <AlertTriangle size={17} aria-hidden="true" color="#B45309" />
                        Held for Review (&lt;85%)
                      </h2>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => navigate('/review')}
                      >
                        Review ({snapshot.pendingReviewEvents.length})
                      </button>
                    </div>
                    <div className="roster-list">
                      {snapshot.pendingReviewEvents.map((item) => (
                        <div key={item.id} className="review-preview-item">
                          <div className="roster-item-top">
                            <span className="roster-name">{item.title}</span>
                            <span className="badge badge-amber">{item.confidence}%</span>
                          </div>
                          {item.diffSummary && (
                            <div className="roster-sub" style={{ color: '#92400e', fontWeight: 600 }}>
                              {item.diffSummary}
                            </div>
                          )}
                          <div className="roster-sub" style={{ fontStyle: 'italic' }}>
                            &ldquo;{item.sourceQuote}&rdquo;
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {snapshot.sharedFeeds.length > 0 && (
                  <section className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        <Share2 size={17} aria-hidden="true" />
                        Shared Class &amp; Team Feeds
                      </h2>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => navigate('/feeds')}
                      >
                        Manage Feeds
                      </button>
                    </div>
                    <div className="roster-list">
                      {snapshot.sharedFeeds.map((feed) => (
                        <div key={feed.id} className="roster-item">
                          <div className="roster-item-top">
                            <span className="roster-name">{feed.name}</span>
                            <span className="badge badge-teal">{feed.memberCount} families</span>
                          </div>
                          <div className="roster-sub">
                            <a
                              href={hrefFor(`/join/${feed.slug}`)}
                              onClick={(e) => {
                                e.preventDefault();
                                navigate(`/join/${feed.slug}`);
                              }}
                            >
                              ./join/{feed.slug}
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {snapshot.dispatches.length > 0 && (
                  <section className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        <CheckCircle2 size={17} aria-hidden="true" color="#0F766E" />
                        Recent Parent Dispatches
                      </h2>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => navigate('/dispatches')}
                      >
                        Full Log ({snapshot.stats.dispatchCount})
                      </button>
                    </div>
                    <div className="roster-list">
                      {snapshot.dispatches.slice(0, 4).map((d) => (
                        <div key={d.id} className="roster-item">
                          <div className="roster-name" style={{ fontSize: '0.86rem' }}>
                            {d.subject}
                          </div>
                          <div className="roster-sub">
                            {d.channel === 'ics_email'
                              ? `${d.recipientEmail} · METHOD:${d.icsMethod} (SEQ ${d.icsSequence})`
                              : `${d.recipientPhone || d.recipientEmail} · ${d.channel === 'brief_sms' ? '7am SMS' : '7am Email'}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </aside>
            </div>
          </>
        )}
      </main>
    </>
  );
}
