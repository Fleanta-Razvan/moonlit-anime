import React, { useEffect, useState, useCallback } from 'react';
import {
  Upload,
  ArrowLeft,
  ArrowRight,
  Search,
  Plus,
  X,
  SkipForward,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../api';
import type { OnboardingStateResponse, OnboardingRecItem, ExternalSearchResult } from '../types';
import { SheetModal } from './SheetModal';
import { RecommendationExplanationDrawer } from './RecommendationExplanationDrawer';

interface Props {
  open: boolean;
  onClose: () => void;
  onCompleted: () => void;
  onOpenMigrationWizard: () => void;
}

const STEPS = [
  { num: 1, key: 'welcome', label: 'Welcome' },
  { num: 2, key: 'import', label: 'Import' },
  { num: 3, key: 'favorites', label: 'Favorites' },
  { num: 4, key: 'preferences', label: 'Taste' },
  { num: 5, key: 'dislikes', label: 'Avoid' },
  { num: 6, key: 'calibration', label: 'Calibrate' },
  { num: 7, key: 'recommendations', label: 'Picks' },
];

function OnboardingPoster({
  src,
  title,
  className,
}: {
  src?: string | null;
  title: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    const initials = title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center bg-gradient-to-br from-violet-500/25 via-[#181D38] to-[#0D1022] font-display text-[11px] font-bold text-violet-200 ring-1 ring-inset ring-white/10 ${className}`}
      >
        {initials || 'AN'}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 bg-[#141830] object-cover ring-1 ring-inset ring-white/10 ${className}`}
    />
  );
}

export function OnboardingWizard({ open, onClose, onCompleted, onOpenMigrationWizard }: Props) {
  const [data, setData] = useState<OnboardingStateResponse | null>(null);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recs, setRecs] = useState<OnboardingRecItem[]>([]);
  const [savedRecIds, setSavedRecIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const [favQuery, setFavQuery] = useState('');
  const [favResults, setFavResults] = useState<ExternalSearchResult[]>([]);
  const [searchingFav, setSearchingFav] = useState(false);
  const [customDislikeInput, setCustomDislikeInput] = useState('');

  const loadState = useCallback(async () => {
    try {
      const res = await api.getOnboardingState();
      setData(res);
      setStep(res.state.currentStep || 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding state.');
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadState();
    }
  }, [open, loadState]);

  const persistPatch = async (patch: Record<string, unknown>, nextStep?: number) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.saveOnboardingProgress({
        ...patch,
        currentStep: nextStep ?? step,
      });
      setData(updated);
      if (nextStep !== undefined) setStep(nextStep);
      return updated;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save progress.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const goNext = async () => {
    if (!data) return;
    const skipped = new Set(data.adaptive.skippedSteps || []);
    let target = Math.min(7, step + 1);
    while (target < 7) {
      const meta = STEPS.find((s) => s.num === target);
      if (meta && skipped.has(meta.key)) {
        target += 1;
      } else {
        break;
      }
    }
    await persistPatch({}, target);
    if (target === 7) {
      await loadFirstRecommendations();
    }
  };

  const goBack = async () => {
    const target = Math.max(1, step - 1);
    await persistPatch({}, target);
  };

  const loadFirstRecommendations = async () => {
    setLoadingRecs(true);
    setError(null);
    try {
      const res = await api.getOnboardingRecommendations(6);
      setRecs(res.recommendations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate recommendations.');
    } finally {
      setLoadingRecs(false);
    }
  };

  useEffect(() => {
    if (open && step === 7 && recs.length === 0 && !loadingRecs) {
      loadFirstRecommendations();
    }
  }, [open, step, recs.length, loadingRecs]);

  const searchFavorites = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!favQuery.trim()) return;
    setSearchingFav(true);
    try {
      const res = await api.searchExternal(favQuery.trim());
      setFavResults(res.results || []);
    } catch {
      setFavResults([]);
    } finally {
      setSearchingFav(false);
    }
  };

  const toggleInList = (arr: string[], val: string) =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];

  const handleSaveRec = async (rec: OnboardingRecItem, status: 'wishlist' | 'completed') => {
    try {
      try {
        await api.addAnime({
          anilist_id: rec.anilist_id,
          title: rec.title,
          format: rec.format || 'TV',
          release_year: rec.release_year,
          episodes_total: rec.episodes_total,
          poster_url: rec.poster_url,
          watch_status: status,
        });
      } catch (addErr) {
        // Ignore duplicate (already in library)
        const msg = addErr instanceof Error ? addErr.message : '';
        if (!/already in your library/i.test(msg)) throw addErr;
      }
      setSavedRecIds((prev) => new Set(prev).add(rec.anilist_id));
      await api.submitRecommendationFeedback({
        anilist_id: rec.anilist_id,
        title: rec.title,
        feedback_type: status === 'completed' ? 'already_watched' : 'added_to_watchlist',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save anime.');
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      await api.completeOnboarding({ addFavoritesToLibrary: true });
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish onboarding.');
    } finally {
      setSaving(false);
    }
  };

  const state = data?.state;
  const options = data?.options;
  const pct = Math.round((step / 7) * 100);

  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Moonlit Taste Setup" maxWidthClass="max-w-2xl">
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Minimal Progress Header */}
        <div className="shrink-0 border-b border-white/[0.08] px-5 pb-3.5 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Taste setup</h2>
              <p className="text-xs text-slate-400 tabular-nums">
                Step {step} of 7 · {STEPS[step - 1]?.label}
              </p>
            </div>
            <button
              type="button"
              onClick={handleFinish}
              className="ac-press rounded-full px-3 py-1.5 text-xs font-medium text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              Skip
            </button>
          </div>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-violet-400 transition-[width] duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-2.5 hidden grid-cols-7 gap-1 sm:grid">
            {STEPS.map((s) => (
              <button
                key={s.num}
                type="button"
                onClick={() => persistPatch({}, s.num)}
                className={`truncate rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors ${
                  step === s.num
                    ? 'bg-white/[0.10] text-white'
                    : step > s.num
                    ? 'text-slate-300 hover:bg-white/[0.04]'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="ac-scroll-contain flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {!data || !state || !options ? (
            <div className="space-y-3">
              <div className="ac-skeleton h-20 rounded-xl" />
              <div className="ac-skeleton h-32 rounded-xl" />
            </div>
          ) : (
            <>
              {/* STEP 1: WELCOME */}
              {step === 1 && (
                <div className="space-y-4 py-6 text-center">
                  <img
                    src="/logo-symbol-white.svg"
                    alt="Moonlit Anime"
                    className="mx-auto h-11 w-11 opacity-90"
                  />
                  <h3 className="font-display text-2xl font-bold tracking-tight text-white">
                    Recommendations shaped by your taste
                  </h3>
                  <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-400">
                    Share a few favorites and dealbreakers so Moonlit can rank your queue with clear, grounded reasoning. Everything stays private and local.
                  </p>
                  {data.adaptive.importedCount > 0 && (
                    <div className="mx-auto max-w-md rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-slate-300">
                      Found <strong className="text-white tabular-nums">{data.adaptive.importedCount}</strong> anime already in your library. Redundant steps will be skipped automatically.
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: IMPORT */}
              {step === 2 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">Bring your existing list</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Import from AniList, MyAnimeList, or a Moonlit backup, or start fresh in under a minute.
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={onOpenMigrationWizard}
                      className="ac-press flex flex-col items-start gap-2 rounded-xl border border-violet-400/40 bg-violet-500/[0.12] p-4 text-left hover:bg-violet-500/20"
                    >
                      <Upload className="h-4 w-4 text-violet-300" />
                      <div className="text-sm font-semibold text-white">Import existing library</div>
                      <p className="text-xs leading-relaxed text-slate-300">
                        AniList username, MAL XML/CSV, Kitsu, Simkl, or Moonlit JSON backup.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      className="ac-press flex flex-col items-start gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-left hover:bg-white/[0.06]"
                    >
                      <SkipForward className="h-4 w-4 text-slate-400" />
                      <div className="text-sm font-semibold text-white">Start fresh</div>
                      <p className="text-xs leading-relaxed text-slate-400">
                        Pick a few favorite anime and preferences manually.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: FAVORITES */}
              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">Pick anime you love</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Search AniList or tap starter picks to seed your taste profile.
                    </p>
                  </div>
                  <form onSubmit={searchFavorites} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={favQuery}
                        onChange={(e) => setFavQuery(e.target.value)}
                        placeholder="Search AniList (e.g. Frieren, Steins;Gate)…"
                        className="h-10 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searchingFav}
                      className="ac-press h-10 rounded-xl bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                    >
                      {searchingFav ? '…' : 'Search'}
                    </button>
                  </form>

                  {state.favorites.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {state.favorites.map((fav) => (
                        <span
                          key={fav.title}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/20 px-2.5 py-1 text-xs font-medium text-violet-100 ring-1 ring-inset ring-violet-400/35"
                        >
                          {fav.title}
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch({
                                favorites: state.favorites.filter((f) => f.title !== fav.title),
                              })
                            }
                            aria-label={`Remove ${fav.title}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {(favResults.length > 0
                      ? favResults.slice(0, 6).map((r) => ({
                          anilist_id: r.anilist_id,
                          title: r.title,
                          genres: r.genres,
                          poster_url: r.poster_url,
                        }))
                      : data.calibrationAnime
                    ).map((item) => {
                      const selected = state.favorites.some((f) => f.title === item.title);
                      return (
                        <button
                          key={item.anilist_id || item.title}
                          type="button"
                          onClick={() => {
                            const next = selected
                              ? state.favorites.filter((f) => f.title !== item.title)
                              : [...state.favorites, item];
                            persistPatch({ favorites: next });
                          }}
                          className={`ac-press flex items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                            selected
                              ? 'border-violet-400/60 bg-violet-500/[0.18]'
                              : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06]'
                          }`}
                        >
                          <OnboardingPoster
                            src={item.poster_url}
                            title={item.title}
                            className="h-14 w-10 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 text-xs font-medium text-white">{item.title}</div>
                            <div className="truncate text-[10px] text-slate-400">
                              {(item.genres || []).slice(0, 2).join(', ')}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 4: PREFERENCES */}
              {step === 4 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">Genres &amp; storytelling</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Select the genres and storytelling qualities that consistently work for you.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-400">Genres</div>
                    <div className="flex flex-wrap gap-1.5">
                      {options.genres.map((g) => {
                        const active = state.lovedGenres.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => persistPatch({ lovedGenres: toggleInList(state.lovedGenres, g) })}
                            className={`ac-press min-h-[34px] rounded-lg px-3 text-xs font-medium ring-1 ring-inset transition-colors ${
                              active
                                ? 'bg-violet-500/[0.22] text-white ring-violet-400/50'
                                : 'bg-white/[0.03] text-slate-300 ring-white/[0.08] hover:bg-white/[0.07]'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-400">Story &amp; character execution</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {options.executionTraits.map((tr) => {
                        const active = state.executionTraits.includes(tr.key);
                        return (
                          <button
                            key={tr.key}
                            type="button"
                            onClick={() =>
                              persistPatch({ executionTraits: toggleInList(state.executionTraits, tr.key) })
                            }
                            className={`ac-press min-h-[42px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                              active
                                ? 'border-violet-400/55 bg-violet-500/[0.18] text-white'
                                : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                            }`}
                          >
                            {tr.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 5: DISLIKES */}
              {step === 5 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">What to avoid</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Dislikes lower matching shows and add transparent caveats when a pick touches them.
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {options.dislikes.map((d) => {
                      const active = state.dislikes.includes(d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => persistPatch({ dislikes: toggleInList(state.dislikes, d.key) })}
                          className={`ac-press min-h-[42px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                            active
                              ? 'border-rose-400/50 bg-rose-500/15 text-rose-100'
                              : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customDislikeInput}
                      onChange={(e) => setCustomDislikeInput(e.target.value)}
                      placeholder="Add your own (e.g. amnesia arcs, rushed finales)"
                      className="h-10 flex-1 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder-slate-500 focus:border-rose-400/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customDislikeInput.trim();
                        if (!clean) return;
                        persistPatch({ customDislikes: [...new Set([...state.customDislikes, clean])] });
                        setCustomDislikeInput('');
                      }}
                      className="ac-press inline-flex h-10 items-center gap-1 rounded-xl border border-white/[0.10] bg-white/[0.06] px-3.5 text-xs font-medium text-white hover:bg-white/[0.12]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                  {state.customDislikes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {state.customDislikes.map((cd) => (
                        <span
                          key={cd}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs text-rose-100 ring-1 ring-inset ring-rose-400/25"
                        >
                          {cd}
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch({ customDislikes: state.customDislikes.filter((x) => x !== cd) })
                            }
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 6: CALIBRATION */}
              {step === 6 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">Quick calibration</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Rate 2–3 shows you know so your scoring scale is calibrated. Leave unseen ones blank.
                    </p>
                  </div>
                  <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02]">
                    {data.calibrationAnime.map((ca) => {
                      const val = state.calibrationRatings[String(ca.anilist_id)] ?? 0;
                      return (
                        <div
                          key={ca.anilist_id}
                          className="flex flex-wrap items-center justify-between gap-3 p-3"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <OnboardingPoster
                              src={ca.poster_url}
                              title={ca.title}
                              className="h-16 w-11 rounded-lg"
                            />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium text-white">{ca.title}</div>
                              <div className="text-[11px] text-slate-400">
                                {ca.vibe} · {ca.release_year}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            {[4, 6, 8, 9, 10].map((score) => (
                              <button
                                key={score}
                                type="button"
                                onClick={() => {
                                  const next = { ...state.calibrationRatings };
                                  if (next[String(ca.anilist_id)] === score) delete next[String(ca.anilist_id)];
                                  else next[String(ca.anilist_id)] = score;
                                  persistPatch({ calibrationRatings: next });
                                }}
                                className={`ac-press h-9 w-9 rounded-lg font-mono text-xs font-medium tabular-nums transition-colors ${
                                  val === score
                                    ? 'bg-white text-[#060711]'
                                    : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.12]'
                                }`}
                              >
                                {score}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 7: FIRST PICKS */}
              {step === 7 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white">Your first picks</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Ranked from your selections. Save any you want to start your watchlist.
                    </p>
                  </div>
                  {loadingRecs ? (
                    <div className="space-y-3">
                      <div className="ac-skeleton h-28 rounded-xl" />
                      <div className="ac-skeleton h-28 rounded-xl" />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {recs.map((rec) => {
                        const saved = savedRecIds.has(rec.anilist_id);
                        return (
                          <div
                            key={rec.anilist_id}
                            className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5"
                          >
                            <div className="flex items-start gap-3">
                              <OnboardingPoster
                                src={rec.poster_url}
                                title={rec.title}
                                className="h-24 w-16 rounded-xl"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <span className="text-sm font-semibold text-white">{rec.title}</span>
                                  <span className="font-mono text-xs text-violet-300 tabular-nums">
                                    {rec.match_score}% match
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {rec.release_year} · {rec.episodes_total} eps · {rec.genres.slice(0, 3).join(', ')}
                                </div>
                                <p className="line-clamp-2 text-xs text-slate-300">{rec.synopsis}</p>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={saved}
                                    onClick={() => handleSaveRec(rec, 'wishlist')}
                                    className={`ac-press min-h-[34px] rounded-full px-3.5 text-xs font-semibold ${
                                      saved
                                        ? 'bg-emerald-500/20 text-emerald-200'
                                        : 'bg-white text-[#060711] hover:bg-slate-200'
                                    }`}
                                  >
                                    {saved ? 'Saved' : 'Add to watchlist'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saved}
                                    onClick={() => handleSaveRec(rec, 'completed')}
                                    className="ac-press min-h-[34px] rounded-full bg-white/[0.06] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.12]"
                                  >
                                    Already watched
                                  </button>
                                </div>
                              </div>
                            </div>
                            <RecommendationExplanationDrawer
                              explanation={rec.recommendation_explanation}
                              matchScore={rec.match_score}
                              compact
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Safe-area-aware Footer Controls */}
        <div className="pb-safe flex shrink-0 items-center justify-between border-t border-white/[0.08] px-5 pt-3.5">
          <button
            type="button"
            disabled={step <= 1 || saving}
            onClick={goBack}
            className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-medium text-slate-200 hover:bg-white/[0.12] disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>

          {step < 7 ? (
            <button
              type="button"
              disabled={saving}
              onClick={goNext}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-45"
            >
              {step === 6 ? 'Show my picks' : 'Continue'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-6 text-xs font-semibold text-[#060711] hover:bg-slate-200"
            >
              <CheckCircle2 className="h-4 w-4" /> Finish setup
            </button>
          )}
        </div>
      </div>
    </SheetModal>
  );
}
