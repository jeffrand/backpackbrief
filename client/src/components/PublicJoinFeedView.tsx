import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Download,
  MapPin,
  Quote,
  Share2,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDayHeading, formatEventTime } from '../lib/format';
import type { PublicFeedJoinResponse, PublicFeedResponse } from '../types';

interface PublicJoinFeedViewProps {
  slug: string;
  isAuthenticated: boolean;
  hrefFor: (route: string) => string;
  onNavigate: (route: string) => void;
}

export function PublicJoinFeedView({
  slug,
  isAuthenticated,
  hrefFor,
  onNavigate,
}: PublicJoinFeedViewProps) {
  const [data, setData] = useState<PublicFeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [kidName, setKidName] = useState('');
  const [includeCoParent, setIncludeCoParent] = useState(false);
  const [coParentName, setCoParentName] = useState('');
  const [coParentEmail, setCoParentEmail] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [joinedResult, setJoinedResult] = useState<PublicFeedJoinResponse | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setJoinedResult(null);

    api
      .getPublicFeed(slug)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load shared classroom/team feed.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const handleJoinSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedName = parentName.trim();
    const trimmedEmail = parentEmail.trim();
    if (!trimmedName || !trimmedEmail) {
      setSubmitError('Please enter your name and email address to receive instant .ics invites.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.joinPublicFeed(slug, {
        parentName: trimmedName,
        parentEmail: trimmedEmail,
        parentPhone: parentPhone.trim(),
        kidName: kidName.trim(),
        coParentName: includeCoParent ? coParentName.trim() : '',
        coParentEmail: includeCoParent ? coParentEmail.trim() : '',
      });
      setJoinedResult(res);
      setData({ feed: res.feed, upcomingEvents: res.upcomingEvents });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not join this feed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadEvent = async (eventId: string, title: string) => {
    setDownloadStatus(null);
    try {
      const dl = await api.downloadPublicFeedEventIcs(slug, eventId, `${slug}-event.ics`);
      setDownloadStatus(`Downloaded ${dl.fileName} (${title})`);
    } catch (err) {
      setDownloadStatus(err instanceof Error ? err.message : 'Could not download .ics invite.');
    }
  };

  const handleDownloadFullCalendar = async () => {
    setDownloadStatus(null);
    try {
      const dl = await api.downloadPublicFeedCalendarIcs(slug, `${slug}.ics`);
      setDownloadStatus(`Downloaded ${dl.fileName} with all upcoming events.`);
    } catch (err) {
      setDownloadStatus(err instanceof Error ? err.message : 'Could not download feed calendar.');
    }
  };

  if (loading) {
    return (
      <section className="join-shell">
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontWeight: 600 }}>
            Loading shared schedule for <code>{slug}</code>…
          </p>
        </div>
      </section>
    );
  }

  if (loadError || !data) {
    return (
      <section className="join-shell">
        <div className="card" style={{ maxWidth: 620, marginInline: 'auto' }}>
          <span className="badge badge-amber" style={{ marginBottom: '0.65rem' }}>
            <Share2 size={13} aria-hidden="true" />
            Feed link: ./join/{slug}
          </span>
          <h1 style={{ margin: '0 0 0.45rem', fontSize: '1.35rem' }}>
            Shared feed not found
          </h1>
          <p style={{ color: 'var(--ink-secondary)', marginTop: 0 }}>
            {loadError || `No classroom or team feed matches "./join/${slug}".`}
          </p>
          <div className="inline-actions">
            <a
              href={hrefFor('/')}
              className="btn btn-primary"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Return to Family Week
            </a>
            {isAuthenticated && (
              <a
                href={hrefFor('/feeds')}
                className="btn btn-secondary"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/feeds');
                }}
              >
                Browse Shared Feeds
              </a>
            )}
          </div>
        </div>
      </section>
    );
  }

  const { feed, upcomingEvents } = data;

  return (
    <div className="join-shell">
      <section className="join-hero-card" aria-labelledby="public-feed-heading">
        <div className="join-hero-top">
          <div className="tag-row">
            <span className="badge badge-teal-solid">
              <Share2 size={12} aria-hidden="true" />
              Zero-App Shared {feed.category === 'sports' ? 'Team' : 'Classroom'} Feed
            </span>
            {feed.organization && (
              <span className="badge badge-hero-subtle">{feed.organization}</span>
            )}
            <span className="badge badge-hero-subtle" data-testid="public-join-slug">
              ./join/{feed.slug}
            </span>
          </div>

          <div className="join-member-pill" data-testid="public-feed-member-count">
            <Users size={15} aria-hidden="true" />
            <strong>{feed.memberCount}</strong> {feed.memberCount === 1 ? 'family' : 'families'} subscribed
          </div>
        </div>

        <h1 id="public-feed-heading" className="join-hero-title">
          {feed.name}
        </h1>
        <p className="join-hero-sub">
          Managed by <strong>{feed.organizerName || 'Feed Organizer'}</strong>. Join in 15 seconds — no
          app download, no extra portal. Every verified schedule update arrives as a native Apple,
          Google, or Outlook <code>.ics</code> calendar invite with automatic rainout updates.
        </p>

        <div className="join-trust-bar">
          <span>
            <ShieldCheck size={15} aria-hidden="true" />
            Trust-Gated: auto-dispatches &ge;{feed.autoDispatchThreshold}% confidence · rainouts &amp;
            tentative items held for organizer 1-tap review
          </span>
        </div>
      </section>

      <div className="join-layout-grid">
        {/* Left: 15-Second Parent Onboarding Form */}
        <section className="card" aria-labelledby="join-form-heading">
          {joinedResult ? (
            <div data-testid="public-join-success" role="status" aria-live="polite">
              <div className="alert alert-success" style={{ marginBottom: '1rem' }}>
                <CheckCircle2 size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>
                    {joinedResult.alreadySubscribed
                      ? 'Subscription updated!'
                      : `You're in! Welcome to ${feed.name}.`}
                  </strong>
                  <div style={{ fontWeight: 500, marginTop: '0.2rem' }}>
                    Calendar invites for {joinedResult.welcomeIcsCount} upcoming verified event
                    {joinedResult.welcomeIcsCount === 1 ? '' : 's'} will be sent to{' '}
                    <strong>{joinedResult.subscriber.parentEmail}</strong>
                    {joinedResult.coParentSubscriber
                      ? ` and ${joinedResult.coParentSubscriber.parentEmail}`
                      : ''}
                    .
                  </div>
                </div>
              </div>

              <div className="join-next-box">
                <h2 className="card-title" style={{ marginBottom: '0.35rem' }}>
                  <CalendarCheck size={18} aria-hidden="true" color="#0F766E" />
                  Add upcoming events to your calendar right now
                </h2>
                <p className="card-subtitle" style={{ marginBottom: '0.85rem' }}>
                  Grab the standards-compliant RFC 5545 <code>.ics</code> bundle now — future
                  changes &amp; rainouts will update automatically via <code>METHOD:REQUEST</code> /{' '}
                  <code>METHOD:CANCEL</code>.
                </p>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleDownloadFullCalendar}
                  >
                    <Download size={16} aria-hidden="true" />
                    Download All Upcoming Events (.ics)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setJoinedResult(null)}
                  >
                    Add Another Parent
                  </button>
                </div>
              </div>

              <div className="join-upsell-strip">
                <div>
                  <strong>Want one forwarding address for ALL your kids&apos; schools &amp; sports?</strong>
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                    Get a 7-day free household trial ($6/mo or $49/yr) with 7:00 AM action briefs.
                  </div>
                </div>
                <div className="inline-actions">
                  <a
                    href={hrefFor('/signup')}
                    className="btn btn-primary btn-sm"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate('/signup');
                    }}
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    Start Free Household Trial
                  </a>
                  {isAuthenticated && (
                    <a
                      href={hrefFor('/')}
                      className="btn btn-ghost btn-sm"
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate('/');
                      }}
                    >
                      Open Family Week
                    </a>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleJoinSubmit} aria-labelledby="join-form-heading" noValidate>
              <div className="card-header" style={{ marginBottom: '0.6rem' }}>
                <div>
                  <h2 id="join-form-heading" className="card-title">
                    <UserPlus size={18} aria-hidden="true" color="#0F766E" />
                    15-Second Parent Signup
                  </h2>
                  <p className="card-subtitle" style={{ marginTop: '0.2rem' }}>
                    Enter your email — no password or app required.
                  </p>
                </div>
                <span className="badge badge-teal">Free to join</span>
              </div>

              {submitError && (
                <div className="alert alert-error" role="alert" style={{ marginBottom: '0.9rem' }}>
                  {submitError}
                </div>
              )}

              <div className="form-stack">
                <div className="form-field">
                  <label htmlFor="join-parent-name">
                    Your full name <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="join-parent-name"
                    name="parentName"
                    type="text"
                    className="input"
                    required
                    autoComplete="name"
                    enterKeyHint="next"
                    placeholder="e.g. Jordan Taylor"
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="join-parent-email">
                    Email for instant .ics calendar invites <span aria-hidden="true">*</span>
                  </label>
                  <span id="join-email-hint" className="field-hint">
                    Works with Apple Calendar, Google Calendar, and Outlook automatically.
                  </span>
                  <input
                    id="join-parent-email"
                    name="parentEmail"
                    type="email"
                    className="input"
                    required
                    autoComplete="email"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="next"
                    aria-describedby="join-email-hint"
                    placeholder="jordan.taylor@example.com"
                    value={parentEmail}
                    onChange={(e) => setParentEmail(e.target.value)}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="join-parent-phone">Mobile phone (optional)</label>
                    <input
                      id="join-parent-phone"
                      name="parentPhone"
                      type="tel"
                      inputMode="tel"
                      className="input"
                      autoComplete="tel"
                      enterKeyHint="next"
                      placeholder="(555) 890-1234"
                      value={parentPhone}
                      onChange={(e) => setParentPhone(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="join-kid-name">Child&apos;s name (optional)</label>
                    <input
                      id="join-kid-name"
                      name="kidName"
                      type="text"
                      className="input"
                      enterKeyHint="done"
                      placeholder="e.g. Sam Taylor"
                      value={kidName}
                      onChange={(e) => setKidName(e.target.value)}
                    />
                  </div>
                </div>

                <label className="checkbox-item" htmlFor="join-include-coparent">
                  <input
                    id="join-include-coparent"
                    type="checkbox"
                    checked={includeCoParent}
                    onChange={(e) => setIncludeCoParent(e.target.checked)}
                  />
                  <span>Also send calendar invites to co-parent / partner</span>
                </label>

                {includeCoParent && (
                  <fieldset className="form-fieldset">
                    <legend>Co-Parent / Partner Details</legend>
                    <div className="form-grid-2">
                      <div className="form-field">
                        <label htmlFor="join-coparent-name">Co-parent name</label>
                        <input
                          id="join-coparent-name"
                          name="coParentName"
                          type="text"
                          className="input"
                          placeholder="e.g. Casey Taylor"
                          value={coParentName}
                          onChange={(e) => setCoParentName(e.target.value)}
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="join-coparent-email">Co-parent email</label>
                        <input
                          id="join-coparent-email"
                          name="coParentEmail"
                          type="email"
                          className="input"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder="casey.taylor@example.com"
                          value={coParentEmail}
                          onChange={(e) => setCoParentEmail(e.target.value)}
                        />
                      </div>
                    </div>
                  </fieldset>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                  style={{ width: '100%' }}
                >
                  <CalendarCheck size={17} aria-hidden="true" />
                  {submitting
                    ? 'Subscribing to feed…'
                    : `Join ${feed.name} & Get Instant .ics Invites`}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Right: Upcoming Verified Schedule Preview */}
        <section className="card" aria-labelledby="public-schedule-heading">
          <div className="card-header">
            <div>
              <h2 id="public-schedule-heading" className="card-title">
                <CalendarDays size={18} aria-hidden="true" color="#0F766E" />
                Verified Upcoming Schedule
              </h2>
              <p className="card-subtitle" style={{ marginTop: '0.15rem' }}>
                {upcomingEvents.length} confirmed event{upcomingEvents.length === 1 ? '' : 's'} ready
                for calendar sync
              </p>
            </div>
            {upcomingEvents.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadFullCalendar}
              >
                <Download size={14} aria-hidden="true" />
                All (.ics)
              </button>
            )}
          </div>

          {downloadStatus && (
            <div className="alert alert-success" role="status" style={{ marginBottom: '0.8rem' }}>
              {downloadStatus}
            </div>
          )}

          {upcomingEvents.length === 0 ? (
            <div className="empty-state">
              No verified events published yet. Join above to receive the first calendar invite as
              soon as {feed.organizerName || 'the organizer'} posts an update.
            </div>
          ) : (
            <div className="roster-list">
              {upcomingEvents.map((ev) => {
                const day = formatDayHeading(ev.startAt);
                const isCancelled = ev.icsMethod === 'CANCEL';
                return (
                  <article
                    key={ev.id}
                    className={`feed-preview-event${isCancelled ? ' is-cancelled' : ''}`}
                  >
                    <div className="roster-item-top">
                      <span className="badge badge-neutral">
                        {day.label} · {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
                      </span>
                      <span className={`badge ${isCancelled ? 'badge-crimson' : 'badge-teal'}`}>
                        {isCancelled
                          ? `CANCELLED (SEQ ${ev.icsSequence})`
                          : `${ev.confidence}% verified`}
                      </span>
                    </div>
                    <h3 className="feed-preview-event-title">{ev.title}</h3>
                    {ev.location && (
                      <div className="roster-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MapPin size={13} aria-hidden="true" />
                        {ev.location}
                      </div>
                    )}
                    {ev.actionRequired && (
                      <div className="action-pill" style={{ marginTop: '0.4rem' }}>
                        <strong>Action:</strong> {ev.actionRequired}
                      </div>
                    )}
                    {ev.sourceQuote && (
                      <div className="source-quote" style={{ marginTop: '0.45rem' }}>
                        <Quote size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
                        <span>&ldquo;{ev.sourceQuote}&rdquo;</span>
                      </div>
                    )}
                    <div style={{ marginTop: '0.55rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDownloadEvent(ev.id, ev.title)}
                      >
                        <Download size={13} aria-hidden="true" />
                        Download .ics Invite
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
