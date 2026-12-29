import db, { getAllAnimeForUser, safeJsonParse } from './db.js';
import { normalizeProfileMeta } from './auth.js';
import { computeUserAnalytics } from './analytics.js';
import { getGoalsWithProgress } from './lists.js';

export const VALID_VISIBILITIES = new Set(['private', 'friends', 'public']);
export const DEFAULT_PUBLIC_SECTIONS = {
  favorites: false,
  tiers: false,
  stats: false,
  watchlist: false,
  goals: false,
};

function normalizePublicSections(raw) {
  const parsed = typeof raw === 'string' ? safeJsonParse(raw, {}) : raw && typeof raw === 'object' ? raw : {};
  return {
    favorites: Boolean(parsed.favorites),
    tiers: Boolean(parsed.tiers),
    stats: Boolean(parsed.stats),
    watchlist: Boolean(parsed.watchlist),
    goals: Boolean(parsed.goals),
  };
}

function makeHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  return err;
}

function publicUserSummary(row) {
  return {
    id: Number(row.id),
    username: row.username,
    display_name: row.display_name || row.username,
    bio: row.bio || '',
    avatar_url: row.avatar_path
      ? `/api/profile/avatar/${row.id}?v=${encodeURIComponent(row.avatar_updated_at || '1')}`
      : null,
    profile_visibility: row.profile_visibility || 'private',
    created_at: row.created_at,
  };
}

export async function getSocialSettings(userId) {
  const row = await db.get(
    'SELECT id, username, display_name, profile_visibility, public_sections_json FROM users WHERE id = ?',
    userId
  );
  if (!row) throw makeHttpError(404, 'User not found');
  return {
    profile_visibility: VALID_VISIBILITIES.has(row.profile_visibility) ? row.profile_visibility : 'private',
    public_sections: normalizePublicSections(row.public_sections_json),
  };
}

export async function updateSocialSettings(userId, patch = {}) {
  const current = await getSocialSettings(userId);
  const nextVisibility =
    patch.profile_visibility !== undefined
      ? String(patch.profile_visibility).toLowerCase()
      : current.profile_visibility;
  if (!VALID_VISIBILITIES.has(nextVisibility)) {
    throw makeHttpError(400, 'profile_visibility must be private, friends, or public.');
  }
  const nextSections =
    patch.public_sections !== undefined
      ? normalizePublicSections({ ...current.public_sections, ...patch.public_sections })
      : current.public_sections;

  await db.run(
    `UPDATE users SET profile_visibility = ?, public_sections_json = ? WHERE id = ?`,
    nextVisibility,
    JSON.stringify(nextSections),
    userId
  );
  return {
    profile_visibility: nextVisibility,
    public_sections: nextSections,
  };
}

async function getRelationshipBetween(userA, userB) {
  if (Number(userA) === Number(userB)) return { status: 'self', row: null };
  const rows = await db.all(
    `SELECT * FROM friendships
     WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    Number(userA),
    Number(userB),
    Number(userB),
    Number(userA)
  );
  const blocked = rows.find((r) => r.status === 'blocked');
  if (blocked) {
    return {
      status: 'blocked',
      blockedByMe: Number(blocked.requester_id) === Number(userA),
      row: blocked,
    };
  }
  const accepted = rows.find((r) => r.status === 'accepted');
  if (accepted) return { status: 'accepted', row: accepted };
  const pending = rows.find((r) => r.status === 'pending');
  if (pending) {
    return {
      status: 'pending',
      direction: Number(pending.requester_id) === Number(userA) ? 'outgoing' : 'incoming',
      row: pending,
    };
  }
  return { status: 'none', row: null };
}

export async function searchUsersByUsername(viewerId, query) {
  const q = String(query || '').trim().toLowerCase();
  if (q.length < 2) return [];
  const like = `%${q}%`;
  const rows = await db.all(
    `SELECT id, username, display_name, bio, avatar_path, avatar_updated_at, profile_visibility, created_at
     FROM users
     WHERE id != ? AND (LOWER(username) LIKE ? OR LOWER(display_name) LIKE ?)
     ORDER BY username ASC
     LIMIT 20`,
    viewerId,
    like,
    like
  );

  const results = [];
  for (const r of rows) {
    const rel = await getRelationshipBetween(viewerId, r.id);
    if (rel.status === 'blocked') continue;
    results.push({
      ...publicUserSummary(r),
      friendship_status: rel.status,
      friendship_direction: rel.direction || null,
      is_friend: rel.status === 'accepted',
    });
  }
  return results;
}

export async function listSocialOverview(userId) {
  const [settings, rows] = await Promise.all([
    getSocialSettings(userId),
    db.all(
      `SELECT f.*,
              u1.username AS req_username, u1.display_name AS req_display_name, u1.bio AS req_bio,
              u1.avatar_path AS req_avatar_path, u1.avatar_updated_at AS req_avatar_updated_at, u1.profile_visibility AS req_visibility,
              u2.username AS add_username, u2.display_name AS add_display_name, u2.bio AS add_bio,
              u2.avatar_path AS add_avatar_path, u2.avatar_updated_at AS add_avatar_updated_at, u2.profile_visibility AS add_visibility
       FROM friendships f
       JOIN users u1 ON u1.id = f.requester_id
       JOIN users u2 ON u2.id = f.addressee_id
       WHERE f.requester_id = ? OR f.addressee_id = ?
       ORDER BY f.updated_at DESC`,
      userId,
      userId
    ),
  ]);

  const friends = [];
  const incomingRequests = [];
  const outgoingRequests = [];
  const blockedUsers = [];

  for (const r of rows) {
    const isRequester = Number(r.requester_id) === Number(userId);
    const other = isRequester
      ? {
          id: Number(r.addressee_id),
          username: r.add_username,
          display_name: r.add_display_name || r.add_username,
          bio: r.add_bio || '',
          avatar_url: r.add_avatar_path
            ? `/api/profile/avatar/${r.addressee_id}?v=${encodeURIComponent(r.add_avatar_updated_at || '1')}`
            : null,
          profile_visibility: r.add_visibility || 'private',
        }
      : {
          id: Number(r.requester_id),
          username: r.req_username,
          display_name: r.req_display_name || r.req_username,
          bio: r.req_bio || '',
          avatar_url: r.req_avatar_path
            ? `/api/profile/avatar/${r.requester_id}?v=${encodeURIComponent(r.req_avatar_updated_at || '1')}`
            : null,
          profile_visibility: r.req_visibility || 'private',
        };

    if (r.status === 'accepted') {
      friends.push({ friendship_id: Number(r.id), since: r.updated_at, user: other });
    } else if (r.status === 'pending') {
      if (isRequester) {
        outgoingRequests.push({ friendship_id: Number(r.id), created_at: r.created_at, user: other });
      } else {
        incomingRequests.push({ friendship_id: Number(r.id), created_at: r.created_at, user: other });
      }
    } else if (r.status === 'blocked' && isRequester) {
      blockedUsers.push({ friendship_id: Number(r.id), blocked_at: r.updated_at, user: other });
    }
  }

  return {
    settings,
    friends,
    incomingRequests,
    outgoingRequests,
    blockedUsers,
  };
}

export async function sendFriendRequest(requesterId, targetUsername) {
  const uname = String(targetUsername || '').trim().toLowerCase();
  if (!uname) throw makeHttpError(400, 'Username is required.');
  const target = await db.get('SELECT id, username, display_name FROM users WHERE LOWER(username) = ?', uname);
  if (!target) throw makeHttpError(404, 'User not found.');
  if (Number(target.id) === Number(requesterId)) {
    throw makeHttpError(400, 'You cannot send a friend request to yourself.');
  }

  const rel = await getRelationshipBetween(requesterId, target.id);
  if (rel.status === 'blocked') {
    throw makeHttpError(403, 'Unable to send a friend request to this user.');
  }
  if (rel.status === 'accepted') {
    return { ok: true, status: 'accepted', alreadyFriends: true };
  }
  if (rel.status === 'pending') {
    if (rel.direction === 'incoming') {
      // Mutual request auto-accepts cleanly
      await db.run(
        `UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`,
        rel.row.id
      );
      return { ok: true, status: 'accepted', autoAccepted: true };
    }
    return { ok: true, status: 'pending', alreadyPending: true };
  }

  const id = await db.insertReturningId(
    `INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')`,
    requesterId,
    target.id
  );
  return { ok: true, id, status: 'pending', target: { id: Number(target.id), username: target.username } };
}

export async function respondFriendRequest(userId, friendshipId, action) {
  const row = await db.get(
    'SELECT * FROM friendships WHERE id = ? AND addressee_id = ? AND status = ?',
    Number(friendshipId),
    userId,
    'pending'
  );
  if (!row) throw makeHttpError(404, 'Pending friend request not found.');
  const act = String(action || '').toLowerCase();
  if (act === 'accept') {
    await db.run(
      `UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`,
      row.id
    );
    return { ok: true, status: 'accepted' };
  }
  if (act === 'reject' || act === 'decline') {
    await db.run('DELETE FROM friendships WHERE id = ?', row.id);
    return { ok: true, status: 'rejected' };
  }
  throw makeHttpError(400, 'action must be accept or reject.');
}

export async function removeFriend(userId, otherUserId) {
  const res = await db.run(
    `DELETE FROM friendships
     WHERE status IN ('accepted', 'pending')
       AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`,
    userId,
    Number(otherUserId),
    Number(otherUserId),
    userId
  );
  return { ok: true, removed: res.changes > 0 };
}

export async function blockUser(userId, targetUserId) {
  const targetId = Number(targetUserId);
  if (!targetId || targetId === Number(userId)) {
    throw makeHttpError(400, 'Invalid target user.');
  }
  const target = await db.get('SELECT id FROM users WHERE id = ?', targetId);
  if (!target) throw makeHttpError(404, 'User not found.');

  await db.transaction(async (tx) => {
    // Remove any existing friendship records in either direction
    await tx.run(
      `DELETE FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
      userId,
      targetId,
      targetId,
      userId
    );
    await tx.run(
      `INSERT INTO friendships (requester_id, addressee_id, status, updated_at)
       VALUES (?, ?, 'blocked', datetime('now'))`,
      userId,
      targetId
    );
    // Revoke shared list access in both directions cleanly
    await tx.run(
      `DELETE FROM shared_list_members
       WHERE user_id = ? AND list_id IN (SELECT id FROM custom_lists WHERE user_id = ?)`,
      targetId,
      userId
    );
    await tx.run(
      `DELETE FROM shared_list_members
       WHERE user_id = ? AND list_id IN (SELECT id FROM custom_lists WHERE user_id = ?)`,
      userId,
      targetId
    );
  });
  return { ok: true, blocked: true };
}

export async function unblockUser(userId, targetUserId) {
  const res = await db.run(
    `DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'blocked'`,
    userId,
    Number(targetUserId)
  );
  return { ok: true, unblocked: res.changes > 0 };
}

export async function reportUser(reporterId, targetUserId, { reason = '', detail = '' } = {}) {
  const targetId = Number(targetUserId);
  if (!targetId || targetId === Number(reporterId)) {
    throw makeHttpError(400, 'Invalid user to report.');
  }
  const cleanReason = String(reason || '').trim().slice(0, 80);
  if (!cleanReason) throw makeHttpError(400, 'Provide a reason for reporting.');
  const id = await db.insertReturningId(
    `INSERT INTO user_reports (reporter_id, target_user_id, reason, detail) VALUES (?, ?, ?, ?)`,
    reporterId,
    targetId,
    cleanReason,
    String(detail || '').trim().slice(0, 1000)
  );
  return { ok: true, id };
}

function computeTasteOverlap(viewerAnime, targetAnime) {
  if (!viewerAnime.length || !targetAnime.length) return null;
  const vByKey = new Map();
  for (const a of viewerAnime) {
    const key = a.anilist_id ? `al:${a.anilist_id}` : `t:${String(a.title || '').toLowerCase()}`;
    vByKey.set(key, a);
  }
  const sharedTitles = [];
  let ratingAgreementSum = 0;
  let ratingAgreementCount = 0;
  for (const b of targetAnime) {
    const key = b.anilist_id ? `al:${b.anilist_id}` : `t:${String(b.title || '').toLowerCase()}`;
    const a = vByKey.get(key);
    if (a) {
      sharedTitles.push({ title: b.title, poster_url: b.poster_url, anilist_id: b.anilist_id });
      const rA = Number(a.weighted_score ?? a.personal_rating ?? 0);
      const rB = Number(b.weighted_score ?? b.personal_rating ?? 0);
      if (rA > 0 && rB > 0) {
        ratingAgreementSum += Math.max(0, 1 - Math.abs(rA - rB) / 10);
        ratingAgreementCount += 1;
      }
    }
  }
  // Genre Jaccard similarity
  const vGenres = new Set(viewerAnime.flatMap((a) => a.genres || []));
  const tGenres = new Set(targetAnime.flatMap((a) => a.genres || []));
  const sharedGenres = [...vGenres].filter((g) => tGenres.has(g));
  const unionSize = new Set([...vGenres, ...tGenres]).size;
  const genreSim = unionSize > 0 ? sharedGenres.length / unionSize : 0;
  const ratingSim = ratingAgreementCount > 0 ? ratingAgreementSum / ratingAgreementCount : genreSim;
  const pct = Math.round(Math.min(99, Math.max(5, (genreSim * 0.45 + ratingSim * 0.55) * 100)));
  return {
    compatibilityPct: pct,
    sharedAnimeCount: sharedTitles.length,
    sharedAnimeSample: sharedTitles.slice(0, 8),
    sharedGenres: sharedGenres.slice(0, 8),
  };
}

/**
 * Strictly opt-in profile view.
 * NEVER exposes private diary entries, personal notes, watch history, or credentials.
 */
export async function getPublicProfile(viewerId, username, { previewAs = null } = {}) {
  const uname = String(username || '').trim().toLowerCase();
  const target = await db.get(
    `SELECT id, username, display_name, bio, avatar_path, avatar_updated_at,
            profile_theme, accent_color, profile_visibility, public_sections_json, profile_meta_json, created_at
     FROM users WHERE LOWER(username) = ?`,
    uname
  );
  if (!target) throw makeHttpError(404, 'Profile not found.');

  const isSelf = Number(target.id) === Number(viewerId);
  const rel = await getRelationshipBetween(viewerId, target.id);
  if (!isSelf && rel.status === 'blocked') {
    throw makeHttpError(403, 'This profile is not accessible.');
  }

  const visibility = VALID_VISIBILITIES.has(target.profile_visibility) ? target.profile_visibility : 'private';
  if (!isSelf) {
    if (visibility === 'private') {
      throw makeHttpError(403, 'This profile is private.');
    }
    if (visibility === 'friends' && rel.status !== 'accepted') {
      throw makeHttpError(403, 'This profile is visible to friends only.');
    }
  }

  const activePreviewMode =
    isSelf && (previewAs === 'friend' || previewAs === 'public') ? previewAs : null;

  let wouldBeVisible = true;
  let blockedReason = null;
  if (activePreviewMode === 'friend') {
    if (visibility === 'private') {
      wouldBeVisible = false;
      blockedReason = 'Your profile is currently Private. Friends cannot open it until you switch visibility to Friends or Public.';
    }
  } else if (activePreviewMode === 'public') {
    if (visibility === 'private') {
      wouldBeVisible = false;
      blockedReason = 'Your profile is currently Private. Anyone opening your link will see a private-profile notice until you switch visibility to Public.';
    } else if (visibility === 'friends') {
      wouldBeVisible = false;
      blockedReason = 'Your profile is set to Friends only. Accepted friends can view it, while non-friends opening your link will see a friends-only notice.';
    }
  }

  const sections = normalizePublicSections(target.public_sections_json);
  const profileMeta = normalizeProfileMeta(safeJsonParse(target.profile_meta_json, {}));
  const needsAnimeList =
    sections.favorites ||
    sections.tiers ||
    sections.watchlist ||
    (profileMeta.banner_style === 'anime' && profileMeta.banner_anime_id) ||
    profileMeta.pinned_anime_ids.length > 0;
  const targetAnime = needsAnimeList ? await getAllAnimeForUser(target.id) : [];
  const animeById = new Map(targetAnime.map((a) => [Number(a.id), a]));

  const bannerAnime =
    profileMeta.banner_style === 'anime' && profileMeta.banner_anime_id
      ? animeById.get(Number(profileMeta.banner_anime_id)) || null
      : null;

  const sanitizeAnimePublic = (a) => ({
    id: a.id,
    anilist_id: a.anilist_id,
    title: a.title,
    poster_url: a.poster_url,
    banner_url: a.banner_url || null,
    format: a.format,
    release_year: a.release_year,
    genres: a.genres || [],
    watch_status: a.watch_status,
    tier: a.tier,
    rating: a.weighted_score ?? a.personal_rating ?? null,
    episodes_watched: a.episodes_watched,
    episodes_total: a.episodes_total,
  });

  const pinnedShowcase = profileMeta.pinned_anime_ids
    .map((id) => animeById.get(Number(id)))
    .filter(Boolean)
    .slice(0, 6)
    .map(sanitizeAnimePublic);

  const payload = {
    profile: {
      ...publicUserSummary(target),
      profile_theme: target.profile_theme || 'midnight',
      accent_color: target.accent_color || 'violet',
      tagline: profileMeta.tagline,
      status_badge: profileMeta.status_badge,
      watching_mood: profileMeta.watching_mood,
      favorite_character: profileMeta.favorite_character,
      favorite_studio: profileMeta.favorite_studio,
      favorite_quote: profileMeta.favorite_quote,
      avatar_frame: profileMeta.avatar_frame,
      location: profileMeta.location,
      banner_style: profileMeta.banner_style,
      banner_anime_id: profileMeta.banner_anime_id,
      banner_url: bannerAnime ? bannerAnime.banner_url || bannerAnime.poster_url || null : null,
      favorite_genres: profileMeta.favorite_genres,
      social_links: profileMeta.social_links,
    },
    is_self: isSelf,
    preview_mode: activePreviewMode,
    would_be_visible_to_viewer: wouldBeVisible,
    blocked_reason: blockedReason,
    share_path: `/?profile=${encodeURIComponent(target.username)}`,
    relationship: rel.status,
    enabled_sections: sections,
    sections: {},
    taste_compatibility: null,
  };

  if (sections.favorites) {
    if (pinnedShowcase.length > 0) {
      payload.sections.pinned_showcase = pinnedShowcase;
    }
    payload.sections.favorites = targetAnime
      .filter((a) => a.tier === 'S' || Number(a.weighted_score ?? a.personal_rating ?? 0) >= 8.5)
      .sort((a, b) => Number(b.weighted_score ?? b.personal_rating ?? 0) - Number(a.weighted_score ?? a.personal_rating ?? 0))
      .slice(0, 12)
      .map(sanitizeAnimePublic);
  }

  if (sections.tiers) {
    const grouped = { S: [], 'A+': [], A: [], B: [], C: [] };
    for (const a of targetAnime) {
      if (a.tier && grouped[a.tier]) grouped[a.tier].push(sanitizeAnimePublic(a));
    }
    payload.sections.tiers = grouped;
  }

  if (sections.watchlist) {
    payload.sections.watchlist = targetAnime
      .filter((a) => a.watch_status === 'watching' || a.watch_status === 'wishlist')
      .slice(0, 40)
      .map(sanitizeAnimePublic);
  }

  if (sections.stats) {
    const analytics = await computeUserAnalytics(target.id, { preset: 'all' });
    payload.sections.stats = {
      overview: {
        totalAnime: analytics.overview.totalAnime,
        completedCount: analytics.overview.completedCount,
        episodesWatched: analytics.overview.totalEpisodesWatched ?? analytics.overview.episodesWatched ?? 0,
        estimatedHours: analytics.overview.estimatedHours,
        averageRating: analytics.overview.averageRating,
        completionRatePct: analytics.overview.completionRatePct,
      },
      topGenres: (analytics.distributions.genres || []).slice(0, 6),
      streaks: analytics.streaks,
    };
  }

  if (sections.goals) {
    payload.sections.goals = await getGoalsWithProgress(target.id);
  }

  if (!isSelf && (sections.favorites || sections.tiers)) {
    const viewerAnime = await getAllAnimeForUser(viewerId);
    payload.taste_compatibility = computeTasteOverlap(viewerAnime, targetAnime);
  }

  return payload;
}

// =========================================================================
// COLLABORATIVE SHARED LISTS (extending custom_lists with Owner/Editor/Viewer RBAC)
// =========================================================================

async function recordSharedListAudit(listId, actorUserId, action, detail = {}) {
  await db.run(
    `INSERT INTO shared_list_audit (list_id, actor_user_id, action, detail_json)
     VALUES (?, ?, ?, ?)`,
    Number(listId),
    actorUserId ? Number(actorUserId) : null,
    String(action).slice(0, 64),
    JSON.stringify(detail || {})
  );
}

async function resolveSharedListAccess(userId, listId) {
  const list = await db.get(
    `SELECT cl.*, u.username AS owner_username, u.display_name AS owner_display_name
     FROM custom_lists cl
     JOIN users u ON u.id = cl.user_id
     WHERE cl.id = ?`,
    Number(listId)
  );
  if (!list) throw makeHttpError(404, 'Shared list not found.');

  if (Number(list.user_id) === Number(userId)) {
    return { list, role: 'owner', status: 'accepted' };
  }
  const membership = await db.get(
    `SELECT * FROM shared_list_members WHERE list_id = ? AND user_id = ?`,
    Number(listId),
    userId
  );
  if (!membership) {
    throw makeHttpError(403, 'You do not have access to this shared list.');
  }
  return { list, role: membership.role, status: membership.status, membership };
}

export async function listAccessibleSharedLists(userId) {
  const [owned, memberRows] = await Promise.all([
    db.all(
      `SELECT cl.*, u.username AS owner_username, u.display_name AS owner_display_name,
              (SELECT COUNT(*) FROM custom_list_items cli WHERE cli.list_id = cl.id) AS item_count,
              (SELECT COUNT(*) FROM shared_list_members slm WHERE slm.list_id = cl.id AND slm.status = 'accepted') AS member_count,
              (SELECT COUNT(*) FROM shared_list_members slm WHERE slm.list_id = cl.id AND slm.status = 'pending') AS pending_invites
       FROM custom_lists cl
       JOIN users u ON u.id = cl.user_id
       WHERE cl.user_id = ? AND cl.is_smart = 0
       ORDER BY cl.updated_at DESC, cl.id DESC`,
      userId
    ),
    db.all(
      `SELECT cl.*, u.username AS owner_username, u.display_name AS owner_display_name,
              slm.role AS my_role, slm.status AS my_status, slm.id AS membership_id,
              (SELECT COUNT(*) FROM custom_list_items cli WHERE cli.list_id = cl.id) AS item_count,
              (SELECT COUNT(*) FROM shared_list_members m2 WHERE m2.list_id = cl.id AND m2.status = 'accepted') AS member_count
       FROM shared_list_members slm
       JOIN custom_lists cl ON cl.id = slm.list_id
       JOIN users u ON u.id = cl.user_id
       WHERE slm.user_id = ?
       ORDER BY slm.updated_at DESC`,
      userId
    ),
  ]);

  return {
    ownedLists: owned.map((l) => ({
      id: Number(l.id),
      name: l.name,
      description: l.description || '',
      icon: l.icon || 'bookmark',
      color: l.color || 'violet',
      owner_id: Number(l.user_id),
      owner_username: l.owner_username,
      owner_display_name: l.owner_display_name || l.owner_username,
      role: 'owner',
      status: 'accepted',
      item_count: Number(l.item_count || 0),
      member_count: Number(l.member_count || 0) + 1,
      pending_invites: Number(l.pending_invites || 0),
      updated_at: l.updated_at,
    })),
    sharedWithMe: memberRows.map((l) => ({
      id: Number(l.id),
      membership_id: Number(l.membership_id),
      name: l.name,
      description: l.description || '',
      icon: l.icon || 'bookmark',
      color: l.color || 'violet',
      owner_id: Number(l.user_id),
      owner_username: l.owner_username,
      owner_display_name: l.owner_display_name || l.owner_username,
      role: l.my_role,
      status: l.my_status,
      item_count: Number(l.item_count || 0),
      member_count: Number(l.member_count || 0) + 1,
      updated_at: l.updated_at,
    })),
  };
}

export async function inviteListMember(ownerId, listId, { username, role = 'viewer' } = {}) {
  const access = await resolveSharedListAccess(ownerId, listId);
  if (access.role !== 'owner') {
    throw makeHttpError(403, 'Only the list owner can invite collaborators.');
  }
  if (access.list.is_smart) {
    throw makeHttpError(400, 'Smart lists cannot be shared collaboratively; create a standard list instead.');
  }
  const cleanRole = String(role || 'viewer').toLowerCase();
  if (!['editor', 'viewer'].includes(cleanRole)) {
    throw makeHttpError(400, 'Role must be editor or viewer.');
  }
  const target = await db.get(
    'SELECT id, username, display_name FROM users WHERE LOWER(username) = ?',
    String(username || '').trim().toLowerCase()
  );
  if (!target) throw makeHttpError(404, 'Collaborator username not found.');
  if (Number(target.id) === Number(ownerId)) {
    throw makeHttpError(400, 'You are already the owner of this list.');
  }
  const rel = await getRelationshipBetween(ownerId, target.id);
  if (rel.status === 'blocked') {
    throw makeHttpError(403, 'Cannot invite this user.');
  }

  await db.run(
    `INSERT INTO shared_list_members (list_id, user_id, role, invited_by, status, updated_at)
     VALUES (?, ?, ?, ?, 'pending', datetime('now'))
     ON CONFLICT(list_id, user_id) DO UPDATE SET
       role = excluded.role,
       invited_by = excluded.invited_by,
       updated_at = datetime('now')`,
    Number(listId),
    target.id,
    cleanRole,
    ownerId
  );

  await recordSharedListAudit(listId, ownerId, 'member_invited', {
    target_user_id: Number(target.id),
    target_username: target.username,
    role: cleanRole,
  });

  return { ok: true, invited: { user_id: Number(target.id), username: target.username, role: cleanRole } };
}

export async function respondListInvite(userId, listId, accept) {
  const existing = await db.get(
    `SELECT * FROM shared_list_members WHERE list_id = ? AND user_id = ? AND status = 'pending'`,
    Number(listId),
    userId
  );
  if (!existing) throw makeHttpError(404, 'Pending list invitation not found.');
  if (accept) {
    await db.run(
      `UPDATE shared_list_members SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`,
      existing.id
    );
    await recordSharedListAudit(listId, userId, 'invite_accepted', { role: existing.role });
    return { ok: true, status: 'accepted' };
  }
  await db.run('DELETE FROM shared_list_members WHERE id = ?', existing.id);
  await recordSharedListAudit(listId, userId, 'invite_declined', {});
  return { ok: true, status: 'declined' };
}

export async function updateListMemberRole(ownerId, listId, targetUserId, role) {
  const access = await resolveSharedListAccess(ownerId, listId);
  if (access.role !== 'owner') {
    throw makeHttpError(403, 'Only the list owner can change collaborator roles.');
  }
  const cleanRole = String(role || '').toLowerCase();
  if (!['editor', 'viewer'].includes(cleanRole)) {
    throw makeHttpError(400, 'Role must be editor or viewer.');
  }
  const res = await db.run(
    `UPDATE shared_list_members SET role = ?, updated_at = datetime('now')
     WHERE list_id = ? AND user_id = ?`,
    cleanRole,
    Number(listId),
    Number(targetUserId)
  );
  if (res.changes === 0) throw makeHttpError(404, 'Collaborator not found.');
  await recordSharedListAudit(listId, ownerId, 'role_updated', {
    target_user_id: Number(targetUserId),
    role: cleanRole,
  });
  return { ok: true, role: cleanRole };
}

export async function removeListMember(actorUserId, listId, targetUserId) {
  const access = await resolveSharedListAccess(actorUserId, listId);
  const isSelfLeave = Number(actorUserId) === Number(targetUserId) && access.role !== 'owner';
  if (access.role !== 'owner' && !isSelfLeave) {
    throw makeHttpError(403, 'Only the list owner can remove other collaborators.');
  }
  const res = await db.run(
    `DELETE FROM shared_list_members WHERE list_id = ? AND user_id = ?`,
    Number(listId),
    Number(targetUserId)
  );
  if (res.changes === 0) throw makeHttpError(404, 'Collaborator not found.');
  await recordSharedListAudit(listId, actorUserId, isSelfLeave ? 'member_left' : 'member_removed', {
    target_user_id: Number(targetUserId),
  });
  return { ok: true, removed: true };
}

export async function getSharedListDetail(userId, listId) {
  const access = await resolveSharedListAccess(userId, listId);
  if (access.role !== 'owner' && access.status !== 'accepted') {
    throw makeHttpError(403, 'Accept the list invitation before viewing this shared list.');
  }

  const [items, members, comments, audit] = await Promise.all([
    db.all(
      `SELECT cli.anime_id, cli.position, cli.note, cli.added_at,
              a.title, a.poster_url, a.format, a.release_year, a.anilist_id,
              a.episodes_total, a.genres, a.tier
       FROM custom_list_items cli
       JOIN anime a ON a.id = cli.anime_id
       WHERE cli.list_id = ?
       ORDER BY cli.position ASC, cli.id ASC`,
      Number(listId)
    ),
    db.all(
      `SELECT slm.id, slm.user_id, slm.role, slm.status, slm.created_at,
              u.username, u.display_name, u.avatar_path, u.avatar_updated_at
       FROM shared_list_members slm
       JOIN users u ON u.id = slm.user_id
       WHERE slm.list_id = ?
       ORDER BY slm.status ASC, slm.role ASC`,
      Number(listId)
    ),
    db.all(
      `SELECT c.id, c.anime_id, c.user_id, c.body, c.created_at,
              u.username, u.display_name, a.title AS anime_title
       FROM shared_list_comments c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN anime a ON a.id = c.anime_id
       WHERE c.list_id = ?
       ORDER BY c.created_at DESC
       LIMIT 60`,
      Number(listId)
    ),
    db.all(
      `SELECT au.id, au.action, au.detail_json, au.created_at,
              u.username AS actor_username, u.display_name AS actor_display_name
       FROM shared_list_audit au
       LEFT JOIN users u ON u.id = au.actor_user_id
       WHERE au.list_id = ?
       ORDER BY au.created_at DESC
       LIMIT 40`,
      Number(listId)
    ),
  ]);

  return {
    list: {
      id: Number(access.list.id),
      name: access.list.name,
      description: access.list.description || '',
      icon: access.list.icon || 'bookmark',
      color: access.list.color || 'violet',
      owner_id: Number(access.list.user_id),
      owner_username: access.list.owner_username,
      owner_display_name: access.list.owner_display_name || access.list.owner_username,
      my_role: access.role,
      can_edit: access.role === 'owner' || access.role === 'editor',
    },
    items: items.map((it) => ({
      anime_id: Number(it.anime_id),
      title: it.title,
      poster_url: it.poster_url,
      format: it.format,
      release_year: it.release_year,
      anilist_id: it.anilist_id,
      episodes_total: it.episodes_total,
      genres: safeJsonParse(it.genres, []),
      note: it.note || '',
      added_at: it.added_at,
    })),
    members: members.map((m) => ({
      id: Number(m.id),
      user_id: Number(m.user_id),
      username: m.username,
      display_name: m.display_name || m.username,
      avatar_url: m.avatar_path
        ? `/api/profile/avatar/${m.user_id}?v=${encodeURIComponent(m.avatar_updated_at || '1')}`
        : null,
      role: m.role,
      status: m.status,
      created_at: m.created_at,
    })),
    comments: comments.map((c) => ({
      id: Number(c.id),
      anime_id: c.anime_id ? Number(c.anime_id) : null,
      anime_title: c.anime_title || null,
      user_id: Number(c.user_id),
      username: c.username,
      display_name: c.display_name || c.username,
      body: c.body,
      created_at: c.created_at,
    })),
    audit: audit.map((a) => ({
      id: Number(a.id),
      action: a.action,
      detail: safeJsonParse(a.detail_json, {}),
      actor_username: a.actor_username || 'system',
      actor_display_name: a.actor_display_name || a.actor_username || 'System',
      created_at: a.created_at,
    })),
  };
}

export async function addAnimeToSharedList(userId, listId, { animeId, note = '' } = {}) {
  const access = await resolveSharedListAccess(userId, listId);
  if (access.role !== 'owner' && !(access.role === 'editor' && access.status === 'accepted')) {
    throw makeHttpError(403, 'Only list owners and accepted editors can add anime to this list.');
  }
  const aid = Number(animeId);
  if (!aid) throw makeHttpError(400, 'animeId is required.');
  // Ensure the anime belongs to either the actor or the list owner (prevents referencing strangers' records)
  const anime = await db.get(
    'SELECT id, title FROM anime WHERE id = ? AND user_id IN (?, ?)',
    aid,
    userId,
    Number(access.list.user_id)
  );
  if (!anime) throw makeHttpError(404, 'Anime not found in accessible library.');

  const res = await db.run(
    `INSERT INTO custom_list_items (list_id, anime_id, position, note)
     VALUES (?, ?, 0, ?)
     ON CONFLICT(list_id, anime_id) DO UPDATE SET note = excluded.note`,
    Number(listId),
    aid,
    String(note || '').trim().slice(0, 300)
  );
  await db.run(`UPDATE custom_lists SET updated_at = datetime('now') WHERE id = ?`, Number(listId));
  await recordSharedListAudit(listId, userId, 'item_added', { anime_id: aid, title: anime.title });
  return { ok: true, added: res.changes > 0, anime_id: aid, title: anime.title };
}

export async function removeAnimeFromSharedList(userId, listId, animeId) {
  const access = await resolveSharedListAccess(userId, listId);
  if (access.role !== 'owner' && !(access.role === 'editor' && access.status === 'accepted')) {
    throw makeHttpError(403, 'Only list owners and accepted editors can remove anime from this list.');
  }
  const res = await db.run(
    'DELETE FROM custom_list_items WHERE list_id = ? AND anime_id = ?',
    Number(listId),
    Number(animeId)
  );
  if (res.changes > 0) {
    await db.run(`UPDATE custom_lists SET updated_at = datetime('now') WHERE id = ?`, Number(listId));
    await recordSharedListAudit(listId, userId, 'item_removed', { anime_id: Number(animeId) });
  }
  return { ok: true, removed: res.changes > 0 };
}

export async function addSharedListComment(userId, listId, { animeId = null, body = '' } = {}) {
  const access = await resolveSharedListAccess(userId, listId);
  if (access.role !== 'owner' && access.status !== 'accepted') {
    throw makeHttpError(403, 'You must be an accepted collaborator to comment.');
  }
  const cleanBody = String(body || '').trim().slice(0, 1200);
  if (!cleanBody) throw makeHttpError(400, 'Comment body cannot be empty.');
  const aid = animeId ? Number(animeId) : null;
  if (aid) {
    const inList = await db.get(
      'SELECT id FROM custom_list_items WHERE list_id = ? AND anime_id = ?',
      Number(listId),
      aid
    );
    if (!inList) throw makeHttpError(400, 'Referenced anime is not in this shared list.');
  }
  const id = await db.insertReturningId(
    `INSERT INTO shared_list_comments (list_id, anime_id, user_id, body) VALUES (?, ?, ?, ?)`,
    Number(listId),
    aid,
    userId,
    cleanBody
  );
  await recordSharedListAudit(listId, userId, 'comment_added', { comment_id: id, anime_id: aid });
  return { ok: true, id };
}
