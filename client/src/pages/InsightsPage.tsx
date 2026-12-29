import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  BarChart3,
  BookOpen,
  GitCompareArrows,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Search,
  Calendar,
  ArrowLeftRight,
  Lock,
  Download,
  Pencil,
  Star,
  Flag,
  X,
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect, type MoonlitSelectOption } from '../components/MoonlitSelect';
import type {
  AnalyticsResponse,
  CompareAnimeResponse,
  JournalEntryItem,
  PersonalMemoriesResponse,
  ScoredAnime,
  UserGoalItem,
  YearlyRetrospectiveResponse,
} from '../types';

type InsightsTab = 'analytics' | 'journal' | 'compare';

interface Props {
  libraryItems: ScoredAnime[];
  onOpenAnime: (animeId: number) => void;
}

const INPUT_CLS =
  'h-10 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none';

export function InsightsPage({ libraryItems, onOpenAnime }: Props) {
  const [tab, setTab] = useState<InsightsTab>('analytics');

  // Analytics & Goals state
  const [timePreset, setTimePreset] = useState<'all' | 'this_year' | 'last_year' | 'this_month' | 'last_month'>('all');
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [goals, setGoals] = useState<UserGoalItem[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalType, setGoalType] = useState<'anime_completed' | 'episodes_watched' | 'rewatches'>('anime_completed');
  const [goalTarget, setGoalTarget] = useState('24');
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Personal Diary, Memories & Retrospective state
  const [journalEntries, setJournalEntries] = useState<JournalEntryItem[]>([]);
  const [diaryTags, setDiaryTags] = useState<string[]>([]);
  const [diaryMoods, setDiaryMoods] = useState<string[]>([]);
  const [memories, setMemories] = useState<PersonalMemoriesResponse | null>(null);
  const [noteMatches, setNoteMatches] = useState<
    { anime_id: number; title: string; poster_url: string | null; field?: string; snippet?: string }[]
  >([]);
  const [journalSearch, setJournalSearch] = useState('');
  const [filterMood, setFilterMood] = useState('');
  const [filterTag, setFilterTag] = useState('');
  const [milestonesOnly, setMilestonesOnly] = useState(false);
  const [hideSpoilers, setHideSpoilers] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<number>>(new Set());
  const [retroYear, setRetroYear] = useState(new Date().getFullYear());
  const [retro, setRetro] = useState<YearlyRetrospectiveResponse | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [newEntryAnimeId, setNewEntryAnimeId] = useState<string>('');
  const [newEntryEp, setNewEntryEp] = useState<string>('');
  const [newEntryType, setNewEntryType] = useState<string>('reflection');
  const [newEntryRating, setNewEntryRating] = useState<string>('');
  const [newEntryTags, setNewEntryTags] = useState<string>('');
  const [newEntryMilestone, setNewEntryMilestone] = useState<boolean>(false);
  const [newEntryTitle, setNewEntryTitle] = useState('');
  const [newEntryBody, setNewEntryBody] = useState('');
  const [newEntryMood, setNewEntryMood] = useState('');
  const [newEntryScene, setNewEntryScene] = useState('');
  const [newEntryChar, setNewEntryChar] = useState('');
  const [newEntrySpoiler, setNewEntrySpoiler] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);

  // Compare state
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');
  const [compareSort, setCompareSort] = useState<'default' | 'biggest_diff' | 'highest_a' | 'highest_b'>('default');
  const [comparison, setComparison] = useState<CompareAnimeResponse | null>(null);
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  const animeSelectOptions = useMemo<MoonlitSelectOption[]>(() => {
    return libraryItems.slice(0, 600).map((a) => ({
      value: String(a.id),
      label: a.title,
      imageUrl: a.poster_url || null,
      badge: a.tier || (a.personal_rating ? `★${a.personal_rating}` : undefined),
      description: [
        a.format,
        a.release_year,
        a.watch_status.replace('_', ' '),
        a.personal_rating ? `${a.personal_rating}/10` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      keywords: (a.genres || []).join(' '),
    }));
  }, [libraryItems]);

  const sortedSubRatingComparison = useMemo(() => {
    const rows = [...(comparison?.subRatingComparison || [])];
    if (compareSort === 'biggest_diff') {
      rows.sort((a, b) => Math.abs(b.delta ?? -1) - Math.abs(a.delta ?? -1));
    } else if (compareSort === 'highest_a') {
      rows.sort((a, b) => (b.scoreA ?? -1) - (a.scoreA ?? -1));
    } else if (compareSort === 'highest_b') {
      rows.sort((a, b) => (b.scoreB ?? -1) - (a.scoreB ?? -1));
    }
    return rows;
  }, [comparison, compareSort]);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const tzOffsetMin = new Date().getTimezoneOffset();
      const [aRes, gRes] = await Promise.all([
        api.getAnalytics(
          yearFilter ? { year: yearFilter, tzOffsetMin } : { preset: timePreset, tzOffsetMin }
        ),
        api.getGoals(),
      ]);
      setAnalytics(aRes);
      setGoals(gRes.goals || []);
    } catch {
      // handled gracefully
    } finally {
      setLoadingAnalytics(false);
    }
  }, [yearFilter, timePreset]);

  const loadJournal = useCallback(async () => {
    try {
      const [jRes, rRes, mRes] = await Promise.all([
        api.getJournal({
          search: journalSearch.trim() || undefined,
          mood: filterMood || undefined,
          tag: filterTag || undefined,
          milestonesOnly,
          includeSpoilers: !hideSpoilers,
        }),
        api.getRetrospective(retroYear),
        api.getJournalMemories().catch(() => null),
      ]);
      setJournalEntries(jRes.entries || []);
      setDiaryTags(jRes.allTags || []);
      setDiaryMoods(jRes.allMoods || []);
      setNoteMatches(
        (jRes.noteHits || []).map((n) => ({
          anime_id: n.anime_id,
          title: n.anime_title,
          poster_url: n.anime_poster_url,
          field: n.field,
          snippet: n.snippet,
        }))
      );
      setRetro(rRes);
      setMemories(mRes);
    } catch {
      // ignore
    }
  }, [journalSearch, filterMood, filterTag, milestonesOnly, hideSpoilers, retroYear]);

  useEffect(() => {
    if (tab === 'analytics') loadAnalytics();
  }, [tab, loadAnalytics]);

  useEffect(() => {
    if (tab === 'journal') loadJournal();
  }, [tab, loadJournal]);

  useEffect(() => {
    if (!compareA && libraryItems.length >= 2) {
      setCompareA(String(libraryItems[0].id));
      setCompareB(String(libraryItems[1].id));
    }
  }, [libraryItems, compareA]);

  const runCompare = useCallback(async () => {
    const a = Number(compareA);
    const b = Number(compareB);
    if (!a || !b || a === b) {
      setCompareError('Choose two different anime to compare.');
      return;
    }
    setLoadingCompare(true);
    setCompareError(null);
    try {
      const res = await api.compareAnime(a, b);
      setComparison(res);
    } catch (err) {
      setCompareError(err instanceof Error ? err.message : 'Comparison failed');
    } finally {
      setLoadingCompare(false);
    }
  }, [compareA, compareB]);

  useEffect(() => {
    if (tab === 'compare' && compareA && compareB && compareA !== compareB && !comparison) {
      runCompare();
    }
  }, [tab, compareA, compareB, comparison, runCompare]);

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    setCreatingGoal(true);
    try {
      await api.createGoal({
        title: goalTitle.trim(),
        goal_type: goalType,
        target_value: Math.max(1, Number(goalTarget) || 12),
        year: yearFilter || new Date().getFullYear(),
      });
      setGoalTitle('');
      await loadAnalytics();
    } finally {
      setCreatingGoal(false);
    }
  };

  const resetComposer = () => {
    setEditingEntryId(null);
    setNewEntryAnimeId('');
    setNewEntryTitle('');
    setNewEntryBody('');
    setNewEntryEp('');
    setNewEntryRating('');
    setNewEntryTags('');
    setNewEntryMilestone(false);
    setNewEntryType('reflection');
    setNewEntryMood('');
    setNewEntryScene('');
    setNewEntryChar('');
    setNewEntrySpoiler(false);
    setComposerOpen(false);
  };

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEntryBody.trim() && !newEntryTitle.trim() && !newEntryScene.trim() && !newEntryChar.trim()) return;
    setSavingEntry(true);
    try {
      const payload = {
        anime_id: newEntryAnimeId ? Number(newEntryAnimeId) : null,
        episode_number: newEntryEp ? Number(newEntryEp) : null,
        entry_type: newEntryType,
        rating: newEntryRating ? Number(newEntryRating) : null,
        tags: newEntryTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        is_milestone: newEntryMilestone,
        is_private: true,
        title: newEntryTitle.trim(),
        body: newEntryBody.trim(),
        mood_tag: newEntryMood.trim(),
        favorite_scene: newEntryScene.trim(),
        favorite_character: newEntryChar.trim(),
        has_spoiler: newEntrySpoiler,
      };
      if (editingEntryId) {
        await api.updateJournalEntry(editingEntryId, payload);
      } else {
        await api.createJournalEntry(payload);
      }
      resetComposer();
      await loadJournal();
    } finally {
      setSavingEntry(false);
    }
  };

  const startEditEntry = (entry: JournalEntryItem) => {
    setEditingEntryId(entry.id);
    setNewEntryAnimeId(entry.anime_id ? String(entry.anime_id) : '');
    setNewEntryEp(entry.episode_number ? String(entry.episode_number) : '');
    setNewEntryType(entry.entry_type || 'reflection');
    setNewEntryRating(entry.rating !== null && entry.rating !== undefined ? String(entry.rating) : '');
    setNewEntryTags((entry.tags || []).join(', '));
    setNewEntryMilestone(Boolean(entry.is_milestone));
    setNewEntryTitle(entry.title || '');
    setNewEntryBody(entry.body || '');
    setNewEntryMood(entry.mood_tag || '');
    setNewEntryScene(entry.favorite_scene || '');
    setNewEntryChar(entry.favorite_character || '');
    setNewEntrySpoiler(Boolean(entry.has_spoiler));
    setComposerOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentYear = new Date().getFullYear();
  const yearChoices = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6">
      {/* Editorial Header & Clean Segmented Control */}
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Insights
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Viewing stats, private anime diary, and side-by-side comparison
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Insights views"
          className="grid w-full grid-cols-3 rounded-xl border border-white/[0.09] bg-white/[0.03] p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
          {[
            { id: 'analytics' as const, label: 'Analytics', icon: BarChart3 },
            { id: 'journal' as const, label: 'Diary', icon: BookOpen },
            { id: 'compare' as const, label: 'Compare', icon: GitCompareArrows },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`ac-press inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors sm:rounded-full ${
                  active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================ ANALYTICS TAB ============================ */}
      {tab === 'analytics' && (
        <div className="space-y-8">
          {/* Single-Row Scrollable Timeframe Strip */}
          <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0">
            {(
              [
                { id: 'all' as const, label: 'All time' },
                { id: 'this_year' as const, label: 'This year' },
                { id: 'last_year' as const, label: 'Last year' },
                { id: 'this_month' as const, label: 'This month' },
                { id: 'last_month' as const, label: 'Last month' },
              ] as const
            ).map((p) => {
              const active = yearFilter === null && timePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setYearFilter(null);
                    setTimePreset(p.id);
                  }}
                  className={`ac-press min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white/[0.12] text-white ring-1 ring-inset ring-white/[0.16]'
                      : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
            <span className="mx-1 h-4 w-px shrink-0 bg-white/[0.10]" />
            {yearChoices.map((y) => {
              const active = yearFilter === y;
              return (
                <button
                  key={y}
                  type="button"
                  onClick={() => setYearFilter(y)}
                  className={`ac-press min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-medium tabular-nums transition-colors ${
                    active
                      ? 'bg-white/[0.12] text-white ring-1 ring-inset ring-white/[0.16]'
                      : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'
                  }`}
                >
                  {y}
                </button>
              );
            })}
          </div>

          {loadingAnalytics && !analytics ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="ac-skeleton h-20 rounded-xl" />
              ))}
            </div>
          ) : analytics ? (
            <>
              {/* Calm Editorial KPI Strip */}
              <div className="grid grid-cols-2 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D1C] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
                {[
                  { label: 'Completed', value: analytics.overview.completedCount, sub: `${analytics.overview.totalAnime} in library` },
                  { label: 'Episodes', value: analytics.overview.totalEpisodesWatched.toLocaleString(), sub: `${analytics.overview.totalRewatches} rewatches` },
                  { label: 'Watch time', value: `${analytics.overview.estimatedHours}h`, sub: `${analytics.overview.estimatedDays} days` },
                  {
                    label: 'Average rating',
                    value: analytics.overview.averageRating !== null ? analytics.overview.averageRating.toFixed(2) : '—',
                    sub:
                      analytics.overview.personalVsCommunityDelta !== null &&
                      analytics.overview.personalVsCommunityDelta !== undefined
                        ? `${analytics.overview.personalVsCommunityDelta >= 0 ? '+' : ''}${analytics.overview.personalVsCommunityDelta} vs community`
                        : `${analytics.overview.ratingChangesCount} updates`,
                  },
                  { label: 'Completion', value: `${analytics.overview.completionRatePct}%`, sub: `${analytics.overview.dropRatePct}% dropped` },
                  { label: 'Watch streak', value: `${analytics.streaks.currentStreakDays}d`, sub: `Best ${analytics.streaks.longestStreakDays}d` },
                ].map((kpi) => (
                  <div key={kpi.label} className="p-4">
                    <div className="text-xs text-slate-400">{kpi.label}</div>
                    <div className="mt-1.5 font-display text-2xl font-semibold text-white tabular-nums">
                      {kpi.value}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              {/* Hero Visualization: 365-Day Activity Heatmap + Evidence Observations */}
              <div className="grid gap-6 lg:grid-cols-3">
                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5 lg:col-span-2">
                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">365-day activity</h2>
                      <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                        {analytics.streaks.activeDaysTotal} active days · est.{' '}
                        {analytics.watchTime?.estimatedHours ?? analytics.overview.estimatedHours}h total
                        {analytics.watchTime && analytics.watchTime.trackedEventCount > 0
                          ? ` · ${analytics.watchTime.trackedPlaybackHours}h tracked playback`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-slate-500">
                      <span>Less</span>
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-white/[0.05]" />
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-violet-500/30" />
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-violet-500/55" />
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-violet-400/80" />
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-violet-300" />
                      <span>More</span>
                    </div>
                  </div>
                  {analytics.heatmap && analytics.heatmap.length > 0 && (
                    <div className="no-scrollbar overflow-x-auto pb-1">
                      <div className="grid min-w-[540px] grid-flow-col grid-rows-7 gap-1">
                        {analytics.heatmap.map((cell) => {
                          const bg =
                            cell.level === 0
                              ? 'bg-white/[0.05]'
                              : cell.level === 1
                              ? 'bg-violet-500/30'
                              : cell.level === 2
                              ? 'bg-violet-500/55'
                              : cell.level === 3
                              ? 'bg-violet-400/80'
                              : 'bg-violet-300';
                          return (
                            <div
                              key={cell.date}
                              title={`${cell.date}: ${cell.count} activity event${cell.count === 1 ? '' : 's'}`}
                              className={`h-2.5 w-2.5 rounded-[2px] ${bg}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <h2 className="mb-3 font-display text-base font-semibold text-white">Observations</h2>
                  {analytics.observations && analytics.observations.length > 0 ? (
                    <div className="divide-y divide-white/[0.06]">
                      {analytics.observations.map((obs) => (
                        <div key={obs.id} className="py-2.5 first:pt-0 last:pb-0">
                          <p className="text-xs leading-relaxed text-slate-200">{obs.text}</p>
                          <div className="mt-1 font-mono text-[10px] text-slate-500">
                            {obs.period} · n={obs.sampleSize}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-slate-400">
                      Complete and rate at least 3 anime in this period to surface viewing patterns.
                    </p>
                  )}
                </section>
              </div>

              {/* Genres & Ratings Distribution */}
              <div className="grid gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <h2 className="mb-4 font-display text-base font-semibold text-white">Top genres</h2>
                  <div className="space-y-3">
                    {analytics.distributions.genres.slice(0, 8).map((g) => {
                      const max = analytics.distributions.genres[0]?.count || 1;
                      return (
                        <div key={g.name}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-200">{g.name}</span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {g.count} {g.avgRating ? `· ★ ${g.avgRating}` : ''}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-violet-400/80"
                              style={{ width: `${Math.max(4, Math.round((g.count / max) * 100))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {analytics.distributions.genres.length === 0 && (
                      <p className="text-xs text-slate-400">No genre data in this timeframe.</p>
                    )}
                  </div>
                </section>

                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <h2 className="mb-4 font-display text-base font-semibold text-white">Tiers & ratings</h2>
                  <div className="mb-5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {analytics.distributions.tiers.map((t) => (
                      <div
                        key={t.tier}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-2 py-2.5 text-center"
                      >
                        <div className="font-mono text-[11px] font-medium text-slate-400">{t.tier}</div>
                        <div className="mt-0.5 text-base font-semibold text-white tabular-nums">{t.count}</div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2.5">
                    {analytics.distributions.ratings.map((r) => {
                      const maxR = Math.max(1, ...analytics.distributions.ratings.map((x) => x.count));
                      return (
                        <div key={r.bucket} className="flex items-center gap-3 text-xs">
                          <span className="w-10 font-mono text-slate-400 tabular-nums">{r.bucket}</span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-slate-300/75"
                              style={{ width: `${Math.round((r.count / maxR) * 100)}%` }}
                            />
                          </div>
                          <span className="w-7 text-right font-mono text-slate-300 tabular-nums">{r.count}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Formats, Decades & Rewatch Shifts */}
              {((analytics.distributions.formats?.length || 0) > 0 ||
                (analytics.distributions.decades?.length || 0) > 0 ||
                (analytics.rewatchRatingShifts?.length || 0) > 0) && (
                <div className="grid divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D1C] md:grid-cols-3 md:divide-x md:divide-y-0">
                  <div className="p-5">
                    <h3 className="mb-3 text-xs font-medium text-slate-400">Formats</h3>
                    <div className="space-y-2 text-xs">
                      {(analytics.distributions.formats || []).slice(0, 6).map((f) => (
                        <div key={f.format} className="flex items-center justify-between">
                          <span className="font-medium text-slate-100">{f.format}</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {f.count} {f.avgRating ? `· ★ ${f.avgRating}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className="mb-3 text-xs font-medium text-slate-400">Release decades</h3>
                    <div className="space-y-2 text-xs">
                      {(analytics.distributions.decades || []).map((d) => (
                        <div key={d.decade} className="flex items-center justify-between">
                          <span className="font-medium text-slate-100">{d.decade}</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {d.count} {d.avgRating ? `· ★ ${d.avgRating}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className="mb-3 text-xs font-medium text-slate-400">Rewatch score shifts</h3>
                    {analytics.rewatchRatingShifts && analytics.rewatchRatingShifts.length > 0 ? (
                      <div className="space-y-2 text-xs">
                        {analytics.rewatchRatingShifts.slice(0, 5).map((rw) => (
                          <div key={rw.animeId} className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-slate-100">{rw.title}</span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-300">
                              {rw.firstRating} →{' '}
                              <span className={rw.delta >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                                {rw.latestRating}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">Rate a rewatch session to see how your score evolves.</p>
                    )}
                  </div>
                </div>
              )}

              {/* Completion Goals & Personal Records */}
              <div className="grid gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-white">Completion goals</h2>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">{goals.length} active</span>
                  </div>

                  <div className="divide-y divide-white/[0.06]">
                    {goals.map((g) => (
                      <div key={g.id} className="py-3 first:pt-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-white">{g.title}</div>
                            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {g.current_value} / {g.target_value} ({g.progress_pct}%){g.year ? ` · ${g.year}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteGoal(g.id);
                              loadAnalytics();
                            }}
                            aria-label={`Delete goal ${g.title}`}
                            className="ac-press rounded-lg p-2 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full ${g.achieved ? 'bg-emerald-400' : 'bg-violet-400'}`}
                            style={{ width: `${Math.min(100, g.progress_pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {goals.length === 0 && (
                      <p className="pb-2 text-xs text-slate-400">Set a yearly goal below to track progress.</p>
                    )}
                  </div>

                  <form onSubmit={handleCreateGoal} className="mt-4 flex flex-wrap gap-2 border-t border-white/[0.07] pt-4">
                    <input
                      type="text"
                      value={goalTitle}
                      onChange={(e) => setGoalTitle(e.target.value)}
                      placeholder="e.g., Finish 24 anime this year"
                      className="h-10 min-w-[160px] flex-1 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
                    />
                    <MoonlitSelect
                      value={goalType}
                      onChange={(v) => setGoalType(v as typeof goalType)}
                      ariaLabel="Goal metric type"
                      size="sm"
                      className="w-36"
                      options={[
                        { value: 'anime_completed', label: 'Anime' },
                        { value: 'episodes_watched', label: 'Episodes' },
                        { value: 'rewatches', label: 'Rewatches' },
                      ]}
                    />
                    <input
                      type="number"
                      min={1}
                      value={goalTarget}
                      onChange={(e) => setGoalTarget(e.target.value)}
                      className="h-10 w-20 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 text-xs text-white tabular-nums focus:border-violet-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingGoal || !goalTitle.trim()}
                      className="ac-press inline-flex h-10 items-center gap-1 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <h2 className="mb-4 font-display text-base font-semibold text-white">Records & accuracy</h2>
                  <div className="divide-y divide-white/[0.06]">
                    {analytics.personalRecords.highestRated && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.highestRated!.id)}
                        className="flex w-full items-center justify-between gap-3 py-3 text-left first:pt-0 hover:text-violet-200"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-slate-400">Highest rated</div>
                          <div className="truncate text-sm font-medium text-white">
                            {analytics.personalRecords.highestRated.title}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-amber-300 tabular-nums">
                          ★ {analytics.personalRecords.highestRated.rating}/10
                        </span>
                      </button>
                    )}
                    {analytics.personalRecords.longestAnime && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.longestAnime!.id)}
                        className="flex w-full items-center justify-between gap-3 py-3 text-left hover:text-violet-200"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-slate-400">Longest series</div>
                          <div className="truncate text-sm font-medium text-white">
                            {analytics.personalRecords.longestAnime.title}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-slate-300 tabular-nums">
                          {analytics.personalRecords.longestAnime.episodes} eps
                        </span>
                      </button>
                    )}
                    {analytics.personalRecords.mostRewatched && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.mostRewatched!.id)}
                        className="flex w-full items-center justify-between gap-3 py-3 text-left hover:text-violet-200"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-slate-400">Most rewatched</div>
                          <div className="truncate text-sm font-medium text-white">
                            {analytics.personalRecords.mostRewatched.title}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs text-slate-300 tabular-nums">
                          {analytics.personalRecords.mostRewatched.rewatches}×
                        </span>
                      </button>
                    )}
                    <div className="flex items-center justify-between gap-3 py-3 last:pb-0">
                      <div>
                        <div className="text-xs text-slate-400">Recommendation hit rate</div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {analytics.recommendationPerformance.excellent} hits ·{' '}
                          {analytics.recommendationPerformance.totalFeedback} rated
                        </div>
                      </div>
                      <span className="font-mono text-sm font-semibold text-white tabular-nums">
                        {analytics.recommendationPerformance.hitRatePct !== null
                          ? `${analytics.recommendationPerformance.hitRatePct}%`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </section>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ============================ DIARY TAB ============================ */}
      {tab === 'journal' && (
        <div className="space-y-6">
          {/* Calm Yearly Retrospective Strip */}
          {retro && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Calendar className="h-3.5 w-3.5 text-violet-300" />
                    <span>{retro.year} retrospective</span>
                  </div>
                  <div className="mt-1 font-display text-lg font-semibold text-white tabular-nums">
                    {retro.completedCount} completed · {retro.episodesWatched} episodes · {retro.estimatedHours}h
                    {retro.topGenre ? ` · Top genre: ${retro.topGenre}` : ''}
                  </div>
                </div>
                <MoonlitSelect
                  value={String(retroYear)}
                  onChange={(v) => setRetroYear(Number(v))}
                  ariaLabel="Retrospective year"
                  size="sm"
                  className="w-40"
                  options={yearChoices.map((y) => ({ value: String(y), label: `${y}` }))}
                />
              </div>
              {retro.topAnime.length > 0 && (
                <div className="mt-3.5 flex flex-wrap gap-1.5">
                  {retro.topAnime.slice(0, 5).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenAnime(a.id)}
                      className="ac-press rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs text-slate-200 hover:border-white/[0.18] hover:text-white"
                    >
                      {a.title}{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        {a.tier ? a.tier : a.personal_rating ? `★${a.personal_rating}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Diary Toolbar: New Entry + Search + Filters + Export */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen((v) => !v)}
                className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200"
              >
                {composerOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {composerOpen ? 'Close editor' : 'New entry'}
              </button>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Lock className="h-3 w-3" /> Private
              </span>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={api.getJournalExportUrl('markdown')}
                className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.07] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" /> Markdown
              </a>
              <a
                href={api.getJournalExportUrl('json')}
                className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.07] hover:text-white"
              >
                <Download className="h-3.5 w-3.5" /> JSON
              </a>
            </div>
          </div>

          {/* Collapsible Personal Diary Composer */}
          {composerOpen && (
            <form
              onSubmit={handleCreateJournal}
              className="space-y-3 rounded-2xl border border-white/[0.10] bg-[#0B0D1C] p-5"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">
                  {editingEntryId ? 'Edit diary entry' : 'New diary entry'}
                </h2>
                <button
                  type="button"
                  onClick={resetComposer}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <MoonlitSelect
                  value={newEntryAnimeId}
                  onChange={setNewEntryAnimeId}
                  ariaLabel="Link diary entry to anime"
                  searchable
                  clearable
                  size="sm"
                  placeholder="General entry"
                  searchPlaceholder="Filter your library…"
                  options={[{ value: '', label: 'General entry' }, ...animeSelectOptions]}
                />
                <input
                  type="number"
                  min={1}
                  value={newEntryEp}
                  onChange={(e) => setNewEntryEp(e.target.value)}
                  placeholder="Episode # (optional)"
                  className={INPUT_CLS}
                />
                <input
                  type="text"
                  value={newEntryMood}
                  onChange={(e) => setNewEntryMood(e.target.value)}
                  placeholder="Mood (e.g., cathartic, cozy)"
                  className={INPUT_CLS}
                />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <MoonlitSelect
                  value={newEntryType}
                  onChange={setNewEntryType}
                  ariaLabel="Diary entry type"
                  size="sm"
                  options={[
                    { value: 'reflection', label: 'Reflection' },
                    { value: 'episode', label: 'Episode reaction' },
                    { value: 'anime', label: 'Anime review' },
                    { value: 'movie', label: 'Movie note' },
                    { value: 'rewatch', label: 'Rewatch thought' },
                    { value: 'milestone', label: 'Personal milestone' },
                  ]}
                />
                <input
                  type="number"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={newEntryRating}
                  onChange={(e) => setNewEntryRating(e.target.value)}
                  placeholder="Rating (1–10)"
                  className={INPUT_CLS}
                />
                <input
                  type="text"
                  value={newEntryTags}
                  onChange={(e) => setNewEntryTags(e.target.value)}
                  placeholder="Tags (comma separated)"
                  className={INPUT_CLS}
                />
              </div>
              <input
                type="text"
                value={newEntryTitle}
                onChange={(e) => setNewEntryTitle(e.target.value)}
                placeholder="Headline or reaction title"
                className={INPUT_CLS}
              />
              <textarea
                rows={4}
                value={newEntryBody}
                onChange={(e) => setNewEntryBody(e.target.value)}
                placeholder="Write your thoughts — characters, pacing, dialogue, or emotional payoff…"
                className="w-full rounded-xl border border-white/[0.09] bg-white/[0.03] p-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
              />
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={newEntryScene}
                  onChange={(e) => setNewEntryScene(e.target.value)}
                  placeholder="Favorite scene (optional)"
                  className={INPUT_CLS}
                />
                <input
                  type="text"
                  value={newEntryChar}
                  onChange={(e) => setNewEntryChar(e.target.value)}
                  placeholder="Favorite character (optional)"
                  className={INPUT_CLS}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={newEntrySpoiler}
                      onChange={(e) => setNewEntrySpoiler(e.target.checked)}
                      className="rounded border-white/20 accent-violet-500"
                    />
                    Contains spoilers
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={newEntryMilestone}
                      onChange={(e) => setNewEntryMilestone(e.target.checked)}
                      className="rounded border-white/20 accent-violet-500"
                    />
                    Milestone
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingEntry || (!newEntryBody.trim() && !newEntryTitle.trim())}
                  className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
                >
                  {editingEntryId ? 'Save changes' : 'Save entry'}
                </button>
              </div>
            </form>
          )}

          {/* Memories Highlights Strip */}
          {memories &&
            (memories.highestRatedEpisodes.length > 0 ||
              memories.favoriteMoments.length > 0 ||
              memories.favoriteCharacters.length > 0) && (
              <section className="grid divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D1C] md:grid-cols-3 md:divide-x md:divide-y-0">
                {memories.highestRatedEpisodes.length > 0 && (
                  <div className="space-y-2 p-4">
                    <div className="text-xs font-medium text-slate-400">Top-rated episodes</div>
                    {memories.highestRatedEpisodes.slice(0, 4).map((ep, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onOpenAnime(ep.anime_id)}
                        className="flex w-full items-center justify-between gap-2 text-left text-xs hover:text-violet-200"
                      >
                        <span className="truncate text-slate-200">
                          {ep.anime_title} · Ep {ep.episode_number}
                        </span>
                        <span className="shrink-0 font-mono text-amber-300 tabular-nums">★ {ep.rating}</span>
                      </button>
                    ))}
                  </div>
                )}
                {memories.favoriteMoments.length > 0 && (
                  <div className="space-y-2 p-4">
                    <div className="text-xs font-medium text-slate-400">Favorite moments</div>
                    {memories.favoriteMoments.slice(0, 3).map((m, idx) => (
                      <div key={idx} className="text-xs leading-relaxed text-slate-300">
                        <span className="font-medium text-white">{m.anime_title}:</span> {m.text.slice(0, 90)}
                      </div>
                    ))}
                  </div>
                )}
                {memories.favoriteCharacters.length > 0 && (
                  <div className="space-y-2 p-4">
                    <div className="text-xs font-medium text-slate-400">Favorite characters</div>
                    {memories.favoriteCharacters.slice(0, 4).map((c, idx) => (
                      <div key={idx} className="text-xs text-slate-300">
                        <span className="font-medium text-white">{c.character}</span>{' '}
                        <span className="text-slate-500">· {c.anime_title}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

          {/* Search & Filters */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  placeholder="Search diary entries, tags, and anime notes"
                  className="h-10 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] pl-10 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setMilestonesOnly((v) => !v)}
                className={`ac-press inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                  milestonesOnly
                    ? 'border-violet-400/50 bg-violet-500/18 text-white'
                    : 'border-white/[0.09] bg-white/[0.03] text-slate-300 hover:text-white'
                }`}
              >
                <Flag className="h-3.5 w-3.5" /> Milestones
              </button>
              <button
                type="button"
                onClick={() => setHideSpoilers((v) => !v)}
                className={`ac-press inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                  hideSpoilers
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-100'
                    : 'border-white/[0.09] bg-white/[0.03] text-slate-300 hover:text-white'
                }`}
              >
                {hideSpoilers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {hideSpoilers ? 'Spoilers hidden' : 'Spoilers shown'}
              </button>
            </div>
            {(diaryMoods.length > 0 || diaryTags.length > 0) && (
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
                {diaryMoods.map((m) => (
                  <button
                    key={`mood-${m}`}
                    type="button"
                    onClick={() => setFilterMood((cur) => (cur === m ? '' : m))}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium ${
                      filterMood === m
                        ? 'bg-violet-500/25 text-white ring-1 ring-violet-400/50'
                        : 'bg-white/[0.04] text-slate-400 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
                {diaryTags.map((t) => (
                  <button
                    key={`tag-${t}`}
                    type="button"
                    onClick={() => setFilterTag((cur) => (cur === t ? '' : t))}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium ${
                      filterTag === t
                        ? 'bg-white/[0.16] text-white'
                        : 'bg-white/[0.04] text-slate-400 hover:text-white'
                    }`}
                  >
                    #{t}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Matching Personal Anime Notes */}
          {noteMatches.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-medium text-slate-400">Matching anime notes ({noteMatches.length})</h3>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {noteMatches.map((m, idx) => (
                  <button
                    key={`${m.anime_id}-${idx}`}
                    type="button"
                    onClick={() => onOpenAnime(m.anime_id)}
                    className="ac-press rounded-xl border border-white/[0.08] bg-[#0B0D1C] p-3.5 text-left hover:border-white/[0.16]"
                  >
                    <div className="text-sm font-medium text-white">{m.title}</div>
                    {m.field && <div className="text-[11px] text-violet-300">{m.field}</div>}
                    {m.snippet && <p className="mt-1 line-clamp-2 text-xs text-slate-300">{m.snippet}</p>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Editorial Journal Timeline */}
          <div className="divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D1C]">
            {journalEntries.map((entry) => {
              const blurred = entry.has_spoiler && !revealedSpoilers.has(entry.id);
              return (
                <article key={entry.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        {entry.anime_title && entry.anime_id && (
                          <button
                            type="button"
                            onClick={() => onOpenAnime(entry.anime_id!)}
                            className="font-medium text-violet-300 hover:text-violet-200"
                          >
                            {entry.anime_title}
                            {entry.episode_number ? ` · Ep ${entry.episode_number}` : ''}
                          </button>
                        )}
                        {entry.rating !== null && entry.rating !== undefined && (
                          <span className="inline-flex items-center gap-0.5 font-mono text-amber-300 tabular-nums">
                            <Star className="h-3 w-3 fill-current" /> {entry.rating}/10
                          </span>
                        )}
                        {entry.is_milestone && <span className="text-violet-200">· Milestone</span>}
                        {entry.mood_tag && <span>· {entry.mood_tag}</span>}
                        {(entry.tags || []).map((t) => (
                          <span key={t} className="text-slate-500">
                            #{t}
                          </span>
                        ))}
                        {entry.has_spoiler && <span className="text-amber-300">· Spoiler</span>}
                      </div>
                      {entry.title && <h3 className="mt-1.5 text-base font-semibold text-white">{entry.title}</h3>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEditEntry(entry)}
                        aria-label="Edit diary entry"
                        className="ac-press rounded-lg p-2 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteJournalEntry(entry.id);
                          loadJournal();
                        }}
                        aria-label="Delete diary entry"
                        className="ac-press rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {blurred ? (
                    <button
                      type="button"
                      onClick={() => setRevealedSpoilers((prev) => new Set([...prev, entry.id]))}
                      className="ac-press mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/[0.08] px-3 py-2 text-xs font-medium text-amber-200"
                    >
                      <Eye className="h-3.5 w-3.5" /> Reveal spoiler entry
                    </button>
                  ) : (
                    <>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
                        {entry.body}
                      </p>
                      {(entry.favorite_scene || entry.favorite_character) && (
                        <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-400">
                          {entry.favorite_scene && (
                            <span>
                              Scene: <span className="text-slate-200">{entry.favorite_scene}</span>
                            </span>
                          )}
                          {entry.favorite_character && (
                            <span>
                              Character: <span className="text-slate-200">{entry.favorite_character}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
            {journalEntries.length === 0 && (
              <div className="p-10 text-center text-sm text-slate-400">
                No diary entries yet. Tap <span className="font-medium text-white">New entry</span> to log thoughts, episode reactions, or milestones.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================ COMPARE TAB ============================ */}
      {tab === 'compare' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-4">
            <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1fr_auto_1fr_auto]">
              <MoonlitSelect
                value={compareA}
                onChange={setCompareA}
                ariaLabel="Select Anime A to compare"
                searchable
                clearable
                placeholder="Select first anime…"
                searchPlaceholder="Search library…"
                options={animeSelectOptions.map((o) => ({
                  ...o,
                  disabled: o.value === compareB && compareB !== '',
                }))}
              />
              <button
                type="button"
                onClick={() => {
                  const a = compareA;
                  setCompareA(compareB);
                  setCompareB(a);
                }}
                title="Swap titles"
                aria-label="Swap Anime A and B"
                className="ac-press mx-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-300 hover:bg-white/[0.08] hover:text-white"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
              <MoonlitSelect
                value={compareB}
                onChange={setCompareB}
                ariaLabel="Select Anime B to compare"
                searchable
                clearable
                placeholder="Select second anime…"
                searchPlaceholder="Search library…"
                options={animeSelectOptions.map((o) => ({
                  ...o,
                  disabled: o.value === compareA && compareA !== '',
                }))}
              />
              <button
                type="button"
                onClick={runCompare}
                disabled={loadingCompare || !compareA || !compareB || compareA === compareB}
                className="ac-press min-h-[42px] rounded-xl bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
              >
                {loadingCompare ? 'Comparing…' : 'Compare'}
              </button>
            </div>
          </div>

          {compareError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {compareError}
            </div>
          )}

          {comparison && (
            <div className="space-y-6">
              {/* Calm Verdict Header */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-violet-300">Comparison verdict</div>
                    <p className="mt-1 font-display text-lg font-semibold text-white">{comparison.verdict}</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Similarity</div>
                    <div className="font-display text-2xl font-semibold text-white tabular-nums">
                      {comparison.compatibilityPct}%
                    </div>
                  </div>
                </div>
                {comparison.differences.length > 0 && (
                  <ul className="mt-3 space-y-1 border-t border-white/[0.06] pt-3 text-xs text-slate-300">
                    {comparison.differences.map((d, i) => (
                      <li key={i}>· {d}</li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Side-by-Side Editorial Cards */}
              <div className="grid divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D1C] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                {[comparison.animeA, comparison.animeB].map((item) => (
                  <div key={item.id} className="flex gap-4 p-5">
                    {item.poster_url && (
                      <img
                        src={item.poster_url}
                        alt={item.title}
                        className="h-32 w-22 shrink-0 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenAnime(item.id)}
                        className="text-left font-display text-base font-semibold text-white hover:text-violet-300"
                      >
                        {item.title}
                      </button>
                      <div className="text-xs text-slate-400 tabular-nums">
                        {[
                          item.format,
                          item.release_year,
                          item.episodes_total ? `${item.episodes_total} eps` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                        {item.tier && <span className="text-violet-300">Tier {item.tier}</span>}
                        {item.personal_rating !== null && (
                          <span className="text-amber-300">★ {item.personal_rating}/10</span>
                        )}
                      </div>
                      {item.liked_summary && (
                        <p className="line-clamp-2 text-xs text-slate-300">+ {item.liked_summary}</p>
                      )}
                      {item.disliked_summary && (
                        <p className="line-clamp-2 text-xs text-rose-300/90">− {item.disliked_summary}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Clean Sub-Rating Table */}
              {comparison.subRatingComparison.length > 0 && (
                <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-white">Sub-rating breakdown</h3>
                    <MoonlitSelect
                      value={compareSort}
                      onChange={(v) => setCompareSort(v as typeof compareSort)}
                      ariaLabel="Sort comparison dimensions"
                      size="sm"
                      className="w-48"
                      options={[
                        { value: 'default', label: 'Default order' },
                        { value: 'biggest_diff', label: 'Largest difference' },
                        { value: 'highest_a', label: `Highest: ${comparison.animeA.title.slice(0, 16)}` },
                        { value: 'highest_b', label: `Highest: ${comparison.animeB.title.slice(0, 16)}` },
                      ]}
                    />
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {sortedSubRatingComparison.map((row) => (
                      <div key={row.criterion} className="grid grid-cols-4 items-center gap-2 py-2.5 text-xs">
                        <span className="font-medium text-slate-200">{row.criterion}</span>
                        <span className="text-right font-mono text-white tabular-nums">{row.scoreA ?? '—'}</span>
                        <span className="text-right font-mono text-white tabular-nums">{row.scoreB ?? '—'}</span>
                        <span
                          className={`text-right font-mono tabular-nums ${
                            row.delta === null
                              ? 'text-slate-500'
                              : row.delta > 0
                              ? 'text-emerald-300'
                              : row.delta < 0
                              ? 'text-rose-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.delta === null ? '—' : `${row.delta > 0 ? '+' : ''}${row.delta}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default InsightsPage;
