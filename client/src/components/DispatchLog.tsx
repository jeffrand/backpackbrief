import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  BellRing,
  CalendarCheck,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  Server,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDayHeading, formatEventTime } from '../lib/format';
import type {
  CalendarDispatch,
  DeliveryProviderStatus,
  EventInvitePreview,
  HouseholdSnapshot,
} from '../types';

interface DispatchLogProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onOpenBrief: () => void;
  onOpenWeek: () => void;
}

type ChannelFilter = 'all' | 'ics_email' | 'brief_sms' | 'brief_email';
type MethodFilter = 'all' | 'REQUEST' | 'CANCEL';

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function deliveryModeLabel(mode: string, status: string): string {
  if (mode === 'sandbox') return 'Sandbox Recorded';
  if (status === 'provider_error_fallback') return `${mode.toUpperCase()} Error`;
  if (mode === 'resend') return 'Resend Sent';
  if (mode === 'smtp') return 'SMTP Sent';
  if (mode === 'twilio') return 'Twilio Sent';
  return mode;
}

export function DispatchLog({
  snapshot,
  onUpdated,
  onOpenBrief,
  onOpenWeek,
}: DispatchLogProps) {
  const [dispatches, setDispatches] = useState<CalendarDispatch[]>(snapshot.dispatches || []);
  const [summary, setSummary] = useState(() => ({
    total: snapshot.stats.dispatchCount || snapshot.dispatches.length,
    icsRequests: snapshot.dispatches.filter(
      (d) => d.channel === 'ics_email' && d.icsMethod === 'REQUEST'
    ).length,
    icsCancels: snapshot.dispatches.filter(
      (d) => d.channel === 'ics_email' && d.icsMethod === 'CANCEL'
    ).length,
    briefSms: snapshot.dispatches.filter((d) => d.channel === 'brief_sms').length,
    briefEmail: snapshot.dispatches.filter((d) => d.channel === 'brief_email').length,
  }));
  const [providerStatus, setProviderStatus] = useState<DeliveryProviderStatus | null>(null);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [parentFilter, setParentFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Interactive RFC 5545 Event Workbench state
  const [selectedEventId, setSelectedEventId] = useState<string>(
    snapshot.confirmedEvents[0]?.id || ''
  );
  const [reasonNote, setReasonNote] = useState<string>('');
  const [invitePreview, setInvitePreview] = useState<EventInvitePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const selectedEvent = useMemo(
    () =>
      snapshot.confirmedEvents.find((ev) => ev.id === selectedEventId) ||
      snapshot.confirmedEvents[0] ||
      null,
    [snapshot.confirmedEvents, selectedEventId]
  );

  useEffect(() => {
    if (!selectedEventId && snapshot.confirmedEvents.length > 0) {
      setSelectedEventId(snapshot.confirmedEvents[0].id);
    }
  }, [selectedEventId, snapshot.confirmedEvents]);

  const loadDispatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDispatches({
        channel: channelFilter,
        method: methodFilter,
        parentId: parentFilter,
        limit: 80,
      });
      setDispatches(res.dispatches);
      setSummary(res.summary);
      setProviderStatus(res.providerStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Parent Dispatch Log.');
    } finally {
      setLoading(false);
    }
  }, [channelFilter, methodFilter, parentFilter]);

  useEffect(() => {
    loadDispatches();
  }, [loadDispatches]);

  const loadSelectedInvitePreview = useCallback(async (eventId: string) => {
    if (!eventId) {
      setInvitePreview(null);
      return;
    }
    setLoadingPreview(true);
    try {
      const res = await api.getEventInvitePreview(eventId);
      setInvitePreview(res);
    } catch {
      setInvitePreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }, []);

  useEffect(() => {
    if (selectedEvent?.id) {
      loadSelectedInvitePreview(selectedEvent.id);
    }
  }, [selectedEvent?.id, selectedEvent?.icsSequence, selectedEvent?.icsMethod, loadSelectedInvitePreview]);

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDispatchUpdate = async (bumpSequence: boolean) => {
    if (!selectedEvent) return;
    setBusyAction(bumpSequence ? 'bump' : 'send');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.dispatchEventInvite(selectedEvent.id, {
        method: 'REQUEST',
        bumpSequence,
        reason: reasonNote.trim() || (bumpSequence ? 'Updated schedule details' : undefined),
      });
      onUpdated(res.snapshot);
      setReasonNote('');
      await Promise.all([loadDispatches(), loadSelectedInvitePreview(res.event.id)]);
      setStatusMessage(
        `Dispatched RFC 5545 METHOD:${res.method} (SEQ ${res.sequence}) to ${res.dispatches.length} parent${
          res.dispatches.length === 1 ? '' : 's'
        } for "${res.event.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch calendar invite.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelEvent = async () => {
    if (!selectedEvent) return;
    setBusyAction('cancel');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.cancelEventInvite(
        selectedEvent.id,
        reasonNote.trim() || 'Rainout cancellation — field closed'
      );
      onUpdated(res.snapshot);
      setReasonNote('');
      await Promise.all([loadDispatches(), loadSelectedInvitePreview(res.event.id)]);
      setStatusMessage(
        `Sent RFC 5545 METHOD:CANCEL (SEQ ${res.sequence}) to ${res.dispatches.length} parent${
          res.dispatches.length === 1 ? '' : 's'
        } for "${res.event.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send cancellation invite.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReinstateEvent = async () => {
    if (!selectedEvent) return;
    setBusyAction('reinstate');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.reinstateEventInvite(
        selectedEvent.id,
        reasonNote.trim() || 'Event back on — updated invite dispatched'
      );
      onUpdated(res.snapshot);
      setReasonNote('');
      await Promise.all([loadDispatches(), loadSelectedInvitePreview(res.event.id)]);
      setStatusMessage(
        `Reinstated "${res.event.title}" and sent METHOD:REQUEST (SEQ ${res.sequence}) to ${res.dispatches.length} parents.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reinstate event.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSelectedIcs = async () => {
    if (!selectedEvent) return;
    setBusyAction('download');
    setError(null);
    try {
      const { fileName } = await api.downloadEventIcs(selectedEvent.id);
      setStatusMessage(`Downloaded ${fileName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download .ics file.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchDispatchWeek = async () => {
    setBusyAction('batch');
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.batchDispatchWeek(false);
      onUpdated(res.snapshot);
      await loadDispatches();
      if (res.eventsDispatched === 0) {
        setStatusMessage('All confirmed week events have already been dispatched to both parents.');
      } else {
        setStatusMessage(
          `Dispatched ${res.eventsDispatched} confirmed event${
            res.eventsDispatched === 1 ? '' : 's'
          } (${res.dispatchesCreated} parent invite deliveries recorded).`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to batch dispatch week events.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadDispatchIcs = async (dispatch: CalendarDispatch) => {
    try {
      const { fileName } = await api.downloadDispatchIcs(dispatch.id);
      setStatusMessage(`Downloaded ${fileName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download dispatch .ics file.');
    }
  };

  return (
    <div className="stage-page">
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="page-title">
              <Send size={22} aria-hidden="true" color="#0F766E" />
              RFC 5545 Invites &amp; Parent Dispatch Log
            </h1>
            <p className="card-subtitle">
              Every confirmed invite, <code>SEQUENCE</code>-bumped update, rainout{' '}
              <code>METHOD:CANCEL</code>, and 7:00 AM Action Brief delivered to both parents.
            </p>
          </div>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busyAction !== null}
              onClick={handleBatchDispatchWeek}
            >
              <Sparkles size={15} aria-hidden="true" />
              {busyAction === 'batch' ? 'Dispatching…' : 'Dispatch Unsent Week Events'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenBrief}>
              <BellRing size={15} aria-hidden="true" />
              7:00 AM Brief
            </button>
          </div>
        </div>

        {/* Delivery Provider Mode Banner */}
        <div className="provider-strip" data-testid="delivery-provider-strip">
          <div className="provider-strip-main">
            <span className="provider-strip-title">
              <Server size={15} aria-hidden="true" />
              Outbound Delivery Mode:
            </span>
            <span
              className={`badge ${
                providerStatus?.emailMode === 'sandbox' ? 'badge-teal' : 'badge-amber'
              }`}
            >
              Email: {providerStatus ? providerStatus.emailMode.toUpperCase() : 'SANDBOX'}
            </span>
            <span
              className={`badge ${
                providerStatus?.smsMode === 'sandbox' ? 'badge-teal' : 'badge-amber'
              }`}
            >
              SMS: {providerStatus ? providerStatus.smsMode.toUpperCase() : 'SANDBOX'}
            </span>
          </div>
          <details className="provider-env-details">
            <summary>SMTP / Resend / Twilio env setup</summary>
            <div className="provider-env-body">
              <p style={{ margin: '0 0 0.4rem' }}>
                Zero-config <strong>Sandbox mode</strong> records full RFC 5545 <code>.ics</code>{' '}
                payloads and SMS/email digests locally with no credentials required. Set env vars to
                activate live delivery automatically:
              </p>
              <ul className="provider-env-list">
                <li>
                  <strong>Resend API:</strong> <code>RESEND_API_KEY</code>, <code>EMAIL_FROM</code>
                </li>
                <li>
                  <strong>SMTP Server:</strong> <code>SMTP_HOST</code>, <code>SMTP_PORT</code>,{' '}
                  <code>SMTP_USER</code>, <code>SMTP_PASS</code>, <code>SMTP_SECURE</code>
                </li>
                <li>
                  <strong>Twilio SMS:</strong> <code>TWILIO_ACCOUNT_SID</code>,{' '}
                  <code>TWILIO_AUTH_TOKEN</code>, <code>TWILIO_FROM_NUMBER</code>
                </li>
              </ul>
            </div>
          </details>
        </div>

        {/* Summary KPI Strip */}
        <div className="dispatch-kpi-grid" aria-label="Dispatch summary counts">
          <div className="kpi-card">
            <div className="kpi-label">Total Recorded</div>
            <div className="kpi-value" data-testid="dispatch-total-count">
              {summary.total}
            </div>
            <div className="kpi-sub">All parent deliveries</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">METHOD:REQUEST</div>
            <div className="kpi-value" data-testid="dispatch-request-count">
              {summary.icsRequests}
            </div>
            <div className="kpi-sub">New &amp; updated .ics</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">METHOD:CANCEL</div>
            <div className="kpi-value" data-testid="dispatch-cancel-count">
              {summary.icsCancels}
            </div>
            <div className="kpi-sub">Rainouts &amp; cancellations</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">7:00 AM Briefs</div>
            <div className="kpi-value" data-testid="dispatch-brief-count">
              {summary.briefSms + summary.briefEmail}
            </div>
            <div className="kpi-sub">
              {summary.briefSms} SMS · {summary.briefEmail} Email
            </div>
          </div>
        </div>
      </section>

      {statusMessage && (
        <div className="alert alert-success" role="status" aria-live="polite" style={{ marginBottom: '1rem' }}>
          {statusMessage}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {/* Interactive RFC 5545 Invite Generator & Lifecycle Simulator */}
      <section className="card" aria-labelledby="ics-workbench-heading">
        <div className="card-header">
          <div>
            <h2 id="ics-workbench-heading" className="card-title">
              <CalendarCheck size={18} aria-hidden="true" color="#0F766E" />
              RFC 5545 Invite Generator &amp; Rainout Cancel Workbench
            </h2>
            <p className="card-subtitle">
              Inspect the live standards-compliant <code>.ics</code> payload, download it directly,
              or dispatch a <code>SEQUENCE</code>-bumped update or <code>METHOD:CANCEL</code> to both
              parents.
            </p>
          </div>
          {selectedEvent && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busyAction !== null}
              onClick={handleDownloadSelectedIcs}
            >
              <Download size={14} aria-hidden="true" />
              Download .ics
            </button>
          )}
        </div>

        {snapshot.confirmedEvents.length === 0 ? (
          <div className="empty-state">
            <p style={{ marginTop: 0 }}>No confirmed events yet to generate invites for.</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenWeek}>
              Back to Week Overview
            </button>
          </div>
        ) : (
          <div className="workbench-grid">
            <div className="workbench-controls">
              <div className="field">
                <label className="field-label" htmlFor="dispatch-event-select">
                  Select confirmed household event
                </label>
                <select
                  id="dispatch-event-select"
                  className="select"
                  value={selectedEvent?.id || ''}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                >
                  {snapshot.confirmedEvents.map((ev) => {
                    const heading = formatDayHeading(ev.startAt);
                    return (
                      <option key={ev.id} value={ev.id}>
                        {heading.label}: {ev.title} ({ev.icsMethod} · SEQ {ev.icsSequence})
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedEvent && (
                <div className="workbench-meta-box">
                  <div className="event-badges" style={{ marginBottom: '0.45rem' }}>
                    <span
                      className={`badge ${
                        selectedEvent.icsMethod === 'CANCEL' ? 'badge-crimson' : 'badge-teal'
                      }`}
                    >
                      METHOD:{selectedEvent.icsMethod}
                    </span>
                    <span className="badge badge-neutral">SEQUENCE:{selectedEvent.icsSequence}</span>
                    <span className="badge badge-neutral">{selectedEvent.kidName}</span>
                  </div>
                  <div className="roster-name">{selectedEvent.title}</div>
                  <div className="roster-sub">
                    {formatDayHeading(selectedEvent.startAt).label} ·{' '}
                    {formatEventTime(
                      selectedEvent.startAt,
                      selectedEvent.endAt,
                      selectedEvent.allDay
                    )}
                    {selectedEvent.location ? ` · ${selectedEvent.location}` : ''}
                  </div>
                  <div className="feed-url-line">UID: {selectedEvent.icsUid}</div>
                </div>
              )}

              <div className="field">
                <label className="field-label" htmlFor="dispatch-reason-input">
                  Update or rainout note (embedded in .ics DESCRIPTION &amp; Dispatch Log)
                </label>
                <input
                  id="dispatch-reason-input"
                  type="text"
                  className="input"
                  placeholder="e.g., Field flooded — moved to Turf Field 4 or rained out"
                  value={reasonNote}
                  onChange={(e) => setReasonNote(e.target.value)}
                />
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyAction !== null || !selectedEvent}
                  onClick={() => handleDispatchUpdate(true)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {busyAction === 'bump'
                    ? 'Dispatching…'
                    : `Send Update (METHOD:REQUEST · SEQ ${(selectedEvent?.icsSequence ?? 0) + 1})`}
                </button>

                {selectedEvent?.icsMethod === 'CANCEL' ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyAction !== null}
                    onClick={handleReinstateEvent}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {busyAction === 'reinstate' ? 'Reinstating…' : 'Reinstate Event (REQUEST)'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busyAction !== null || !selectedEvent}
                    onClick={handleCancelEvent}
                  >
                    <Ban size={14} aria-hidden="true" />
                    {busyAction === 'cancel'
                      ? 'Cancelling…'
                      : `Send Rainout Cancel (METHOD:CANCEL · SEQ ${(selectedEvent?.icsSequence ?? 0) + 1})`}
                  </button>
                )}
              </div>
            </div>

            <div className="workbench-preview">
              <div className="ics-preview-header">
                <span className="ics-preview-title">
                  <Code2 size={15} aria-hidden="true" />
                  Live RFC 5545 Payload{' '}
                  {invitePreview ? `(${invitePreview.fileName})` : ''}
                </span>
                {invitePreview && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleCopyText('preview', invitePreview.icsContent)}
                  >
                    {copiedKey === 'preview' ? (
                      <>
                        <Check size={13} aria-hidden="true" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={13} aria-hidden="true" /> Copy .ics
                      </>
                    )}
                  </button>
                )}
              </div>
              {loadingPreview ? (
                <div className="ics-code-viewer">Generating RFC 5545 payload…</div>
              ) : invitePreview ? (
                <pre className="ics-code-viewer" data-testid="live-ics-preview">
                  {invitePreview.icsContent}
                </pre>
              ) : (
                <div className="ics-code-viewer">Select an event to inspect its .ics file.</div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Filterable Parent Dispatch Log */}
      <section className="card" aria-labelledby="dispatch-log-heading">
        <div className="card-header">
          <div>
            <h2 id="dispatch-log-heading" className="card-title">
              <CheckCircle2 size={18} aria-hidden="true" color="#0F766E" />
              Parent Delivery Audit Log
            </h2>
            <p className="card-subtitle">
              Filter by channel, iTIP method, or parent recipient. Inspect or download the exact{' '}
              <code>.ics</code> file recorded for any invite.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={loadDispatches}
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        </div>

        <div className="dispatch-filter-controls">
          <div className="filter-bar" role="group" aria-label="Filter dispatches by channel">
            {(
              [
                ['all', 'All Channels'],
                ['ics_email', '.ics Invites'],
                ['brief_sms', '7am SMS Brief'],
                ['brief_email', '7am Email Brief'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className="filter-pill"
                aria-pressed={channelFilter === val}
                onClick={() => setChannelFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="dispatch-subfilters">
            <div className="inline-select-group">
              <label className="field-label" htmlFor="filter-method-select">
                Method
              </label>
              <select
                id="filter-method-select"
                className="select select-compact"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as MethodFilter)}
              >
                <option value="all">All Methods</option>
                <option value="REQUEST">METHOD:REQUEST</option>
                <option value="CANCEL">METHOD:CANCEL</option>
              </select>
            </div>

            <div className="inline-select-group">
              <label className="field-label" htmlFor="filter-parent-select">
                Parent
              </label>
              <select
                id="filter-parent-select"
                className="select select-compact"
                value={parentFilter}
                onChange={(e) => setParentFilter(e.target.value)}
              >
                <option value="all">Both Parents</option>
                {snapshot.parents.map((p) => (
                  <option key={p.id || p.slot} value={p.id || ''}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {loading ? (
          <p className="card-subtitle">Loading dispatch history…</p>
        ) : dispatches.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: 0 }}>No parent dispatches match the selected filters yet.</p>
          </div>
        ) : (
          <div className="dispatch-list" data-testid="dispatch-log-list">
            {dispatches.map((d) => {
              const isCancel = d.icsMethod === 'CANCEL';
              const isIcs = d.channel === 'ics_email';
              const isSms = d.channel === 'brief_sms';
              return (
                <article
                  key={d.id}
                  className={`dispatch-card${isCancel ? ' dispatch-card-cancel' : ''}`}
                  data-testid={`dispatch-row-${d.id}`}
                >
                  <div className="dispatch-card-top">
                    <div className="event-badges">
                      {isIcs ? (
                        <span className={`badge ${isCancel ? 'badge-crimson' : 'badge-teal'}`}>
                          <CalendarCheck size={12} aria-hidden="true" />
                          METHOD:{d.icsMethod || 'REQUEST'}
                        </span>
                      ) : isSms ? (
                        <span className="badge badge-amber">
                          <MessageSquare size={12} aria-hidden="true" />
                          7:00 AM SMS Brief
                        </span>
                      ) : (
                        <span className="badge badge-teal">
                          <Mail size={12} aria-hidden="true" />
                          7:00 AM Email Brief
                        </span>
                      )}

                      {isIcs && <span className="badge badge-neutral">SEQ {d.icsSequence}</span>}

                      <span className="badge badge-neutral">
                        {deliveryModeLabel(d.deliveryMode, d.status)}
                      </span>
                    </div>
                    <span className="dispatch-time">{formatTimestamp(d.createdAt)}</span>
                  </div>

                  <div className="dispatch-subject">{d.subject}</div>

                  <div className="dispatch-recipient-line">
                    <strong>{d.parentName || 'Parent'}:</strong>{' '}
                    {isSms
                      ? d.recipientPhone || d.recipientEmail
                      : d.recipientEmail || d.recipientPhone}
                    {d.eventUid && (
                      <span className="dispatch-uid-pill"> · UID: {d.eventUid}</span>
                    )}
                  </div>

                  {d.payloadPreview && (
                    <div className="dispatch-preview-text">{d.payloadPreview}</div>
                  )}

                  {isIcs && d.hasIcs && (
                    <div className="dispatch-card-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDownloadDispatchIcs(d)}
                      >
                        <Download size={13} aria-hidden="true" />
                        Download .ics
                      </button>
                      {d.icsContent && (
                        <details className="dispatch-ics-details">
                          <summary>Inspect RFC 5545 .ics payload</summary>
                          <div style={{ marginTop: '0.45rem' }}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ marginBottom: '0.35rem' }}
                              onClick={() => handleCopyText(d.id, d.icsContent || '')}
                            >
                              {copiedKey === d.id ? (
                                <>
                                  <Check size={12} aria-hidden="true" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} aria-hidden="true" /> Copy .ics
                                </>
                              )}
                            </button>
                            <pre className="ics-code-viewer">{d.icsContent}</pre>
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
