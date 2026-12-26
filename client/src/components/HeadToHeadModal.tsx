import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { X, Swords, SkipForward, CheckCircle2 } from 'lucide-react';
import type { ScoredAnime, TierKey } from '../types';
import { api } from '../api';
import { SheetModal } from './SheetModal';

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
  const [error, setError] = useState<string | null>(null);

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
      setError(null);
      try {
        await api.compareInTier(winner.id, loser.id, selectedTier);
        setRoundsDone((r) => r + 1);
        setPairIdx((i) => i + 1);
        onUpdated();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save comparison');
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
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, currentPair, pickWinner]);

  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Head-to-Head Tie Breaker" maxWidthClass="max-w-2xl">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <Swords className="h-5 w-5 text-violet-400" />
          <div>
            <h2 className="font-display text-base font-bold text-white">Head-to-Head Tie Breaker</h2>
            <p className="text-xs text-slate-400">
              Pick which anime you prefer to rank left-to-right inside the tier
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close head-to-head dialog"
          className="ac-press inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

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
              className={`ac-press inline-flex min-h-[34px] items-center rounded-full px-3 text-xs font-bold tabular-nums transition-colors ${
                selectedTier === t
                  ? 'bg-white text-[#060711]'
                  : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
              }`}
            >
              {t} ({board[t]?.length || 0})
            </button>
          ))}
        </div>
        {roundsDone > 0 && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 tabular-nums">
            <CheckCircle2 className="h-3.5 w-3.5" /> {roundsDone} settled
          </span>
        )}
      </div>

      <div className="pb-safe flex-1 overflow-y-auto p-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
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
                  className="ac-press ac-poster-card group flex flex-col overflow-hidden rounded-[20px] border border-white/[0.10] bg-[#060711] text-left hover:border-violet-400"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#10142A]">
                    {anime.poster_url && (
                      <img src={anime.poster_url} alt={anime.title} className="ac-poster-img h-full w-full object-cover" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060711] via-transparent to-transparent" />
                    <span className="absolute bottom-3 left-3 right-3 font-display text-sm font-extrabold text-white">
                      {anime.title}
                    </span>
                  </div>
                  <div className="line-clamp-2 p-3 text-[11px] text-slate-400">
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
              className="ac-press ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
            >
              <SkipForward className="h-3.5 w-3.5" /> Skip Pair
            </button>
          </div>
        )}
      </div>
    </SheetModal>
  );
}
