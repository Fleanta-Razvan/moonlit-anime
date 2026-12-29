import crypto from 'crypto';
import db, { isRegistrationOpen, safeJsonParse } from './db.js';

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

export function hashToken(rawToken) {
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

const VALID_BANNER_STYLES = new Set(['nebula', 'sunset', 'cyber', 'sakura', 'emerald', 'anime']);
const VALID_AVATAR_FRAMES = new Set(['ring', 'glow', 'gold', 'prism', 'minimal']);

export function normalizeProfileMeta(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const bannerStyle = VALID_BANNER_STYLES.has(src.banner_style) ? src.banner_style : 'nebula';
  const avatarFrame = VALID_AVATAR_FRAMES.has(src.avatar_frame) ? src.avatar_frame : 'ring';
  const bannerAnimeId =
    Number.isInteger(Number(src.banner_anime_id)) && Number(src.banner_anime_id) > 0
      ? Number(src.banner_anime_id)
      : null;

  const favoriteGenres = Array.isArray(src.favorite_genres)
    ? Array.from(
        new Set(
          src.favorite_genres
            .map((g) => String(g || '').trim().slice(0, 28))
            .filter(Boolean)
        )
      ).slice(0, 6)
    : [];

  const pinnedAnimeIds = Array.isArray(src.pinned_anime_ids)
    ? Array.from(
        new Set(
          src.pinned_anime_ids
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0)
        )
      ).slice(0, 6)
    : [];

  const linksSrc = src.social_links && typeof src.social_links === 'object' ? src.social_links : {};
  const cleanHandle = (v) =>
    String(v || '')
      .trim()
      .replace(/^@/, '')
      .replace(/[^a-zA-Z0-9._-]/g, '')
      .slice(0, 40);
  const rawWebsite = String(linksSrc.website || '').trim().slice(0, 160);
  let safeWebsite = '';
  if (rawWebsite) {
    try {
      const parsed = new URL(rawWebsite);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeWebsite = parsed.toString();
      }
    } catch {
      safeWebsite = '';
    }
  }

  return {
    tagline: String(src.tagline || '').trim().slice(0, 100),
    status_badge: String(src.status_badge || '').trim().slice(0, 36),
    watching_mood: String(src.watching_mood || '').trim().slice(0, 40),
    favorite_character: String(src.favorite_character || '').trim().slice(0, 64),
    favorite_studio: String(src.favorite_studio || '').trim().slice(0, 64),
    favorite_quote: String(src.favorite_quote || '').trim().slice(0, 160),
    avatar_frame: avatarFrame,
    location: String(src.location || '').trim().slice(0, 60),
    banner_style: bannerStyle,
    banner_anime_id: bannerAnimeId,
    favorite_genres: favoriteGenres,
    pinned_anime_ids: pinnedAnimeIds,
    social_links: {
      anilist: cleanHandle(linksSrc.anilist),
      mal: cleanHandle(linksSrc.mal),
      website: safeWebsite,
    },
  };
}

export function hydrateUserProfile(row) {
  if (!row) return null;
  const defaultSections = {
    favorites: false,
    tiers: false,
    stats: false,
    watchlist: false,
    goals: false,
  };
  return {
    id: Number(row.id),
    username: row.username,
    display_name: row.display_name,
    role: row.role,
    bio: row.bio || '',
    avatar_url: row.avatar_path ? `/api/profile/avatar/${row.id}?v=${encodeURIComponent(row.avatar_updated_at || '1')}` : null,
    has_avatar: Boolean(row.avatar_path),
    profile_theme: row.profile_theme || 'midnight',
    accent_color: row.accent_color || 'violet',
    language: row.language || 'en',
    timezone: row.timezone || 'UTC',
    display_prefs: safeJsonParse(row.display_prefs, {}),
    privacy_prefs: safeJsonParse(row.privacy_prefs, {}),
    notification_prefs: safeJsonParse(row.notification_prefs, {}),
    profile_meta: normalizeProfileMeta(safeJsonParse(row.profile_meta_json, {})),
    onboarding_completed: Boolean(row.onboarding_completed),
    profile_visibility: row.profile_visibility || 'private',
    public_sections: { ...defaultSections, ...safeJsonParse(row.public_sections_json, {}) },
    created_at: row.created_at,
  };
}

export async function revokeOtherUserSessions(req, userId) {
  const cookies = parseCookies(req?.headers?.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (rawToken) {
    const currentHash = hashToken(rawToken);
    await db.run('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?', userId, currentHash);
  } else {
    await db.run('DELETE FROM auth_sessions WHERE user_id = ?', userId);
  }
}

export async function listUserSessions(req, userId) {
  const cookies = parseCookies(req?.headers?.cookie);
  const currentHash = cookies[SESSION_COOKIE] ? hashToken(cookies[SESSION_COOKIE]) : null;
  const rows = await db.all(
    `SELECT token_hash, user_agent, ip_address, created_at, last_seen_at, expires_at
     FROM auth_sessions
     WHERE user_id = ?
     ORDER BY last_seen_at DESC`,
    userId
  );
  return rows.map((r) => ({
    id: r.token_hash.slice(0, 16),
    user_agent: r.user_agent || 'Unknown device',
    ip_address: r.ip_address || '',
    created_at: r.created_at,
    last_seen_at: r.last_seen_at,
    expires_at: r.expires_at,
    current: r.token_hash === currentHash,
  }));
}

export async function revokeSessionByPrefix(userId, idPrefix) {
  const rows = await db.all('SELECT token_hash FROM auth_sessions WHERE user_id = ?', userId);
  const match = rows.find((r) => r.token_hash.startsWith(String(idPrefix || '')));
  if (!match) return false;
  await db.run('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash = ?', userId, match.token_hash);
  return true;
}

export function createAuthRateLimiter({ windowMs = 15 * 60 * 1000, maxAttempts = 25 } = {}) {
  return async function authRateLimiter(req, res, next) {
    if (process.env.DISABLE_AUTH_RATE_LIMIT === 'true') return next();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 120);
    const routeTag = String(req.path || 'auth').slice(0, 40);
    const bucketKey = `${routeTag}:${ip}`;
    const now = Date.now();

    try {
      const check = await db.transaction(async (tx) => {
        const existing = await tx.get(
          'SELECT count, window_start_ms FROM auth_rate_limits WHERE bucket_key = ?',
          bucketKey
        );

        if (!existing || now - Number(existing.window_start_ms) >= windowMs) {
          await tx.run(
            `INSERT INTO auth_rate_limits (bucket_key, count, window_start_ms, updated_at)
             VALUES (?, 1, ?, datetime('now'))
             ON CONFLICT(bucket_key) DO UPDATE SET
               count = 1,
               window_start_ms = excluded.window_start_ms,
               updated_at = datetime('now')`,
            bucketKey,
            now
          );
          return { limited: false, count: 1, retryAfterSec: 0 };
        }

        const currentCount = Number(existing.count || 0);
        if (currentCount >= maxAttempts) {
          const retryAfterSec = Math.max(
            1,
            Math.ceil((Number(existing.window_start_ms) + windowMs - now) / 1000)
          );
          return { limited: true, count: currentCount, retryAfterSec };
        }

        await tx.run(
          `UPDATE auth_rate_limits
           SET count = count + 1, updated_at = datetime('now')
           WHERE bucket_key = ?`,
          bucketKey
        );
        return { limited: false, count: currentCount + 1, retryAfterSec: 0 };
      });

      // Occasional background prune of expired buckets
      if (Math.random() < 0.05) {
        db.run('DELETE FROM auth_rate_limits WHERE window_start_ms < ?', now - windowMs * 2).catch(() => {});
      }

      if (check.limited) {
        res.setHeader('Retry-After', String(check.retryAfterSec));
        return res.status(429).json({
          error: 'Too many authentication attempts. Please try again shortly.',
        });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export async function createSessionCookie(res, userId, req) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);
  const ipAddress = String(req.ip || req.socket?.remoteAddress || '').slice(0, 80);

  await db.run(
    `INSERT INTO auth_sessions (token_hash, user_id, expires_at, user_agent, ip_address)
     VALUES (?, ?, ?, ?, ?)`,
    tokenHash,
    userId,
    expiresAt,
    userAgent,
    ipAddress
  );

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

export async function clearSessionCookie(res, req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (rawToken) {
    await db.run('DELETE FROM auth_sessions WHERE token_hash = ?', hashToken(rawToken));
  }
  const isSecure =
    process.env.COOKIE_SECURE === 'true' ||
    req.headers['x-forwarded-proto'] === 'https';
  const flags = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}

export async function getUserFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const row = await db.get(
    `SELECT s.expires_at,
            u.id, u.username, u.display_name, u.role, u.created_at,
            u.bio, u.avatar_path, u.avatar_updated_at, u.profile_theme,
            u.accent_color, u.language, u.timezone, u.display_prefs,
            u.privacy_prefs, u.notification_prefs,
            u.onboarding_completed, u.profile_visibility, u.public_sections_json, u.profile_meta_json
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    tokenHash
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.run('DELETE FROM auth_sessions WHERE token_hash = ?', tokenHash);
    return null;
  }

  await db.run(`UPDATE auth_sessions SET last_seen_at = datetime('now') WHERE token_hash = ?`, tokenHash);
  return hydrateUserProfile(row);
}

export async function requireAuth(req, res, next) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function requireAdmin(req, res, next) {
  try {
    if (!req.user) {
      req.user = await getUserFromRequest(req);
    }
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

export const MIN_PASSWORD_LENGTH = 8;

export function validateCredentials(username, password, { isLogin = false } = {}) {
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleanUser)) {
    return {
      ok: false,
      error: 'Username must be 3–32 characters (letters, numbers, ".", "_", or "-").',
    };
  }
  const minLen = isLogin ? 1 : MIN_PASSWORD_LENGTH;
  if (!password || String(password).length < minLen) {
    return {
      ok: false,
      error: isLogin
        ? 'Password is required.'
        : `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }
  return { ok: true, cleanUser };
}

export async function getAuthStatus(req) {
  const countRow = await db.get('SELECT COUNT(*) as c FROM users');
  const userCount = Number(countRow?.c || 0);
  const user = await getUserFromRequest(req);
  return {
    authenticated: Boolean(user),
    needsSetup: userCount === 0,
    registrationOpen: await isRegistrationOpen(),
    userCount,
    user,
  };
}
