import React, { useEffect, useState, useCallback } from 'react';
import {
  Sparkles,
  Upload,
  Heart,
  Sliders,
  ShieldAlert,
  Star,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Search,
  Plus,
  X,
  SkipForward,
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
  { num: 1, key: 'welcome', label: 'Welcome', icon: Sparkles },
  { num: 2, key: 'import', label: 'Import', icon: Upload },
  { num: 3, key: 'favorites', label: 'Favorites', icon: Heart },
  { num: 4, key: 'preferences', label: 'Taste', icon: Sliders },
  { num: 5, key: 'dislikes', label: 'Avoid', icon: ShieldAlert },
  { num: 6, key: 'calibration', label: 'Calibrate', icon: Star },
  { num: 7, key: 'recommendations', label: 'First Picks', icon: CheckCircle2 },
];

export function OnboardingWizard({ open, onClose, onCompleted, onOpenMigrationWizard }: Props) {
  const [data, setData] = useState<OnboardingStateResponse | null>(null);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recs, setRecs] = useState<OnboardingRecItem[]>([]);
  const [savedRecIds, setSavedRecIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // Favorites search state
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
    // Adaptive skipping: if user already imported substantial history, skip redundant manual steps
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
      await api.addFranchiseNode(
        {
          anilist_id: rec.anilist_id,
          title: rec.title,
          format: rec.format,
          year: rec.release_year,
          episodes: rec.episodes_total,
          poster_url: rec.poster_url,
        },
        status
      );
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
    <SheetModal open={open} onClose={onClose} ariaLabel="Moonlit Anime Personalization Onboarding" maxWidthClass="max-w-3xl">
      <div className="flex max-h-[88dvh] flex-col">
        {/* Progress Header */}
        <div className="border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-white">Tune Your Moonlit Taste Engine</h2>
                <p className="text-[11px] text-slate-400">
                  Step {step} of 7 · {STEPS[step - 1]?.label}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleFinish}
              className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-400 hover:bg-white/[0.06] hover:text-white"
            >
              Skip setup
            </button>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-2 hidden grid-cols-7 gap-1 sm:grid">
            {STEPS.map((s) => (
              <button
                key={s.num}
                type="button"
                onClick={() => persistPatch({}, s.num)}
                className={`truncate rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  step === s.num
                    ? 'bg-violet-500/25 text-violet-100'
                    : step > s.num
                    ? 'text-emerald-300 hover:bg-white/[0.05]'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {s.num}. {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {!data || !state || !options ? (
            <div className="space-y-3">
              <div className="ac-skeleton h-20 rounded-2xl" />
              <div className="ac-skeleton h-32 rounded-2xl" />
            </div>
          ) : (
            <>
              {/* STEP 1: WELCOME */}
              {step === 1 && (
                <div className="space-y-4 py-4 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/30 to-indigo-500/30 ring-1 ring-violet-400/40">
                    <Sparkles className="h-7 w-7 text-violet-200" />
                  </div>
                  <h3 className="font-display text-2xl font-extrabold text-white">
                    Anime recommendations that actually know your taste
                  </h3>
                  <p className="mx-auto max-w-lg text-sm leading-relaxed text-slate-300">
                    Moonlit Anime learns what you love—and what makes you drop a show—so every recommendation comes with clear, honest reasoning. Everything stays private and local.
                  </p>
                  {data.adaptive.importedCount > 0 && (
                    <div className="mx-auto max-w-md rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                      Detected <strong>{data.adaptive.importedCount}</strong> anime already in your library. We&apos;ll automatically skip redundant steps!
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: IMPORT HISTORY */}
              {step === 2 && (
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-white">Bring your existing anime list</h3>
                  <p className="text-xs text-slate-400">
                    Importing from AniList, MyAnimeList, or a Moonlit backup immediately calibrates your taste engine. You can also skip this and set up manually.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={onOpenMigrationWizard}
                      className="ac-press flex flex-col items-start gap-2 rounded-2xl border border-violet-400/35 bg-violet-500/15 p-4 text-left hover:bg-violet-500/25"
                    >
                      <Upload className="h-5 w-5 text-violet-300" />
                      <div className="text-sm font-bold text-white">Launch AniList / MAL Migration Wizard</div>
                      <p className="text-xs text-slate-300">
                        Import by AniList username, MAL XML/CSV, Kitsu, Simkl, or Moonlit JSON backup with conflict preview.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      className="ac-press flex flex-col items-start gap-2 rounded-2xl border border-white/[0.10] bg-white/[0.03] p-4 text-left hover:bg-white/[0.07]"
                    >
                      <SkipForward className="h-5 w-5 text-slate-300" />
                      <div className="text-sm font-bold text-white">Start Fresh (Manual Setup)</div>
                      <p className="text-xs text-slate-400">
                        Pick a few favorite anime and taste preferences in under 60 seconds.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: SELECT FAVORITES */}
              {step === 3 && (
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-white">Pick anime you genuinely love</h3>
                  <p className="text-xs text-slate-400">
                    Search or tap from the starter picks below. These seed your local semantic taste profile.
                  </p>
                  <form onSubmit={searchFavorites} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={favQuery}
                        onChange={(e) => setFavQuery(e.target.value)}
                        placeholder="Search AniList (e.g. Frieren, Call of the Night, Steins;Gate)..."
                        className="w-full rounded-xl border border-white/15 bg-white/[0.05] py-2.5 pl-9 pr-3 text-xs text-white placeholder-slate-400 focus:border-violet-400 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searchingFav}
                      className="rounded-xl bg-violet-500 px-4 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
                    >
                      {searchingFav ? '...' : 'Search'}
                    </button>
                  </form>

                  {/* Selected favorites */}
                  {state.favorites.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {state.favorites.map((fav) => (
                        <span
                          key={fav.title}
                          className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/25 px-3 py-1 text-xs font-semibold text-violet-100 ring-1 ring-violet-400/40"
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

                  {/* Quick clickable grid (search results or calibration catalog) */}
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
                          className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                            selected
                              ? 'border-violet-400 bg-violet-500/20'
                              : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
                          }`}
                        >
                          {item.poster_url && (
                            <img
                              src={item.poster_url}
                              alt=""
                              className="h-12 w-9 shrink-0 rounded-md object-cover"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 text-xs font-bold text-white">{item.title}</div>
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

              {/* STEP 4: IDENTIFY PREFERENCES */}
              {step === 4 && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-lg font-bold text-white">What genres &amp; execution styles pull you in?</h3>
                    <p className="text-xs text-slate-400">
                      Go beyond genre labels — tell Moonlit how you like stories executed.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Genres</div>
                    <div className="flex flex-wrap gap-2">
                      {options.genres.map((g) => {
                        const active = state.lovedGenres.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() => persistPatch({ lovedGenres: toggleInList(state.lovedGenres, g) })}
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition-colors ${
                              active
                                ? 'bg-violet-500/30 text-white ring-violet-400/60'
                                : 'bg-white/[0.04] text-slate-300 ring-white/10 hover:bg-white/[0.09]'
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Storytelling &amp; Character Execution
                    </div>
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
                            className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                              active
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100'
                                : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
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

              {/* STEP 5: IDENTIFY DISLIKES */}
              {step === 5 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-white">What should Moonlit avoid recommending?</h3>
                    <p className="text-xs text-slate-400">
                      Explicit dislikes directly lower matching shows and surface transparent caveats.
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
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                            active
                              ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                              : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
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
                      placeholder="Add your own dislike (e.g. amnesia arcs, rushed finales)..."
                      className="flex-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-rose-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customDislikeInput.trim();
                        if (!clean) return;
                        persistPatch({ customDislikes: [...new Set([...state.customDislikes, clean])] });
                        setCustomDislikeInput('');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-500/25 px-3 text-xs font-bold text-rose-100 ring-1 ring-rose-400/40 hover:bg-rose-500/35"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                  {state.customDislikes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {state.customDislikes.map((cd) => (
                        <span
                          key={cd}
                          className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 text-xs text-rose-100"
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

              {/* STEP 6: RATING CALIBRATION */}
              {step === 6 && (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-white">Quick calibration (rate any you know)</h3>
                    <p className="text-xs text-slate-400">
                      Rating 2–3 recognizable titles helps calibrate your scoring scale. Leave unseen ones blank.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {data.calibrationAnime.map((ca) => {
                      const val = state.calibrationRatings[String(ca.anilist_id)] ?? 0;
                      return (
                        <div
                          key={ca.anilist_id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <img src={ca.poster_url} alt="" className="h-14 w-10 shrink-0 rounded-lg object-cover" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-white">{ca.title}</div>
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
                                className={`h-8 w-8 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                                  val === score
                                    ? 'bg-amber-400 text-[#060711]'
                                    : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.14]'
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

              {/* STEP 7: FIRST PERSONALIZED RECOMMENDATIONS */}
              {step === 7 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-white">Your First Personalized Picks</h3>
                      <p className="text-xs text-slate-400">
                        Ranked specifically from your preferences, dislikes, and calibration. Save your favorites to kick off your watchlist!
                      </p>
                    </div>
                  </div>
                  {loadingRecs ? (
                    <div className="space-y-3">
                      <div className="ac-skeleton h-28 rounded-2xl" />
                      <div className="ac-skeleton h-28 rounded-2xl" />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {recs.map((rec) => {
                        const saved = savedRecIds.has(rec.anilist_id);
                        return (
                          <div
                            key={rec.anilist_id}
                            className="space-y-2.5 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3.5"
                          >
                            <div className="flex items-start gap-3">
                              {rec.poster_url && (
                                <img
                                  src={rec.poster_url}
                                  alt={rec.title}
                                  className="h-20 w-14 shrink-0 rounded-xl object-cover"
                                />
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-bold text-white">{rec.title}</span>
                                  <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[11px] font-bold text-violet-100 tabular-nums">
                                    {rec.match_score}% Match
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
                                    className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                                      saved
                                        ? 'bg-emerald-500/20 text-emerald-200'
                                        : 'bg-white text-[#060711] hover:bg-slate-100'
                                    }`}
                                  >
                                    {saved ? 'Saved!' : '+ Watchlist'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saved}
                                    onClick={() => handleSaveRec(rec, 'completed')}
                                    className="rounded-full bg-white/[0.07] px-3 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.14]"
                                  >
                                    Already Watched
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

        {/* Footer Controls */}
        <div className="flex items-center justify-between border-t border-white/[0.08] px-5 py-3.5">
          <button
            type="button"
            disabled={step <= 1 || saving}
            onClick={goBack}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.12] disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>

          {step < 7 ? (
            <button
              type="button"
              disabled={saving}
              onClick={goNext}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-violet-500 px-5 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
            >
              {step === 6 ? 'Generate My Picks' : 'Continue'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-emerald-500 px-6 text-xs font-bold text-[#060711] hover:bg-emerald-400"
            >
              <CheckCircle2 className="h-4 w-4" /> Enter Moonlit Anime
            </button>
          )}
        </div>
      </div>
    </SheetModal>
  );
}
