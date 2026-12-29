import React, { useEffect, useState } from 'react';
import { Sliders, Save, Check, RotateCcw, Sparkles, Scale } from 'lucide-react';
import { api } from '../../api';
import { getCachedValue, setCachedValue } from '../../hooks/useSwrCache';
import type { AnimeSubRatingsResponse, TierKey } from '../../types';

interface Props {
  animeId: number;
  currentTier: TierKey | null;
  onSaved: () => void;
  onApplySuggestedTier: (tier: TierKey) => void;
}

export const SubRatingPanel = React.memo(function SubRatingPanel({
  animeId,
  currentTier,
  onSaved,
  onApplySuggestedTier,
}: Props) {
  const initCache = getCachedValue<AnimeSubRatingsResponse>(`subratings:${animeId}`);
  const [data, setData] = useState<AnimeSubRatingsResponse | null>(() => initCache ?? null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | undefined>(() => initCache?.template?.id);
  const [draftScores, setDraftScores] = useState<Record<number, number | null>>(() => {
    const sMap: Record<number, number | null> = {};
    for (const b of initCache?.breakdown || []) sMap[b.criterion_id] = b.score;
    return sMap;
  });
  const [draftNotes, setDraftNotes] = useState<Record<number, string>>(() => {
    const nMap: Record<number, string> = {};
    for (const b of initCache?.breakdown || []) nMap[b.criterion_id] = b.note || '';
    return nMap;
  });
  const [loading, setLoading] = useState(() => !initCache);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(tmplId?: number) {
    const key = tmplId ? `subratings:${animeId}:${tmplId}` : `subratings:${animeId}`;
    const cached = getCachedValue<AnimeSubRatingsResponse>(key);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getAnimeSubRatings(animeId, tmplId);
      setCachedValue(key, res);
      if (!tmplId) setCachedValue(`subratings:${animeId}`, res);
      setData(res);
      setSelectedTemplateId(res.template.id);
      const sMap: Record<number, number | null> = {};
      const nMap: Record<number, string> = {};
      for (const b of res.breakdown) {
        sMap[b.criterion_id] = b.score;
        nMap[b.criterion_id] = b.note || '';
      }
      setDraftScores(sMap);
      setDraftNotes(nMap);
    } catch (e) {
      if (!cached) setError(e instanceof Error ? e.message : 'Could not load sub-ratings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(selectedTemplateId);
  }, [animeId]);

  if (loading && !data) {
    return <div className="h-52 animate-pulse rounded-2xl bg-white/[0.04]" />;
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const scaleMax = Number(data.template.scale_max || 10);
  const scaleStep = Number(data.template.scale_step || 0.5);

  // Live preview of normalized weighted average (ignoring null / unrated criteria)
  const ratedEntries = data.breakdown.filter((b) => draftScores[b.criterion_id] !== null && draftScores[b.criterion_id] !== undefined);
  const activeWeightSum = ratedEntries.reduce((acc, b) => acc + Math.max(0, Number(b.weight || 0)), 0);
  const liveWeightedScore =
    activeWeightSum > 0
      ? Number(
          ratedEntries
            .reduce(
              (acc, b) => acc + Number(draftScores[b.criterion_id]!) * (Number(b.weight || 0) / activeWeightSum),
              0
            )
            .toFixed(2)
        )
      : null;
  const liveScore10 = liveWeightedScore !== null ? Number(((liveWeightedScore / scaleMax) * 10).toFixed(2)) : null;

  async function handleSave() {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        templateId: data.template.id,
        ratings: data.breakdown.map((b) => ({
          criterion_id: b.criterion_id,
          score: draftScores[b.criterion_id] ?? null,
          note: draftNotes[b.criterion_id] || '',
        })),
      };
      const updated = await api.saveAnimeSubRatings(animeId, payload);
      setData(updated);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1600);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save sub-ratings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Template Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-violet-300" />
            <h3 className="text-sm font-bold text-white">Weighted Sub-Ratings</h3>
          </div>
          <p className="text-[11px] text-slate-400">
            Unrated criteria are excluded automatically (normalized weights — never treated as zero).
          </p>
        </div>

        <select
          value={data.template.id}
          onChange={(e) => {
            const nextId = Number(e.target.value);
            setSelectedTemplateId(nextId);
            load(nextId);
          }}
          aria-label="Choose rating template"
          className="ac-select h-10 w-full rounded-full border border-white/[0.12] bg-[#060711] pl-3.5 text-xs font-semibold text-white focus:border-violet-400 focus:outline-none sm:h-9 sm:w-auto"
        >
          {data.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} (0–{t.scale_max})
            </option>
          ))}
        </select>
      </div>

      {/* Computed Score + Community Delta Card */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.08] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-violet-200/80">
            Weighted Score
          </p>
          <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums">
            {liveWeightedScore !== null ? `${liveWeightedScore}` : '—'}
            <span className="ml-1 text-xs font-semibold text-slate-400">/ {scaleMax}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-300 tabular-nums">
            {ratedEntries.length}/{data.breakdown.length} criteria rated
            {scaleMax !== 10 && liveScore10 !== null ? ` · ${liveScore10}/10` : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
          <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <Scale className="h-3 w-3" /> vs Community
          </p>
          <div className="mt-1.5 space-y-1 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">MAL</span>
              <span className="font-semibold text-white">
                {data.comparison.malScore ?? '—'}
                {liveScore10 !== null && data.comparison.malScore !== null && (
                  <span
                    className={`ml-1.5 text-[11px] ${
                      liveScore10 - data.comparison.malScore >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    ({liveScore10 - data.comparison.malScore >= 0 ? '+' : ''}
                    {(liveScore10 - data.comparison.malScore).toFixed(2)})
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">AniList</span>
              <span className="font-semibold text-white">
                {data.comparison.anilistScore ?? '—'}
                {liveScore10 !== null && data.comparison.anilistScore !== null && (
                  <span
                    className={`ml-1.5 text-[11px] ${
                      liveScore10 - data.comparison.anilistScore >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    ({liveScore10 - data.comparison.anilistScore >= 0 ? '+' : ''}
                    {(liveScore10 - data.comparison.anilistScore).toFixed(2)})
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
          <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <Sparkles className="h-3 w-3 text-violet-300" /> Suggested Tier
          </p>
          {data.suggestedTier ? (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="font-display text-xl font-extrabold text-white">{data.suggestedTier}</span>
              {currentTier !== data.suggestedTier && (
                <button
                  type="button"
                  onClick={() => onApplySuggestedTier(data.suggestedTier!)}
                  className="ac-press rounded-full bg-violet-500/20 px-3 py-1 text-[11px] font-bold text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30"
                >
                  Apply {data.suggestedTier}
                </button>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Rate criteria to get a suggestion.</p>
          )}
          <p className="mt-1 text-[10px] text-slate-500">Never overwrites your tier automatically.</p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Criteria Controls */}
      <div className="space-y-2.5">
        {data.breakdown.map((b) => {
          const val = draftScores[b.criterion_id];
          const isRated = val !== null && val !== undefined;
          const effWeightPct =
            isRated && activeWeightSum > 0
              ? Math.round((Number(b.weight || 0) / activeWeightSum) * 1000) / 10
              : 0;
          const contribution =
            isRated && activeWeightSum > 0
              ? Number((Number(val) * (Number(b.weight || 0) / activeWeightSum)).toFixed(2))
              : null;

          return (
            <div
              key={b.criterion_id}
              className="rounded-2xl border border-white/[0.07] bg-[#060711]/70 p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-white">{b.label}</span>
                  <span className="ml-2 text-[10px] font-medium text-slate-400 tabular-nums">
                    Weight {b.weight} ({isRated ? `${effWeightPct}% active` : `${b.templateWeightPct}% base`})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {contribution !== null && (
                    <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-200 tabular-nums">
                      +{contribution} pts
                    </span>
                  )}
                  <span className="min-w-[46px] text-right font-mono text-xs font-extrabold text-white tabular-nums">
                    {isRated ? `${val}` : 'Unrated'}
                  </span>
                  {isRated && (
                    <button
                      type="button"
                      onClick={() => setDraftScores((prev) => ({ ...prev, [b.criterion_id]: null }))}
                      aria-label={`Clear ${b.label} score`}
                      title="Mark unrated"
                      className="ac-press flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.06] text-slate-400 hover:bg-white/[0.14] hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={scaleMax}
                  step={scaleStep}
                  value={isRated ? val : 0}
                  onChange={(e) =>
                    setDraftScores((prev) => ({ ...prev, [b.criterion_id]: Number(e.target.value) }))
                  }
                  aria-label={`${b.label} score`}
                  className="h-1.5 flex-1 cursor-pointer accent-violet-400"
                />
                <input
                  type="number"
                  min={0}
                  max={scaleMax}
                  step={scaleStep}
                  placeholder="—"
                  value={isRated ? val : ''}
                  onChange={(e) =>
                    setDraftScores((prev) => ({
                      ...prev,
                      [b.criterion_id]: e.target.value === '' ? null : Math.min(scaleMax, Math.max(0, Number(e.target.value))),
                    }))
                  }
                  className="h-8 w-16 rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-center text-xs font-semibold text-white tabular-nums focus:border-violet-400 focus:outline-none"
                />
              </div>

              <input
                type="text"
                value={draftNotes[b.criterion_id] || ''}
                onChange={(e) => setDraftNotes((prev) => ({ ...prev, [b.criterion_id]: e.target.value }))}
                placeholder={`Optional note on ${b.label.toLowerCase()}...`}
                className="mt-2 h-8 w-full rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 text-[11px] text-slate-200 placeholder-slate-600 focus:border-violet-400/50 focus:outline-none"
              />
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
        >
          {savedFlash ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Saving…' : savedFlash ? 'Sub-Ratings Saved' : 'Save Sub-Ratings'}
        </button>
      </div>
    </div>
  );
});
