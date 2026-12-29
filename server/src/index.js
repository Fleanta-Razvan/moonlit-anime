import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db, {
  DB_DIALECT,
  initDatabase,
  getAllAnimeForUser,
  getAnimeByIdForUser,
  getUserDealbreakers,
  updateUserDealbreakers,
  isRegistrationOpen,
  getAppConfig,
  setAppConfig,
  safeJsonParse,
  getIntegrationSettings,
  getIntegrationSettingsMasked,
  saveIntegrationSettings,
  getSyncLogs,
  getOrCreateCalendarToken,
  findUserIdByCalendarToken,
  upsertEpisodeRating,
  recordRatingHistory,
  SECRET_INTEGRATION_KEYS,
} from './db.js';
import {
  validateOutboundUrl,
  createOriginGuardMiddleware,
  recoverPendingKeyRotation,
} from './security.js';
import { safeRequest } from './safeRequest.js';
import {
  hashPassword,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireAdmin,
  validateCredentials,
  MIN_PASSWORD_LENGTH,
  getAuthStatus,
  revokeOtherUserSessions,
  createAuthRateLimiter,
  hydrateUserProfile,
} from './auth.js';
import { importLibraryCsvContent, importLibraryCsvFile } from './csvImporter.js';
import {
  searchExternalAnime,
  fetchExternalAnimeDetailsById,
  fetchExternalAnimeDetailsByTitle,
} from './anilist.js';
import {
  buildDiscoverAndQueue,
  buildTierBoardFast,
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
  buildLosslessExportJson,
} from './exporters.js';
import { scrubNotes } from './scrubNotes.js';
import {
  testPlexConnection,
  syncPlexForUser,
  getUnimportedPlexItems,
  importPlexItems,
  scrobblePlexProgress,
  buildPlexDeepLink,
} from './integrations/plex.js';
import { scrobbleJellyfinProgress } from './integrations/jellyfin.js';
import { testArrConnection, requestAnimeViaArr } from './integrations/arr.js';
import { sendNotification } from './integrations/notifications.js';
import { refreshWeeklyDiscovery, getDiscoveryCandidates } from './discovery.js';
import { refreshAiringSchedule, getUpcomingCalendar, buildCalendarIcs } from './airing.js';
import { healBrokenOnboardingPosters } from './onboarding.js';
import { startBackgroundScheduler, stopBackgroundScheduler, restartMediaPolling } from './scheduler.js';
import { deleteAnimeWithUndo, restoreDeletedAnime } from './libraryTrash.js';
import { registerV5Routes } from './routes/v5Routes.js';
import { registerV6Routes } from './routes/v6Routes.js';
import { registerMediaCenterRoutes } from './routes/mediaCenterRoutes.js';
import { registerExpansionRoutes } from './routes/expansionRoutes.js';
import { initPluginRuntime } from './plugins/manager.js';
import { emitAppEvent, APP_EVENTS } from './events/bus.js';
import { invalidateAnalyticsCache } from './analytics.js';
import { getAllSubRatingsForUser } from './ratings/templates.js';
import { getAllWatchSessionsForUser } from './rewatches/sessions.js';
import { getUserTasteProfile } from './ai/tasteProfile.js';
import { buildHybridRecommendationContext, getRecommendationFeedbackForUser } from './ai/recommender.js';

const GENRE_PROFILE_META = Object.values(GENRE_PROFILES)
  .filter((p, i, arr) => arr.findIndex((x) => x.key === p.key) === i)
  .map((p) => ({ key: p.key, label: p.label, dimDefs: p.dimDefs, moods: p.moods }));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PKG_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8')).version || '6.0.0';
  } catch {
    return '6.0.0';
  }
})();
const BUILD_TIME = process.env.BUILD_TIME || new Date().toISOString();
const DEFAULT_CSV_PATH = process.env.SEED_CSV_PATH || '';

await initDatabase();
await recoverPendingKeyRotation(SECRET_INTEGRATION_KEYS).catch((err) => {
  console.error('[Security] Key rotation recovery warning:', err.message);
});

const totalAnimeRow = await db.get('SELECT COUNT(*) as c FROM anime');
if (Number(totalAnimeRow?.c || 0) === 0 && DEFAULT_CSV_PATH && fs.existsSync(DEFAULT_CSV_PATH)) {
  try {
    const summary = await importLibraryCsvFile(DEFAULT_CSV_PATH, null);
    console.log('[Startup] Staged Library.csv for initial admin account:', summary);
  } catch (err) {
    console.error('[Startup] Failed to stage Library.csv:', err.message);
  }
}

function parseTrustProxySetting(raw) {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val || val === 'false' || val === '0') return false;
  if (val === 'true') return true;
  if (/^\d+$/.test(val)) return Number(val);
  return String(raw).trim();
}

const app = express();
app.set('trust proxy', parseTrustProxySetting(process.env.TRUST_PROXY));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Security headers (CSP, clickjacking, MIME sniffing, Permissions-Policy)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: http: data: blob:; connect-src 'self' https: http:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  next();
});

const EXTRA_CORS_ORIGINS = new Set(
  String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

app.use(createOriginGuardMiddleware(EXTRA_CORS_ORIGINS));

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
app.use(express.json({ limit: '10mb' }));

const authRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 25 });

// ==========================================
// PUBLIC HEALTH & AUTH ROUTES
// ==========================================

app.get('/api/health', async (_req, res, next) => {
  try {
    const dbOk = await db.healthCheck();
    const isProd = process.env.NODE_ENV === 'production';
    if (isProd) {
      return res.json({
        status: dbOk ? 'ok' : 'degraded',
        version: PKG_VERSION,
        dialect: DB_DIALECT,
      });
    }
    const [usersRow, animeRow] = await Promise.all([
      db.get('SELECT COUNT(*) as c FROM users'),
      db.get('SELECT COUNT(*) as c FROM anime'),
    ]);
    res.json({
      status: dbOk ? 'ok' : 'degraded',
      version: PKG_VERSION,
      buildTime: BUILD_TIME,
      dialect: DB_DIALECT,
      users: Number(usersRow?.c || 0),
      anime: Number(animeRow?.c || 0),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/status', async (req, res, next) => {
  try {
    res.json(await getAuthStatus(req));
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/register', authRateLimiter, async (req, res, next) => {
  try {
    const { username, password, displayName } = req.body || {};
    const check = validateCredentials(username, password);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const cleanDisplay = String(displayName || check.cleanUser).trim().slice(0, 48) || check.cleanUser;
    const passwordHash = hashPassword(password);

    const txResult = await db.transaction(async (tx) => {
      // SQLite serializes transactions; PostgreSQL does not, so concurrent first
      // sign-ups could each see an empty table and all become administrator.
      if (tx.dialect === 'postgres') await tx.run('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
      const countRow = await tx.get('SELECT COUNT(*) as c FROM users');
      const isFirstUser = Number(countRow?.c || 0) === 0;

      if (!isFirstUser && !(await isRegistrationOpen())) {
        return {
          status: 403,
          error: 'New user registration is disabled by the homelab administrator.',
        };
      }

      const existing = await tx.get('SELECT id FROM users WHERE username = ?', check.cleanUser);
      if (existing) {
        return { status: 409, error: 'That username is already taken.' };
      }

      const role = isFirstUser ? 'admin' : 'user';
      const userId = await tx.insertReturningId(
        'INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, ?)',
        check.cleanUser,
        cleanDisplay,
        passwordHash,
        role
      );

      await tx.run(
        `INSERT INTO user_dealbreakers (user_id) VALUES (?) ON CONFLICT(user_id) DO NOTHING`,
        userId
      );

      if (isFirstUser) {
        await claimAndSeedAdminLibrary(userId);
      }

      return { status: 201, userId, role, isFirstUser };
    });

    if (txResult.error) {
      return res.status(txResult.status).json({ error: txResult.error });
    }

    await createSessionCookie(res, txResult.userId, req);
    const createdRow = await db.get('SELECT * FROM users WHERE id = ?', txResult.userId);

    res.status(201).json({
      user: hydrateUserProfile(createdRow),
      claimedInitialLibrary: txResult.isFirstUser,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', authRateLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const user = await db.get('SELECT * FROM users WHERE username = ?', cleanUser);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    if (user.role === 'admin') {
      const unclaimed = await db.get('SELECT COUNT(*) as c FROM anime WHERE user_id IS NULL');
      if (Number(unclaimed?.c || 0) > 0) await claimAndSeedAdminLibrary(user.id);
    }

    await createSessionCookie(res, user.id, req);
    res.json({ user: hydrateUserProfile(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    await clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.put('/api/auth/password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        error: `Current password and new password (${MIN_PASSWORD_LENGTH}+ chars) are required.`,
      });
    }
    const row = await db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    await db.run('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?', hashPassword(newPassword), req.user.id);
    await revokeOtherUserSessions(req, req.user.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/users', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const users = await db.all(
      'SELECT id, username, display_name, role, bio, avatar_path, avatar_updated_at, created_at FROM users ORDER BY id ASC'
    );
    res.json({
      users: users.map(hydrateUserProfile),
      registrationOpen: await isRegistrationOpen(),
      allowNonAdminArr: (await getAppConfig('allow_non_admin_arr', 'false')) === 'true',
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/auth/config', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (req.body?.registrationOpen !== undefined) {
      await setAppConfig('registration_open', req.body.registrationOpen ? 'true' : 'false');
    }
    if (req.body?.allowNonAdminArr !== undefined) {
      await setAppConfig('allow_non_admin_arr', req.body.allowNonAdminArr ? 'true' : 'false');
    }
    res.json({
      registrationOpen: await isRegistrationOpen(),
      allowNonAdminArr: (await getAppConfig('allow_non_admin_arr', 'false')) === 'true',
    });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// AUTHENTICATED DISCOVER, WATCHLIST & TIERS
// ==========================================

app.get('/api/discover', requireAuth, async (req, res, next) => {
  try {
    await healBrokenOnboardingPosters(req.user.id);
    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    const moodParam = req.query.mood ? String(req.query.mood) : null;
    const genreParam = req.query.genre ? String(req.query.genre) : null;
    const allMoods = getAllMoodOptions();

    if (moodParam && allMoods.some((m) => m.id === moodParam) && moodParam !== dealbreakers.active_mood) {
      await updateUserDealbreakers(req.user.id, { active_mood: moodParam });
      dealbreakers.active_mood = moodParam;
    }

    const data = await buildDiscoverAndQueue(
      allAnime,
      dealbreakers,
      moodParam || dealbreakers.active_mood,
      genreParam,
      req.user.id
    );

    // Priority 1: Continue Watching directly from all actively watching shows, sorted by most recently updated
    const scoredById = new Map((data.scoredAll || []).map((a) => [a.id, a]));
    const continueWatching = allAnime
      .filter((a) => a.watch_status === 'watching')
      .sort((a, b) => Date.parse(b.updated_at || b.date_added || 0) - Date.parse(a.updated_at || a.date_added || 0))
      .slice(0, 10)
      .map((a) => scoredById.get(a.id) || a);

    // Priority 2: Fast O(N) Anime Statistics summary for Home screen without an extra waterfall request
    let episodesWatched = 0;
    let totalMinutes = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let completedCount = 0;
    let watchingCount = 0;
    let wishlistCount = 0;
    let onHoldCount = 0;
    let droppedCount = 0;
    let rankedCount = 0;
    for (const a of allAnime) {
      const eps = Number(a.episodes_watched || 0);
      episodesWatched += eps;
      totalMinutes += eps * (Number(a.runtime_min) > 0 ? Number(a.runtime_min) : 24);
      const effScore =
        a.weighted_score !== null && a.weighted_score !== undefined
          ? (Number(a.weighted_score) / Math.max(1, Number(a.weighted_score_scale || 10))) * 10
          : a.personal_rating !== null && a.personal_rating !== undefined
          ? Number(a.personal_rating)
          : null;
      if (effScore !== null && Number.isFinite(effScore) && effScore > 0) {
        ratingSum += effScore;
        ratingCount += 1;
      }
      if (a.tier) rankedCount += 1;
      if (a.watch_status === 'completed') completedCount += 1;
      else if (a.watch_status === 'watching') watchingCount += 1;
      else if (a.watch_status === 'wishlist') wishlistCount += 1;
      else if (a.watch_status === 'on_hold') onHoldCount += 1;
      else if (a.watch_status === 'dropped') droppedCount += 1;
    }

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
      quickStats: {
        totalLibrary: allAnime.length,
        watching: watchingCount,
        completed: completedCount,
        wishlist: wishlistCount,
        onHold: onHoldCount,
        dropped: droppedCount,
        episodesWatched,
        watchHours: Number((totalMinutes / 60).toFixed(1)),
        avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null,
        rankedCount,
        sTierCount: Number(data.tierSummary?.counts?.S || 0),
      },
      tierSummary: data.tierSummary,
      counts: data.counts,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/discover/skip/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const anime = await getAnimeByIdForUser(id, req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });

    await db.run(`UPDATE anime SET skipped_at = datetime('now') WHERE id = ? AND user_id = ?`, id, req.user.id);

    const genreParam = req.query.genre && req.query.genre !== 'all' ? String(req.query.genre) : null;
    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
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
        await db.transaction(async (tx) => {
          for (const rid of resetIds) {
            await tx.run('UPDATE anime SET skipped_at = NULL WHERE user_id = ? AND id = ?', req.user.id, rid);
          }
        });
      }
    }

    const refreshed = await buildDiscoverAndQueue(
      await getAllAnimeForUser(req.user.id),
      dealbreakers,
      null,
      genreParam,
      req.user.id
    );
    res.json({ tonightsPick: refreshed.tonightsPick, alternatives: refreshed.alternatives });
  } catch (err) {
    next(err);
  }
});

app.post('/api/discover/unskip/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await db.run('UPDATE anime SET skipped_at = NULL WHERE id = ? AND user_id = ?', id, req.user.id);
    const genreParam = req.query.genre ? String(req.query.genre) : null;
    const refreshed = await buildDiscoverAndQueue(
      await getAllAnimeForUser(req.user.id),
      await getUserDealbreakers(req.user.id),
      null,
      genreParam,
      req.user.id
    );
    res.json({ tonightsPick: refreshed.tonightsPick, alternatives: refreshed.alternatives });
  } catch (err) {
    next(err);
  }
});

app.post('/api/discover/reset-skips', requireAuth, async (req, res, next) => {
  try {
    await db.run('UPDATE anime SET skipped_at = NULL WHERE user_id = ?', req.user.id);
    const genreParam = req.query.genre ? String(req.query.genre) : null;
    const refreshed = await buildDiscoverAndQueue(
      await getAllAnimeForUser(req.user.id),
      await getUserDealbreakers(req.user.id),
      null,
      genreParam,
      req.user.id
    );
    res.json({ tonightsPick: refreshed.tonightsPick, alternatives: refreshed.alternatives });
  } catch (err) {
    next(err);
  }
});

app.get('/api/watchlist', requireAuth, async (req, res, next) => {
  try {
    const filter = String(req.query.filter || 'all');
    const search = String(req.query.search || '').trim().toLowerCase();
    const tierFilter = String(req.query.predicted_tier || 'all');
    const genreFilter = String(req.query.genre_key || 'all');
    const page = req.query.page ? Math.max(1, Number(req.query.page) || 1) : null;
    const limit = req.query.limit ? Math.min(500, Math.max(1, Number(req.query.limit) || 60)) : null;

    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);

    // Fast path for full library & non-ranked history/status views (O(N) even at 10,000+ anime!)
    if (filter === 'library' || filter === 'completed' || filter === 'dropped' || filter === 'on_hold') {
      let items = filter === 'library' ? [...allAnime] : allAnime.filter((a) => a.watch_status === filter);
      if (genreFilter !== 'all') items = items.filter((a) => getAnimeGenreKey(a) === genreFilter);
      if (search) {
        items = items.filter(
          (a) =>
            a.title.toLowerCase().includes(search) ||
            (a.genres || []).some((g) => g.toLowerCase().includes(search))
        );
      }
      const totalItems = items.length;
      let pagination = null;
      if (page !== null || limit !== null) {
        const effLimit = limit || 60;
        const effPage = page || 1;
        const start = (effPage - 1) * effLimit;
        items = items.slice(start, start + effLimit);
        pagination = {
          page: effPage,
          limit: effLimit,
          totalItems,
          totalPages: Math.max(1, Math.ceil(totalItems / effLimit)),
          hasMore: start + effLimit < totalItems,
        };
      }
      return res.json({
        items,
        totalItems,
        pagination,
        counts: {
          totalLibrary: allAnime.length,
          completed: allAnime.filter((a) => a.watch_status === 'completed').length,
          watching: allAnime.filter((a) => a.watch_status === 'watching').length,
          wishlist: allAnime.filter((a) => a.watch_status === 'wishlist').length,
          dropped: allAnime.filter((a) => a.watch_status === 'dropped').length,
          eligibleQueue: allAnime.filter((a) => a.watch_status !== 'completed' && a.watch_status !== 'dropped').length,
        },
        dealbreakers,
        genreProfiles: GENRE_PROFILE_META,
        hiddenNoDubCount: 0,
      });
    }

    const data = await buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);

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

    const totalItems = items.length;
    let pagination = null;
    if (page !== null || limit !== null) {
      const effLimit = limit || 60;
      const effPage = page || 1;
      const start = (effPage - 1) * effLimit;
      items = items.slice(start, start + effLimit);
      pagination = {
        page: effPage,
        limit: effLimit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / effLimit)),
        hasMore: start + effLimit < totalItems,
      };
    }

    res.json({
      items,
      totalItems,
      pagination,
      counts: data.counts,
      dealbreakers: data.dealbreakers,
      genreProfiles: GENRE_PROFILE_META,
      hiddenNoDubCount: data.hiddenNoDub.length,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/tiers', requireAuth, async (req, res, next) => {
  try {
    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    const data = await buildTierBoardFast(allAnime, dealbreakers, req.user.id);
    res.json({
      tiers: TIERS,
      board: data.tierBoard,
      summary: data.tierSummary,
      genreProfiles: GENRE_PROFILE_META,
      dropReasonChips: DROP_REASON_CHIPS,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/tiers/reorder', requireAuth, async (req, res, next) => {
  try {
    const { tier, orderedIds } = req.body || {};
    if (tier !== null && tier !== '' && !TIERS.includes(tier)) {
      return res.status(400).json({ error: `Invalid tier. Allowed: ${TIERS.join(', ')}` });
    }
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds array is required.' });
    }

    const nextTier = tier || null;
    await db.transaction(async (tx) => {
      for (let idx = 0; idx < orderedIds.length; idx += 1) {
        const id = Number(orderedIds[idx]);
        if (!Number.isInteger(id)) continue;
        await tx.run(
          `UPDATE anime SET
             tier = @tier,
             tier_position = @pos,
             watch_status = CASE
               WHEN @tier = 'DROPPED' THEN 'dropped'
               WHEN CAST(@tier AS TEXT) IS NOT NULL AND watch_status IN ('wishlist', 'dropped') THEN 'completed'
               ELSE watch_status
             END,
             updated_at = datetime('now')
           WHERE id = @id AND user_id = @user_id`,
          { id, user_id: req.user.id, tier: nextTier, pos: idx }
        );
      }
    });

    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    const data = await buildTierBoardFast(allAnime, dealbreakers, req.user.id);
    res.json({ ok: true, board: data.tierBoard, summary: data.tierSummary });
  } catch (err) {
    next(err);
  }
});

app.put('/api/tiers/move', requireAuth, async (req, res, next) => {
  try {
    const { animeId, targetTier, beforeAnimeId = null } = req.body || {};
    const id = Number(animeId);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Valid animeId is required.' });
    }
    const nextTier = targetTier === '' || targetTier === undefined ? null : targetTier;
    if (nextTier !== null && !TIERS.includes(nextTier)) {
      return res.status(400).json({ error: `Invalid tier. Allowed: ${TIERS.join(', ')}` });
    }

    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });

    await db.transaction(async (tx) => {
      if (nextTier === null) {
        await tx.run(
          `UPDATE anime SET tier = NULL, tier_position = NULL, updated_at = datetime('now')
           WHERE id = @id AND user_id = @user_id`,
          { id, user_id: req.user.id }
        );
      } else {
        const rows = (
          await tx.all(
            'SELECT id FROM anime WHERE user_id = ? AND tier = ? AND id != ? ORDER BY COALESCE(tier_position, 0) ASC, LOWER(title) ASC',
            req.user.id,
            nextTier,
            id
          )
        ).map((r) => Number(r.id));
        const before = Number(beforeAnimeId);
        const insertAt = Number.isInteger(before) ? rows.indexOf(before) : -1;
        if (insertAt >= 0) rows.splice(insertAt, 0, id);
        else rows.push(id);

        for (let idx = 0; idx < rows.length; idx += 1) {
          await tx.run(
            `UPDATE anime SET
               tier = @tier,
               tier_position = @pos,
               watch_status = CASE
                 WHEN @tier = 'DROPPED' THEN 'dropped'
                 WHEN CAST(@tier AS TEXT) IS NOT NULL AND watch_status IN ('wishlist', 'dropped') THEN 'completed'
                 ELSE watch_status
               END,
               updated_at = datetime('now')
             WHERE id = @id AND user_id = @user_id`,
            { id: rows[idx], user_id: req.user.id, tier: nextTier, pos: idx }
          );
        }
      }

      if (existing.tier && existing.tier !== nextTier) {
        const prevRows = (
          await tx.all(
            'SELECT id FROM anime WHERE user_id = ? AND tier = ? ORDER BY COALESCE(tier_position, 0) ASC, LOWER(title) ASC',
            req.user.id,
            existing.tier
          )
        ).map((r) => Number(r.id));
        for (let idx = 0; idx < prevRows.length; idx += 1) {
          await tx.run(
            `UPDATE anime SET tier_position = @pos WHERE id = @id AND user_id = @user_id`,
            { id: prevRows[idx], user_id: req.user.id, pos: idx }
          );
        }
      }
    });

    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    const data = await buildTierBoardFast(allAnime, dealbreakers, req.user.id);
    res.json({ ok: true, board: data.tierBoard, summary: data.tierSummary });
  } catch (err) {
    next(err);
  }
});

app.post('/api/tiers/compare', requireAuth, async (req, res, next) => {
  try {
    const { winnerId, loserId, tier } = req.body || {};
    const wId = Number(winnerId);
    const lId = Number(loserId);
    if (!wId || !lId || wId === lId) {
      return res.status(400).json({ error: 'Valid distinct winnerId and loserId are required.' });
    }
    const [winner, loser] = await Promise.all([
      getAnimeByIdForUser(wId, req.user.id),
      getAnimeByIdForUser(lId, req.user.id),
    ]);
    if (!winner || !loser) return res.status(404).json({ error: 'Anime not found.' });

    const targetTier = tier && TIERS.includes(tier) ? tier : winner.tier || loser.tier || 'S';
    const rows = (
      await db.all(
        'SELECT id FROM anime WHERE user_id = ? AND tier = ? ORDER BY COALESCE(tier_position, 0) ASC, LOWER(title) ASC',
        req.user.id,
        targetTier
      )
    ).map((r) => Number(r.id));

    const filtered = rows.filter((id) => id !== wId && id !== lId);
    const loserIdx = rows.indexOf(lId);
    const insertAt = loserIdx >= 0 ? Math.min(filtered.length, loserIdx) : 0;
    filtered.splice(insertAt, 0, wId, lId);

    await db.transaction(async (tx) => {
      for (let idx = 0; idx < filtered.length; idx += 1) {
        await tx.run(
          `UPDATE anime SET tier = ?, tier_position = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
          targetTier,
          idx,
          filtered[idx],
          req.user.id
        );
      }
    });

    const data = await buildDiscoverAndQueue(
      await getAllAnimeForUser(req.user.id),
      await getUserDealbreakers(req.user.id),
      null,
      null,
      req.user.id
    );
    res.json({ ok: true, board: data.tierBoard, summary: data.tierSummary });
  } catch (err) {
    next(err);
  }
});

app.put('/api/anime/:id/tier', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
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

    await db.run(
      `UPDATE anime SET
         tier = @tier,
         tier_position = COALESCE(@tier_position, tier_position),
         watch_status = @watch_status,
         personal_notes = COALESCE(@personal_notes, personal_notes),
         drop_reasons = COALESCE(@drop_reasons, drop_reasons),
         liked_summary = COALESCE(@liked_summary, liked_summary),
         disliked_summary = COALESCE(@disliked_summary, disliked_summary),
         updated_at = datetime('now')
       WHERE id = @id AND user_id = @user_id`,
      {
        id,
        user_id: req.user.id,
        tier: nextTier,
        tier_position: Number.isInteger(tier_position) ? tier_position : null,
        watch_status: nextStatus,
        personal_notes: personal_notes !== undefined ? String(personal_notes) : null,
        drop_reasons: Array.isArray(drop_reasons) ? JSON.stringify(drop_reasons) : null,
        liked_summary: liked_summary !== undefined ? String(liked_summary) : null,
        disliked_summary: disliked_summary !== undefined ? String(disliked_summary) : null,
      }
    );

    const updated = await getAnimeByIdForUser(id, req.user.id);
    const textChanged =
      (updated.liked_summary || '') !== (existing.liked_summary || '') ||
      (updated.disliked_summary || '') !== (existing.disliked_summary || '') ||
      (updated.personal_notes || '') !== (existing.personal_notes || '');
    if (textChanged) {
      await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
    }

    const [allAnime, dealbreakers, signalContext] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const model = buildTierAnchorModel(allAnime, signalContext);
    res.json(scoreCandidateWithTierAnchors(updated, model, dealbreakers, dealbreakers.active_mood, hybridCtx));
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime/:id/drop', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });

    const { reasons = [], dropped_at_episode = null, note = '' } = req.body || {};
    const validReasonIds = new Set(DROP_REASON_CHIPS.map((c) => c.id));
    const cleanReasons = Array.isArray(reasons) ? reasons.filter((r) => validReasonIds.has(r)) : [];

    const mergedNotes = note
      ? existing.personal_notes
        ? `${existing.personal_notes}\n[Dropped]: ${note}`
        : `[Dropped]: ${note}`
      : existing.personal_notes;
    const dropEpNum = dropped_at_episode ? Number(dropped_at_episode) : null;
    const nextEpWatched = Math.max(Number(existing.episodes_watched || 0), dropEpNum || 0);

    await db.run(
      `UPDATE anime SET
         watch_status = 'dropped',
         tier = 'DROPPED',
         drop_reasons = @drop_reasons,
         dropped_at_episode = @dropped_at_episode,
         episodes_watched = @episodes_watched,
         personal_notes = @personal_notes,
         skipped_at = NULL,
         updated_at = datetime('now')
       WHERE id = @id AND user_id = @user_id`,
      {
        id,
        user_id: req.user.id,
        drop_reasons: JSON.stringify(cleanReasons),
        dropped_at_episode: dropEpNum,
        episodes_watched: nextEpWatched,
        personal_notes: mergedNotes,
      }
    );

    if (note && String(note).trim()) {
      const updated = await getAnimeByIdForUser(id, req.user.id);
      await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
    }

    const genreParam = req.query.genre ? String(req.query.genre) : null;
    const refreshed = await buildDiscoverAndQueue(
      await getAllAnimeForUser(req.user.id),
      await getUserDealbreakers(req.user.id),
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
  } catch (err) {
    next(err);
  }
});

app.get('/api/anime/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const anime = await getAnimeByIdForUser(id, req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });

    const [allAnime, dealbreakers, signalContext, episodes] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
      getEpisodeProgress(id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const model = buildTierAnchorModel(allAnime, signalContext);
    const scored = scoreCandidateWithTierAnchors(anime, model, dealbreakers, dealbreakers.active_mood, hybridCtx);
    const prediction = await buildLivePrediction(anime, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood, {
      signalContext,
      hybridCtx,
      model,
      scored,
      episodes,
    });

    res.json({ ...scored, episodes, prediction });
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime', requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const title = String(body.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Title is required' });

    const dup = await db.get(
      `SELECT id, title FROM anime
       WHERE user_id = @user_id
         AND (
           (anilist_id IS NOT NULL AND anilist_id = @anilist_id)
           OR (mal_id IS NOT NULL AND mal_id = @mal_id)
           OR LOWER(title) = LOWER(@title)
         )
       LIMIT 1`,
      {
        user_id: req.user.id,
        anilist_id: body.anilist_id || null,
        mal_id: body.mal_id || null,
        title,
      }
    );

    if (dup) {
      return res.status(409).json({
        error: `"${dup.title}" is already in your library.`,
        existingId: Number(dup.id),
      });
    }

    const tier = body.tier && TIERS.includes(body.tier) ? body.tier : null;
    const watchStatus =
      body.watch_status || (tier === 'DROPPED' ? 'dropped' : tier ? 'completed' : 'wishlist');
    const parsedEpTotal =
      body.episodes_total !== undefined && body.episodes_total !== null && Number.isFinite(Number(body.episodes_total)) && Number(body.episodes_total) > 0
        ? Math.round(Number(body.episodes_total))
        : null;
    const rawEpWatched = Number.isFinite(Number(body.episodes_watched)) ? Math.max(0, Math.round(Number(body.episodes_watched))) : 0;
    const clampedEpWatched =
      watchStatus === 'completed' && parsedEpTotal
        ? parsedEpTotal
        : parsedEpTotal
        ? Math.min(parsedEpTotal, rawEpWatched)
        : rawEpWatched;
    const parsedPersonalRating =
      body.personal_rating !== undefined && body.personal_rating !== null && body.personal_rating !== '' && Number.isFinite(Number(body.personal_rating))
        ? Math.max(0, Math.min(10, Number(body.personal_rating)))
        : null;

    const newId = await db.insertReturningId(
      `INSERT INTO anime (
         user_id, title, alt_titles, format, watch_status, tier, airing_status,
         release_year, release_date, episodes_watched, episodes_total,
         seasons_count, current_season, runtime_min, studio, genres, tags, user_tags,
         synopsis, poster_url, banner_url, personal_rating, personal_notes,
         liked_summary, disliked_summary, wish_different, favorite_characters,
         favorite_moments, relationship_notes, story_notes,
         dub_status, dub_source, original_language, mal_id, anilist_id, anidb_id, tvdb_id,
         mal_score, anilist_score, imdb_score, external_links,
         is_enriched, date_added, date_completed
       ) VALUES (
         @user_id, @title, @alt_titles, @format, @watch_status, @tier, @airing_status,
         @release_year, @release_date, @episodes_watched, @episodes_total,
         @seasons_count, @current_season, @runtime_min, @studio, @genres, @tags, @user_tags,
         @synopsis, @poster_url, @banner_url, @personal_rating, @personal_notes,
         @liked_summary, @disliked_summary, @wish_different, @favorite_characters,
         @favorite_moments, @relationship_notes, @story_notes,
         @dub_status, @dub_source, @original_language, @mal_id, @anilist_id, @anidb_id, @tvdb_id,
         @mal_score, @anilist_score, @imdb_score, @external_links,
         @is_enriched, datetime('now'), @date_completed
       )`,
      {
        user_id: req.user.id,
        title,
        alt_titles: JSON.stringify(body.alt_titles || []),
        format: body.format || 'TV',
        watch_status: watchStatus,
        tier,
        airing_status: body.airing_status || 'UNKNOWN',
        release_year: body.release_year || null,
        release_date: body.release_date || null,
        episodes_watched: clampedEpWatched,
        episodes_total: parsedEpTotal,
        seasons_count: body.seasons_count ? Number(body.seasons_count) : null,
        current_season: Math.max(1, Number(body.current_season) || 1),
        runtime_min: body.runtime_min ? Number(body.runtime_min) : null,
        studio: String(body.studio || '').slice(0, 120),
        genres: JSON.stringify(body.genres || []),
        tags: JSON.stringify(body.tags || []),
        user_tags: JSON.stringify(body.user_tags || []),
        synopsis: body.synopsis || '',
        poster_url: body.poster_url || null,
        banner_url: body.banner_url || null,
        personal_rating: parsedPersonalRating,
        personal_notes: body.personal_notes || '',
        liked_summary: body.liked_summary || '',
        disliked_summary: body.disliked_summary || '',
        wish_different: body.wish_different || '',
        favorite_characters: body.favorite_characters || '',
        favorite_moments: body.favorite_moments || '',
        relationship_notes: body.relationship_notes || '',
        story_notes: body.story_notes || '',
        dub_status: body.dub_status || 'unknown',
        dub_source: body.dub_source || '',
        original_language: body.original_language || 'Japanese',
        mal_id: body.mal_id || null,
        anilist_id: body.anilist_id || null,
        anidb_id: body.anidb_id || null,
        tvdb_id: body.tvdb_id || null,
        mal_score: body.mal_score ?? null,
        anilist_score: body.anilist_score ?? null,
        imdb_score: body.imdb_score ?? null,
        external_links: JSON.stringify(body.external_links || {}),
        is_enriched: body.anilist_id ? 1 : 0,
        date_completed: watchStatus === 'completed' ? new Date().toISOString() : null,
      }
    );

    if (watchStatus === 'watching' || watchStatus === 'completed') {
      const nowIso = new Date().toISOString();
      await db
        .run(
          `INSERT INTO watch_sessions (user_id, anime_id, session_number, status, started_at, completed_at, rating, episodes_watched, source)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'manual')
           ON CONFLICT(user_id, anime_id, session_number) DO NOTHING`,
          req.user.id,
          newId,
          watchStatus,
          nowIso,
          watchStatus === 'completed' ? nowIso : null,
          parsedPersonalRating,
          clampedEpWatched
        )
        .catch(() => {});
    }
    if (parsedPersonalRating !== null || tier !== null) {
      await recordRatingHistory(req.user.id, newId, {
        oldRating: null,
        newRating: parsedPersonalRating,
        oldTier: null,
        newTier: tier,
        source: 'create',
      }).catch(() => {});
    }

    const created = await getAnimeByIdForUser(newId, req.user.id);
    invalidateAnalyticsCache(req.user.id);
    emitAppEvent(APP_EVENTS.ANIME_ADDED, {
      userId: req.user.id,
      payload: {
        animeId: created.id,
        title: created.title,
        watchStatus: created.watch_status,
        genres: created.genres || [],
        rating: created.personal_rating,
      },
    }).catch(() => {});
    const [allAnime, dealbreakers, signalContext] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const scored = scoreCandidateWithTierAnchors(
      created,
      buildTierAnchorModel(allAnime, signalContext),
      dealbreakers,
      dealbreakers.active_mood,
      hybridCtx
    );
    res.status(201).json(scored);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/anime/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });

    const b = req.body || {};
    const allowedStatus = ['wishlist', 'watching', 'completed', 'dropped', 'on_hold'];
    const watchStatus =
      b.watch_status && allowedStatus.includes(b.watch_status)
        ? b.watch_status
        : existing.watch_status;

    const episodesTotal =
      b.episodes_total !== undefined
        ? b.episodes_total && Number.isFinite(Number(b.episodes_total)) && Number(b.episodes_total) > 0
          ? Math.round(Number(b.episodes_total))
          : null
        : existing.episodes_total;

    let episodesWatched = existing.episodes_watched;
    if (b.episodes_watched !== undefined) {
      const parsed = Number(b.episodes_watched);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'episodes_watched must be a non-negative number.' });
      }
      episodesWatched = Math.round(parsed);
    }
    if (episodesTotal && episodesWatched > episodesTotal) {
      episodesWatched = episodesTotal;
    }

    if (watchStatus === 'completed' && episodesTotal && episodesWatched < episodesTotal) {
      episodesWatched = episodesTotal;
    }

    let nextPersonalRating = existing.personal_rating;
    if (b.personal_rating !== undefined) {
      if (b.personal_rating === null || b.personal_rating === '') {
        nextPersonalRating = null;
      } else {
        const parsedR = Number(b.personal_rating);
        if (!Number.isFinite(parsedR) || parsedR < 0 || parsedR > 10) {
          return res.status(400).json({ error: 'personal_rating must be between 0 and 10.' });
        }
        nextPersonalRating = Number(parsedR.toFixed(2));
      }
    }

    let nextTier = existing.tier;
    if (b.tier !== undefined) {
      nextTier = b.tier && TIERS.includes(b.tier) ? b.tier : null;
    } else if (watchStatus === 'wishlist' && existing.tier === 'DROPPED') {
      nextTier = null;
    }

    const nextManualStatusLock =
      b.manual_status_lock !== undefined
        ? b.manual_status_lock
          ? 1
          : 0
        : b.watch_status === 'on_hold' || b.watch_status === 'dropped'
        ? 1
        : b.watch_status === 'watching' || b.watch_status === 'wishlist'
        ? 0
        : existing.manual_status_lock
        ? 1
        : 0;

    await db.run(
      `UPDATE anime SET
         watch_status = @watch_status,
         manual_status_lock = @manual_status_lock,
         tier = @tier,
         episodes_watched = @episodes_watched,
         episodes_total = @episodes_total,
         current_season = @current_season,
         personal_rating = @personal_rating,
         personal_rating_manual = @personal_rating_manual,
         rated_on = CASE WHEN CAST(@personal_rating AS DOUBLE PRECISION) IS NOT NULL AND (@personal_rating != personal_rating OR rated_on IS NULL) THEN datetime('now') ELSE rated_on END,
         date_completed = CASE WHEN @watch_status = 'completed' THEN COALESCE(date_completed, datetime('now')) ELSE date_completed END,
         personal_notes = @personal_notes,
         liked_summary = @liked_summary,
         disliked_summary = @disliked_summary,
         wish_different = @wish_different,
         favorite_characters = @favorite_characters,
         favorite_moments = @favorite_moments,
         relationship_notes = @relationship_notes,
         story_notes = @story_notes,
         user_tags = @user_tags,
         dub_status = @dub_status,
         dub_source = @dub_source,
         drop_reasons = @drop_reasons,
         dropped_at_episode = @dropped_at_episode,
         skipped_at = CASE WHEN @watch_status = 'watching' THEN NULL ELSE skipped_at END,
         updated_at = datetime('now')
       WHERE id = @id AND user_id = @user_id`,
      {
        id,
        user_id: req.user.id,
        watch_status: watchStatus,
        manual_status_lock: nextManualStatusLock,
        tier: nextTier,
        episodes_watched: episodesWatched,
        episodes_total: episodesTotal,
        current_season: b.current_season !== undefined ? Math.max(1, Number(b.current_season) || 1) : existing.current_season,
        personal_rating: nextPersonalRating,
        personal_rating_manual:
          b.personal_rating !== undefined ? 1 : existing.personal_rating_manual ? 1 : 0,
        personal_notes: b.personal_notes !== undefined ? String(b.personal_notes) : existing.personal_notes,
        liked_summary: b.liked_summary !== undefined ? String(b.liked_summary) : existing.liked_summary || '',
        disliked_summary: b.disliked_summary !== undefined ? String(b.disliked_summary) : existing.disliked_summary || '',
        wish_different: b.wish_different !== undefined ? String(b.wish_different) : existing.wish_different || '',
        favorite_characters:
          b.favorite_characters !== undefined ? String(b.favorite_characters) : existing.favorite_characters || '',
        favorite_moments:
          b.favorite_moments !== undefined ? String(b.favorite_moments) : existing.favorite_moments || '',
        relationship_notes:
          b.relationship_notes !== undefined ? String(b.relationship_notes) : existing.relationship_notes || '',
        story_notes: b.story_notes !== undefined ? String(b.story_notes) : existing.story_notes || '',
        user_tags:
          b.user_tags !== undefined
            ? JSON.stringify(Array.isArray(b.user_tags) ? b.user_tags : [])
            : JSON.stringify(existing.user_tags || []),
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
      }
    );

    if (nextPersonalRating !== existing.personal_rating || nextTier !== existing.tier) {
      await recordRatingHistory(req.user.id, id, {
        oldRating: existing.personal_rating,
        newRating: nextPersonalRating,
        oldTier: existing.tier,
        newTier: nextTier,
        source: 'manual',
        reason: b.rating_reason || '',
      }).catch(() => {});
    }

    const updated = await getAnimeByIdForUser(id, req.user.id);
    invalidateAnalyticsCache(req.user.id);
    if (watchStatus !== existing.watch_status) {
      emitAppEvent(APP_EVENTS.ANIME_STATUS_CHANGED, {
        userId: req.user.id,
        payload: {
          animeId: updated.id,
          title: updated.title,
          previousStatus: existing.watch_status,
          watchStatus: updated.watch_status,
          genres: updated.genres || [],
          rating: updated.weighted_score ?? updated.personal_rating,
        },
      }).catch(() => {});
    }
    if (nextPersonalRating !== existing.personal_rating || nextTier !== existing.tier) {
      emitAppEvent(APP_EVENTS.ANIME_RATED, {
        userId: req.user.id,
        payload: {
          animeId: updated.id,
          title: updated.title,
          rating: nextPersonalRating,
          tier: nextTier,
          watchStatus: updated.watch_status,
          genres: updated.genres || [],
        },
      }).catch(() => {});
    }
    if (episodesWatched !== existing.episodes_watched || (watchStatus === 'completed' && existing.watch_status !== 'completed')) {
      if (episodesWatched > existing.episodes_watched) {
        emitAppEvent(APP_EVENTS.EPISODE_WATCHED, {
          userId: req.user.id,
          payload: {
            animeId: updated.id,
            title: updated.title,
            episodeNumber: episodesWatched,
            watchStatus: updated.watch_status,
          },
        }).catch(() => {});
      }
      // Live two-way write-back to Plex & Jellyfin (works for both multi-instance & legacy configs!)
      scrobblePlexProgress(updated, episodesWatched, {
        userId: req.user.id,
        allowUnscrobble: episodesWatched < existing.episodes_watched,
      }).catch(() => {});
      if (updated.jellyfin_item_id && episodesWatched > existing.episodes_watched) {
        scrobbleJellyfinProgress(updated, episodesWatched, req.user.id).catch(() => {});
      }
    }

    const noteFields = [
      'liked_summary',
      'disliked_summary',
      'personal_notes',
      'wish_different',
      'relationship_notes',
      'story_notes',
      'favorite_characters',
      'favorite_moments',
    ];
    const textChanged = noteFields.some((f) => (updated[f] || '') !== (existing[f] || ''));
    if (textChanged) {
      await analyzeAnimeSignals(req.user.id, updated, { allowLlm: false }).catch(() => {});
      const settings = await getIntegrationSettings();
      if (settings.llm_base_url && settings.llm_model) {
        analyzeAnimeSignals(req.user.id, updated, { allowLlm: true }).catch(() => {});
      }
    }

    const [allAnime, dealbreakers, signalContext] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    res.json(
      scoreCandidateWithTierAnchors(
        updated,
        buildTierAnchorModel(allAnime, signalContext),
        dealbreakers,
        dealbreakers.active_mood,
        hybridCtx
      )
    );
  } catch (err) {
    next(err);
  }
});

app.delete('/api/anime/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const undoToken = await deleteAnimeWithUndo(id, req.user.id);
    if (!undoToken) return res.status(404).json({ error: 'Anime not found' });
    invalidateAnalyticsCache(req.user.id);
    res.json({ deleted: true, id, undoToken });
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime/restore', requireAuth, async (req, res, next) => {
  try {
    const result = await restoreDeletedAnime(String(req.body?.undoToken || ''), req.user.id);
    if (result.status !== 200) return res.status(result.status).json({ error: result.error });
    invalidateAnalyticsCache(req.user.id);
    res.json({ restored: true, id: result.id });
  } catch (err) {
    next(err);
  }
});

app.get('/api/dealbreakers', requireAuth, async (req, res, next) => {
  try {
    res.json({
      settings: await getUserDealbreakers(req.user.id),
      defs: DEALBREAKER_DEFS,
      genreProfiles: GENRE_PROFILE_META,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/dealbreakers', requireAuth, async (req, res, next) => {
  try {
    res.json(await updateUserDealbreakers(req.user.id, req.body || {}));
  } catch (err) {
    next(err);
  }
});

app.get('/api/search/external', requireAuth, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ results: [] });
    const results = await searchExternalAnime(q, 10);

    const [existingRows, allAnime, dealbreakers, signalContext] = await Promise.all([
      db.all('SELECT id, title, anilist_id, mal_id FROM anime WHERE user_id = ?', req.user.id),
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const anilistSet = new Set(existingRows.map((r) => r.anilist_id).filter(Boolean));
    const malSet = new Set(existingRows.map((r) => r.mal_id).filter(Boolean));
    const titleSet = new Set(existingRows.map((r) => r.title.toLowerCase()));
    const model = buildTierAnchorModel(allAnime, signalContext);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);

    const enrichedResults = results.map((r) => {
      const quickScore = scoreCandidateWithTierAnchors(
        { ...r, dub_status: 'unknown', tags: [] },
        model,
        dealbreakers,
        dealbreakers.active_mood,
        hybridCtx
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

    const [allAnime, dealbreakers, signalContext] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const model = buildTierAnchorModel(allAnime, signalContext);
    const prediction = scoreCandidateWithTierAnchors(details, model, dealbreakers, dealbreakers.active_mood, hybridCtx);
    res.json(prediction);
  } catch (err) {
    res.status(502).json({ error: `Failed to retrieve anime details: ${err.message}` });
  }
});

app.post('/api/enrich', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(60, Number(req.body?.limit) || 50);
    const targets = await db.all(
      'SELECT * FROM anime WHERE user_id = ? AND is_enriched = 0 LIMIT ?',
      req.user.id,
      limit
    );

    let enriched = 0;
    let failed = 0;
    for (const row of targets) {
      try {
        const ext = await fetchExternalAnimeDetailsByTitle(row.title);
        if (!ext) {
          failed += 1;
          await db.run('UPDATE anime SET is_enriched = 1 WHERE id = ?', row.id);
          continue;
        }
        const mergedLinks = { ...safeJsonParse(row.external_links, {}), ...(ext.external_links || {}) };
        await db.run(
          `UPDATE anime SET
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
           WHERE id = @id`,
          {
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
          }
        );
        enriched += 1;
      } catch {
        failed += 1;
      }
    }

    const remRow = await db.get('SELECT COUNT(*) as c FROM anime WHERE user_id = ? AND is_enriched = 0', req.user.id);
    res.json({ enriched, failed, remaining: Number(remRow?.c || 0) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/import/csv', requireAuth, upload.single('file'), async (req, res) => {
  try {
    let summary;
    if (req.file) {
      summary = await importLibraryCsvContent(req.file.buffer.toString('utf-8'), req.file.originalname, req.user.id);
    } else if (req.body?.csvContent) {
      summary = await importLibraryCsvContent(req.body.csvContent, req.body.filename || 'uploaded.csv', req.user.id);
    } else if (DEFAULT_CSV_PATH && fs.existsSync(DEFAULT_CSV_PATH)) {
      summary = await importLibraryCsvFile(DEFAULT_CSV_PATH, req.user.id);
    } else {
      return res.status(400).json({ error: 'No CSV file provided.' });
    }
    res.json({ success: true, summary });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/export/preferences', requireAuth, async (req, res, next) => {
  try {
    const format = String(req.query.format || 'md').toLowerCase();
    const [allAnime, dealbreakers, subRatingsData, allSessions, tasteProfile, feedbackRows] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getAllSubRatingsForUser(req.user.id),
      getAllWatchSessionsForUser(req.user.id),
      getUserTasteProfile(req.user.id),
      getRecommendationFeedbackForUser(req.user.id),
    ]);

    const sessionsByAnime = new Map();
    for (const s of allSessions) {
      if (!sessionsByAnime.has(s.anime_id)) sessionsByAnime.set(s.anime_id, []);
      sessionsByAnime.get(s.anime_id).push(s);
    }

    const data = await buildDiscoverAndQueue(allAnime, dealbreakers, null, null, req.user.id);
    const signalContext = data.signalContext || (await getSignalContext(req.user.id));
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

    const extras = {
      subRatingsByAnime: subRatingsData.byAnime,
      sessionsByAnime,
      tasteProfile,
      feedbackRows,
    };
    const slug = req.user.username.replace(/[^a-z0-9_-]/gi, '');

    const prefRow = await db.get('SELECT privacy_prefs FROM users WHERE id = ?', req.user.id);
    const privacyPrefs = safeJsonParse(prefRow?.privacy_prefs, {});
    const hideNotes = privacyPrefs?.include_notes_in_ai_export === false;
    const clean = (v) => (hideNotes ? scrubNotes(v) : v);
    if (hideNotes) {
      data.scoredAll = clean(data.scoredAll);
      data.tierSummary = clean(data.tierSummary);
      Object.assign(extras, clean(extras));
    }

    if (format === 'md' || format === 'markdown') {
      const md = buildTasteMarkdown(req.user, data, extras);
      if (req.query.raw === '1') {
        return res.json({ format: 'md', content: md });
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="anime-taste-profile-${slug}.md"`);
      return res.send(md);
    }

    const records = buildMlDatasetRecords(data.scoredAll, extras);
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

    const lossless = await buildLosslessExportJson(req.user);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="anime-taste-dataset-${slug}.json"`);
    return res.json(clean({
      ...lossless,
      idealDimsByGenre: data.tierSummary.idealDimsByGenre,
      dropReasonCounts: data.tierSummary.dropReasonCounts,
      phraseCalibration: signalContext.calibration,
      textDealbreakers: data.tierSummary.signalSummary?.textDealbreakers || {},
      records,
    }));
  } catch (err) {
    next(err);
  }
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
    imageMemCache.delete(rawUrl);
    imageMemCache.set(rawUrl, cached);
    res.setHeader('Content-Type', cached.type);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(cached.buf);
  }

  try {
    const upstream = await safeRequest(parsed.toString(), {
      fieldName: 'image_proxy_url',
      method: 'GET',
      headers: { 'User-Agent': 'MoonlitAnime/5.0', Accept: 'image/*,*/*;q=0.8' },
      timeoutMs: 10000,
      maxRedirects: 0,
      maxBytes: IMAGE_PROXY_MAX_BYTES,
      ssrfOptions: { allowPrivate: false },
      rawBuffer: true,
    });
    if (upstream.status < 200 || upstream.status >= 300) return res.status(502).send('Upstream error');
    const contentType = String(upstream.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(415).send('Upstream response is not an image');
    }
    const buf = upstream.buffer || Buffer.alloc(0);
    if (buf.length > IMAGE_PROXY_MAX_BYTES) return res.status(413).send('Image too large');
    if (imageMemCache.size >= IMAGE_PROXY_CACHE_LIMIT) {
      const oldestKey = imageMemCache.keys().next().value;
      if (oldestKey !== undefined) imageMemCache.delete(oldestKey);
    }
    imageMemCache.set(rawUrl, { type: contentType, buf });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.send(buf);
  } catch (err) {
    if (/exceeds/i.test(String(err?.message || ''))) return res.status(413).send('Image too large');
    if (/private|blocked|not allowed/i.test(String(err?.message || ''))) {
      return res.status(403).send('Blocked upstream address');
    }
    return res.status(502).send('Proxy fetch failed');
  }
});

app.get('/api/export/json', requireAuth, async (req, res, next) => {
  try {
    const payload = await buildLosslessExportJson(req.user);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="moonlit-anime-${req.user.username}.json"`);
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// INTEGRATIONS, EPISODE RATINGS, SIGNALS, WEEKLY DISCOVERY, CALENDAR
// =============================================================================

app.get('/api/integrations/settings', requireAuth, async (req, res, next) => {
  try {
    const [masked, calToken] = await Promise.all([
      getIntegrationSettingsMasked(),
      getOrCreateCalendarToken(req.user.id),
    ]);
    const isAdmin = req.user.role === 'admin';
    res.json({
      settings: isAdmin ? masked : {},
      logs: isAdmin ? await getSyncLogs(20) : [],
      calendarToken: calToken,
      isAdmin,
      plexConfigured: Boolean(masked.plex_url && masked.plex_token_configured && masked.plex_library_section_id),
      jellyfinConfigured: Boolean(masked.jellyfin_url && masked.jellyfin_api_key_configured),
      sonarrConfigured: Boolean(masked.sonarr_url && masked.sonarr_api_key_configured),
      radarrConfigured: Boolean(masked.radarr_url && masked.radarr_api_key_configured),
      allowNonAdminArr: (await getAppConfig('allow_non_admin_arr', 'false')) === 'true',
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/integrations/settings', requireAdmin, async (req, res) => {
  const allowed = [
    'plex_url',
    'plex_token',
    'plex_library_section_id',
    'plex_machine_id',
    'plex_poll_interval_min',
    'plex_client_base_url',
    'plex_webhook_secret',
    'jellyfin_url',
    'jellyfin_api_key',
    'jellyfin_user_id',
    'jellyfin_library_id',
    'jellyfin_server_id',
    'jellyfin_poll_interval_min',
    'jellyfin_client_base_url',
    'jellyfin_webhook_secret',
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
    'embedding_ollama_url',
    'embedding_ollama_model',
    'emby_url',
    'emby_client_base_url',
    'emby_api_key',
    'emby_user_id',
    'emby_library_id',
    'emby_server_id',
    'emby_poll_minutes',
    'emby_webhook_secret',
    'telegram_bot_token',
    'telegram_chat_id',
    'email_webhook_url',
    'email_webhook_token',
    'email_to',
    'arr_release_prefs',
    'arr_upgrade_prefs',
    'plex_allow_insecure_tls',
    'jellyfin_allow_insecure_tls',
    'emby_allow_insecure_tls',
    'sonarr_allow_insecure_tls',
    'radarr_allow_insecure_tls',
    'prowlarr_url',
    'prowlarr_api_key',
    'prowlarr_allow_insecure_tls',
    'bazarr_url',
    'bazarr_api_key',
    'bazarr_allow_insecure_tls',
    'seerr_url',
    'seerr_api_key',
    'seerr_allow_insecure_tls',
    'qbittorrent_url',
    'qbittorrent_username',
    'qbittorrent_password',
    'qbittorrent_allow_insecure_tls',
    'backup_schedule_enabled',
    'backup_retention_count',
  ];
  const patch = {};
  for (const k of allowed) {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, k)) {
      patch[k] = req.body[k];
    }
  }
  try {
    const settings = await saveIntegrationSettings(patch);
    if (req.body?.allow_non_admin_arr !== undefined) {
      await setAppConfig('allow_non_admin_arr', req.body.allow_non_admin_arr ? 'true' : 'false');
    }
    await restartMediaPolling();
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/integrations/llm/test', requireAdmin, async (req, res) => {
  try {
    const saved = await getIntegrationSettings();
    const rawBaseUrl = req.body?.base_url || saved.llm_base_url;
    const settings = {
      llm_provider: req.body?.provider ?? saved.llm_provider,
      llm_base_url: rawBaseUrl ? validateOutboundUrl(rawBaseUrl, 'llm_base_url') : '',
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
    const saved = await getIntegrationSettings();
    const url = validateOutboundUrl(req.body?.url || saved.plex_url, 'plex_url');
    const token = req.body?.token || saved.plex_token;
    const result = await testPlexConnection({ url, token });
    if (result.machineId) {
      await saveIntegrationSettings({ plex_machine_id: result.machineId });
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/integrations/plex/sync', requireAuth, async (req, res) => {
  try {
    const result = await syncPlexForUser(req.user.id, {
      triggerType: 'manual',
      dryRun: Boolean(req.body?.dryRun),
    });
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
    const saved = await getIntegrationSettings();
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
    if (req.user.role !== 'admin' && (await getAppConfig('allow_non_admin_arr', 'false')) !== 'true') {
      return res.status(403).json({ error: 'Admin has restricted Sonarr/Radarr acquisition controls.' });
    }
    const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });
    const result = await requestAnimeViaArr(anime);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/anime/:id/plex-link', requireAuth, async (req, res, next) => {
  try {
    const anime = await getAnimeByIdForUser(Number(req.params.id), req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });
    const link = buildPlexDeepLink(anime, await getIntegrationSettings());
    res.json({ link });
  } catch (err) {
    next(err);
  }
});

app.put('/api/anime/:id/dub-override', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });
    const raw = req.body?.dub_override ?? null;
    if (raw !== null && raw !== 'DUB' && raw !== 'SUB') {
      return res.status(400).json({ error: 'dub_override must be DUB, SUB, or null' });
    }
    await db.run(
      `UPDATE anime SET
         dub_override = ?,
         dub_confidence = CASE WHEN CAST(? AS TEXT) IS NOT NULL THEN 'CONFIRMED' ELSE dub_confidence END,
         updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
      raw,
      raw,
      id,
      req.user.id
    );
    const [updated, allAnime, dealbreakers, signalContext] = await Promise.all([
      getAnimeByIdForUser(id, req.user.id),
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const scored = scoreCandidateWithTierAnchors(
      updated,
      buildTierAnchorModel(allAnime, signalContext),
      dealbreakers,
      dealbreakers.active_mood,
      hybridCtx
    );
    res.json({ ok: true, anime: scored });
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime/:id/ep-feedback', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });
    const val = req.body?.feedback ?? null;
    if (val !== null && val !== 'UP' && val !== 'DOWN') {
      return res.status(400).json({ error: 'feedback must be UP, DOWN, or null' });
    }
    await db.run(
      `UPDATE anime SET
         ep_feedback = ?,
         ep_feedback_at = CASE WHEN CAST(? AS TEXT) IS NOT NULL THEN datetime('now') ELSE NULL END,
         updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
      val,
      val,
      id,
      req.user.id
    );
    const [updated, allAnime, dealbreakers, signalContext] = await Promise.all([
      getAnimeByIdForUser(id, req.user.id),
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const scored = scoreCandidateWithTierAnchors(
      updated,
      buildTierAnchorModel(allAnime, signalContext),
      dealbreakers,
      dealbreakers.active_mood,
      hybridCtx
    );
    res.json({ ok: true, anime: scored });
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime/:id/dismiss-airing-banner', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    await db.run(`UPDATE anime SET airing_banner_dismissed = 1 WHERE id = ? AND user_id = ?`, id, req.user.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.put('/api/anime/:id/episode-rating', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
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

    await upsertEpisodeRating(req.user.id, id, season, episodeNumber, rating);

    const nextWatched =
      rating === null
        ? existing.episodes_watched
        : Math.min(existing.episodes_total || Infinity, Math.max(existing.episodes_watched, episodeNumber));
    if (rating !== null) {
      await db.run(
        `UPDATE anime SET
           episodes_watched = @episodes_watched,
           current_season = @current_season,
           watch_status = CASE WHEN watch_status = 'wishlist' THEN 'watching' ELSE watch_status END,
           updated_at = datetime('now')
         WHERE id = @id AND user_id = @user_id`,
        {
          id,
          user_id: req.user.id,
          episodes_watched: nextWatched,
          current_season: season,
        }
      );
    }

    const updated = await getAnimeByIdForUser(id, req.user.id);
    invalidateAnalyticsCache(req.user.id);
    if (rating !== null) {
      emitAppEvent(APP_EVENTS.EPISODE_RATED, {
        userId: req.user.id,
        payload: {
          animeId: updated.id,
          title: updated.title,
          season,
          episodeNumber,
          rating,
          watchStatus: updated.watch_status,
        },
      }).catch(() => {});
    }
    if (nextWatched > existing.episodes_watched) {
      emitAppEvent(APP_EVENTS.EPISODE_WATCHED, {
        userId: req.user.id,
        payload: {
          animeId: updated.id,
          title: updated.title,
          episodeNumber: nextWatched,
          watchStatus: updated.watch_status,
        },
      }).catch(() => {});
      if (existing.plex_rating_key) {
        scrobblePlexProgress(existing, nextWatched).catch(() => {});
      }
      if (existing.jellyfin_item_id) {
        scrobbleJellyfinProgress(existing, nextWatched, req.user.id).catch(() => {});
      }
    }

    const [allAnime, dealbreakers, signalContext, episodes] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
      getSignalContext(req.user.id),
      getEpisodeProgress(id),
    ]);
    const hybridCtx = await buildHybridRecommendationContext(req.user.id, allAnime);
    const model = buildTierAnchorModel(allAnime, signalContext);
    const scored = scoreCandidateWithTierAnchors(updated, model, dealbreakers, dealbreakers.active_mood, hybridCtx);
    const prediction = await buildLivePrediction(updated, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood, {
      signalContext,
      hybridCtx,
      model,
      scored,
      episodes,
    });
    res.json({ ok: true, anime: scored, episodes, prediction });
  } catch (err) {
    next(err);
  }
});

app.post('/api/anime/:id/signals/dismiss', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getAnimeByIdForUser(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Anime not found' });
    const dismissed = await dismissAnimeSignal(req.user.id, id, Number(req.body?.signal_id));
    if (!dismissed) return res.status(404).json({ error: 'Signal not found' });

    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    const prediction = await buildLivePrediction(existing, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood);
    res.json({ ok: true, dismissed, prediction });
  } catch (err) {
    next(err);
  }
});

app.post('/api/signals/calibration/reset', requireAuth, async (req, res, next) => {
  try {
    const phraseKey = req.body?.phrase_key ? String(req.body.phrase_key) : null;
    const calibration = await resetSignalCalibration(req.user.id, phraseKey);
    res.json({ ok: true, calibration });
  } catch (err) {
    next(err);
  }
});

app.get('/api/anime/:id/prediction', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const anime = await getAnimeByIdForUser(id, req.user.id);
    if (!anime) return res.status(404).json({ error: 'Anime not found' });
    const [allAnime, dealbreakers] = await Promise.all([
      getAllAnimeForUser(req.user.id),
      getUserDealbreakers(req.user.id),
    ]);
    res.json(await buildLivePrediction(anime, allAnime, dealbreakers, req.user.id, dealbreakers.active_mood));
  } catch (err) {
    next(err);
  }
});

app.post('/api/signals/analyze-library', requireAuth, async (req, res) => {
  try {
    const settings = await getIntegrationSettings();
    const allowLlm = Boolean(settings.llm_base_url && settings.llm_model);
    const library = await getAllAnimeForUser(req.user.id);
    const targets = library.filter(
      (a) =>
        (a.liked_summary || '').trim() ||
        (a.disliked_summary || '').trim() ||
        (a.wish_different || '').trim() ||
        (a.personal_notes || '').trim()
    );
    let analyzed = 0;
    let llmCount = 0;
    for (const anime of targets) {
      const result = await analyzeAnimeSignals(req.user.id, anime, { allowLlm });
      analyzed += 1;
      if (result.source === 'llm') llmCount += 1;
    }
    const signalContext = await getSignalContext(req.user.id);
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

app.get('/api/discovery', requireAuth, async (req, res, next) => {
  try {
    const items = await getDiscoveryCandidates(req.user.id);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

app.post('/api/discovery/refresh', requireAuth, async (req, res) => {
  try {
    const result = await refreshWeeklyDiscovery(req.user.id, { force: true });
    const items = await getDiscoveryCandidates(req.user.id);
    res.json({ ...result, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/discovery/:id/dismiss', requireAuth, async (req, res, next) => {
  try {
    await db.run(
      `UPDATE discovery_candidates SET dismissed = 1 WHERE id = ? AND user_id = ?`,
      Number(req.params.id),
      req.user.id
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post('/api/discovery/:id/add', requireAuth, async (req, res) => {
  try {
    const cand = await db.get(
      'SELECT * FROM discovery_candidates WHERE id = ? AND user_id = ?',
      Number(req.params.id),
      req.user.id
    );
    if (!cand) return res.status(404).json({ error: 'Candidate not found' });

    const existing = await db.get(
      'SELECT id FROM anime WHERE user_id = ? AND anilist_id = ?',
      req.user.id,
      cand.anilist_id
    );
    if (existing) {
      await db.run('UPDATE discovery_candidates SET dismissed = 1 WHERE id = ?', cand.id);
      return res.json({ ok: true, alreadyExists: true, animeId: Number(existing.id) });
    }

    const meta = await fetchExternalAnimeDetailsById(cand.anilist_id).catch(() => null);
    const animeId = await db.insertReturningId(
      `INSERT INTO anime (
         user_id, title, alt_titles, format, watch_status, airing_status, release_year,
         episodes_total, genres, tags, synopsis, poster_url, banner_url,
         dub_status, dub_confidence, anilist_id, mal_id, anilist_score, mal_score,
         external_links, is_enriched, date_added
       ) VALUES (
         @user_id, @title, @alt_titles, @format, 'wishlist', @airing_status, @release_year,
         @episodes_total, @genres, @tags, @synopsis, @poster_url, @banner_url,
         @dub_status, @dub_confidence, @anilist_id, @mal_id, @anilist_score, @mal_score,
         @external_links, 1, datetime('now')
       )`,
      {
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
      }
    );

    await db.run('UPDATE discovery_candidates SET dismissed = 1 WHERE id = ?', cand.id);
    res.json({ ok: true, animeId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calendar', requireAuth, async (req, res, next) => {
  try {
    const [items, token] = await Promise.all([
      getUpcomingCalendar(req.user.id),
      getOrCreateCalendarToken(req.user.id),
    ]);
    res.json({ items, calendarToken: token });
  } catch (err) {
    next(err);
  }
});

app.post('/api/calendar/refresh', requireAuth, async (req, res) => {
  try {
    const result = await refreshAiringSchedule(req.user.id);
    const items = await getUpcomingCalendar(req.user.id);
    res.json({ ...result, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/calendar/ics', async (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    const userId = await findUserIdByCalendarToken(token);
    if (!userId) return res.status(401).send('Invalid calendar token');
    const ics = await buildCalendarIcs(userId);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="moonlit-anime-episodes.ics"');
    res.send(ics);
  } catch (err) {
    next(err);
  }
});

app.post('/api/notifications/test', requireAdmin, async (_req, res, next) => {
  try {
    const results = await sendNotification({
      eventType: 'test',
      title: 'Moonlit Anime — Test Alert',
      body: 'Notifications are wired up! You will receive airing alerts, weekly discovery drops, and Plex/Jellyfin arrivals here.',
    });
    res.json({ ok: true, results });
  } catch (err) {
    next(err);
  }
});

// Register all v5 platform routes (Profile, Avatars, Jobs, Mapping, Jellyfin, Sonarr/Radarr Acquisition, Sub-Ratings, Rewatches, AI Taste Profile, Feedback, Importers, Lossless Export)
registerV5Routes(app);

// Register all v6 evolution routes (Emby, Multi-Instance, Security, Backups, Lists, Bulk, Goals, Relations, NL Discovery, Analytics, Comparison)
registerV6Routes(app);

// Register Media Center & Unified Media Integration routes (7-State Availability, Multi-Instance Health, Bulk/Franchise Arr, Quality Upgrades, Optional Extras)
registerMediaCenterRoutes(app);

// Initialize Controlled Plugin Runtime + Register Expansion Routes (Onboarding, Social, Shared Lists, Plugins)
initPluginRuntime();
registerExpansionRoutes(app);

// Clean JSON error handler (redacts raw internal 500 exception messages in production)
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Uploaded file exceeds the size limit.' });
  }
  if (req.path.startsWith('/api')) {
    const status = Number(err.status) || 500;
    console.error('[API Error]', req.method, req.path, err.message);
    const isProd = process.env.NODE_ENV === 'production';
    const safeMessage =
      status >= 500 && isProd ? 'Internal server error' : err.message || 'Internal server error';
    return res.status(status).json({ error: safeMessage });
  }
  return next(err);
});

const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use('/assets', express.static(path.join(clientDist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const server = app.listen(PORT, HOST, () => {
  console.log(`Moonlit Anime v${PKG_VERSION} (${DB_DIALECT}) running on http://${HOST}:${PORT}`);
  startBackgroundScheduler().catch((err) => console.error('[Scheduler] Start error:', err.message));
});

let shuttingDown = false;
const gracefulShutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await stopBackgroundScheduler().catch(() => {});
  server.close(() => {
    db.close().finally(() => process.exit(0));
  });
};
process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
