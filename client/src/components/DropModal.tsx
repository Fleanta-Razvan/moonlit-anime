import React, { useEffect, useState } from 'react';
import { X, ThumbsDown } from 'lucide-react';
import type { ScoredAnime, DropReasonChip } from '../types';
import { api } from '../api';
import { SheetModal } from './SheetModal';

interface Props {
  anime: ScoredAnime | null;
  chips: DropReasonChip[];
  activeGenre?: string;
  onClose: () => void;
  onDropped: (anime: ScoredAnime) => void;
}

export function DropModal({ anime, chips, activeGenre, onClose, onDropped }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [episode, setEpisode] = useState<string>('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected([]);
    setEpisode(anime?.episodes_watched ? String(anime.episodes_watched) : '');
    setNote('');
    setError(null);
  }, [anime?.id, anime?.episodes_watched]);

  function toggleChip(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!anime) return;
    const snapshot = anime;
    setSaving(true);
    setError(null);
    try {
      await api.dropAnime(
        snapshot.id,
        {
          reasons: selected,
          dropped_at_episode: episode ? Number(episode) : null,
          note: note.trim(),
        },
        activeGenre
      );
      onDropped(snapshot);
      setSelected([]);
      setEpisode('');
      setNote('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to drop anime');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetModal open={Boolean(anime)} onClose={onClose} ariaLabel="Drop anime feedback" maxWidthClass="max-w-lg">
      {anime && (
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-y-auto">
          <div className="flex items-start justify-between border-b border-white/[0.08] px-6 py-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rose-400">
                Teach Your Engine
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-white">
                Drop &ldquo;{anime.title}&rdquo;
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Moves it to Dropped and penalizes similar shows. You can undo within 5 seconds.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drop dialog"
              className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-5 p-6">
            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}
            <div>
              <label className="mb-2.5 block text-xs font-semibold text-slate-300">
                Why wasn&apos;t it for you?
              </label>
              <div className="flex flex-wrap gap-2">
                {chips.map((c) => {
                  const active = selected.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleChip(c.id)}
                      className={`ac-press inline-flex min-h-[36px] items-center rounded-full px-3.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.10]'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Dropped at ep <span className="text-slate-600">(opt.)</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={episode}
                  onChange={(e) => setEpisode(e.target.value)}
                  placeholder="e.g. 4"
                  className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-sm text-white tabular-nums focus:border-rose-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-slate-400">
                  Quick note <span className="text-slate-600">(opt.)</span>
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Stalled romance, too much cringe..."
                  className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-sm text-white placeholder-slate-600 focus:border-rose-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pb-safe flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-white/[0.02] px-6 py-4 sm:pb-4">
            <button
              type="button"
              onClick={onClose}
              className="ac-press inline-flex min-h-[40px] items-center rounded-full px-4 text-xs font-semibold text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ac-press inline-flex min-h-[44px] items-center gap-2 rounded-full bg-rose-600 px-5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <ThumbsDown className="h-3.5 w-3.5" />
              {saving ? 'Updating Engine…' : 'Drop & Re-Rank'}
            </button>
          </div>
        </form>
      )}
    </SheetModal>
  );
}
