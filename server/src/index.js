import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db, {
  initDatabase,
  getAllAnimeForUser,
  getAnimeByIdForUser,
  getUserDealbreakers,
  updateUserDealbreakers,
  isRegistrationOpen,
  setAppConfig,
  safeJsonParse,
  getIntegrationSettings,
  getIntegrationSettingsMasked,
  saveIntegrationSettings,
  getSyncLogs,
  getOrCreateCalendarToken,
  findUserIdByCalendarToken,
  upsertEpisodeRating,
} from './db.js';
import {
  hashPassword,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireAdmin,
  validateCredentials,
  getAuthStatus,
  revokeOtherUserSessions,
  createAuthRateLimiter,
} from './auth.js';
import { importLibraryCsvContent, importLibraryCsvFile } from './csvImporter.js';
import {
  searchExternalAnime,
  fetchExternalAnimeDetailsById,
  fetchExternalAnimeDetailsByTitle,
} from './anilist.js';
import {
  buildDiscoverAndQueue,
  buildTierAnchorModel,
  buildLivePrediction,
  scoreCandidateWithTierAnchors,
  getAnimeGenreKey,
  TIERS,
} from './tierEngine.js';
import { DROP_REASON_CHIPS, DEALBREAKER_DEFS, GENRE_PROFILES, getAllMoodOptions } from './tasteRubric.js';
import {
  analyzeAnimeSignals,
  dismissAnimeSignal,
  resetSignalCalibration,
  getEpisodeProgress,
  getSignalContext,
  callLlmForSignals,
} from './feedback.js';
import { claimAndSeedAdminLibrary } from './seedTasteProfile.js';
import {
  buildTasteMarkdown,
  buildMlDatasetRecords,
  buildPreferencesCsv,
} from './exporters.js';
import { listSessions, startRewatch, updateSession } from './sessions.js';
import {
  testPlexConnection,
  syncPlexForUser,
  getUnimportedPlexItems,
  importPlexItems,
  scrobblePlexProgress,
  buildPlexDeepLink,
} from './integrations/plex.js';
import { testArrConnection, requestAnimeViaArr } from './integrations/arr.js';
import { sendNotification } from './integrations/notifications.js';
import { refreshWeeklyDiscovery, getDiscoveryCandidates } from './discovery.js';
import { refreshAiringSchedule, getUpcomingCalendar, buildCalendarIcs } from './airing.js';
import { startBackgroundScheduler, restartPlexPolling } from './scheduler.js';

// Canonical genre profiles for the UI (dedupes detector aliases like isekai/sci-fi).
const GENRE_PROFILE_META = Object.values(GENRE_PROFILES)
  .filter((p, i, arr) => arr.findIndex((x) => x.key === p.key) === i)
  .map((p) => ({ key: p.key, label: p.label, dimDefs: p.dimDefs, moods: p.moods }));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PKG_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8')).version || '2.2.0';
  } catch {
    return '2.2.0';
  }
})();
const BUILD_TIME = process.env.BUILD_TIME || new Date().toISOString();

const DEFAULT_CSV_PATH = process.env.SEED_CSV_PATH || '';

initDatabase();

// If database has zero anime and optional SEED_CSV_PATH exists, stage them as unclaimed rows for first admin user
const totalAnimeRows = db.prepare('SELECT COUNT(*) as c FROM anime').get().c;
if (totalAnimeRows === 0 && DEFAULT_CSV_PATH && fs.existsSync(DEFAULT_CSV_PATH)) {
  try {
    const summary = importLibraryCsvFile(DEFAULT_CSV_PATH, null);
    console.log('[Startup] Staged Library.csv for initial admin account:', summary);
  } catch (err) {
    console.error('[Startup] Failed to stage Library.csv:', err.message);
  }
}

const app = express();
app.set('trust proxy', 1);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Security headers (preserve PWA & iframe-safe same-origin defaults)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const EXTRA_CORS_ORIGINS = new Set(
  String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

app.use(
  cors((req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, { origin: false });
    try {
      const parsed = new URL(origin);
      const reqHost = String(req.headers.host || '').toLowerCase();
      const isSameHost = reqHost && parsed.host.toLowerCase() === reqHost;
      const isLocalDev =
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:');
      if (isSameHost || isLocalDev || EXTRA_CORS_ORIGINS.has(origin)) {
        return cb(null, { origin: true, credentials: true });
      }
    } catch {
      // invalid Origin header
    }
    return cb(null, { origin: false });
  })
);
app.use(express.json({ limit: '5mb' }));

const authRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 25 });

// ==========================================
// PUBLIC HEALTH & AUTH ROUTES
// ==========================================

app.get('/api/health', (_req, res) => {
  const users = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const anime = db.prepare('SELECT COUNT(*) as c FROM anime').get().c;
  res.json({ status: 'ok', version: PKG_VERSION, buildTime: BUILD_TIME, users, anime });
});

app.get('/api/auth/status', (req, res) => {
  res.json(getAuthStatus(req));
});

app.post('/api/auth/register', authRateLimiter, (req, res) => {
  const { username, password, displayName } = req.body || {};
  const check = validateCredentials(username, password);
  if (!check.ok) return res.status(400).json({ error: check.error });

  const cleanDisplay = String(displayName || check.cleanUser).trim().slice(0, 48) || check.cleanUser;
  const passwordHash = hashPassword(password);

  const txResult = db.transaction(() => {
    const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
    const isFirstUser = userCount === 0;

    if (!isFirstUser && !isRegistrationOpen()) {
      return {
        status: 403,
        error: 'New user registration is disabled by the homelab administrator.',
      };
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(check.cleanUser);
    if (existing) {
      return { status: 409, error: 'That username is already taken.' };
    }

    const role = isFirstUser ? 'admin' : 'user';
    const info = db
      .prepare('INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(check.cleanUser, cleanDisplay, passwordHash, role);

    const userId = Number(info.lastInsertRowid);
    getUserDealbreakers(userId); // initializes default dealbreakers

    // First admin user claims any pre-imported Library.csv + pre-seeded Taste Profile Tier List
    if (isFirstUser) {
      claimAndSeedAdminLibrary(userId);
    }

    return { status: 201, userId, role, isFirstUser };
  })();

  if (txResult.error) {
    return res.status(txResult.status).json({ error: txResult.error });
  }

  createSessionCookie(res, txResult.userId, req);

  res.status(201).json({
    user: { id: txResult.userId, username: check.cleanUser, display_name: cleanDisplay, role: txResult.role },
    claimedInitialLibrary: txResult.isFirstUser,
  });
});

app.post('/api/auth/login', authRateLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUser);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  // If this admin logged in and there are unclaimed anime rows, claim them safely
  if (user.role === 'admin') {
    const unclaimed = db.prepare('SELECT COUNT(*) as c FROM anime WHERE user_id IS NULL').get().c;
    if (unclaimed > 0) claimAndSeedAdminLibrary(user.id);
  }

  createSessionCookie(res, user.id, req);
  res.json({
    user: {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
    },
  });
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.put('/api/auth/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'Current password and new password (6+ chars) are required.' });
  }
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user.id);
  // Invalidate any other sessions for this user while preserving the active session
  revokeOtherUserSessions(req, req.user.id);
  res.json({ ok: true });
});

app.get('/api/auth/users', requireAuth, requireAdmin, (_req, res) => {
  const users = db
    .prepare('SELECT id, username, display_name, role, created_at FROM users ORDER BY id ASC')
    .all();
  res.json({ users, registrationOpen: isRegistrationOpen() });
});

app.put('/api/auth/config', requireAuth, requireAdmin, (req, res) => {
  if (req.body?.registrationOpen !== undefined) {
    setAppConfig('registration_open', req.body.registrationOpen ? 'true' : 'false');
  }
  res.json({ registrationOpen: isRegistrationOpen() });
});

// ==========================================
// AUTHENTICATED ANIME COMPASS v2 ROUTES
// ==========================================

app.get('/api/discover', requireAuth, (req, res) => {
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const moodParam = req.query.mood ? String(req.query.mood) : null;
  const genreParam = req.query.genre ? String(req.query.genre) : null;
  const allMoods = getAllMoodOptions();

  if (moodParam && allMoods.some((m) => m.id === moodParam) && moodParam !== dealbreakers.active_mood) {
    updateUserDealbreakers(req.user.id, { active_mood: moodParam });
    dealbreakers.active_mood = moodParam;
  }

  const data = buildDiscoverAndQueue(allAnime, dealbreakers, moodParam || dealbreakers.active_mood, genreParam, req.user.id);
  const continueWatching = data.rankedQueue.filter((a) => a.watch_status === 'watching').slice(0, 6);
  res.json({
    mood: data.mood,
    activeGenre: data.activeGenre,
    moodOptions: allMoods,
    dropReasonChips: DROP_REASON_CHIPS,
    dealbreakers: data.dealbreakers,
    dealbreakerDefs: DEALBREAKER_DEFS,
    genreProfiles: GENRE_PROFILE_META,
    tonightsPick: data.tonightsPick,
    alternatives: data.alternatives,
    continueWatching,
    tierSummary: data.tierSummary,
    counts: data.counts,
  });
});

app.post('/api/discover/skip/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const anime = getAnimeByIdForUser(id, req.user.id);
  if (!anime) return res.status(404).json({ error: 'Anime not found' });

  db.prepare(`UPDATE anime SET skipped_at = datetime('now') WHERE id = ? AND user_id = ?`).run(
    id,
    req.user.id
  );

  // If all eligible items (in the active genre focus, if any) have now been skipped,
  // reset skips except this one so cycling never dead-ends.
  const genreParam = req.query.genre && req.query.genre !== 'all' ? String(req.query.genre) : null;
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const eligible = allAnime.filter((a) => {
    if (a.watch_status === 'completed' || a.watch_status === 'dropped' || a.tier === 'DROPPED') return false;
    const effDub = a.effective_dub_status || a.dub_status;
    if (dealbreakers.hide_no_dub && (effDub === 'sub_only' || effDub === 'unavailable')) return false;
    if (genreParam && getAnimeGenreKey(a) !== genreParam) return false;
    return true;
  });
  if (eligible.length > 1 && eligible.every((a) => Boolean(a.skipped_at))) {
    const resetIds = eligible.filter((a) => a.id !== id).map((a) => a.id);
    if (resetIds.length > 0) {
      const tx = db.transaction(() => {
        const stmt = db.prepare('UPDATE anime SET skipped_at = NULL WHERE user_id = ? AND id = ?');
        for (const rid of resetIds) stmt.run(req.user.id, rid);
      });
      tx();
    }
  }

  const refreshed = buildDiscoverAndQueue(getAllAnimeForUser(req.user.id), dealbreakers, null, genreParam, req.user.id);
  res.json({
    tonightsPick: refreshed.tonightsPick,
    alternatives: refreshed.alternatives,
  });
});

app.post('/api/discover/unskip/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE anime SET skipped_at = NULL WHERE id = ? AND user_id = ?').run(id, req.user.id);
  const genreParam = req.query.genre ? String(req.query.genre) : null;
  const refreshed = buildDiscoverAndQueue(
    getAllAnimeForUser(req.user.id),
    getUserDealbreakers(req.user.id),
    null,
    genreParam,
    req.user.id
  );
  res.json({
    tonightsPick: refreshed.tonightsPick,
    alternatives: refreshed.alternatives,
  });
});

app.post('/api/discover/reset-skips', requireAuth, (req, res) => {
  db.prepare('UPDATE anime SET skipped_at = NULL WHERE user_id = ?').run(req.user.id);
  const genreParam = req.query.genre ? String(req.query.genre) : null;
  const refreshed = buildDiscoverAndQueue(
    getAllAnimeForUser(req.user.id),
    getUserDealbreakers(req.user.id),
    null,
    genreParam,
    req.user.id
  );
  res.json({
    tonightsPick: refreshed.tonightsPick,
    alternatives: refreshed.alternatives,
  });
});

app.get('/api/watchlist', requireAuth, (req, res) => {
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const data = buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);

  const filter = String(req.query.filter || 'all');
  const search = String(req.query.search || '').trim().toLowerCase();
  const tierFilter = String(req.query.predicted_tier || 'all');
  const genreFilter = String(req.query.genre_key || 'all');

  let items = filter === 'hidden' ? data.hiddenNoDub : data.rankedQueue;
  if (genreFilter !== 'all') items = items.filter((a) => a.genre_key === genreFilter);
  if (filter === 'watching') items = items.filter((a) => a.watch_status === 'watching');
  else if (filter === 'wishlist') items = items.filter((a) => a.watch_status === 'wishlist');

  if (tierFilter !== 'all') {
    items = items.filter((a) => a.predicted_tier === tierFilter);
  }

  if (search) {
    items = items.filter(
      (a) =>
        a.title.toLowerCase().includes(search) ||
        (a.genres || []).some((g) => g.toLowerCase().includes(search)) ||
        (a.vibe_summary || '').toLowerCase().includes(search)
    );
  }

  res.json({
    items,
    counts: data.counts,
    dealbreakers: data.dealbreakers,
    genreProfiles: GENRE_PROFILE_META,
    hiddenNoDubCount: data.hiddenNoDub.length,
  });
});

app.get('/api/tiers', requireAuth, (req, res) => {
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const data = buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);
  res.json({
    tiers: TIERS,
    board: data.tierBoard,
    summary: data.tierSummary,
    genreProfiles: GENRE_PROFILE_META,
    dropReasonChips: DROP_REASON_CHIPS,
  });
});

app.put('/api/tiers/reorder', requireAuth, (req, res) => {
  const { tier, orderedIds } = req.body || {};
  if (tier !== null && tier !== '' && !TIERS.includes(tier)) {
    return res.status(400).json({ error: `Invalid tier. Allowed: ${TIERS.join(', ')}` });
  }
  if (!Array.isArray(orderedIds)) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }

  const nextTier = tier || null;
  const tx = db.transaction(() => {
    const stmt = db.prepare(`
      UPDATE anime SET
        tier = @tier,
        tier_position = @pos,
        watch_status = CASE
          WHEN @tier = 'DROPPED' THEN 'dropped'
          WHEN @tier IS NOT NULL AND watch_status IN ('wishlist', 'dropped') THEN 'completed'
          ELSE watch_status
        END,
        updated_at = datetime('now')
      WHERE id = @id AND user_id = @user_id
    `);
    orderedIds.forEach((rawId, idx) => {
      const id = Number(rawId);
      if (Number.isInteger(id)) {
        stmt.run({ id, user_id: req.user.id, tier: nextTier, pos: idx });
      }
    });
  });

  tx();
  const data = buildDiscoverAndQueue(
    getAllAnimeForUser(req.user.id),
    getUserDealbreakers(req.user.id),
    null,
    null,
    req.user.id
  );
  res.json({
    ok: true,
    board: data.tierBoard,
    summary: data.tierSummary,
  });
});

// Single-round-trip move: handles cross-tier moves, intra-tier reorders, and unranking
// in one transaction with one board rebuild (avoids double scoring / double fetch on drag drop).
app.put('/api/tiers/move', requireAuth, (req, res) => {
  const { animeId, targetTier, beforeAnimeId = null } = req.body || {};
  const id = Number(animeId);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Valid animeId is required.' });
  }
  const nextTier = targetTier === '' || targetTier === undefined ? null : targetTier;
  if (nextTier !== null && !TIERS.includes(nextTier)) {
    return res.status(400).json({ error: `Invalid tier. Allowed: ${TIERS.join(', ')}` });
  }

  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });

  const tx = db.transaction(() => {
    if (nextTier === null) {
      db.prepare(`
        UPDATE anime SET tier = NULL, tier_position = NULL, updated_at = datetime('now')
        WHERE id = @id AND user_id = @user_id
      `).run({ id, user_id: req.user.id });
    } else {
      const rows = db
        .prepare(
          'SELECT id FROM anime WHERE user_id = ? AND tier = ? AND id != ? ORDER BY COALESCE(tier_position, 0) ASC, title COLLATE NOCASE ASC'
        )
        .all(req.user.id, nextTier, id)
        .map((r) => r.id);
      const before = Number(beforeAnimeId);
      const insertAt = Number.isInteger(before) ? rows.indexOf(before) : -1;
      if (insertAt >= 0) rows.splice(insertAt, 0, id);
      else rows.push(id);

      const stmt = db.prepare(`
        UPDATE anime SET
          tier = @tier,
          tier_position = @pos,
          watch_status = CASE
            WHEN @tier = 'DROPPED' THEN 'dropped'
            WHEN @tier IS NOT NULL AND watch_status IN ('wishlist', 'dropped') THEN 'completed'
            ELSE watch_status
          END,
          updated_at = datetime('now')
        WHERE id = @id AND user_id = @user_id
      `);
      rows.forEach((rowId, idx) => {
        stmt.run({ id: rowId, user_id: req.user.id, tier: nextTier, pos: idx });
      });
    }

    // Keep source tier positions contiguous after a cross-tier move
    if (existing.tier && existing.tier !== nextTier) {
      const prevRows = db
        .prepare(
          'SELECT id FROM anime WHERE user_id = ? AND tier = ? ORDER BY COALESCE(tier_position, 0) ASC, title COLLATE NOCASE ASC'
        )
        .all(req.user.id, existing.tier)
        .map((r) => r.id);
      const compact = db.prepare(`UPDATE anime SET tier_position = @pos WHERE id = @id AND user_id = @user_id`);
      prevRows.forEach((rowId, idx) => compact.run({ id: rowId, user_id: req.user.id, pos: idx }));
    }
  });
  tx();

  const data = buildDiscoverAndQueue(getAllAnimeForUser(req.user.id), getUserDealbreakers(req.user.id), null, null, req.user.id);
  res.json({ ok: true, board: data.tierBoard, summary: data.tierSummary });
});

app.post('/api/tiers/compare', requireAuth, (req, res) => {
  const { winnerId, loserId, tier } = req.body || {};
  const wId = Number(winnerId);
  const lId = Number(loserId);
  if (!wId || !lId || wId === lId) {
    return res.status(400).json({ error: 'Valid distinct winnerId and loserId are required.' });
  }
  const winner = getAnimeByIdForUser(wId, req.user.id);
  const loser = getAnimeByIdForUser(lId, req.user.id);
  if (!winner || !loser) return res.status(404).json({ error: 'Anime not found.' });

  const targetTier = tier && TIERS.includes(tier) ? tier : winner.tier || loser.tier || 'S';
  const rows = db
    .prepare(
      'SELECT id FROM anime WHERE user_id = ? AND tier = ? ORDER BY COALESCE(tier_position, 0) ASC, title COLLATE NOCASE ASC'
    )
    .all(req.user.id, targetTier)
    .map((r) => r.id);

  const filtered = rows.filter((id) => id !== wId && id !== lId);
  const loserIdx = rows.indexOf(lId);
  const insertAt = loserIdx >= 0 ? Math.min(filtered.length, loserIdx) : 0;
  filtered.splice(insertAt, 0, wId, lId);

  const tx = db.transaction(() => {
    const stmt = db.prepare(`UPDATE anime SET tier = ?, tier_position = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`);
    filtered.forEach((id, idx) => stmt.run(targetTier, idx, id, req.user.id));
  });
  tx();

  const data = buildDiscoverAndQueue(
    getAllAnimeForUser(req.user.id),
    getUserDealbreakers(req.user.id),
    null,
    null,
    req.user.id
  );
  res.json({ ok: true, board: data.tierBoard, summary: data.tierSummary });
});

app.put('/api/anime/:id/tier', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });

  const { tier, tier_position, watch_status, personal_notes, drop_reasons, liked_summary, disliked_summary } = req.body || {};
  if (tier !== null && tier !== '' && !TIERS.includes(tier)) {
    return res.status(400).json({ error: `Invalid tier. Allowed: ${TIERS.join(', ')}` });
  }

  const nextTier = tier || null;
  let nextStatus = watch_status || existing.watch_status;
  if (!watch_status) {
    if (nextTier === 'DROPPED') nextStatus = 'dropped';
    else if (nextTier && (nextStatus === 'wishlist' || nextStatus === 'dropped')) nextStatus = 'completed';
  }

  db.prepare(`
    UPDATE anime SET
      tier = @tier,
      tier_position = COALESCE(@tier_position, tier_position),
      watch_status = @watch_status,
      personal_notes = COALESCE(@personal_notes, personal_notes),
      drop_reasons = COALESCE(@drop_reasons, drop_reasons),
      liked_summary = COALESCE(@liked_summary, liked_summary),
      disliked_summary = COALESCE(@disliked_summary, disliked_summary),
      updated_at = datetime('now')
    WHERE id = @id AND user_id = @user_id
  `).run({
    id,
    user_id: req.user.id,
    tier: nextTier,
    tier_position: Number.isInteger(tier_position) ? tier_position : null,
    watch_status: nextStatus,
    personal_notes: personal_notes !== undefined ? String(personal_notes) : null,
    drop_reasons: Array.isArray(drop_reasons) ? JSON.stringify(drop_reasons) : null,
    liked_summary: liked_summary !== undefined ? String(liked_summary) : null,
    disliked_summary: disliked_summary !== undefined ? String(disliked_summary) : null,
  });

  const updated = getAnimeByIdForUser(id, req.user.id);
  const textChanged =
    (updated.liked_summary || '') !== (existing.liked_summary || '') ||
    (updated.disliked_summary || '') !== (existing.disliked_summary || '') ||
    (updated.personal_notes || '') !== (existing.personal_notes || '');
  if (textChanged) {
    await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
  }
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const model = buildTierAnchorModel(allAnime, req.user.id);
  res.json(scoreCandidateWithTierAnchors(updated, model, dealbreakers));
});

app.post('/api/anime/:id/drop', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });

  const { reasons = [], dropped_at_episode = null, note = '' } = req.body || {};
  const validReasonIds = new Set(DROP_REASON_CHIPS.map((c) => c.id));
  const cleanReasons = Array.isArray(reasons) ? reasons.filter((r) => validReasonIds.has(r)) : [];

  const mergedNotes = note
    ? existing.personal_notes
      ? `${existing.personal_notes}\n[Dropped]: ${note}`
      : `[Dropped]: ${note}`
    : existing.personal_notes;

  db.prepare(`
    UPDATE anime SET
      watch_status = 'dropped',
      tier = 'DROPPED',
      drop_reasons = @drop_reasons,
      dropped_at_episode = @dropped_at_episode,
      episodes_watched = MAX(episodes_watched, COALESCE(@dropped_at_episode, 0)),
      personal_notes = @personal_notes,
      skipped_at = NULL,
      updated_at = datetime('now')
    WHERE id = @id AND user_id = @user_id
  `).run({
    id,
    user_id: req.user.id,
    drop_reasons: JSON.stringify(cleanReasons),
    dropped_at_episode: dropped_at_episode ? Number(dropped_at_episode) : null,
    personal_notes: mergedNotes,
  });

  if (note && String(note).trim()) {
    const updated = getAnimeByIdForUser(id, req.user.id);
    await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
  }

  // Immediately re-rank with the new Dropped anchor, user signals & active genre focus
  const genreParam = req.query.genre ? String(req.query.genre) : null;
  const refreshed = buildDiscoverAndQueue(
    getAllAnimeForUser(req.user.id),
    getUserDealbreakers(req.user.id),
    null,
    genreParam,
    req.user.id
  );
  res.json({
    dropped: true,
    id,
    reasons: cleanReasons,
    tonightsPick: refreshed.tonightsPick,
    alternatives: refreshed.alternatives,
  });
});

app.get('/api/anime/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const anime = getAnimeByIdForUser(id, req.user.id);
  if (!anime) return res.status(404).json({ error: 'Anime not found' });

  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const signalContext = getSignalContext(req.user.id);
  const model = buildTierAnchorModel(allAnime, signalContext);
  const scored = scoreCandidateWithTierAnchors(anime, model, dealbreakers, dealbreakers.active_mood);
  const episodes = getEpisodeProgress(id);
  const prediction = buildLivePrediction(anime, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood, {
    signalContext,
    model,
    scored,
    episodes,
  });

  res.json({ ...scored, episodes, prediction });
});

app.post('/api/anime', requireAuth, (req, res) => {
  const body = req.body || {};
  const title = String(body.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Title is required' });

  const dup = db
    .prepare(`
      SELECT id, title FROM anime
      WHERE user_id = @user_id
        AND (
          (anilist_id IS NOT NULL AND anilist_id = @anilist_id)
          OR (mal_id IS NOT NULL AND mal_id = @mal_id)
          OR lower(title) = lower(@title)
        )
      LIMIT 1
    `)
    .get({
      user_id: req.user.id,
      anilist_id: body.anilist_id || null,
      mal_id: body.mal_id || null,
      title,
    });

  if (dup) {
    return res.status(409).json({
      error: `"${dup.title}" is already in your library.`,
      existingId: dup.id,
    });
  }

  const tier = body.tier && TIERS.includes(body.tier) ? body.tier : null;
  const watchStatus =
    body.watch_status || (tier === 'DROPPED' ? 'dropped' : tier ? 'completed' : 'wishlist');

  const result = db
    .prepare(`
      INSERT INTO anime (
        user_id, title, alt_titles, format, watch_status, tier, airing_status,
        release_year, release_date, episodes_watched, episodes_total,
        seasons_count, current_season, runtime_min, genres, tags,
        synopsis, poster_url, banner_url, personal_rating, personal_notes,
        dub_status, dub_source, original_language, mal_id, anilist_id,
        mal_score, anilist_score, imdb_score, external_links,
        is_enriched, date_added
      ) VALUES (
        @user_id, @title, @alt_titles, @format, @watch_status, @tier, @airing_status,
        @release_year, @release_date, @episodes_watched, @episodes_total,
        @seasons_count, @current_season, @runtime_min, @genres, @tags,
        @synopsis, @poster_url, @banner_url, @personal_rating, @personal_notes,
        @dub_status, @dub_source, @original_language, @mal_id, @anilist_id,
        @mal_score, @anilist_score, @imdb_score, @external_links,
        @is_enriched, datetime('now')
      )
    `)
    .run({
      user_id: req.user.id,
      title,
      alt_titles: JSON.stringify(body.alt_titles || []),
      format: body.format || 'TV',
      watch_status: watchStatus,
      tier,
      airing_status: body.airing_status || 'UNKNOWN',
      release_year: body.release_year || null,
      release_date: body.release_date || null,
      episodes_watched: Number(body.episodes_watched) || 0,
      episodes_total: body.episodes_total ? Number(body.episodes_total) : null,
      seasons_count: body.seasons_count ? Number(body.seasons_count) : null,
      current_season: Number(body.current_season) || 1,
      runtime_min: body.runtime_min ? Number(body.runtime_min) : null,
      genres: JSON.stringify(body.genres || []),
      tags: JSON.stringify(body.tags || []),
      synopsis: body.synopsis || '',
      poster_url: body.poster_url || null,
      banner_url: body.banner_url || null,
      personal_rating: body.personal_rating ? Number(body.personal_rating) : null,
      personal_notes: body.personal_notes || '',
      dub_status: body.dub_status || 'unknown',
      dub_source: body.dub_source || '',
      original_language: body.original_language || 'Japanese',
      mal_id: body.mal_id || null,
      anilist_id: body.anilist_id || null,
      mal_score: body.mal_score ?? null,
      anilist_score: body.anilist_score ?? null,
      imdb_score: body.imdb_score ?? null,
      external_links: JSON.stringify(body.external_links || {}),
      is_enriched: body.anilist_id ? 1 : 0,
    });

  const created = getAnimeByIdForUser(Number(result.lastInsertRowid), req.user.id);
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const scored = scoreCandidateWithTierAnchors(created, buildTierAnchorModel(allAnime, req.user.id), dealbreakers);
  res.status(201).json(scored);
});

app.patch('/api/anime/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });

  const b = req.body || {};
  const allowedStatus = ['wishlist', 'watching', 'completed', 'dropped', 'on_hold'];
  const watchStatus =
    b.watch_status && allowedStatus.includes(b.watch_status)
      ? b.watch_status
      : existing.watch_status;

  let episodesWatched =
    b.episodes_watched !== undefined ? Math.max(0, Number(b.episodes_watched)) : existing.episodes_watched;
  const episodesTotal =
    b.episodes_total !== undefined
      ? b.episodes_total
        ? Number(b.episodes_total)
        : null
      : existing.episodes_total;

  if (watchStatus === 'completed' && episodesTotal && episodesWatched < episodesTotal) {
    episodesWatched = episodesTotal;
  }

  let nextTier = existing.tier;
  if (b.tier !== undefined) {
    nextTier = b.tier && TIERS.includes(b.tier) ? b.tier : null;
  } else if (watchStatus === 'wishlist' && existing.tier === 'DROPPED') {
    nextTier = null;
  }

  db.prepare(`
    UPDATE anime SET
      watch_status = @watch_status,
      tier = @tier,
      episodes_watched = @episodes_watched,
      episodes_total = @episodes_total,
      current_season = @current_season,
      personal_notes = @personal_notes,
      liked_summary = @liked_summary,
      disliked_summary = @disliked_summary,
      dub_status = @dub_status,
      dub_source = @dub_source,
      drop_reasons = @drop_reasons,
      dropped_at_episode = @dropped_at_episode,
      skipped_at = CASE WHEN @watch_status = 'watching' THEN NULL ELSE skipped_at END,
      updated_at = datetime('now')
    WHERE id = @id AND user_id = @user_id
  `).run({
    id,
    user_id: req.user.id,
    watch_status: watchStatus,
    tier: nextTier,
    episodes_watched: episodesWatched,
    episodes_total: episodesTotal,
    current_season: b.current_season !== undefined ? Number(b.current_season) || 1 : existing.current_season,
    personal_notes: b.personal_notes !== undefined ? String(b.personal_notes) : existing.personal_notes,
    liked_summary: b.liked_summary !== undefined ? String(b.liked_summary) : (existing.liked_summary || ''),
    disliked_summary: b.disliked_summary !== undefined ? String(b.disliked_summary) : (existing.disliked_summary || ''),
    dub_status: b.dub_status !== undefined ? b.dub_status : existing.dub_status,
    dub_source: b.dub_source !== undefined ? b.dub_source : existing.dub_source,
    drop_reasons:
      b.drop_reasons !== undefined
        ? JSON.stringify(Array.isArray(b.drop_reasons) ? b.drop_reasons : [])
        : JSON.stringify(existing.drop_reasons || []),
    dropped_at_episode:
      b.dropped_at_episode !== undefined
        ? b.dropped_at_episode === null
          ? null
          : Number(b.dropped_at_episode)
        : existing.dropped_at_episode ?? null,
  });

  const updated = getAnimeByIdForUser(id, req.user.id);
  if (episodesWatched > existing.episodes_watched && existing.plex_rating_key) {
    scrobblePlexProgress(existing, episodesWatched).catch(() => {});
  }

  // Only re-extract note signals (and trigger optional LLM refinement) when notes actually changed.
  const textChanged =
    (updated.liked_summary || '') !== (existing.liked_summary || '') ||
    (updated.disliked_summary || '') !== (existing.disliked_summary || '') ||
    (updated.personal_notes || '') !== (existing.personal_notes || '');
  if (textChanged) {
    await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
    const settings = getIntegrationSettings();
    if (settings.llm_base_url && settings.llm_model) {
      analyzeAnimeSignals(req.user.id, updated, { allowLlm: true }).catch(() => {});
    }
  }

  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  res.json(scoreCandidateWithTierAnchors(updated, buildTierAnchorModel(allAnime, req.user.id), dealbreakers));
});

app.delete('/api/anime/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });
  db.prepare('DELETE FROM anime WHERE id = ? AND user_id = ?').run(id, req.user.id);
  res.json({ deleted: true, id });
});

app.get('/api/dealbreakers', requireAuth, (req, res) => {
  res.json({
    settings: getUserDealbreakers(req.user.id),
    defs: DEALBREAKER_DEFS,
    genreProfiles: GENRE_PROFILE_META,
  });
});

app.put('/api/dealbreakers', requireAuth, (req, res) => {
  const updated = updateUserDealbreakers(req.user.id, req.body || {});
  res.json(updated);
});

app.get('/api/search/external', requireAuth, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ results: [] });
    const results = await searchExternalAnime(q, 10);

    const existingRows = db
      .prepare('SELECT id, title, anilist_id, mal_id FROM anime WHERE user_id = ?')
      .all(req.user.id);
    const anilistSet = new Set(existingRows.map((r) => r.anilist_id).filter(Boolean));
    const malSet = new Set(existingRows.map((r) => r.mal_id).filter(Boolean));
    const titleSet = new Set(existingRows.map((r) => r.title.toLowerCase()));

    const allAnime = getAllAnimeForUser(req.user.id);
    const dealbreakers = getUserDealbreakers(req.user.id);
    const model = buildTierAnchorModel(allAnime, req.user.id);

    const enrichedResults = results.map((r) => {
      const quickScore = scoreCandidateWithTierAnchors(
        { ...r, dub_status: 'unknown', tags: [] },
        model,
        dealbreakers
      );
      return {
        ...r,
        already_in_library:
          (r.anilist_id && anilistSet.has(r.anilist_id)) ||
          (r.mal_id && malSet.has(r.mal_id)) ||
          titleSet.has(r.title.toLowerCase()),
        quick_predicted_tier: quickScore.predicted_tier,
      };
    });

    res.json({ results: enrichedResults });
  } catch (err) {
    res.status(502).json({ error: `External anime search failed: ${err.message}` });
  }
});

app.get('/api/search/external/:anilistId', requireAuth, async (req, res) => {
  try {
    const details = await fetchExternalAnimeDetailsById(req.params.anilistId);
    if (!details) return res.status(404).json({ error: 'Anime not found on AniList' });

    // Score preview live against user's Tier List anchors BEFORE adding!
    const allAnime = getAllAnimeForUser(req.user.id);
    const dealbreakers = getUserDealbreakers(req.user.id);
    const model = buildTierAnchorModel(allAnime, req.user.id);
    const prediction = scoreCandidateWithTierAnchors(details, model, dealbreakers);

    res.json(prediction);
  } catch (err) {
    res.status(502).json({ error: `Failed to retrieve anime details: ${err.message}` });
  }
});

app.post('/api/enrich', requireAuth, async (req, res) => {
  const limit = Math.min(60, Number(req.body?.limit) || 50);
  const targets = db
    .prepare('SELECT * FROM anime WHERE user_id = ? AND is_enriched = 0 LIMIT ?')
    .all(req.user.id, limit);

  let enriched = 0;
  let failed = 0;
  for (const row of targets) {
    try {
      const ext = await fetchExternalAnimeDetailsByTitle(row.title);
      if (!ext) {
        failed += 1;
        db.prepare('UPDATE anime SET is_enriched = 1 WHERE id = ?').run(row.id);
        continue;
      }
      const mergedLinks = { ...safeJsonParse(row.external_links, {}), ...(ext.external_links || {}) };
      db.prepare(`
        UPDATE anime SET
          alt_titles = @alt_titles,
          format = CASE WHEN format = 'UNKNOWN' OR format IS NULL THEN @format ELSE format END,
          airing_status = @airing_status,
          release_year = COALESCE(release_year, @release_year),
          episodes_total = COALESCE(episodes_total, @episodes_total),
          seasons_count = COALESCE(seasons_count, @seasons_count),
          runtime_min = COALESCE(runtime_min, @runtime_min),
          genres = CASE WHEN @genres_len > 0 THEN @genres ELSE genres END,
          tags = @tags,
          synopsis = CASE WHEN synopsis IS NULL OR synopsis = '' THEN @synopsis ELSE synopsis END,
          poster_url = COALESCE(poster_url, @poster_url),
          banner_url = COALESCE(banner_url, @banner_url),
          dub_status = CASE WHEN dub_status = 'unknown' THEN @dub_status ELSE dub_status END,
          dub_source = CASE WHEN dub_source = '' OR dub_source IS NULL THEN @dub_source ELSE dub_source END,
          anilist_id = COALESCE(anilist_id, @anilist_id),
          mal_id = COALESCE(mal_id, @mal_id),
          anilist_score = COALESCE(anilist_score, @anilist_score),
          mal_score = COALESCE(mal_score, @mal_score),
          external_links = @external_links,
          is_enriched = 1,
          updated_at = datetime('now')
        WHERE id = @id
      `).run({
        id: row.id,
        alt_titles: JSON.stringify(ext.alt_titles || []),
        format: ext.format || 'TV',
        airing_status: ext.airing_status || 'UNKNOWN',
        release_year: ext.release_year,
        episodes_total: ext.episodes_total,
        seasons_count: ext.seasons_count,
        runtime_min: ext.runtime_min,
        genres_len: (ext.genres || []).length,
        genres: JSON.stringify(ext.genres || []),
        tags: JSON.stringify(ext.tags || []),
        synopsis: ext.synopsis || '',
        poster_url: ext.poster_url,
        banner_url: ext.banner_url,
        dub_status: ext.dub_status || 'unknown',
        dub_source: ext.dub_source || '',
        anilist_id: ext.anilist_id,
        mal_id: ext.mal_id,
        anilist_score: ext.anilist_score,
        mal_score: ext.mal_score,
        external_links: JSON.stringify(mergedLinks),
      });
      enriched += 1;
    } catch {
      failed += 1;
    }
  }

  const remaining = db
    .prepare('SELECT COUNT(*) as c FROM anime WHERE user_id = ? AND is_enriched = 0')
    .get(req.user.id).c;
  res.json({ enriched, failed, remaining });
});

app.post('/api/import/csv', requireAuth, upload.single('file'), (req, res) => {
  try {
    let summary;
    if (req.file) {
      summary = importLibraryCsvContent(req.file.buffer.toString('utf-8'), req.file.originalname, req.user.id);
    } else if (req.body?.csvContent) {
      summary = importLibraryCsvContent(req.body.csvContent, req.body.filename || 'uploaded.csv', req.user.id);
    } else if (fs.existsSync(DEFAULT_CSV_PATH)) {
      summary = importLibraryCsvFile(DEFAULT_CSV_PATH, req.user.id);
    } else {
      return res.status(400).json({ error: 'No CSV file provided.' });
    }
    res.json({ success: true, summary });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/export/preferences', requireAuth, (req, res) => {
  const format = String(req.query.format || 'md').toLowerCase();
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const data = buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);
  const signalContext = getSignalContext(req.user.id);
  data.signalContext = signalContext;
  for (const a of data.scoredAll || []) {
    a.episode_ratings = signalContext.episodesByAnime.get(a.id) || [];
    a.note_signals = (signalContext.byAnime.get(a.id) || []).map((s) => ({
      signal_key: s.signal_key,
      label: s.label,
      direction: s.direction,
      source: s.source,
      source_field: s.source_field,
      dismissed: Boolean(s.dismissed),
    }));
  }
  const slug = req.user.username.replace(/[^a-z0-9_-]/gi, '');

  if (format === 'md' || format === 'markdown') {
    const md = buildTasteMarkdown(req.user, data);
    if (req.query.raw === '1') {
      return res.json({ format: 'md', content: md });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="anime-taste-profile-${slug}.md"`);
    return res.send(md);
  }

  const records = buildMlDatasetRecords(data.scoredAll);
  if (format === 'jsonl') {
    const jsonl = records.map((r) => JSON.stringify(r)).join('\n');
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="anime-taste-dataset-${slug}.jsonl"`);
    return res.send(jsonl);
  }

  if (format === 'csv') {
    const csv = buildPreferencesCsv(records);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="anime-taste-preferences-${slug}.csv"`);
    return res.send(csv);
  }

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="anime-taste-dataset-${slug}.json"`);
  return res.json({
    schemaVersion: '2.1',
    exportedAt: new Date().toISOString(),
    user: req.user.username,
    dealbreakers,
    idealDimsByGenre: data.tierSummary.idealDimsByGenre,
    dropReasonCounts: data.tierSummary.dropReasonCounts,
    episodeRatings: [...signalContext.episodesByAnime.entries()].map(([animeId, rows]) => ({ animeId, rows })),
    noteSignals: [...signalContext.byAnime.entries()].map(([animeId, rows]) => ({ animeId, rows })),
    phraseCalibration: signalContext.calibration,
    textDealbreakers: data.tierSummary.signalSummary?.textDealbreakers || {},
    records,
  });
});

// Safe CORS-friendly image proxy for client-side Tier List PNG export
const ALLOWED_IMAGE_HOSTS = new Set([
  'image.tmdb.org',
  's4.anilist.co',
  'cdn.myanimelist.net',
  'm.media-amazon.com',
  'img1.ak.crunchyroll.com',
]);
const imageMemCache = new Map();

const IMAGE_PROXY_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_PROXY_CACHE_LIMIT = 120;

app.get('/api/image-proxy', requireAuth, async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  if (!rawUrl) return res.status(400).send('Missing url');
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).send('Invalid url');
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return res.status(403).send('Host not allowed');
  }

  if (imageMemCache.has(rawUrl)) {
    const cached = imageMemCache.get(rawUrl);
    // Refresh LRU position
    imageMemCache.delete(rawUrl);
    imageMemCache.set(rawUrl, cached);
    res.setHeader('Content-Type', cached.type);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(cached.buf);
  }

  try {
    const upstream = await fetch(rawUrl, {
      headers: { 'User-Agent': 'MoonlitAnime/3.3' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) return res.status(502).send('Upstream error');
    const contentType = String(upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(415).send('Upstream response is not an image');
    }
    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > IMAGE_PROXY_MAX_BYTES) {
      return res.status(413).send('Image too large');
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > IMAGE_PROXY_MAX_BYTES) {
      return res.status(413).send('Image too large');
    }
    if (imageMemCache.size >= IMAGE_PROXY_CACHE_LIMIT) {
      const oldestKey = imageMemCache.keys().next().value;
      if (oldestKey !== undefined) imageMemCache.delete(oldestKey);
    }
    imageMemCache.set(rawUrl, { type: contentType, buf });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(buf);
  } catch {
    return res.status(502).send('Proxy fetch failed');
  }
});

app.get('/api/export/json', requireAuth, (req, res) => {
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const data = buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="moonlit-anime-${req.user.username}.json"`);
  res.json({
    exportedAt: new Date().toISOString(),
    user: req.user.username,
    dealbreakers,
    tierSummary: data.tierSummary,
    anime: data.scoredAll.map((a) => ({ ...a, watch_sessions: listSessions(a.id) })),
  });
});

// =============================================================================
// V3: PLEX, SONARR/RADARR, WEEKLY DISCOVERY, EP 1-3 GATE, DUB OVERRIDE, CALENDAR
// =============================================================================

app.get('/api/integrations/settings', requireAuth, (req, res) => {
  const masked = getIntegrationSettingsMasked();
  const isAdmin = req.user.role === 'admin';
  const calToken = getOrCreateCalendarToken(req.user.id);
  res.json({
    settings: isAdmin ? masked : {},
    logs: isAdmin ? getSyncLogs(15) : [],
    calendarToken: calToken,
    isAdmin,
    plexConfigured: Boolean(masked.plex_url && masked.plex_token_configured && masked.plex_library_section_id),
    sonarrConfigured: Boolean(masked.sonarr_url && masked.sonarr_api_key_configured),
    radarrConfigured: Boolean(masked.radarr_url && masked.radarr_api_key_configured),
  });
});

app.put('/api/integrations/settings', requireAdmin, (req, res) => {
  const allowed = [
    'plex_url',
    'plex_token',
    'plex_library_section_id',
    'plex_machine_id',
    'plex_poll_interval_min',
    'plex_client_base_url',
    'sonarr_url',
    'sonarr_api_key',
    'sonarr_root_folder',
    'sonarr_quality_profile_id',
    'radarr_url',
    'radarr_api_key',
    'radarr_root_folder',
    'radarr_quality_profile_id',
    'ntfy_url',
    'ntfy_token',
    'discord_webhook_url',
    'notify_on_sequel_airing',
    'notify_on_weekly_discovery',
    'notify_on_plex_available',
    'llm_provider',
    'llm_base_url',
    'llm_model',
    'llm_api_key',
    'llm_timeout_ms',
  ];
  const patch = {};
  for (const k of allowed) {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, k)) {
      patch[k] = req.body[k];
    }
  }
  try {
    const settings = saveIntegrationSettings(patch);
    restartPlexPolling();
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/integrations/llm/test', requireAdmin, async (req, res) => {
  try {
    const saved = getIntegrationSettings();
    const settings = {
      llm_provider: req.body?.provider ?? saved.llm_provider,
      llm_base_url: req.body?.base_url || saved.llm_base_url,
      llm_model: req.body?.model || saved.llm_model,
      llm_api_key: req.body?.api_key || saved.llm_api_key,
      llm_timeout_ms: req.body?.timeout_ms || saved.llm_timeout_ms || 2500,
    };
    if (!settings.llm_base_url || !settings.llm_model) {
      return res.status(400).json({ ok: false, error: 'Set a base URL and model name first.' });
    }
    const started = Date.now();
    const result = await callLlmForSignals(
      {
        title: 'Connection Test',
        liked_summary: 'Great chemistry and snappy pacing',
        disliked_summary: '',
        personal_notes: '',
      },
      settings,
      []
    );
    res.json({
      ok: Array.isArray(result),
      signalCount: Array.isArray(result) ? result.length : 0,
      latencyMs: Date.now() - started,
      error: Array.isArray(result) ? null : 'Model did not return a valid signal JSON response',
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/integrations/plex/test', requireAdmin, async (req, res) => {
  try {
    const saved = getIntegrationSettings();
    const url = req.body?.url || saved.plex_url;
    const token = req.body?.token || saved.plex_token;
    const result = await testPlexConnection({ url, token });
    if (result.machineId) {
      saveIntegrationSettings({ plex_machine_id: result.machineId });
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/integrations/plex/sync', requireAuth, async (req, res) => {
  try {
    const result = await syncPlexForUser(req.user.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/api/integrations/plex/unimported', requireAuth, async (req, res) => {
  try {
    const items = await getUnimportedPlexItems(req.user.id);
    res.json({ items });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/integrations/plex/import', requireAuth, async (req, res) => {
  try {
    const ratingKeys = Array.isArray(req.body?.ratingKeys) ? req.body.ratingKeys : [];
    if (!ratingKeys.length) return res.status(400).json({ error: 'Select at least one anime to import.' });
    const result = await importPlexItems(req.user.id, ratingKeys);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/integrations/arr/test', requireAdmin, async (req, res) => {
  try {
    const type = req.body?.type === 'radarr' ? 'radarr' : 'sonarr';
    const saved = getIntegrationSettings();
    const url = req.body?.url || saved[`${type}_url`];
    const apiKey = req.body?.apiKey || saved[`${type}_api_key`];
    const result = await testArrConnection({ type, url, apiKey });
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/anime/:id/request', requireAuth, async (req, res) => {
  try {
    const anime = getAnimeByIdForUser(Number(req.params.id), req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });
    const result = await requestAnimeViaArr(anime);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/anime/:id/plex-link', requireAuth, (req, res) => {
  const anime = getAnimeByIdForUser(Number(req.params.id), req.user.id);
  if (!anime) return res.status(404).json({ error: 'Anime not found' });
  const link = buildPlexDeepLink(anime, getIntegrationSettings());
  res.json({ link });
});

app.put('/api/anime/:id/dub-override', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });
  const raw = req.body?.dub_override ?? null;
  if (raw !== null && raw !== 'DUB' && raw !== 'SUB') {
    return res.status(400).json({ error: 'dub_override must be DUB, SUB, or null' });
  }
  db.prepare(`
    UPDATE anime SET
      dub_override = ?,
      dub_confidence = CASE WHEN ? IS NOT NULL THEN 'CONFIRMED' ELSE dub_confidence END,
      updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(raw, raw, id, req.user.id);
  const updated = getAnimeByIdForUser(id, req.user.id);
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const scored = scoreCandidateWithTierAnchors(updated, buildTierAnchorModel(allAnime, req.user.id), dealbreakers, dealbreakers.active_mood);
  res.json({ ok: true, anime: scored });
});

app.post('/api/anime/:id/ep-feedback', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });
  const val = req.body?.feedback ?? null;
  if (val !== null && val !== 'UP' && val !== 'DOWN') {
    return res.status(400).json({ error: 'feedback must be UP, DOWN, or null' });
  }
  db.prepare(`
    UPDATE anime SET
      ep_feedback = ?,
      ep_feedback_at = CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE NULL END,
      updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(val, val, id, req.user.id);
  const updated = getAnimeByIdForUser(id, req.user.id);
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const scored = scoreCandidateWithTierAnchors(updated, buildTierAnchorModel(allAnime, req.user.id), dealbreakers, dealbreakers.active_mood);
  res.json({ ok: true, anime: scored });
});

app.post('/api/anime/:id/dismiss-airing-banner', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE anime SET airing_banner_dismissed = 1 WHERE id = ? AND user_id = ?`).run(id, req.user.id);
  res.json({ ok: true });
});

// === v3.2: Per-episode 1–10 ratings, live prediction, note signals & calibration ===

// Rewatch sessions (ownership is checked through the show)
function ownedAnime(req, res) {
  const anime = getAnimeByIdForUser(Number(req.params.id), req.user.id);
  if (!anime) res.status(404).json({ error: 'Anime not found' });
  return anime;
}

app.get('/api/anime/:id/sessions', requireAuth, (req, res) => {
  const anime = ownedAnime(req, res);
  if (anime) res.json({ sessions: listSessions(anime.id) });
});

app.post('/api/anime/:id/sessions', requireAuth, (req, res) => {
  const anime = ownedAnime(req, res);
  if (anime) res.json({ session: startRewatch(anime) });
});

app.patch('/api/anime/:id/sessions/:sessionId', requireAuth, (req, res) => {
  const anime = ownedAnime(req, res);
  if (!anime) return;
  try {
    const session = updateSession(anime.id, Number(req.params.sessionId), req.body || {});
    if (!session) return res.status(404).json({ error: 'Session not found' });
    res.json({ session });
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/anime/:id/episode-rating', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });

  const season = Math.max(1, Math.round(Number(req.body?.season_number) || Number(existing.current_season) || 1));
  const episodeNumber = Math.round(Number(req.body?.episode_number) || 0);
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    return res.status(400).json({ error: 'episode_number must be a positive integer' });
  }
  const rawRating = req.body?.rating;
  let rating = null;
  if (rawRating !== null && rawRating !== undefined && rawRating !== '') {
    rating = Number(rawRating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 10) {
      return res.status(400).json({ error: 'rating must be between 1 and 10 (or null to clear)' });
    }
    rating = Math.round(rating);
  }

  upsertEpisodeRating(req.user.id, id, season, episodeNumber, rating);

  // Rating marks the episode watched and auto-advances progress to that episode
  // (episodes_watched is the count/last watched episode, so Up Next = episodes_watched + 1).
  const nextWatched = rating === null
    ? existing.episodes_watched
    : Math.min(existing.episodes_total || Infinity, Math.max(existing.episodes_watched, episodeNumber));
  if (rating !== null) {
    db.prepare(`
      UPDATE anime SET
        episodes_watched = @episodes_watched,
        current_season = @current_season,
        watch_status = CASE WHEN watch_status = 'wishlist' THEN 'watching' ELSE watch_status END,
        updated_at = datetime('now')
      WHERE id = @id AND user_id = @user_id
    `).run({
      id,
      user_id: req.user.id,
      episodes_watched: nextWatched,
      current_season: season,
    });
  }

  const updated = getAnimeByIdForUser(id, req.user.id);
  if (nextWatched > existing.episodes_watched && existing.plex_rating_key) {
    scrobblePlexProgress(existing, nextWatched).catch(() => {});
  }

  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const signalContext = getSignalContext(req.user.id);
  const model = buildTierAnchorModel(allAnime, signalContext);
  const scored = scoreCandidateWithTierAnchors(updated, model, dealbreakers, dealbreakers.active_mood);
  const episodes = getEpisodeProgress(id);
  const prediction = buildLivePrediction(updated, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood, {
    signalContext,
    model,
    scored,
    episodes,
  });
  res.json({
    ok: true,
    anime: scored,
    episodes,
    prediction,
  });
});

app.post('/api/anime/:id/signals/dismiss', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const existing = getAnimeByIdForUser(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Anime not found' });
  const dismissed = dismissAnimeSignal(req.user.id, id, Number(req.body?.signal_id));
  if (!dismissed) return res.status(404).json({ error: 'Signal not found' });

  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  const prediction = buildLivePrediction(existing, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood);
  res.json({ ok: true, dismissed, prediction });
});

app.post('/api/signals/calibration/reset', requireAuth, (req, res) => {
  const phraseKey = req.body?.phrase_key ? String(req.body.phrase_key) : null;
  const calibration = resetSignalCalibration(req.user.id, phraseKey);
  res.json({ ok: true, calibration });
});

app.get('/api/anime/:id/prediction', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const anime = getAnimeByIdForUser(id, req.user.id);
  if (!anime) return res.status(404).json({ error: 'Anime not found' });
  const allAnime = getAllAnimeForUser(req.user.id);
  const dealbreakers = getUserDealbreakers(req.user.id);
  res.json(buildLivePrediction(anime, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood));
});

app.post('/api/signals/analyze-library', requireAuth, async (req, res) => {
  try {
    const settings = getIntegrationSettings();
    const allowLlm = Boolean(settings.llm_base_url && settings.llm_model);
    const library = getAllAnimeForUser(req.user.id);
    const targets = library.filter(
      (a) => (a.liked_summary || '').trim() || (a.disliked_summary || '').trim() || (a.personal_notes || '').trim()
    );
    let analyzed = 0;
    let llmCount = 0;
    for (const anime of targets) {
      const result = await analyzeAnimeSignals(req.user.id, anime, { allowLlm });
      analyzed += 1;
      if (result.source === 'llm') llmCount += 1;
    }
    const signalContext = getSignalContext(req.user.id);
    res.json({
      ok: true,
      analyzed,
      llmCount,
      source: allowLlm ? (llmCount > 0 ? 'llm' : 'lexicon-fallback') : 'lexicon',
      activeSignals: [...signalContext.byAnime.values()].reduce(
        (sum, rows) => sum + rows.filter((r) => !r.dismissed).length,
        0
      ),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/discovery', requireAuth, (req, res) => {
  const items = getDiscoveryCandidates(req.user.id);
  res.json({ items });
});

app.post('/api/discovery/refresh', requireAuth, async (req, res) => {
  try {
    const result = await refreshWeeklyDiscovery(req.user.id, { force: true });
    const items = getDiscoveryCandidates(req.user.id);
    res.json({ ...result, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/discovery/:id/dismiss', requireAuth, (req, res) => {
  db.prepare(`UPDATE discovery_candidates SET dismissed = 1 WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user.id
  );
  res.json({ ok: true });
});

app.post('/api/discovery/:id/add', requireAuth, async (req, res) => {
  try {
    const cand = db
      .prepare('SELECT * FROM discovery_candidates WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!cand) return res.status(404).json({ error: 'Candidate not found' });

    const existing = db
      .prepare('SELECT id FROM anime WHERE user_id = ? AND anilist_id = ?')
      .get(req.user.id, cand.anilist_id);
    if (existing) {
      db.prepare('UPDATE discovery_candidates SET dismissed = 1 WHERE id = ?').run(cand.id);
      return res.json({ ok: true, alreadyExists: true, animeId: existing.id });
    }

    const meta = await fetchExternalAnimeDetailsById(cand.anilist_id).catch(() => null);
    const ins = db.prepare(`
      INSERT INTO anime (
        user_id, title, alt_titles, format, watch_status, airing_status, release_year,
        episodes_total, genres, tags, synopsis, poster_url, banner_url,
        dub_status, dub_confidence, anilist_id, mal_id, anilist_score, mal_score,
        external_links, is_enriched, date_added
      ) VALUES (
        @user_id, @title, @alt_titles, @format, 'wishlist', @airing_status, @release_year,
        @episodes_total, @genres, @tags, @synopsis, @poster_url, @banner_url,
        @dub_status, @dub_confidence, @anilist_id, @mal_id, @anilist_score, @mal_score,
        @external_links, 1, datetime('now')
      )
    `).run({
      user_id: req.user.id,
      title: meta?.title || cand.title,
      alt_titles: JSON.stringify(meta?.alt_titles || []),
      format: meta?.format || cand.format || 'TV',
      airing_status: meta?.airing_status || 'FINISHED',
      release_year: meta?.release_year || cand.year || null,
      episodes_total: meta?.episodes_total || cand.episodes || null,
      genres: JSON.stringify(meta?.genres || safeJsonParse(cand.genres, [])),
      tags: JSON.stringify(meta?.tags || []),
      synopsis: meta?.synopsis || '',
      poster_url: meta?.poster_url || cand.cover_image || null,
      banner_url: meta?.banner_url || null,
      dub_status: meta?.dub_status || (cand.dub_confidence === 'CONFIRMED' ? 'available' : 'unknown'),
      dub_confidence: cand.dub_confidence || 'UNKNOWN',
      anilist_id: cand.anilist_id,
      mal_id: meta?.mal_id || null,
      anilist_score: meta?.anilist_score || null,
      mal_score: meta?.mal_score || null,
      external_links: JSON.stringify(meta?.external_links || {}),
    });

    db.prepare('UPDATE discovery_candidates SET dismissed = 1 WHERE id = ?').run(cand.id);
    res.json({ ok: true, animeId: Number(ins.lastInsertRowid) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calendar', requireAuth, (req, res) => {
  const items = getUpcomingCalendar(req.user.id);
  const token = getOrCreateCalendarToken(req.user.id);
  res.json({ items, calendarToken: token });
});

app.post('/api/calendar/refresh', requireAuth, async (req, res) => {
  try {
    const result = await refreshAiringSchedule(req.user.id);
    const items = getUpcomingCalendar(req.user.id);
    res.json({ ...result, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calendar/ics', (req, res) => {
  const token = String(req.query.token || '');
  const userId = findUserIdByCalendarToken(token);
  if (!userId) return res.status(401).send('Invalid calendar token');
  const ics = buildCalendarIcs(userId);
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="moonlit-anime-episodes.ics"');
  res.send(ics);
});

app.post('/api/notifications/test', requireAdmin, async (req, res) => {
  const results = await sendNotification({
    eventType: 'test',
    title: 'Moonlit Anime — Test Alert',
    body: 'Notifications are wired up! You will receive airing alerts, weekly discovery drops, and Plex arrivals here.',
  });
  res.json({ ok: true, results });
});

// Clean JSON error handler for malformed request bodies or unexpected middleware errors
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file exceeds the 20 MB limit.' });
  }
  if (req.path.startsWith('/api')) {
    console.error('[API Error]', req.method, req.path, err.message);
    return res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  }
  return next(err);
});

// Serve built React frontend in production / Docker
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  // Vite asset filenames are content-hashed, so browsers can keep them forever
  app.use('/assets', express.static(path.join(clientDist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3002;
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`Moonlit Anime v${PKG_VERSION} running on http://${HOST}:${PORT}`);
  startBackgroundScheduler();
});
