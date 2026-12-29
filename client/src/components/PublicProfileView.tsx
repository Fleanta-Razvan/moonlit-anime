import React from 'react';
import {
  MapPin,
  Sparkles,
  Lock,
  Globe,
  UserCheck,
  ExternalLink,
  Trophy,
  Star,
  Clock,
  Bookmark,
  Target,
  AlertTriangle,
  Eye,
  Heart,
  Quote,
  Film,
  UserRound,
  Image as ImageIcon,
} from 'lucide-react';
import type { AvatarFrameStyle, ProfileBannerStyle, PublicProfileAnimeItem, PublicProfileResponse } from '../types';
import { UserAvatar } from './settings/SettingsPrimitives';

export const BANNER_PRESETS: Record<
  ProfileBannerStyle,
  { label: string; gradient: string; accentRing: string }
> = {
  nebula: {
    label: 'Moonlit Nebula',
    gradient:
      'radial-gradient(ellipse 85% 90% at 15% 15%, rgba(139,92,246,0.55), transparent 60%), radial-gradient(ellipse 75% 80% at 88% 20%, rgba(56,189,248,0.35), transparent 62%), linear-gradient(135deg, #0D1027 0%, #171336 55%, #090B18 100%)',
    accentRing: 'ring-violet-400/50',
  },
  sunset: {
    label: 'Twilight Sunset',
    gradient:
      'radial-gradient(ellipse 80% 90% at 20% 25%, rgba(244,63,94,0.5), transparent 60%), radial-gradient(ellipse 70% 80% at 82% 20%, rgba(245,158,11,0.42), transparent 62%), linear-gradient(135deg, #1F0F24 0%, #2B1330 55%, #0B0D1C 100%)',
    accentRing: 'ring-rose-400/50',
  },
  cyber: {
    label: 'Neon Horizon',
    gradient:
      'radial-gradient(ellipse 80% 85% at 18% 20%, rgba(14,165,233,0.55), transparent 60%), radial-gradient(ellipse 75% 80% at 85% 25%, rgba(168,85,247,0.45), transparent 62%), linear-gradient(135deg, #071929 0%, #11163A 55%, #070B16 100%)',
    accentRing: 'ring-sky-400/50',
  },
  sakura: {
    label: 'Sakura Night',
    gradient:
      'radial-gradient(ellipse 80% 85% at 25% 20%, rgba(236,72,153,0.48), transparent 60%), radial-gradient(ellipse 75% 80% at 80% 30%, rgba(192,132,252,0.42), transparent 62%), linear-gradient(135deg, #1E0E24 0%, #261433 55%, #0B0D1C 100%)',
    accentRing: 'ring-pink-400/50',
  },
  emerald: {
    label: 'Emerald Aurora',
    gradient:
      'radial-gradient(ellipse 80% 85% at 22% 20%, rgba(16,185,129,0.5), transparent 60%), radial-gradient(ellipse 75% 80% at 82% 25%, rgba(56,189,248,0.35), transparent 62%), linear-gradient(135deg, #061D1C 0%, #0D232E 55%, #070C14 100%)',
    accentRing: 'ring-emerald-400/50',
  },
  anime: {
    label: 'Anime Artwork',
    gradient:
      'radial-gradient(ellipse 85% 90% at 20% 20%, rgba(139,92,246,0.42), transparent 60%), linear-gradient(135deg, #0D1027 0%, #090B18 100%)',
    accentRing: 'ring-violet-400/50',
  },
};

const ACCENT_PILL_MAP: Record<string, string> = {
  violet: 'bg-violet-500/[0.22] text-violet-200 ring-violet-400/35',
  sky: 'bg-sky-500/[0.22] text-sky-200 ring-sky-400/35',
  emerald: 'bg-emerald-500/[0.22] text-emerald-200 ring-emerald-400/35',
  rose: 'bg-rose-500/[0.22] text-rose-200 ring-rose-400/35',
  amber: 'bg-amber-500/[0.22] text-amber-200 ring-amber-400/35',
  crimson: 'bg-red-500/[0.22] text-red-200 ring-red-400/35',
  indigo: 'bg-indigo-500/[0.22] text-indigo-200 ring-indigo-400/35',
};

const AVATAR_FRAME_CLASSES: Record<AvatarFrameStyle, string> = {
  ring: 'ring-[3px] ring-violet-400/75 shadow-lg',
  glow: 'ring-[3px] ring-violet-400 shadow-[0_0_28px_rgba(139,92,246,0.65)]',
  gold: 'ring-[3px] ring-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.45)]',
  prism: 'bg-gradient-to-tr from-sky-400 via-violet-500 to-rose-400 p-[3px] shadow-xl',
  minimal: 'ring-2 ring-white/20 shadow-md',
};

const TIER_COLORS: Record<string, string> = {
  S: 'bg-amber-400 text-[#07090D]',
  'A+': 'bg-emerald-400 text-[#07090D]',
  A: 'bg-sky-400 text-[#07090D]',
  B: 'bg-orange-400 text-[#07090D]',
  C: 'bg-slate-400 text-[#07090D]',
};

function MiniPosterCard({ item }: { item: PublicProfileAnimeItem }) {
  return (
    <div className="group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03]">
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0A0D1C]">
        {item.poster_url ? (
          <img
            src={item.poster_url}
            alt={item.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] font-medium text-slate-400">
            {item.title}
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/45 to-transparent px-2 pb-2 pt-7">
          <p className="line-clamp-2 text-[11px] font-bold leading-tight text-white">{item.title}</p>
        </div>
        {item.tier && (
          <span
            className={`absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold shadow-sm ${
              TIER_COLORS[item.tier] || 'bg-white/90 text-[#07090D]'
            }`}
          >
            {item.tier}
          </span>
        )}
        {item.rating !== null && item.rating !== undefined && (
          <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums backdrop-blur-sm">
            ★ {Number(item.rating).toFixed(1)}
          </span>
        )}
      </div>
    </div>
  );
}

interface Props {
  data: PublicProfileResponse;
  hasUnsavedDraft?: boolean;
  onQuickVisibilityChange?: (vis: 'friends' | 'public') => void;
  onExportPng?: () => void;
}

export function PublicProfileView({
  data,
  hasUnsavedDraft = false,
  onQuickVisibilityChange,
  onExportPng,
}: Props) {
  const { profile, sections, taste_compatibility, preview_mode, would_be_visible_to_viewer, blocked_reason } = data;
  const bannerStyle: ProfileBannerStyle = profile.banner_style || 'nebula';
  const avatarFrame: AvatarFrameStyle = profile.avatar_frame || 'ring';
  const preset = BANNER_PRESETS[bannerStyle] || BANNER_PRESETS.nebula;
  const accentPill = ACCENT_PILL_MAP[profile.accent_color || 'violet'] || ACCENT_PILL_MAP.violet;

  const visBadge =
    profile.profile_visibility === 'public'
      ? { label: 'Public Profile', icon: Globe, cls: 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/35' }
      : profile.profile_visibility === 'friends'
      ? { label: 'Friends Only', icon: UserCheck, cls: 'bg-sky-500/20 text-sky-200 ring-sky-400/35' }
      : { label: 'Private', icon: Lock, cls: 'bg-white/[0.12] text-slate-200 ring-white/20' };
  const VisIcon = visBadge.icon;

  const showcaseItems =
    sections.pinned_showcase && sections.pinned_showcase.length > 0
      ? sections.pinned_showcase
      : sections.favorites?.slice(0, 6) || [];

  const tierEntries = sections.tiers
    ? (['S', 'A+', 'A'] as const).filter((k) => (sections.tiers?.[k]?.length || 0) > 0)
    : [];

  const hasAnySharedSection =
    Boolean(sections.stats) ||
    showcaseItems.length > 0 ||
    tierEntries.length > 0 ||
    Boolean(sections.watchlist && sections.watchlist.length > 0) ||
    Boolean(sections.goals && sections.goals.length > 0);

  const memberSince = profile.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    : null;

  return (
    <div className="min-w-0 space-y-4">
      {/* Live Preview Context Banner */}
      {preview_mode && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-3xl border px-4 py-3 text-xs ${
            would_be_visible_to_viewer === false
              ? 'border-amber-400/35 bg-amber-500/[0.12] text-amber-100'
              : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
          }`}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            {would_be_visible_to_viewer === false ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            ) : (
              <Eye className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            )}
            <div className="min-w-0">
              <p className="font-bold">
                {preview_mode === 'friend' ? 'Viewing as an Accepted Friend' : 'Viewing as a Public Link Visitor'}
                {hasUnsavedDraft ? ' · Unsaved draft changes' : ''}
              </p>
              <p className="mt-0.5 text-[11px] opacity-90">
                {blocked_reason ||
                  (preview_mode === 'friend'
                    ? 'Friends can open your profile link and see every section shown below (private notes are always hidden).'
                    : 'Signed-in visitors with your profile link can see every section shown below.')}
              </p>
            </div>
          </div>
          {would_be_visible_to_viewer === false && onQuickVisibilityChange && (
            <button
              type="button"
              onClick={() => onQuickVisibilityChange(preview_mode === 'public' ? 'public' : 'friends')}
              className="ac-press shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-[#060711] hover:bg-slate-200"
            >
              Switch to {preview_mode === 'public' ? 'Public' : 'Friends'}
            </button>
          )}
        </div>
      )}

      {/* Profile Showcase Card */}
      <article className="ac-surface-card min-w-0 overflow-hidden rounded-[30px] shadow-floating">
        {/* Atmospheric Banner Header (explicit z-0 so overlapping avatar always paints cleanly ABOVE it!) */}
        <div
          className="ac-hero-dark relative z-0 h-32 w-full overflow-hidden sm:h-40"
          style={{ background: preset.gradient }}
        >
          {bannerStyle === 'anime' && profile.banner_url && (
            <img
              src={profile.banner_url}
              alt=""
              className="h-full w-full object-cover object-center opacity-70"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[rgb(var(--bg-surface-rgb))] via-black/25 to-black/15" />
          <div className="absolute right-4 top-4 flex flex-wrap items-center gap-1.5">
            {onExportPng && (
              <button
                type="button"
                onClick={onExportPng}
                className="ac-press inline-flex items-center gap-1 rounded-full bg-black/55 px-3 py-1 text-[10px] font-bold text-white ring-1 ring-inset ring-white/25 backdrop-blur-md hover:bg-black/75"
              >
                <ImageIcon className="h-3 w-3" />
                Export PNG
              </button>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[10px] font-bold ring-1 ring-inset backdrop-blur-md ${visBadge.cls}`}
            >
              <VisIcon className="h-3 w-3" />
              {visBadge.label}
            </span>
          </div>
        </div>

        {/* Identity Row (explicit relative z-10 + avatar z-20 — ZERO overlap under banner!) */}
        <div className="relative z-10 space-y-5 px-4 pb-6 sm:px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="flex min-w-0 flex-col items-start gap-3 sm:flex-row sm:items-end sm:gap-4">
              <div className="relative z-20 -mt-12 shrink-0 rounded-full bg-[rgb(var(--bg-surface-rgb))] p-1.5 sm:-mt-14">
                <div className={`rounded-full ${AVATAR_FRAME_CLASSES[avatarFrame] || AVATAR_FRAME_CLASSES.ring}`}>
                  <div className="rounded-full bg-[rgb(var(--bg-surface-rgb))] p-[2px]">
                    <UserAvatar user={profile} size="xl" />
                  </div>
                </div>
              </div>

              <div className="min-w-0 pt-0.5 sm:pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate font-display text-xl font-extrabold text-white sm:text-2xl">
                    {profile.display_name}
                  </h2>
                  {profile.status_badge && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${accentPill}`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {profile.status_badge}
                    </span>
                  )}
                  {profile.watching_mood && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.12]">
                      {profile.watching_mood}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400">
                  <span>@{profile.username}</span>
                  {profile.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-slate-500" />
                      {profile.location}
                    </span>
                  )}
                  {memberSince && <span>Joined {memberSince}</span>}
                </div>
              </div>
            </div>

            {/* Live Taste Compatibility Badge (or Friend Preview Indicator) */}
            {taste_compatibility ? (
              <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-violet-400/25 bg-violet-500/[0.12] px-4 py-2.5">
                <Heart className="h-4 w-4 text-violet-300" />
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-200">
                    Taste Match
                  </div>
                  <div className="font-display text-xl font-extrabold leading-none text-white tabular-nums">
                    {taste_compatibility.compatibilityPct}%
                    <span className="ml-1.5 text-[11px] font-medium text-slate-300">
                      ({taste_compatibility.sharedAnimeCount} shared)
                    </span>
                  </div>
                </div>
              </div>
            ) : preview_mode === 'friend' && (data.enabled_sections.favorites || data.enabled_sections.tiers) ? (
              <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-violet-400/25 bg-violet-500/10 px-3.5 py-2 text-[11px] text-violet-200">
                <Heart className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <span>Friends see live Taste Match % here</span>
              </div>
            ) : null}
          </div>

          {/* Tagline, Bio, Signature Spotlights, Quote, Genres & External Links */}
          {(profile.tagline ||
            profile.bio ||
            profile.favorite_character ||
            profile.favorite_studio ||
            profile.favorite_quote ||
            (profile.favorite_genres && profile.favorite_genres.length > 0) ||
            profile.social_links?.anilist ||
            profile.social_links?.mal ||
            profile.social_links?.website) && (
            <div className="space-y-3 border-b border-white/[0.07] pb-5">
              {profile.tagline && (
                <p className="font-display text-sm font-semibold text-violet-200">{profile.tagline}</p>
              )}
              {profile.bio && (
                <p className="whitespace-pre-line break-words text-xs leading-relaxed text-slate-300 sm:text-[13px]">
                  {profile.bio}
                </p>
              )}

              {(profile.favorite_character || profile.favorite_studio) && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {profile.favorite_character && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1 text-[11px] text-slate-200">
                      <UserRound className="h-3 w-3 text-violet-300" />
                      <span className="text-slate-400">Fav Character:</span>
                      <strong className="font-semibold text-white">{profile.favorite_character}</strong>
                    </span>
                  )}
                  {profile.favorite_studio && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1 text-[11px] text-slate-200">
                      <Film className="h-3 w-3 text-sky-300" />
                      <span className="text-slate-400">Fav Studio:</span>
                      <strong className="font-semibold text-white">{profile.favorite_studio}</strong>
                    </span>
                  )}
                </div>
              )}

              {profile.favorite_quote && (
                <blockquote className="flex items-start gap-2.5 rounded-2xl border border-violet-400/20 bg-violet-500/[0.07] px-3.5 py-2.5 text-xs italic leading-relaxed text-slate-200">
                  <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <span className="break-words">“{profile.favorite_quote}”</span>
                </blockquote>
              )}

              {profile.favorite_genres && profile.favorite_genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {profile.favorite_genres.map((g) => (
                    <span
                      key={g}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ring-inset ${accentPill}`}
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {(profile.social_links?.anilist || profile.social_links?.mal || profile.social_links?.website) && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  {profile.social_links.anilist && (
                    <a
                      href={`https://anilist.co/user/${encodeURIComponent(profile.social_links.anilist)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1 font-semibold text-sky-200 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12]"
                    >
                      AniList: {profile.social_links.anilist}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {profile.social_links.mal && (
                    <a
                      href={`https://myanimelist.net/profile/${encodeURIComponent(profile.social_links.mal)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1 font-semibold text-indigo-200 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12]"
                    >
                      MAL: {profile.social_links.mal}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {profile.social_links.website && (
                    <a
                      href={profile.social_links.website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex max-w-[220px] items-center gap-1 truncate rounded-full bg-white/[0.06] px-3 py-1 font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12]"
                    >
                      <span className="truncate">{profile.social_links.website.replace(/^https?:\/\//, '')}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Viewing Stats Strip */}
          {sections.stats && (
            <section className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Clock className="h-3.5 w-3.5 text-violet-400" />
                Viewing Snapshot
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { label: 'Completed', val: sections.stats.overview.completedCount ?? 0, accent: 'text-white' },
                  {
                    label: 'Episodes',
                    val: Number(sections.stats.overview.episodesWatched ?? 0).toLocaleString(),
                    accent: 'text-white',
                  },
                  {
                    label: 'Watch Time',
                    val: `${sections.stats.overview.estimatedHours ?? 0}h`,
                    accent: 'text-sky-300',
                  },
                  {
                    label: 'Mean Score',
                    val:
                      sections.stats.overview.averageRating !== null &&
                      sections.stats.overview.averageRating !== undefined
                        ? `★ ${Number(sections.stats.overview.averageRating).toFixed(1)}`
                        : '—',
                    accent: 'text-amber-300',
                  },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3 text-center"
                  >
                    <div className="text-[11px] text-slate-400">{s.label}</div>
                    <div className={`mt-1 font-display text-lg font-extrabold tabular-nums ${s.accent}`}>
                      {s.val}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Pinned Showcase / Favorites Posters */}
          {showcaseItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <Star className="h-3.5 w-3.5 text-amber-400" />
                  {sections.pinned_showcase && sections.pinned_showcase.length > 0
                    ? 'Pinned Showcase'
                    : 'Top Favorites'}
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums">{showcaseItems.length} featured</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {showcaseItems.slice(0, 6).map((item) => (
                  <MiniPosterCard key={`show-${item.id}`} item={item} />
                ))}
              </div>
            </section>
          )}

          {/* Tier List Highlights */}
          {tierEntries.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Trophy className="h-3.5 w-3.5 text-emerald-400" />
                Tier Highlights
              </div>
              <div className="space-y-2">
                {tierEntries.map((tierKey) => {
                  const list = sections.tiers?.[tierKey] || [];
                  return (
                    <div
                      key={tierKey}
                      className="flex items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025] p-2.5"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-display text-xs font-extrabold ${
                          TIER_COLORS[tierKey] || 'bg-white text-[#07090D]'
                        }`}
                      >
                        {tierKey}
                      </span>
                      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
                        {list.slice(0, 10).map((a) => (
                          <div
                            key={a.id}
                            className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] py-1 pl-1 pr-2.5"
                          >
                            {a.poster_url && (
                              <img
                                src={a.poster_url}
                                alt=""
                                className="h-6 w-6 rounded-full object-cover"
                              />
                            )}
                            <span className="max-w-[130px] truncate text-[11px] font-medium text-slate-100">
                              {a.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Watching & Planned */}
          {sections.watchlist && sections.watchlist.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Bookmark className="h-3.5 w-3.5 text-sky-400" />
                Currently Watching &amp; Planned ({sections.watchlist.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {sections.watchlist.slice(0, 10).map((a) => (
                  <span
                    key={a.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] text-slate-200"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        a.watch_status === 'watching' ? 'bg-emerald-400' : 'bg-violet-400'
                      }`}
                    />
                    <span className="max-w-[160px] truncate font-medium">{a.title}</span>
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Annual Goals */}
          {sections.goals && sections.goals.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Target className="h-3.5 w-3.5 text-violet-400" />
                Completion Goals
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {sections.goals.slice(0, 4).map((g) => (
                  <div
                    key={g.id}
                    className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-white">{g.title}</span>
                      <span className="shrink-0 font-mono text-[11px] text-violet-300 tabular-nums">
                        {g.progress_pct}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full ${g.achieved ? 'bg-emerald-400' : 'bg-violet-400'}`}
                        style={{ width: `${Math.min(100, g.progress_pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!hasAnySharedSection && (
            <div className="rounded-2xl border border-dashed border-white/[0.10] bg-white/[0.02] p-5 text-center text-xs text-slate-400">
              {preview_mode
                ? 'No shared sections enabled yet. Toggle Favorites, Tier Board, Stats, Watchlist, or Goals below to customize what friends see.'
                : 'This user has not shared any library sections yet.'}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
