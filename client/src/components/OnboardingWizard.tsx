import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { HouseholdSnapshot, ParentMember } from '../types';

interface OnboardingWizardProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
  onFinished: () => void;
}

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
];

const COLOR_OPTIONS = ['#0F766E', '#B45309', '#1D4ED8', '#9D174D', '#4338CA', '#047857'];

function buildInitialParents(parents: ParentMember[]): [ParentMember, ParentMember] {
  const p1 = parents.find((p) => p.slot === 1) || {
    slot: 1 as const,
    name: '',
    email: '',
    phone: '',
    receiveInvites: true,
    receiveBriefSms: true,
    receiveBriefEmail: true,
  };
  const p2 = parents.find((p) => p.slot === 2) || {
    slot: 2 as const,
    name: '',
    email: '',
    phone: '',
    receiveInvites: true,
    receiveBriefSms: true,
    receiveBriefEmail: true,
  };
  return [p1, p2];
}

export function OnboardingWizard({ snapshot, onUpdated, onFinished }: OnboardingWizardProps) {
  const [step, setStep] = useState<number>(() =>
    Math.min(3, Math.max(1, snapshot.household.onboardingStep || 1))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Step 1 state
  const [householdName, setHouseholdName] = useState(snapshot.household.name);
  const [localPart, setLocalPart] = useState(snapshot.household.forwardingLocalPart);
  const [timezone, setTimezone] = useState(snapshot.household.timezone);
  const [briefTime, setBriefTime] = useState(snapshot.household.briefTime);

  // Step 2 state
  const [parents, setParents] = useState<[ParentMember, ParentMember]>(() =>
    buildInitialParents(snapshot.parents)
  );

  // Step 3 state (inline add forms)
  const [kidName, setKidName] = useState('');
  const [kidGrade, setKidGrade] = useState('');
  const [kidSchool, setKidSchool] = useState('');
  const [kidColor, setKidColor] = useState(COLOR_OPTIONS[0]);

  const [actName, setActName] = useState('');
  const [actCategory, setActCategory] = useState<'school' | 'sports' | 'music' | 'other'>('sports');
  const [actKidId, setActKidId] = useState<string>('');
  const [actOrg, setActOrg] = useState('');
  const [actFeedUrl, setActFeedUrl] = useState('');

  useEffect(() => {
    setHouseholdName(snapshot.household.name);
    setLocalPart(snapshot.household.forwardingLocalPart);
    setTimezone(snapshot.household.timezone);
    setBriefTime(snapshot.household.briefTime);
    setParents(buildInitialParents(snapshot.parents));
  }, [snapshot.household.id, snapshot.household.forwardingLocalPart]);

  useEffect(() => {
    stepHeadingRef.current?.focus();
  }, [step]);

  const handleRegenerate = async () => {
    setError(null);
    setBusy(true);
    try {
      const updated = await api.regenerateForwardingAddress(householdName);
      onUpdated(updated);
      setLocalPart(updated.household.forwardingLocalPart);
      setNotice(`Generated fresh address: ${updated.household.forwardingEmail}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not generate forwarding address.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const updated = await api.updateHousehold({
        name: householdName,
        forwardingLocalPart: localPart,
        timezone,
        briefTime,
        onboardingStep: 2,
      });
      onUpdated(updated);
      setLocalPart(updated.household.forwardingLocalPart);
      setStep(2);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save household settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload: ParentMember[] = [parents[0]];
      if (parents[1].name.trim() || parents[1].email.trim() || parents[1].phone.trim()) {
        payload.push(parents[1]);
      }
      await api.saveParents(payload);
      const updated = await api.updateHousehold({ onboardingStep: 3 });
      onUpdated(updated);
      setStep(3);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save parent contacts.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddKid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kidName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await api.addKid({
        name: kidName.trim(),
        gradeOrAge: kidGrade.trim(),
        schoolName: kidSchool.trim(),
        colorHex: kidColor,
      });
      onUpdated(updated);
      setKidName('');
      setKidGrade('');
      setKidSchool('');
      setKidColor(COLOR_OPTIONS[(updated.kids.length) % COLOR_OPTIONS.length]);
      if (!actKidId && updated.createdKidId) {
        setActKidId(updated.createdKidId);
      }
      setNotice('Kid added to household.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add kid.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveKid = async (id: string) => {
    setError(null);
    setBusy(true);
    try {
      const updated = await api.deleteKid(id);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove kid.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await api.addActivity({
        name: actName.trim(),
        category: actCategory,
        kidId: actKidId || null,
        organization: actOrg.trim(),
        feedUrl: actFeedUrl.trim(),
      });
      onUpdated(updated);
      setActName('');
      setActOrg('');
      setActFeedUrl('');
      setNotice('Activity added to household.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add activity.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveActivity = async (id: string) => {
    setError(null);
    setBusy(true);
    try {
      const updated = await api.deleteActivity(id);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove activity.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = async () => {
    setError(null);
    setBusy(true);
    try {
      const updated = await api.completeOnboarding();
      onUpdated(updated);
      onFinished();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete onboarding.');
    } finally {
      setBusy(false);
    }
  };

  const updateParent = (index: 0 | 1, patch: Partial<ParentMember>) => {
    setParents((prev) => {
      const next: [ParentMember, ParentMember] = [{ ...prev[0] }, { ...prev[1] }];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  return (
    <div className="wizard-wrap">
      <div style={{ marginBottom: '1rem' }}>
        <h1 style={{ margin: '0 0 0.25rem', fontSize: '1.5rem', letterSpacing: '-0.02em' }}>
          2-Minute Household Setup
        </h1>
        <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.95rem' }}>
          Configure your unique forwarding email, both parents&apos; calendars &amp; phones, and
          your kids&apos; activities.
        </p>
      </div>

      <nav aria-label="Onboarding progress">
        <ol className="stepper">
          <li
            className={`step-pill${step > 1 ? ' is-done' : ''}`}
            aria-current={step === 1 ? 'step' : undefined}
          >
            <span className="step-num">Step 1 of 3</span>
            <span>Forwarding Address</span>
          </li>
          <li
            className={`step-pill${step > 2 ? ' is-done' : ''}`}
            aria-current={step === 2 ? 'step' : undefined}
          >
            <span className="step-num">Step 2 of 3</span>
            <span>Both Parents</span>
          </li>
          <li
            className={`step-pill${snapshot.household.onboardingCompleted && step === 3 ? ' is-done' : ''}`}
            aria-current={step === 3 ? 'step' : undefined}
          >
            <span className="step-num">Step 3 of 3</span>
            <span>Kids &amp; Activities</span>
          </li>
        </ol>
      </nav>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="alert alert-success" role="status" style={{ marginBottom: '1rem' }}>
          <CheckCircle2 size={17} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>{notice}</span>
        </div>
      )}

      {step === 1 && (
        <section className="card" aria-labelledby="step1-heading">
          <h2 id="step1-heading" ref={stepHeadingRef} tabIndex={-1} className="card-title">
            1. Claim your unique family forwarding address
          </h2>
          <p className="card-subtitle" style={{ marginBottom: '1.15rem' }}>
            Forward PTA newsletters, coach emails, or PDF flyers here—no app logins required.
          </p>

          <form className="form-stack" onSubmit={handleSaveStep1}>
            <div className="field">
              <label htmlFor="wizard-household-name">Household name</label>
              <input
                id="wizard-household-name"
                name="householdName"
                type="text"
                className="input"
                required
                minLength={2}
                value={householdName}
                onChange={(e) => setHouseholdName(e.target.value)}
                placeholder="e.g., Carter Family"
                enterKeyHint="next"
              />
            </div>

            <div className="field">
              <label htmlFor="wizard-forwarding-handle">Family forwarding address</label>
              <span id="handle-hint" className="field-hint">
                Lowercase letters, numbers, and hyphens (3–32 characters).
              </span>
              <div className="input-addon-row">
                <input
                  id="wizard-forwarding-handle"
                  name="forwardingLocalPart"
                  type="text"
                  className="input"
                  required
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  aria-describedby="handle-hint"
                  value={localPart}
                  onChange={(e) => setLocalPart(e.target.value.toLowerCase())}
                />
                <span className="input-addon-suffix">@in.backpackbrief.app</span>
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '0.45rem' }}
                  disabled={busy}
                  onClick={handleRegenerate}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  Generate another unique handle
                </button>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="wizard-timezone">Household timezone</label>
                <select
                  id="wizard-timezone"
                  name="timezone"
                  className="select"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="wizard-brief-time">Daily Action Brief time</label>
                <input
                  id="wizard-brief-time"
                  name="briefTime"
                  type="time"
                  className="input"
                  required
                  value={briefTime}
                  onChange={(e) => setBriefTime(e.target.value)}
                />
              </div>
            </div>

            <div className="wizard-footer">
              <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                Preview: <code>{localPart || 'family'}@in.backpackbrief.app</code>
              </span>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save &amp; Continue to Parents
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </section>
      )}

      {step === 2 && (
        <section className="card" aria-labelledby="step2-heading">
          <h2 id="step2-heading" ref={stepHeadingRef} tabIndex={-1} className="card-title">
            <Users size={18} aria-hidden="true" />
            2. Configure both parents&apos; emails &amp; phones
          </h2>
          <p className="card-subtitle" style={{ marginBottom: '1.15rem' }}>
            Both parents automatically receive calendar invites and the morning Action Brief—zero
            shared calendar headaches.
          </p>

          <form className="form-stack" onSubmit={handleSaveStep2}>
            {([0, 1] as const).map((idx) => {
              const p = parents[idx];
              const isPrimary = idx === 0;
              return (
                <fieldset key={p.slot} className="form-fieldset">
                  <legend>
                    Parent {p.slot} {isPrimary ? '(Primary — Required)' : '(Co-Parent / Partner)'}
                  </legend>
                  <div className="form-stack" style={{ marginTop: '0.5rem' }}>
                    <div className="field">
                      <label htmlFor={`parent-${p.slot}-name`}>Full name</label>
                      <input
                        id={`parent-${p.slot}-name`}
                        name={`parent_${p.slot}_name`}
                        type="text"
                        className="input"
                        autoComplete={isPrimary ? 'name' : 'off'}
                        required={isPrimary}
                        value={p.name}
                        onChange={(e) => updateParent(idx, { name: e.target.value })}
                        placeholder={isPrimary ? 'e.g., Jordan Carter' : 'e.g., Alex Carter'}
                      />
                    </div>

                    <div className="form-grid-2">
                      <div className="field">
                        <label htmlFor={`parent-${p.slot}-email`}>Calendar email</label>
                        <input
                          id={`parent-${p.slot}-email`}
                          name={`parent_${p.slot}_email`}
                          type="email"
                          className="input"
                          spellCheck={false}
                          autoComplete={isPrimary ? 'email' : 'off'}
                          required={isPrimary}
                          value={p.email}
                          onChange={(e) => updateParent(idx, { email: e.target.value })}
                          placeholder="parent@example.com"
                        />
                      </div>

                      <div className="field">
                        <label htmlFor={`parent-${p.slot}-phone`}>Mobile phone (for 7am SMS)</label>
                        <input
                          id={`parent-${p.slot}-phone`}
                          name={`parent_${p.slot}_phone`}
                          type="tel"
                          className="input"
                          autoComplete={isPrimary ? 'tel' : 'off'}
                          value={p.phone}
                          onChange={(e) => updateParent(idx, { phone: e.target.value })}
                          placeholder="(555) 201-4400"
                        />
                      </div>
                    </div>

                    <div className="checkbox-row">
                      <label className="checkbox-item">
                        <input
                          type="checkbox"
                          checked={p.receiveInvites}
                          onChange={(e) => updateParent(idx, { receiveInvites: e.target.checked })}
                        />
                        RFC 5545 Calendar Invites
                      </label>
                      <label className="checkbox-item">
                        <input
                          type="checkbox"
                          checked={p.receiveBriefSms}
                          onChange={(e) => updateParent(idx, { receiveBriefSms: e.target.checked })}
                        />
                        7:00 AM SMS Brief
                      </label>
                      <label className="checkbox-item">
                        <input
                          type="checkbox"
                          checked={p.receiveBriefEmail}
                          onChange={(e) =>
                            updateParent(idx, { receiveBriefEmail: e.target.checked })
                          }
                        />
                        7:00 AM Email Brief
                      </label>
                    </div>
                  </div>
                </fieldset>
              );
            })}

            <div className="wizard-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep(1)}
                disabled={busy}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Back
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save Parents &amp; Continue to Kids
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </section>
      )}

      {step === 3 && (
        <section className="card" aria-labelledby="step3-heading">
          <h2 id="step3-heading" ref={stepHeadingRef} tabIndex={-1} className="card-title">
            3. Add your kids &amp; their school / sports activities
          </h2>
          <p className="card-subtitle" style={{ marginBottom: '1.15rem' }}>
            BackpackBrief tags extracted events by child and optionally stores TeamSnap /
            GameChanger `.ics` feed links for automatic polling.
          </p>

          <div className="form-stack">
            <div>
              <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.96rem' }}>
                Kids ({snapshot.kids.length})
              </h3>
              {snapshot.kids.length > 0 && (
                <div className="roster-list" style={{ marginBottom: '0.85rem' }}>
                  {snapshot.kids.map((kid) => (
                    <div key={kid.id} className="roster-item">
                      <div className="roster-item-top">
                        <span className="roster-name" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span className="kid-dot" style={{ backgroundColor: kid.colorHex }} aria-hidden="true" />
                          {kid.name}
                        </span>
                        <button
                          type="button"
                          className="btn btn-danger-ghost"
                          onClick={() => handleRemoveKid(kid.id)}
                          disabled={busy}
                          aria-label={`Remove ${kid.name}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Remove
                        </button>
                      </div>
                      <div className="roster-sub">
                        {[kid.gradeOrAge, kid.schoolName].filter(Boolean).join(' · ') || 'No grade/school yet'}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form className="form-fieldset" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} onSubmit={handleAddKid}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Add a child</div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="wizard-kid-name">Child&apos;s name</label>
                    <input
                      id="wizard-kid-name"
                      name="kidName"
                      type="text"
                      className="input"
                      required
                      value={kidName}
                      onChange={(e) => setKidName(e.target.value)}
                      placeholder="e.g., Emma Carter"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="wizard-kid-grade">Grade or age</label>
                    <input
                      id="wizard-kid-grade"
                      name="kidGrade"
                      type="text"
                      className="input"
                      value={kidGrade}
                      onChange={(e) => setKidGrade(e.target.value)}
                      placeholder="e.g., 4th Grade"
                    />
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="wizard-kid-school">School name</label>
                    <input
                      id="wizard-kid-school"
                      name="kidSchool"
                      type="text"
                      className="input"
                      value={kidSchool}
                      onChange={(e) => setKidSchool(e.target.value)}
                      placeholder="e.g., Oakridge Elementary"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="wizard-kid-color">Calendar badge color</label>
                    <select
                      id="wizard-kid-color"
                      className="select"
                      value={kidColor}
                      onChange={(e) => setKidColor(e.target.value)}
                    >
                      <option value="#0F766E">Forest Teal</option>
                      <option value="#B45309">Warm Amber</option>
                      <option value="#1D4ED8">Cobalt Blue</option>
                      <option value="#9D174D">Berry Rose</option>
                      <option value="#4338CA">Indigo</option>
                    </select>
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                    <Plus size={15} aria-hidden="true" />
                    Add child
                  </button>
                </div>
              </form>
            </div>

            <div>
              <h3 style={{ margin: '0.5rem 0 0.5rem', fontSize: '0.96rem' }}>
                Activities &amp; Sports Teams ({snapshot.activities.length})
              </h3>
              {snapshot.activities.length > 0 && (
                <div className="roster-list" style={{ marginBottom: '0.85rem' }}>
                  {snapshot.activities.map((act) => {
                    const kid = snapshot.kids.find((k) => k.id === act.kidId);
                    return (
                      <div key={act.id} className="roster-item">
                        <div className="roster-item-top">
                          <span className="roster-name">{act.name}</span>
                          <button
                            type="button"
                            className="btn btn-danger-ghost"
                            onClick={() => handleRemoveActivity(act.id)}
                            disabled={busy}
                            aria-label={`Remove ${act.name}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            Remove
                          </button>
                        </div>
                        <div className="roster-sub">
                          <span className="badge badge-neutral" style={{ marginRight: 6 }}>
                            {act.category}
                          </span>
                          {kid ? kid.name : 'All Family'}
                          {act.organization ? ` · ${act.organization}` : ''}
                        </div>
                        {act.feedUrl && (
                          <div className="roster-sub" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem' }}>
                            Feed: {act.feedUrl}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form className="form-fieldset" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }} onSubmit={handleAddActivity}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>Add a school, team, or activity</div>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="wizard-act-name">Activity or team name</label>
                    <input
                      id="wizard-act-name"
                      name="activityName"
                      type="text"
                      className="input"
                      required
                      value={actName}
                      onChange={(e) => setActName(e.target.value)}
                      placeholder="e.g., U10 Wildcats Soccer"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="wizard-act-category">Category</label>
                    <select
                      id="wizard-act-category"
                      className="select"
                      value={actCategory}
                      onChange={(e) =>
                        setActCategory(e.target.value as 'school' | 'sports' | 'music' | 'other')
                      }
                    >
                      <option value="school">School / Classroom</option>
                      <option value="sports">Youth Sports</option>
                      <option value="music">Music / Arts</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="wizard-act-kid">Assigned child</label>
                    <select
                      id="wizard-act-kid"
                      className="select"
                      value={actKidId}
                      onChange={(e) => setActKidId(e.target.value)}
                    >
                      <option value="">All Family / Unassigned</option>
                      {snapshot.kids.map((kid) => (
                        <option key={kid.id} value={kid.id}>
                          {kid.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="wizard-act-org">School or league (optional)</label>
                    <input
                      id="wizard-act-org"
                      type="text"
                      className="input"
                      value={actOrg}
                      onChange={(e) => setActOrg(e.target.value)}
                      placeholder="e.g., Metro Youth Soccer"
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="wizard-act-feed">TeamSnap / GameChanger .ics or webcal URL (optional)</label>
                  <input
                    id="wizard-act-feed"
                    type="text"
                    className="input"
                    spellCheck={false}
                    value={actFeedUrl}
                    onChange={(e) => setActFeedUrl(e.target.value)}
                    placeholder="webcal://teamsnap.example/u10-wildcats.ics"
                  />
                </div>

                <div>
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                    <Plus size={15} aria-hidden="true" />
                    Add activity
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="wizard-footer">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStep(2)}
              disabled={busy}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Back to Parents
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={handleFinish}>
              <Check size={16} aria-hidden="true" />
              Finish Setup &amp; Open Week View
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
