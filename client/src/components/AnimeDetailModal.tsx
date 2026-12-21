import React, { useState, useEffect } from 'react';
import { X, Play, Plus, Minus, Trash2, ExternalLink, Save, ThumbsUp, ThumbsDown, Star, Tv, Download, Headphones } from 'lucide-react';
import type { ScoredAnime, TierKey, DubStatus, WatchStatus } from '../types';
import { api } from '../api';
import { TierPill, DubPill, WarningPills, TasteFitBars } from './TierBadges';

const ALL_TIERS: TierKey[] = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'];

interface Props {
  animeId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onOpenDrop: (anime: ScoredAnime) => void;
}

export function AnimeDetailModal({ animeId, onClose, onUpdated, onOpenDrop }: Props) {
  const [anime, setAnime] = useState<ScoredAnime | null>(null);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [likedSummary, setLikedSummary] = useState('');
  const [dislikedSummary, setDislikedSummary] = useState('');
  const [dubStatus, setDubStatus] = useState<DubStatus>('unknown');
  const [saving, setSaving] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [plexLink, setPlexLink] = useState<{ webUrl: string; appUrl: string | null } | null>(null);

  useEffect(() => {
    if (!animeId) {
      setAnime(null);
      setPlexLink(null);
      setActionMsg(null);
      return;
    }
    setLoading(true);
    setActionMsg(null);
    api
      .getAnimeDetails(animeId)
      .then((data) => {
        setAnime(data);
        setNotes(data.personal_notes || '');
        setLikedSummary(data.liked_summary || '');
        setDislikedSummary(data.disliked_summary || '');
        setDubStatus(data.dub_status);
        if (data.plex_available) {
          api.getPlexLink(data.id).then((r) => setPlexLink(r.link)).catch(() => {});
        } else {
          setPlexLink(null);
        }
      })
      .finally(() => setLoading(false));
  }, [animeId]);

  if (!animeId) return null;

  async function patch(body: Record<string, unknown>) {
    if (!anime) return;
    setSaving(true);
    try {
      const updated = await api.updateAnime(anime.id, body);
      setAnime(updated);
      setDubStatus(updated.dub_status);
      onUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function setTier(tier: TierKey | null) {
    if (!anime) return;
    setSaving(true);
    try {
      const updated = await api.setAnimeTier(anime.id, { tier });
      setAnime(updated);
      onUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!anime || !window.confirm(`Remove "${anime.title}" from your library?`)) return;
    await api.deleteAnime(anime.id);
    onUpdated();
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="ac-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h pb-safe relative flex w-full max-w-3xl flex-col overflow-hidden rounded-t-[28px] border-t border-white/15 bg-[#0D111A] shadow-2xl sm:max-h-[92vh] sm:rounded-3xl sm:border sm:border-white/10 sm:pb-0"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="ac-press absolute right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-black/75 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-black hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        {loading || !anime ? (
          <div className="flex h-80 items-center justify-center text-sm text-slate-400">Loading...</div>
        ) : (
          <div className="overflow-y-auto">
            {/* Cinematic Top Banner */}
            <div className="relative min-h-[220px] overflow-hidden bg-[#07090D]">
              {(anime.banner_url || anime.poster_url) && (
                <img
                  src={anime.banner_url || anime.poster_url || ''}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D111A] via-[#0D111A]/75 to-transparent" />

              <div className="relative flex flex-col gap-5 p-6 pt-12 sm:flex-row sm:items-end">
                {anime.poster_url && (
                  <img
                    src={anime.poster_url}
                    alt={anime.title}
                    className="h-44 w-32 shrink-0 rounded-2xl object-cover shadow-2xl ring-1 ring-white/15"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {anime.tier ? (
                      <TierPill tier={anime.tier} label={`Your Tier: ${anime.tier}`} />
                    ) : (
                      <TierPill tier={anime.predicted_tier} label={`Predicted: ${anime.predicted_tier} (${anime.match_score}%)`} />
                    )}
                    <DubPill status={anime.dub_status} />
                    {anime.community_rating && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {anime.community_rating}
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl font-extrabold text-white">{anime.title}</h2>
                  <p className="text-xs text-slate-400">
                    {anime.format} · {anime.release_year || 'TBA'} ·{' '}
                    {anime.episodes_total ? `${anime.episodes_total} eps` : 'Eps Unknown'} ·{' '}
                    {(anime.genres || []).slice(0, 4).join(' / ')}
                  </p>
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="space-y-6 p-6">
              {/* Honest Vibe & Pacing Reality Check */}
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-2">
                <p className="text-sm font-medium text-white">{anime.vibe_summary}</p>
                <p className="text-xs text-indigo-300">{anime.pacing_note}</p>
                <WarningPills warnings={anime.warnings} />
              </div>

              {/* Plex Watch Now / Direct Sonarr-Radarr Request + Permanent Manual Dub Override */}
              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Homelab Media (Plex / Arr)
                  </p>
                  {anime.plex_available ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 ring-1 ring-inset ring-amber-500/30">
                        <Tv className="h-3 w-3" /> Available on Plex
                      </span>
                      {plexLink?.webUrl && (
                        <a
                          href={plexLink.webUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ac-press inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-[#07090D] hover:bg-amber-400"
                        >
                          <Play className="h-3 w-3 fill-current" /> Watch on Plex
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {anime.arr_status === 'REQUESTED' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300 ring-1 ring-inset ring-sky-500/30">
                          Requested ({anime.format === 'MOVIE' ? 'Radarr' : 'Sonarr'})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setSaving(true);
                            setActionMsg(null);
                            try {
                              const r = await api.requestAnimeArr(anime.id);
                              setAnime({ ...anime, arr_status: 'REQUESTED' });
                              setActionMsg(`Requested on ${r.service === 'radarr' ? 'Radarr' : 'Sonarr'}!`);
                              onUpdated();
                            } catch (e) {
                              setActionMsg(e instanceof Error ? e.message : 'Request failed');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="ac-press inline-flex items-center gap-1.5 rounded-xl bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-200 ring-1 ring-inset ring-sky-500/35 hover:bg-sky-500/30 disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Request on {anime.format === 'MOVIE' ? 'Radarr' : 'Sonarr'}
                        </button>
                      )}
                    </div>
                  )}
                  {actionMsg && <p className="text-[11px] text-sky-300">{actionMsg}</p>}
                </div>

                {/* Permanent Manual Dub Override & Confidence */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <Headphones className="h-3 w-3 text-emerald-400" />
                      EN Dub ({anime.effective_dub_confidence || 'UNKNOWN'})
                    </span>
                    {anime.plex_audio_languages && anime.plex_audio_languages.length > 0 && (
                      <span className="font-mono text-[10px] text-slate-400">
                        Plex: {anime.plex_audio_languages.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#07090D] p-1 ring-1 ring-inset ring-white/10">
                    {([
                      { id: null, label: 'Auto' },
                      { id: 'DUB' as const, label: 'Has Dub' },
                      { id: 'SUB' as const, label: 'Sub Only' },
                    ]).map((opt) => {
                      const active = (anime.dub_override ?? null) === opt.id;
                      return (
                        <button
                          key={String(opt.id)}
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setSaving(true);
                            try {
                              const r = await api.setDubOverride(anime.id, opt.id);
                              setAnime({ ...anime, ...r.anime });
                              onUpdated();
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                            active ? 'bg-white text-[#07090D]' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Episode 1-3 Thumbs Up / Thumbs Down Quality Gate */}
              {anime.episodes_watched >= 1 && anime.episodes_watched <= 3 && anime.watch_status !== 'completed' && anime.watch_status !== 'dropped' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-4 py-3">
                  <div>
                    <p className="text-xs font-bold text-white">
                      Episode {anime.episodes_watched} Check-in
                    </p>
                    <p className="text-[11px] text-violet-200/80">
                      Keep this prioritized as your top pick, or demote it?
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        const r = await api.setEpFeedback(anime.id, 'UP');
                        setAnime({ ...anime, ...r.anime });
                        onUpdated();
                      }}
                      className={`ac-press inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        anime.ep_feedback === 'UP'
                          ? 'bg-emerald-500 text-[#07090D]'
                          : 'bg-white/10 text-white hover:bg-emerald-500/25'
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" /> Keep Watching
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        const r = await api.setEpFeedback(anime.id, 'DOWN');
                        setAnime({ ...anime, ...r.anime });
                        onUpdated();
                      }}
                      className={`ac-press inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        anime.ep_feedback === 'DOWN'
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/10 text-slate-200 hover:bg-rose-500/25'
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Not Feeling It
                    </button>
                  </div>
                </div>
              )}

              {/* 6 Taste Fit Bars */}
              <div>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Taste Fit Breakdown
                </h3>
                <TasteFitBars bars={anime.fit_bars} />
              </div>

              {/* Tier Assignment Bar */}
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Assign to Your Tier List Anchor
                </h3>
                <div className="flex flex-wrap gap-2">
                  {ALL_TIERS.map((t) => {
                    const active = anime.tier === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={saving}
                        onClick={() => setTier(active ? null : t)}
                        className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                          active
                            ? 'bg-white text-[#07090D] shadow'
                            : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/10 hover:bg-white/[0.12]'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                  {anime.watch_status !== 'dropped' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDrop(anime);
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/25"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      Drop with Reasons
                    </button>
                  )}
                </div>
              </div>

              {/* Progress & Watch Status */}
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">Watch Status</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={anime.watch_status}
                      onChange={(e) => patch({ watch_status: e.target.value as WatchStatus })}
                      className="flex-1 rounded-xl border border-white/10 bg-[#07090D] px-3 py-2 text-xs font-semibold text-white"
                    >
                      <option value="wishlist">Wishlist</option>
                      <option value="watching">Watching</option>
                      <option value="completed">Completed</option>
                      <option value="on_hold">On Hold</option>
                      <option value="dropped">Dropped</option>
                    </select>
                    {anime.watch_status === 'wishlist' && (
                      <button
                        type="button"
                        onClick={() => patch({ watch_status: 'watching', episodes_watched: 1 })}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-500"
                      >
                        <Play className="h-3 w-3" /> Start
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-400">
                    Episodes ({anime.episodes_watched} / {anime.episodes_total || '?'})
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => patch({ episodes_watched: Math.max(0, anime.episodes_watched - 1) })}
                      className="rounded-xl bg-white/[0.06] p-2 text-slate-200 hover:bg-white/[0.12]"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <div className="flex-1 h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-indigo-500"
                        style={{
                          width: `${
                            anime.episodes_total
                              ? Math.min(100, Math.round((anime.episodes_watched / anime.episodes_total) * 100))
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          episodes_watched: anime.episodes_watched + 1,
                          watch_status: anime.watch_status === 'wishlist' ? 'watching' : anime.watch_status,
                        })
                      }
                      className="rounded-xl bg-indigo-600 p-2 text-white hover:bg-indigo-500"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Synopsis */}
              {anime.synopsis && (
                <div>
                  <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">Synopsis</h3>
                  <p className="text-xs leading-relaxed text-slate-300">{anime.synopsis}</p>
                </div>
              )}

              {/* Notes & Dub Override */}
              <div className="space-y-3 border-t border-white/[0.08] pt-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">English Dub Status</label>
                    <select
                      value={dubStatus}
                      onChange={(e) => setDubStatus(e.target.value as DubStatus)}
                      className="w-full rounded-xl border border-white/10 bg-[#07090D] px-3 py-2 text-xs text-white"
                    >
                      <option value="available">English Dub Available</option>
                      <option value="sub_only">Subtitles Only (No EN Dub)</option>
                      <option value="unknown">Unverified / Unknown</option>
                    </select>
                  </div>
                  <div className="flex items-end justify-end gap-2">
                    {Object.entries(anime.external_links || {})
                      .slice(0, 3)
                      .map(([site, url]) => (
                        <a
                          key={site}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-medium capitalize text-slate-300 hover:bg-white/[0.12] hover:text-white"
                        >
                          {site} <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                  </div>
                </div>

                {/* Structured Liked / Disliked Summaries (Ready for Preference Export & Future ML Training) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-emerald-300">
                      What I Liked (short summary)
                    </label>
                    <textarea
                      rows={2}
                      value={likedSummary}
                      onChange={(e) => setLikedSummary(e.target.value)}
                      placeholder="e.g. Great early confession, warm couple chemistry, cozy vibe..."
                      className="w-full rounded-xl border border-emerald-500/20 bg-[#07090D] p-2.5 text-xs text-white placeholder-slate-600 focus:border-emerald-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-rose-300">
                      What I Didn’t Like (short summary)
                    </label>
                    <textarea
                      rows={2}
                      value={dislikedSummary}
                      onChange={(e) => setDislikedSummary(e.target.value)}
                      placeholder="e.g. Dragged out confession, cringy overthinking, abrupt ending..."
                      className="w-full rounded-xl border border-rose-500/20 bg-[#07090D] p-2.5 text-xs text-white placeholder-slate-600 focus:border-rose-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">General Notes</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional extra thoughts..."
                    className="w-full rounded-xl border border-white/10 bg-[#07090D] p-3 text-xs text-white placeholder-slate-600 focus:border-indigo-400 focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="ac-press inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove from Library
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      patch({
                        personal_notes: notes,
                        liked_summary: likedSummary,
                        disliked_summary: dislikedSummary,
                        dub_status: dubStatus,
                      })
                    }
                    className="ac-press inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-[#07090D] hover:bg-slate-200 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
