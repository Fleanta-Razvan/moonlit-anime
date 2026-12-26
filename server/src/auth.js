import crypto from 'crypto';
import db, { isRegistrationOpen } from './db.js';

export const SESSION_COOKIE = 'ac_session';
const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!k) continue;
      try {
        cookies[k] = decodeURIComponent(v);
      } catch {
        cookies[k] = v;
      }
    }
  }
  return cookies;
}

export function revokeOtherUserSessions(req, userId) {
  const cookies = parseCookies(req?.headers?.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (rawToken) {
    const currentHash = hashToken(rawToken);
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?').run(userId, currentHash);
  } else {
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
  }
}

export function createAuthRateLimiter({ windowMs = 15 * 60 * 1000, maxAttempts = 25 } = {}) {
  const buckets = new Map();
  return function authRateLimiter(req, res, next) {
    if (process.env.DISABLE_AUTH_RATE_LIMIT === 'true') return next();
    const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = buckets.get(key) || [];
    const recent = prev.filter((ts) => ts > cutoff);
    if (recent.length >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Too many authentication attempts. Please try again shortly.',
      });
    }
    recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 500) {
      for (const [k, list] of buckets.entries()) {
        if (!list.some((ts) => ts > cutoff)) buckets.delete(k);
      }
    }
    return next();
  };
}

export function createSessionCookie(res, userId, req) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);

  db.prepare(`
    INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, userAgent);

  const isSecure =
    process.env.COOKIE_SECURE === 'true' ||
    req.headers['x-forwarded-proto'] === 'https';

  const flags = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (isSecure) flags.push('Secure');

  res.setHeader('Set-Cookie', flags.join('; '));
  return rawToken;
}

export function clearSessionCookie(res, req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (rawToken) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(rawToken));
  }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function getUserFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(`
      SELECT s.expires_at, u.id, u.username, u.display_name, u.role, u.created_at
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  db.prepare(`UPDATE auth_sessions SET last_seen_at = datetime('now') WHERE token_hash = ?`).run(
    tokenHash
  );

  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    role: row.role,
    created_at: row.created_at,
  };
}

export function requireAuth(req, res, next) {
  const user = getUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    req.user = getUserFromRequest(req);
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

export function validateCredentials(username, password) {
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
    return {
      ok: false,
      error: 'Username must be 3–32 characters (letters, numbers, ".", "_", or "-").',
    };
  }
  if (!password || String(password).length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters long.' };
  }
  return { ok: true, cleanUser };
}

export function getAuthStatus(req) {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const user = getUserFromRequest(req);
  return {
    authenticated: Boolean(user),
    needsSetup: userCount === 0,
    registrationOpen: isRegistrationOpen(),
    userCount,
    user,
  };
}
