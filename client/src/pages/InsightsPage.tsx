import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { LoadError } from '../components/LoadError';
import {
  BarChart3,
  GitCompareArrows,
  Plus,
  Trash2,
  ArrowLeftRight,
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect, type MoonlitSelectOption } from '../components/MoonlitSelect';
import type {
  AnalyticsResponse,
  CompareAnimeResponse,
  ScoredAnime,
  UserGoalItem,
} from '../types';

type InsightsTab = 'analytics' | 'compare';

interface Props {
  libraryItems: ScoredAnime[];
  onOpenAnime: (animeId: number) => void;
}

const INPUT_CLS =
  'h-10 w-full rounded-2xl border border-white/[0.09] bg-white/[0.03] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none';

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
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll 365-day heatmap to the most recent weeks on mobile/PWA
  useEffect(() => {
    const el = heatmapScrollRef.current;
    if (el && analytics?.heatmap?.length) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [analytics?.heatmap, tab]);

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

  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError(null);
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
    } catch (err) {
      setAnalytics(null); // never show the previous period's numbers under the new filter
      setAnalyticsError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoadingAnalytics(false);
    }
  }, [yearFilter, timePreset]);

  useEffect(() => {
    if (tab === 'analytics') loadAnalytics();
  }, [tab, loadAnalytics]);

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

  const currentYear = new Date().getFullYear();
  const yearChoices = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      {/* Editorial Header & Clean Segmented Control */}
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Insights
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Viewing analytics, goals, and side-by-side anime comparison
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Insights views"
          data-tour="insights-tabs"
          className="grid w-full grid-cols-2 rounded-full border border-white/[0.09] bg-white/[0.04] p-1 sm:inline-flex sm:w-auto"
        >
          {[
            { id: 'analytics' as const, label: 'Analytics', icon: BarChart3 },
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
                className={`ac-press inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
                  active ? 'bg-white text-[#060711] shadow-sm' : 'text-slate-400 hover:text-white'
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
        <div className="min-w-0 space-y-6 sm:space-y-8">
          {/* Single-Row Scrollable Timeframe Strip */}
          <div className="no-scrollbar flex w-full max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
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
                  className={`ac-press min-h-[34px] shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white/[0.14] text-white ring-1 ring-inset ring-white/[0.18]'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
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
                  className={`ac-press min-h-[34px] shrink-0 rounded-full px-3.5 text-xs font-medium tabular-nums transition-colors ${
                    active
                      ? 'bg-white/[0.14] text-white ring-1 ring-inset ring-white/[0.18]'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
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
                <div key={i} className="ac-skeleton h-20 rounded-2xl" />
              ))}
            </div>
          ) : analyticsError ? (
            <LoadError what="your analytics" detail={analyticsError} onRetry={loadAnalytics} />
          ) : analytics ? (
            <>
              {/* Calm Editorial KPI Strip */}
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.06] sm:grid-cols-3 lg:grid-cols-6">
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
                  <div key={kpi.label} className="min-w-0 bg-[#0B0D1C] p-4">
                    <div className="truncate text-xs text-slate-400">{kpi.label}</div>
                    <div className="mt-1.5 font-display text-2xl font-semibold text-white tabular-nums">
                      {kpi.value}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500 tabular-nums">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              {/* Hero Visualization: 365-Day Activity Heatmap + Evidence Observations */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <section className="ac-surface-card min-w-0 overflow-hidden p-4 sm:p-5 lg:col-span-2">
                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-semibold text-white">365-day activity</h2>
                      <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                        {analytics.streaks.activeDaysTotal} active days · est.{' '}
                        {analytics.watchTime?.estimatedHours ?? analytics.overview.estimatedHours}h total
                        {analytics.watchTime && analytics.watchTime.trackedEventCount > 0
                          ? ` · ${analytics.watchTime.trackedPlaybackHours}h tracked playback`
                          : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 text-[10px] text-slate-500">
                      <span>Less</span>
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-white/[0.05]" />
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-violet-500/30" />
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-violet-500/55" />
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-violet-400/80" />
                      <span className="h-2.5 w-2.5 rounded-[3px] bg-violet-300" />
                      <span>More</span>
                    </div>
                  </div>
                  {analytics.heatmap && analytics.heatmap.length > 0 && (
                    <div className="min-w-0 space-y-1.5">
                      <div
                        ref={heatmapScrollRef}
                        className="no-scrollbar w-full max-w-full overflow-x-auto pb-1"
                      >
                        <div className="grid w-max grid-flow-col grid-rows-7 gap-1">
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
                                className={`h-2.5 w-2.5 rounded-[3px] ${bg}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500 sm:hidden">
                        Showing most recent weeks · swipe left to view earlier months
                      </p>
                    </div>
                  )}
                </section>

                <section className="ac-surface-card min-w-0 overflow-hidden p-4 sm:p-5">
                  <h2 className="mb-3 font-display text-base font-semibold text-white">Observations</h2>
                  {analytics.observations && analytics.observations.length > 0 ? (
                    <div className="divide-y divide-white/[0.06]">
                      {analytics.observations.map((obs) => (
                        <div key={obs.id} className="min-w-0 py-2.5 first:pt-0 last:pb-0">
                          <p className="break-words text-xs leading-relaxed text-slate-200">{obs.text}</p>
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
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="ac-surface-card min-w-0 overflow-hidden p-4 sm:p-5">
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

                <section className="ac-surface-card min-w-0 overflow-hidden p-4 sm:p-5">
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
                <div className="ac-surface-card grid divide-y divide-white/[0.07] overflow-hidden md:grid-cols-3 md:divide-x md:divide-y-0">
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
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="min-w-0 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0B0D1C] p-4 sm:p-5">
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
                      aria-label="Goal target"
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

                <section className="min-w-0 overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0B0D1C] p-4 sm:p-5">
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
              <div className="grid grid-cols-1 divide-y divide-white/[0.07] overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0B0D1C] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                {[comparison.animeA, comparison.animeB].map((item) => (
                  <div key={item.id} className="flex min-w-0 gap-4 p-4 sm:p-5">
                    {item.poster_url && (
                      <img
                        src={item.poster_url}
                        alt={item.title}
                        className="h-32 w-[84px] shrink-0 rounded-2xl object-cover"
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
