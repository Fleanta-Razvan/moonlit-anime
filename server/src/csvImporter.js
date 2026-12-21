import { parse } from 'csv-parse/sync';
import fs from 'fs';
import db from './db.js';

const ANIME_TITLE_HINTS = [
  /\b(kimi|boku|watashi|ore|kanojo|kareshi|sensei|senpai|kun|chan|san|sama|shonen|shoujo)\b/i,
  /\b(2nd|3rd|4th)\s+season\b/i,
  /\b(seihantai|aharen|horimiya|kaguya|toradora|nisekoi|komi|shikimori|tonikawa|sankarea)\b/i,
  /\b(ova|ona|anime)\b/i,
];

function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[★☆♪♥!?,.:;'"()[\]{}\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseGenres(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((g) => g.trim())
    .filter((g) => g && g.toLowerCase() !== 'animation');
}

function isAnimeRow(row) {
  const mediaType = String(row['Media Type'] || '').trim();
  if (mediaType !== 'Series' && mediaType !== 'Movie') return false;

  const rawGenres = String(row['Genres'] || '');
  if (rawGenres.split(',').some((g) => g.trim().toLowerCase() === 'animation')) {
    return true;
  }

  const isCustom = String(row['Custom'] || '').trim().toLowerCase() === 'yes';
  const title = String(row['Title'] || '').trim();
  return isCustom && ANIME_TITLE_HINTS.some((rx) => rx.test(title));
}

function parseReleaseYear(rawYear) {
  const y = parseInt(String(rawYear || '').trim(), 10);
  if (!Number.isFinite(y) || y < 1950 || y > 2035) return null;
  return y;
}

function parseReleaseDate(rawDate, validYear) {
  if (!rawDate || !validYear) return null;
  const s = String(rawDate).trim();
  if (s.startsWith('4001')) return null;
  return s;
}

function determineWatchStatus(rawStatus, episodesWatched, episodesTotal, format) {
  const statusLower = String(rawStatus || '').trim().toLowerCase();
  if (statusLower === 'completed' || statusLower === 'watched') return 'completed';
  if (statusLower === 'dropped') return 'dropped';
  if (statusLower === 'on hold' || statusLower === 'on_hold' || statusLower === 'paused') return 'on_hold';
  if (format !== 'MOVIE' && episodesWatched > 0) {
    if (episodesTotal && episodesWatched >= episodesTotal) return 'completed';
    return 'watching';
  }
  return 'wishlist';
}

function inferTierFromRating(rating, status) {
  if (status === 'dropped') return 'DROPPED';
  if (status !== 'completed' || !rating) return null;
  if (rating >= 4.5) return 'S';
  if (rating >= 4.0) return 'A+';
  if (rating >= 3.5) return 'A';
  if (rating >= 2.5) return 'B';
  return 'C';
}

export function importLibraryCsvContent(csvContent, filename = 'Library.csv', userId = null) {
  const rows = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    relax_column_count: true,
  });

  if (!rows.length) {
    throw new Error('CSV file is empty or could not be parsed.');
  }

  const firstKeys = Object.keys(rows[0]);
  for (const col of ['Media Type', 'Title', 'Status']) {
    if (!firstKeys.includes(col)) {
      throw new Error(`Invalid CSV format: missing required column "${col}".`);
    }
  }

  const episodesByShow = new Map();
  let nonAnimeExcluded = 0;
  const excludedBreakdown = { Book: 0, Movie: 0, Other: 0 };
  const animeRows = [];

  for (const row of rows) {
    const mediaType = String(row['Media Type'] || '').trim();
    if (mediaType === 'Episode') {
      const showKey = normalizeTitle(row['Show Title'] || '');
      if (showKey) {
        if (!episodesByShow.has(showKey)) episodesByShow.set(showKey, []);
        episodesByShow.get(showKey).push({
          season: Math.max(0, parseInt(row['Season'], 10) || 1),
          episode: parseInt(row['Episode'], 10) || 0,
          title: String(row['Title'] || '').trim(),
          watched: String(row['Status'] || '').trim().toLowerCase() === 'completed' ? 1 : 0,
          watchedAt: row['Date Completed'] || row['Date Added'] || null,
        });
      }
      continue;
    }

    if (isAnimeRow(row)) {
      animeRows.push(row);
    } else {
      nonAnimeExcluded += 1;
      if (mediaType === 'Book') excludedBreakdown.Book += 1;
      else if (mediaType === 'Movie') excludedBreakdown.Movie += 1;
      else excludedBreakdown.Other += 1;
    }
  }

  let animeImported = 0;
  let animeUpdated = 0;
  let episodesImported = 0;

  const findExistingStmt = db.prepare(`
    SELECT * FROM anime
    WHERE (user_id IS @user_id)
      AND (
        (sequel_id IS NOT NULL AND sequel_id = @sequel_id)
        OR (tmdb_id IS NOT NULL AND tmdb_id = @tmdb_id AND format = @format)
        OR (imdb_id IS NOT NULL AND imdb_id = @imdb_id)
        OR lower(title) = lower(@title)
      )
    LIMIT 1
  `);

  const insertAnimeStmt = db.prepare(`
    INSERT INTO anime (
      user_id, title, alt_titles, format, watch_status, tier, airing_status,
      release_year, release_date, episodes_watched, episodes_total,
      seasons_count, current_season, runtime_min, genres, poster_url,
      personal_rating, rated_on, personal_notes, dub_status,
      tmdb_id, imdb_id, trakt_id, sequel_id, external_links,
      is_custom, date_added, date_completed
    ) VALUES (
      @user_id, @title, @alt_titles, @format, @watch_status, @tier, @airing_status,
      @release_year, @release_date, @episodes_watched, @episodes_total,
      @seasons_count, @current_season, @runtime_min, @genres, @poster_url,
      @personal_rating, @rated_on, @personal_notes, @dub_status,
      @tmdb_id, @imdb_id, @trakt_id, @sequel_id, @external_links,
      @is_custom, @date_added, @date_completed
    )
  `);

  const upsertEpisodeStmt = db.prepare(`
    INSERT INTO episodes_progress (anime_id, season_number, episode_number, episode_title, watched, watched_at)
    VALUES (@anime_id, @season_number, @episode_number, @episode_title, @watched, @watched_at)
    ON CONFLICT(anime_id, season_number, episode_number) DO UPDATE SET
      episode_title = COALESCE(NULLIF(excluded.episode_title, ''), episodes_progress.episode_title),
      watched = MAX(episodes_progress.watched, excluded.watched),
      watched_at = COALESCE(episodes_progress.watched_at, excluded.watched_at)
  `);

  const tx = db.transaction(() => {
    for (const row of animeRows) {
      const title = String(row['Title'] || '').trim();
      if (!title) continue;

      const mediaType = String(row['Media Type'] || '').trim();
      const format = mediaType === 'Movie' ? 'MOVIE' : 'TV';
      const releaseYear = parseReleaseYear(row['Release Year']);
      const releaseDate = parseReleaseDate(row['Release Date'], releaseYear);
      const isCustom = String(row['Custom'] || '').trim().toLowerCase() === 'yes' ? 1 : 0;

      const epWatchedRaw = parseInt(row['Episodes Watched'], 10);
      const epTotalRaw = parseInt(row['Episodes Total'], 10);
      const episodesWatched = Number.isFinite(epWatchedRaw) ? epWatchedRaw : 0;
      const episodesTotal =
        Number.isFinite(epTotalRaw) && epTotalRaw > 0
          ? epTotalRaw
          : format === 'MOVIE'
          ? 1
          : null;

      const showEpisodes = episodesByShow.get(normalizeTitle(title)) || [];
      const distinctSeasons = new Set(showEpisodes.filter((e) => e.season > 0).map((e) => e.season));
      const seasonsCount = format === 'MOVIE' ? 1 : distinctSeasons.size || null;
      const currentSeason = distinctSeasons.size ? Math.max(...distinctSeasons) : 1;

      const effectiveWatched = episodesWatched || showEpisodes.filter((e) => e.watched && e.season > 0).length;
      const watchStatus = determineWatchStatus(row['Status'], effectiveWatched, episodesTotal, format);

      const ratingNum = parseFloat(row['Rating']);
      const personalRating = Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : null;
      const inferredTier = inferTierFromRating(personalRating, watchStatus);

      const airingStatus =
        !releaseYear && String(row['Release Year'] || '').trim() === '4001'
          ? 'NOT_YET_RELEASED'
          : 'UNKNOWN';

      const genres = parseGenres(row['Genres']);
      const tmdbId = String(row['TMDB ID'] || '').trim() || null;
      const imdbId = String(row['IMDb ID'] || '').trim() || null;
      const traktId = String(row['Trakt ID'] || '').trim() || null;
      const sequelId = String(row['Sequel ID'] || '').trim() || null;

      const externalLinks = {};
      if (imdbId) externalLinks.imdb = `https://www.imdb.com/title/${imdbId}/`;
      if (tmdbId) {
        externalLinks.tmdb =
          format === 'MOVIE'
            ? `https://www.themoviedb.org/movie/${tmdbId}`
            : `https://www.themoviedb.org/tv/${tmdbId}`;
      }

      const existing = findExistingStmt.get({
        user_id: userId,
        sequel_id: sequelId,
        tmdb_id: tmdbId,
        imdb_id: imdbId,
        format,
        title,
      });

      let animeId;
      if (existing) {
        animeId = existing.id;
        db.prepare(`
          UPDATE anime SET
            poster_url = COALESCE(anime.poster_url, @poster_url),
            tmdb_id = COALESCE(anime.tmdb_id, @tmdb_id),
            imdb_id = COALESCE(anime.imdb_id, @imdb_id),
            trakt_id = COALESCE(anime.trakt_id, @trakt_id),
            sequel_id = COALESCE(anime.sequel_id, @sequel_id),
            personal_rating = COALESCE(anime.personal_rating, @personal_rating),
            tier = COALESCE(anime.tier, @tier),
            episodes_watched = MAX(anime.episodes_watched, @episodes_watched),
            episodes_total = COALESCE(anime.episodes_total, @episodes_total),
            seasons_count = COALESCE(anime.seasons_count, @seasons_count),
            updated_at = datetime('now')
          WHERE id = @id
        `).run({
          id: animeId,
          poster_url: String(row['Cover'] || '').trim() || null,
          tmdb_id: tmdbId,
          imdb_id: imdbId,
          trakt_id: traktId,
          sequel_id: sequelId,
          personal_rating: personalRating,
          tier: inferredTier,
          episodes_watched: effectiveWatched,
          episodes_total: episodesTotal,
          seasons_count: seasonsCount,
        });
        animeUpdated += 1;
      } else {
        const result = insertAnimeStmt.run({
          user_id: userId,
          title,
          alt_titles: JSON.stringify([]),
          format,
          watch_status: watchStatus,
          tier: inferredTier,
          airing_status: airingStatus,
          release_year: releaseYear,
          release_date: releaseDate,
          episodes_watched: format === 'MOVIE' && watchStatus === 'completed' ? 1 : effectiveWatched,
          episodes_total: episodesTotal,
          seasons_count: seasonsCount,
          current_season: currentSeason,
          runtime_min: parseInt(row['Runtime (min)'], 10) || null,
          genres: JSON.stringify(genres),
          poster_url: String(row['Cover'] || '').trim() || null,
          personal_rating: personalRating,
          rated_on: String(row['Rated On'] || '').trim() || null,
          personal_notes: String(row['Notes'] || '').trim(),
          dub_status: 'unknown',
          tmdb_id: tmdbId,
          imdb_id: imdbId,
          trakt_id: traktId,
          sequel_id: sequelId,
          external_links: JSON.stringify(externalLinks),
          is_custom: isCustom,
          date_added: String(row['Date Added'] || '').trim() || new Date().toISOString(),
          date_completed: String(row['Date Completed'] || '').trim() || null,
        });
        animeId = Number(result.lastInsertRowid);
        animeImported += 1;
      }

      for (const ep of showEpisodes) {
        if (ep.episode > 0) {
          upsertEpisodeStmt.run({
            anime_id: animeId,
            season_number: ep.season,
            episode_number: ep.episode,
            episode_title: ep.title,
            watched: ep.watched,
            watched_at: ep.watchedAt,
          });
          episodesImported += 1;
        }
      }
    }

    const summary = {
      totalRows: rows.length,
      animeFoundInCsv: animeRows.length,
      animeImported,
      animeUpdated,
      nonAnimeExcluded,
      excludedBreakdown,
      episodesImported,
    };

    db.prepare(`
      INSERT INTO import_history (
        user_id, filename, imported_at, total_rows, anime_imported,
        anime_updated, non_anime_excluded, episodes_imported, summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      filename,
      new Date().toISOString(),
      rows.length,
      animeImported,
      animeUpdated,
      nonAnimeExcluded,
      episodesImported,
      JSON.stringify(summary)
    );

    return summary;
  });

  return tx();
}

export function importLibraryCsvFile(filePath, userId = null) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const filename = filePath.split(/[\\/]/).pop() || 'Library.csv';
  return importLibraryCsvContent(content, filename, userId);
}
