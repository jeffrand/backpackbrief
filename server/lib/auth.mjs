import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'bb_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export function createId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSession(db, { userId, householdId }) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(`
    INSERT INTO sessions (token, user_id, household_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(token, userId, householdId, expiresAt, now.toISOString());

  return { token, expiresAt };
}

export function revokeSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function extractSessionToken(req) {
  // Priority 1: preview-safe custom header (survives reverse proxies that strip Cookie/Authorization)
  const headerToken = req.get('X-Session-Token');
  if (headerToken && headerToken.trim()) {
    return headerToken.trim();
  }

  // Priority 2: standard HttpOnly cookie for direct localhost
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }

  // Priority 3: Bearer header fallback
  const authHeader = req.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  return null;
}

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}

export function requireAuth(db) {
  return (req, res, next) => {
    const token = extractSessionToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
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

    if (!row) {
      return res.status(401).json({ error: 'Session is invalid or expired.' });
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      revokeSession(db, token);
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.auth = {
      token: row.token,
      userId: row.user_id,
      householdId: row.household_id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
    };

    return next();
  };
}
