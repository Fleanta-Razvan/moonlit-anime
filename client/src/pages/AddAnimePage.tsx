import React, { useState, useEffect } from 'react';
import { Search, Plus, CheckCircle2, Loader2, Star, Tv } from 'lucide-react';
import { api } from '../api';
import type { ExternalSearchResult, ScoredAnime, TierKey } from '../types';
import { TierPill, DubPill, WarningPills, TasteFitBars } from '../components/TierBadges';

interface Props {
  onAdded: (anime: ScoredAnime) => void;
}

export function AddAnimePage({ onAdded }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ExternalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [preview, setPreview] = useState<(ScoredAnime & { already_in_library?: boolean }) | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await api.searchExternal(trimmed);
        setResults(res.results);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  async function selectResult(item: ExternalSearchResult) {
    setSelectedId(item.anilist_id);
    setLoadingPreview(true);
    setAddError(null);
    try {
      const details = await api.getExternalPreview(item.anilist_id);
      setPreview({ ...details, already_in_library: item.already_in_library });
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to load prediction preview');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleAdd(tier: TierKey | null = null) {
    if (!preview) return;
    setAdding(true);
    setAddError(null);
    try {
      const created = await api.addAnime({
        ...preview,
        tier,
        watch_status: tier === 'DROPPED' ? 'dropped' : tier ? 'completed' : 'wishlist',
      });
      setResults((prev) =>
        prev.map((r) => (r.anilist_id === preview.anilist_id ? { ...r, already_in_library: true } : r))
      );
      setPreview((p) => (p ? { ...p, already_in_library: true } : null));
      onAdded(created);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add anime');
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
          Add & Pre-Screen Anime
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Search AniList to verify English dub availability and preview its Predicted Tier & Dealbreakers against your S-Tier anchors before adding.
        </p>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search any anime (e.g., More Than a Married Couple, Kubo, Frieren, Oshi no Ko)..."
          className="w-full rounded-2xl border border-white/10 bg-[#0D111A] py-3.5 pl-12 pr-12 text-sm text-white placeholder-slate-500 shadow-lg focus:border-indigo-400 focus:outline-none"
        />
        {searching && (
          <Loader2 className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-indigo-400" />
        )}
      </div>

      {searchError && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          {searchError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.2fr]">
        {/* Search Results */}
        <div className="space-y-2.5">
          {results.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center text-sm text-slate-500">
              {query.trim().length < 2 ? 'Type an anime title to search AniList.' : searching ? 'Searching...' : 'No matches found.'}
            </div>
          ) : (
            results.map((item) => {
              const active = selectedId === item.anilist_id;
              return (
                <button
                  key={item.anilist_id}
                  type="button"
                  onClick={() => selectResult(item)}
                  className={`flex w-full items-center gap-3.5 rounded-2xl border p-3 text-left transition ${
                    active
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-white/[0.07] bg-[#0D111A] hover:border-white/20'
                  }`}
                >
                  {item.poster_url ? (
                    <img src={item.poster_url} alt={item.title} className="h-24 w-[68px] shrink-0 rounded-xl object-cover ring-1 ring-white/10" />
                  ) : (
                    <div className="flex h-24 w-[68px] shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-500">
                      <Tv className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-white">{item.title}</p>
                      {item.already_in_library ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> In Library
                        </span>
                      ) : (
                        <TierPill tier={item.quick_predicted_tier} label={`~${item.quick_predicted_tier}`} size="xs" />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {item.format} {item.release_year ? `· ${item.release_year}` : ''}{' '}
                      {item.episodes_total ? `· ${item.episodes_total} eps` : ''}
                      {item.anilist_score ? ` · ★ ${item.anilist_score}` : ''}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Live Prediction Preview */}
        <div>
          {loadingPreview ? (
            <div className="flex h-96 items-center justify-center rounded-3xl border border-white/[0.08] bg-[#0D111A] text-sm text-slate-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-400" />
              Checking English dub cast & scoring against your S-Tiers...
            </div>
          ) : !preview ? (
            <div className="flex h-96 items-center justify-center rounded-3xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center text-sm text-slate-500">
              Pick a search result to see its verified English dub status, Taste Fit bars, and Predicted Tier before adding.
            </div>
          ) : (
            <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#0D111A]">
              {preview.banner_url && (
                <div className="h-32 overflow-hidden bg-black">
                  <img src={preview.banner_url} alt="" className="h-full w-full object-cover opacity-55" />
                </div>
              )}
              <div className="space-y-5 p-6">
                <div className="flex gap-4">
                  {preview.poster_url && (
                    <img
                      src={preview.poster_url}
                      alt={preview.title}
                      className="h-36 w-24 shrink-0 rounded-2xl object-cover ring-1 ring-white/15"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TierPill
                        tier={preview.predicted_tier}
                        label={`${preview.predicted_tier} · ${preview.match_score}%`}
                      />
                      <DubPill status={preview.dub_status} />
                      {preview.community_rating && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {preview.community_rating}
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-extrabold text-white">{preview.title}</h2>
                    <p className="text-xs text-slate-400">
                      {preview.format} · {preview.release_year || 'TBA'} ·{' '}
                      {preview.episodes_total ? `${preview.episodes_total} eps` : 'Eps Unknown'}
                    </p>
                    {preview.dub_source && <p className="text-[11px] text-slate-500">{preview.dub_source}</p>}
                  </div>
                </div>

                <div className="rounded-2xl bg-white/[0.03] p-4 space-y-1.5 ring-1 ring-inset ring-white/[0.07]">
                  <p className="text-xs font-semibold text-white">{preview.why_it_fits}</p>
                  <p className="text-xs text-slate-400">{preview.pacing_note}</p>
                </div>

                <WarningPills warnings={preview.warnings} />
                <TasteFitBars bars={preview.fit_bars} compact />

                {addError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
                    {addError}
                  </div>
                )}

                {preview.already_in_library ? (
                  <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" /> Already in your library
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    <button
                      type="button"
                      disabled={adding}
                      onClick={() => handleAdd(null)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-bold text-[#07090D] hover:bg-slate-200 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      {adding ? 'Adding...' : 'Add to Watchlist'}
                    </button>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-slate-400">
                      <span>Already watched? Add directly to Tier:</span>
                      {(['S', 'A+', 'A', 'B', 'DROPPED'] as TierKey[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={adding}
                          onClick={() => handleAdd(t)}
                          className="rounded-full bg-white/[0.06] px-2.5 py-1 font-bold text-slate-200 hover:bg-white hover:text-[#07090D]"
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
