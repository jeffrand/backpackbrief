import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Mail,
  MapPin,
  MessageSquare,
  Send,
  Settings,
  Smartphone,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  ActionBriefDigest,
  DeliveryProviderStatus,
  HouseholdSnapshot,
} from '../types';

interface ActionBriefViewProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onOpenDispatches: () => void;
  onOpenHousehold: () => void;
  onOpenReview: () => void;
}

type PreviewTab = 'sms' | 'email' | 'plaintext';

const TAB_ORDER: PreviewTab[] = ['sms', 'email', 'plaintext'];

export function ActionBriefView({
  snapshot,
  onUpdated,
  onOpenDispatches,
  onOpenHousehold,
  onOpenReview,
}: ActionBriefViewProps) {
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedKidId, setSelectedKidId] = useState<string>('all');
  const [includePending, setIncludePending] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<PreviewTab>('sms');
  const [brief, setBrief] = useState<ActionBriefDigest | null>(null);
  const [providerStatus, setProviderStatus] = useState<DeliveryProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendingChannel, setSendingChannel] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const tabIdPrefix = useId();
  const tabRefs = useRef<Record<PreviewTab, HTMLButtonElement | null>>({
    sms: null,
    email: null,
    plaintext: null,
  });

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBriefPreview({
        date: selectedDate || undefined,
        kidId: selectedKidId,
        includePending,
      });
      setBrief(res.brief);
      setProviderStatus(res.providerStatus);
      if (!selectedDate && res.brief.dateKey) {
        setSelectedDate(res.brief.dateKey);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate 7:00 AM Action Brief.');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedKidId, includePending]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: PreviewTab) => {
    const idx = TAB_ORDER.indexOf(current);
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
    else return;

    e.preventDefault();
    const nextTab = TAB_ORDER[nextIdx];
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleSendBrief = async (channel: 'both' | 'sms' | 'email') => {
    setSendingChannel(channel);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await api.sendActionBrief({
        date: selectedDate || brief?.dateKey,
        kidId: selectedKidId,
        includePending,
        channel,
      });
      onUpdated(res.snapshot);
      setBrief(res.brief);
      setProviderStatus(res.providerStatus);
      const smsCount = res.dispatches.filter((d) => d.channel === 'brief_sms').length;
      const emailCount = res.dispatches.filter((d) => d.channel === 'brief_email').length;
      setStatusMessage(
        `Sent ${res.brief.briefTimeLabel} Action Brief for ${res.brief.shortDateLabel}: ${smsCount} SMS + ${emailCount} Email recorded in Parent Dispatch Log.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send Action Brief.');
    } finally {
      setSendingChannel(null);
    }
  };

  return (
    <div className="stage-page">
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="page-title">
              <BellRing size={22} aria-hidden="true" color="#0F766E" />
              {brief?.briefTimeLabel || '7:00 AM'} Action Brief Previewer
            </h1>
            <p className="card-subtitle">
              One concise morning SMS &amp; email digest summarizing today&apos;s schedule, items to
              pack/bring/wear, and recent rainouts or schedule changes.
            </p>
          </div>
          <div className="action-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenHousehold}>
              <Settings size={14} aria-hidden="true" />
              Delivery Time ({brief?.briefTimeLabel || '7:00 AM'})
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDispatches}>
              <Send size={14} aria-hidden="true" />
              Dispatch Log
            </button>
          </div>
        </div>

        {/* 7-Day Selector Strip */}
        {brief && (
          <div className="brief-day-strip" role="group" aria-label="Choose day to preview">
            {brief.availableDates.map((d) => {
              const isSelected = d.dateKey === brief.dateKey;
              return (
                <button
                  key={d.dateKey}
                  type="button"
                  className={`brief-day-chip${isSelected ? ' is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedDate(d.dateKey)}
                >
                  <span className="brief-day-chip-label">{d.label}</span>
                  <span className="brief-day-chip-date">{d.shortLabel.split(' · ')[1] || d.dateKey}</span>
                  <span className="brief-day-chip-counts">
                    {d.eventCount} evt{d.eventCount === 1 ? '' : 's'}
                    {d.actionCount > 0 ? ` · ${d.actionCount} pack` : ''}
                    {d.changeCount > 0 ? ' · !' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Filters & Send Controls */}
        <div className="brief-controls-bar">
          <div className="filter-bar" role="group" aria-label="Filter brief by child" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className="filter-pill"
              aria-pressed={selectedKidId === 'all'}
              onClick={() => setSelectedKidId('all')}
            >
              All Kids
            </button>
            {snapshot.kids.map((kid) => (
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

          <label className="checkbox-inline" htmlFor="brief-include-pending">
            <input
              id="brief-include-pending"
              type="checkbox"
              checked={includePending}
              onChange={(e) => setIncludePending(e.target.checked)}
            />
            <span>Include Review Queue reminder</span>
          </label>
        </div>

        {/* Send Test Brief Action Bar */}
        <div className="brief-send-bar">
          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={sendingChannel !== null || !brief}
              onClick={() => handleSendBrief('both')}
            >
              <Send size={14} aria-hidden="true" />
              {sendingChannel === 'both'
                ? 'Sending…'
                : `Send ${brief?.briefTimeLabel || '7:00 AM'} Brief Now (SMS + Email)`}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={sendingChannel !== null || !brief}
              onClick={() => handleSendBrief('sms')}
            >
              <Smartphone size={14} aria-hidden="true" />
              {sendingChannel === 'sms' ? 'Sending…' : 'Send SMS Only'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={sendingChannel !== null || !brief}
              onClick={() => handleSendBrief('email')}
            >
              <Mail size={14} aria-hidden="true" />
              {sendingChannel === 'email' ? 'Sending…' : 'Send Email Only'}
            </button>
          </div>
          <span className="badge badge-neutral">
            Mode: {providerStatus ? providerStatus.emailMode.toUpperCase() : 'SANDBOX'}
          </span>
        </div>
      </section>

      {statusMessage && (
        <div
          className="alert alert-success"
          role="status"
          aria-live="polite"
          style={{
            marginBottom: '1rem',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <span>{statusMessage}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenDispatches}>
            View in Parent Dispatch Log &rarr;
          </button>
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {loading && !brief ? (
        <section className="card">
          <p className="card-subtitle">Generating 7:00 AM Action Brief…</p>
        </section>
      ) : brief ? (
        <div className="brief-layout-grid">
          {/* Left / Main: Structured Digest + Live Tabbed SMS & Email Preview */}
          <section className="card" aria-labelledby="brief-preview-heading">
            <div className="card-header" style={{ marginBottom: '0.75rem' }}>
              <div>
                <h2 id="brief-preview-heading" className="card-title">
                  {brief.dateLabel} — Live Digest Preview
                </h2>
                <p className="card-subtitle">
                  {brief.packItems.length} item{brief.packItems.length === 1 ? '' : 's'} to pack ·{' '}
                  {brief.scheduleItems.length} scheduled event
                  {brief.scheduleItems.length === 1 ? '' : 's'} · {brief.changeAlerts.length} recent
                  change{brief.changeAlerts.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Accessible Single-Row Tablist */}
            <div className="brief-tablist" role="tablist" aria-label="Action Brief preview formats">
              <button
                ref={(el) => {
                  tabRefs.current.sms = el;
                }}
                id={`${tabIdPrefix}-tab-sms`}
                type="button"
                role="tab"
                className="brief-tab"
                aria-selected={activeTab === 'sms'}
                tabIndex={activeTab === 'sms' ? 0 : -1}
                onClick={() => setActiveTab('sms')}
                onKeyDown={(e) => handleTabKeyDown(e, 'sms')}
              >
                <MessageSquare size={15} aria-hidden="true" />
                <span>SMS Digest</span>
              </button>
              <button
                ref={(el) => {
                  tabRefs.current.email = el;
                }}
                id={`${tabIdPrefix}-tab-email`}
                type="button"
                role="tab"
                className="brief-tab"
                aria-selected={activeTab === 'email'}
                tabIndex={activeTab === 'email' ? 0 : -1}
                onClick={() => setActiveTab('email')}
                onKeyDown={(e) => handleTabKeyDown(e, 'email')}
              >
                <Mail size={15} aria-hidden="true" />
                <span>Email Digest</span>
              </button>
              <button
                ref={(el) => {
                  tabRefs.current.plaintext = el;
                }}
                id={`${tabIdPrefix}-tab-plaintext`}
                type="button"
                role="tab"
                className="brief-tab"
                aria-selected={activeTab === 'plaintext'}
                tabIndex={activeTab === 'plaintext' ? 0 : -1}
                onClick={() => setActiveTab('plaintext')}
                onKeyDown={(e) => handleTabKeyDown(e, 'plaintext')}
              >
                <FileText size={15} aria-hidden="true" />
                <span>Plain Text</span>
              </button>
            </div>

            {/* Tab Panel 1: SMS Phone Mockup */}
            <div
              role="tabpanel"
              aria-labelledby={`${tabIdPrefix}-tab-sms`}
              hidden={activeTab !== 'sms'}
            >
              <div className="brief-panel-inner">
                <div className="sms-phone-frame" data-testid="brief-sms-preview">
                  <div className="sms-phone-topbar">
                    <span className="sms-sender-badge">
                      <Backpack size={13} aria-hidden="true" />
                      BackpackBrief
                    </span>
                    <span className="sms-phone-time">{brief.briefTimeLabel}</span>
                  </div>
                  <div className="sms-bubble">
                    <pre className="sms-bubble-text">{brief.smsText}</pre>
                  </div>
                  <div className="sms-meter-bar">
                    <span>
                      {brief.smsCharCount} chars · {brief.smsSegmentCount} SMS segment
                      {brief.smsSegmentCount === 1 ? '' : 's'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleCopy('sms', brief.smsText)}
                    >
                      {copiedKey === 'sms' ? (
                        <>
                          <Check size={13} aria-hidden="true" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy size={13} aria-hidden="true" /> Copy SMS
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Tab Panel 2: Rich Email Digest Preview */}
            <div
              role="tabpanel"
              aria-labelledby={`${tabIdPrefix}-tab-email`}
              hidden={activeTab !== 'email'}
            >
              <div className="brief-panel-inner" data-testid="brief-email-preview">
                <div className="email-envelope-box">
                  <div className="email-header-meta">
                    <div>
                      <strong>Subject:</strong> {brief.emailSubject}
                    </div>
                    <div>
                      <strong>To:</strong>{' '}
                      {brief.recipients.emailParents.length > 0
                        ? brief.recipients.emailParents.map((p) => p.email).join(', ')
                        : 'No parent emails enabled'}
                    </div>
                    <div>
                      <strong>Scheduled:</strong> Daily at {brief.briefTimeLabel} ({brief.timezone})
                    </div>
                  </div>

                  <div className="email-body-card">
                    <div className="email-banner">
                      <div className="email-banner-kicker">
                        BackpackBrief · {brief.briefTimeLabel} Action Brief
                      </div>
                      <h3 className="email-banner-title">
                        {brief.householdName} — {brief.longDateLabel}
                      </h3>
                    </div>

                    <div className="email-body-sections">
                      {brief.changeAlerts.length > 0 && (
                        <div className="brief-section-alert">
                          <h4 className="brief-section-heading brief-heading-crimson">
                            <AlertTriangle size={14} aria-hidden="true" />
                            Recent Changes &amp; Rainouts
                          </h4>
                          <ul className="brief-bullet-list">
                            {brief.changeAlerts.map((c) => (
                              <li key={c.eventId}>
                                <strong>
                                  [{c.icsMethod} SEQ {c.icsSequence}] {c.dayTag} — {c.title}:
                                </strong>{' '}
                                {c.summary}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {brief.packItems.length > 0 && (
                        <div className="brief-section-pack">
                          <h4 className="brief-section-heading brief-heading-amber">
                            <CheckCircle2 size={14} aria-hidden="true" />
                            Pack, Bring &amp; Wear Today
                          </h4>
                          <ul className="brief-bullet-list">
                            {brief.packItems.map((p) => (
                              <li key={p.eventId}>
                                <strong>{p.kidName}:</strong> {p.actionRequired}{' '}
                                <span style={{ color: 'var(--ink-muted)' }}>({p.timeLabel})</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div>
                        <h4 className="brief-section-heading brief-heading-teal">
                          <Calendar size={14} aria-hidden="true" />
                          Today&apos;s Schedule
                        </h4>
                        {brief.scheduleItems.length === 0 ? (
                          <p className="card-subtitle" style={{ marginTop: 0 }}>
                            Quiet day — no confirmed school or sports events scheduled.
                          </p>
                        ) : (
                          <div className="event-list">
                            {brief.scheduleItems.map((item) => (
                              <div
                                key={item.id}
                                className={`brief-schedule-row${item.isCancelled ? ' is-cancelled' : ''}`}
                                style={{
                                  borderLeftColor: item.isCancelled ? '#b91c1c' : item.kidColor,
                                }}
                              >
                                <div className="brief-schedule-meta">
                                  <span>
                                    <Clock size={12} aria-hidden="true" /> {item.timeLabel}
                                  </span>
                                  <span>· {item.kidName}</span>
                                  {item.activityName && <span>· {item.activityName}</span>}
                                  {item.isCancelled && (
                                    <span className="badge badge-crimson">CANCELLED</span>
                                  )}
                                </div>
                                <div className="brief-schedule-title">
                                  {item.isCancelled ? `CANCELLED: ${item.title}` : item.title}
                                </div>
                                {item.location && (
                                  <div className="brief-schedule-sub">
                                    <MapPin size={12} aria-hidden="true" /> {item.location}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {brief.tomorrowPreview.length > 0 && (
                        <div className="brief-tomorrow-box">
                          <h4 className="brief-section-heading">Heads-Up Tomorrow</h4>
                          <ul className="brief-bullet-list">
                            {brief.tomorrowPreview.map((t) => (
                              <li key={t.eventId}>
                                <strong>
                                  {t.timeLabel} ({t.kidName}):
                                </strong>{' '}
                                {t.title}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Tab Panel 3: Plain-Text Fallback */}
            <div
              role="tabpanel"
              aria-labelledby={`${tabIdPrefix}-tab-plaintext`}
              hidden={activeTab !== 'plaintext'}
            >
              <div className="brief-panel-inner">
                <div className="ics-preview-header">
                  <span className="ics-preview-title">Plain-Text Email Body</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleCopy('plaintext', brief.emailText)}
                  >
                    {copiedKey === 'plaintext' ? (
                      <>
                        <Check size={13} aria-hidden="true" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={13} aria-hidden="true" /> Copy Text
                      </>
                    )}
                  </button>
                </div>
                <pre className="ics-code-viewer" data-testid="brief-plaintext-preview">
                  {brief.emailText}
                </pre>
              </div>
            </div>
          </section>

          {/* Right Rail: Action Summary + Parent Recipients */}
          <aside className="brief-sidebar" aria-label="Action Brief recipients and checklist">
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Morning Pack Checklist</h2>
                <span className="badge badge-amber">{brief.packItems.length}</span>
              </div>
              {brief.packItems.length === 0 ? (
                <p className="card-subtitle">Nothing special to pack or wear on {brief.shortDateLabel}.</p>
              ) : (
                <ul className="brief-checklist">
                  {brief.packItems.map((p) => (
                    <li key={p.eventId} className="brief-checklist-item">
                      <span
                        className="kid-dot"
                        style={{ backgroundColor: p.kidColor, marginTop: 6 }}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="roster-name" style={{ fontSize: '0.88rem' }}>
                          {p.actionRequired}
                        </div>
                        <div className="roster-sub">
                          {p.kidName} · {p.timeLabel}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {brief.pendingItems.length > 0 && (
              <section className="card">
                <div className="card-header">
                  <h2 className="card-title">
                    <AlertTriangle size={16} aria-hidden="true" color="#B45309" />
                    Pending Review ({brief.pendingItems.length})
                  </h2>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReview}>
                    Review
                  </button>
                </div>
                <div className="roster-list">
                  {brief.pendingItems.map((p) => (
                    <div key={p.eventId} className="review-preview-item">
                      <div className="roster-item-top">
                        <span className="roster-name">{p.title}</span>
                        <span className="badge badge-amber">{p.confidence}%</span>
                      </div>
                      <div className="roster-sub">{p.diffSummary}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Brief Recipients</h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenHousehold}>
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
                    <div className="roster-sub">{p.email || 'No email'}</div>
                    {p.phone && <div className="roster-sub">{p.phone}</div>}
                    <div className="tag-row">
                      <span className={`badge ${p.receiveBriefSms && p.phone ? 'badge-teal' : 'badge-neutral'}`}>
                        SMS {p.receiveBriefSms && p.phone ? 'On' : 'Off'}
                      </span>
                      <span className={`badge ${p.receiveBriefEmail && p.email ? 'badge-teal' : 'badge-neutral'}`}>
                        Email {p.receiveBriefEmail && p.email ? 'On' : 'Off'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
