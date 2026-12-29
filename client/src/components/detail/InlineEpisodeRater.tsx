import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Star, ChevronLeft, ChevronRight, X, MessageSquarePlus } from 'lucide-react';
import { api } from '../../api';
import type { EpisodeProgress, LivePrediction, ScoredAnime } from '../../types';

interface Props {
  anime: ScoredAnime;
  seasonNumber: number;
  episodes: EpisodeProgress[];
  onRatingChanged: (result: {
    anime: ScoredAnime;
    episodes: EpisodeProgress[];
    prediction: LivePrediction;
  }) => void;
  onAddEpisodeNote?: (episodeNumber: number) => void;
}

function scoreColorClass(rating: number | null) {
  if (rating === null) return 'border-white/[0.09] bg-white/[0.03] text-slate-300 hover:border-violet-400/40 hover:text-white';
  if (rating >= 9) return 'border-emerald-400/40 bg-emerald-500/[0.18] text-emerald-200 hover:bg-emerald-500/25';
  if (rating >= 7) return 'border-violet-400/40 bg-violet-500/[0.18] text-violet-200 hover:bg-violet-500/25';
  if (rating >= 5) return 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25';
  return 'border-rose-400/40 bg-rose-500/[0.18] text-rose-200 hover:bg-rose-500/25';
}

function moodLabel(score: number) {
  if (score >= 9) return 'Peak';
  if (score >= 7) return 'Great';
  if (score >= 5) return 'Mixed';
  return 'Rough';
}

/**
 * Direct inline episode rating strip placed right beside Episode Progress on the Overview tab.
 * Lets users rate, edit, or clear any episode 1–10 in two clicks without switching tabs,
 * with optimistic updates, instant rollback on error, keyboard navigation, and viewport-safe popover.
 */
export const InlineEpisodeRater = React.memo(function InlineEpisodeRater({
  anime,
  seasonNumber,
  episodes,
  onRatingChanged,
  onAddEpisodeNote,
}: Props) {
  const WINDOW_SIZE = 8;
  const maxEp = Math.max(
    anime.episodes_total || 0,
    anime.episodes_watched + 1,
    ...episodes.filter((e) => Number(e.season_number || 1) === seasonNumber).map((e) => e.episode_number),
    1
  );

  // Center the initial visible episode strip around the user's current episode
  const defaultStart = Math.max(
    1,
    Math.min(
      Math.max(1, maxEp - WINDOW_SIZE + 1),
      Math.max(1, (anime.episodes_watched || 1) - 4)
    )
  );
  const [windowStart, setWindowStart] = useState(defaultStart);
  const [activeEp, setActiveEp] = useState<number | null>(null);
  const [hoverScore, setHoverScore] = useState<number | null>(null);
  const [optimisticMap, setOptimisticMap] = useState<Record<number, number | null>>({});
  const [savingEp, setSavingEp] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number } | null>(null);

  const chipRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setWindowStart(defaultStart);
    setActiveEp(null);
    setOptimisticMap({});
    setErrorMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anime.id, seasonNumber]);

  const ratingByEp = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const ep of episodes) {
      if (Number(ep.season_number || 1) !== seasonNumber) continue;
      if (ep.rating !== null && ep.rating !== undefined) {
        map.set(ep.episode_number, Number(ep.rating));
      }
    }
    for (const [k, v] of Object.entries(optimisticMap)) {
      map.set(Number(k), v);
    }
    return map;
  }, [episodes, seasonNumber, optimisticMap]);

  const ratedCount = useMemo(() => {
    let c = 0;
    for (const v of ratingByEp.values()) {
      if (v !== null && v !== undefined) c += 1;
    }
    return c;
  }, [ratingByEp]);

  const visibleEps = useMemo(() => {
    const out: number[] = [];
    const end = Math.min(maxEp, windowStart + WINDOW_SIZE - 1);
    for (let ep = windowStart; ep <= end; ep += 1) out.push(ep);
    return out;
  }, [windowStart, maxEp]);

  const updatePopoverPosition = (epNum: number) => {
    const el = chipRefs.current.get(epNum);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 276;
    const popH = 166;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(10, Math.min(rect.left + rect.width / 2 - popW / 2, vw - popW - 10));
    const showAbove = vh - rect.bottom < popH + 12 && rect.top > popH + 12;
    const top = showAbove ? rect.top - popH - 8 : rect.bottom + 8;
    setPopoverCoords({ top, left });
  };

  useEffect(() => {
    if (activeEp === null) return;
    updatePopoverPosition(activeEp);

    const onDocDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      const trigger = chipRefs.current.get(activeEp);
      if (popoverRef.current?.contains(target) || trigger?.contains(target)) return;
      setActiveEp(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        const prev = activeEp;
        setActiveEp(null);
        chipRefs.current.get(prev)?.focus();
      }
    };
    const onMove = () => updatePopoverPosition(activeEp);

    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('touchstart', onDocDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('touchstart', onDocDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [activeEp]);

  async function submitRating(epNum: number, score: number | null) {
    const prevValue = ratingByEp.get(epNum) ?? null;
    setErrorMsg(null);
    setSavingEp(epNum);
    // Optimistic update
    setOptimisticMap((prev) => ({ ...prev, [epNum]: score }));
    setActiveEp(null);
    setHoverScore(null);

    try {
      const res = await api.rateEpisode(anime.id, {
        season_number: seasonNumber,
        episode_number: epNum,
        rating: score,
      });
      setOptimisticMap((prev) => {
        const next = { ...prev };
        delete next[epNum];
        return next;
      });
      onRatingChanged(res);
    } catch (err) {
      // Rollback cleanly on failure
      setOptimisticMap((prev) => ({ ...prev, [epNum]: prevValue }));
      setErrorMsg(err instanceof Error ? err.message : 'Could not save episode rating');
    } finally {
      setSavingEp(null);
    }
  }

  const currentPopoverRating = activeEp !== null ? ratingByEp.get(activeEp) ?? null : null;
  const displayScore = hoverScore ?? currentPopoverRating;

  return (
    <div className="space-y-2 border-t border-white/[0.06] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Star className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[11px] font-semibold text-slate-300">
            Quick Episode Rating
          </span>
          <span className="text-[10px] text-slate-500">
            {ratedCount > 0 ? `· ${ratedCount} rated` : '· Tap an episode to score 1–10'}
          </span>
        </div>

        {maxEp > WINDOW_SIZE && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={windowStart <= 1}
              onClick={() => setWindowStart((s) => Math.max(1, s - WINDOW_SIZE))}
              aria-label="Previous episodes"
              className="ac-press flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.05] text-slate-300 hover:bg-white/[0.12] disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-1 text-[10px] font-medium text-slate-400 tabular-nums">
              {visibleEps[0]}–{visibleEps[visibleEps.length - 1]} / {maxEp}
            </span>
            <button
              type="button"
              disabled={windowStart + WINDOW_SIZE > maxEp}
              onClick={() => setWindowStart((s) => Math.min(Math.max(1, maxEp - WINDOW_SIZE + 1), s + WINDOW_SIZE))}
              aria-label="Next episodes"
              className="ac-press flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.05] text-slate-300 hover:bg-white/[0.12] disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inline episode rating buttons">
        {visibleEps.map((epNum) => {
          const score = ratingByEp.get(epNum) ?? null;
          const isCurrent = epNum === anime.episodes_watched;
          const isOpen = activeEp === epNum;
          const isSaving = savingEp === epNum;
          return (
            <button
              key={epNum}
              ref={(node) => {
                if (node) chipRefs.current.set(epNum, node);
                else chipRefs.current.delete(epNum);
              }}
              type="button"
              aria-expanded={isOpen}
              aria-haspopup="dialog"
              aria-label={`Episode ${epNum}${score !== null ? `, rated ${score} out of 10` : ', unrated'}`}
              onClick={() => setActiveEp((prev) => (prev === epNum ? null : epNum))}
              className={`ac-press inline-flex min-h-[32px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold tabular-nums transition-colors ${scoreColorClass(
                score
              )} ${isOpen ? 'ring-2 ring-violet-400/60' : ''} ${
                isCurrent && score === null ? 'border-violet-400/35 text-violet-200' : ''
              } ${isSaving ? 'opacity-60' : ''}`}
            >
              <span>Ep {epNum}</span>
              {score !== null && (
                <span className="inline-flex items-center gap-0.5 font-bold">
                  <Star className="h-2.5 w-2.5 fill-current" />
                  {score}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <p role="alert" className="text-[11px] font-medium text-rose-300">
          {errorMsg}
        </p>
      )}

      {activeEp !== null &&
        popoverCoords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`Rate Episode ${activeEp}`}
            style={{
              position: 'fixed',
              top: popoverCoords.top,
              left: popoverCoords.left,
              width: 276,
              zIndex: 1300,
            }}
            className="animate-[fadeIn_120ms_ease-out] rounded-2xl border border-white/[0.14] bg-[#0D1022]/[0.98] p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.75)] ring-1 ring-white/[0.06] backdrop-blur-xl"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-white">
                  S{seasonNumber} · Episode {activeEp}
                </p>
                <p className="text-[10px] text-slate-400">
                  {displayScore !== null
                    ? `${displayScore}/10 — ${moodLabel(displayScore)}`
                    : 'Choose score (1–10)'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close episode rater"
                onClick={() => setActiveEp(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                const selected = currentPopoverRating === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setHoverScore(n)}
                    onMouseLeave={() => setHoverScore(null)}
                    onClick={() => submitRating(activeEp, n)}
                    className={`ac-press flex h-9 items-center justify-center rounded-xl text-xs font-bold tabular-nums transition-colors ${
                      selected
                        ? 'bg-violet-500 text-white ring-2 ring-violet-300/60'
                        : 'bg-white/[0.06] text-slate-200 hover:bg-violet-500/35 hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
              {currentPopoverRating !== null ? (
                <button
                  type="button"
                  onClick={() => submitRating(activeEp, null)}
                  className="text-[11px] font-semibold text-rose-300 hover:text-rose-200"
                >
                  Clear rating
                </button>
              ) : (
                <span className="text-[10px] text-slate-500">1 Rough · 10 Peak</span>
              )}

              {onAddEpisodeNote && (
                <button
                  type="button"
                  onClick={() => {
                    const ep = activeEp;
                    setActiveEp(null);
                    onAddEpisodeNote(ep);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  Note Ep {activeEp}
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
