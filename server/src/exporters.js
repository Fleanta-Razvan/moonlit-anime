import { DROP_REASON_CHIPS, GENRE_PROFILES } from './tasteRubric.js';

const CHIP_MAP = new Map(DROP_REASON_CHIPS.map((c) => [c.id, c.label]));

function escapeCsv(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildTasteMarkdown(user, data) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const { idealDimsByGenre, counts, dropReasonCounts } = data.tierSummary;

  const lines = [
    `# Anime Taste Profile — ${user.display_name}`,
    ``,
    `> Exported from **Moonlit Anime** on ${dateStr}`,
    `> Anchored shows: **${data.counts.totalAnchored}** · Watchable queue: **${data.counts.eligibleQueue}** · Hidden (no EN dub): **${data.counts.hiddenNoDub}**`,
    ``,
    `---`,
    ``,
    `## 1. Target S-Tier Taste DNA (per genre)`,
    ``,
    `### Active Dealbreaker Rules`,
    `- Hard-hide anime with no English dub: **${data.dealbreakers.hide_no_dub ? 'ON' : 'OFF'}**`,
    `- Penalize slow-burn stalemates (24+ eps): **${data.dealbreakers.penalize_slow_burn ? 'ON' : 'OFF'}**`,
    `- Penalize high cringe / expressionless comedy: **${data.dealbreakers.penalize_cringe ? 'ON' : 'OFF'}**`,
    `- Penalize missing romantic milestones: **${data.dealbreakers.penalize_no_milestones ? 'ON' : 'OFF'}**`,
    `- Penalize repetitive episodic loops: **${data.dealbreakers.penalize_episodic_loop ? 'ON' : 'OFF'}**`,
    `- Penalize excessive fanservice / ecchi: **${data.dealbreakers.penalize_fanservice ? 'ON' : 'OFF'}**`,
    `- Penalize harem / love-triangle fatigue: **${data.dealbreakers.penalize_harem ? 'ON' : 'OFF'}**`,
    `- Penalize incomplete / no ending: **${data.dealbreakers.penalize_incomplete ? 'ON' : 'OFF'}**`,
    `- Penalize excessive gore: **${data.dealbreakers.penalize_gore ? 'ON' : 'OFF'}**`,
    `- Penalize distracting CGI: **${data.dealbreakers.penalize_cgi ? 'ON' : 'OFF'}**`,
    `- Penalize filler / dragged arcs: **${data.dealbreakers.penalize_filler ? 'ON' : 'OFF'}**`,
    ``,
  ];

  // One ideal-dimension table per genre the user actually has anchors for.
  let genreTableCount = 0;
  for (const [key, dims] of Object.entries(idealDimsByGenre || {})) {
    const profile = GENRE_PROFILES[key];
    if (!profile) continue;
    genreTableCount += 1;
    lines.push(`### ${profile.label}`, ``, `| Dimension | Target (0–10) |`, `| :--- | :---: |`);
    for (const def of profile.dimDefs) {
      const val = Number(dims?.[def.key] ?? (def.inverted ? 2 : 8.2)).toFixed(1);
      lines.push(`| ${def.label}${def.inverted ? ' *(lower is better)*' : ''} | ${val}/10 |`);
    }
    lines.push(``);
  }
  if (genreTableCount === 0) {
    lines.push(`_No genre anchors yet — rate a few S/A+ shows to calibrate your taste DNA._`, ``);
  }

  const activeDrops = Object.entries(dropReasonCounts || {}).filter(([, c]) => c > 0);
  if (activeDrops.length > 0) {
    lines.push(`### Learned Drop Triggers`);
    for (const [id, count] of activeDrops) {
      lines.push(`- **${CHIP_MAP.get(id) || id}** (×${count})`);
    }
    lines.push(``);
  }

  lines.push(`---`, ``, `## 2. Tier List Rankings & Liked / Disliked Summaries`, ``);

  const tierLabels = [
    ['S', 'S Tier (Peak Favorites)'],
    ['A+', 'A+ Tier'],
    ['A', 'A Tier'],
    ['B', 'B Tier'],
    ['C', 'C Tier'],
    ['DROPPED', 'Dropped (Hard Negative Anchors)'],
  ];

  for (const [key, label] of tierLabels) {
    const items = data.tierBoard[key] || [];
    if (!items.length) continue;
    lines.push(`### ${label} (${items.length})`);
    for (const a of items) {
      lines.push(`- **${a.title}**${a.release_year ? ` (${a.release_year})` : ''}`);
      if (a.liked_summary) lines.push(`  - *Liked:* ${a.liked_summary}`);
      if (a.disliked_summary) lines.push(`  - *Didn't like:* ${a.disliked_summary}`);
      if (a.drop_reasons?.length) {
        lines.push(`  - *Drop reasons:* ${a.drop_reasons.map((r) => CHIP_MAP.get(r) || r).join(', ')}`);
      }
      if (a.personal_notes && !a.liked_summary && !a.disliked_summary) {
        lines.push(`  - *Note:* ${a.personal_notes.replace(/\n+/g, ' ')}`);
      }
    }
    lines.push(``);
  }

  lines.push(`---`, ``, `## 3. Top Watchlist Recommendations (Predicted)`, ``);
  lines.push(`| # | Title | Predicted | Match | Dub | Pacing Check |`);
  lines.push(`| :---: | :--- | :---: | :---: | :---: | :--- |`);
  data.rankedQueue.slice(0, 15).forEach((a, idx) => {
    const effDub = a.effective_dub_status || a.dub_status;
    lines.push(
      `| ${idx + 1} | ${a.title} | ${a.predicted_tier} | ${a.match_score}% | ${effDub === 'available' ? 'EN Dub' : effDub} | ${a.pacing_note} |`
    );
  });

  lines.push(`---`, ``, `## 4. Episode & Note Signals`, ``);
  const signalContext = data.signalContext || { byAnime: new Map(), calibration: {}, episodesByAnime: new Map() };
  const titleById = new Map((data.scoredAll || []).map((a) => [a.id, a.title]));
  const allSignals = [];
  const allEpisodes = [];
  for (const [animeId, rows] of signalContext.byAnime?.entries() || []) {
    for (const s of rows) {
      allSignals.push({ ...s, title: titleById.get(animeId) || `Anime #${animeId}` });
    }
  }
  for (const [animeId, rows] of signalContext.episodesByAnime?.entries() || []) {
    for (const ep of rows) {
      allEpisodes.push({ ...ep, title: titleById.get(animeId) || `Anime #${animeId}` });
    }
  }

  if (allEpisodes.length === 0 && allSignals.length === 0) {
    lines.push(`_No episode scores or note signals yet. Rate episodes 1–10 in the detail modal or add liked/disliked summaries to calibrate live predictions._`, ``);
  } else {
    if (allEpisodes.length > 0) {
      lines.push(`### Per-Episode 1–10 Ratings (${allEpisodes.length})`, ``);
      lines.push(`| Show | Ep | Score |`, `| :--- | :---: | :---: |`);
      for (const ep of allEpisodes) {
        lines.push(`| ${ep.title} | S${ep.season_number}E${ep.episode_number} | ${Number(ep.rating).toFixed(0)}/10 |`);
      }
      lines.push(``);
    }
    if (allSignals.length > 0) {
      lines.push(`### Extracted Note Signals (${allSignals.length})`, ``);
      lines.push(`| Show | Signal | Direction | Source | Field | Status |`, `| :--- | :--- | :---: | :--- | :--- | :--- |`);
      for (const s of allSignals) {
        lines.push(
          `| ${s.title} | ${s.label} | ${s.direction === 1 ? '+' : '−'} | ${s.source} | ${s.source_field} | ${s.dismissed ? 'dismissed' : 'active'} |`
        );
      }
      lines.push(``);
    }
    const calib = Object.entries(signalContext.calibration || {});
    if (calib.length > 0) {
      lines.push(`### Learned Phrase Weights (Local Calibration)`, ``);
      for (const [key, c] of calib) {
        lines.push(`- **${key}**: weight ×${Number(c.weight).toFixed(2)} (seen ${c.seen_count}×, dismissed ${c.dismissed_count}×)`);
      }
      lines.push(``);
    }
    const textDbs = Object.entries(data.tierSummary?.signalSummary?.textDealbreakers || {});
    if (textDbs.length > 0) {
      lines.push(`### Text-Derived Dealbreaker Boosts`, ``);
      for (const [key, count] of textDbs) lines.push(`- **${key.replace(/_/g, ' ')}** ×${count}`);
      lines.push(``);
    }
  }

  lines.push(
    ``,
    `---`,
    `*Prompt hint: Paste this profile into any LLM and ask for 5 anime recommendations aligned with your per-genre S/A+ Taste DNA, active dealbreakers, and liked/disliked summaries.*`
  );

  return lines.join('\n');
}

export function buildMlDatasetRecords(allScored) {
  const tierToLabel = { S: 5, 'A+': 4, A: 3, B: 2, C: 1, DROPPED: 0 };
  return allScored.map((a) => {
    const dimObj = {};
    for (const bar of a.fit_bars || []) dimObj[bar.key] = bar.value;
    return {
      id: a.id,
      title: a.title,
      genre_key: a.genre_key || 'default',
      genre_profile_label: a.genre_profile_label || 'General',
      release_year: a.release_year,
      format: a.format,
      episodes_total: a.episodes_total,
      dub_status: a.effective_dub_status || a.dub_status,
      genres: a.genres,
      tags: (a.tags || []).map((t) => (typeof t === 'string' ? t : t.name)),
      community_rating: a.community_rating,
      watch_status: a.watch_status,
      tier: a.tier,
      tier_numeric_target: a.tier ? tierToLabel[a.tier] ?? null : null,
      predicted_tier: a.predicted_tier,
      match_score: a.match_score,
      taste_dimensions: dimObj,
      warnings: (a.warnings || []).map((w) => w.code),
      drop_reasons: a.drop_reasons || [],
      liked_summary: a.liked_summary || '',
      disliked_summary: a.disliked_summary || '',
      personal_notes: a.personal_notes || '',
      synopsis: a.synopsis || '',
      episode_ratings: a.episode_ratings || [],
      note_signals: a.note_signals || [],
    };
  });
}

export function buildPreferencesCsv(records) {
  const headers = [
    'Title',
    'Tier',
    'Tier Score (0-5)',
    'Watch Status',
    'Predicted Tier',
    'Match %',
    'Dub Status',
    'Episodes',
    'Year',
    'Genres',
    'Liked Summary',
    'Disliked Summary',
    'Drop Reasons',
    'Notes',
  ];
  const lines = [headers.join(',')];
  for (const r of records) {
    lines.push(
      [
        r.title,
        r.tier || '',
        r.tier_numeric_target ?? '',
        r.watch_status,
        r.predicted_tier,
        r.match_score,
        r.dub_status,
        r.episodes_total ?? '',
        r.release_year ?? '',
        (r.genres || []).join('; '),
        r.liked_summary,
        r.disliked_summary,
        (r.drop_reasons || []).join('; '),
        r.personal_notes,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }
  return lines.join('\n');
}
