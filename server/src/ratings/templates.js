import db from '../db.js';

const STARTER_TEMPLATES = [
  {
    name: 'Balanced Anime',
    description: 'Well-rounded rubric covering story, characters, pacing, visuals, audio, and ending satisfaction.',
    scale_max: 10,
    scale_step: 0.5,
    is_default: 1,
    criteria: [
      { key: 'story', label: 'Story & Plot', description: 'Narrative structure, stakes, and coherence', weight: 20 },
      { key: 'characters', label: 'Characters & Chemistry', description: 'Cast depth, growth, and interactions', weight: 22 },
      { key: 'emotional_impact', label: 'Emotional Impact', description: 'How strongly scenes land and resonate', weight: 16 },
      { key: 'pacing', label: 'Pacing', description: 'Episode momentum and lack of drag/filler', weight: 14 },
      { key: 'animation', label: 'Animation & Art Style', description: 'Direction, consistency, and atmosphere', weight: 12 },
      { key: 'soundtrack', label: 'Soundtrack & Voice Acting', description: 'OST, OP/ED, and vocal performances', weight: 8 },
      { key: 'ending', label: 'Ending Satisfaction', description: 'Payoff, closure, and lasting impression', weight: 8 },
    ],
  },
  {
    name: 'Romance & Character Focus',
    description: 'Weighted toward relationship development, natural chemistry, and meaningful milestones.',
    scale_max: 10,
    scale_step: 0.5,
    is_default: 0,
    criteria: [
      { key: 'character_chemistry', label: 'Character Chemistry', description: 'Natural banter, believability, and warmth', weight: 25 },
      { key: 'relationship_development', label: 'Relationship Development', description: 'Real milestones and post-confession growth', weight: 25 },
      { key: 'emotional_impact', label: 'Emotional Payoff', description: 'Heartfelt moments and sincerity', weight: 18 },
      { key: 'pacing', label: 'Romance Pacing', description: 'Avoids dragged-out stalling or misunderstandings', weight: 14 },
      { key: 'comedy', label: 'Comedy & Charm', description: 'Effortless humor without secondhand cringe', weight: 10 },
      { key: 'ending', label: 'Ending & Closure', description: 'Satisfying resolution for the leads', weight: 8 },
    ],
  },
];

function slugifyCriterionKey(label, idx) {
  const base = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return base || `criterion_${idx + 1}`;
}

export async function ensureStarterRatingTemplates(userId) {
  const existing = await db.get('SELECT COUNT(*) AS c FROM rating_templates WHERE user_id = ?', userId);
  if (Number(existing?.c || 0) > 0) return;

  await db.transaction(async (tx) => {
    for (const tpl of STARTER_TEMPLATES) {
      const tplId = await tx.insertReturningId(
        `INSERT INTO rating_templates (user_id, name, description, scale_max, scale_step, is_default)
         VALUES (?, ?, ?, ?, ?, ?)`,
        userId,
        tpl.name,
        tpl.description,
        tpl.scale_max,
        tpl.scale_step,
        tpl.is_default
      );
      for (let i = 0; i < tpl.criteria.length; i += 1) {
        const c = tpl.criteria[i];
        await tx.run(
          `INSERT INTO rating_template_criteria (template_id, criterion_key, label, description, weight, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          tplId,
          c.key,
          c.label,
          c.description || '',
          c.weight,
          i
        );
      }
    }
  });
}

export async function getRatingTemplatesForUser(userId) {
  await ensureStarterRatingTemplates(userId);
  const templates = await db.all(
    `SELECT * FROM rating_templates WHERE user_id = ? ORDER BY is_default DESC, id ASC`,
    userId
  );
  const criteriaRows = await db.all(
    `SELECT c.* FROM rating_template_criteria c
     JOIN rating_templates t ON t.id = c.template_id
     WHERE t.user_id = ?
     ORDER BY c.template_id ASC, c.sort_order ASC, c.id ASC`,
    userId
  );

  const byTpl = new Map();
  for (const c of criteriaRows) {
    const tid = Number(c.template_id);
    if (!byTpl.has(tid)) byTpl.set(tid, []);
    byTpl.get(tid).push({
      id: Number(c.id),
      template_id: tid,
      key: c.criterion_key,
      label: c.label,
      description: c.description || '',
      weight: Number(c.weight),
      sort_order: Number(c.sort_order),
    });
  }

  return templates.map((t) => {
    const id = Number(t.id);
    const criteria = byTpl.get(id) || [];
    const totalWeight = criteria.reduce((s, c) => s + Math.max(0, c.weight), 0) || 1;
    return {
      id,
      user_id: Number(t.user_id),
      name: t.name,
      description: t.description || '',
      scale_max: Number(t.scale_max || 10),
      scale_step: Number(t.scale_step || 0.5),
      is_default: Boolean(t.is_default),
      created_at: t.created_at,
      updated_at: t.updated_at,
      criteria: criteria.map((c) => ({
        ...c,
        normalized_weight_pct: Number(((Math.max(0, c.weight) / totalWeight) * 100).toFixed(1)),
      })),
    };
  });
}

export async function createRatingTemplate(userId, payload) {
  const name = String(payload?.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Template name is required.');
  const description = String(payload?.description || '').trim().slice(0, 240);
  const scaleMax = [5, 10, 100].includes(Number(payload?.scale_max)) ? Number(payload.scale_max) : 10;
  const scaleStep = Math.max(0.1, Math.min(scaleMax, Number(payload?.scale_step) || (scaleMax === 100 ? 1 : 0.5)));
  const isDefault = Boolean(payload?.is_default);
  const criteria = Array.isArray(payload?.criteria) ? payload.criteria : [];
  if (criteria.length === 0) throw new Error('Add at least one rating criterion.');

  const id = await db.transaction(async (tx) => {
    if (isDefault) {
      await tx.run('UPDATE rating_templates SET is_default = 0 WHERE user_id = ?', userId);
    }
    const tplId = await tx.insertReturningId(
      `INSERT INTO rating_templates (user_id, name, description, scale_max, scale_step, is_default)
       VALUES (?, ?, ?, ?, ?, ?)`,
      userId,
      name,
      description,
      scaleMax,
      scaleStep,
      isDefault ? 1 : 0
    );
    const usedKeys = new Set();
    for (let i = 0; i < criteria.length; i += 1) {
      const c = criteria[i];
      const label = String(c?.label || '').trim().slice(0, 64);
      if (!label) continue;
      let key = slugifyCriterionKey(c?.key || label, i);
      while (usedKeys.has(key)) key = `${key}_${i}`;
      usedKeys.add(key);
      const weight = Math.max(0.1, Math.min(1000, Number(c?.weight ?? 10)));
      await tx.run(
        `INSERT INTO rating_template_criteria (template_id, criterion_key, label, description, weight, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        tplId,
        key,
        label,
        String(c?.description || '').trim().slice(0, 200),
        weight,
        i
      );
    }
    return tplId;
  });

  const all = await getRatingTemplatesForUser(userId);
  return all.find((t) => t.id === id);
}

export async function updateRatingTemplate(userId, templateId, payload) {
  const existing = await db.get(
    'SELECT * FROM rating_templates WHERE id = ? AND user_id = ?',
    templateId,
    userId
  );
  if (!existing) return null;

  await db.transaction(async (tx) => {
    if (payload.is_default === true) {
      await tx.run('UPDATE rating_templates SET is_default = 0 WHERE user_id = ?', userId);
    }
    const name = payload.name !== undefined ? String(payload.name).trim().slice(0, 80) : existing.name;
    if (!name) throw new Error('Template name cannot be empty.');
    const description =
      payload.description !== undefined ? String(payload.description).trim().slice(0, 240) : existing.description;
    const scaleMax =
      payload.scale_max !== undefined && [5, 10, 100].includes(Number(payload.scale_max))
        ? Number(payload.scale_max)
        : Number(existing.scale_max);
    const scaleStep =
      payload.scale_step !== undefined
        ? Math.max(0.1, Math.min(scaleMax, Number(payload.scale_step) || 0.5))
        : Number(existing.scale_step);
    const isDefault =
      payload.is_default !== undefined ? (payload.is_default ? 1 : 0) : Number(existing.is_default);

    await tx.run(
      `UPDATE rating_templates SET
         name = ?, description = ?, scale_max = ?, scale_step = ?, is_default = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`,
      name,
      description,
      scaleMax,
      scaleStep,
      isDefault,
      templateId,
      userId
    );

    if (Array.isArray(payload.criteria)) {
      const currentCriteria = await tx.all(
        'SELECT * FROM rating_template_criteria WHERE template_id = ?',
        templateId
      );
      const keepIds = new Set();
      for (let i = 0; i < payload.criteria.length; i += 1) {
        const c = payload.criteria[i];
        const label = String(c?.label || '').trim().slice(0, 64);
        if (!label) continue;
        const weight = Math.max(0.1, Math.min(1000, Number(c?.weight ?? 10)));
        const desc = String(c?.description || '').trim().slice(0, 200);
        const existingCrit = c.id ? currentCriteria.find((x) => Number(x.id) === Number(c.id)) : null;
        if (existingCrit) {
          keepIds.add(Number(existingCrit.id));
          await tx.run(
            `UPDATE rating_template_criteria
             SET label = ?, description = ?, weight = ?, sort_order = ?, criterion_key = ?
             WHERE id = ? AND template_id = ?`,
            label,
            desc,
            weight,
            i,
            c.key ? slugifyCriterionKey(c.key, i) : existingCrit.criterion_key,
            existingCrit.id,
            templateId
          );
        } else {
          const newId = await tx.insertReturningId(
            `INSERT INTO rating_template_criteria (template_id, criterion_key, label, description, weight, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)`,
            templateId,
            slugifyCriterionKey(c?.key || label, i),
            label,
            desc,
            weight,
            i
          );
          keepIds.add(newId);
        }
      }

      for (const old of currentCriteria) {
        if (!keepIds.has(Number(old.id))) {
          await tx.run('DELETE FROM rating_template_criteria WHERE id = ?', old.id);
        }
      }
    }
  });

  // Recompute affected anime scores using this template
  const affected = await db.all(
    `SELECT DISTINCT anime_id FROM anime_sub_ratings WHERE user_id = ? AND template_id = ?`,
    userId,
    templateId
  );
  for (const row of affected) {
    await recomputeAnimeWeightedScore(userId, Number(row.anime_id), templateId);
  }

  const all = await getRatingTemplatesForUser(userId);
  return all.find((t) => t.id === Number(templateId));
}

export async function deleteRatingTemplate(userId, templateId) {
  const existing = await db.get(
    'SELECT * FROM rating_templates WHERE id = ? AND user_id = ?',
    templateId,
    userId
  );
  if (!existing) return { deleted: false };

  await db.run('DELETE FROM rating_templates WHERE id = ? AND user_id = ?', templateId, userId);

  if (Number(existing.is_default) === 1) {
    const first = await db.get(
      'SELECT id FROM rating_templates WHERE user_id = ? ORDER BY id ASC LIMIT 1',
      userId
    );
    if (first) {
      await db.run('UPDATE rating_templates SET is_default = 1 WHERE id = ?', first.id);
    }
  }
  return { deleted: true };
}

/**
 * Pure normalized weighted score calculation.
 * CRITICAL: Unrated criteria (score === null / undefined) are NEVER treated as zero!
 * Weights are dynamically normalized across ONLY the rated criteria.
 */
export function computeWeightedScore(criteriaWithScores, scaleMax = 10) {
  const rated = criteriaWithScores.filter(
    (c) => c.score !== null && c.score !== undefined && Number.isFinite(Number(c.score))
  );
  const totalWeightAll = criteriaWithScores.reduce((s, c) => s + Math.max(0, Number(c.weight || 0)), 0) || 1;
  const ratedWeightSum = rated.reduce((s, c) => s + Math.max(0, Number(c.weight || 0)), 0);

  if (rated.length === 0 || ratedWeightSum <= 0) {
    return {
      weightedScore: null,
      normalizedScore10: null,
      ratedCount: 0,
      totalCount: criteriaWithScores.length,
      completionPct: 0,
      suggestedTier: null,
      breakdown: criteriaWithScores.map((c) => ({
        ...c,
        effectiveWeightPct: 0,
        templateWeightPct: Number(((Math.max(0, Number(c.weight || 0)) / totalWeightAll) * 100).toFixed(1)),
        contribution: null,
      })),
    };
  }

  let weightedSum = 0;
  const breakdown = criteriaWithScores.map((c) => {
    const w = Math.max(0, Number(c.weight || 0));
    const templateWeightPct = Number(((w / totalWeightAll) * 100).toFixed(1));
    if (c.score === null || c.score === undefined || !Number.isFinite(Number(c.score))) {
      return {
        ...c,
        score: null,
        effectiveWeightPct: 0,
        templateWeightPct,
        contribution: null,
      };
    }
    const clampedScore = Math.max(0, Math.min(scaleMax, Number(c.score)));
    const effRatio = w / ratedWeightSum;
    const contribution = clampedScore * effRatio;
    weightedSum += contribution;
    return {
      ...c,
      score: clampedScore,
      effectiveWeightPct: Number((effRatio * 100).toFixed(1)),
      templateWeightPct,
      contribution: Number(contribution.toFixed(2)),
    };
  });

  const weightedScore = Number(weightedSum.toFixed(2));
  const normalizedScore10 = Number(((weightedSum / Math.max(1, scaleMax)) * 10).toFixed(2));
  let suggestedTier = 'C';
  if (normalizedScore10 >= 9.0) suggestedTier = 'S';
  else if (normalizedScore10 >= 8.2) suggestedTier = 'A+';
  else if (normalizedScore10 >= 7.2) suggestedTier = 'A';
  else if (normalizedScore10 >= 5.8) suggestedTier = 'B';

  return {
    weightedScore,
    normalizedScore10,
    ratedCount: rated.length,
    totalCount: criteriaWithScores.length,
    completionPct: Math.round((rated.length / Math.max(1, criteriaWithScores.length)) * 100),
    suggestedTier,
    breakdown,
  };
}

export async function getAnimeSubRatings(userId, animeId, templateIdOverride = null) {
  const templates = await getRatingTemplatesForUser(userId);
  const anime = await db.get('SELECT * FROM anime WHERE id = ? AND user_id = ?', animeId, userId);
  if (!anime) return null;

  const targetTemplateId =
    Number(templateIdOverride) ||
    Number(anime.active_rating_template_id) ||
    templates.find((t) => t.is_default)?.id ||
    templates[0]?.id;

  const template = templates.find((t) => t.id === targetTemplateId) || templates[0];
  if (!template) return null;

  const scoreRows = await db.all(
    `SELECT * FROM anime_sub_ratings WHERE user_id = ? AND anime_id = ? AND template_id = ?`,
    userId,
    animeId,
    template.id
  );
  const byCrit = new Map(scoreRows.map((r) => [Number(r.criterion_id), r]));

  const merged = template.criteria.map((c) => {
    const r = byCrit.get(c.id);
    return {
      criterion_id: c.id,
      key: c.key,
      label: c.label,
      description: c.description,
      weight: c.weight,
      score: r && r.score !== null && r.score !== undefined ? Number(r.score) : null,
      note: r?.note || '',
    };
  });

  const computed = computeWeightedScore(merged, template.scale_max);
  const malDelta =
    computed.normalizedScore10 !== null && anime.mal_score
      ? Number((computed.normalizedScore10 - Number(anime.mal_score)).toFixed(2))
      : null;
  const anilistDelta =
    computed.normalizedScore10 !== null && anime.anilist_score
      ? Number((computed.normalizedScore10 - Number(anime.anilist_score)).toFixed(2))
      : null;

  return {
    template,
    templates,
    ...computed,
    comparison: {
      userScore10: computed.normalizedScore10,
      malScore: anime.mal_score ? Number(anime.mal_score) : null,
      malDelta,
      anilistScore: anime.anilist_score ? Number(anime.anilist_score) : null,
      anilistDelta,
    },
  };
}

export async function recomputeAnimeWeightedScore(userId, animeId, templateId) {
  const result = await getAnimeSubRatings(userId, animeId, templateId);
  if (!result) return null;

  const anime = await db.get('SELECT personal_rating_manual FROM anime WHERE id = ? AND user_id = ?', animeId, userId);
  const isManualOverride = Boolean(anime?.personal_rating_manual);

  await db.run(
    `UPDATE anime SET
       active_rating_template_id = @template_id,
       weighted_score = @weighted_score,
       weighted_score_scale = @scale_max,
       personal_rating = CASE
         WHEN @is_manual = 0 AND CAST(@norm10 AS DOUBLE PRECISION) IS NOT NULL THEN @norm10
         ELSE personal_rating
       END,
       rated_on = CASE WHEN CAST(@norm10 AS DOUBLE PRECISION) IS NOT NULL THEN COALESCE(rated_on, datetime('now')) ELSE rated_on END,
       updated_at = datetime('now')
     WHERE id = @anime_id AND user_id = @user_id`,
    {
      anime_id: animeId,
      user_id: userId,
      template_id: result.template.id,
      weighted_score: result.weightedScore,
      scale_max: result.template.scale_max,
      norm10: result.normalizedScore10,
      is_manual: isManualOverride ? 1 : 0,
    }
  );
  return result;
}

export async function saveAnimeSubRatings(userId, animeId, { templateId, ratings = [] }) {
  const templates = await getRatingTemplatesForUser(userId);
  const template =
    templates.find((t) => t.id === Number(templateId)) ||
    templates.find((t) => t.is_default) ||
    templates[0];
  if (!template) throw new Error('No rating template available.');

  const validCritIds = new Set(template.criteria.map((c) => c.id));

  await db.transaction(async (tx) => {
    for (const item of ratings) {
      const critId = Number(item.criterion_id);
      if (!validCritIds.has(critId)) continue;
      const rawScore = item.score;
      const cleanScore =
        rawScore === null || rawScore === undefined || rawScore === ''
          ? null
          : Math.max(0, Math.min(template.scale_max, Number(rawScore)));
      if (cleanScore !== null && !Number.isFinite(cleanScore)) continue;

      await tx.run(
        `INSERT INTO anime_sub_ratings (user_id, anime_id, template_id, criterion_id, score, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, anime_id, template_id, criterion_id) DO UPDATE SET
           score = excluded.score,
           note = excluded.note,
           updated_at = datetime('now')`,
        userId,
        animeId,
        template.id,
        critId,
        cleanScore,
        String(item.note || '').slice(0, 240)
      );
    }
  });

  return recomputeAnimeWeightedScore(userId, animeId, template.id);
}

/**
 * Aggregates per-criterion sub-ratings across the user's entire library for the recommendation engine
 * and lossless export.
 */
export async function getAllSubRatingsForUser(userId) {
  const rows = await db.all(
    `SELECT sr.*, c.criterion_key, c.label, c.weight, t.name AS template_name, t.scale_max
     FROM anime_sub_ratings sr
     JOIN rating_template_criteria c ON c.id = sr.criterion_id
     JOIN rating_templates t ON t.id = sr.template_id
     WHERE sr.user_id = ?
     ORDER BY sr.anime_id ASC, c.sort_order ASC`,
    userId
  );

  const byAnime = new Map();
  const criterionStats = new Map(); // criterion_key -> { label, sum10, weightSum, count, highAnimeIds, lowAnimeIds }

  for (const r of rows) {
    const aid = Number(r.anime_id);
    const scale = Number(r.scale_max || 10);
    const score = r.score !== null && r.score !== undefined ? Number(r.score) : null;
    const score10 = score !== null ? Number(((score / Math.max(1, scale)) * 10).toFixed(2)) : null;

    const entry = {
      template_id: Number(r.template_id),
      template_name: r.template_name,
      criterion_id: Number(r.criterion_id),
      key: r.criterion_key,
      label: r.label,
      weight: Number(r.weight),
      scale_max: scale,
      score,
      score10,
      note: r.note || '',
    };
    if (!byAnime.has(aid)) byAnime.set(aid, []);
    byAnime.get(aid).push(entry);

    if (score10 !== null) {
      const k = r.criterion_key;
      if (!criterionStats.has(k)) {
        criterionStats.set(k, {
          key: k,
          label: r.label,
          sum10: 0,
          weightSum: 0,
          count: 0,
          highAnimeIds: [],
          lowAnimeIds: [],
        });
      }
      const st = criterionStats.get(k);
      st.sum10 += score10;
      st.weightSum += Number(r.weight || 1);
      st.count += 1;
      if (score10 >= 8.2) st.highAnimeIds.push(aid);
      else if (score10 <= 5.0) st.lowAnimeIds.push(aid);
    }
  }

  const summary = {};
  for (const [k, st] of criterionStats.entries()) {
    summary[k] = {
      key: k,
      label: st.label,
      avgScore10: Number((st.sum10 / Math.max(1, st.count)).toFixed(2)),
      avgWeight: Number((st.weightSum / Math.max(1, st.count)).toFixed(1)),
      count: st.count,
      highAnimeIds: st.highAnimeIds,
      lowAnimeIds: st.lowAnimeIds,
    };
  }

  return { byAnime, summary };
}
