import React, { useState } from 'react';
import { X, ThumbsDown } from 'lucide-react';
import type { ScoredAnime, DropReasonChip } from '../types';
import { api } from '../api';

interface Props {
  anime: ScoredAnime | null;
  chips: DropReasonChip[];
  onClose: () => void;
  onDropped: (title: string) => void;
}

export function DropModal({ anime, chips, onClose, onDropped }: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [episode, setEpisode] = useState<string>('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  if (!anime) return null;

  function toggleChip(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!anime) return;
    setSaving(true);
    try {
      await api.dropAnime(anime.id, {
        reasons: selected,
        dropped_at_episode: episode ? Number(episode) : null,
        note: note.trim(),
      });
      onDropped(anime.title);
      setSelected([]);
      setEpisode('');
      setNote('');
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Drop anime feedback"
      className="ac-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h pb-safe w-full max-w-lg overflow-y-auto rounded-t-[28px] border-t border-white/15 bg-[#10141F] shadow-2xl sm:rounded-3xl sm:border sm:border-white/10 sm:pb-0"
      >
        <div className="flex items-start justify-between border-b border-white/[0.07] px-6 py-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
              Teach Your Engine
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-white">Drop “{anime.title}”</h2>
            <p className="mt-1 text-xs text-slate-400">
              Moves it to your <strong>Dropped</strong> negative anchor and immediately penalizes similar shows.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div>
            <label className="mb-2.5 block text-xs font-semibold text-slate-300">
              Why wasn’t it for you? (tap all that apply)
            </label>
            <div className="flex flex-wrap gap-2">
              {chips.map((c) => {
                const active = selected.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleChip(c.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-rose-500 text-white shadow-md shadow-rose-500/25'
                        : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/10 hover:bg-white/[0.1]'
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
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-rose-400 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-400">
                Quick note <span className="text-slate-600">(optional)</span>
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Too much overthinking, stalled romance..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white focus:border-rose-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-white/[0.07] bg-white/[0.02] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            <ThumbsDown className="h-3.5 w-3.5" />
            {saving ? 'Updating Engine...' : 'Drop & Re-Rank Picks'}
          </button>
        </div>
      </form>
    </div>
  );
}
