import { useState } from 'react';
import { CheckCircle2, Mail, Plus, RefreshCw, Save, Trash2, Users } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { HouseholdSnapshot, ParentMember } from '../types';

interface HouseholdSettingsProps {
  snapshot: HouseholdSnapshot;
  onUpdated: (snapshot: HouseholdSnapshot) => void;
}

export function HouseholdSettings({ snapshot, onUpdated }: HouseholdSettingsProps) {
  const [name, setName] = useState(snapshot.household.name);
  const [localPart, setLocalPart] = useState(snapshot.household.forwardingLocalPart);
  const [briefTime, setBriefTime] = useState(snapshot.household.briefTime);
  const [timezone, setTimezone] = useState(snapshot.household.timezone);

  const [parents, setParents] = useState<[ParentMember, ParentMember]>(() => {
    const p1 = snapshot.parents.find((p) => p.slot === 1) || {
      slot: 1 as const,
      name: '',
      email: '',
      phone: '',
      receiveInvites: true,
      receiveBriefSms: true,
      receiveBriefEmail: true,
    };
    const p2 = snapshot.parents.find((p) => p.slot === 2) || {
      slot: 2 as const,
      name: '',
      email: '',
      phone: '',
      receiveInvites: true,
      receiveBriefSms: true,
      receiveBriefEmail: true,
    };
    return [p1, p2];
  });

  const [newKidName, setNewKidName] = useState('');
  const [newKidGrade, setNewKidGrade] = useState('');
  const [newKidSchool, setNewKidSchool] = useState('');

  const [newActName, setNewActName] = useState('');
  const [newActCategory, setNewActCategory] = useState<'school' | 'sports' | 'music' | 'other'>('sports');
  const [newActKidId, setNewActKidId] = useState('');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSaveHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await api.updateHousehold({
        name,
        forwardingLocalPart: localPart,
        briefTime,
        timezone,
      });
      onUpdated(updated);
      setLocalPart(updated.household.forwardingLocalPart);
      setMessage('Household settings saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save household settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const updated = await api.regenerateForwardingAddress(name);
      onUpdated(updated);
      setLocalPart(updated.household.forwardingLocalPart);
      setMessage(`Updated forwarding address to ${updated.household.forwardingEmail}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to regenerate address.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveParents = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const list: ParentMember[] = [parents[0]];
      if (parents[1].name.trim() || parents[1].email.trim() || parents[1].phone.trim()) {
        list.push(parents[1]);
      }
      const updated = await api.saveParents(list);
      onUpdated(updated);
      setMessage('Parent delivery contacts updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save parents.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddKid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKidName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await api.addKid({
        name: newKidName.trim(),
        gradeOrAge: newKidGrade.trim(),
        schoolName: newKidSchool.trim(),
      });
      onUpdated(updated);
      setNewKidName('');
      setNewKidGrade('');
      setNewKidSchool('');
      setMessage('Added child.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add child.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await api.addActivity({
        name: newActName.trim(),
        category: newActCategory,
        kidId: newActKidId || null,
      });
      onUpdated(updated);
      setNewActName('');
      setMessage('Added activity.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add activity.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 880, marginInline: 'auto' }}>
      <h1 style={{ margin: '0 0 0.25rem', fontSize: '1.5rem', letterSpacing: '-0.02em' }}>
        Household &amp; Delivery Settings
      </h1>
      <p style={{ margin: '0 0 1.25rem', color: 'var(--ink-secondary)' }}>
        Manage your forwarding address, parent invite/SMS recipients, kids, and activities.
      </p>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}
      {message && (
        <div className="alert alert-success" role="status" style={{ marginBottom: '1rem' }}>
          <CheckCircle2 size={17} aria-hidden="true" />
          {message}
        </div>
      )}

      <section className="card" aria-labelledby="hh-settings-heading">
        <h2 id="hh-settings-heading" className="card-title" style={{ marginBottom: '1rem' }}>
          <Mail size={18} aria-hidden="true" />
          Forwarding Address &amp; Brief Schedule
        </h2>
        <form className="form-stack" onSubmit={handleSaveHousehold}>
          <div className="field">
            <label htmlFor="settings-hh-name">Household name</label>
            <input
              id="settings-hh-name"
              type="text"
              className="input"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="settings-brief-time">Morning Action Brief time</label>
              <input
                id="settings-brief-time"
                type="time"
                className="input"
                required
                value={briefTime}
                onChange={(e) => setBriefTime(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="settings-timezone">Timezone</label>
              <select
                id="settings-timezone"
                className="select"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                <option value="America/New_York">America/New York</option>
                <option value="America/Chicago">America/Chicago</option>
                <option value="America/Denver">America/Denver</option>
                <option value="America/Los_Angeles">America/Los Angeles</option>
                <option value="America/Phoenix">America/Phoenix</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="settings-forwarding">Family forwarding address</label>
            <div className="input-addon-row">
              <input
                id="settings-forwarding"
                type="text"
                className="input"
                required
                spellCheck={false}
                value={localPart}
                onChange={(e) => setLocalPart(e.target.value.toLowerCase())}
              />
              <span className="input-addon-suffix">@in.backpackbrief.app</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Save size={15} aria-hidden="true" />
              Save Household
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleRegenerate}>
              <RefreshCw size={15} aria-hidden="true" />
              Regenerate Handle
            </button>
          </div>
        </form>
      </section>

      <section className="card" aria-labelledby="parents-settings-heading">
        <h2 id="parents-settings-heading" className="card-title" style={{ marginBottom: '1rem' }}>
          <Users size={18} aria-hidden="true" />
          Parents Receiving Invites &amp; 7:00 AM Briefs
        </h2>
        <form className="form-stack" onSubmit={handleSaveParents}>
          {([0, 1] as const).map((idx) => {
            const p = parents[idx];
            return (
              <fieldset key={p.slot} className="form-fieldset">
                <legend>Parent {p.slot}</legend>
                <div className="form-grid-2" style={{ marginTop: '0.5rem' }}>
                  <div className="field">
                    <label htmlFor={`set-p${p.slot}-name`}>Name</label>
                    <input
                      id={`set-p${p.slot}-name`}
                      type="text"
                      className="input"
                      required={idx === 0}
                      value={p.name}
                      onChange={(e) =>
                        setParents((prev) => {
                          const next: [ParentMember, ParentMember] = [{ ...prev[0] }, { ...prev[1] }];
                          next[idx] = { ...next[idx], name: e.target.value };
                          return next;
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`set-p${p.slot}-email`}>Email</label>
                    <input
                      id={`set-p${p.slot}-email`}
                      type="email"
                      className="input"
                      spellCheck={false}
                      required={idx === 0}
                      value={p.email}
                      onChange={(e) =>
                        setParents((prev) => {
                          const next: [ParentMember, ParentMember] = [{ ...prev[0] }, { ...prev[1] }];
                          next[idx] = { ...next[idx], email: e.target.value };
                          return next;
                        })
                      }
                    />
                  </div>
                </div>
                <div className="field" style={{ marginTop: '0.65rem' }}>
                  <label htmlFor={`set-p${p.slot}-phone`}>Mobile phone</label>
                  <input
                    id={`set-p${p.slot}-phone`}
                    type="tel"
                    className="input"
                    value={p.phone}
                    onChange={(e) =>
                      setParents((prev) => {
                        const next: [ParentMember, ParentMember] = [{ ...prev[0] }, { ...prev[1] }];
                        next[idx] = { ...next[idx], phone: e.target.value };
                        return next;
                      })
                    }
                  />
                </div>
              </fieldset>
            );
          })}
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Save size={15} aria-hidden="true" />
              Save Parents
            </button>
          </div>
        </form>
      </section>

      <section className="card" aria-labelledby="kids-act-settings-heading">
        <h2 id="kids-act-settings-heading" className="card-title" style={{ marginBottom: '1rem' }}>
          Kids &amp; Activities
        </h2>
        <div className="form-grid-2">
          <div>
            <h3 style={{ margin: '0 0 0.6rem', fontSize: '0.95rem' }}>Kids ({snapshot.kids.length})</h3>
            <div className="roster-list" style={{ marginBottom: '0.8rem' }}>
              {snapshot.kids.map((kid) => (
                <div key={kid.id} className="roster-item">
                  <div className="roster-item-top">
                    <span className="roster-name">{kid.name}</span>
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          onUpdated(await api.deleteKid(kid.id));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="roster-sub">
                    {[kid.gradeOrAge, kid.schoolName].filter(Boolean).join(' · ')}
                  </div>
                </div>
              ))}
            </div>
            <form className="form-stack" onSubmit={handleAddKid}>
              <div className="field">
                <label htmlFor="settings-new-kid">Add child</label>
                <input
                  id="settings-new-kid"
                  type="text"
                  className="input"
                  required
                  value={newKidName}
                  onChange={(e) => setNewKidName(e.target.value)}
                  placeholder="Child's name"
                />
              </div>
              <div className="form-grid-2">
                <input
                  aria-label="Grade"
                  type="text"
                  className="input"
                  value={newKidGrade}
                  onChange={(e) => setNewKidGrade(e.target.value)}
                  placeholder="Grade"
                />
                <input
                  aria-label="School"
                  type="text"
                  className="input"
                  value={newKidSchool}
                  onChange={(e) => setNewKidSchool(e.target.value)}
                  placeholder="School"
                />
              </div>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                <Plus size={15} aria-hidden="true" />
                Add child
              </button>
            </form>
          </div>

          <div>
            <h3 style={{ margin: '0 0 0.6rem', fontSize: '0.95rem' }}>
              Activities ({snapshot.activities.length})
            </h3>
            <div className="roster-list" style={{ marginBottom: '0.8rem' }}>
              {snapshot.activities.map((act) => (
                <div key={act.id} className="roster-item">
                  <div className="roster-item-top">
                    <span className="roster-name">{act.name}</span>
                    <button
                      type="button"
                      className="btn btn-danger-ghost"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          onUpdated(await api.deleteActivity(act.id));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="roster-sub">{act.category}</div>
                </div>
              ))}
            </div>
            <form className="form-stack" onSubmit={handleAddActivity}>
              <div className="field">
                <label htmlFor="settings-new-act">Add activity</label>
                <input
                  id="settings-new-act"
                  type="text"
                  className="input"
                  required
                  value={newActName}
                  onChange={(e) => setNewActName(e.target.value)}
                  placeholder="Activity or team name"
                />
              </div>
              <div className="form-grid-2">
                <select
                  aria-label="Activity category"
                  className="select"
                  value={newActCategory}
                  onChange={(e) =>
                    setNewActCategory(e.target.value as 'school' | 'sports' | 'music' | 'other')
                  }
                >
                  <option value="school">School</option>
                  <option value="sports">Sports</option>
                  <option value="music">Music</option>
                  <option value="other">Other</option>
                </select>
                <select
                  aria-label="Assigned child"
                  className="select"
                  value={newActKidId}
                  onChange={(e) => setNewActKidId(e.target.value)}
                >
                  <option value="">All Family</option>
                  {snapshot.kids.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                <Plus size={15} aria-hidden="true" />
                Add activity
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
