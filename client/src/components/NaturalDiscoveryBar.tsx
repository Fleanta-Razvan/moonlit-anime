import React, { useEffect, useState } from 'react';
import { Sparkles, Search, X, RotateCcw } from 'lucide-react';
import { api } from '../api';
import type { DiscoveryIntentChip, NaturalDiscoveryResponse, ScoredAnime } from '../types';

interface Props {
  onOpenDetail: (anime: ScoredAnime) => void;
}

export function NaturalDiscoveryBar({ onOpenDetail }: Props) {
  const [chips, setChips] = useState<DiscoveryIntentChip[]>([]);
  const [selectedChips, setSelectedChips] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [includeRewatches, setIncludeRewatches] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<NaturalDiscoveryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getDiscoveryChips()
      .then((res) => setChips(res.chips || []))
      .catch(() => {});
  }, []);

  const runSearch = async (nextQuery = query, nextChips = selectedChips, nextRewatch = includeRewatches) => {
    if (!nextQuery.trim() && nextChips.length === 0) {
      setResult(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.discoverNatural({
        query: nextQuery.trim(),
        chips: nextChips,
        includeRewatches: nextRewatch,
        limit: 12,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discovery search failed');
    } finally {
      setLoading(false);
    }
  };

  const toggleChip = (chipId: string) => {
    const next = selectedChips.includes(chipId)
      ? selectedChips.filter((c) => c !== chipId)
      : [...selectedChips, chipId];
    setSelectedChips(next);
    runSearch(query, next, includeRewatches);
  };

  const clearAll = () => {
    setQuery('');
    setSelectedChips([]);
    setResult(null);
    setError(null);
  };

  return (
    <section className="rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <h2 className="font-display text-sm font-bold text-white">
            Mood &amp; Natural-Language Discovery
          </h2>
          <span className="hidden rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-200 sm:inline">
            100% Local AI
          </span>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
          <input
            type="checkbox"
            checked={includeRewatches}
            onChange={(e) => {
              setIncludeRewatches(e.target.checked);
              if (query.trim() || selectedChips.length > 0) {
                runSearch(query, selectedChips, e.target.checked);
              }
            }}
            className="rounded border-white/20 accent-violet-500"
          />
          Include completed rewatches
        </label>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="mt-3 flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Describe what you want (e.g. "short emotional romance without love triangles")'
            className="h-10 w-full rounded-full border border-white/[0.1] bg-[#060711]/70 pl-10 pr-9 text-xs text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none"
          />
          {(query || selectedChips.length > 0) && (
            <button
              type="button"
              onClick={clearAll}
              aria-label="Clear mood discovery"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading}
          className="ac-press h-10 shrink-0 rounded-full bg-violet-500 px-4 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
        >
          {loading ? 'Matching…' : 'Find'}
        </button>
      </form>

      {/* Quick Mood & Discovery Chips */}
      {chips.length > 0 && (
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {chips.map((chip) => {
            const active = selectedChips.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                title={chip.description}
                onClick={() => toggleChip(chip.id)}
                className={`ac-press shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-violet-500 text-white shadow-sm'
                    : 'border border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {error && <p className="mt-3 text-xs text-rose-300">{error}</p>}

      {/* Instant Explainable Results */}
      {result && (
        <div className="mt-4 space-y-3 border-t border-white/[0.08] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Found <strong className="text-white">{result.results.length}</strong> matches
              {result.parsed.negativeKeywords.length > 0 && (
                <> · avoiding <span className="text-rose-300">{result.parsed.negativeKeywords.join(', ')}</span></>
              )}
            </span>
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>

          {result.results.length === 0 ? (
            <p className="text-xs text-slate-400">
              No unwatched anime in your queue matched all constraints. Try removing a chip or enabling rewatches.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {result.results.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenDetail(item)}
                  className="ac-press flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 text-left hover:border-violet-400/40"
                >
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      className="h-20 w-14 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[10px] text-slate-400">
                      {item.format}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-xs font-bold text-white">{item.title}</span>
                      <span className="shrink-0 rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-extrabold text-violet-200 tabular-nums">
                        {item.nl_score}%
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {item.episodes_total ? `${item.episodes_total} eps` : item.format}
                      {item.release_year ? ` · ${item.release_year}` : ''}
                    </div>
                    {item.nl_reasons.length > 0 && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-emerald-300/90">
                        {item.nl_reasons.slice(0, 2).join(' · ')}
                      </p>
                    )}
                    {item.nl_warnings.length > 0 && (
                      <p className="mt-0.5 line-clamp-1 text-[10px] text-amber-300/90">
                        ⚠ {item.nl_warnings[0]}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
