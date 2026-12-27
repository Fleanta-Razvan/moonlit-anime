// Blanks user-written free-text notes when "Include personal notes in AI exports" is OFF.
// System-generated fields (e.g. pacing_note, predicted_tier_note) and lossless backups are preserved.
const SYSTEM_NOTE_KEYS = new Set(['pacing_note', 'predicted_tier_note']);
const NOTE_KEY =
  /^(?:notes?|personal_notes|session_notes|relationship_notes|story_notes|reason_note|freeform_taste_statement|textDealbreakers|snippet|evidence)$|liked|disliked|wish|favorite_char|favorite_mom|relationship_dyn|story_elem|observation|taste_statement/i;

export function scrubNotes(value, hide = false) {
  if (typeof value === 'string') return hide ? '' : value;
  if (Array.isArray(value)) return value.map((v) => scrubNotes(v, hide));
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, scrubNotes(v, hide)]));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      scrubNotes(v, hide || (!SYSTEM_NOTE_KEYS.has(k) && NOTE_KEY.test(k))),
    ])
  );
}
