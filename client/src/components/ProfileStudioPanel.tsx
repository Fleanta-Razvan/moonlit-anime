import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Film,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Palette,
  Pencil,
  Pin,
  Quote,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  AuthUser,
  AvatarFrameStyle,
  ProfileBannerStyle,
  ProfileMeta,
  PublicProfileAnimeItem,
  PublicProfileResponse,
  PublicProfileSections,
  ScoredAnime,
} from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { checkAndOptimizeAvatar, formatBytes, type ProcessedImageResult } from '../utils/imageProcessor';
import { MoonlitSelect, type MoonlitSelectOption } from './MoonlitSelect';
import { BANNER_PRESETS, PublicProfileView } from './PublicProfileView';
import { ProfileExportModal } from './ProfileExportModal';
import {
  INPUT_CLS,
  SettingsBanner,
  SettingsField,
  SettingsPageHeader,
  SettingsSaveButton,
  SettingsSection,
  TEXTAREA_CLS,
  UserAvatar,
} from './settings/SettingsPrimitives';

const GENRE_SUGGESTIONS = [
  'Romance',
  'Slice of Life',
  'Drama',
  'Sci-Fi',
  'Fantasy',
  'Mystery',
  'Psychological',
  'Action',
  'Comedy',
  'Supernatural',
  'Thriller',
  'Adventure',
  'Mecha',
  'Music',
  'Sports',
];

const BADGE_PRESETS = [
  'Seasonal Watcher',
  'Romance Connoisseur',
  'Dub Enthusiast',
  'Sub Purist',
  'Late-Night Binger',
  'Tier List Architect',
  'Sci-Fi Explorer',
];

const MOOD_PRESETS = [
  'Binging',
  'Cozy Mode',
  'Seasonal Catch-Up',
  'Rewatching Classics',
  'Looking for Recs',
  'Slow-Burn Mood',
];

const FRAME_PRESETS: { id: AvatarFrameStyle; label: string; previewCls: string }[] = [
  { id: 'ring', label: 'Accent Ring', previewCls: 'ring-2 ring-violet-400' },
  { id: 'glow', label: 'Neon Glow', previewCls: 'ring-2 ring-violet-400 shadow-[0_0_14px_rgba(139,92,246,0.75)]' },
  { id: 'gold', label: 'S-Tier Gold', previewCls: 'ring-2 ring-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.45)]' },
  { id: 'prism', label: 'Prism', previewCls: 'bg-gradient-to-tr from-sky-400 via-violet-500 to-rose-400 p-[2px]' },
  { id: 'minimal', label: 'Minimal', previewCls: 'ring-1 ring-white/25' },
];

const ACCENT_CHOICES = [
  { id: 'violet', label: 'Violet', dot: 'bg-violet-500' },
  { id: 'sky', label: 'Sky', dot: 'bg-sky-400' },
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-400' },
  { id: 'rose', label: 'Rose', dot: 'bg-rose-400' },
  { id: 'amber', label: 'Amber', dot: 'bg-amber-400' },
  { id: 'crimson', label: 'Crimson', dot: 'bg-red-500' },
  { id: 'indigo', label: 'Indigo', dot: 'bg-indigo-400' },
];

const DEFAULT_SECTIONS: PublicProfileSections = {
  favorites: false,
  tiers: false,
  stats: false,
  watchlist: false,
  goals: false,
};

const DEFAULT_META: ProfileMeta = {
  tagline: '',
  status_badge: '',
  watching_mood: '',
  favorite_character: '',
  favorite_studio: '',
  favorite_quote: '',
  avatar_frame: 'ring',
  location: '',
  banner_style: 'nebula',
  banner_anime_id: null,
  favorite_genres: [],
  pinned_anime_ids: [],
  social_links: { anilist: '', mal: '', website: '' },
};

interface Props {
  user: AuthUser;
  libraryItems: ScoredAnime[];
  onUserUpdated: (user: AuthUser) => void;
  compactHeader?: boolean;
}

export function ProfileStudioPanel({ user, libraryItems, onUserUpdated, compactHeader = false }: Props) {
  const [viewMode, setViewMode] = useState<'edit' | 'preview_friend' | 'preview_public'>('edit');
  const [saving, setSaving] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [photoReport, setPhotoReport] = useState<ProcessedImageResult['report'] | null>(null);
  const [dragHover, setDragHover] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportPngOpen, setExportPngOpen] = useState(false);

  // Editable identity & appearance state
  const [displayName, setDisplayName] = useState(user.display_name || '');
  const [username, setUsername] = useState(user.username || '');
  const [bio, setBio] = useState(user.bio || '');
  const [accentColor, setAccentColor] = useState(user.accent_color || 'violet');

  // Rich profile meta state
  const initMeta: ProfileMeta = {
    ...DEFAULT_META,
    ...(user.profile_meta || {}),
    social_links: { ...DEFAULT_META.social_links, ...(user.profile_meta?.social_links || {}) },
  };
  const [tagline, setTagline] = useState(initMeta.tagline);
  const [statusBadge, setStatusBadge] = useState(initMeta.status_badge);
  const [watchingMood, setWatchingMood] = useState(initMeta.watching_mood);
  const [favoriteCharacter, setFavoriteCharacter] = useState(initMeta.favorite_character);
  const [favoriteStudio, setFavoriteStudio] = useState(initMeta.favorite_studio);
  const [favoriteQuote, setFavoriteQuote] = useState(initMeta.favorite_quote);
  const [avatarFrame, setAvatarFrame] = useState<AvatarFrameStyle>(initMeta.avatar_frame);
  const [location, setLocation] = useState(initMeta.location);
  const [bannerStyle, setBannerStyle] = useState<ProfileBannerStyle>(initMeta.banner_style);
  const [bannerAnimeId, setBannerAnimeId] = useState<number | null>(initMeta.banner_anime_id);
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>(initMeta.favorite_genres);
  const [pinnedAnimeIds, setPinnedAnimeIds] = useState<number[]>(initMeta.pinned_anime_ids);
  const [anilistHandle, setAnilistHandle] = useState(initMeta.social_links.anilist);
  const [malHandle, setMalHandle] = useState(initMeta.social_links.mal);
  const [websiteUrl, setWebsiteUrl] = useState(initMeta.social_links.website);

  // Privacy & shared sections
  const [visibility, setVisibility] = useState<'private' | 'friends' | 'public'>(
    user.profile_visibility || 'private'
  );
  const [sections, setSections] = useState<PublicProfileSections>({
    ...DEFAULT_SECTIONS,
    ...(user.public_sections || {}),
  });

  // Live backend friend-preview snapshot
  const [serverPreview, setServerPreview] = useState<PublicProfileResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  useEffect(() => {
    setDisplayName(user.display_name || '');
    setUsername(user.username || '');
    setBio(user.bio || '');
    setAccentColor(user.accent_color || 'violet');
    const nextMeta: ProfileMeta = {
      ...DEFAULT_META,
      ...(user.profile_meta || {}),
      social_links: { ...DEFAULT_META.social_links, ...(user.profile_meta?.social_links || {}) },
    };
    setTagline(nextMeta.tagline);
    setStatusBadge(nextMeta.status_badge);
    setWatchingMood(nextMeta.watching_mood);
    setFavoriteCharacter(nextMeta.favorite_character);
    setFavoriteStudio(nextMeta.favorite_studio);
    setFavoriteQuote(nextMeta.favorite_quote);
    setAvatarFrame(nextMeta.avatar_frame);
    setLocation(nextMeta.location);
    setBannerStyle(nextMeta.banner_style);
    setBannerAnimeId(nextMeta.banner_anime_id);
    setFavoriteGenres(nextMeta.favorite_genres);
    setPinnedAnimeIds(nextMeta.pinned_anime_ids);
    setAnilistHandle(nextMeta.social_links.anilist);
    setMalHandle(nextMeta.social_links.mal);
    setWebsiteUrl(nextMeta.social_links.website);
    setVisibility(user.profile_visibility || 'private');
    setSections({ ...DEFAULT_SECTIONS, ...(user.public_sections || {}) });
  }, [user]);

  const fetchPreview = useCallback(
    async (mode: 'friend' | 'public') => {
      setLoadingPreview(true);
      try {
        const res = await api.getPublicProfile(user.username, mode);
        setServerPreview(res);
      } catch {
        // Fallback synthesized cleanly below
      } finally {
        setLoadingPreview(false);
      }
    },
    [user.username]
  );

  useEffect(() => {
    if (viewMode === 'preview_friend') fetchPreview('friend');
    else if (viewMode === 'preview_public') fetchPreview('public');
  }, [viewMode, fetchPreview]);

  const animeById = useMemo(() => new Map(libraryItems.map((a) => [a.id, a])), [libraryItems]);

  const animePickerOptions = useMemo<MoonlitSelectOption[]>(() => {
    return libraryItems.slice(0, 400).map((a) => ({
      value: String(a.id),
      label: a.title,
      imageUrl: a.poster_url || null,
      badge: a.tier || (a.personal_rating ? `★${a.personal_rating}` : undefined),
      description: [a.format, a.release_year].filter(Boolean).join(' · '),
    }));
  }, [libraryItems]);

  const completionPct = useMemo(() => {
    const checks = [
      Boolean(user.has_avatar),
      Boolean(bio.trim()),
      Boolean(tagline.trim() || statusBadge.trim()),
      favoriteGenres.length > 0,
      pinnedAnimeIds.length > 0,
      Boolean(favoriteCharacter.trim() || favoriteStudio.trim() || favoriteQuote.trim()),
      visibility !== 'private',
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [user.has_avatar, bio, tagline, statusBadge, favoriteGenres, pinnedAnimeIds, favoriteCharacter, favoriteStudio, favoriteQuote, visibility]);

  const hasUnsavedDraft = useMemo(() => {
    const baseMeta: ProfileMeta = {
      ...DEFAULT_META,
      ...(user.profile_meta || {}),
      social_links: { ...DEFAULT_META.social_links, ...(user.profile_meta?.social_links || {}) },
    };
    const baseSec = { ...DEFAULT_SECTIONS, ...(user.public_sections || {}) };
    return (
      displayName !== (user.display_name || '') ||
      username !== (user.username || '') ||
      bio !== (user.bio || '') ||
      accentColor !== (user.accent_color || 'violet') ||
      tagline !== baseMeta.tagline ||
      statusBadge !== baseMeta.status_badge ||
      watchingMood !== baseMeta.watching_mood ||
      favoriteCharacter !== baseMeta.favorite_character ||
      favoriteStudio !== baseMeta.favorite_studio ||
      favoriteQuote !== baseMeta.favorite_quote ||
      avatarFrame !== baseMeta.avatar_frame ||
      location !== baseMeta.location ||
      bannerStyle !== baseMeta.banner_style ||
      bannerAnimeId !== baseMeta.banner_anime_id ||
      JSON.stringify(favoriteGenres) !== JSON.stringify(baseMeta.favorite_genres) ||
      JSON.stringify(pinnedAnimeIds) !== JSON.stringify(baseMeta.pinned_anime_ids) ||
      anilistHandle !== baseMeta.social_links.anilist ||
      malHandle !== baseMeta.social_links.mal ||
      websiteUrl !== baseMeta.social_links.website ||
      visibility !== (user.profile_visibility || 'private') ||
      JSON.stringify(sections) !== JSON.stringify(baseSec)
    );
  }, [
    user,
    displayName,
    username,
    bio,
    accentColor,
    tagline,
    statusBadge,
    watchingMood,
    favoriteCharacter,
    favoriteStudio,
    favoriteQuote,
    avatarFrame,
    location,
    bannerStyle,
    bannerAnimeId,
    favoriteGenres,
    pinnedAnimeIds,
    anilistHandle,
    malHandle,
    websiteUrl,
    visibility,
    sections,
  ]);

  // Live merged preview payload so users see every edit immediately (and PNG exporter renders the live card!)
  const livePreviewData = useMemo<PublicProfileResponse>(() => {
    const mode: 'friend' | 'public' = viewMode === 'preview_public' ? 'public' : 'friend';
    const bannerAnime = bannerStyle === 'anime' && bannerAnimeId ? animeById.get(bannerAnimeId) : null;
    const wouldBeVisible =
      mode === 'friend' ? visibility === 'friends' || visibility === 'public' : visibility === 'public';
    const blockedReason = !wouldBeVisible
      ? visibility === 'private'
        ? 'Your profile is currently Private. Switch visibility to Friends or Public so people can open your profile link.'
        : 'Your profile is set to Friends only. Non-friends opening your link will see a friends-only notice unless you switch to Public.'
      : null;

    const pinnedShowcase: PublicProfileAnimeItem[] = pinnedAnimeIds
      .map((id) => animeById.get(id))
      .filter((a): a is ScoredAnime => Boolean(a))
      .map((a) => ({
        id: a.id,
        anilist_id: a.anilist_id,
        title: a.title,
        poster_url: a.poster_url,
        banner_url: a.banner_url,
        format: a.format,
        release_year: a.release_year,
        genres: a.genres,
        watch_status: a.watch_status,
        tier: a.tier,
        rating: a.weighted_score ?? a.personal_rating ?? null,
      }));

    const baseSections = serverPreview?.sections || {};
    const draftSections: PublicProfileResponse['sections'] = {};
    if (sections.favorites) {
      if (pinnedShowcase.length > 0) draftSections.pinned_showcase = pinnedShowcase;
      draftSections.favorites =
        baseSections.favorites && baseSections.favorites.length > 0
          ? baseSections.favorites
          : libraryItems
              .filter((a) => a.tier === 'S' || Number(a.weighted_score ?? a.personal_rating ?? 0) >= 8.5)
              .slice(0, 6)
              .map((a) => ({
                id: a.id,
                title: a.title,
                poster_url: a.poster_url,
                tier: a.tier,
                rating: a.weighted_score ?? a.personal_rating ?? null,
              }));
    }
    if (sections.tiers) {
      if (baseSections.tiers) {
        draftSections.tiers = baseSections.tiers;
      } else {
        const grouped: Record<string, PublicProfileAnimeItem[]> = { S: [], 'A+': [], A: [] };
        for (const a of libraryItems) {
          if (a.tier && grouped[a.tier]) {
            grouped[a.tier].push({ id: a.id, title: a.title, poster_url: a.poster_url, tier: a.tier });
          }
        }
        draftSections.tiers = grouped;
      }
    }
    if (sections.watchlist) {
      draftSections.watchlist =
        baseSections.watchlist ||
        libraryItems
          .filter((a) => a.watch_status === 'watching' || a.watch_status === 'wishlist')
          .slice(0, 12)
          .map((a) => ({ id: a.id, title: a.title, poster_url: a.poster_url, watch_status: a.watch_status }));
    }
    const completed = libraryItems.filter((a) => a.watch_status === 'completed').length;
    const eps = libraryItems.reduce((acc, a) => acc + Number(a.episodes_watched || 0), 0);
    const rated = libraryItems
      .map((a) => Number(a.weighted_score ?? a.personal_rating ?? 0))
      .filter((n) => n > 0);
    const avg = rated.length ? Number((rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1)) : null;

    if (sections.stats) {
      draftSections.stats = baseSections.stats || {
        overview: {
          totalAnime: libraryItems.length,
          completedCount: completed,
          episodesWatched: eps,
          estimatedHours: Math.round((eps * 24) / 60),
          averageRating: avg,
        },
        topGenres: [],
        streaks: { currentStreakDays: 0, longestStreakDays: 0, activeDaysTotal: 0 },
      };
    }
    if (sections.goals && baseSections.goals) {
      draftSections.goals = baseSections.goals;
    }

    return {
      profile: {
        id: user.id,
        username: username.trim() || user.username,
        display_name: displayName.trim() || user.display_name,
        bio,
        avatar_url: user.avatar_url || null,
        profile_visibility: visibility,
        profile_theme: user.profile_theme || 'midnight',
        accent_color: accentColor,
        tagline,
        status_badge: statusBadge,
        watching_mood: watchingMood,
        favorite_character: favoriteCharacter,
        favorite_studio: favoriteStudio,
        favorite_quote: favoriteQuote,
        avatar_frame: avatarFrame,
        location,
        banner_style: bannerStyle,
        banner_anime_id: bannerAnimeId,
        banner_url: bannerAnime
          ? bannerAnime.banner_url || bannerAnime.poster_url || null
          : serverPreview?.profile.banner_url || null,
        favorite_genres: favoriteGenres,
        social_links: { anilist: anilistHandle, mal: malHandle, website: websiteUrl },
        created_at: user.created_at,
      },
      is_self: true,
      preview_mode: mode,
      would_be_visible_to_viewer: wouldBeVisible,
      blocked_reason: blockedReason,
      share_path: `/?profile=${encodeURIComponent(username.trim() || user.username)}`,
      relationship: 'self',
      enabled_sections: sections,
      sections: draftSections,
      taste_compatibility: null,
    };
  }, [
    viewMode,
    bannerStyle,
    bannerAnimeId,
    animeById,
    visibility,
    pinnedAnimeIds,
    serverPreview,
    sections,
    libraryItems,
    user,
    username,
    displayName,
    bio,
    accentColor,
    tagline,
    statusBadge,
    watchingMood,
    favoriteCharacter,
    favoriteStudio,
    favoriteQuote,
    avatarFrame,
    location,
    favoriteGenres,
    anilistHandle,
    malHandle,
    websiteUrl,
  ]);

  // For PNG export, ALWAYS populate stats + showcase even if user hasn't toggled public sharing on yet!
  const exportCardData = useMemo<PublicProfileResponse>(() => {
    const completed = libraryItems.filter((a) => a.watch_status === 'completed').length;
    const eps = libraryItems.reduce((acc, a) => acc + Number(a.episodes_watched || 0), 0);
    const rated = libraryItems
      .map((a) => Number(a.weighted_score ?? a.personal_rating ?? 0))
      .filter((n) => n > 0);
    const avg = rated.length ? Number((rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1)) : null;

    const fallbackShowcase: PublicProfileAnimeItem[] =
      pinnedAnimeIds.length > 0
        ? pinnedAnimeIds
            .map((id) => animeById.get(id))
            .filter((a): a is ScoredAnime => Boolean(a))
            .map((a) => ({
              id: a.id,
              title: a.title,
              poster_url: a.poster_url,
              tier: a.tier,
              rating: a.weighted_score ?? a.personal_rating ?? null,
            }))
        : libraryItems
            .filter((a) => a.tier === 'S' || a.tier === 'A+' || Number(a.weighted_score ?? a.personal_rating ?? 0) >= 8)
            .slice(0, 6)
            .map((a) => ({
              id: a.id,
              title: a.title,
              poster_url: a.poster_url,
              tier: a.tier,
              rating: a.weighted_score ?? a.personal_rating ?? null,
            }));

    return {
      ...livePreviewData,
      sections: {
        ...livePreviewData.sections,
        stats: livePreviewData.sections.stats || {
          overview: {
            totalAnime: libraryItems.length,
            completedCount: completed,
            episodesWatched: eps,
            estimatedHours: Math.round((eps * 24) / 60),
            averageRating: avg,
          },
          topGenres: [],
          streaks: { currentStreakDays: 0, longestStreakDays: 0, activeDaysTotal: 0 },
        },
        pinned_showcase:
          livePreviewData.sections.pinned_showcase?.length
            ? livePreviewData.sections.pinned_showcase
            : fallbackShowcase,
      },
    };
  }, [livePreviewData, libraryItems, pinnedAnimeIds, animeById]);

  async function handleSaveAll(overrideVis?: 'private' | 'friends' | 'public') {
    setSaving(true);
    setBanner(null);
    const nextVis = overrideVis ?? visibility;
    try {
      const [profRes, socialRes] = await Promise.all([
        api.updateProfile({
          display_name: displayName,
          username,
          bio,
          accent_color: accentColor,
          profile_meta: {
            tagline,
            status_badge: statusBadge,
            watching_mood: watchingMood,
            favorite_character: favoriteCharacter,
            favorite_studio: favoriteStudio,
            favorite_quote: favoriteQuote,
            avatar_frame: avatarFrame,
            location,
            banner_style: bannerStyle,
            banner_anime_id: bannerStyle === 'anime' ? bannerAnimeId : null,
            favorite_genres: favoriteGenres,
            pinned_anime_ids: pinnedAnimeIds,
            social_links: {
              anilist: anilistHandle,
              mal: malHandle,
              website: websiteUrl,
            },
          },
        }),
        api.updateSocialSettings({
          profile_visibility: nextVis,
          public_sections: sections,
        }),
      ]);
      const mergedUser: AuthUser = {
        ...profRes.profile,
        profile_visibility: socialRes.profile_visibility,
        public_sections: socialRes.public_sections,
      };
      onUserUpdated(mergedUser);
      setVisibility(socialRes.profile_visibility);
      setSections(socialRes.public_sections);
      setBanner({ ok: true, text: 'Profile & sharing preferences saved.' });
      if (viewMode !== 'edit') {
        await fetchPreview(viewMode === 'preview_public' ? 'public' : 'friend');
      }
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Failed to save profile changes' });
    } finally {
      setSaving(false);
    }
  }

  async function processAndUploadAvatar(rawFile: File) {
    setProcessingPhoto(true);
    setSaving(true);
    setBanner(null);
    setPhotoReport(null);
    try {
      const processed = await checkAndOptimizeAvatar(rawFile);
      setPhotoReport(processed.report);
      URL.revokeObjectURL(processed.previewUrl);
      const res = await api.uploadAvatar(processed.file);
      onUserUpdated(res.profile);
      setBanner({
        ok: true,
        text: processed.report.wasConverted
          ? `Photo checked, square-cropped & converted to ${processed.report.outputLabel} (${formatBytes(processed.report.originalSizeBytes)} → ${formatBytes(processed.report.finalSizeBytes)}, saved ${processed.report.savedPct}%).`
          : `Profile picture uploaded (${formatBytes(processed.report.finalSizeBytes)}).`,
      });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Avatar upload failed' });
    } finally {
      setProcessingPhoto(false);
      setSaving(false);
    }
  }

  async function handleAvatarInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processAndUploadAvatar(file);
  }

  async function handleAvatarDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragHover(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processAndUploadAvatar(file);
  }

  async function handleAvatarDelete() {
    setSaving(true);
    setBanner(null);
    setPhotoReport(null);
    try {
      const res = await api.deleteAvatar();
      onUserUpdated(res.profile);
      setBanner({ ok: true, text: 'Profile picture removed.' });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not remove avatar' });
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyShareLink() {
    const link = `${window.location.origin}/?profile=${encodeURIComponent(user.username)}`;
    const ok = await copyToClipboard(link);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } else {
      setBanner({ ok: true, text: `Share link: ${link}` });
    }
  }

  function toggleGenre(genre: string) {
    setFavoriteGenres((prev) => {
      if (prev.includes(genre)) return prev.filter((g) => g !== genre);
      if (prev.length >= 6) return prev;
      return [...prev, genre];
    });
  }

  function addPinnedAnime(val: string) {
    const id = Number(val);
    if (!id) return;
    setPinnedAnimeIds((prev) => {
      if (prev.includes(id) || prev.length >= 6) return prev;
      return [...prev, id];
    });
    if (!sections.favorites) {
      setSections((s) => ({ ...s, favorites: true }));
    }
  }

  function movePinnedAnime(index: number, delta: -1 | 1) {
    setPinnedAnimeIds((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  }

  return (
    <div className="min-w-0 space-y-5">
      {!compactHeader && (
        <SettingsPageHeader
          title="Profile Studio & Friend Preview"
          description="Design your anime card, preview how friends see it, share your link, or export a 2x Retina PNG image."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setExportPngOpen(true)}
                className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-violet-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                Export PNG
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-xs font-semibold text-slate-100 ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.13]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? 'Link Copied!' : 'Copy Link'}
              </button>
              <SettingsSaveButton saving={saving} label="Save Profile" onClick={() => handleSaveAll()} />
            </div>
          }
        />
      )}

      {/* Mode Switcher Bar: Edit | Preview as Friend | Public Link View */}
      <div className="ac-surface-card flex flex-wrap items-center justify-between gap-3 rounded-3xl p-2.5">
        <div
          role="tablist"
          aria-label="Profile studio mode"
          className="grid w-full grid-cols-3 gap-1 sm:inline-flex sm:w-auto"
        >
          {(
            [
              { id: 'edit' as const, label: 'Edit Profile', shortLabel: 'Edit', icon: Pencil },
              { id: 'preview_friend' as const, label: 'Preview as Friend', shortLabel: 'Friend View', icon: Eye },
              { id: 'preview_public' as const, label: 'Public Link View', shortLabel: 'Public View', icon: Globe },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            const active = viewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(m.id)}
                className={`ac-press inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors sm:px-4 ${
                  active ? 'bg-white text-[#060711] shadow-sm' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                <span className="truncate sm:hidden">{m.shortLabel}</span>
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 px-1 sm:w-auto sm:justify-end">
          {compactHeader && (
            <>
              <button
                type="button"
                onClick={() => setExportPngOpen(true)}
                className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 text-xs font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-violet-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                Export PNG
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 text-xs font-semibold text-slate-100 ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.13]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? 'Copied!' : 'Copy Link'}
              </button>
              <SettingsSaveButton saving={saving} label="Save" onClick={() => handleSaveAll()} />
            </>
          )}
          {!compactHeader && (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/[0.06] px-3 py-1 font-mono text-[11px] font-semibold text-slate-300 tabular-nums">
                Profile {completionPct}% complete
              </span>
              {hasUnsavedDraft && (
                <span className="rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-200 ring-1 ring-inset ring-amber-400/30">
                  Unsaved changes
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <SettingsBanner status={banner} />

      {/* ==================== PREVIEW MODE (FRIEND OR PUBLIC LINK) ==================== */}
      {viewMode !== 'edit' ? (
        <div className="space-y-4">
          {loadingPreview && !serverPreview ? (
            <div className="ac-skeleton h-72 rounded-[30px]" />
          ) : (
            <PublicProfileView
              data={livePreviewData}
              hasUnsavedDraft={hasUnsavedDraft}
              onExportPng={() => setExportPngOpen(true)}
              onQuickVisibilityChange={(nextVis) => {
                setVisibility(nextVis);
                handleSaveAll(nextVis);
              }}
            />
          )}

          {/* Shareable Link & Export Bar right under Preview */}
          <div className="ac-surface-card flex flex-wrap items-center justify-between gap-3 rounded-3xl px-4 py-3.5 text-xs">
            <div className="min-w-0 flex-1">
              <p className="font-bold text-white">Your Shareable Profile Link</p>
              <p className="mt-0.5 truncate font-mono text-[11px] text-violet-300">
                {typeof window !== 'undefined'
                  ? `${window.location.origin}/?profile=${encodeURIComponent(user.username)}`
                  : `/?profile=${user.username}`}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {hasUnsavedDraft && (
                <SettingsSaveButton saving={saving} label="Save & Publish" onClick={() => handleSaveAll()} />
              )}
              <button
                type="button"
                onClick={() => setExportPngOpen(true)}
                className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-violet-500/20 px-4 text-xs font-bold text-violet-100 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30"
              >
                <Download className="h-3.5 w-3.5" />
                Export Image
              </button>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedLink ? 'Copied!' : 'Copy Link'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ==================== EDIT MODE ==================== */
        <div className="space-y-5">
          {/* 1. Smart Photo Checker/Converter + Avatar Frame + Banner */}
          <SettingsSection
            title="Profile Picture, Auto-Converter & Banner"
            description="Drop or choose any photo up to 25 MB (PNG, JPEG, WebP, GIF, AVIF) — Moonlit automatically checks, center-crops, resizes, and optimizes it cleanly under 2 MB."
            icon={ImageIcon}
          >
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragHover(true);
              }}
              onDragLeave={() => setDragHover(false)}
              onDrop={handleAvatarDrop}
              className={`flex flex-wrap items-center gap-5 rounded-3xl border border-dashed p-4 transition-colors ${
                dragHover
                  ? 'border-violet-400 bg-violet-500/[0.12]'
                  : 'border-white/[0.12] bg-white/[0.02]'
              }`}
            >
              <div className="relative shrink-0">
                <UserAvatar user={user} size="xl" />
                {processingPhoto && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/70">
                    <Loader2 className="h-5 w-5 animate-spin text-violet-300" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="ac-press inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200">
                    {processingPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    {processingPhoto
                      ? 'Checking & Optimizing…'
                      : user.has_avatar
                      ? 'Replace Photo'
                      : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp"
                      className="hidden"
                      onChange={handleAvatarInput}
                      disabled={saving}
                    />
                  </label>
                  {user.has_avatar && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleAvatarDelete}
                      className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-rose-500/15 px-4 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>

                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Upload className="h-3 w-3 shrink-0 text-violet-400" />
                  Auto-converts large phone photos (up to 25 MB) into crisp 640×640 WebP/JPEG · animated GIFs under 1.8 MB preserved.
                </p>

                {photoReport && (
                  <div className="inline-flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      {formatBytes(photoReport.originalSizeBytes)} ({photoReport.originalWidth}×{photoReport.originalHeight})
                      {' → '}
                      <strong>
                        {formatBytes(photoReport.finalSizeBytes)} {photoReport.outputLabel} ({photoReport.finalWidth}×{photoReport.finalHeight})
                      </strong>
                      {photoReport.savedPct > 0 ? ` · ${photoReport.savedPct}% smaller` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Avatar Frame Picker */}
            <div className="space-y-2 border-t border-white/[0.07] pt-4">
              <label className="block text-xs font-semibold text-slate-200">Avatar Frame Style</label>
              <div className="flex flex-wrap gap-2">
                {FRAME_PRESETS.map((f) => {
                  const active = avatarFrame === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAvatarFrame(f.id)}
                      className={`ac-press inline-flex min-h-[38px] items-center gap-2 rounded-full px-3.5 text-xs font-semibold ring-1 ring-inset transition-colors ${
                        active
                          ? 'bg-white text-[#060711] ring-white'
                          : 'bg-white/[0.05] text-slate-300 ring-white/[0.10] hover:bg-white/[0.10]'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-full bg-[#13172C] ${f.previewCls}`} />
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Banner Style Picker */}
            <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
              <label className="block text-xs font-semibold text-slate-200">Banner Style</label>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {(Object.keys(BANNER_PRESETS) as ProfileBannerStyle[]).map((styleKey) => {
                  const p = BANNER_PRESETS[styleKey];
                  const active = bannerStyle === styleKey;
                  return (
                    <button
                      key={styleKey}
                      type="button"
                      onClick={() => setBannerStyle(styleKey)}
                      className={`ac-press group relative overflow-hidden rounded-2xl border p-3 text-left transition-all ${
                        active
                          ? 'border-violet-400 ring-2 ring-violet-400/35'
                          : 'border-white/[0.09] hover:border-white/25'
                      }`}
                    >
                      <div className="mb-2 h-11 w-full rounded-xl" style={{ background: p.gradient }} />
                      <span className="text-xs font-semibold text-white">{p.label}</span>
                    </button>
                  );
                })}
              </div>

              {bannerStyle === 'anime' && (
                <div className="pt-1">
                  <SettingsField
                    label="Choose Banner Anime"
                    hint="Uses that anime's high-resolution banner or poster on your profile header and PNG card."
                  >
                    <MoonlitSelect
                      value={bannerAnimeId ? String(bannerAnimeId) : ''}
                      onChange={(v) => setBannerAnimeId(v ? Number(v) : null)}
                      ariaLabel="Select anime for profile banner"
                      searchable
                      clearable
                      placeholder="Pick an anime from your library…"
                      searchPlaceholder="Search your library…"
                      options={animePickerOptions}
                    />
                  </SettingsField>
                </div>
              )}
            </div>

            {/* Accent Color Picker */}
            <div className="space-y-2 border-t border-white/[0.07] pt-4">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Palette className="h-3.5 w-3.5 text-violet-400" />
                Profile Accent Color
              </label>
              <div className="flex flex-wrap gap-2">
                {ACCENT_CHOICES.map((c) => {
                  const active = accentColor === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setAccentColor(c.id)}
                      className={`ac-press inline-flex min-h-[36px] items-center gap-2 rounded-full px-3.5 text-xs font-semibold ring-1 ring-inset ${
                        active
                          ? 'bg-white text-[#060711] ring-white'
                          : 'bg-white/[0.05] text-slate-300 ring-white/[0.10] hover:bg-white/[0.10]'
                      }`}
                    >
                      <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} />
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </SettingsSection>

          {/* 2. Identity, Tagline, Custom Badge, Watching Mood & Bio */}
          <SettingsSection title="Identity, Mood & Bio" icon={User}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SettingsField label="Display Name">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={48}
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Username" hint="3–32 characters (letters, numbers, ., _, -).">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  maxLength={32}
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Tagline / Headline" hint={`${tagline.length}/100 characters`}>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  maxLength={100}
                  placeholder="e.g., Currently binging slow-burn romance & sci-fi"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Location / Setup" hint="Optional (e.g., Tokyo, Home Cinema)">
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  maxLength={60}
                  placeholder="Optional location or timezone label"
                  className={INPUT_CLS}
                />
              </SettingsField>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SettingsField label="Custom Title Badge" hint="Appears beside your display name (max 36 chars).">
                <input
                  type="text"
                  value={statusBadge}
                  onChange={(e) => setStatusBadge(e.target.value)}
                  maxLength={36}
                  placeholder="e.g., Seasonal Watcher"
                  className={INPUT_CLS}
                />
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {BADGE_PRESETS.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setStatusBadge(b)}
                      className={`ac-press rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        statusBadge === b
                          ? 'bg-violet-500/25 text-violet-100 ring-1 ring-inset ring-violet-400/45'
                          : 'bg-white/[0.05] text-slate-400 hover:bg-white/[0.10] hover:text-white'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </SettingsField>

              <SettingsField label="Current Watching Mood" hint="Quick status pill shown on your profile.">
                <input
                  type="text"
                  value={watchingMood}
                  onChange={(e) => setWatchingMood(e.target.value)}
                  maxLength={40}
                  placeholder="e.g., Cozy Mode"
                  className={INPUT_CLS}
                />
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {MOOD_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setWatchingMood(m)}
                      className={`ac-press rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        watchingMood === m
                          ? 'bg-sky-500/25 text-sky-100 ring-1 ring-inset ring-sky-400/45'
                          : 'bg-white/[0.05] text-slate-400 hover:bg-white/[0.10] hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </SettingsField>
            </div>

            <SettingsField label="Biography" hint={`${bio.length}/400 characters`}>
              <textarea
                rows={3}
                maxLength={400}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Share your anime taste, favorite studios, or what makes a 10/10 show for you..."
                className={TEXTAREA_CLS}
              />
            </SettingsField>
          </SettingsSection>

          {/* 3. Anime Spotlights: Favorite Character, Favorite Studio & Signature Quote */}
          <SettingsSection
            title="Anime Spotlights & Quote"
            description="Personal touches displayed on your profile card and exported PNG."
            icon={Film}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SettingsField label="Favorite Character">
                <input
                  type="text"
                  value={favoriteCharacter}
                  onChange={(e) => setFavoriteCharacter(e.target.value)}
                  maxLength={64}
                  placeholder="e.g., Maomao, Frieren, Violet Evergarden"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Favorite Studio">
                <input
                  type="text"
                  value={favoriteStudio}
                  onChange={(e) => setFavoriteStudio(e.target.value)}
                  maxLength={64}
                  placeholder="e.g., Kyoto Animation, Madhouse, Science SARU"
                  className={INPUT_CLS}
                />
              </SettingsField>
            </div>
            <SettingsField
              label="Signature Anime Quote"
              hint={`${favoriteQuote.length}/160 characters`}
            >
              <div className="relative">
                <Quote className="pointer-events-none absolute left-3.5 top-3 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={favoriteQuote}
                  onChange={(e) => setFavoriteQuote(e.target.value)}
                  maxLength={160}
                  placeholder="A favorite line from an anime that stuck with you…"
                  className={`${INPUT_CLS} pl-9`}
                />
              </div>
            </SettingsField>
          </SettingsSection>

          {/* 4. Pinned Showcase Anime (with Reordering!) & Favorite Genres */}
          <SettingsSection
            title="Pinned Showcase & Favorite Genres"
            description="Spotlight up to 6 anime posters in your exact order and pick up to 6 signature genres."
            icon={Pin}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Pinned Showcase Anime</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {pinnedAnimeIds.length}/6 pinned
                </span>
              </div>

              {pinnedAnimeIds.length < 6 && (
                <MoonlitSelect
                  value=""
                  onChange={addPinnedAnime}
                  ariaLabel="Pin an anime to your profile showcase"
                  searchable
                  placeholder="Add an anime to your showcase…"
                  searchPlaceholder="Search your library…"
                  options={animePickerOptions.filter((o) => !pinnedAnimeIds.includes(Number(o.value)))}
                />
              )}

              {pinnedAnimeIds.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2 lg:grid-cols-3">
                  {pinnedAnimeIds.map((id, idx) => {
                    const a = animeById.get(id);
                    if (!a) return null;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono text-[10px] font-bold text-slate-500">#{idx + 1}</span>
                          {a.poster_url && (
                            <img src={a.poster_url} alt="" className="h-10 w-7 shrink-0 rounded-lg object-cover" />
                          )}
                          <span className="truncate text-xs font-medium text-white">{a.title}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => movePinnedAnime(idx, -1)}
                            aria-label={`Move ${a.title} earlier`}
                            className="ac-press flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pinnedAnimeIds.length - 1}
                            onClick={() => movePinnedAnime(idx, 1)}
                            aria-label={`Move ${a.title} later`}
                            className="ac-press flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-25"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPinnedAnimeIds((prev) => prev.filter((x) => x !== id))}
                            aria-label={`Unpin ${a.title}`}
                            className="ac-press flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-rose-500/20 hover:text-rose-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  No custom pins yet — Moonlit automatically showcases your S-Tier &amp; top-rated anime when Favorites sharing is enabled.
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-white/[0.07] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Favorite Genres</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {favoriteGenres.length}/6 selected
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {GENRE_SUGGESTIONS.map((g) => {
                  const active = favoriteGenres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleGenre(g)}
                      className={`ac-press rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-violet-500 text-white shadow-sm'
                          : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.11] hover:text-white'
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          </SettingsSection>

          {/* 5. External Profile Links */}
          <SettingsSection
            title="External Links"
            description="Optional AniList, MyAnimeList, or personal website badges shown on your profile."
            icon={Link2}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SettingsField label="AniList Username">
                <input
                  type="text"
                  value={anilistHandle}
                  onChange={(e) => setAnilistHandle(e.target.value)}
                  maxLength={40}
                  placeholder="username"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="MyAnimeList Username">
                <input
                  type="text"
                  value={malHandle}
                  onChange={(e) => setMalHandle(e.target.value)}
                  maxLength={40}
                  placeholder="username"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Website URL">
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  maxLength={160}
                  placeholder="https://example.com"
                  className={INPUT_CLS}
                />
              </SettingsField>
            </div>
          </SettingsSection>

          {/* 6. Sharing Visibility & Sections */}
          <SettingsSection
            title="Friend Sharing & Visibility"
            description="Control who can open your profile link and which sections they see. Personal notes and credentials are never shared."
            icon={Sparkles}
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {(
                [
                  { id: 'private' as const, label: 'Private', desc: 'Only you can view your profile.', icon: Lock },
                  { id: 'friends' as const, label: 'Friends Only', desc: 'Accepted friends see enabled sections.', icon: UserCheck },
                  { id: 'public' as const, label: 'Public Link', desc: 'Signed-in members with your link can view.', icon: Globe },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibility(opt.id)}
                    className={`ac-press flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-violet-400/60 bg-violet-500/15 text-white'
                        : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-violet-300' : 'text-slate-400'}`} />
                    <div className="text-xs font-bold text-white">{opt.label}</div>
                    <p className="text-[11px] text-slate-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="divide-y divide-white/[0.06] border-t border-white/[0.07] pt-3">
              {(
                [
                  ['favorites', 'Pinned Showcase & Top Favorites'],
                  ['tiers', 'Tier List Board Highlights'],
                  ['stats', 'Viewing Statistics & Watch Time'],
                  ['watchlist', 'Currently Watching & Planned List'],
                  ['goals', 'Annual Completion Goals'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 py-2 text-xs text-slate-200"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(sections[key])}
                    onChange={(e) => setSections((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="h-4 w-4 accent-violet-500"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('preview_friend')}
                  className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-xs font-bold text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-white/[0.13]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview as Friend
                </button>
                <button
                  type="button"
                  onClick={() => setExportPngOpen(true)}
                  className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-xs font-bold text-slate-200 ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.13]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Profile PNG
                </button>
              </div>
              <SettingsSaveButton saving={saving} label="Save Profile" onClick={() => handleSaveAll()} />
            </div>
          </SettingsSection>
        </div>
      )}

      {/* 2x Retina PNG Profile Card Exporter */}
      <ProfileExportModal
        open={exportPngOpen}
        data={exportCardData}
        onClose={() => setExportPngOpen(false)}
      />
    </div>
  );
}
