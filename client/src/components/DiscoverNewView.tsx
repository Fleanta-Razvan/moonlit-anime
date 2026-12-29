import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Plus,
  Check,
  Headphones,
  Loader2,
  MoreHorizontal,
  ThumbsDown,
  Eye,
  X,
} from 'lucide-react';
import { api } from '../api';
import { getCachedValue, setCachedValue } from '../hooks/useSwrCache';
import type { DiscoveryCandidate, RecommendationFeedbackType } from '../types';

interface Props {
  onAddedToWatchlist: () => void;
}

export function DiscoverNewView({ onAddedToWatchlist }: Props) {
  const [items, setItems] = useState<DiscoveryCandidate[]>(
    () => getCachedValue<DiscoveryCandidate[]>('discovery') ?? []
  );
  const [loading, setLoading] = useState(() => !getCachedValue('discovery'));
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [addedIds, setAddedIds] = useState<Set<number>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.getDiscovery();
      setItems(res.items);
      setCachedValue('discovery', res.items);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Failed to load weekly picks');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (openMenuId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    const onDocClick = () => setOpenMenuId(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('click', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('click', onDocClick);
    };
  }, [openMenuId]);

  async function handleRefresh() {
    setRefreshing(true);
    setStatusMsg(null);
    try {
      const res = await api.refreshDiscovery();
      setItems(res.items);
      setCachedValue('discovery', res.items);
      setStatusMsg(
        res.items.length > 0
          ? `Refreshed ${res.items.length} weekly picks (${res.weekKey}) from your S & A+ tiers.`
          : 'Place more shows in S or A+ tier to generate personalized discovery picks.'
      );
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Failed to refresh discovery');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAdd(cand: DiscoveryCandidate) {
    setBusyId(cand.id);
    try {
      await api.addDiscoveryCandidate(cand.id);
      setAddedIds((prev) => new Set(prev).add(cand.id));
      onAddedToWatchlist();
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Could not add show to watchlist');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismiss(
    cand: DiscoveryCandidate,
    feedbackType: RecommendationFeedbackType = 'not_interested'
  ) {
    setOpenMenuId(null);
    setBusyId(cand.id);
    try {
      await Promise.all([
        api.dismissDiscoveryCandidate(cand.id),
        api.submitRecommendationFeedback({
          anilist_id: cand.anilist_id,
          title: cand.title,
          feedback_type: feedbackType,
        }),
      ]);
      const next = items.filter((x) => x.id !== cand.id);
      setItems(next);
      setCachedValue('discovery', next);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Could not dismiss recommendation');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ac-view-enter space-y-5">
      {/* Compact Header Bar */}
      <div className="ac-surface-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-violet-400" />
            <h2 className="font-display text-base font-extrabold text-white">Discover New</h2>
            {items.length > 0 && (
              <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-semibold text-slate-300 tabular-nums">
                {items.length}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Weekly AniList picks seeded from your S &amp; A+ tier favorites, filtered by your dealbreakers.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={handleRefresh}
          className="ac-press inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg shadow-violet-600/20 hover:bg-violet-500 disabled:opacity-50 sm:w-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Scanning AniList…' : 'Refresh Weekly Picks'}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 px-4 py-2.5 text-xs text-violet-200">
          {statusMsg}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="space-y-2.5">
              <div className="ac-skeleton aspect-[2/3] w-full rounded-2xl" />
              <div className="ac-skeleton h-4 w-3/4 rounded-full" />
              <div className="ac-skeleton h-9 w-full rounded-full" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="ac-surface-card p-10 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-violet-400/70" />
          <h3 className="mt-3 font-display text-base font-bold text-white">No weekly picks generated yet</h3>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
            Tap <strong>Refresh Weekly Picks</strong> to discover fresh shows tailored to your S &amp; A+ tier favorites.
          </p>
        </div>
      ) : (
        /* Poster-Forward Cinema Grid: Large 2:3 Posters on PWA (2-col) and Desktop (3-4 col) */
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 sm:gap-4">
          {items.map((cand) => {
            const added = addedIds.has(cand.id);
            const isBusy = busyId === cand.id;
            const menuOpen = openMenuId === cand.id;
            const expanded = expandedId === cand.id;
            const hasDub = /^(confirmed|likely|available|yes)/i.test(String(cand.dub_confidence || ''));
            const metaLine = [
              cand.format,
              cand.year ? String(cand.year) : null,
              cand.episodes ? `${cand.episodes} ep` : null,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={cand.id}
                className={`group relative flex flex-col ${menuOpen ? 'z-30' : 'z-0'}`}
              >
                {/* Large Crisp 2:3 Poster Frame Matching Unified Moonlit Squircle Language */}
                <div
                  onClick={() => setExpandedId((cur) => (cur === cand.id ? null : cand.id))}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedId((cur) => (cur === cand.id ? null : cand.id));
                    }
                  }}
                  aria-label={`${cand.title} — ${Math.round(cand.match_score)}% match`}
                  className="ac-poster-card ac-squircle ac-hero-dark relative aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-2xl bg-[#0D1022] ring-1 ring-white/[0.10] shadow-glass"
                >
                  {cand.cover_image ? (
                    <img
                      src={cand.cover_image}
                      alt={cand.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="ac-poster-img h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B38] to-[#090B1A] p-4 text-center font-display text-xs font-bold text-slate-300">
                      {cand.title}
                    </div>
                  )}

                  {/* Top-Right Match % Badge */}
                  <span className="ac-match-badge pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-[#060711]/90 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-md ring-1 ring-inset ring-white/20 tabular-nums">
                    {Math.round(cand.match_score)}%
                  </span>

                  {/* Top-Left Compact EN Dub Badge (only when confirmed/likely) */}
                  {hasDub && (
                    <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#060711]/85 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-inset ring-emerald-400/35">
                      <Headphones className="h-2.5 w-2.5" /> Dub
                    </span>
                  )}

                  {/* Bottom Subtle Poster Meta Scrim */}
                  {metaLine && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#060711]/95 via-[#060711]/55 to-transparent px-3 pb-2.5 pt-10">
                      <span className="block truncate text-[10.5px] font-semibold text-slate-200/90 tabular-nums">
                        {metaLine}
                      </span>
                    </div>
                  )}
                </div>

                {/* Clean Structured Card Copy Below Poster */}
                <div className="mt-2.5 flex flex-1 flex-col">
                  <h3 className="line-clamp-2 font-display text-[13.5px] font-bold leading-snug text-white sm:text-[14.5px]">
                    {cand.title}
                  </h3>

                  {cand.source_anchor_title && (
                    <p className="mt-1 line-clamp-1 text-[11px] text-slate-400">
                      Like <span className="font-semibold text-violet-300">{cand.source_anchor_title}</span>
                    </p>
                  )}

                  {cand.reason && (
                    <p
                      className={`mt-1 text-[11px] leading-relaxed text-slate-400 ${
                        expanded ? '' : 'hidden sm:line-clamp-2'
                      }`}
                    >
                      {cand.reason}
                    </p>
                  )}

                  {/* Clean Aligned Bottom Action Row — Zero Pill Soup */}
                  <div className="mt-auto flex items-center gap-1.5 pt-2.5">
                    <button
                      type="button"
                      disabled={isBusy || added}
                      onClick={() => handleAdd(cand)}
                      className={`ac-press inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-full px-3 text-xs font-bold transition-colors ${
                        added
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-400/30'
                          : 'bg-white text-[#060711] hover:bg-slate-200'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : added ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>{added ? 'Added' : 'Watchlist'}</span>
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Dismiss or feedback options for ${cand.title}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((cur) => (cur === cand.id ? null : cand.id));
                        }}
                        className="ac-press inline-flex h-[38px] w-[38px] items-center justify-center rounded-full bg-white/[0.07] text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.14] hover:text-white"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      {menuOpen && (
                        <div
                          role="menu"
                          onClick={(e) => e.stopPropagation()}
                          className="ac-tour-card absolute bottom-11 right-0 z-40 w-44 rounded-2xl p-1.5"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleDismiss(cand, 'not_my_taste')}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                          >
                            <ThumbsDown className="h-3.5 w-3.5 shrink-0" />
                            Not my taste
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleDismiss(cand, 'already_watched')}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/[0.10]"
                          >
                            <Eye className="h-3.5 w-3.5 shrink-0" />
                            Already seen
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleDismiss(cand, 'not_interested')}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-300 hover:bg-white/[0.10]"
                          >
                            <X className="h-3.5 w-3.5 shrink-0" />
                            Hide pick
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
