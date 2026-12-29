import React, { useState, useEffect, useRef } from 'react';
import { Search, Plus, CheckCircle2, Loader2, Star, Tv, X } from 'lucide-react';
import { api } from '../api';
import type { ExternalSearchResult, ScoredAnime, TierKey } from '../types';
import { SheetModal } from '../components/SheetModal';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { TierPill, DubPill, WarningPills, TasteFitBars } from '../components/TierBadges';

interface Props {
  initialQuery?: string;
  onAdded: (anime: ScoredAnime) => void;
}

export function AddAnimePage({ initialQuery = '', onAdded }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<ExternalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [preview, setPreview] = useState<(ScoredAnime & { already_in_library?: boolean }) | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Phones and narrow windows show the preview in a sheet; wide screens keep it beside the list
  const isWide = useMediaQuery('(min-width: 1024px)');
  const [sheetOpen, setSheetOpen] = useState(false);
  const previewReq = useRef(0);

  useEffect(() => {
    if (initialQuery && initialQuery !== query) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await api.searchExternal(trimmed);
        if (!stale) setResults(res.results);
      } catch (err) {
        if (!stale) setSearchError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        if (!stale) setSearching(false);
      }
    }, 300);
    return () => {
      stale = true;
      window.clearTimeout(timer);
      setSearching(false);
    };
  }, [query]);

  async function selectResult(item: ExternalSearchResult) {
    const req = ++previewReq.current;
    setSelectedId(item.anilist_id);
    setSheetOpen(true);
    setPreview(null);
    setLoadingPreview(true);
    setAddError(null);
    try {
      const details = await api.getExternalPreview(item.anilist_id);
      if (req === previewReq.current) {
        setPreview({ ...details, already_in_library: item.already_in_library });
      }
    } catch (err) {
      if (req === previewReq.current) {
        setAddError(err instanceof Error ? err.message : 'Failed to load prediction preview');
      }
    } finally {
      if (req === previewReq.current) setLoadingPreview(false);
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
      setPreview((p) =>
        p && p.anilist_id === preview.anilist_id ? { ...p, already_in_library: true } : p
      );
      onAdded(created);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add anime');
    } finally {
      setAdding(false);
    }
  }

  const previewPanel = (
    <>
      {loadingPreview ? (
            <div className="flex h-96 items-center justify-center rounded-[26px] border border-white/[0.08] bg-[#0B0D1C] text-sm text-slate-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-violet-400" />
              Checking English dub cast &amp; scoring against your anchors…
            </div>
          ) : addError && !preview ? (
            <div className="rounded-[26px] border border-rose-500/30 bg-rose-500/10 p-8 text-center text-sm text-rose-200">
              {addError}
            </div>
          ) : !preview ? (
            <div className="flex h-96 items-center justify-center rounded-[26px] border border-dashed border-white/[0.10] bg-[#0B0D1C]/50 p-8 text-center text-sm text-slate-500">
              Select a result to inspect its English dub status, Taste Fit bars, and predicted tier before adding.
            </div>
          ) : (
            <div className="rounded-[26px] border border-white/[0.10] bg-[#0B0D1C]">
              {preview.banner_url && (
                <div className="relative h-24 overflow-hidden rounded-t-[26px] bg-[#060711] lg:h-36">
                  <img src={preview.banner_url} alt="" className="h-full w-full object-cover opacity-55" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D1C] to-transparent" />
                </div>
              )}
              <div className="space-y-4 p-4 sm:p-6">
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
                      <TierPill tier={preview.predicted_tier} label={`${preview.predicted_tier} · ${preview.match_score}%`} />
                      <DubPill status={preview.dub_status} />
                      {preview.community_rating && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 tabular-nums">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                          {preview.community_rating}
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-lg font-extrabold text-white">{preview.title}</h2>
                    <p className="text-xs text-slate-400 tabular-nums">
                      {preview.format} · {preview.release_year || 'TBA'} ·{' '}
                      {preview.episodes_total ? `${preview.episodes_total} eps` : 'Eps Unknown'}
                    </p>
                    {preview.dub_source && <p className="text-[11px] text-slate-500">{preview.dub_source}</p>}
                  </div>
                </div>

                <div className="space-y-1.5 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/[0.07]">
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
                  <div className="sticky bottom-0 -mx-4 space-y-3 border-t border-white/[0.08] bg-[#0B0D1C] px-4 py-3 sm:-mx-6 sm:px-6">
                    <button
                      type="button"
                      disabled={adding}
                      onClick={() => handleAdd(null)}
                      className="ac-press inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      {adding ? 'Adding…' : 'Add to Watchlist'}
                    </button>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-slate-400">
                      <span className="w-full text-center">Already watched? Place in Tier:</span>
                      {(['S', 'A+', 'A', 'B', 'C', 'DROPPED'] as TierKey[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={adding}
                          onClick={() => handleAdd(t)}
                          className="ac-press inline-flex min-h-[34px] items-center rounded-full bg-white/[0.06] px-3 text-[11px] font-bold text-slate-200 hover:bg-white hover:text-[#060711]"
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
    </>
  );

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      <div>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
          Add &amp; Pre-Screen
        </h1>
        <p className="mt-1 text-xs text-slate-400 sm:text-sm">
          Search AniList to verify English dub cast and preview its predicted match before adding.
        </p>
      </div>

      {/* Spotlight Search Input */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search any anime (e.g., Frieren, Apothecary Diaries, Horimiya, Vinland Saga)..."
          className="h-12 w-full rounded-full border border-white/[0.10] bg-[#0B0D1C] pl-12 pr-12 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
        />
        {searching ? (
          <Loader2 className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-violet-400" />
        ) : query ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {searchError && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          {searchError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.2fr]">
        {/* Search Results */}
        <div className="min-w-0 space-y-2.5">
          {results.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-white/[0.10] bg-[#0B0D1C]/50 p-12 text-center text-sm text-slate-500">
              {query.trim().length < 2
                ? 'Type an anime title to search AniList.'
                : searching
                ? 'Searching AniList…'
                : 'No matches found.'}
            </div>
          ) : (
            results.map((item) => {
              const active = selectedId === item.anilist_id;
              return (
                <button
                  key={item.anilist_id}
                  type="button"
                  onClick={() => selectResult(item)}
                  className={`ac-press flex w-full items-center gap-3.5 rounded-[20px] border p-3 text-left transition-colors ${
                    active
                      ? 'border-violet-400/60 bg-violet-500/15'
                      : 'border-white/[0.08] bg-[#0B0D1C] hover:border-white/[0.18]'
                  }`}
                >
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      className="h-24 w-[66px] shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <div className="flex h-24 w-[66px] shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-500">
                      <Tv className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-display text-sm font-bold text-white">{item.title}</p>
                      {item.already_in_library ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> In Library
                        </span>
                      ) : (
                        <TierPill tier={item.quick_predicted_tier} label={`~${item.quick_predicted_tier}`} size="xs" />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400 tabular-nums">
                      {item.format}
                      {item.release_year ? ` · ${item.release_year}` : ''}
                      {item.episodes_total ? ` · ${item.episodes_total} eps` : ''}
                      {item.anilist_score ? ` · ★ ${item.anilist_score}` : ''}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Live Prediction Preview: stays in view while the list scrolls */}
        {isWide && (
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] self-start overflow-y-auto rounded-[26px]">
            {previewPanel}
          </div>
        )}
      </div>

      <SheetModal
        open={!isWide && sheetOpen}
        onClose={() => setSheetOpen(false)}
        ariaLabel="Preview before adding"
        maxWidthClass="max-w-xl"
      >
        <div className="flex justify-end px-4 pb-2 sm:pt-4">
          <button
            type="button"
            onClick={() => setSheetOpen(false)}
            aria-label="Close preview"
            className="ac-press flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="pb-safe min-h-0 flex-1 overflow-y-auto px-3">{previewPanel}</div>
      </SheetModal>
    </div>
  );
}
