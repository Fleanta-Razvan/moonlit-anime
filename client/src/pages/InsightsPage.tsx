import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  BookOpen,
  GitCompareArrows,
  Flame,
  Clock,
  CheckCircle2,
  Target,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Search,
  Sparkles,
  Award,
  Calendar,
} from 'lucide-react';
import { api } from '../api';
import type {
  AnalyticsResponse,
  CompareAnimeResponse,
  JournalEntryItem,
  ScoredAnime,
  UserGoalItem,
  YearlyRetrospectiveResponse,
} from '../types';

type InsightsTab = 'analytics' | 'journal' | 'compare';

interface Props {
  libraryItems: ScoredAnime[];
  onOpenAnime: (animeId: number) => void;
}

export function InsightsPage({ libraryItems, onOpenAnime }: Props) {
  const [tab, setTab] = useState<InsightsTab>('analytics');

  // Analytics & Goals state
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [goals, setGoals] = useState<UserGoalItem[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalType, setGoalType] = useState<'anime_completed' | 'episodes_watched' | 'rewatches'>('anime_completed');
  const [goalTarget, setGoalTarget] = useState('24');
  const [creatingGoal, setCreatingGoal] = useState(false);

  // Journal & Retrospective state
  const [journalEntries, setJournalEntries] = useState<JournalEntryItem[]>([]);
  const [noteMatches, setNoteMatches] = useState<
    { anime_id: number; title: string; poster_url: string | null; personal_notes: string; liked_summary: string; disliked_summary: string }[]
  >([]);
  const [journalSearch, setJournalSearch] = useState('');
  const [hideSpoilers, setHideSpoilers] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<number>>(new Set());
  const [retroYear, setRetroYear] = useState(new Date().getFullYear());
  const [retro, setRetro] = useState<YearlyRetrospectiveResponse | null>(null);
  const [newEntryAnimeId, setNewEntryAnimeId] = useState<string>('');
  const [newEntryEp, setNewEntryEp] = useState<string>('');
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
  const [comparison, setComparison] = useState<CompareAnimeResponse | null>(null);
  const [loadingCompare, setLoadingCompare] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const [aRes, gRes] = await Promise.all([
        api.getAnalytics(yearFilter ? { year: yearFilter } : undefined),
        api.getGoals(),
      ]);
      setAnalytics(aRes);
      setGoals(gRes.goals || []);
    } catch {
      // handled gracefully
    } finally {
      setLoadingAnalytics(false);
    }
  }, [yearFilter]);

  const loadJournal = useCallback(async () => {
    try {
      const [jRes, rRes] = await Promise.all([
        api.getJournal({ search: journalSearch.trim() || undefined, includeSpoilers: !hideSpoilers }),
        api.getRetrospective(retroYear),
      ]);
      setJournalEntries(jRes.entries || []);
      setNoteMatches(jRes.noteMatches || []);
      setRetro(rRes);
    } catch {
      // ignore
    }
  }, [journalSearch, hideSpoilers, retroYear]);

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

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEntryBody.trim() && !newEntryTitle.trim()) return;
    setSavingEntry(true);
    try {
      await api.createJournalEntry({
        anime_id: newEntryAnimeId ? Number(newEntryAnimeId) : null,
        episode_number: newEntryEp ? Number(newEntryEp) : null,
        title: newEntryTitle.trim(),
        body: newEntryBody.trim(),
        mood_tag: newEntryMood.trim(),
        favorite_scene: newEntryScene.trim(),
        favorite_character: newEntryChar.trim(),
        has_spoiler: newEntrySpoiler,
      });
      setNewEntryTitle('');
      setNewEntryBody('');
      setNewEntryEp('');
      setNewEntryMood('');
      setNewEntryScene('');
      setNewEntryChar('');
      setNewEntrySpoiler(false);
      await loadJournal();
    } finally {
      setSavingEntry(false);
    }
  };

  const currentYear = new Date().getFullYear();
  const yearChoices = [currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

  return (
    <div className="pt-nav-safe mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      {/* Header & Sub-tab Switcher */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Insights & Personal Intelligence
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Real viewing analytics, spoiler-aware anime journal, yearly retrospectives, and side-by-side comparison.
          </p>
        </div>

        <div className="inline-flex rounded-full border border-white/[0.1] bg-white/[0.04] p-1">
          {[
            { id: 'analytics' as const, label: 'Analytics', icon: BarChart3 },
            { id: 'journal' as const, label: 'Journal', icon: BookOpen },
            { id: 'compare' as const, label: 'Compare', icon: GitCompareArrows },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`ac-press inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active ? 'bg-violet-500 text-white shadow-sm' : 'text-slate-300 hover:text-white'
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
        <div className="space-y-6">
          {/* Date Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Timeframe:</span>
            <button
              type="button"
              onClick={() => setYearFilter(null)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                yearFilter === null
                  ? 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40'
                  : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
              }`}
            >
              All Time
            </button>
            {yearChoices.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYearFilter(y)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                  yearFilter === y
                    ? 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40'
                    : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          {loadingAnalytics && !analytics ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="ac-skeleton h-24 rounded-2xl" />
              ))}
            </div>
          ) : analytics ? (
            <>
              {/* Overview KPI Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'Completed', value: analytics.overview.completedCount, sub: `${analytics.overview.totalAnime} total`, icon: CheckCircle2 },
                  { label: 'Episodes', value: analytics.overview.totalEpisodesWatched.toLocaleString(), sub: `${analytics.overview.totalRewatches} rewatches`, icon: Sparkles },
                  { label: 'Watch Time', value: `${analytics.overview.estimatedHours}h`, sub: `${analytics.overview.estimatedDays} days`, icon: Clock },
                  { label: 'Avg Rating', value: analytics.overview.averageRating !== null ? analytics.overview.averageRating.toFixed(2) : '—', sub: `${analytics.overview.ratingChangesCount} history edits`, icon: Award },
                  { label: 'Completion', value: `${analytics.overview.completionRatePct}%`, sub: `${analytics.overview.dropRatePct}% dropped`, icon: Target },
                  { label: 'Watch Streak', value: `${analytics.streaks.currentStreakDays}d`, sub: `Best: ${analytics.streaks.longestStreakDays}d`, icon: Flame },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div
                      key={kpi.label}
                      className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                        <span>{kpi.label}</span>
                        <Icon className="h-3.5 w-3.5 text-violet-400" />
                      </div>
                      <div className="mt-2 font-display text-2xl font-extrabold text-white tabular-nums">
                        {kpi.value}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">{kpi.sub}</div>
                    </div>
                  );
                })}
              </div>

              {/* Completion Goals + Personal Records */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                      <Target className="h-4 w-4 text-violet-400" />
                      Completion Goals
                    </h2>
                    <span className="text-xs text-slate-400">{goals.length} active</span>
                  </div>

                  <div className="space-y-3">
                    {goals.map((g) => (
                      <div key={g.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-white">{g.title}</div>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {g.current_value} / {g.target_value} ({g.progress_pct}%) {g.year ? `· ${g.year}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteGoal(g.id);
                              loadAnalytics();
                            }}
                            aria-label={`Delete goal ${g.title}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full ${g.achieved ? 'bg-emerald-400' : 'bg-violet-500'}`}
                            style={{ width: `${Math.min(100, g.progress_pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {goals.length === 0 && (
                      <p className="text-xs text-slate-400">Set an annual watch goal to track your momentum.</p>
                    )}
                  </div>

                  <form onSubmit={handleCreateGoal} className="mt-4 flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={goalTitle}
                      onChange={(e) => setGoalTitle(e.target.value)}
                      placeholder="e.g., Finish 24 anime this year"
                      className="min-w-[160px] flex-1 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                    />
                    <select
                      value={goalType}
                      onChange={(e) => setGoalType(e.target.value as typeof goalType)}
                      className="ac-select rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 py-2 text-xs text-white"
                    >
                      <option value="anime_completed">Anime</option>
                      <option value="episodes_watched">Episodes</option>
                      <option value="rewatches">Rewatches</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={goalTarget}
                      onChange={(e) => setGoalTarget(e.target.value)}
                      className="w-20 rounded-xl border border-white/[0.1] bg-white/[0.04] px-2.5 py-2 text-xs text-white tabular-nums"
                    />
                    <button
                      type="submit"
                      disabled={creatingGoal || !goalTitle.trim()}
                      className="ac-press inline-flex items-center gap-1 rounded-xl bg-violet-500 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </form>
                </div>

                {/* Personal Records & Rec Performance */}
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                  <h2 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-white">
                    <Award className="h-4 w-4 text-amber-400" />
                    Personal Records & AI Accuracy
                  </h2>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {analytics.personalRecords.highestRated && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.highestRated!.id)}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left hover:border-violet-400/40"
                      >
                        <div className="text-[11px] text-slate-400">Highest Rated</div>
                        <div className="mt-0.5 truncate text-sm font-bold text-white">
                          {analytics.personalRecords.highestRated.title}
                        </div>
                        <div className="text-xs font-semibold text-amber-300 tabular-nums">
                          ★ {analytics.personalRecords.highestRated.rating}/10
                        </div>
                      </button>
                    )}
                    {analytics.personalRecords.longestAnime && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.longestAnime!.id)}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left hover:border-violet-400/40"
                      >
                        <div className="text-[11px] text-slate-400">Longest Journey</div>
                        <div className="mt-0.5 truncate text-sm font-bold text-white">
                          {analytics.personalRecords.longestAnime.title}
                        </div>
                        <div className="text-xs font-semibold text-violet-300 tabular-nums">
                          {analytics.personalRecords.longestAnime.episodes} episodes
                        </div>
                      </button>
                    )}
                    {analytics.personalRecords.mostRewatched && (
                      <button
                        type="button"
                        onClick={() => onOpenAnime(analytics.personalRecords.mostRewatched!.id)}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left hover:border-violet-400/40"
                      >
                        <div className="text-[11px] text-slate-400">Most Rewatched</div>
                        <div className="mt-0.5 truncate text-sm font-bold text-white">
                          {analytics.personalRecords.mostRewatched.title}
                        </div>
                        <div className="text-xs font-semibold text-emerald-300 tabular-nums">
                          {analytics.personalRecords.mostRewatched.rewatches} rewatches
                        </div>
                      </button>
                    )}
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                      <div className="text-[11px] text-slate-400">Recommendation Hit Rate</div>
                      <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                        {analytics.recommendationPerformance.hitRatePct !== null
                          ? `${analytics.recommendationPerformance.hitRatePct}%`
                          : 'No feedback yet'}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {analytics.recommendationPerformance.excellent} hits · {analytics.recommendationPerformance.totalFeedback} rated
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Genre Distribution & Rating Histogram */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                  <h2 className="mb-3 font-display text-base font-bold text-white">Top Genres</h2>
                  <div className="space-y-2.5">
                    {analytics.distributions.genres.slice(0, 10).map((g) => {
                      const max = analytics.distributions.genres[0]?.count || 1;
                      return (
                        <div key={g.name}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-200">{g.name}</span>
                            <span className="text-slate-400 tabular-nums">
                              {g.count} shows {g.avgRating ? `· ★ ${g.avgRating}` : ''}
                            </span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-violet-500/80"
                              style={{ width: `${Math.max(4, Math.round((g.count / max) * 100))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {analytics.distributions.genres.length === 0 && (
                      <p className="text-xs text-slate-400">No genre data yet.</p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                  <h2 className="mb-3 font-display text-base font-bold text-white">Tier & Rating Breakdown</h2>
                  <div className="mb-4 flex flex-wrap gap-2">
                    {analytics.distributions.tiers.map((t) => (
                      <div
                        key={t.tier}
                        className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-center"
                      >
                        <div className="text-[11px] font-bold text-violet-300">{t.tier}</div>
                        <div className="text-base font-extrabold text-white tabular-nums">{t.count}</div>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {analytics.distributions.ratings.map((r) => {
                      const maxR = Math.max(1, ...analytics.distributions.ratings.map((x) => x.count));
                      return (
                        <div key={r.bucket} className="flex items-center gap-3 text-xs">
                          <span className="w-10 font-mono text-slate-400 tabular-nums">{r.bucket}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-amber-400/80"
                              style={{ width: `${Math.round((r.count / maxR) * 100)}%` }}
                            />
                          </div>
                          <span className="w-8 text-right font-semibold text-slate-300 tabular-nums">{r.count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ============================ JOURNAL TAB ============================ */}
      {tab === 'journal' && (
        <div className="space-y-6">
          {/* Yearly Retrospective Banner */}
          {retro && (
            <div className="rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-500/15 via-white/[0.03] to-sky-500/10 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-300">
                    <Calendar className="h-3.5 w-3.5" />
                    {retro.year} Viewing Retrospective
                  </div>
                  <div className="mt-1 text-lg font-extrabold text-white tabular-nums">
                    {retro.completedCount} completed · {retro.episodesWatched} episodes · {retro.estimatedHours}h watched
                    {retro.topGenre ? ` · Top genre: ${retro.topGenre}` : ''}
                  </div>
                </div>
                <select
                  value={retroYear}
                  onChange={(e) => setRetroYear(Number(e.target.value))}
                  className="ac-select rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {yearChoices.map((y) => (
                    <option key={y} value={y}>
                      {y} Retrospective
                    </option>
                  ))}
                </select>
              </div>
              {retro.topAnime.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {retro.topAnime.slice(0, 5).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onOpenAnime(a.id)}
                      className="rounded-full border border-white/[0.1] bg-white/[0.05] px-3 py-1 text-xs font-medium text-slate-200 hover:border-violet-400/50"
                    >
                      {a.title} {a.tier ? `(${a.tier})` : a.personal_rating ? `(★${a.personal_rating})` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* New Entry Composer */}
          <form
            onSubmit={handleCreateJournal}
            className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5"
          >
            <h2 className="font-display text-base font-bold text-white">Write a Journal Entry</h2>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <select
                value={newEntryAnimeId}
                onChange={(e) => setNewEntryAnimeId(e.target.value)}
                className="ac-select rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white"
              >
                <option value="">General entry (no specific anime)</option>
                {libraryItems.slice(0, 250).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={newEntryEp}
                onChange={(e) => setNewEntryEp(e.target.value)}
                placeholder="Episode # (optional)"
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
              />
              <input
                type="text"
                value={newEntryMood}
                onChange={(e) => setNewEntryMood(e.target.value)}
                placeholder="Mood tag (e.g., cathartic, cozy)"
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <input
              type="text"
              value={newEntryTitle}
              onChange={(e) => setNewEntryTitle(e.target.value)}
              placeholder="Headline or episode reaction title…"
              className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
            <textarea
              rows={3}
              value={newEntryBody}
              onChange={(e) => setNewEntryBody(e.target.value)}
              placeholder="What stood out about the characters, pacing, dialogue, or emotional payoff?"
              className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
            />
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={newEntryScene}
                onChange={(e) => setNewEntryScene(e.target.value)}
                placeholder="Favorite scene (optional)"
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
              />
              <input
                type="text"
                value={newEntryChar}
                onChange={(e) => setNewEntryChar(e.target.value)}
                placeholder="Favorite character (optional)"
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={newEntrySpoiler}
                  onChange={(e) => setNewEntrySpoiler(e.target.checked)}
                  className="rounded border-white/20 bg-white/10 accent-violet-500"
                />
                Contains spoilers (blur by default)
              </label>
              <button
                type="submit"
                disabled={savingEntry || (!newEntryBody.trim() && !newEntryTitle.trim())}
                className="ac-press inline-flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Save Entry
              </button>
            </div>
          </form>

          {/* Search & Spoiler Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={journalSearch}
                onChange={(e) => setJournalSearch(e.target.value)}
                placeholder="Full-text search across journal entries & anime notes…"
                className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setHideSpoilers((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                hideSpoilers
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-300'
              }`}
            >
              {hideSpoilers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {hideSpoilers ? 'Spoilers Hidden' : 'Show Spoilers'}
            </button>
          </div>

          {/* Matching Anime Notes from Full-Text Search */}
          {noteMatches.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Matching Personal Anime Notes ({noteMatches.length})
              </h3>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {noteMatches.map((m) => (
                  <button
                    key={m.anime_id}
                    type="button"
                    onClick={() => onOpenAnime(m.anime_id)}
                    className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3 text-left hover:border-violet-400/40"
                  >
                    <div className="text-sm font-bold text-white">{m.title}</div>
                    {m.liked_summary && <p className="mt-1 line-clamp-2 text-xs text-emerald-300/90">+ {m.liked_summary}</p>}
                    {m.disliked_summary && <p className="mt-0.5 line-clamp-2 text-xs text-rose-300/90">− {m.disliked_summary}</p>}
                    {m.personal_notes && <p className="mt-0.5 line-clamp-2 text-xs text-slate-300">{m.personal_notes}</p>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Journal Feed */}
          <div className="space-y-3">
            {journalEntries.map((entry) => {
              const blurred = entry.has_spoiler && !revealedSpoilers.has(entry.id);
              return (
                <article
                  key={entry.id}
                  className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.anime_title && entry.anime_id && (
                          <button
                            type="button"
                            onClick={() => onOpenAnime(entry.anime_id!)}
                            className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/30"
                          >
                            {entry.anime_title}
                            {entry.episode_number ? ` · Ep ${entry.episode_number}` : ''}
                          </button>
                        )}
                        {entry.mood_tag && (
                          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-slate-300">
                            {entry.mood_tag}
                          </span>
                        )}
                        {entry.has_spoiler && (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                            Spoiler
                          </span>
                        )}
                      </div>
                      {entry.title && <h3 className="mt-1.5 text-sm font-bold text-white">{entry.title}</h3>}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteJournalEntry(entry.id);
                        loadJournal();
                      }}
                      aria-label="Delete journal entry"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {blurred ? (
                    <button
                      type="button"
                      onClick={() => setRevealedSpoilers((prev) => new Set([...prev, entry.id]))}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200"
                    >
                      <Eye className="h-3.5 w-3.5" /> Click to reveal spoiler entry
                    </button>
                  ) : (
                    <>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-200">{entry.body}</p>
                      {(entry.favorite_scene || entry.favorite_character) && (
                        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
                          {entry.favorite_scene && <span>Favorite scene: <strong className="text-slate-200">{entry.favorite_scene}</strong></span>}
                          {entry.favorite_character && <span>Favorite character: <strong className="text-slate-200">{entry.favorite_character}</strong></span>}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
            {journalEntries.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/[0.1] p-8 text-center text-sm text-slate-400">
                No journal entries yet. Record episode reactions, favorite scenes, and reflections above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================ COMPARE TAB ============================ */}
      {tab === 'compare' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <select
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
              className="ac-select min-w-[200px] flex-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 py-2.5 text-sm text-white"
            >
              <option value="">Select Anime A…</option>
              {libraryItems.slice(0, 400).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} {a.tier ? `[${a.tier}]` : ''}
                </option>
              ))}
            </select>
            <span className="text-xs font-bold uppercase text-slate-400">vs</span>
            <select
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
              className="ac-select min-w-[200px] flex-1 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 py-2.5 text-sm text-white"
            >
              <option value="">Select Anime B…</option>
              {libraryItems.slice(0, 400).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} {a.tier ? `[${a.tier}]` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={runCompare}
              disabled={loadingCompare}
              className="ac-press rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {loadingCompare ? 'Comparing…' : 'Compare'}
            </button>
          </div>

          {compareError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {compareError}
            </div>
          )}

          {comparison && (
            <div className="space-y-4">
              {/* Verdict & Compatibility */}
              <div className="rounded-2xl border border-violet-400/25 bg-violet-500/10 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
                      Taste Compatibility & Comparison Verdict
                    </div>
                    <p className="mt-1 text-base font-bold text-white">{comparison.verdict}</p>
                  </div>
                  <div className="rounded-2xl bg-white/[0.08] px-4 py-2 text-center">
                    <div className="text-[10px] font-bold uppercase text-slate-300">Similarity</div>
                    <div className="font-display text-2xl font-extrabold text-violet-200 tabular-nums">
                      {comparison.compatibilityPct}%
                    </div>
                  </div>
                </div>
                {comparison.differences.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-slate-200">
                    {comparison.differences.map((d, i) => (
                      <li key={i}>• {d}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Side-by-Side Cards */}
              <div className="grid gap-4 sm:grid-cols-2">
                {[comparison.animeA, comparison.animeB].map((item) => (
                  <div
                    key={item.id}
                    className="flex gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4"
                  >
                    {item.poster_url && (
                      <img
                        src={item.poster_url}
                        alt={item.title}
                        className="h-32 w-22 shrink-0 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenAnime(item.id)}
                        className="text-left font-display text-base font-bold text-white hover:text-violet-300"
                      >
                        {item.title}
                      </button>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-slate-400">
                        <span>{item.format}</span>
                        {item.release_year && <span>· {item.release_year}</span>}
                        {item.episodes_total && <span>· {item.episodes_total} eps</span>}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
                        {item.tier && (
                          <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-violet-200">
                            Tier {item.tier}
                          </span>
                        )}
                        {item.personal_rating !== null && (
                          <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-200 tabular-nums">
                            ★ {item.personal_rating}/10
                          </span>
                        )}
                      </div>
                      {item.liked_summary && (
                        <p className="mt-2 line-clamp-2 text-xs text-emerald-300">+ {item.liked_summary}</p>
                      )}
                      {item.disliked_summary && (
                        <p className="mt-1 line-clamp-2 text-xs text-rose-300">− {item.disliked_summary}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Sub-rating breakdown table */}
              {comparison.subRatingComparison.length > 0 && (
                <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <h3 className="mb-3 text-sm font-bold text-white">Sub-Rating Dimension Breakdown</h3>
                  <div className="space-y-2">
                    {comparison.subRatingComparison.map((row) => (
                      <div key={row.criterion} className="grid grid-cols-4 items-center gap-2 text-xs">
                        <span className="font-medium text-slate-300">{row.criterion}</span>
                        <span className="text-right font-semibold text-white tabular-nums">
                          {row.scoreA ?? '—'}
                        </span>
                        <span className="text-right font-semibold text-white tabular-nums">
                          {row.scoreB ?? '—'}
                        </span>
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
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default InsightsPage;
