import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarSync,
  Camera,
  CheckCircle2,
  Clock,
  CloudRain,
  FileText,
  Inbox,
  Mail,
  MapPin,
  Quote,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDayHeading, formatEventTime } from '../lib/format';
import type {
  DemoSamplesResponse,
  HouseholdSnapshot,
  IcsIngestResponse,
  TextIngestResponse,
} from '../types';

type PipeTab = 'email' | 'ics' | 'flyer';

interface IngestionHubProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onOpenReview: () => void;
  onOpenWeek: () => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

function pipeLabel(pipeType: string): string {
  if (pipeType === 'pdf') return 'PDF Newsletter';
  if (pipeType === 'ics_feed') return '.ics Sports Feed';
  if (pipeType === 'flyer') return 'Flyer / Chat';
  return 'Inbound Email';
}

export function IngestionHub({
  snapshot,
  onUpdated,
  onOpenReview,
  onOpenWeek,
}: IngestionHubProps) {
  const idPrefix = useId();
  const [activeTab, setActiveTab] = useState<PipeTab>('email');
  const tabRefs = useRef<Record<PipeTab, HTMLButtonElement | null>>({
    email: null,
    ics: null,
    flyer: null,
  });

  const [samplesData, setSamplesData] = useState<DemoSamplesResponse | null>(null);
  const [samplesError, setSamplesError] = useState<string | null>(null);

  // Pipe 1: Email & PDF state
  const [emailSender, setEmailSender] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailRawText, setEmailRawText] = useState('');
  const [emailFileName, setEmailFileName] = useState('');
  const [emailFileBase64, setEmailFileBase64] = useState('');
  const [emailPipeType, setEmailPipeType] = useState<'email' | 'pdf'>('email');
  const [emailKidId, setEmailKidId] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailResult, setEmailResult] = useState<TextIngestResponse | null>(null);

  // Pipe 2: .ics / webcal state
  const [icsFeedUrl, setIcsFeedUrl] = useState('');
  const [icsSourceLabel, setIcsSourceLabel] = useState('');
  const [icsRawContent, setIcsRawContent] = useState('');
  const [icsActivityId, setIcsActivityId] = useState('');
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [icsResult, setIcsResult] = useState<IcsIngestResponse | null>(null);

  // Pipe 3: Flyer / Team-Chat Screenshot state
  const [captureType, setCaptureType] = useState<'chat_screenshot' | 'flyer'>('chat_screenshot');
  const [flyerSender, setFlyerSender] = useState('');
  const [flyerLabel, setFlyerLabel] = useState('');
  const [flyerRawText, setFlyerRawText] = useState('');
  const [flyerImageName, setFlyerImageName] = useState('');
  const [flyerImageDataUrl, setFlyerImageDataUrl] = useState('');
  const [flyerKidId, setFlyerKidId] = useState('');
  const [flyerBusy, setFlyerBusy] = useState(false);
  const [flyerError, setFlyerError] = useState<string | null>(null);
  const [flyerResult, setFlyerResult] = useState<TextIngestResponse | null>(null);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .getIngestSamples()
      .then((res) => {
        if (mounted) setSamplesData(res);
      })
      .catch((err) => {
        if (mounted) {
          setSamplesError(err instanceof Error ? err.message : 'Unable to load demo samples.');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const sportsFeeds = snapshot.activities.filter((a) => Boolean(a.feedUrl));
  const recentIngestions = snapshot.recentIngestions || [];

  const selectTab = (next: PipeTab) => {
    setActiveTab(next);
    tabRefs.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const order: PipeTab[] = ['email', 'ics', 'flyer'];
    const idx = order.indexOf(activeTab);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = order.length - 1;

    if (nextIdx !== -1) {
      e.preventDefault();
      const target = order[nextIdx];
      selectTab(target);
      tabRefs.current[target]?.focus();
    }
  };

  // Pipe 1 handlers
  const handleLoadEmailSample = (sampleId: string) => {
    const sample = samplesData?.samples.email.find((s) => s.id === sampleId);
    if (!sample) return;
    setEmailSender(sample.sender);
    setEmailSubject(sample.subject);
    setEmailRawText(sample.pipeType === 'pdf' ? '' : sample.rawText);
    setEmailFileName(sample.fileName);
    setEmailFileBase64(sample.fileContentBase64 || '');
    setEmailPipeType(sample.pipeType);
    setEmailError(null);
    setStatusNotice(`Loaded 1-click sample: ${sample.label}. Click "Parse Email / PDF" to extract events.`);
  };

  const handleEmailFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEmailError(null);
    try {
      setEmailFileName(file.name);
      if (file.name.toLowerCase().endsWith('.pdf')) {
        const b64 = await readFileAsBase64(file);
        setEmailFileBase64(b64);
        setEmailPipeType('pdf');
        if (!emailSubject) setEmailSubject(file.name.replace(/\.pdf$/i, ''));
      } else {
        const txt = await readFileAsText(file);
        setEmailRawText(txt);
        setEmailFileBase64('');
        setEmailPipeType('email');
      }
    } catch {
      setEmailError('Could not read the selected file.');
    }
  };

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailBusy(true);
    try {
      const res = await api.ingestEmail({
        sender: emailSender,
        subject: emailSubject,
        sourceLabel: emailSubject || emailFileName || 'Inbound Newsletter',
        rawText: emailRawText,
        fileName: emailFileName,
        fileContentBase64: emailFileBase64,
        pipeType: emailPipeType,
        kidId: emailKidId || null,
      });
      setEmailResult(res);
      onUpdated(res.snapshot);
      setStatusNotice(
        `Parsed ${res.summary.total} item(s): ${res.summary.confirmed} auto-confirmed, ${res.summary.pendingReview} held for 1-tap review.`
      );
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Failed to parse email/PDF.');
    } finally {
      setEmailBusy(false);
    }
  };

  // Pipe 2 handlers
  const handleRunIcsPoll = async (payload: {
    feedUrl?: string;
    rawIcs?: string;
    sourceLabel?: string;
    activityId?: string | null;
    kidId?: string | null;
    simulateRainout?: boolean;
  }) => {
    setIcsError(null);
    setIcsBusy(true);
    try {
      const res = await api.ingestIcs(payload);
      setIcsResult(res);
      onUpdated(res.snapshot);
      const r = res.diffReport;
      setStatusNotice(
        `Synced ${r.totalParsed} feed event(s): ${r.added} added, ${r.updated} updated, ${r.cancelled} cancelled, ${r.unchanged} unchanged.`
      );
    } catch (err) {
      setIcsError(err instanceof Error ? err.message : 'Failed to sync .ics feed.');
    } finally {
      setIcsBusy(false);
    }
  };

  const handleLoadAndRunIcsSample = async (sampleId: string) => {
    const sample = samplesData?.samples.ics.find((s) => s.id === sampleId);
    if (!sample) return;
    setIcsFeedUrl(sample.feedUrl);
    setIcsSourceLabel(sample.sourceLabel);
    setIcsRawContent(sample.rawIcs);
    await handleRunIcsPoll({
      feedUrl: sample.feedUrl,
      rawIcs: sample.rawIcs,
      sourceLabel: sample.sourceLabel,
      activityId: icsActivityId || null,
      simulateRainout: sample.simulateRainout,
    });
  };

  const handleIcsFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIcsError(null);
    try {
      const text = await readFileAsText(file);
      setIcsRawContent(text);
      if (!icsSourceLabel) setIcsSourceLabel(file.name);
    } catch {
      setIcsError('Unable to read .ics file.');
    }
  };

  const handleSubmitIcs = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleRunIcsPoll({
      feedUrl: icsFeedUrl,
      rawIcs: icsRawContent,
      sourceLabel: icsSourceLabel,
      activityId: icsActivityId || null,
      simulateRainout: false,
    });
  };

  // Pipe 3 handlers
  const handleLoadFlyerSample = (sampleId: string) => {
    const sample = samplesData?.samples.flyer.find((s) => s.id === sampleId);
    if (!sample) return;
    setCaptureType(sample.captureType);
    setFlyerSender(sample.sender);
    setFlyerLabel(sample.sourceLabel);
    setFlyerRawText(sample.rawText);
    setFlyerImageName(sample.imageName);
    setFlyerImageDataUrl(sample.imageDataUrl);
    setFlyerError(null);
    setStatusNotice(`Loaded 1-click sample: ${sample.label}. Click "Extract Events from Capture" to parse.`);
  };

  const handleFlyerImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFlyerError(null);
    try {
      setFlyerImageName(file.name);
      if (file.type.startsWith('image/')) {
        const dataUrl = await readFileAsBase64(file);
        setFlyerImageDataUrl(dataUrl);
      } else {
        const text = await readFileAsText(file);
        setFlyerRawText(text);
      }
    } catch {
      setFlyerError('Could not read uploaded screenshot/flyer.');
    }
  };

  const handleSubmitFlyer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFlyerError(null);
    setFlyerBusy(true);
    try {
      const res = await api.ingestFlyer({
        captureType,
        sender: flyerSender,
        sourceLabel: flyerLabel,
        rawText: flyerRawText,
        imageName: flyerImageName,
        imageDataUrl: flyerImageDataUrl,
        kidId: flyerKidId || null,
      });
      setFlyerResult(res);
      onUpdated(res.snapshot);
      setStatusNotice(
        `Extracted ${res.summary.total} item(s) from ${captureType === 'chat_screenshot' ? 'team-chat screenshot' : 'paper flyer'}: ${res.summary.confirmed} auto-confirmed, ${res.summary.pendingReview} held for review.`
      );
    } catch (err) {
      setFlyerError(err instanceof Error ? err.message : 'Failed to parse flyer/screenshot.');
    } finally {
      setFlyerBusy(false);
    }
  };

  return (
    <div className="stage2-stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title" style={{ fontSize: '1.35rem' }}>
              <Inbox size={21} aria-hidden="true" />
              Universal Ingestion Hub
            </h1>
            <p className="card-subtitle">
              Forward newsletters to <code>{snapshot.household.forwardingEmail}</code> or test all 3
              ingestion pipes right here with verbatim citations and automatic confidence gating (&lt;85% held for review).
            </p>
          </div>
          <div className="inline-actions">
            <span className="badge badge-teal">
              Parser: {samplesData?.parserMode === 'llm' ? 'Live LLM + Local Fallback' : 'Deterministic Local Engine'}
            </span>
            {snapshot.stats.pendingReviewCount > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenReview}>
                <AlertTriangle size={15} aria-hidden="true" color="#B45309" />
                Review Queue ({snapshot.stats.pendingReviewCount})
              </button>
            )}
          </div>
        </div>

        {statusNotice && (
          <div className="alert alert-success" role="status" aria-live="polite" style={{ marginBottom: '1rem' }}>
            <CheckCircle2 size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{statusNotice}</span>
          </div>
        )}

        {samplesError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            {samplesError}
          </div>
        )}

        {/* Accessible Tabs (Modern Web Guidance) */}
        <div
          className="pipe-tablist"
          role="tablist"
          aria-label="Universal ingestion pipes"
          onKeyDown={handleTabKeyDown}
        >
          <button
            ref={(el) => {
              tabRefs.current.email = el;
            }}
            id={`${idPrefix}-tab-email`}
            type="button"
            role="tab"
            className="pipe-tab"
            aria-selected={activeTab === 'email'}
            tabIndex={activeTab === 'email' ? 0 : -1}
            onClick={() => selectTab('email')}
          >
            <Mail size={16} aria-hidden="true" />
            <span>Email &amp; PDF Newsletter</span>
          </button>
          <button
            ref={(el) => {
              tabRefs.current.ics = el;
            }}
            id={`${idPrefix}-tab-ics`}
            type="button"
            role="tab"
            className="pipe-tab"
            aria-selected={activeTab === 'ics'}
            tabIndex={activeTab === 'ics' ? 0 : -1}
            onClick={() => selectTab('ics')}
          >
            <CalendarSync size={16} aria-hidden="true" />
            <span>Sports .ics / webcal Poller</span>
          </button>
          <button
            ref={(el) => {
              tabRefs.current.flyer = el;
            }}
            id={`${idPrefix}-tab-flyer`}
            type="button"
            role="tab"
            className="pipe-tab"
            aria-selected={activeTab === 'flyer'}
            tabIndex={activeTab === 'flyer' ? 0 : -1}
            onClick={() => selectTab('flyer')}
          >
            <Camera size={16} aria-hidden="true" />
            <span>Paper Flyer &amp; Chat Capture</span>
          </button>
        </div>

        {/* TAB 1: Email & PDF Newsletter Parser */}
        <div
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-email`}
          hidden={activeTab !== 'email'}
        >
          <div className="pipe-panel-body">
            <div className="sample-strip">
              <div className="sample-strip-label">
                <Sparkles size={15} aria-hidden="true" />
                1-Click Demo Samples:
              </div>
              <div className="sample-strip-buttons">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleLoadEmailSample('pta_newsletter')}
                  disabled={!samplesData}
                >
                  <Mail size={14} aria-hidden="true" />
                  Load Demo: Messy PTA Newsletter
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleLoadEmailSample('pdf_field_trip_packet')}
                  disabled={!samplesData}
                >
                  <FileText size={14} aria-hidden="true" />
                  Load Demo: Spring Activities PDF Packet
                </button>
              </div>
            </div>

            <form
              className="form-stack"
              aria-labelledby={`${idPrefix}-tab-email`}
              onSubmit={handleSubmitEmail}
            >
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor={`${idPrefix}-email-sender`}>Sender email or school name</label>
                  <input
                    id={`${idPrefix}-email-sender`}
                    name="sender"
                    type="text"
                    className="input"
                    value={emailSender}
                    onChange={(e) => setEmailSender(e.target.value)}
                    placeholder="principal@oakridge-elem.org"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-email-subject`}>Email subject / newsletter title</label>
                  <input
                    id={`${idPrefix}-email-subject`}
                    name="subject"
                    type="text"
                    className="input"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Oakridge PTA Weekly Roundup"
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor={`${idPrefix}-email-file`}>Upload PDF flyer or .txt/.eml file (optional)</label>
                  <input
                    id={`${idPrefix}-email-file`}
                    name="file"
                    type="file"
                    accept=".pdf,.txt,.eml,application/pdf,text/plain"
                    className="input file-input"
                    onChange={handleEmailFileChange}
                  />
                  {emailFileName && (
                    <span className="field-hint">
                      Attached: <strong>{emailFileName}</strong> ({emailPipeType === 'pdf' ? 'PDF binary ready for extraction' : 'text loaded'})
                    </span>
                  )}
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-email-kid`}>Tag child (optional — auto-detected if blank)</label>
                  <select
                    id={`${idPrefix}-email-kid`}
                    name="kidId"
                    className="select"
                    value={emailKidId}
                    onChange={(e) => setEmailKidId(e.target.value)}
                  >
                    <option value="">Auto-match from newsletter text</option>
                    {snapshot.kids.map((kid) => (
                      <option key={kid.id} value={kid.id}>
                        {kid.name} ({kid.gradeOrAge || 'Child'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor={`${idPrefix}-email-body`}>
                  Newsletter or email body text
                </label>
                <textarea
                  id={`${idPrefix}-email-body`}
                  name="rawText"
                  className="textarea"
                  rows={7}
                  value={emailRawText}
                  onChange={(e) => setEmailRawText(e.target.value)}
                  placeholder="Paste a messy PTA email, teacher note, or leave blank if uploading a PDF flyer above..."
                />
              </div>

              {emailError && (
                <div className="alert alert-error" role="alert">
                  {emailError}
                </div>
              )}

              <div className="inline-actions">
                <button type="submit" className="btn btn-primary" disabled={emailBusy}>
                  <Sparkles size={16} aria-hidden="true" />
                  {emailBusy ? 'Parsing Newsletter…' : 'Parse Email / PDF'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setEmailSender('');
                    setEmailSubject('');
                    setEmailRawText('');
                    setEmailFileName('');
                    setEmailFileBase64('');
                    setEmailPipeType('email');
                    setEmailError(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </form>

            {emailResult && (
              <ParsedTextResultPanel
                result={emailResult}
                onOpenReview={onOpenReview}
                onOpenWeek={onOpenWeek}
              />
            )}
          </div>
        </div>

        {/* TAB 2: Universal .ics / webcal Sports Feed Poller */}
        <div
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-ics`}
          hidden={activeTab !== 'ics'}
        >
          <div className="pipe-panel-body">
            <div className="sample-strip">
              <div className="sample-strip-label">
                <CloudRain size={15} aria-hidden="true" />
                1-Click Rainout Diff Demo (Run Step 1, then Step 2):
              </div>
              <div className="sample-strip-buttons">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!samplesData || icsBusy}
                  onClick={() => handleLoadAndRunIcsSample('wildcats_baseline')}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  1. Sync Wildcats Baseline .ics
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!samplesData || icsBusy}
                  onClick={() => handleLoadAndRunIcsSample('wildcats_rainout_update')}
                >
                  <CloudRain size={14} aria-hidden="true" />
                  2. Poll Rainout &amp; Cancellation Diff
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!samplesData || icsBusy}
                  onClick={() => handleLoadAndRunIcsSample('athletics_gamechanger')}
                >
                  <CalendarSync size={14} aria-hidden="true" />
                  Sync GameChanger Baseball
                </button>
              </div>
            </div>

            {sportsFeeds.length > 0 && (
              <div className="connected-feeds-box">
                <h2 className="section-mini-title">Connected Household Sports Feeds</h2>
                <div className="feed-cards-grid">
                  {sportsFeeds.map((act) => (
                    <div key={act.id} className="feed-mini-card">
                      <div className="roster-item-top">
                        <span className="roster-name">{act.name}</span>
                        <span className="badge badge-neutral">{act.category}</span>
                      </div>
                      <div className="feed-url-line">{act.feedUrl}</div>
                      <div className="inline-actions" style={{ marginTop: '0.6rem' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={icsBusy}
                          onClick={() =>
                            handleRunIcsPoll({
                              feedUrl: act.feedUrl,
                              sourceLabel: `${act.name} (Baseline Sync)`,
                              activityId: act.id,
                              kidId: act.kidId,
                              simulateRainout: false,
                            })
                          }
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          Poll Feed
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={icsBusy}
                          onClick={() =>
                            handleRunIcsPoll({
                              feedUrl: act.feedUrl,
                              sourceLabel: `${act.name} (Rainout Update)`,
                              activityId: act.id,
                              kidId: act.kidId,
                              simulateRainout: true,
                            })
                          }
                        >
                          <CloudRain size={13} aria-hidden="true" />
                          Simulate Rainout
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form
              className="form-stack"
              aria-labelledby={`${idPrefix}-tab-ics`}
              onSubmit={handleSubmitIcs}
            >
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor={`${idPrefix}-ics-url`}>TeamSnap / GameChanger webcal:// or https:// URL</label>
                  <input
                    id={`${idPrefix}-ics-url`}
                    name="feedUrl"
                    type="text"
                    className="input"
                    value={icsFeedUrl}
                    onChange={(e) => setIcsFeedUrl(e.target.value)}
                    placeholder="webcal://demo.teamsnap.local/u10-wildcats.ics"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-ics-activity`}>Link to household activity (optional)</label>
                  <select
                    id={`${idPrefix}-ics-activity`}
                    name="activityId"
                    className="select"
                    value={icsActivityId}
                    onChange={(e) => setIcsActivityId(e.target.value)}
                  >
                    <option value="">Auto-match by feed URL</option>
                    {snapshot.activities.map((act) => (
                      <option key={act.id} value={act.id}>
                        {act.name} ({act.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor={`${idPrefix}-ics-file`}>Or upload a .ics file</label>
                  <input
                    id={`${idPrefix}-ics-file`}
                    type="file"
                    accept=".ics,text/calendar"
                    className="input file-input"
                    onChange={handleIcsFileUpload}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-ics-label`}>Source label (optional)</label>
                  <input
                    id={`${idPrefix}-ics-label`}
                    type="text"
                    className="input"
                    value={icsSourceLabel}
                    onChange={(e) => setIcsSourceLabel(e.target.value)}
                    placeholder="U10 Wildcats TeamSnap Feed"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor={`${idPrefix}-ics-raw`}>Raw RFC 5545 .ics VCALENDAR content (optional override)</label>
                <textarea
                  id={`${idPrefix}-ics-raw`}
                  className="textarea textarea-mono"
                  rows={6}
                  value={icsRawContent}
                  onChange={(e) => setIcsRawContent(e.target.value)}
                  placeholder="BEGIN:VCALENDAR&#10;VERSION:2.0&#10;BEGIN:VEVENT..."
                />
              </div>

              {icsError && (
                <div className="alert alert-error" role="alert">
                  {icsError}
                </div>
              )}

              <div className="inline-actions">
                <button type="submit" className="btn btn-primary" disabled={icsBusy}>
                  <CalendarSync size={16} aria-hidden="true" />
                  {icsBusy ? 'Polling & Diffing Feed…' : 'Sync Feed & Detect Changes'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setIcsFeedUrl('');
                    setIcsSourceLabel('');
                    setIcsRawContent('');
                    setIcsError(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </form>

            {icsResult && (
              <div className="ingest-result-box" data-testid="ics-diff-result">
                <div className="card-header" style={{ marginBottom: '0.75rem' }}>
                  <div>
                    <h3 className="card-title">
                      <CalendarSync size={17} aria-hidden="true" />
                      Feed Sync &amp; Diff Report: {icsResult.ingestionItem.sourceLabel}
                    </h3>
                    <p className="card-subtitle">
                      Detected changes &amp; rainouts automatically pause in the Review Queue before notifying both parents.
                    </p>
                  </div>
                  <div className="inline-actions">
                    {icsResult.diffReport.heldForReview > 0 && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={onOpenReview}>
                        Review {icsResult.diffReport.heldForReview} Change(s)
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenWeek}>
                      View Week Schedule
                    </button>
                  </div>
                </div>

                <div className="diff-metrics-row">
                  <span className="badge badge-teal">+{icsResult.diffReport.added} Added</span>
                  <span className="badge badge-amber">{icsResult.diffReport.updated} Updated / Moved</span>
                  <span className="badge badge-crimson">{icsResult.diffReport.cancelled} Cancelled</span>
                  <span className="badge badge-neutral">{icsResult.diffReport.unchanged} Unchanged</span>
                </div>

                <div className="event-list" style={{ marginTop: '0.85rem' }}>
                  {icsResult.changes.map((ch) => (
                    <article
                      key={`${ch.id}-${ch.changeType}`}
                      className={`event-card ${ch.changeType === 'cancelled' ? 'event-card-cancel' : ch.changeType === 'updated' ? 'event-card-diff' : ''}`}
                    >
                      <div className="event-meta-top">
                        <div className="event-badges">
                          <span
                            className={`badge ${
                              ch.changeType === 'cancelled'
                                ? 'badge-crimson'
                                : ch.changeType === 'updated'
                                  ? 'badge-amber'
                                  : ch.changeType === 'added'
                                    ? 'badge-teal'
                                    : 'badge-neutral'
                            }`}
                          >
                            {ch.changeType.toUpperCase()}
                          </span>
                          <span className="badge badge-neutral">
                            METHOD:{ch.icsMethod} (SEQ {ch.icsSequence})
                          </span>
                        </div>
                        <span className={`badge ${ch.reviewStatus === 'pending_review' ? 'badge-amber' : 'badge-teal'}`}>
                          {ch.reviewStatus === 'pending_review'
                            ? `Held for Review (${ch.confidence}%)`
                            : `Confirmed (${ch.confidence}%)`}
                        </span>
                      </div>
                      <h4 className="event-title">{ch.title}</h4>
                      <div className="event-details">
                        <span className="event-detail-item">
                          <Clock size={14} aria-hidden="true" />
                          {formatDayHeading(ch.startAt).label} · {formatEventTime(ch.startAt, ch.endAt, ch.allDay)}
                        </span>
                        {ch.location && (
                          <span className="event-detail-item">
                            <MapPin size={14} aria-hidden="true" />
                            {ch.location}
                          </span>
                        )}
                      </div>
                      {ch.diffSummary && (
                        <div className="diff-callout">
                          <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>Diff: {ch.diffSummary}</span>
                        </div>
                      )}
                      {ch.sourceQuote && (
                        <pre className="ics-quote-pre">{ch.sourceQuote}</pre>
                      )}
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* TAB 3: Paper Flyer & Team-Chat Screenshot Capture */}
        <div
          role="tabpanel"
          aria-labelledby={`${idPrefix}-tab-flyer`}
          hidden={activeTab !== 'flyer'}
        >
          <div className="pipe-panel-body">
            <div className="sample-strip">
              <div className="sample-strip-label">
                <Camera size={15} aria-hidden="true" />
                1-Click Capture Samples:
              </div>
              <div className="sample-strip-buttons">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!samplesData}
                  onClick={() => handleLoadFlyerSample('coach_groupme_screenshot')}
                >
                  <Camera size={14} aria-hidden="true" />
                  Load Demo: Coach GroupMe Screenshot
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!samplesData}
                  onClick={() => handleLoadFlyerSample('backpack_paper_flyer')}
                >
                  <FileText size={14} aria-hidden="true" />
                  Load Demo: Backpack Paper Flyer
                </button>
              </div>
            </div>

            <form
              className="form-stack"
              aria-labelledby={`${idPrefix}-tab-flyer`}
              onSubmit={handleSubmitFlyer}
            >
              <fieldset className="form-fieldset">
                <legend>Capture source type</legend>
                <div className="radio-row">
                  <label className="checkbox-item">
                    <input
                      type="radio"
                      name="captureType"
                      value="chat_screenshot"
                      checked={captureType === 'chat_screenshot'}
                      onChange={() => setCaptureType('chat_screenshot')}
                    />
                    Team-Chat Screenshot (GroupMe / WhatsApp / Band)
                  </label>
                  <label className="checkbox-item">
                    <input
                      type="radio"
                      name="captureType"
                      value="flyer"
                      checked={captureType === 'flyer'}
                      onChange={() => setCaptureType('flyer')}
                    />
                    Paper Backpack Flyer Photo / Text
                  </label>
                </div>
              </fieldset>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor={`${idPrefix}-flyer-label`}>Capture title / source label</label>
                  <input
                    id={`${idPrefix}-flyer-label`}
                    type="text"
                    className="input"
                    value={flyerLabel}
                    onChange={(e) => setFlyerLabel(e.target.value)}
                    placeholder="U10 Wildcats GroupMe Screenshot"
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${idPrefix}-flyer-kid`}>Tag child (optional — auto-detected if blank)</label>
                  <select
                    id={`${idPrefix}-flyer-kid`}
                    className="select"
                    value={flyerKidId}
                    onChange={(e) => setFlyerKidId(e.target.value)}
                  >
                    <option value="">Auto-match from capture content</option>
                    {snapshot.kids.map((kid) => (
                      <option key={kid.id} value={kid.id}>
                        {kid.name} ({kid.gradeOrAge || 'Child'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor={`${idPrefix}-flyer-upload`}>
                  <Upload size={14} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 5 }} />
                  Upload screenshot or flyer photo (PNG, JPG, WebP, SVG)
                </label>
                <input
                  id={`${idPrefix}-flyer-upload`}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,.txt"
                  className="input file-input"
                  onChange={handleFlyerImageChange}
                />
              </div>

              {flyerImageDataUrl && (
                <div className="screenshot-preview-box">
                  <div className="screenshot-preview-meta">
                    Attached image preview: <strong>{flyerImageName || 'capture'}</strong>
                  </div>
                  <img
                    src={flyerImageDataUrl}
                    alt={flyerLabel || 'Uploaded team chat or flyer preview'}
                    className="screenshot-preview-img"
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor={`${idPrefix}-flyer-text`}>
                  Extracted OCR transcript or pasted flyer / chat text
                </label>
                <textarea
                  id={`${idPrefix}-flyer-text`}
                  className="textarea"
                  rows={6}
                  value={flyerRawText}
                  onChange={(e) => setFlyerRawText(e.target.value)}
                  placeholder="Paste coach chat messages or paper flyer text here..."
                />
              </div>

              {flyerError && (
                <div className="alert alert-error" role="alert">
                  {flyerError}
                </div>
              )}

              <div className="inline-actions">
                <button type="submit" className="btn btn-primary" disabled={flyerBusy}>
                  <Sparkles size={16} aria-hidden="true" />
                  {flyerBusy ? 'Extracting Events…' : 'Extract Events from Capture'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setFlyerSender('');
                    setFlyerLabel('');
                    setFlyerRawText('');
                    setFlyerImageName('');
                    setFlyerImageDataUrl('');
                    setFlyerError(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </form>

            {flyerResult && (
              <ParsedTextResultPanel
                result={flyerResult}
                onOpenReview={onOpenReview}
                onOpenWeek={onOpenWeek}
              />
            )}
          </div>
        </div>
      </section>

      {/* Recent Ingestion History */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent Ingestion Log</h2>
            <p className="card-subtitle">
              Every parsed newsletter, sports feed poll, and flyer capture with audit trail counts.
            </p>
          </div>
          <span className="badge badge-neutral">{recentIngestions.length} recent</span>
        </div>

        {recentIngestions.length === 0 ? (
          <p className="card-subtitle">No sources ingested yet. Try one of the 1-click demo samples above.</p>
        ) : (
          <div className="roster-list">
            {recentIngestions.map((item) => (
              <div key={item.id} className="roster-item">
                <div className="roster-item-top">
                  <span className="roster-name">{item.sourceLabel || item.subject || 'Untitled Source'}</span>
                  <div className="event-badges">
                    <span className="badge badge-neutral">{pipeLabel(item.pipeType)}</span>
                    <span className="badge badge-teal">{item.confirmedEvents} confirmed</span>
                    {item.pendingEvents > 0 && (
                      <span className="badge badge-amber">{item.pendingEvents} review</span>
                    )}
                  </div>
                </div>
                <div className="roster-sub">
                  {item.sender ? `${item.sender} · ` : ''}
                  {item.parserMode} parser · {new Date(item.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function ParsedTextResultPanel({
  result,
  onOpenReview,
  onOpenWeek,
}: {
  result: TextIngestResponse;
  onOpenReview: () => void;
  onOpenWeek: () => void;
}) {
  return (
    <div className="ingest-result-box" data-testid="text-ingest-result">
      <div className="card-header" style={{ marginBottom: '0.75rem' }}>
        <div>
          <h3 className="card-title">
            <CheckCircle2 size={17} aria-hidden="true" color="#0F766E" />
            Extracted {result.summary.total} Item(s) from {result.ingestionItem.sourceLabel}
          </h3>
          <p className="card-subtitle">
            {result.summary.confirmed} auto-confirmed (&ge;85%) · {result.summary.pendingReview} held in Review Queue (&lt;85%)
          </p>
        </div>
        <div className="inline-actions">
          {result.summary.pendingReview > 0 && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenReview}>
              Open Review Queue ({result.summary.pendingReview})
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenWeek}>
            View Week Schedule
          </button>
        </div>
      </div>

      <div className="event-list">
        {result.extractedEvents.map((ev) => (
          <article
            key={ev.id}
            className={`event-card ${ev.reviewStatus === 'pending_review' ? 'event-card-diff' : ''}`}
          >
            <div className="event-meta-top">
              <div className="event-badges">
                <span
                  className={`badge ${
                    ev.eventType === 'change_alert'
                      ? 'badge-crimson'
                      : ev.eventType === 'action_item'
                        ? 'badge-amber'
                        : 'badge-neutral'
                  }`}
                >
                  {ev.eventType === 'change_alert'
                    ? 'Change Alert'
                    : ev.eventType === 'action_item'
                      ? 'Action Item'
                      : 'Event'}
                </span>
                {ev.reviewStatus === 'pending_review' ? (
                  <span className="badge badge-amber">Held for Review</span>
                ) : (
                  <span className="badge badge-teal">Auto-Confirmed</span>
                )}
              </div>
              <span className={`badge ${ev.confidence >= 85 ? 'badge-teal' : 'badge-amber'}`}>
                {ev.confidence}% confidence
              </span>
            </div>

            <h4 className="event-title">{ev.title}</h4>

            <div className="event-details">
              <span className="event-detail-item">
                <Clock size={14} aria-hidden="true" />
                {formatDayHeading(ev.startAt).label} · {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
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
                <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{ev.diffSummary}</span>
              </div>
            )}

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
          </article>
        ))}
      </div>
    </div>
  );
}
