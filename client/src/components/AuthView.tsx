import { useState } from 'react';
import { Backpack, Sparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthResponse } from '../types';

interface AuthViewProps {
  mode: 'login' | 'signup';
  onSwitchMode: (mode: 'login' | 'signup') => void;
  onAuthSuccess: (res: AuthResponse, isNewSignup: boolean) => void;
  onLoadDemo: () => Promise<void>;
}

export function AuthView({ mode, onSwitchMode, onAuthSuccess, onLoadDemo }: AuthViewProps) {
  const [fullName, setFullName] = useState('');
  const [householdName, setHouseholdName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signup') {
        const res = await api.signup({
          fullName,
          householdName,
          email,
          password,
          phone,
        });
        onAuthSuccess(res, true);
      } else {
        const res = await api.login({ email, password });
        onAuthSuccess(res, false);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '1rem' }}>
          <span className="brand-mark" aria-hidden="true">
            <Backpack size={19} />
          </span>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.3rem', letterSpacing: '-0.02em' }}>
              {mode === 'signup' ? 'Create your family household' : 'Sign in to BackpackBrief'}
            </h1>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              {mode === 'signup'
                ? 'Get your unique forwarding address in under 2 minutes.'
                : 'Access your household forwarding address, parents, and weekly brief.'}
            </p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist" aria-label="Account mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className="auth-tab"
            onClick={() => {
              setError(null);
              onSwitchMode('signup');
            }}
          >
            Create Household
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className="auth-tab"
            onClick={() => {
              setError(null);
              onSwitchMode('login');
            }}
          >
            Sign In
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}

        <form className="form-stack" method="post" onSubmit={handleSubmit}>
          {mode === 'signup' && (
            <>
              <div className="field">
                <label htmlFor="auth-full-name">Your full name</label>
                <input
                  id="auth-full-name"
                  name="name"
                  type="text"
                  className="input"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Jordan Carter"
                  enterKeyHint="next"
                />
              </div>

              <div className="field">
                <label htmlFor="auth-household-name">Household name (optional)</label>
                <input
                  id="auth-household-name"
                  name="householdName"
                  type="text"
                  className="input"
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  placeholder="e.g., Carter Family"
                  enterKeyHint="next"
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="auth-email">Email address</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              className="input"
              autoComplete="username"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="parent@example.com"
              enterKeyHint="next"
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            {mode === 'signup' && (
              <span id="password-hint" className="field-hint">
                At least 8 characters.
              </span>
            )}
            <div className="password-wrap">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="input"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={8}
                required
                aria-describedby={mode === 'signup' ? 'password-hint' : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                enterKeyHint="done"
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="auth-phone">Mobile phone for 7:00 AM SMS brief (optional)</label>
              <input
                id="auth-phone"
                name="phone"
                type="tel"
                className="input"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 201-4400"
                enterKeyHint="done"
              />
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {mode === 'signup' ? 'Create Household & Start 2-Min Setup' : 'Sign In'}
          </button>
        </form>

        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
            Just exploring? Load the seeded Miller Family week immediately:
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onLoadDemo();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Sparkles size={15} aria-hidden="true" />
            Load Miller Family Demo (demo@backpackbrief.app)
          </button>
        </div>
      </div>
    </div>
  );
}
