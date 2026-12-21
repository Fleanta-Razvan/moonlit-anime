import { DROP_REASON_CHIPS } from './tasteRubric.js';

const CHIP_MAP = new Map(DROP_REASON_CHIPS.map((c) => [c.id, c.label]));

function escapeCsv(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildTasteMarkdown(user, data) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const { idealDims, counts, dropReasonCounts } = data.tierSummary;

  const lines = [
    `# Anime Taste Profile — ${user.display_name}`,
    ``,
    `> Exported from **Moonlit Anime** on ${dateStr}`,
    `> Anchored shows: **${data.counts.totalAnchored}** · Watchable queue: **${data.counts.eligibleQueue}** · Hidden (no EN dub): **${data.counts.hiddenNoDub}**`,
    ``,
    `---`,
    ``,
    `## 1. Target S-Tier Taste DNA`,
    ``,
    `| Dimension | Target (0–10) |`,
    `| :--- | :---: |`,
    `| Romance Pacing | ${idealDims.romance_pacing}/10 |`,
    `| Post-Confession Content | ${idealDims.post_confession}/10 |`,
    `| Chemistry & Intimacy | ${idealDims.chemistry}/10 |`,
    `| Atmosphere / Vibe | ${idealDims.atmosphere}/10 |`,
    `| Emotional Payoff | ${idealDims.emotional_payoff}/10 |`,
    `| Max Cringe Tolerance | ${idealDims.cringe_risk}/10 *(lower is better)* |`,
    ``,
    `### Active Dealbreaker Rules`,
    `- Hard-hide anime with no English dub: **${data.dealbreakers.hide_no_dub ? 'ON' : 'OFF'}**`,
    `- Penalize slow-burn stalemates (24+ eps): **${data.dealbreakers.penalize_slow_burn ? 'ON' : 'OFF'}**`,
    `- Penalize high cringe / expressionless comedy: **${data.dealbreakers.penalize_cringe ? 'ON' : 'OFF'}**`,
    `- Penalize missing romantic milestones: **${data.dealbreakers.penalize_no_milestones ? 'ON' : 'OFF'}**`,
    `- Penalize repetitive episodic loops: **${data.dealbreakers.penalize_episodic_loop ? 'ON' : 'OFF'}**`,
    ``,
  ];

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
    lines.push(
      `| ${idx + 1} | ${a.title} | ${a.predicted_tier} | ${a.match_score}% | ${a.dub_status === 'available' ? 'EN Dub' : a.dub_status} | ${a.pacing_note} |`
    );
  });

  lines.push(
    ``,
    `---`,
    `*Prompt hint: Paste this profile into any LLM and ask for 5 English-dubbed anime with early confessions, strong post-confession couple life, memorable atmosphere, and low cringe risk.*`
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
      release_year: a.release_year,
      format: a.format,
      episodes_total: a.episodes_total,
      dub_status: a.dub_status,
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
