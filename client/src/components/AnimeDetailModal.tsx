import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Play,
  Plus,
  Minus,
  Trash2,
  ExternalLink,
  Save,
  ThumbsUp,
  ThumbsDown,
  Star,
  Tv,
  Headphones,
  Check,
  Sliders,
  Repeat,
  HardDrive,
  Sparkles,
  BrainCircuit,
} from 'lucide-react';
import type {
  EpisodeProgress,
  LivePrediction,
  RecommendationFeedbackType,
  ScoredAnime,
  TierKey,
  WatchStatus,
} from '../types';
import { api } from '../api';
import { SheetModal } from './SheetModal';
import { DetailSheetSkeleton } from './Skeletons';
import { TierPill, DubPill, WarningPills, TasteFitBars } from './TierBadges';
import { EpisodeRatingPanel } from './EpisodeRatingPanel';
import { SubRatingPanel } from './detail/SubRatingPanel';
import { RewatchSessionsPanel } from './detail/RewatchSessionsPanel';
import { ArrAcquisitionPanel } from './detail/ArrAcquisitionPanel';
import { RelationsAndHistoryPanel } from './detail/RelationsAndHistoryPanel';
import { IconCrossfade } from '../motion/primitives';

const ALL_TIERS: TierKey[] = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'];

type DetailTab = 'overview' | 'subratings' | 'rewatches' | 'acquisition' | 'relations';

const FEEDBACK_OPTIONS: { type: RecommendationFeedbackType; label: string }[] = [
  { type: 'excellent', label: 'Excellent' },
  { type: 'not_interested', label: 'Not Interested' },
  { type: 'already_watched', label: 'Already Watched' },
  { type: 'not_my_taste', label: 'Not My Taste' },
  { type: 'wrong_reasons', label: 'Wrong Reasons' },
];

interface Props {
  animeId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onOpenDrop: (anime: ScoredAnime) => void;
  onDeleteWithUndo: (anime: ScoredAnime) => Promise<void>;
  onTierMoved?: (anime: ScoredAnime, prevTier: TierKey | null, nextTier: TierKey | null) => void;
}

export function AnimeDetailModal({
  animeId,
  onClose,
  onUpdated,
  onOpenDrop,
  onDeleteWithUndo,
  onTierMoved,
}: Props) {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [anime, setAnime] = useState<ScoredAnime | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Structured Notes State
  const [notes, setNotes] = useState('');
  const [likedSummary, setLikedSummary] = useState('');
  const [dislikedSummary, setDislikedSummary] = useState('');
  const [wishDifferent, setWishDifferent] = useState('');
  const [favoriteCharacters, setFavoriteCharacters] = useState('');
  const [favoriteMoments, setFavoriteMoments] = useState('');
  const [relationshipNotes, setRelationshipNotes] = useState('');
  const [storyNotes, setStoryNotes] = useState('');
  const [currentSeason, setCurrentSeason] = useState(1);

  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackSaved, setFeedbackSaved] = useState<RecommendationFeedbackType | null>(null);

  const [plexLink, setPlexLink] = useState<{ webUrl: string; appUrl: string | null } | null>(null);
  const [jellyfinLink, setJellyfinLink] = useState<{ webUrl: string } | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeProgress[]>([]);
  const [prediction, setPrediction] = useState<LivePrediction | null>(null);

  const loadDetails = useCallback((id: number) => {
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    api
      .getAnimeDetails(id)
      .then((data) => {
        setAnime(data);
        setEpisodes(data.episodes || []);
        setPrediction(data.prediction || null);
        setNotes(data.personal_notes || '');
        setLikedSummary(data.liked_summary || '');
        setDislikedSummary(data.disliked_summary || '');
        setWishDifferent(data.wish_different || '');
        setFavoriteCharacters(data.favorite_characters || '');
        setFavoriteMoments(data.favorite_moments || '');
        setRelationshipNotes(data.relationship_notes || '');
        setStoryNotes(data.story_notes || '');
        setCurrentSeason(Number(data.current_season || 1));
        setFeedbackSaved(
          data.recommendation_explanation?.user_feedback ||
            data.prediction?.recommendation_explanation?.user_feedback ||
            null
        );
        if (data.plex_available) {
          api.getPlexLink(data.id).then((r) => setPlexLink(r.link)).catch(() => setPlexLink(null));
        } else {
          setPlexLink(null);
        }
        if (data.jellyfin_available) {
          api.getJellyfinLink(data.id).then((r) => setJellyfinLink(r.link)).catch(() => setJellyfinLink(null));
        } else {
          setJellyfinLink(null);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load anime details');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!animeId) return;
    setActiveTab('overview');
    loadDetails(animeId);
  }, [animeId, loadDetails]);

  async function refreshPrediction(id: number) {
    try {
      setPrediction(await api.getLivePrediction(id));
    } catch {
      // Supplementary — never block user edits
    }
  }

  async function patch(body: Record<string, unknown>, flashSuccess = false) {
    if (!anime) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api.updateAnime(anime.id, body);
      setAnime(updated);
      setCurrentSeason(Number(updated.current_season || 1));
      await refreshPrediction(updated.id);
      onUpdated();
      if (flashSuccess) {
        setSavedFlash(true);
        window.setTimeout(() => setSavedFlash(false), 1500);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save changes');
    } finally {
      setSaving(false);
    }
  }

  async function setTier(tier: TierKey | null) {
    if (!anime) return;
    const prevTier = anime.tier;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api.setAnimeTier(anime.id, { tier });
      setAnime(updated);
      await refreshPrediction(updated.id);
      onUpdated();
      onTierMoved?.(updated, prevTier, tier);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not update tier');
    } finally {
      setSaving(false);
    }
  }

  async function handleRecFeedback(type: RecommendationFeedbackType) {
    if (!anime) return;
    setFeedbackBusy(true);
    setSaveError(null);
    try {
      await api.submitRecommendationFeedback({
        anime_id: anime.id,
        anilist_id: anime.anilist_id,
        title: anime.title,
        feedback_type: type,
      });
      setFeedbackSaved(type);
      await refreshPrediction(anime.id);
      onUpdated();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not record feedback');
    } finally {
      setFeedbackBusy(false);
    }
  }

  async function handleRemove() {
    if (!anime) return;
    const target = anime;
    onClose();
    await onDeleteWithUndo(target);
  }

  const explanation = anime?.recommendation_explanation || prediction?.recommendation_explanation || null;

  return (
    <SheetModal
      open={Boolean(animeId)}
      onClose={onClose}
      ariaLabel={anime ? `${anime.title} details` : 'Anime details'}
      maxWidthClass="max-w-3xl"
      showGrabHandle
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close details"
        className="ac-press absolute right-4 top-4 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-[#060711]/78 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-[#060711] hover:text-white"
      >
        <X className="h-5 w-5" />
      </button>

      {loading && !anime ? (
        <div className="overflow-y-auto">
          <DetailSheetSkeleton />
        </div>
      ) : loadError || !anime ? (
        <div className="flex h-72 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-semibold text-rose-300">{loadError || 'Could not load anime details.'}</p>
          <button
            type="button"
            onClick={() => animeId && loadDetails(animeId)}
            className="ac-press inline-flex min-h-[40px] items-center rounded-full bg-violet-600 px-5 text-xs font-bold text-white hover:bg-violet-500"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          {/* Widescreen Cinema Artwork Header */}
          <div className="relative min-h-[240px] overflow-hidden bg-[#060711]">
            {(anime.banner_url || anime.poster_url) && (
              <img
                src={anime.banner_url || anime.poster_url || ''}
                alt=""
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D1C] via-[#0B0D1C]/65 to-[#060711]/35" />

            <div className="relative flex flex-col gap-5 p-5 pt-10 sm:flex-row sm:items-end sm:p-7 sm:pt-14">
              {anime.poster_url && (
                <img
                  src={anime.poster_url}
                  alt={anime.title}
                  className="aspect-[2/3] w-28 shrink-0 rounded-2xl object-cover shadow-2xl ring-1 ring-white/15 sm:w-32"
                />
              )}
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {anime.tier ? (
                    <TierPill tier={anime.tier} label={`Your Tier: ${anime.tier}`} />
                  ) : (
                    <TierPill
                      tier={anime.predicted_tier}
                      label={`${anime.predicted_tier} Fit · ${anime.match_score}%`}
                    />
                  )}
                  <DubPill status={anime.effective_dub_status || anime.dub_status} />
                  {anime.personal_rating !== null && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-bold text-violet-200 tabular-nums ring-1 ring-inset ring-violet-400/30">
                      My Score: {anime.weighted_score ?? anime.personal_rating}/{anime.weighted_score_scale || 10}
                    </span>
                  )}
                  {anime.community_rating && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 tabular-nums">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {anime.community_rating}
                    </span>
                  )}
                  {(anime.rewatch_count || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
                      <Repeat className="h-3 w-3" /> {anime.rewatch_count}x Rewatched
                    </span>
                  )}
                </div>

                <h2 className="font-display text-2xl font-extrabold leading-tight text-white sm:text-3xl">
                  {anime.title}
                </h2>

                <p className="text-xs font-medium text-slate-300/85 tabular-nums">
                  {anime.format} · {anime.release_year || 'TBA'} ·{' '}
                  {anime.episodes_total ? `${anime.episodes_total} eps` : 'Eps Unknown'}
                  {anime.genres?.length ? ` · ${anime.genres.slice(0, 3).join(', ')}` : ''}
                </p>

                {/* Primary Cinema Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {anime.plex_available && plexLink?.webUrl && (
                    <a
                      href={plexLink.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-amber-400 px-5 text-xs font-bold text-[#060711] hover:bg-amber-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Watch on Plex
                    </a>
                  )}
                  {anime.jellyfin_available && jellyfinLink?.webUrl && (
                    <a
                      href={jellyfinLink.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-purple-400 px-5 text-xs font-bold text-[#060711] hover:bg-purple-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Watch on Jellyfin
                    </a>
                  )}
                  {anime.watch_status === 'wishlist' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => patch({ watch_status: 'watching', episodes_watched: 1 })}
                      className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Start Watching
                    </button>
                  )}

                  {anime.watch_status !== 'dropped' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDrop(anime);
                      }}
                      className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-rose-500/15 px-4 text-xs font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/30 hover:bg-rose-500/25"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Drop
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Internal Sub-Tab Bar (extra right padding clears the floating Close X button when scrolled) */}
          <div className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#0B0D1C]/95 py-2.5 pl-5 pr-16 backdrop-blur-md sm:pl-7 sm:pr-20">
            <div role="tablist" aria-label="Anime detail sections" className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'overview' as const, label: 'Overview & Notes', icon: Sparkles },
                  { id: 'subratings' as const, label: 'Sub-Ratings', icon: Sliders },
                  { id: 'rewatches' as const, label: 'Episodes & Rewatches', icon: Repeat },
                  { id: 'acquisition' as const, label: 'Acquisition & Mapping', icon: HardDrive },
                  { id: 'relations' as const, label: 'Franchise & History', icon: Sparkles },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`ac-press inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${
                      active
                        ? 'bg-white text-[#060711]'
                        : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.11] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sheet Body */}
          <div className="pb-safe space-y-6 p-5 sm:p-7">
            {activeTab === 'subratings' && (
              <SubRatingPanel
                animeId={anime.id}
                currentTier={anime.tier}
                onSaved={() => {
                  loadDetails(anime.id);
                  onUpdated();
                }}
                onApplySuggestedTier={(tier) => setTier(tier)}
              />
            )}

            {activeTab === 'rewatches' && (
              <div className="space-y-6">
                <RewatchSessionsPanel
                  animeId={anime.id}
                  episodesTotal={anime.episodes_total}
                  onUpdated={() => {
                    loadDetails(anime.id);
                    onUpdated();
                  }}
                />
                {prediction && (
                  <EpisodeRatingPanel
                    anime={anime}
                    episodes={episodes}
                    prediction={prediction}
                    onRatingChanged={(r) => {
                      setAnime((prev) => ({
                        ...(prev || r.anime),
                        ...r.anime,
                        fit_bars: r.anime.fit_bars || prev?.fit_bars || [],
                        warnings: r.anime.warnings || prev?.warnings || [],
                        genres: r.anime.genres || prev?.genres || [],
                      }));
                      setEpisodes(r.episodes || []);
                      setPrediction(r.prediction);
                      onUpdated();
                    }}
                    onSignalDismissed={(p) => {
                      setPrediction(p);
                      onUpdated();
                    }}
                  />
                )}
              </div>
            )}

            {activeTab === 'acquisition' && (
              <ArrAcquisitionPanel
                animeId={anime.id}
                format={anime.format}
                onUpdated={() => {
                  loadDetails(anime.id);
                  onUpdated();
                }}
              />
            )}

            {activeTab === 'relations' && (
              <RelationsAndHistoryPanel
                animeId={anime.id}
                onUpdated={() => {
                  loadDetails(anime.id);
                  onUpdated();
                }}
              />
            )}

            {activeTab === 'overview' && (
              <>
                {/* Why It Fits + Explainable Hybrid Recommendation Card + 6 Taste Fit Bars */}
                <div className="space-y-4 rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">
                        {explanation?.why_selected || anime.why_it_fits}
                      </p>
                      {explanation && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[10px] font-bold text-violet-200">
                          <BrainCircuit className="h-3 w-3" />
                          {explanation.confidence_label} ({Math.round(explanation.confidence || 0)}%)
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{anime.vibe_summary}</p>
                    <p className="text-xs font-medium text-violet-300">Pacing check: {anime.pacing_note}</p>
                  </div>

                  {/* Detailed Explainability Signals */}
                  {explanation && (
                    <div className="space-y-2.5 border-t border-white/[0.07] pt-3 text-xs">
                      {explanation.matched_preferences?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                            Matches:
                          </span>
                          {explanation.matched_preferences.slice(0, 5).map((pref, i) => (
                            <span
                              key={i}
                              className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] text-emerald-200 ring-1 ring-inset ring-emerald-400/25"
                            >
                              {pref}
                            </span>
                          ))}
                        </div>
                      )}

                      {explanation.influenced_by_notes?.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
                            Influenced by your notes:
                          </span>
                          {explanation.influenced_by_notes.slice(0, 3).map((n, i) => (
                            <p
                              key={i}
                              className={`rounded-xl px-3 py-1.5 text-[11px] ${
                                n.polarity === 'negative'
                                  ? 'bg-rose-500/10 text-rose-200'
                                  : 'bg-violet-500/10 text-violet-200'
                              }`}
                            >
                              <strong>{n.sourceTitle}:</strong> &ldquo;{n.snippet}&rdquo;{' '}
                              <span className="opacity-75">({n.impact})</span>
                            </p>
                          ))}
                        </div>
                      )}

                      {explanation.potential_conflicts?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                            Watch out:
                          </span>
                          {explanation.potential_conflicts.slice(0, 3).map((c, i) => (
                            <span
                              key={i}
                              className="rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] text-amber-200"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Recommendation Feedback Loop */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Feedback:
                        </span>
                        {FEEDBACK_OPTIONS.map((opt) => {
                          const active = feedbackSaved === opt.type;
                          return (
                            <button
                              key={opt.type}
                              type="button"
                              disabled={feedbackBusy}
                              onClick={() => handleRecFeedback(opt.type)}
                              className={`ac-press rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'bg-violet-500 text-white'
                                  : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.14] hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <WarningPills warnings={anime.warnings || []} />
                  <div className="border-t border-white/[0.07] pt-4">
                    <TasteFitBars bars={anime.fit_bars || []} />
                  </div>
                </div>

                {/* Episode 1–3 Quality Gate */}
                {anime.episodes_watched >= 1 &&
                  anime.episodes_watched <= 3 &&
                  anime.watch_status !== 'completed' &&
                  anime.watch_status !== 'dropped' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-violet-500/25 bg-violet-500/[0.08] px-4 py-3.5">
                      <div>
                        <p className="text-xs font-bold text-white">Episode {anime.episodes_watched} Check-in</p>
                        <p className="text-[11px] text-slate-300">
                          Keep prioritized at the top, or demote it?
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setSaving(true);
                            setSaveError(null);
                            try {
                              const r = await api.setEpFeedback(anime.id, 'UP');
                              setAnime((prev) => ({ ...(prev || r.anime), ...r.anime }));
                              await refreshPrediction(anime.id);
                              onUpdated();
                            } catch (e) {
                              setSaveError(e instanceof Error ? e.message : 'Could not save feedback');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-bold transition-colors ${
                            anime.ep_feedback === 'UP'
                              ? 'bg-emerald-400 text-[#060711]'
                              : 'bg-white/[0.09] text-white hover:bg-emerald-500/25'
                          }`}
                        >
                          <ThumbsUp className="h-3.5 w-3.5" /> Keep Watching
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setSaving(true);
                            setSaveError(null);
                            try {
                              const r = await api.setEpFeedback(anime.id, 'DOWN');
                              setAnime((prev) => ({ ...(prev || r.anime), ...r.anime }));
                              await refreshPrediction(anime.id);
                              onUpdated();
                            } catch (e) {
                              setSaveError(e instanceof Error ? e.message : 'Could not save feedback');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-bold transition-colors ${
                            anime.ep_feedback === 'DOWN'
                              ? 'bg-rose-500 text-white'
                              : 'bg-white/[0.09] text-slate-200 hover:bg-rose-500/25'
                          }`}
                        >
                          <ThumbsDown className="h-3.5 w-3.5" /> Not Feeling It
                        </button>
                      </div>
                    </div>
                  )}

                {/* Watch Progress + Tier Assignment */}
                <div className="grid grid-cols-1 gap-4 rounded-[20px] border border-white/[0.08] bg-white/[0.02] p-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-400">Watch Status</label>
                    <select
                      value={anime.watch_status}
                      onChange={(e) => patch({ watch_status: e.target.value as WatchStatus })}
                      className="ac-select h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs font-semibold text-white focus:border-violet-400 focus:outline-none"
                    >
                      <option value="wishlist">Wishlist</option>
                      <option value="watching">Watching</option>
                      <option value="completed">Completed</option>
                      <option value="on_hold">On Hold</option>
                      <option value="dropped">Dropped</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-400 tabular-nums">
                      Episodes ({anime.episodes_watched} / {anime.episodes_total || '?'})
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrement episode"
                        onClick={() => patch({ episodes_watched: Math.max(0, anime.episodes_watched - 1) })}
                        className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full bg-violet-400 transition-[width] duration-200"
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
                        aria-label="Increment episode"
                        onClick={() =>
                          patch({
                            episodes_watched: anime.episodes_watched + 1,
                            watch_status: anime.watch_status === 'wishlist' ? 'watching' : anime.watch_status,
                          })
                        }
                        className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white hover:bg-violet-500"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Tier Anchor Picker */}
                <div className="space-y-2.5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Tier List Anchor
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
                          className={`ac-press inline-flex min-h-[38px] items-center rounded-full px-4 text-xs font-bold transition-colors ${
                            active
                              ? 'bg-white text-[#060711]'
                              : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12] hover:text-white'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Media Server Badges + Manual Dub Override */}
                <div className="grid grid-cols-1 gap-4 rounded-[20px] border border-white/[0.08] bg-white/[0.02] p-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Homelab Media
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {anime.plex_available && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300 ring-1 ring-inset ring-amber-400/30">
                          <Tv className="h-3.5 w-3.5" /> On Plex
                        </span>
                      )}
                      {anime.jellyfin_available && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/15 px-3 py-1 text-xs font-bold text-purple-200 ring-1 ring-inset ring-purple-400/30">
                          <Tv className="h-3.5 w-3.5" /> On Jellyfin
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('acquisition')}
                        className="ac-press inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-sky-500/15 px-3.5 text-xs font-bold text-sky-200 ring-1 ring-inset ring-sky-400/30 hover:bg-sky-500/25"
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        Sonarr / Releases &amp; Mapping
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <Headphones className="h-3 w-3 text-emerald-400" />
                        EN Dub ({anime.effective_dub_confidence || 'UNKNOWN'})
                      </span>
                      {anime.plex_audio_languages && anime.plex_audio_languages.length > 0 && (
                        <span className="font-mono text-[10px] text-slate-400">
                          Audio: {anime.plex_audio_languages.join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-full bg-[#060711] p-1 ring-1 ring-inset ring-white/[0.09]">
                      {(
                        [
                          { id: null, label: 'Auto' },
                          { id: 'DUB' as const, label: 'Has Dub' },
                          { id: 'SUB' as const, label: 'Sub Only' },
                        ] as const
                      ).map((opt) => {
                        const active = (anime.dub_override ?? null) === opt.id;
                        return (
                          <button
                            key={String(opt.id)}
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              setSaveError(null);
                              try {
                                const r = await api.setDubOverride(anime.id, opt.id);
                                setAnime((prev) => ({ ...(prev || r.anime), ...r.anime }));
                                await refreshPrediction(anime.id);
                                onUpdated();
                              } catch (e) {
                                setSaveError(e instanceof Error ? e.message : 'Could not update dub override');
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className={`ac-press inline-flex min-h-[34px] items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                              active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Synopsis */}
                {anime.synopsis && (
                  <div className="space-y-1.5">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Synopsis</h3>
                    <p className="text-xs leading-relaxed text-slate-300">{anime.synopsis}</p>
                  </div>
                )}

                {/* Structured Personal Notes (Feed Local Semantic Recommendation Engine + AI Exports) */}
                <div className="space-y-3 border-t border-white/[0.08] pt-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Personal Notes &amp; Taste Signals
                    </h3>
                    <span className="text-[10px] text-violet-300">
                      Used by local recommendations &amp; included in AI exports
                    </span>
                  </div>

                  {saveError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                      {saveError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-emerald-300">What I Liked</label>
                      <textarea
                        rows={2}
                        value={likedSummary}
                        onChange={(e) => setLikedSummary(e.target.value)}
                        placeholder="e.g. Early confession, genuine post-confession couple growth, warm chemistry..."
                        className="w-full rounded-xl border border-emerald-500/20 bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-rose-300">
                        What I Disliked
                      </label>
                      <textarea
                        rows={2}
                        value={dislikedSummary}
                        onChange={(e) => setDislikedSummary(e.target.value)}
                        placeholder="e.g. Stalled until final episode confession, forced misunderstandings..."
                        className="w-full rounded-xl border border-rose-500/20 bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-rose-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <details className="rounded-2xl border border-white/[0.07] bg-white/[0.02]">
                    <summary className="cursor-pointer px-3.5 py-2.5 text-xs font-semibold text-slate-300">
                      Detailed Notes (Wish Different, Characters, Moments, Relationships, Story)
                    </summary>
                    <div className="grid grid-cols-1 gap-3 border-t border-white/[0.06] p-3.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-amber-200">
                          What I Wish Was Different
                        </label>
                        <textarea
                          rows={2}
                          value={wishDifferent}
                          onChange={(e) => setWishDifferent(e.target.value)}
                          placeholder="e.g. More time after the climax, less filler in arc 2..."
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-300">
                          Relationship Dynamics
                        </label>
                        <textarea
                          rows={2}
                          value={relationshipNotes}
                          onChange={(e) => setRelationshipNotes(e.target.value)}
                          placeholder="e.g. Healthy communication, slow-burn rivals-to-allies..."
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-300">
                          Favorite Characters
                        </label>
                        <input
                          type="text"
                          value={favoriteCharacters}
                          onChange={(e) => setFavoriteCharacters(e.target.value)}
                          placeholder="Characters that carried the show..."
                          className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white placeholder-slate-600"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-300">
                          Favorite Moments
                        </label>
                        <input
                          type="text"
                          value={favoriteMoments}
                          onChange={(e) => setFavoriteMoments(e.target.value)}
                          placeholder="Standout scenes or episodes..."
                          className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white placeholder-slate-600"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-300">
                          Story &amp; Pacing Observations
                        </label>
                        <textarea
                          rows={2}
                          value={storyNotes}
                          onChange={(e) => setStoryNotes(e.target.value)}
                          placeholder="Worldbuilding, themes, ending satisfaction..."
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </details>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">Season</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={currentSeason}
                        onChange={(e) => setCurrentSeason(Math.max(1, Number(e.target.value) || 1))}
                        className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white tabular-nums focus:border-violet-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">General Notes</label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional personal observations..."
                        className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* External Links + Save + Undoable Remove */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRemove}
                        className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/12"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                      {Object.entries(anime.external_links || {})
                        .slice(0, 2)
                        .map(([site, url]) => (
                          <a
                            key={site}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.05] px-3 text-xs font-medium capitalize text-slate-300 hover:bg-white/[0.11] hover:text-white"
                          >
                            {site} <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                    </div>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        patch(
                          {
                            personal_notes: notes,
                            liked_summary: likedSummary,
                            disliked_summary: dislikedSummary,
                            wish_different: wishDifferent,
                            favorite_characters: favoriteCharacters,
                            favorite_moments: favoriteMoments,
                            relationship_notes: relationshipNotes,
                            story_notes: storyNotes,
                            current_season: currentSeason,
                          },
                          true
                        )
                      }
                      className={`ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50 ${
                        savedFlash ? 'ac-pulse-confirm' : ''
                      }`}
                    >
                      <IconCrossfade iconKey={savedFlash ? 'saved' : 'save'}>
                        {savedFlash ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Save className="h-3.5 w-3.5" />}
                      </IconCrossfade>
                      {saving ? 'Saving…' : savedFlash ? 'Saved' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </SheetModal>
  );
}
