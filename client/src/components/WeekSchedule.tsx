import { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  MapPin,
  Quote,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ExtractedEvent, HouseholdSnapshot, Kid } from '../types';
import { formatDayHeading, formatEventTime } from '../lib/format';

interface WeekScheduleProps {
  events: ExtractedEvent[];
  kids: Kid[];
  onStartOnboarding: () => void;
  onSnapshotUpdated?: (snapshot: HouseholdSnapshot) => void;
  onOpenDispatches?: () => void;
}

interface QuickEditDraft {
  title: string;
  location: string;
  actionRequired: string;
  reason: string;
}

export function WeekSchedule({
  events,
  kids,
  onStartOnboarding,
  onSnapshotUpdated,
  onOpenDispatches,
}: WeekScheduleProps) {
  const [selectedKidId, setSelectedKidId] = useState<string>('all');
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuickEditDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    if (selectedKidId === 'all') return events;
    return events.filter((ev) => ev.kidId === selectedKidId || ev.kidId === null);
  }, [events, selectedKidId]);

  const groupedDays = useMemo(() => {
    const groups = new Map<
      string,
      { label: string; sublabel: string; isToday: boolean; items: ExtractedEvent[] }
    >();

    for (const ev of filteredEvents) {
      const heading = formatDayHeading(ev.startAt);
      const existing = groups.get(heading.key);
      if (existing) {
        existing.items.push(ev);
      } else {
        groups.set(heading.key, {
          label: heading.label,
          sublabel: heading.sublabel,
          isToday: heading.isToday,
          items: [ev],
        });
      }
    }

    return Array.from(groups.entries());
  }, [filteredEvents]);

  const handleDownloadIcs = async (ev: ExtractedEvent) => {
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const { fileName } = await api.downloadEventIcs(ev.id);
      setNotice(`Downloaded RFC 5545 calendar file: ${fileName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download .ics invite.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDispatchInvite = async (ev: ExtractedEvent) => {
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.dispatchEventInvite(ev.id, {
        method: 'REQUEST',
        bumpSequence: false,
      });
      onSnapshotUpdated?.(res.snapshot);
      setNotice(
        `Sent METHOD:${res.method} (SEQ ${res.sequence}) invite to ${res.dispatches.length} parent${
          res.dispatches.length === 1 ? '' : 's'
        } for "${ev.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to dispatch invite.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleCancelEvent = async (ev: ExtractedEvent) => {
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.cancelEventInvite(
        ev.id,
        'Rainout / schedule cancellation — removed from parent calendars'
      );
      onSnapshotUpdated?.(res.snapshot);
      setNotice(
        `Dispatched RFC 5545 METHOD:CANCEL (SEQ ${res.sequence}) to ${res.dispatches.length} parents for "${ev.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel event.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleReinstateEvent = async (ev: ExtractedEvent) => {
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.reinstateEventInvite(ev.id, 'Event reinstated — updated invite sent');
      onSnapshotUpdated?.(res.snapshot);
      setNotice(
        `Reinstated "${ev.title}" and dispatched METHOD:REQUEST (SEQ ${res.sequence}) to parents.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reinstate event.');
    } finally {
      setBusyEventId(null);
    }
  };

  const startEdit = (ev: ExtractedEvent) => {
    setEditingId(ev.id);
    setDraft({
      title: ev.title,
      location: ev.location || '',
      actionRequired: ev.actionRequired || '',
      reason: '',
    });
  };

  const handleSaveAndBump = async (ev: ExtractedEvent) => {
    if (!draft) return;
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateEventAndDispatch(ev.id, {
        title: draft.title,
        location: draft.location,
        actionRequired: draft.actionRequired,
        reason: draft.reason.trim() || undefined,
        dispatchUpdate: true,
      });
      onSnapshotUpdated?.(res.snapshot);
      setEditingId(null);
      setDraft(null);
      setNotice(
        `Updated "${res.event.title}" and dispatched METHOD:REQUEST (SEQ ${res.event.icsSequence}) to ${res.dispatches.length} parents.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update event.');
    } finally {
      setBusyEventId(null);
    }
  };

  return (
    <section className="card" aria-labelledby="week-schedule-heading">
      <div className="card-header">
        <div>
          <h2 id="week-schedule-heading" className="card-title">
            <Calendar size={19} aria-hidden="true" />
            This Week&apos;s Family Schedule
          </h2>
          <p className="card-subtitle">
            Confirmed school &amp; sports events with RFC 5545 <code>.ics</code> invites, action
            reminders, and verbatim source citations.
          </p>
        </div>
        <span className="badge badge-teal">
          <CheckCircle2 size={13} aria-hidden="true" />
          {filteredEvents.length} confirmed
        </span>
      </div>

      {notice && (
        <div
          className="alert alert-success"
          role="status"
          aria-live="polite"
          style={{
            marginBottom: '0.85rem',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <span>{notice}</span>
          {onOpenDispatches && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDispatches}>
              Open Dispatch Log &rarr;
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '0.85rem' }}>
          {error}
        </div>
      )}

      {kids.length > 0 && (
        <div className="filter-bar" role="group" aria-label="Filter schedule by child">
          <button
            type="button"
            className="filter-pill"
            aria-pressed={selectedKidId === 'all'}
            onClick={() => setSelectedKidId('all')}
          >
            All Kids ({events.length})
          </button>
          {kids.map((kid) => (
            <button
              key={kid.id}
              type="button"
              className="filter-pill"
              aria-pressed={selectedKidId === kid.id}
              onClick={() => setSelectedKidId(kid.id)}
            >
              <span
                className="kid-dot"
                style={{ backgroundColor: kid.colorHex }}
                aria-hidden="true"
              />
              {kid.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {groupedDays.length === 0 ? (
        <div className="empty-state">
          <p style={{ marginTop: 0, fontWeight: 700, color: 'var(--ink-primary)' }}>
            No confirmed events in your week yet.
          </p>
          <p style={{ marginBottom: '1rem', fontSize: '0.9rem' }}>
            Finish your 2-minute household setup so BackpackBrief knows your kids, sports feeds, and
            both parents&apos; calendars.
          </p>
          <button type="button" className="btn btn-primary" onClick={onStartOnboarding}>
            <Sparkles size={16} aria-hidden="true" />
            Open 2-Min Setup Wizard
          </button>
        </div>
      ) : (
        groupedDays.map(([dayKey, group]) => (
          <div key={dayKey} className="day-group">
            <h3 className="day-heading">
              <span className={`day-label${group.isToday ? ' is-today' : ''}`}>
                {group.label}
              </span>
              <span className="day-sub">{group.sublabel}</span>
            </h3>

            <div className="event-list">
              {group.items.map((ev) => {
                const isCancelled = ev.icsMethod === 'CANCEL';
                const isBusy = busyEventId === ev.id;
                const isEditing = editingId === ev.id && draft !== null;

                return (
                  <article
                    key={ev.id}
                    className={`event-card${isCancelled ? ' event-card-cancel' : ''}`}
                    style={{
                      borderLeftColor: isCancelled ? '#b91c1c' : ev.kidColor || '#0F766E',
                    }}
                    data-testid={`week-event-${ev.id}`}
                  >
                    <div className="event-meta-top">
                      <div className="event-badges">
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
                        {isCancelled && <span className="badge badge-crimson">CANCELLED</span>}
                        {ev.eventType === 'change_alert' && !isCancelled && (
                          <span className="badge badge-amber">Updated</span>
                        )}
                        <span className="badge badge-neutral">
                          SEQ {ev.icsSequence} · {ev.icsMethod}
                        </span>
                      </div>
                      <span className="badge badge-teal">{ev.confidence}% match</span>
                    </div>

                    <h4
                      className="event-title"
                      style={
                        isCancelled
                          ? { textDecoration: 'line-through', color: '#991b1b' }
                          : undefined
                      }
                    >
                      {ev.title}
                    </h4>

                    <div className="event-details">
                      <span className="event-detail-item">
                        <Clock size={14} aria-hidden="true" />
                        {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
                      </span>
                      {ev.location && (
                        <span className="event-detail-item">
                          <MapPin size={14} aria-hidden="true" />
                          {ev.location}
                        </span>
                      )}
                    </div>

                    {ev.diffSummary && (
                      <div className="diff-callout">
                        <span>{ev.diffSummary}</span>
                      </div>
                    )}

                    {ev.actionRequired && !isCancelled && (
                      <div className="action-callout">
                        <CheckCircle2
                          size={15}
                          aria-hidden="true"
                          style={{ flexShrink: 0, marginTop: 2 }}
                        />
                        <span>Action: {ev.actionRequired}</span>
                      </div>
                    )}

                    {ev.sourceQuote && (
                      <blockquote className="quote-box">
                        <Quote
                          size={12}
                          aria-hidden="true"
                          style={{ marginRight: 5, verticalAlign: 'middle' }}
                        />
                        &ldquo;{ev.sourceQuote}&rdquo;
                      </blockquote>
                    )}

                    {isEditing && draft ? (
                      <div className="review-edit-form">
                        <div className="field-row">
                          <div className="field">
                            <label className="field-label" htmlFor={`edit-title-${ev.id}`}>
                              Event title
                            </label>
                            <input
                              id={`edit-title-${ev.id}`}
                              type="text"
                              className="input"
                              value={draft.title}
                              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label className="field-label" htmlFor={`edit-loc-${ev.id}`}>
                              Location
                            </label>
                            <input
                              id={`edit-loc-${ev.id}`}
                              type="text"
                              className="input"
                              value={draft.location}
                              onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="field-row" style={{ marginTop: '0.6rem' }}>
                          <div className="field">
                            <label className="field-label" htmlFor={`edit-action-${ev.id}`}>
                              Pack / bring action
                            </label>
                            <input
                              id={`edit-action-${ev.id}`}
                              type="text"
                              className="input"
                              value={draft.actionRequired}
                              onChange={(e) =>
                                setDraft({ ...draft, actionRequired: e.target.value })
                              }
                            />
                          </div>
                          <div className="field">
                            <label className="field-label" htmlFor={`edit-reason-${ev.id}`}>
                              Update note (optional)
                            </label>
                            <input
                              id={`edit-reason-${ev.id}`}
                              type="text"
                              className="input"
                              placeholder="e.g., Moved to Turf Field 4"
                              value={draft.reason}
                              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="action-row" style={{ marginTop: '0.7rem' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => handleSaveAndBump(ev)}
                          >
                            <Send size={13} aria-hidden="true" />
                            {isBusy ? 'Saving…' : `Save & Bump SEQ (${ev.icsSequence + 1})`}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setEditingId(null);
                              setDraft(null);
                            }}
                          >
                            <X size={13} aria-hidden="true" />
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="event-ics-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy}
                          onClick={() => handleDownloadIcs(ev)}
                        >
                          <Download size={13} aria-hidden="true" />
                          Download .ics
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={isBusy}
                          onClick={() => handleDispatchInvite(ev)}
                        >
                          <Send size={13} aria-hidden="true" />
                          Send Invite
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={isBusy}
                          onClick={() => startEdit(ev)}
                        >
                          <Edit3 size={13} aria-hidden="true" />
                          Update
                        </button>
                        {isCancelled ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={isBusy}
                            onClick={() => handleReinstateEvent(ev)}
                          >
                            <RotateCcw size={13} aria-hidden="true" />
                            Reinstate
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm event-cancel-btn"
                            disabled={isBusy}
                            onClick={() => handleCancelEvent(ev)}
                          >
                            <Ban size={13} aria-hidden="true" />
                            Rainout Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
