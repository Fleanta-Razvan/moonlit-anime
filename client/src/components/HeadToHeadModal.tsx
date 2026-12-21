import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Swords, SkipForward, CheckCircle2 } from 'lucide-react';
import type { ScoredAnime, TierKey } from '../types';
import { api } from '../api';

interface Props {
  open: boolean;
  tiers: TierKey[];
  board: Record<TierKey, ScoredAnime[]>;
  onClose: () => void;
  onUpdated: () => void;
}

export function HeadToHeadModal({ open, tiers, board, onClose, onUpdated }: Props) {
  const availableTiers = useMemo(
    () => tiers.filter((t) => (board[t]?.length || 0) >= 2),
    [tiers, board]
  );

  const [selectedTier, setSelectedTier] = useState<TierKey>(availableTiers[0] || 'S');
  const [pairIdx, setPairIdx] = useState(0);
  const [roundsDone, setRoundsDone] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && availableTiers.length > 0 && !availableTiers.includes(selectedTier)) {
      setSelectedTier(availableTiers[0]);
      setPairIdx(0);
    }
  }, [open, availableTiers, selectedTier]);

  const items = board[selectedTier] || [];
  const pairs = useMemo(() => {
    const out: [ScoredAnime, ScoredAnime][] = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        out.push([items[i], items[j]]);
      }
    }
    return out;
  }, [items]);

  const currentPair = pairs[pairIdx % Math.max(1, pairs.length)] || null;

  const pickWinner = useCallback(
    async (winner: ScoredAnime, loser: ScoredAnime) => {
      if (busy) return;
      setBusy(true);
      try {
        await api.compareInTier(winner.id, loser.id, selectedTier);
        setRoundsDone((r) => r + 1);
        setPairIdx((i) => i + 1);
        onUpdated();
      } finally {
        setBusy(false);
      }
    },
    [busy, selectedTier, onUpdated]
  );

  useEffect(() => {
    if (!open || !currentPair) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') pickWinner(currentPair[0], currentPair[1]);
      else if (e.key === 'ArrowRight') pickWinner(currentPair[1], currentPair[0]);
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, currentPair, pickWinner, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Head-to-Head Tie Breaker"
      className="ac-backdrop-enter fixed inset-0 z-[80] flex items-end justify-center bg-black/85 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h pb-safe w-full max-w-2xl overflow-y-auto rounded-t-[28px] border-t border-white/15 bg-[#0E121B] shadow-2xl sm:rounded-3xl sm:border sm:border-white/10 sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Swords className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-bold text-white">Head-to-Head Tie Breaker</h2>
              <p className="text-xs text-slate-400">
                Tap which anime you prefer — automatically sorts left-to-right inside the tier
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tier Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-white/[0.02] px-6 py-3">
          <div className="flex flex-wrap gap-1.5">
            {availableTiers.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setSelectedTier(t);
                  setPairIdx(0);
                }}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  selectedTier === t
                    ? 'bg-white text-[#07090D]'
                    : 'bg-white/[0.06] text-slate-300 hover:bg-white/15'
                }`}
              >
                {t} Tier ({board[t]?.length || 0})
              </button>
            ))}
          </div>
          {roundsDone > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> {roundsDone} settled
            </span>
          )}
        </div>

        {/* Duel Area */}
        <div className="p-6">
          {!currentPair ? (
            <p className="py-12 text-center text-sm text-slate-400">
              Place at least 2 anime in a tier to run head-to-head tie-breakers.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:gap-6">
              {currentPair.map((anime, idx) => {
                const other = currentPair[idx === 0 ? 1 : 0];
                return (
                  <button
                    key={anime.id}
                    type="button"
                    disabled={busy}
                    onClick={() => pickWinner(anime, other)}
                    className="ac-press group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#07090D] text-left transition hover:border-indigo-400 hover:shadow-xl hover:shadow-indigo-500/15"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-slate-900">
                      {anime.poster_url && (
                        <img
                          src={anime.poster_url}
                          alt={anime.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                      <span className="absolute bottom-3 left-3 right-3 text-sm font-extrabold text-white">
                        {anime.title}
                      </span>
                    </div>
                    <div className="p-3 text-[11px] text-slate-400">
                      {anime.liked_summary || anime.personal_notes || anime.vibe_summary}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {currentPair && (
            <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
              <span className="hidden sm:inline">Keyboard: ← Left · → Right</span>
              <button
                type="button"
                onClick={() => setPairIdx((i) => i + 1)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-4 py-1.5 font-semibold text-slate-300 hover:bg-white/15 hover:text-white"
              >
                <SkipForward className="h-3.5 w-3.5" /> Skip Pair
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
