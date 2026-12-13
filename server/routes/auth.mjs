import express from 'express';
import {
  clearSessionCookie,
  createId,
  createSession,
  extractSessionToken,
  hashPassword,
  requireAuth,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from '../lib/auth.mjs';
import { generateUniqueForwardingAddress } from '../lib/forwarding.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';
import { DEMO_HOUSEHOLD_ID, DEMO_USER_ID } from '../db/seed.mjs';

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function createAuthRouter(db) {
  const router = express.Router();

  router.post('/signup', (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const householdNameInput = String(req.body?.householdName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const phone = String(req.body?.phone || '').trim();

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists. Try signing in instead.' });
    }

    const defaultHouseholdName =
      householdNameInput || `${fullName.split(/\s+/).slice(-1)[0]} Family`;
    const forwarding = generateUniqueForwardingAddress(db, defaultHouseholdName);

    const householdId = createId('hh');
    const userId = createId('usr');
    const parent1Id = createId('par');
    const subId = createId('sub');
    const now = new Date().toISOString();
    const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    db.exec('BEGIN');
    try {
      db.prepare(`
        INSERT INTO households (
          id, name, forwarding_local_part, forwarding_email, timezone, brief_time,
          onboarding_completed, onboarding_step, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        householdId,
        defaultHouseholdName,
        forwarding.localPart,
        forwarding.email,
        'America/New_York',
        '07:00',
        0,
        1,
        0,
        now,
        now
      );

      db.prepare(`
        INSERT INTO users (id, household_id, email, password_hash, full_name, role, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(userId, householdId, email, hashPassword(password), fullName, 'owner', now);

      db.prepare(`
        INSERT INTO parents (
          id, household_id, slot, name, email, phone,
          receive_invites, receive_brief_sms, receive_brief_email, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(parent1Id, householdId, 1, fullName, email, phone, 1, 1, 1, now, now);

      db.prepare(`
        INSERT INTO subscriptions (
          id, household_id, plan_tier, status, price_cents, billing_interval,
          trial_ends_at, current_period_end, provider_mode, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(subId, householdId, 'trial', 'trialing', 0, null, trialEndsAt, trialEndsAt, 'sandbox', now, now);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const session = createSession(db, { userId, householdId });
    setSessionCookie(res, session.token);

    const snapshot = getHouseholdSnapshot(db, householdId);
    return res.status(201).json({
      token: session.token,
      user: { id: userId, email, fullName, role: 'owner' },
      ...snapshot,
    });
  });

  router.post('/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ error: 'Please enter your email and password.' });
    }

    const user = db
      .prepare('SELECT id, household_id, email, password_hash, full_name, role FROM users WHERE email = ?')
      .get(email);

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const session = createSession(db, { userId: user.id, householdId: user.household_id });
    setSessionCookie(res, session.token);

    const snapshot = getHouseholdSnapshot(db, user.household_id);
    return res.json({
      token: session.token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
      ...snapshot,
    });
  });

  router.post('/demo', (_req, res) => {
    const demoUser = db
      .prepare('SELECT id, household_id, email, full_name, role FROM users WHERE id = ?')
      .get(DEMO_USER_ID);

    if (!demoUser) {
      return res.status(500).json({ error: 'Demo household is not initialized.' });
    }

    const session = createSession(db, {
      userId: demoUser.id,
      householdId: DEMO_HOUSEHOLD_ID,
    });
    setSessionCookie(res, session.token);

    const snapshot = getHouseholdSnapshot(db, DEMO_HOUSEHOLD_ID);
    return res.json({
      token: session.token,
      user: {
        id: demoUser.id,
        email: demoUser.email,
        fullName: demoUser.full_name,
        role: demoUser.role,
      },
      ...snapshot,
    });
  });

  router.post('/logout', (req, res) => {
    const token = extractSessionToken(req);
    if (token) {
      revokeSession(db, token);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/session', (req, res) => {
    const token = extractSessionToken(req);
    if (!token) {
      return res.json({ authenticated: false });
    }

    const row = db
      .prepare(`
        SELECT s.token, s.user_id, s.household_id, s.expires_at,
               u.email, u.full_name, u.role
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = ?
      `)
      .get(token);

    if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
      if (row) revokeSession(db, token);
      return res.json({ authenticated: false });
    }

    const snapshot = getHouseholdSnapshot(db, row.household_id);
    if (!snapshot) {
      return res.json({ authenticated: false });
    }

    return res.json({
      authenticated: true,
      user: {
        id: row.user_id,
        email: row.email,
        fullName: row.full_name,
        role: row.role,
      },
      ...snapshot,
    });
  });

  router.get('/me', requireAuth(db), (req, res) => {
    const snapshot = getHouseholdSnapshot(db, req.auth.householdId);
    if (!snapshot) {
      return res.status(404).json({ error: 'Household not found.' });
    }
    return res.json({
      user: {
        id: req.auth.userId,
        email: req.auth.email,
        fullName: req.auth.fullName,
        role: req.auth.role,
      },
      ...snapshot,
    });
  });

  return router;
}
