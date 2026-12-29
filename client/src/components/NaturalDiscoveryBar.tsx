import React, { useEffect, useState } from 'react';
import { Search, X, RotateCcw } from 'lucide-react';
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

  const hasQuery = Boolean(query.trim() || selectedChips.length > 0);

  return (
    <section className="space-y-3 border-b border-white/[0.07] pb-7">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='What are you in the mood for? (e.g. "short emotional romance, no love triangles")'
            enterKeyHint="search"
            className="h-11 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] pl-10 pr-9 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none sm:text-xs"
          />
          {hasQuery && (
            <button
              type="button"
              onClick={clearAll}
              aria-label="Clear mood search"
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading || !hasQuery}
          className="ac-press h-11 shrink-0 rounded-xl bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
        >
          {loading ? 'Matching…' : 'Match'}
        </button>
      </form>

      {/* Single-row scrollable mood chips */}
      {chips.length > 0 && (
        <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0">
          {chips.map((chip) => {
            const active = selectedChips.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                title={chip.description}
                onClick={() => toggleChip(chip.id)}
                className={`ac-press min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-violet-500/20 text-violet-100 ring-1 ring-inset ring-violet-400/45'
                    : 'bg-white/[0.04] text-slate-300 ring-1 ring-inset ring-white/[0.07] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {hasQuery && (
            <label className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 pl-2 text-xs text-slate-400">
              <input
                type="checkbox"
                checked={includeRewatches}
                onChange={(e) => {
                  setIncludeRewatches(e.target.checked);
                  runSearch(query, selectedChips, e.target.checked);
                }}
                className="rounded border-white/20 accent-violet-500"
              />
              Include rewatches
            </label>
          )}
        </div>
      )}

      {error && <p className="text-xs text-rose-300">{error}</p>}

      {/* Instant Explainable Results */}
      {result && (
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              <strong className="text-white tabular-nums">{result.results.length}</strong> matches
              {result.parsed.negativeKeywords.length > 0 && (
                <> · avoiding <span className="text-rose-300">{result.parsed.negativeKeywords.join(', ')}</span></>
              )}
            </span>
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>

          {result.results.length === 0 ? (
            <p className="text-xs text-slate-400">
              No unwatched anime in your queue matched every filter. Try removing a tag or including rewatches.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {result.results.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenDetail(item)}
                  className="ac-press flex gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5 text-left transition-colors hover:border-white/[0.16] hover:bg-white/[0.04]"
                >
                  {item.poster_url ? (
                    <img
                      src={item.poster_url}
                      alt={item.title}
                      className="h-20 w-14 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-[10px] text-slate-400">
                      {item.format}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-white">{item.title}</span>
                      <span className="shrink-0 font-mono text-[11px] font-medium text-violet-300 tabular-nums">
                        {item.nl_score}%
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      {item.episodes_total ? `${item.episodes_total} eps` : item.format}
                      {item.release_year ? ` · ${item.release_year}` : ''}
                    </div>
                    {item.nl_reasons.length > 0 && (
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-300">
                        {item.nl_reasons.slice(0, 2).join(' · ')}
                      </p>
                    )}
                    {item.nl_warnings.length > 0 && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-amber-300">
                        {item.nl_warnings[0]}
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
