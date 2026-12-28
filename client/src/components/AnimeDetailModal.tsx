import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  BookOpen,
  ChevronDown,
  Eye,
  EyeOff,
  Clock,
} from 'lucide-react';
import type {
  EpisodeProgress,
  JournalEntryItem,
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
import { InlineEpisodeRater } from './detail/InlineEpisodeRater';
import { SubRatingPanel } from './detail/SubRatingPanel';
import { RewatchSessionsPanel } from './detail/RewatchSessionsPanel';
import { ArrAcquisitionPanel } from './detail/ArrAcquisitionPanel';
import { RelationsAndHistoryPanel } from './detail/RelationsAndHistoryPanel';
import { MoonlitSelect } from './MoonlitSelect';
import { IconCrossfade } from '../motion/primitives';

const ALL_TIERS: TierKey[] = ['S', 'A+', 'A', 'B', 'C', 'DROPPED'];

type DetailTab = 'overview' | 'notes' | 'subratings' | 'rewatches' | 'acquisition' | 'relations';

const FEEDBACK_OPTIONS: { type: RecommendationFeedbackType; label: string }[] = [
  { type: 'excellent', label: 'Excellent' },
  { type: 'not_interested', label: 'Not Interested' },
  { type: 'already_watched', label: 'Already Watched' },
  { type: 'not_my_taste', label: 'Not My Taste' },
  { type: 'wrong_reasons', label: 'Wrong Reasons' },
];

const WATCH_STATUS_OPTIONS = [
  { value: 'wishlist', label: 'Wishlist', description: 'Saved to watch later' },
  { value: 'watching', label: 'Watching', description: 'Currently in progress' },
  { value: 'completed', label: 'Completed', description: 'Finished watching' },
  { value: 'on_hold', label: 'On Hold', description: 'Paused for now' },
  { value: 'dropped', label: 'Dropped', description: 'Stopped watching' },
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

  // Editorial Overview progressive disclosures
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [fitExpanded, setFitExpanded] = useState(false);

  // General Anime Notes State (with autosave & dirty-state protection)
  const [notes, setNotes] = useState('');
  const [likedSummary, setLikedSummary] = useState('');
  const [dislikedSummary, setDislikedSummary] = useState('');
  const [wishDifferent, setWishDifferent] = useState('');
  const [favoriteCharacters, setFavoriteCharacters] = useState('');
  const [favoriteMoments, setFavoriteMoments] = useState('');
  const [relationshipNotes, setRelationshipNotes] = useState('');
  const [storyNotes, setStoryNotes] = useState('');
  const [currentSeason, setCurrentSeason] = useState(1);

  // Episode-specific Journal Notes for this anime
  const [episodeNotes, setEpisodeNotes] = useState<JournalEntryItem[]>([]);
  const [loadingEpNotes, setLoadingEpNotes] = useState(false);
  const [epNoteEp, setEpNoteEp] = useState<string>('');
  const [epNoteTitle, setEpNoteTitle] = useState('');
  const [epNoteBody, setEpNoteBody] = useState('');
  const [epNoteSpoiler, setEpNoteSpoiler] = useState(false);
  const [savingEpNote, setSavingEpNote] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<number>>(new Set());
  const [noteFilter, setNoteFilter] = useState<'all' | 'episodes' | 'general'>('all');

  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackSaved, setFeedbackSaved] = useState<RecommendationFeedbackType | null>(null);

  const [plexLink, setPlexLink] = useState<{ webUrl: string; appUrl: string | null } | null>(null);
  const [jellyfinLink, setJellyfinLink] = useState<{ webUrl: string } | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeProgress[]>([]);
  const [prediction, setPrediction] = useState<LivePrediction | null>(null);

  const epNoteBodyRef = useRef<HTMLTextAreaElement>(null);

  const loadEpisodeNotes = useCallback(async (id: number) => {
    setLoadingEpNotes(true);
    try {
      const res = await api.getJournal({ animeId: id });
      setEpisodeNotes(res.entries || []);
    } catch {
      setEpisodeNotes([]);
    } finally {
      setLoadingEpNotes(false);
    }
  }, []);

  const loadDetails = useCallback(
    (id: number) => {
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
      loadEpisodeNotes(id);
    },
    [loadEpisodeNotes]
  );

  useEffect(() => {
    if (!animeId) return;
    setActiveTab('overview');
    setSynopsisExpanded(false);
    setFitExpanded(false);
    setLastSavedAt(null);
    setRevealedSpoilers(new Set());
    loadDetails(animeId);
  }, [animeId, loadDetails]);

  const isNotesDirty = useMemo(() => {
    if (!anime) return false;
    return (
      notes !== (anime.personal_notes || '') ||
      likedSummary !== (anime.liked_summary || '') ||
      dislikedSummary !== (anime.disliked_summary || '') ||
      wishDifferent !== (anime.wish_different || '') ||
      favoriteCharacters !== (anime.favorite_characters || '') ||
      favoriteMoments !== (anime.favorite_moments || '') ||
      relationshipNotes !== (anime.relationship_notes || '') ||
      storyNotes !== (anime.story_notes || '') ||
      currentSeason !== Number(anime.current_season || 1)
    );
  }, [
    anime,
    notes,
    likedSummary,
    dislikedSummary,
    wishDifferent,
    favoriteCharacters,
    favoriteMoments,
    relationshipNotes,
    storyNotes,
    currentSeason,
  ]);

  async function refreshPrediction(id: number) {
    try {
      setPrediction(await api.getLivePrediction(id));
    } catch {
      // Supplementary — never block user edits
    }
  }

  const patch = useCallback(
    async (body: Record<string, unknown>, flashSuccess = false) => {
      if (!anime) return false;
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
          setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
          window.setTimeout(() => setSavedFlash(false), 1600);
        }
        return true;
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Could not save changes');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [anime, onUpdated]
  );

  const saveAllNotes = useCallback(
    async (flash = true) => {
      if (!anime) return true;
      return patch(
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
        flash
      );
    },
    [
      anime,
      patch,
      notes,
      likedSummary,
      dislikedSummary,
      wishDifferent,
      favoriteCharacters,
      favoriteMoments,
      relationshipNotes,
      storyNotes,
      currentSeason,
    ]
  );

  // Debounced autosave (1.8s after stopping typing) so personal notes are never accidentally lost
  useEffect(() => {
    if (!anime || !isNotesDirty || saving) return;
    const timer = window.setTimeout(() => {
      saveAllNotes(true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [anime, isNotesDirty, saving, saveAllNotes]);

  async function handleSafeTabChange(nextTab: DetailTab) {
    if (isNotesDirty && anime) {
      await saveAllNotes(false);
    }
    setActiveTab(nextTab);
  }

  async function handleSafeClose() {
    if (isNotesDirty && anime) {
      await saveAllNotes(false);
    }
    onClose();
  }

  async function handleCreateEpisodeNote(e: React.FormEvent) {
    e.preventDefault();
    if (!anime || (!epNoteBody.trim() && !epNoteTitle.trim())) return;
    setSavingEpNote(true);
    setSaveError(null);
    try {
      await api.createJournalEntry({
        anime_id: anime.id,
        episode_number: epNoteEp ? Number(epNoteEp) : null,
        title: epNoteTitle.trim(),
        body: epNoteBody.trim(),
        has_spoiler: epNoteSpoiler,
        entry_type: epNoteEp ? 'episode_note' : 'reflection',
      });
      setEpNoteTitle('');
      setEpNoteBody('');
      setEpNoteEp('');
      setEpNoteSpoiler(false);
      await loadEpisodeNotes(anime.id);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save episode note');
    } finally {
      setSavingEpNote(false);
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

  const handleEpisodeRatingUpdate = (r: {
    anime: ScoredAnime;
    episodes: EpisodeProgress[];
    prediction: LivePrediction;
  }) => {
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
  };

  const explanation = anime?.recommendation_explanation || prediction?.recommendation_explanation || null;
  const altTitleSubtitle = (anime?.alt_titles || []).find(
    (t) => t && t.toLowerCase() !== (anime?.title || '').toLowerCase()
  );
  const notesCount =
    episodeNotes.length +
    [likedSummary, dislikedSummary, notes, wishDifferent, relationshipNotes, storyNotes].filter((s) =>
      s.trim()
    ).length;

  const filteredJournal = useMemo(() => {
    if (noteFilter === 'episodes') return episodeNotes.filter((e) => e.episode_number !== null);
    if (noteFilter === 'general') return episodeNotes.filter((e) => e.episode_number === null);
    return episodeNotes;
  }, [episodeNotes, noteFilter]);

  return (
    <SheetModal
      open={Boolean(animeId)}
      onClose={handleSafeClose}
      ariaLabel={anime ? `${anime.title} details` : 'Anime details'}
      maxWidthClass="max-w-3xl"
      showGrabHandle
    >
      <button
        type="button"
        onClick={handleSafeClose}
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
          {/* Editorial Cinema Header */}
          <div className="relative min-h-[224px] overflow-hidden bg-[#060711]">
            {(anime.banner_url || anime.poster_url) && (
              <img
                src={anime.banner_url || anime.poster_url || ''}
                alt=""
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-40"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D1C] via-[#0B0D1C]/70 to-[#060711]/35" />

            <div className="relative flex flex-col gap-4 p-5 pt-10 sm:flex-row sm:items-end sm:gap-5 sm:p-7 sm:pt-12">
              {anime.poster_url && (
                <img
                  src={anime.poster_url}
                  alt={anime.title}
                  className="aspect-[2/3] w-24 shrink-0 rounded-2xl object-cover shadow-2xl ring-1 ring-white/15 sm:w-28"
                />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {anime.tier ? (
                    <TierPill tier={anime.tier} label={`Tier ${anime.tier}`} />
                  ) : (
                    <TierPill
                      tier={anime.predicted_tier}
                      label={`${anime.predicted_tier} Fit · ${anime.match_score}%`}
                    />
                  )}
                  <DubPill status={anime.effective_dub_status || anime.dub_status} />
                  {(anime.weighted_score !== null && anime.weighted_score !== undefined) ||
                  anime.personal_rating !== null ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-bold text-violet-200 tabular-nums ring-1 ring-inset ring-violet-400/30">
                      My Score: {anime.weighted_score ?? anime.personal_rating}/{anime.weighted_score_scale || 10}
                    </span>
                  ) : null}
                  {anime.community_rating && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 tabular-nums">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {anime.community_rating}
                    </span>
                  )}
                  {(anime.rewatch_count || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
                      <Repeat className="h-3 w-3" /> {anime.rewatch_count}x
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="font-display text-2xl font-extrabold leading-tight text-white sm:text-3xl">
                    {anime.title}
                  </h2>
                  {altTitleSubtitle && (
                    <p className="mt-0.5 truncate text-xs text-slate-400">{altTitleSubtitle}</p>
                  )}
                </div>

                <p className="text-xs font-medium text-slate-300/85 tabular-nums">
                  {anime.format} · {anime.release_year || 'TBA'} ·{' '}
                  {anime.episodes_total ? `${anime.episodes_total} eps` : 'Eps Unknown'}
                  {anime.airing_status && anime.airing_status !== 'UNKNOWN'
                    ? ` · ${anime.airing_status.toLowerCase().replace('_', ' ')}`
                    : ''}
                </p>

                {/* Primary Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {anime.plex_available && plexLink?.webUrl && (
                    <a
                      href={plexLink.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-amber-400 px-4 text-xs font-bold text-[#060711] hover:bg-amber-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Watch on Plex
                    </a>
                  )}
                  {anime.jellyfin_available && jellyfinLink?.webUrl && (
                    <a
                      href={jellyfinLink.webUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-purple-400 px-4 text-xs font-bold text-[#060711] hover:bg-purple-300"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" /> Watch on Jellyfin
                    </a>
                  )}
                  {anime.watch_status === 'wishlist' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => patch({ watch_status: 'watching', episodes_watched: 1 })}
                      className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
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
                      className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-rose-500/12 px-3.5 text-xs font-semibold text-rose-200 ring-1 ring-inset ring-rose-400/25 hover:bg-rose-500/22"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Drop
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Sub-Tab Navigation */}
          <div className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#0B0D1C]/95 py-2.5 pl-5 pr-16 backdrop-blur-md sm:pl-7 sm:pr-20">
            <div role="tablist" aria-label="Anime detail sections" className="no-scrollbar flex gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'overview' as const, label: 'Overview', icon: Sparkles },
                  { id: 'notes' as const, label: notesCount > 0 ? `Notes (${notesCount})` : 'Notes', icon: BookOpen },
                  { id: 'subratings' as const, label: 'Ratings', icon: Sliders },
                  { id: 'rewatches' as const, label: 'Episodes & Rewatches', icon: Repeat },
                  { id: 'acquisition' as const, label: 'Acquisition', icon: HardDrive },
                  { id: 'relations' as const, label: 'Franchise', icon: BrainCircuit },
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
                    onClick={() => handleSafeTabChange(tab.id)}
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
          <div className="pb-safe space-y-5 p-5 sm:p-7">
            {saveError && (
              <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {saveError}
              </div>
            )}

            {/* ============================ OVERVIEW TAB (EDITORIAL HIERARCHY) ============================ */}
            {activeTab === 'overview' && (
              <>
                {/* 1. Primary Personal Tracking Card (Status + Episode Progress + Direct Inline Episode Rating + Tier) */}
                <section className="space-y-4 rounded-[22px] border border-white/[0.09] bg-white/[0.03] p-4 sm:p-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1.35fr]">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Watch Status
                      </label>
                      <MoonlitSelect
                        value={anime.watch_status}
                        onChange={(v) => patch({ watch_status: v as WatchStatus })}
                        ariaLabel="Watch Status"
                        options={WATCH_STATUS_OPTIONS}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 tabular-nums">
                          Progress · {anime.episodes_watched} / {anime.episodes_total || '?'} eps
                        </label>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span>Season</span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            aria-label="Current season"
                            value={currentSeason}
                            onChange={(e) => {
                              const nextS = Math.max(1, Number(e.target.value) || 1);
                              setCurrentSeason(nextS);
                              patch({ current_season: nextS });
                            }}
                            className="h-6 w-12 rounded-lg border border-white/[0.12] bg-[#060711] px-1.5 text-center text-xs font-semibold text-white tabular-nums focus:border-violet-400 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label="Decrement episode"
                          disabled={saving || anime.episodes_watched <= 0}
                          onClick={() => patch({ episodes_watched: Math.max(0, anime.episodes_watched - 1) })}
                          className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-200 hover:bg-white/[0.12] disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-violet-400 transition-[width] duration-200"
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
                          disabled={saving}
                          onClick={() =>
                            patch({
                              episodes_watched: anime.episodes_watched + 1,
                              watch_status: anime.watch_status === 'wishlist' ? 'watching' : anime.watch_status,
                            })
                          }
                          className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-50"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Direct Inline Episode Rating — right where users interact with episodes! */}
                  <InlineEpisodeRater
                    anime={anime}
                    seasonNumber={currentSeason}
                    episodes={episodes}
                    onRatingChanged={handleEpisodeRatingUpdate}
                    onAddEpisodeNote={(epNum) => {
                      setEpNoteEp(String(epNum));
                      setActiveTab('notes');
                      requestAnimationFrame(() => epNoteBodyRef.current?.focus());
                    }}
                  />

                  {/* Tier Anchor Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.06] pt-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Tier Anchor
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_TIERS.map((t) => {
                        const active = anime.tier === t;
                        return (
                          <button
                            key={t}
                            type="button"
                            disabled={saving}
                            onClick={() => setTier(active ? null : t)}
                            className={`ac-press inline-flex min-h-[32px] items-center rounded-full px-3.5 text-xs font-bold transition-colors ${
                              active
                                ? 'bg-white text-[#060711]'
                                : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12] hover:text-white'
                            }`}
                          >
                            {t}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Episode 1–3 Quality Gate (contextual only during early watch) */}
                {anime.episodes_watched >= 1 &&
                  anime.episodes_watched <= 3 &&
                  anime.watch_status !== 'completed' &&
                  anime.watch_status !== 'dropped' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/[0.08] px-4 py-3">
                      <div>
                        <p className="text-xs font-bold text-white">Episode {anime.episodes_watched} Check-in</p>
                        <p className="text-[11px] text-slate-300">Keep prioritized at the top, or demote it?</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={async () => {
                            setSaving(true);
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
                          className={`ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${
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
                          className={`ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${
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

                {/* 2. Clean Editorial Synopsis & Genres */}
                <section className="space-y-3">
                  {anime.genres && anime.genres.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {anime.genres.map((g) => (
                        <span
                          key={g}
                          className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-300"
                        >
                          {g}
                        </span>
                      ))}
                    </div>
                  )}

                  {anime.synopsis && (
                    <div className="space-y-1.5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Synopsis</h3>
                      <p
                        className={`text-sm leading-relaxed text-slate-300 ${
                          !synopsisExpanded && anime.synopsis.length > 260 ? 'line-clamp-4' : ''
                        }`}
                      >
                        {anime.synopsis}
                      </p>
                      {anime.synopsis.length > 260 && (
                        <button
                          type="button"
                          onClick={() => setSynopsisExpanded((v) => !v)}
                          className="text-xs font-semibold text-violet-300 hover:text-violet-200"
                        >
                          {synopsisExpanded ? 'Show less' : 'Read full synopsis'}
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* 3. Personal Note Snippet Preview (quick bridge to cohesive Notes tab) */}
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Your Notes &amp; Reflections
                    </p>
                    {likedSummary || dislikedSummary || notes ? (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-200">
                        {likedSummary ? `+ ${likedSummary}` : ''}
                        {likedSummary && dislikedSummary ? ' · ' : ''}
                        {dislikedSummary ? `− ${dislikedSummary}` : ''}
                        {!likedSummary && !dislikedSummary ? notes : ''}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        Capture what worked, dealbreakers, or episode-specific thoughts to sharpen recommendations.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('notes')}
                    className="ac-press inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-3.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/25"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {notesCount > 0 ? 'Open Notes & Journal' : 'Write a Note'}
                  </button>
                </section>

                {/* 4. Progressive Disclosure — AI Taste Fit & Recommendation Explainability */}
                <section className="overflow-hidden rounded-[20px] border border-white/[0.08] bg-white/[0.025]">
                  <button
                    type="button"
                    aria-expanded={fitExpanded}
                    onClick={() => setFitExpanded((v) => !v)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-violet-300">
                          <BrainCircuit className="h-3.5 w-3.5" />
                          Taste Fit Analysis
                        </span>
                        {explanation && (
                          <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                            {explanation.confidence_label} ({Math.round(explanation.confidence || 0)}%)
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs font-medium text-slate-200">
                        {explanation?.why_selected || anime.why_it_fits || anime.vibe_summary}
                      </p>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                        fitExpanded ? 'rotate-180 text-white' : ''
                      }`}
                    />
                  </button>

                  {fitExpanded && (
                    <div className="space-y-4 border-t border-white/[0.07] p-4">
                      <div className="space-y-1">
                        <p className="text-xs leading-relaxed text-slate-300">{anime.vibe_summary}</p>
                        {anime.pacing_note && (
                          <p className="text-xs font-medium text-violet-300">Pacing: {anime.pacing_note}</p>
                        )}
                      </div>

                      {explanation && (
                        <div className="space-y-2.5 text-xs">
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
                      <div className="border-t border-white/[0.07] pt-3">
                        <TasteFitBars bars={anime.fit_bars || []} />
                      </div>
                    </div>
                  )}
                </section>

                {/* 5. Compact Homelab Media & Audio Override Row */}
                <section className="grid grid-cols-1 gap-4 rounded-[20px] border border-white/[0.07] bg-white/[0.02] p-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Homelab Media</p>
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
                        onClick={() => handleSafeTabChange('acquisition')}
                        className="ac-press inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-sky-500/12 px-3 text-xs font-semibold text-sky-200 ring-1 ring-inset ring-sky-400/25 hover:bg-sky-500/22"
                      >
                        <HardDrive className="h-3.5 w-3.5" /> Acquisition &amp; Mapping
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
                          {anime.plex_audio_languages.join(', ')}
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
                            className={`ac-press inline-flex min-h-[32px] items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                              active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Footer Links & Undoable Remove */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {Object.entries(anime.external_links || {})
                      .slice(0, 3)
                      .map(([site, url]) => (
                        <a
                          key={site}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white/[0.05] px-3 text-xs font-medium capitalize text-slate-300 hover:bg-white/[0.11] hover:text-white"
                        >
                          {site} <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleRemove}
                    className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/12"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove from Library
                  </button>
                </div>
              </>
            )}

            {/* ============================ COHESIVE NOTES & EPISODE JOURNAL TAB ============================ */}
            {activeTab === 'notes' && (
              <div className="space-y-6">
                {/* Part A: General Anime Notes & Taste Signals (with Autosave + Status Indicator) */}
                <section className="space-y-4 rounded-[22px] border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">General Anime Notes</h3>
                      <p className="text-[11px] text-slate-400">
                        Automatically feeds your local recommendation profile &amp; AI preference exports.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {saving
                          ? 'Saving…'
                          : isNotesDirty
                          ? 'Unsaved edits (auto-saving…)'
                          : lastSavedAt
                          ? `Saved ${lastSavedAt}`
                          : 'Synced'}
                      </span>
                      <button
                        type="button"
                        disabled={saving || !isNotesDirty}
                        onClick={() => saveAllNotes(true)}
                        className={`ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors disabled:opacity-45 ${
                          savedFlash
                            ? 'bg-emerald-400 text-[#060711]'
                            : 'bg-white text-[#060711] hover:bg-slate-200'
                        }`}
                      >
                        <IconCrossfade iconKey={savedFlash ? 'saved' : 'save'}>
                          {savedFlash ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                        </IconCrossfade>
                        {savedFlash ? 'Saved' : 'Save'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-emerald-300">What I Liked</label>
                      <textarea
                        rows={3}
                        value={likedSummary}
                        onChange={(e) => setLikedSummary(e.target.value)}
                        placeholder="Standout character chemistry, pacing, dialogue, atmosphere..."
                        className="w-full rounded-xl border border-emerald-500/20 bg-[#060711] p-3 text-sm leading-relaxed text-white placeholder-slate-600 focus:border-emerald-400 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-rose-300">What I Disliked</label>
                      <textarea
                        rows={3}
                        value={dislikedSummary}
                        onChange={(e) => setDislikedSummary(e.target.value)}
                        placeholder="Stalling, tonal clashes, weak payoff, specific tropes..."
                        className="w-full rounded-xl border border-rose-500/20 bg-[#060711] p-3 text-sm leading-relaxed text-white placeholder-slate-600 focus:border-rose-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-300">General Impressions</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Freeform thoughts, review notes, or rewatch reminders..."
                      className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-3 text-sm leading-relaxed text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                    />
                  </div>

                  <details className="rounded-2xl border border-white/[0.07] bg-black/20">
                    <summary className="cursor-pointer select-none px-3.5 py-2.5 text-xs font-semibold text-slate-300 hover:text-white">
                      Structured Prompts (Wish Different, Relationships, Characters, Moments, Story)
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
                          placeholder="e.g. More post-climax epilogue, tighter middle arc..."
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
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
                          placeholder="e.g. Healthy communication, earned trust..."
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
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
                          placeholder="Characters that stood out..."
                          className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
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
                          className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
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
                          className="w-full rounded-xl border border-white/[0.10] bg-[#060711] p-2.5 text-xs text-white placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </details>
                </section>

                {/* Part B: Episode-Specific Notes & Journal Entries */}
                <section className="space-y-4 rounded-[22px] border border-white/[0.08] bg-white/[0.025] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">Episode Notes &amp; Watch Log</h3>
                      <p className="text-[11px] text-slate-400">
                        Keep episode-by-episode reactions separate from your overall anime review.
                      </p>
                    </div>
                    {episodeNotes.length > 0 && (
                      <div className="inline-flex rounded-full bg-white/[0.04] p-0.5 text-[11px]">
                        {(
                          [
                            { id: 'all' as const, label: 'All' },
                            { id: 'episodes' as const, label: 'Episodes' },
                            { id: 'general' as const, label: 'Reflections' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setNoteFilter(f.id)}
                            className={`rounded-full px-2.5 py-1 font-semibold transition-colors ${
                              noteFilter === f.id ? 'bg-violet-500 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <form onSubmit={handleCreateEpisodeNote} className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#060711]/70 p-3.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr]">
                      <input
                        type="number"
                        min={1}
                        value={epNoteEp}
                        onChange={(e) => setEpNoteEp(e.target.value)}
                        placeholder="Ep # (opt)"
                        className="h-9 rounded-xl border border-white/[0.10] bg-white/[0.04] px-3 text-xs text-white placeholder-slate-500 tabular-nums focus:border-violet-400 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={epNoteTitle}
                        onChange={(e) => setEpNoteTitle(e.target.value)}
                        placeholder="Short headline (optional)..."
                        className="h-9 rounded-xl border border-white/[0.10] bg-white/[0.04] px-3 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                      />
                    </div>
                    <textarea
                      ref={epNoteBodyRef}
                      rows={2}
                      value={epNoteBody}
                      onChange={(e) => setEpNoteBody(e.target.value)}
                      placeholder={
                        epNoteEp
                          ? `Write your reaction to Episode ${epNoteEp}...`
                          : 'Log an episode reaction, scene highlight, or dated reflection...'
                      }
                      className="w-full rounded-xl border border-white/[0.10] bg-white/[0.04] p-2.5 text-sm leading-relaxed text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={epNoteSpoiler}
                          onChange={(e) => setEpNoteSpoiler(e.target.checked)}
                          className="rounded border-white/20 bg-white/10 accent-violet-500"
                        />
                        Mark as spoiler
                      </label>
                      <button
                        type="submit"
                        disabled={savingEpNote || (!epNoteBody.trim() && !epNoteTitle.trim())}
                        className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-violet-500 px-4 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-45"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {savingEpNote ? 'Adding…' : epNoteEp ? `Add Ep ${epNoteEp} Note` : 'Add Entry'}
                      </button>
                    </div>
                  </form>

                  {loadingEpNotes ? (
                    <p className="text-xs text-slate-500">Loading episode notes…</p>
                  ) : filteredJournal.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/[0.09] px-4 py-6 text-center text-xs text-slate-400">
                      No episode notes logged for this anime yet. Click any episode in Overview or use the composer above.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredJournal.map((entry) => {
                        const blurred = entry.has_spoiler && !revealedSpoilers.has(entry.id);
                        return (
                          <article
                            key={entry.id}
                            className="rounded-2xl border border-white/[0.07] bg-black/25 p-3.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {entry.episode_number !== null && (
                                  <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-bold text-violet-200 tabular-nums">
                                    Episode {entry.episode_number}
                                  </span>
                                )}
                                {entry.has_spoiler && (
                                  <span className="rounded-full bg-amber-500/18 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                                    Spoiler
                                  </span>
                                )}
                                <span className="text-[10px] text-slate-500">
                                  {new Date(entry.created_at).toLocaleDateString()}
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                {entry.has_spoiler && (
                                  <button
                                    type="button"
                                    aria-label={blurred ? 'Reveal spoiler' : 'Hide spoiler'}
                                    onClick={() =>
                                      setRevealedSpoilers((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(entry.id)) next.delete(entry.id);
                                        else next.add(entry.id);
                                        return next;
                                      })
                                    }
                                    className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                                  >
                                    {blurred ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label="Delete episode note"
                                  onClick={async () => {
                                    await api.deleteJournalEntry(entry.id);
                                    loadEpisodeNotes(anime.id);
                                  }}
                                  className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            {entry.title && (
                              <h4 className="mt-1.5 text-xs font-bold text-white">{entry.title}</h4>
                            )}
                            {blurred ? (
                              <button
                                type="button"
                                onClick={() => setRevealedSpoilers((prev) => new Set([...prev, entry.id]))}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200"
                              >
                                <Eye className="h-3.5 w-3.5" /> Reveal spoiler note
                              </button>
                            ) : (
                              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                                {entry.body}
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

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
                    onRatingChanged={handleEpisodeRatingUpdate}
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
          </div>
        </div>
      )}
    </SheetModal>
  );
}
