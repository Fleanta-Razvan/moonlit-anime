import React, { useEffect, useState } from 'react';
import { Repeat, Plus, Trash2, Save, Calendar, Star } from 'lucide-react';
import { api } from '../../api';
import { getCachedValue, setCachedValue } from '../../hooks/useSwrCache';
import type { WatchSession } from '../../types';

interface Props {
  animeId: number;
  episodesTotal: number | null;
  onUpdated: () => void;
}

export const RewatchSessionsPanel = React.memo(function RewatchSessionsPanel({
  animeId,
  episodesTotal,
  onUpdated,
}: Props) {
  const cachedSessions = getCachedValue<WatchSession[]>(`sessions:${animeId}`);
  const [sessions, setSessions] = useState<WatchSession[]>(() => cachedSessions || []);
  const [loading, setLoading] = useState(() => !cachedSessions);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<WatchSession>>({});

  // New rewatch draft
  const [newStart, setNewStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [newEnd, setNewEnd] = useState('');
  const [newRating, setNewRating] = useState('');
  const [newStatus, setNewStatus] = useState<'watching' | 'completed'>('watching');
  const [newNotes, setNewNotes] = useState('');

  async function load() {
    const cached = getCachedValue<WatchSession[]>(`sessions:${animeId}`);
    if (cached) {
      setSessions(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getWatchSessions(animeId);
      const list = res.sessions || [];
      setCachedValue(`sessions:${animeId}`, list);
      setSessions(list);
    } catch (e) {
      if (!cached) setError(e instanceof Error ? e.message : 'Could not load watch sessions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [animeId]);

  async function handleStartRewatch(e: React.FormEvent) {
    e.preventDefault();
    setBusyId(-1);
    setError(null);
    try {
      const res = await api.startRewatch(animeId, {
        started_at: newStart ? new Date(newStart).toISOString() : undefined,
        completed_at: newEnd ? new Date(newEnd).toISOString() : undefined,
        rating: newRating.trim() !== '' ? Number(newRating) : null,
        status: newStatus,
        notes: newNotes.trim(),
      });
      setSessions(res.sessions || []);
      setAdding(false);
      setNewEnd('');
      setNewRating('');
      setNewNotes('');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create rewatch session');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveEdit(sessionId: number) {
    setBusyId(sessionId);
    setError(null);
    try {
      const res = await api.updateWatchSession(animeId, sessionId, editDraft);
      setSessions(res.sessions || []);
      setEditingId(null);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update session');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(sessionId: number) {
    setBusyId(sessionId);
    setError(null);
    try {
      const res = await api.deleteWatchSession(animeId, sessionId);
      setSessions(res.sessions || []);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete rewatch session');
    } finally {
      setBusyId(null);
    }
  }

  const rewatchCount = Math.max(0, sessions.filter((s) => s.is_rewatch).length);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div>
          <div className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-violet-300" />
            <h3 className="text-sm font-bold text-white">
              Viewing Sessions &amp; Rewatches
              {rewatchCount > 0 && (
                <span className="ml-2 rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-200 tabular-nums">
                  {rewatchCount} {rewatchCount === 1 ? 'rewatch' : 'rewatches'}
                </span>
              )}
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            First watch dates, ratings, and notes are preserved permanently and never overwritten by Plex/Jellyfin syncs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-violet-600 px-4 text-xs font-bold text-white hover:bg-violet-500"
        >
          <Plus className="h-3.5 w-3.5" />
          {adding ? 'Cancel' : 'Log Rewatch'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {adding && (
        <form
          onSubmit={handleStartRewatch}
          className="space-y-3 rounded-2xl border border-violet-500/30 bg-violet-500/[0.06] p-4"
        >
          <p className="text-xs font-bold text-white">Start New Rewatch Session</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-300">Status</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'watching' | 'completed')}
                className="ac-select h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white sm:h-9"
              >
                <option value="watching">Watching</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-300">Start Date</label>
              <input
                type="date"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-300">Completed Date</label>
              <input
                type="date"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-300">Session Rating (0–10)</label>
              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={newRating}
                onChange={(e) => setNewRating(e.target.value)}
                placeholder="e.g. 9.5"
                className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-300">Session Notes</label>
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="What stood out on this rewatch?"
              className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyId === -1}
              className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save Rewatch Session
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-28 animate-pulse rounded-2xl bg-white/[0.04]" />
      ) : sessions.length === 0 ? (
        <p className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 text-center text-xs text-slate-400">
          No viewing sessions recorded yet. Start watching or log a rewatch above.
        </p>
      ) : (
        <div className="space-y-2.5">
          {sessions.map((s) => {
            const isEditing = editingId === s.id;
            return (
              <div
                key={s.id}
                className="rounded-2xl border border-white/[0.08] bg-[#060711]/80 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        s.session_number === 1
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-violet-500/20 text-violet-200'
                      }`}
                    >
                      {s.session_number === 1 ? 'First Watch' : `Rewatch #${s.session_number - 1}`}
                    </span>
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                      {s.status}
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      Ep {s.episodes_watched}/{episodesTotal || '?'}
                    </span>
                    {s.rating !== null && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-300 tabular-nums">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {s.rating}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(s.id);
                          setEditDraft({
                            status: s.status,
                            started_at: s.started_at ? s.started_at.slice(0, 10) : '',
                            completed_at: s.completed_at ? s.completed_at.slice(0, 10) : '',
                            rating: s.rating,
                            episodes_watched: s.episodes_watched,
                            notes: s.notes || '',
                          });
                        }}
                        className="ac-press rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12]"
                      >
                        Edit
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="ac-press rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                    )}

                    {s.session_number > 1 && (
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => handleDelete(s.id)}
                        aria-label={`Delete rewatch #${s.session_number - 1}`}
                        className="ac-press flex h-7 w-7 items-center justify-center rounded-full text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {!isEditing ? (
                  <div className="mt-2 space-y-1 text-xs text-slate-300">
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        Started: {s.started_at ? new Date(s.started_at).toLocaleDateString() : '—'}
                      </span>
                      <span>
                        Completed: {s.completed_at ? new Date(s.completed_at).toLocaleDateString() : 'In progress'}
                      </span>
                      <span className="text-slate-500">Source: {s.source}</span>
                    </div>
                    {s.notes && <p className="pt-1 text-xs leading-relaxed text-slate-200">{s.notes}</p>}
                  </div>
                ) : (
                  <div className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-3">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">Status</label>
                        <select
                          value={editDraft.status || 'watching'}
                          onChange={(e) =>
                            setEditDraft((d) => ({ ...d, status: e.target.value as WatchSession['status'] }))
                          }
                          className="ac-select h-9 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] pl-2.5 text-xs text-white sm:h-8"
                        >
                          <option value="watching">Watching</option>
                          <option value="completed">Completed</option>
                          <option value="paused">Paused</option>
                          <option value="dropped">Dropped</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">Episodes</label>
                        <input
                          type="number"
                          min={0}
                          value={editDraft.episodes_watched ?? 0}
                          onChange={(e) =>
                            setEditDraft((d) => ({ ...d, episodes_watched: Number(e.target.value) || 0 }))
                          }
                          className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">Rating</label>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.5}
                          value={editDraft.rating ?? ''}
                          onChange={(e) =>
                            setEditDraft((d) => ({
                              ...d,
                              rating: e.target.value === '' ? null : Number(e.target.value),
                            }))
                          }
                          className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">Started</label>
                        <input
                          type="date"
                          value={String(editDraft.started_at || '')}
                          onChange={(e) => setEditDraft((d) => ({ ...d, started_at: e.target.value || null }))}
                          className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-slate-400">Completed</label>
                        <input
                          type="date"
                          value={String(editDraft.completed_at || '')}
                          onChange={(e) => setEditDraft((d) => ({ ...d, completed_at: e.target.value || null }))}
                          className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                        />
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={editDraft.notes || ''}
                      onChange={(e) => setEditDraft((d) => ({ ...d, notes: e.target.value }))}
                      placeholder="Session notes..."
                      className="w-full rounded-xl border border-white/[0.10] bg-[#0B0D1C] p-2 text-xs text-white"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => handleSaveEdit(s.id)}
                        className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                      >
                        <Save className="h-3 w-3" /> Save Session
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
