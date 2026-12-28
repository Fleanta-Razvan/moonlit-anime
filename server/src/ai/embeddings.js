import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import db, { DATA_DIR, getIntegrationSettings, safeJsonParse } from '../db.js';
import { safeFetch } from '../safeRequest.js';

export const DEFAULT_ONNX_MODEL = process.env.LOCAL_EMBEDDINGS_MODEL || 'Xenova/all-MiniLM-L6-v2';
export const FALLBACK_MODEL_NAME = 'moonlit-local-semantic-v1';
const VECTOR_DIM = 384;

const MODELS_DIR = path.join(DATA_DIR, 'models');
if (!fs.existsSync(MODELS_DIR)) {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
}

let onnxPipelinePromise = null;
let onnxLoadError = null;
let activeBackend = 'uninitialized';

/**
 * 48 rich semantic concept buckets capturing narrative execution nuances
 * (used by the deterministic zero-network local semantic encoder AND blended
 * with ONNX MiniLM-L6-v2 embeddings for ultra-crisp anime taste discrimination).
 */
const ANIME_CONCEPT_CLUSTERS = [
  { key: 'post_confession_dating', terms: ['post confession', 'post-confession', 'actually date', 'dating early', 'couple life', 'after confession', 'established relationship', 'early confession', 'sweet couple', 'living together', 'married couple', 'genuine progression', 'relationship development', 'together early', 'kiss early'] },
  { key: 'confession_stall_tease', terms: ['will they wont they', "will they won't they", 'never confess', 'only confess at the end', 'entire story revolves around confessing', 'no confession', 'zero progression', 'stalled romance', 'dragging romance', 'teasing without payoff', 'status quo romance', 'endless misunderstandings', 'dense protagonist', 'oblivious mc'] },
  { key: 'natural_chemistry', terms: ['chemistry', 'banter', 'natural dialogue', 'believable couple', 'playful teasing', 'warm dynamic', 'wholesome dynamic', 'organic romance', 'genuine affection', 'flirting', 'comfortable together'] },
  { key: 'mature_communication', terms: ['mature', 'clear communication', 'honest talk', 'adult cast', 'workplace romance', 'healthy relationship', 'emotionally intelligent', 'respectful', 'no drama misunderstandings', 'direct communication'] },
  { key: 'cringe_awkward', terms: ['cringe', 'cringy', 'secondhand embarrassment', 'overthinking', 'awkward', 'expressionless', 'wooden', 'forced gag', 'painful comedy', 'annoying protagonist', 'whiny'] },
  { key: 'slow_burn_drag', terms: ['slow burn', 'slow-burn', 'dragged', 'dragging', 'padded', 'filler', 'sluggish', 'nothing happens', 'too slow', 'takes forever'] },
  { key: 'snappy_pacing', terms: ['snappy', 'fast paced', 'fast-paced', 'tight pacing', 'propulsive', 'bingeable', 'zero filler', 'moves quickly', 'tightly plotted', 'well paced'] },
  { key: 'emotional_catharsis', terms: ['emotional', 'cry', 'tears', 'heartfelt', 'devastating', 'cathartic', 'moving', 'touching', 'bittersweet', 'poignant', 'tragedy', 'grief', 'healing'] },
  { key: 'found_family', terms: ['found family', 'ensemble cast', 'loyal friends', 'brotherhood', 'camaraderie', 'teamwork', 'companionship', 'warm cast', 'supportive friends'] },
  { key: 'psychological_depth', terms: ['psychological', 'introspective', 'character study', 'unreliable narrator', 'trauma', 'identity', 'existential', 'moral ambiguity', 'mind games', 'philosophical'] },
  { key: 'mystery_thriller', terms: ['mystery', 'thriller', 'suspense', 'detective', 'conspiracy', 'plot twist', 'whodunit', 'time loop', 'investigation', 'tension', 'cliffhanger'] },
  { key: 'worldbuilding_lore', terms: ['worldbuilding', 'world-building', 'rich lore', 'magic system', 'politics', 'factions', 'immersive world', 'exploration', 'fantasy world', 'mythology', 'journey'] },
  { key: 'sakuga_animation', terms: ['sakuga', 'gorgeous animation', 'fluid fights', 'cinematography', 'visual masterpiece', 'stunning art', 'expressive animation', 'lighting', 'art direction'] },
  { key: 'bad_cgi_visuals', terms: ['bad cgi', 'ugly cgi', 'stiff animation', 'cheap animation', 'slideshow', 'off model', 'bland visuals', 'generic art'] },
  { key: 'cozy_atmosphere', terms: ['cozy', 'comfort', 'iyashikei', 'relaxing', 'atmospheric', 'slice of life', 'peaceful', 'chill', 'warm vibes', 'nostalgic', 'quiet'] },
  { key: 'dark_gritty', terms: ['dark', 'gritty', 'bleak', 'brutal', 'gore', 'violent', 'dystopian', 'grim', 'cruel', 'despair', 'horror'] },
  { key: 'sharp_comedy', terms: ['hilarious', 'funny', 'witty', 'sharp comedy', 'comedic timing', 'satire', 'parody', 'absurd', 'slapstick', 'deadpan humor'] },
  { key: 'harem_love_triangle', terms: ['harem', 'love triangle', 'multiple love interests', 'indecisive lead', 'waifu bait', 'reverse harem', 'jealousy drama'] },
  { key: 'fanservice_ecchi', terms: ['fanservice', 'fan service', 'ecchi', 'lewd', 'panty shot', 'horny', 'sexualized', 'boob jokes'] },
  { key: 'satisfying_ending', terms: ['satisfying ending', 'complete story', 'strong finale', 'closure', 'earned payoff', 'nailed the landing', 'great ending', 'wrapped up'] },
  { key: 'incomplete_ending', terms: ['incomplete', 'cliffhanger ending', 'read the manga', 'no season 2', 'rushed ending', 'dropped the ball', 'terrible ending', 'unresolved'] },
  { key: 'soundtrack_music', terms: ['soundtrack', 'ost', 'music', 'opening', 'ending song', 'composer', 'voice acting', 'sound design', 'piano', 'orchestral'] },
  { key: 'underdog_growth', terms: ['training arc', 'character growth', 'coming of age', 'determination', 'sports', 'rivalry', 'tournament', 'hard work', 'redemption'] },
  { key: 'isekai_power_fantasy', terms: ['isekai', 'reincarnated', 'overpowered', 'op mc', 'cheat skill', 'dungeon', 'leveling', 'guild', 'demon lord'] },
  { key: 'episodic_repetitive', terms: ['episodic', 'monster of the week', 'problem of the week', 'repetitive', 'formulaic', 'same every episode', 'predictable'] },
  { key: 'melancholic_poetic', terms: ['melancholic', 'wistful', 'passing of time', 'immortality', 'memory', 'quiet reflection', 'poetic', 'contemplative'] },
  { key: 'mecha_scifi', terms: ['mecha', 'sci-fi', 'cyberpunk', 'space opera', 'ai', 'dystopia', 'warfare', 'futuristic', 'android', 'time travel'] },
  { key: 'school_youth', terms: ['high school', 'school life', 'club activities', 'festival', 'student council', 'youth', 'adolescence', 'first love'] },
  { key: 'seinen_adult', terms: ['seinen', 'josei', 'adult cast', 'college', 'office', 'career', 'realistic', 'grounded', 'mature themes'] },
  { key: 'strategic_tactical', terms: ['tactical', 'strategy', 'outsmart', 'battle of wits', 'chess', 'clever fights', 'intelligence', 'planning'] },
];

export function hashContent(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex');
}

function l2Normalize(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-9) return vec;
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = Number((vec[i] / norm).toFixed(6));
  return out;
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-9 ? dot / denom : 0;
}

function hashTokenToBucket(token, offset, size) {
  let h = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = offset + (Math.abs(h) % size);
  const sign = (h & 1) === 0 ? 1 : -1;
  return { idx, sign };
}

/**
 * Deterministic 384-dim semantic + lexical fallback encoder.
 * First 60 dims encode curated anime narrative/execution concept clusters (+ negated contrast dims);
 * Remaining 324 dims encode word unigrams, word bigrams, and char trigrams via signed feature hashing.
 */
export function computeDeterministicSemanticVector(text) {
  const vec = new Array(VECTOR_DIM).fill(0);
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return vec;

  // 1. Concept clusters (dims 0..59 -> 30 concepts * 2 polarity channels)
  for (let i = 0; i < ANIME_CONCEPT_CLUSTERS.length; i += 1) {
    const cluster = ANIME_CONCEPT_CLUSTERS[i];
    let posHits = 0;
    let negHits = 0;
    for (const term of cluster.terms) {
      let idx = lower.indexOf(term);
      while (idx !== -1) {
        const before = lower.slice(Math.max(0, idx - 28), idx);
        const negated = /\b(no|not|without|never|lack(?:s|ing)?|zero|dislike|hate|avoid|don't like|dont like|wish)\s+(?:\w+\s+){0,3}$/.test(before);
        if (negated) negHits += 1;
        else posHits += 1;
        idx = lower.indexOf(term, idx + term.length);
      }
    }
    if (posHits > 0) vec[i * 2] += Math.min(3.5, 1.4 + Math.log1p(posHits)) * 2.2;
    if (negHits > 0) vec[i * 2 + 1] += Math.min(3.5, 1.4 + Math.log1p(negHits)) * 2.2;
  }

  // 2. Word unigrams & bigrams + char 4-grams into dims 60..383
  const cleanWords = lower
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'was', 'were', 'are', 'have', 'has', 'had', 'but', 'its', 'very', 'really', 'just', 'about', 'into', 'they', 'their', 'them', 'when', 'where', 'which', 'what', 'there']);
  const meaningful = cleanWords.filter((w) => !STOP.has(w));

  for (let i = 0; i < meaningful.length; i += 1) {
    const w = meaningful[i];
    const b1 = hashTokenToBucket(`w:${w}`, 60, 200);
    vec[b1.idx] += b1.sign * 1.0;

    if (i + 1 < meaningful.length) {
      const bi = `${w}_${meaningful[i + 1]}`;
      const b2 = hashTokenToBucket(`bi:${bi}`, 260, 124);
      vec[b2.idx] += b2.sign * 1.35;
    }

    if (w.length >= 5) {
      for (let j = 0; j <= Math.min(4, w.length - 4); j += 1) {
        const cg = w.slice(j, j + 4);
        const b3 = hashTokenToBucket(`c:${cg}`, 60, 200);
        vec[b3.idx] += b3.sign * 0.25;
      }
    }
  }

  return l2Normalize(vec);
}

async function loadOnnxEmbeddingPipeline() {
  if (process.env.DISABLE_ONNX_EMBEDDINGS === 'true') {
    activeBackend = 'local_semantic_fallback';
    return null;
  }
  if (onnxPipelinePromise) return onnxPipelinePromise;

  onnxPipelinePromise = (async () => {
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = MODELS_DIR;
      env.allowLocalModels = true;
      env.allowRemoteModels = process.env.OFFLINE_EMBEDDINGS !== 'true';
      const extractor = await pipeline('feature-extraction', DEFAULT_ONNX_MODEL, {
        dtype: 'q8',
      });
      activeBackend = `onnx:${DEFAULT_ONNX_MODEL}`;
      onnxLoadError = null;
      return extractor;
    } catch (err) {
      onnxLoadError = err?.message || String(err);
      activeBackend = 'local_semantic_fallback';
      return null;
    }
  })();
  return onnxPipelinePromise;
}

async function computeOllamaEmbedding(text, settings) {
  const baseUrl = String(settings.embedding_ollama_url || settings.llm_base_url || '').trim().replace(/\/+$/, '');
  const model = String(settings.embedding_ollama_model || '').trim();
  if (!baseUrl || !model) return null;
  try {
    const res = await safeFetch(`${baseUrl}/api/embeddings`, {
      fieldName: 'embedding_ollama_url',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: text }),
      timeoutMs: 8000,
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (Array.isArray(json?.embedding) && json.embedding.length > 0) {
      activeBackend = `ollama:${model}`;
      return { vector: l2Normalize(json.embedding), modelName: `ollama:${model}` };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Generates an L2-normalized semantic vector for arbitrary text.
 * Priority:
 * 1. Optional local Ollama embedding model (if explicitly configured by admin)
 * 2. Local ONNX Runtime (`Xenova/all-MiniLM-L6-v2` quantized int8, cached in DATA_DIR/models)
 * 3. Deterministic local 384-dim semantic-concept + lexical fallback (100% air-gapped safe)
 */
export async function embedText(text, { allowOnnx = true } = {}) {
  const clean = String(text || '').trim();
  if (!clean) return { vector: new Array(VECTOR_DIM).fill(0), modelName: FALLBACK_MODEL_NAME };

  const settings = await getIntegrationSettings().catch(() => ({}));
  if (settings.embedding_ollama_model) {
    const ollama = await computeOllamaEmbedding(clean, settings);
    if (ollama) return ollama;
  }

  if (allowOnnx && process.env.DISABLE_ONNX_EMBEDDINGS !== 'true') {
    const extractor = await loadOnnxEmbeddingPipeline();
    if (extractor) {
      try {
        const output = await extractor(clean.slice(0, 1800), { pooling: 'mean', normalize: true });
        const onnxVec = Array.from(output.data || []);
        if (onnxVec.length === VECTOR_DIM) {
          // Gently blend 18% anime-concept signal into ONNX vector so subtle execution contrasts pop
          const conceptVec = computeDeterministicSemanticVector(clean);
          const blended = onnxVec.map((v, i) => v * 0.85 + conceptVec[i] * 0.15);
          return { vector: l2Normalize(blended), modelName: DEFAULT_ONNX_MODEL };
        }
        if (onnxVec.length > 0) {
          return { vector: l2Normalize(onnxVec), modelName: DEFAULT_ONNX_MODEL };
        }
      } catch (err) {
        onnxLoadError = err?.message || String(err);
      }
    }
  }

  return {
    vector: computeDeterministicSemanticVector(clean),
    modelName: FALLBACK_MODEL_NAME,
  };
}

export function buildAnimeMetadataText(anime) {
  const tags = (anime.tags || [])
    .map((t) => (typeof t === 'string' ? t : t.name))
    .filter(Boolean)
    .slice(0, 18);
  const genres = (anime.genres || []).filter(Boolean);
  const parts = [
    `Title: ${anime.title || ''}`,
    `Format: ${anime.format || 'TV'}${anime.episodes_total ? `, ${anime.episodes_total} episodes` : ''}`,
    genres.length ? `Genres: ${genres.join(', ')}` : '',
    tags.length ? `Themes & Tags: ${tags.join(', ')}` : '',
    anime.vibe_summary ? `Tone: ${anime.vibe_summary}` : '',
    anime.pacing_note ? `Pacing: ${anime.pacing_note}` : '',
    anime.synopsis ? `Synopsis: ${String(anime.synopsis).slice(0, 900)}` : '',
  ].filter(Boolean);
  return parts.join('\n');
}

export function buildPositiveNotesText(anime, sessions = []) {
  const sessionNotes = sessions
    .filter((s) => s.notes && (!s.rating || s.rating >= 7))
    .map((s) => s.notes);
  const parts = [
    anime.liked_summary ? `Liked: ${anime.liked_summary}` : '',
    anime.favorite_characters ? `Favorite characters: ${anime.favorite_characters}` : '',
    anime.favorite_moments ? `Favorite moments: ${anime.favorite_moments}` : '',
    anime.relationship_notes ? `Relationship dynamics: ${anime.relationship_notes}` : '',
    anime.story_notes ? `Story elements: ${anime.story_notes}` : '',
    anime.personal_notes && ['S', 'A+', 'A'].includes(anime.tier) ? `Notes: ${anime.personal_notes}` : '',
    ...sessionNotes,
  ].filter(Boolean);
  return parts.join('\n').trim();
}

export function buildNegativeNotesText(anime, sessions = []) {
  const sessionNeg = sessions
    .filter((s) => s.notes && s.rating && s.rating <= 5.5)
    .map((s) => s.notes);
  const dropReasons = Array.isArray(anime.drop_reasons) && anime.drop_reasons.length
    ? `Drop reasons: ${anime.drop_reasons.map((r) => r.replace(/_/g, ' ')).join(', ')}`
    : '';
  const parts = [
    anime.disliked_summary ? `Disliked: ${anime.disliked_summary}` : '',
    anime.wish_different ? `Wished was different: ${anime.wish_different}` : '',
    dropReasons,
    anime.personal_notes && (anime.tier === 'DROPPED' || anime.tier === 'C' || anime.watch_status === 'dropped')
      ? `Notes: ${anime.personal_notes}`
      : '',
    ...sessionNeg,
  ].filter(Boolean);
  return parts.join('\n').trim();
}

/**
 * Fetches a cached embedding from DB or computes & persists it if missing or source text changed.
 */
export async function getOrCreateEmbedding({
  entityType,
  entityId,
  userId = 0,
  text,
  allowOnnx = true,
}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;
  const contentHash = hashContent(cleanText);

  const cached = await db.get(
    `SELECT * FROM anime_embeddings
     WHERE entity_type = ? AND entity_id = ? AND user_id = ? AND content_hash = ?
     ORDER BY updated_at DESC LIMIT 1`,
    entityType,
    String(entityId),
    Number(userId || 0),
    contentHash
  );
  if (cached) {
    const vec = safeJsonParse(cached.vector_json, null);
    if (Array.isArray(vec) && vec.length > 0) {
      return { vector: vec, modelName: cached.model_name, fromCache: true };
    }
  }

  const { vector, modelName } = await embedText(cleanText, { allowOnnx });
  await db.run(
    `INSERT INTO anime_embeddings (entity_type, entity_id, user_id, model_name, content_hash, dimensions, vector_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(entity_type, entity_id, user_id, model_name) DO UPDATE SET
       content_hash = excluded.content_hash,
       dimensions = excluded.dimensions,
       vector_json = excluded.vector_json,
       updated_at = datetime('now')`,
    entityType,
    String(entityId),
    Number(userId || 0),
    modelName,
    contentHash,
    vector.length,
    JSON.stringify(vector)
  );
  return { vector, modelName, fromCache: false };
}

export async function getStoredEmbeddingsMap(entityType, userId = 0) {
  const rows = await db.all(
    `SELECT entity_id, model_name, content_hash, vector_json
     FROM anime_embeddings
     WHERE entity_type = ? AND user_id = ?`,
    entityType,
    Number(userId || 0)
  );
  const map = new Map();
  for (const r of rows) {
    const vec = safeJsonParse(r.vector_json, null);
    if (Array.isArray(vec) && vec.length > 0) {
      map.set(String(r.entity_id), { vector: vec, modelName: r.model_name, contentHash: r.content_hash });
    }
  }
  return map;
}

export async function getEmbeddingEngineStatus() {
  const countRow = await db.get('SELECT COUNT(*) AS c FROM anime_embeddings');
  const byModel = await db.all(
    `SELECT model_name, COUNT(*) AS c FROM anime_embeddings GROUP BY model_name`
  );
  return {
    configuredModel: DEFAULT_ONNX_MODEL,
    activeBackend,
    onnxLoadError,
    modelsDir: MODELS_DIR,
    cachedVectors: Number(countRow?.c || 0),
    byModel: byModel.map((m) => ({ model: m.model_name, count: Number(m.c) })),
  };
}
