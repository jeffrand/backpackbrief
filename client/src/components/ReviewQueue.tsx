import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Inbox,
  MapPin,
  Quote,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDayHeading, formatEventTime } from '../lib/format';
import type { ExtractedEvent, HouseholdSnapshot } from '../types';

interface ReviewQueueProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onOpenIngest: () => void;
  onOpenWeek: () => void;
}

interface EditDraft {
  title: string;
  startLocal: string;
  endLocal: string;
  allDay: boolean;
  location: string;
  actionRequired: string;
  kidId: string;
  activityId: string;
}

function isoToLocalInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputValueToIso(val: string): string | null {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function HighlightedSourceContext({
  rawContent,
  quote,
}: {
  rawContent: string;
  quote: string;
}) {
  if (!rawContent) return null;
  const trimmedQuote = (quote || '').trim();
  if (!trimmedQuote) {
    return <pre className="source-context-pre">{rawContent}</pre>;
  }
  const idx = rawContent.indexOf(trimmedQuote);
  if (idx === -1) {
    return <pre className="source-context-pre">{rawContent}</pre>;
  }
  const before = rawContent.slice(0, idx);
  const match = rawContent.slice(idx, idx + trimmedQuote.length);
  const after = rawContent.slice(idx + trimmedQuote.length);

  return (
    <pre className="source-context-pre">
      {before}
      <mark className="source-highlight">{match}</mark>
      {after}
    </pre>
  );
}

export function ReviewQueue({
  snapshot,
  onUpdated,
  onOpenIngest,
  onOpenWeek,
}: ReviewQueueProps) {
  const [pendingEvents, setPendingEvents] = useState<ExtractedEvent[]>(snapshot.pendingReviewEvents);
  const [dismissedEvents, setDismissedEvents] = useState<ExtractedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getReviewQueue();
      setPendingEvents(res.pendingEvents);
      setDismissedEvents(res.dismissedEvents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load review queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const startEditing = (ev: ExtractedEvent) => {
    setEditingId(ev.id);
    setDraft({
      title: ev.title,
      startLocal: isoToLocalInputValue(ev.startAt),
      endLocal: isoToLocalInputValue(ev.endAt),
      allDay: ev.allDay,
      location: ev.location,
      actionRequired: ev.actionRequired,
      kidId: ev.kidId || '',
      activityId: ev.activityId || '',
    });
    setError(null);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraft(null);
  };

  const handleApprove = async (ev: ExtractedEvent, withDraft = false) => {
    setBusyId(ev.id);
    setError(null);
    try {
      const payload =
        withDraft && draft
          ? {
              title: draft.title,
              startAt: localInputValueToIso(draft.startLocal) || ev.startAt,
              endAt: draft.allDay ? null : localInputValueToIso(draft.endLocal),
              allDay: draft.allDay,
              location: draft.location,
              actionRequired: draft.actionRequired,
              kidId: draft.kidId || null,
              activityId: draft.activityId || null,
            }
          : undefined;

      const res = await api.approveReviewEvent(ev.id, payload);
      onUpdated(res.snapshot);
      setPendingEvents((prev) => prev.filter((item) => item.id !== ev.id));
      if (editingId === ev.id) cancelEditing();
      setStatusMessage(`Approved "${res.event.title}" — added to your confirmed Week Schedule.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveDraftOnly = async (ev: ExtractedEvent) => {
    if (!draft) return;
    setBusyId(ev.id);
    setError(null);
    try {
      const res = await api.updateReviewEvent(ev.id, {
        title: draft.title,
        startAt: localInputValueToIso(draft.startLocal) || ev.startAt,
        endAt: draft.allDay ? null : localInputValueToIso(draft.endLocal),
        allDay: draft.allDay,
        location: draft.location,
        actionRequired: draft.actionRequired,
        kidId: draft.kidId || null,
        activityId: draft.activityId || null,
      });
      onUpdated(res.snapshot);
      setPendingEvents((prev) => prev.map((item) => (item.id === ev.id ? res.event : item)));
      cancelEditing();
      setStatusMessage(`Saved edits to "${res.event.title}". Ready for 1-tap approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (ev: ExtractedEvent) => {
    setBusyId(ev.id);
    setError(null);
    try {
      const res = await api.dismissReviewEvent(ev.id);
      onUpdated(res.snapshot);
      setPendingEvents((prev) => prev.filter((item) => item.id !== ev.id));
      setDismissedEvents((prev) => [res.event, ...prev.filter((item) => item.id !== ev.id)]);
      if (editingId === ev.id) cancelEditing();
      setStatusMessage(`Dismissed "${ev.title}". You can restore it below if needed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dismiss item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (ev: ExtractedEvent) => {
    setBusyId(ev.id);
    setError(null);
    try {
      const res = await api.restoreReviewEvent(ev.id);
      onUpdated(res.snapshot);
      setDismissedEvents((prev) => prev.filter((item) => item.id !== ev.id));
      setPendingEvents((prev) => [res.event, ...prev]);
      setStatusMessage(`Restored "${ev.title}" back to the Review Queue.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore item.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stage2-stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title" style={{ fontSize: '1.35rem' }}>
              <AlertTriangle size={20} aria-hidden="true" color="#B45309" />
              1-Tap Low-Confidence Review Queue
            </h1>
            <p className="card-subtitle">
              Items under 85% confidence and sports rainout/schedule diffs pause here so parents inspect verbatim citations before calendar invites go out.
            </p>
          </div>
          <div className="inline-actions">
            <span className={`badge ${pendingEvents.length > 0 ? 'badge-amber' : 'badge-teal'}`}>
              {pendingEvents.length} awaiting review
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenIngest}>
              <Inbox size={15} aria-hidden="true" />
              Ingest New Source
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="alert alert-success" role="status" aria-live="polite" style={{ marginBottom: '1rem' }}>
            <CheckCircle2 size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{statusMessage}</span>
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}

        {loading ? (
          <p className="card-subtitle">Loading review queue…</p>
        ) : pendingEvents.length === 0 ? (
          <div className="empty-state" data-testid="review-queue-empty">
            <CheckCircle2 size={32} color="#0F766E" aria-hidden="true" style={{ marginBottom: '0.5rem' }} />
            <p style={{ margin: '0 0 0.35rem', fontWeight: 800, color: 'var(--ink-primary)' }}>
              All caught up — zero uncertain items waiting!
            </p>
            <p style={{ margin: '0 0 1rem', fontSize: '0.9rem' }}>
              Every confirmed school &amp; sports event is synced on your Week Schedule.
            </p>
            <div className="inline-actions" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={onOpenWeek}>
                <Calendar size={15} aria-hidden="true" />
                Open Week Schedule
              </button>
              <button type="button" className="btn btn-secondary" onClick={onOpenIngest}>
                <Inbox size={15} aria-hidden="true" />
                Test an Ingestion Pipe
              </button>
            </div>
          </div>
        ) : (
          <div className="event-list" data-testid="review-queue-list">
            {pendingEvents.map((ev) => {
              const isEditing = editingId === ev.id && draft !== null;
              const isBusy = busyId === ev.id;
              return (
                <article
                  key={ev.id}
                  data-testid={`review-card-${ev.id}`}
                  className={`event-card review-card ${ev.icsMethod === 'CANCEL' ? 'event-card-cancel' : 'event-card-diff'}`}
                >
                  <div className="event-meta-top">
                    <div className="event-badges">
                      <span className="badge badge-amber">{ev.confidence}% confidence</span>
                      {ev.icsMethod === 'CANCEL' && (
                        <span className="badge badge-crimson">METHOD:CANCEL (Rainout)</span>
                      )}
                      {ev.eventType === 'change_alert' && ev.icsMethod !== 'CANCEL' && (
                        <span className="badge badge-crimson">Schedule Change Alert</span>
                      )}
                      {ev.eventType === 'action_item' && (
                        <span className="badge badge-amber">Action Item</span>
                      )}
                      <span
                        className="badge"
                        style={{
                          backgroundColor: `${ev.kidColor}1A`,
                          color: ev.kidColor,
                        }}
                      >
                        <span
                          className="kid-dot"
                          style={{ backgroundColor: ev.kidColor }}
                          aria-hidden="true"
                        />
                        {ev.kidName}
                      </span>
                      {ev.activityName && (
                        <span className="badge badge-neutral">{ev.activityName}</span>
                      )}
                    </div>
                    {ev.sourceLabel && (
                      <span className="badge badge-neutral">{ev.sourceLabel}</span>
                    )}
                  </div>

                  {ev.diffSummary && (
                    <div className="diff-callout" style={{ marginBottom: '0.6rem' }}>
                      <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{ev.diffSummary}</span>
                    </div>
                  )}

                  {!isEditing ? (
                    <>
                      <h2 className="event-title" style={{ fontSize: '1.05rem' }}>
                        {ev.title}
                      </h2>

                      <div className="event-details">
                        <span className="event-detail-item">
                          <Clock size={14} aria-hidden="true" />
                          {formatDayHeading(ev.startAt).label} ({formatDayHeading(ev.startAt).sublabel}) ·{' '}
                          {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
                        </span>
                        {ev.location && (
                          <span className="event-detail-item">
                            <MapPin size={14} aria-hidden="true" />
                            {ev.location}
                          </span>
                        )}
                      </div>

                      {ev.actionRequired && (
                        <div className="action-callout">
                          <CheckCircle2 size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>Action: {ev.actionRequired}</span>
                        </div>
                      )}

                      {ev.sourceQuote && (
                        <blockquote className="quote-box">
                          <Quote size={12} aria-hidden="true" style={{ marginRight: 5, verticalAlign: 'middle' }} />
                          &ldquo;{ev.sourceQuote}&rdquo;
                        </blockquote>
                      )}

                      {ev.sourceRawContent && (
                        <details className="source-context-details">
                          <summary>Inspect verbatim citation in full source</summary>
                          <HighlightedSourceContext
                            rawContent={ev.sourceRawContent}
                            quote={ev.sourceQuote}
                          />
                        </details>
                      )}

                      <div className="review-actions-row">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleApprove(ev, false)}
                        >
                          <Check size={15} aria-hidden="true" />
                          {isBusy ? 'Working…' : 'Approve & Confirm'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => startEditing(ev)}
                        >
                          <Edit3 size={15} aria-hidden="true" />
                          Edit Details
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost"
                          disabled={isBusy}
                          onClick={() => handleDismiss(ev)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Dismiss
                        </button>
                      </div>
                    </>
                  ) : (
                    <form
                      className="form-stack review-edit-form"
                      aria-label={`Edit ${ev.title}`}
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleApprove(ev, true);
                      }}
                    >
                      <div className="field">
                        <label htmlFor={`edit-title-${ev.id}`}>Event title</label>
                        <input
                          id={`edit-title-${ev.id}`}
                          type="text"
                          className="input"
                          required
                          value={draft.title}
                          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        />
                      </div>

                      <div className="form-grid-2">
                        <div className="field">
                          <label htmlFor={`edit-start-${ev.id}`}>Start date &amp; time</label>
                          <input
                            id={`edit-start-${ev.id}`}
                            type="datetime-local"
                            className="input"
                            required
                            value={draft.startLocal}
                            onChange={(e) => setDraft({ ...draft, startLocal: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`edit-end-${ev.id}`}>End date &amp; time</label>
                          <input
                            id={`edit-end-${ev.id}`}
                            type="datetime-local"
                            className="input"
                            disabled={draft.allDay}
                            value={draft.endLocal}
                            onChange={(e) => setDraft({ ...draft, endLocal: e.target.value })}
                          />
                        </div>
                      </div>

                      <label className="checkbox-item">
                        <input
                          type="checkbox"
                          checked={draft.allDay}
                          onChange={(e) => setDraft({ ...draft, allDay: e.target.checked })}
                        />
                        All-day event / deadline
                      </label>

                      <div className="form-grid-2">
                        <div className="field">
                          <label htmlFor={`edit-loc-${ev.id}`}>Location</label>
                          <input
                            id={`edit-loc-${ev.id}`}
                            type="text"
                            className="input"
                            value={draft.location}
                            onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                            placeholder="Meadowbrook Turf Field 4"
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`edit-action-${ev.id}`}>Action required (7:00 AM Brief)</label>
                          <input
                            id={`edit-action-${ev.id}`}
                            type="text"
                            className="input"
                            value={draft.actionRequired}
                            onChange={(e) => setDraft({ ...draft, actionRequired: e.target.value })}
                            placeholder="Bring shin guards & cleats"
                          />
                        </div>
                      </div>

                      <div className="form-grid-2">
                        <div className="field">
                          <label htmlFor={`edit-kid-${ev.id}`}>Child</label>
                          <select
                            id={`edit-kid-${ev.id}`}
                            className="select"
                            value={draft.kidId}
                            onChange={(e) => setDraft({ ...draft, kidId: e.target.value })}
                          >
                            <option value="">All Family</option>
                            {snapshot.kids.map((k) => (
                              <option key={k.id} value={k.id}>
                                {k.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label htmlFor={`edit-act-${ev.id}`}>Activity</label>
                          <select
                            id={`edit-act-${ev.id}`}
                            className="select"
                            value={draft.activityId}
                            onChange={(e) => setDraft({ ...draft, activityId: e.target.value })}
                          >
                            <option value="">None</option>
                            {snapshot.activities.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {ev.sourceQuote && (
                        <blockquote className="quote-box">
                          <Quote size={12} aria-hidden="true" style={{ marginRight: 5, verticalAlign: 'middle' }} />
                          Verbatim source: &ldquo;{ev.sourceQuote}&rdquo;
                        </blockquote>
                      )}

                      <div className="review-actions-row">
                        <button type="submit" className="btn btn-primary btn-sm" disabled={isBusy}>
                          <Check size={15} aria-hidden="true" />
                          {isBusy ? 'Saving…' : 'Save & Approve'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleSaveDraftOnly(ev)}
                        >
                          Save Edits Only
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={isBusy}
                          onClick={cancelEditing}
                        >
                          <X size={15} aria-hidden="true" />
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {dismissedEvents.length > 0 && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Recently Dismissed</h2>
              <p className="card-subtitle">
                Dismissed items won&apos;t appear on your Week Schedule. Tap Restore to bring any item back.
              </p>
            </div>
            <span className="badge badge-neutral">{dismissedEvents.length}</span>
          </div>
          <div className="roster-list">
            {dismissedEvents.map((ev) => (
              <div key={ev.id} className="roster-item dismissed-item-row">
                <div style={{ minWidth: 0 }}>
                  <div className="roster-name">{ev.title}</div>
                  <div className="roster-sub">
                    {ev.confidence}% confidence · &ldquo;{ev.sourceQuote.slice(0, 120)}&rdquo;
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyId === ev.id}
                  onClick={() => handleRestore(ev)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
