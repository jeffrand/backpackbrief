import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Plus,
  Radio,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDayHeading, formatEventTime } from '../lib/format';
import type {
  FeedBroadcastResponse,
  HouseholdSnapshot,
  HydratedSharedFeed,
  SharedFeedDemoBroadcast,
  SharedFeedSummary,
} from '../types';

interface SharedFeedsHubProps {
  snapshot: HouseholdSnapshot;
  hrefFor: (route: string) => string;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onNavigate: (route: string) => void;
}

export function SharedFeedsHub({
  snapshot,
  hrefFor,
  onUpdated,
  onNavigate,
}: SharedFeedsHubProps) {
  const [ownedFeeds, setOwnedFeeds] = useState<HydratedSharedFeed[]>([]);
  const [joinedFeeds, setJoinedFeeds] = useState<SharedFeedSummary[]>([]);
  const [demoBroadcasts, setDemoBroadcasts] = useState<SharedFeedDemoBroadcast[]>([]);
  const [selectedFeedId, setSelectedFeedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Create feed form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCategory, setNewCategory] = useState<'school' | 'sports' | 'music' | 'other'>('school');
  const [newOrg, setNewOrg] = useState('');
  const [newOrganizer, setNewOrganizer] = useState(snapshot.parents[0]?.name || '');
  const [newThreshold, setNewThreshold] = useState(85);
  const [creating, setCreating] = useState(false);

  // Broadcast parser state
  const [broadcastLabel, setBroadcastLabel] = useState('');
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcasting, setBroadcasting] = useState(false);
  const [lastBroadcastResult, setLastBroadcastResult] = useState<FeedBroadcastResponse | null>(null);

  // Roster filter & copy states
  const [rosterQuery, setRosterQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const loadHub = useCallback(async (preferredId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getFeedsHub();
      setOwnedFeeds(data.ownedFeeds);
      setJoinedFeeds(data.joinedFeeds);
      setDemoBroadcasts(data.demoBroadcasts || []);
      setSelectedFeedId((prev) => {
        const candidate = preferredId || prev;
        if (candidate && data.ownedFeeds.some((f) => f.id === candidate)) return candidate;
        return data.ownedFeeds[0]?.id || '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shared feeds.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const selectedFeed = useMemo(
    () => ownedFeeds.find((f) => f.id === selectedFeedId) || ownedFeeds[0] || null,
    [ownedFeeds, selectedFeedId]
  );

  const filteredSubscribers = useMemo(() => {
    if (!selectedFeed) return [];
    const q = rosterQuery.trim().toLowerCase();
    if (!q) return selectedFeed.subscribers;
    return selectedFeed.subscribers.filter(
      (s) =>
        s.parentName.toLowerCase().includes(q) ||
        s.parentEmail.toLowerCase().includes(q) ||
        s.kidName.toLowerCase().includes(q)
    );
  }, [selectedFeed, rosterQuery]);

  const totalFamiliesReached = useMemo(
    () => ownedFeeds.reduce((sum, f) => sum + f.memberCount, 0),
    [ownedFeeds]
  );
  const totalPendingFeedEvents = useMemo(
    () => ownedFeeds.reduce((sum, f) => sum + f.pendingEvents.length, 0),
    [ownedFeeds]
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for headless/restricted clipboard
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
  };

  const replaceOwnedFeed = (updatedFeed: HydratedSharedFeed) => {
    setOwnedFeeds((prev) => prev.map((f) => (f.id === updatedFeed.id ? updatedFeed : f)));
  };

  const handleCreateFeed = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setStatusBanner(null);
    setCreating(true);
    try {
      const res = await api.createSharedFeed({
        name: newName.trim(),
        slug: newSlug.trim() || undefined,
        category: newCategory,
        organization: newOrg.trim(),
        organizerName: newOrganizer.trim() || undefined,
        autoDispatchThreshold: newThreshold,
      });
      setOwnedFeeds((prev) => [...prev, res.feed]);
      setSelectedFeedId(res.feed.id);
      onUpdated(res.snapshot);
      setNewName('');
      setNewSlug('');
      setNewOrg('');
      setShowCreateForm(false);
      setStatusBanner(
        `Created shared feed "${res.feed.name}" — viral link ./join/${res.feed.slug} is live.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create shared feed.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteFeed = async (feed: HydratedSharedFeed) => {
    setBusyActionId(feed.id);
    setError(null);
    setStatusBanner(null);
    try {
      const res = await api.deleteSharedFeed(feed.id);
      const remaining = ownedFeeds.filter((f) => f.id !== feed.id);
      setOwnedFeeds(remaining);
      setSelectedFeedId(remaining[0]?.id || '');
      onUpdated(res.snapshot);
      setStatusBanner(`Deleted shared feed "${feed.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete feed.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRemoveSubscriber = async (feedId: string, subId: string, name: string) => {
    setBusyActionId(subId);
    setError(null);
    try {
      const res = await api.removeFeedSubscriber(feedId, subId);
      replaceOwnedFeed(res.feed);
      onUpdated(res.snapshot);
      setStatusBanner(`Removed ${name} from ${res.feed.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove subscriber.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleBroadcastSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedFeed) return;
    setError(null);
    setStatusBanner(null);
    setBroadcasting(true);
    try {
      const res = await api.broadcastToSharedFeed(selectedFeed.id, {
        sourceLabel: broadcastLabel.trim() || `${selectedFeed.name} Update`,
        rawText: broadcastText.trim(),
      });
      replaceOwnedFeed(res.feed);
      onUpdated(res.snapshot);
      setLastBroadcastResult(res);
      setStatusBanner(
        `Parsed ${res.summary.totalParsed} event(s): ${res.summary.autoBroadcastCount} auto-broadcast to ${res.summary.recipientCount} families, ${res.summary.heldCount} held for organizer 1-tap review.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse & broadcast update.');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleApproveAndBroadcast = async (
    feedId: string,
    eventId: string,
    method: 'REQUEST' | 'CANCEL' = 'REQUEST'
  ) => {
    setBusyActionId(`${eventId}-${method}`);
    setError(null);
    setStatusBanner(null);
    try {
      const res = await api.approveAndBroadcastFeedEvent(feedId, eventId, {
        method,
        bumpSequence: method === 'CANCEL',
      });
      replaceOwnedFeed(res.feed);
      onUpdated(res.snapshot);
      setStatusBanner(
        `Broadcast RFC 5545 METHOD:${res.broadcast.icsMethod} (SEQ ${res.broadcast.icsSequence}) to ${res.recipientCount} subscribed families.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not broadcast event.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDownloadBroadcastIcs = async (feedId: string, broadcastId: string) => {
    try {
      const dl = await api.downloadFeedBroadcastIcs(feedId, broadcastId);
      setStatusBanner(`Downloaded ${dl.fileName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download broadcast .ics file.');
    }
  };

  const shareAbsoluteUrl = selectedFeed
    ? `${window.location.origin}${hrefFor(`/join/${selectedFeed.slug}`)}`
    : '';

  return (
    <div className="stage2-stack">
      <section className="card">
        <div className="card-header">
          <div>
            <span className="badge badge-teal" style={{ marginBottom: '0.45rem' }}>
              <Share2 size={12} aria-hidden="true" />
              Viral Classroom &amp; Team Distribution
            </span>
            <h1 style={{ margin: 0, fontSize: '1.45rem', letterSpacing: '-0.02em' }}>
              Shared Classroom &amp; Team Feeds
            </h1>
            <p className="card-subtitle" style={{ marginTop: '0.25rem' }}>
              One room parent or coach forwards updates once — 20+ families join in 15 seconds via{' '}
              <code>./join/:slug</code> and receive instant RFC 5545 calendar invites.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreateForm((v) => !v)}
          >
            <Plus size={16} aria-hidden="true" />
            {showCreateForm ? 'Close Form' : 'Create Shared Feed'}
          </button>
        </div>

        <div className="dispatch-kpi-grid" style={{ marginTop: '0.9rem' }}>
          <div className="kpi-card">
            <div className="kpi-label">Active Shared Feeds</div>
            <div className="kpi-value" data-testid="feeds-owned-count">
              {ownedFeeds.length}
            </div>
            <div className="kpi-sub">Unlimited on all plans</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Subscribed Families</div>
            <div className="kpi-value" data-testid="feeds-total-families">
              {totalFamiliesReached}
            </div>
            <div className="kpi-sub">Across your class &amp; team feeds</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Held for Organizer</div>
            <div className="kpi-value">{totalPendingFeedEvents}</div>
            <div className="kpi-sub">&lt;85% or rainout review gate</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Viral Onboarding</div>
            <div className="kpi-value">15 sec</div>
            <div className="kpi-sub">Zero app install via ./join/:slug</div>
          </div>
        </div>
      </section>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {statusBanner && (
        <div className="alert alert-success" role="status" aria-live="polite">
          <CheckCircle2 size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusBanner}</span>
        </div>
      )}

      {showCreateForm && (
        <section className="card" aria-labelledby="create-feed-heading">
          <h2 id="create-feed-heading" className="card-title" style={{ marginBottom: '0.75rem' }}>
            <Sparkles size={18} aria-hidden="true" color="#0F766E" />
            Launch a New Shared Classroom or Team Feed
          </h2>
          <form onSubmit={handleCreateFeed} className="form-stack">
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="new-feed-name">
                  Feed Name <span aria-hidden="true">*</span>
                </label>
                <input
                  id="new-feed-name"
                  type="text"
                  className="input"
                  required
                  placeholder="e.g. Oakridge 5th Grade Band"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="new-feed-slug">Public Join Slug (optional)</label>
                <div className="input-addon-row">
                  <span className="input-addon-suffix" style={{ borderLeft: 0, borderRight: '1px solid var(--border-subtle)' }}>
                    ./join/
                  </span>
                  <input
                    id="new-feed-slug"
                    type="text"
                    className="input"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="auto-generated-from-name"
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="new-feed-category">Category</label>
                <select
                  id="new-feed-category"
                  className="select"
                  value={newCategory}
                  onChange={(e) =>
                    setNewCategory(e.target.value as 'school' | 'sports' | 'music' | 'other')
                  }
                >
                  <option value="school">School / Classroom / PTA</option>
                  <option value="sports">Youth Sports Team</option>
                  <option value="music">Music / Arts / Club</option>
                  <option value="other">Community / Other</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="new-feed-org">School or League Name</label>
                <input
                  id="new-feed-org"
                  type="text"
                  className="input"
                  placeholder="e.g. Oakridge Elementary"
                  value={newOrg}
                  onChange={(e) => setNewOrg(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="new-feed-organizer">Organizer Display Name</label>
                <input
                  id="new-feed-organizer"
                  type="text"
                  className="input"
                  placeholder="e.g. Coach Rivera or Sarah Miller (Room Parent)"
                  value={newOrganizer}
                  onChange={(e) => setNewOrganizer(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="new-feed-threshold">
                  Auto-Dispatch Confidence Threshold ({newThreshold}%)
                </label>
                <input
                  id="new-feed-threshold"
                  type="range"
                  min={70}
                  max={95}
                  step={5}
                  value={newThreshold}
                  onChange={(e) => setNewThreshold(Number(e.target.value))}
                />
                <span className="field-hint">
                  Events &ge;{newThreshold}% auto-send; lower confidence or rainout diffs hold for
                  your 1-tap approval.
                </span>
              </div>
            </div>

            <div className="inline-actions">
              <button type="submit" className="btn btn-primary" disabled={creating}>
                {creating ? 'Creating feed…' : 'Create Feed & Generate Viral Link'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCreateForm(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <div className="card" style={{ textAlign: 'center', padding: '2rem 1rem' }}>
          Loading shared classroom and team feeds…
        </div>
      ) : ownedFeeds.length === 0 ? (
        <section className="card empty-state">
          <p style={{ marginTop: 0 }}>
            You haven&apos;t created a Shared Classroom or Team Feed yet. Create one to invite 20+
            families with a single <code>./join/:slug</code> link!
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreateForm(true)}
          >
            <Plus size={16} aria-hidden="true" />
            Create Your First Shared Feed
          </button>
        </section>
      ) : (
        <>
          {/* Feed Selector Pills */}
          <div className="feed-selector-row" role="tablist" aria-label="Select shared feed">
            {ownedFeeds.map((feed) => {
              const active = selectedFeed?.id === feed.id;
              return (
                <button
                  key={feed.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`feed-selector-card${active ? ' is-selected' : ''}`}
                  onClick={() => {
                    setSelectedFeedId(feed.id);
                    setLastBroadcastResult(null);
                    setRosterQuery('');
                  }}
                >
                  <div className="roster-item-top">
                    <span className="roster-name">{feed.name}</span>
                    <span className="badge badge-teal">{feed.memberCount} families</span>
                  </div>
                  <div className="roster-sub">
                    ./join/{feed.slug}
                    {feed.pendingEvents.length > 0 && (
                      <span className="badge badge-amber" style={{ marginLeft: 8 }}>
                        {feed.pendingEvents.length} held
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedFeed && (
            <div className="feeds-workbench-grid">
              {/* Left Column: Viral Share Link + Trust-Gated Broadcast Parser + Held Queue */}
              <div className="stage2-stack">
                <section className="card" aria-labelledby="viral-share-heading">
                  <div className="card-header">
                    <div>
                      <h2 id="viral-share-heading" className="card-title">
                        <Radio size={18} aria-hidden="true" color="#0F766E" />
                        {selectedFeed.name}
                      </h2>
                      <p className="card-subtitle" style={{ marginTop: '0.15rem' }}>
                        {selectedFeed.organization || 'Shared Feed'} · Managed by{' '}
                        {selectedFeed.organizerName}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busyActionId === selectedFeed.id}
                      onClick={() => handleDeleteFeed(selectedFeed)}
                      aria-label={`Delete ${selectedFeed.name}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      Delete
                    </button>
                  </div>

                  <div className="viral-link-box">
                    <div className="viral-link-label">Public 15-Second Parent Onboarding Link</div>
                    <code className="viral-link-code" data-testid="selected-feed-join-link">
                      ./join/{selectedFeed.slug}
                    </code>
                    <div className="inline-actions" style={{ marginTop: '0.6rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onNavigate(`/join/${selectedFeed.slug}`)}
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                        Open Public /join/{selectedFeed.slug}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => copyText(`link-${selectedFeed.id}`, shareAbsoluteUrl)}
                      >
                        {copiedKey === `link-${selectedFeed.id}` ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        {copiedKey === `link-${selectedFeed.id}` ? 'Copied Link!' : 'Copy Share Link'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          copyText(
                            `blurb-${selectedFeed.id}`,
                            `Join ${selectedFeed.name} on BackpackBrief in 15 seconds (no app needed) to get instant calendar invites & rainout alerts: ${shareAbsoluteUrl}`
                          )
                        }
                      >
                        {copiedKey === `blurb-${selectedFeed.id}` ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Share2 size={14} aria-hidden="true" />
                        )}
                        {copiedKey === `blurb-${selectedFeed.id}`
                          ? 'Copied Blurb!'
                          : 'Copy GroupMe / PTA Blurb'}
                      </button>
                    </div>
                  </div>

                  <div className="feed-meta-strip">
                    <span>
                      <Mail size={14} aria-hidden="true" />
                      Feed email: <code>{selectedFeed.forwardingEmail}</code>
                    </span>
                    <span>
                      <ShieldCheck size={14} aria-hidden="true" />
                      Auto-broadcast &ge;{selectedFeed.autoDispatchThreshold}% · Rainouts held for
                      1-tap review
                    </span>
                  </div>
                </section>

                {/* Organizer Broadcast & Trust-Gated Parser */}
                <section className="card" aria-labelledby="feed-broadcast-heading">
                  <h2 id="feed-broadcast-heading" className="card-title" style={{ marginBottom: '0.25rem' }}>
                    <Send size={18} aria-hidden="true" color="#0F766E" />
                    Broadcast Update to {selectedFeed.memberCount} Families
                  </h2>
                  <p className="card-subtitle" style={{ marginBottom: '0.85rem' }}>
                    Paste a teacher note, PTA newsletter, or coach text. High-confidence items
                    (&ge;{selectedFeed.autoDispatchThreshold}%) broadcast immediately; low-confidence
                    or rainout alerts hold below for your 1-tap review.
                  </p>

                  {demoBroadcasts.length > 0 && (
                    <div className="demo-sample-row" style={{ marginBottom: '0.85rem' }}>
                      {demoBroadcasts.map((sample) => (
                        <button
                          key={sample.id}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setBroadcastLabel(sample.sourceLabel);
                            setBroadcastText(sample.rawText);
                          }}
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          Load Demo: {sample.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleBroadcastSubmit} className="form-stack">
                    <div className="form-field">
                      <label htmlFor="feed-broadcast-label">Update label / subject</label>
                      <input
                        id="feed-broadcast-label"
                        type="text"
                        className="input"
                        placeholder={`e.g. ${selectedFeed.name} Weekly Update`}
                        value={broadcastLabel}
                        onChange={(e) => setBroadcastLabel(e.target.value)}
                      />
                    </div>
                    <div className="form-field">
                      <label htmlFor="feed-broadcast-text">
                        Message or newsletter excerpt <span aria-hidden="true">*</span>
                      </label>
                      <textarea
                        id="feed-broadcast-text"
                        className="textarea"
                        rows={4}
                        required
                        placeholder="Paste class newsletter or coach chat text here..."
                        value={broadcastText}
                        onChange={(e) => setBroadcastText(e.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={broadcasting || !broadcastText.trim()}
                    >
                      <Send size={15} aria-hidden="true" />
                      {broadcasting
                        ? 'Parsing & checking trust gate…'
                        : `Parse & Trust-Gate for ${selectedFeed.memberCount} Families`}
                    </button>
                  </form>

                  {lastBroadcastResult && (
                    <div
                      className="broadcast-result-box"
                      data-testid="feed-broadcast-result"
                      style={{ marginTop: '1rem' }}
                    >
                      <div className="roster-item-top" style={{ marginBottom: '0.45rem' }}>
                        <strong>Trust-Gate Result</strong>
                        <div className="tag-row">
                          <span className="badge badge-teal">
                            {lastBroadcastResult.summary.autoBroadcastCount} Auto-Broadcast
                          </span>
                          <span className="badge badge-amber">
                            {lastBroadcastResult.summary.heldCount} Held for Organizer
                          </span>
                        </div>
                      </div>
                      {lastBroadcastResult.autoDispatched.map((item) => (
                        <div key={item.event.id} className="roster-sub" style={{ marginTop: 4 }}>
                          <strong style={{ color: '#065f46' }}>Auto-sent:</strong> {item.event.title}{' '}
                          ({item.event.confidence}%) &rarr; {item.broadcast.recipientCount} families
                        </div>
                      ))}
                      {lastBroadcastResult.heldForReview.map((item) => (
                        <div key={item.id} className="roster-sub" style={{ marginTop: 4 }}>
                          <strong style={{ color: '#92400e' }}>Held:</strong> {item.title} (
                          {item.confidence}%) — {item.diffSummary}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Organizer 1-Tap Approval Queue for this feed */}
                <section className="card" aria-labelledby="feed-held-heading">
                  <div className="card-header">
                    <h2 id="feed-held-heading" className="card-title">
                      <AlertTriangle size={18} aria-hidden="true" color="#B45309" />
                      Held for Organizer Approval ({selectedFeed.pendingEvents.length})
                    </h2>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onNavigate('/review')}
                    >
                      Full Review Queue
                    </button>
                  </div>

                  {selectedFeed.pendingEvents.length === 0 ? (
                    <p className="card-subtitle" style={{ margin: 0 }}>
                      All clear — no tentative or rainout updates waiting on organizer approval for{' '}
                      {selectedFeed.name}.
                    </p>
                  ) : (
                    <div className="roster-list">
                      {selectedFeed.pendingEvents.map((ev) => {
                        const day = formatDayHeading(ev.startAt);
                        return (
                          <article
                            key={ev.id}
                            className="review-preview-item"
                            data-testid={`feed-held-${ev.id}`}
                          >
                            <div className="roster-item-top">
                              <span className="roster-name">{ev.title}</span>
                              <span className="badge badge-amber">{ev.confidence}%</span>
                            </div>
                            <div className="roster-sub">
                              {day.label} · {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
                              {ev.location ? ` · ${ev.location}` : ''}
                            </div>
                            {ev.diffSummary && (
                              <div className="roster-sub" style={{ color: '#92400e', fontWeight: 600 }}>
                                {ev.diffSummary}
                              </div>
                            )}
                            {ev.sourceQuote && (
                              <div className="roster-sub" style={{ fontStyle: 'italic' }}>
                                &ldquo;{ev.sourceQuote}&rdquo;
                              </div>
                            )}
                            <div className="inline-actions" style={{ marginTop: '0.55rem' }}>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busyActionId === `${ev.id}-REQUEST`}
                                onClick={() =>
                                  handleApproveAndBroadcast(selectedFeed.id, ev.id, 'REQUEST')
                                }
                              >
                                <CheckCircle2 size={14} aria-hidden="true" />
                                Approve &amp; Broadcast to {selectedFeed.memberCount} Families
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline btn-sm"
                                disabled={busyActionId === `${ev.id}-CANCEL`}
                                onClick={() =>
                                  handleApproveAndBroadcast(selectedFeed.id, ev.id, 'CANCEL')
                                }
                              >
                                <XCircle size={14} aria-hidden="true" />
                                Broadcast Cancel
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              {/* Right Column: Subscribed Families Roster (20+ Families) + Broadcast Audit Log */}
              <div className="stage2-stack">
                <section className="card" aria-labelledby="feed-roster-heading">
                  <div className="card-header">
                    <h2 id="feed-roster-heading" className="card-title">
                      <Users size={18} aria-hidden="true" color="#0F766E" />
                      Subscribed Families ({selectedFeed.subscribers.length})
                    </h2>
                    <span className="badge badge-teal">20+ family ready</span>
                  </div>

                  <search>
                    <div className="form-field" style={{ marginBottom: '0.75rem' }}>
                      <label htmlFor="roster-search" className="visually-hidden">
                        Filter subscribed families
                      </label>
                      <div className="search-input-wrap">
                        <Search size={15} aria-hidden="true" className="search-input-icon" />
                        <input
                          id="roster-search"
                          type="search"
                          className="input search-input"
                          placeholder="Search parent name, email, or child..."
                          value={rosterQuery}
                          onChange={(e) => setRosterQuery(e.target.value)}
                        />
                      </div>
                    </div>
                  </search>

                  <div className="subscriber-roster-scroll" data-testid="feed-subscriber-roster">
                    {filteredSubscribers.length === 0 ? (
                      <p className="card-subtitle" style={{ margin: '0.5rem 0' }}>
                        No subscribed families match &ldquo;{rosterQuery}&rdquo;.
                      </p>
                    ) : (
                      filteredSubscribers.map((sub) => (
                        <div key={sub.id} className="subscriber-row">
                          <div style={{ minWidth: 0 }}>
                            <div className="roster-name" style={{ fontSize: '0.88rem' }}>
                              {sub.parentName}
                              {sub.kidName && (
                                <span className="badge badge-neutral" style={{ marginLeft: 6 }}>
                                  {sub.kidName}
                                </span>
                              )}
                            </div>
                            <div className="roster-sub" style={{ overflowWrap: 'anywhere' }}>
                              {sub.parentEmail}
                              {sub.parentPhone ? ` · ${sub.parentPhone}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Remove ${sub.parentName}`}
                            disabled={busyActionId === sub.id}
                            onClick={() =>
                              handleRemoveSubscriber(selectedFeed.id, sub.id, sub.parentName)
                            }
                          >
                            Remove
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="card" aria-labelledby="feed-broadcasts-heading">
                  <h2 id="feed-broadcasts-heading" className="card-title" style={{ marginBottom: '0.65rem' }}>
                    <CheckCircle2 size={18} aria-hidden="true" color="#0F766E" />
                    Broadcast Delivery Log ({selectedFeed.broadcasts.length})
                  </h2>

                  {selectedFeed.broadcasts.length === 0 ? (
                    <p className="card-subtitle" style={{ margin: 0 }}>
                      No broadcasts sent yet for {selectedFeed.name}.
                    </p>
                  ) : (
                    <div className="roster-list" data-testid="feed-broadcast-log">
                      {selectedFeed.broadcasts.map((b) => (
                        <div key={b.id} className="roster-item">
                          <div className="roster-item-top">
                            <span className="roster-name" style={{ fontSize: '0.88rem' }}>
                              {b.subject}
                            </span>
                            <span
                              className={`badge ${
                                b.icsMethod === 'CANCEL' ? 'badge-crimson' : 'badge-teal'
                              }`}
                            >
                              METHOD:{b.icsMethod} (SEQ {b.icsSequence})
                            </span>
                          </div>
                          <div className="roster-sub">
                            Delivered to <strong>{b.recipientCount} families</strong> ·{' '}
                            {b.deliveryMode.toUpperCase()} ({b.status})
                          </div>
                          {b.hasIcs && (
                            <div style={{ marginTop: '0.4rem' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleDownloadBroadcastIcs(selectedFeed.id, b.id)}
                              >
                                <Download size={13} aria-hidden="true" />
                                Download Broadcast .ics
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {joinedFeeds.length > 0 && (
            <section className="card">
              <h2 className="card-title" style={{ marginBottom: '0.65rem' }}>
                Other Shared Feeds Your Household Joined
              </h2>
              <div className="roster-list">
                {joinedFeeds.map((f) => (
                  <div key={f.id} className="roster-item">
                    <div className="roster-item-top">
                      <span className="roster-name">{f.name}</span>
                      <span className="badge badge-teal">{f.memberCount} families</span>
                    </div>
                    <div className="roster-sub">
                      {f.organization} ·{' '}
                      <a
                        href={hrefFor(`/join/${f.slug}`)}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/join/${f.slug}`);
                        }}
                      >
                        ./join/{f.slug}
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
