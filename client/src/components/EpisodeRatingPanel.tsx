import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Sparkles, X, TrendingUp, TrendingDown, Minus, Check, Star, RotateCcw } from 'lucide-react';
import type { EpisodeProgress, LivePrediction, ScoredAnime } from '../types';
import { api } from '../api';
import { TierPill } from './TierBadges';

interface Props {
  anime: ScoredAnime;
  episodes: EpisodeProgress[];
  prediction: LivePrediction;
  onRatingChanged: (payload: {
    anime: ScoredAnime;
    episodes: EpisodeProgress[];
    prediction: LivePrediction;
  }) => void;
  onSignalDismissed: (prediction: LivePrediction) => void;
}

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function scoreTone(score: number) {
  if (score <= 3) return 'bg-rose-500/15 text-rose-200 hover:bg-rose-500/30 ring-rose-400/35';
  if (score <= 6) return 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/30 ring-amber-400/35';
  if (score <= 8) return 'bg-violet-500/20 text-violet-100 hover:bg-violet-500/35 ring-violet-400/40';
  return 'bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/35 ring-emerald-400/40';
}

function selectedTone(score: number) {
  if (score <= 3) return 'bg-rose-500 text-white ring-2 ring-rose-300 shadow-lg shadow-rose-500/25';
  if (score <= 6) return 'bg-amber-400 text-[#07090D] ring-2 ring-amber-200 shadow-lg shadow-amber-500/25';
  if (score <= 8) return 'bg-violet-500 text-white ring-2 ring-violet-200 shadow-lg shadow-violet-500/30';
  return 'bg-emerald-500 text-[#07090D] ring-2 ring-emerald-200 shadow-lg shadow-emerald-500/25';
}

function buildChartPath(points: { x: number; y: number }[]) {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

/** Hand-rolled lightweight SVG: actual 1–10 curve + 3-episode forecast with widening band. */
function EpisodeCurveChart({
  episodes,
  prediction,
  season,
}: {
  episodes: EpisodeProgress[];
  prediction: LivePrediction;
  season: number;
}) {
  const actual = episodes
    .filter(
      (e) =>
        Number(e.season_number) === season &&
        e.rating !== null &&
        e.rating !== undefined &&
        Number.isFinite(Number(e.rating))
    )
    .map((e) => ({ x: Number(e.episode_number), y: Number(e.rating), label: `E${e.episode_number}` }))
    .sort((a, b) => a.x - b.x);
  const forecast = prediction.forecast || [];
  const hasData = actual.length > 0 || forecast.length > 0;

  if (!hasData) {
    return (
      <div className="flex h-[150px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/10 bg-[#07090D]/60 text-center">
        <Activity className="h-5 w-5 text-violet-400/70" />
        <p className="text-xs font-semibold text-slate-300">Rate Ep 1 to start your 1–10 curve</p>
        <p className="text-[11px] text-slate-500">Your scores teach the taste engine in real time.</p>
      </div>
    );
  }

  const W = 620;
  const H = 180;
  const padL = 34;
  const padR = 18;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const toY = (v: number) => padT + plotH * (1 - (Math.max(1, Math.min(10, v)) - 1) / 9);
  const allX = [...actual.map((p) => p.x), ...forecast.map((p) => p.episode_number)];
  const minX = Math.max(1, Math.min(...allX) - 1);
  const maxX = Math.max(minX + 5, Math.max(...allX) + 1);
  const toX = (v: number) => padL + ((v - minX) / (maxX - minX)) * plotW;

  const actualPts = actual.map((p) => ({
    ...p,
    epNum: p.x,
    rating: p.y,
    x: toX(p.x),
    y: toY(p.y),
  }));
  const forecastPts = forecast.map((p) => ({ ...p, x: toX(p.episode_number), y: toY(p.predicted) }));

  const anchorX = actualPts.length
    ? actualPts[actualPts.length - 1].x
    : padL + (forecastPts[0]?.x ?? padL) - 24;
  const anchorY = actualPts.length
    ? actualPts[actualPts.length - 1].y
    : toY(forecastPts[0]?.predicted ?? 6.5);
  const linePts = [...actualPts, ...forecastPts];
  const bandTop = [
    { x: anchorX, y: anchorY },
    ...forecastPts.map((p) => ({ x: p.x, y: toY(p.high) })),
  ];
  const bandBottom = [
    ...forecastPts.map((p) => ({ x: p.x, y: toY(p.low) })).reverse(),
    { x: anchorX, y: anchorY },
  ];
  const bandPath = `${buildChartPath(bandTop)} L${bandBottom.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L')} Z`;
  const areaPath = actualPts.length > 1
    ? `${buildChartPath(actualPts)} L${actualPts[actualPts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${actualPts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
    : '';

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[180px] w-full" role="img" aria-label="Episode 1–10 ratings and next 3 episode predictions">
      <defs>
        <linearGradient id="ac-ep-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[2, 5, 8, 10].map((tick) => (
        <g key={tick}>
          <line x1={padL} x2={W - padR} y1={toY(tick)} y2={toY(tick)} stroke="#ffffff" strokeOpacity="0.08" strokeDasharray="3 4" />
          <text x={padL - 6} y={toY(tick) + 3} textAnchor="end" fill="#64748B" fontSize="9" fontWeight="600">{tick}</text>
        </g>
      ))}
      {areaPath && <path d={areaPath} fill="url(#ac-ep-area)" />}
      {forecastPts.length > 0 && <path d={bandPath} fill="#A78BFA" fillOpacity="0.12" />}
      {actualPts.length > 1 && (
        <path d={buildChartPath(actualPts)} fill="none" stroke="#A78BFA" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {forecastPts.length > 0 && linePts.length > 1 && (
        <path
          d={buildChartPath([{ x: anchorX, y: anchorY }, ...forecastPts])}
          fill="none"
          stroke="#C4B5FD"
          strokeWidth="2"
          strokeDasharray="5 4"
          strokeLinecap="round"
        />
      )}
      {actualPts.map((p) => (
        <g key={`a-${p.label}`}>
          <circle cx={p.x} cy={p.y} r="4" fill="#A78BFA" stroke="#0D111A" strokeWidth="1.5" />
          <text x={p.x} y={p.y - 9} textAnchor="middle" fill="#EDE9FE" fontSize="10" fontWeight="700">{p.rating.toFixed(0)}</text>
          <text x={p.x} y={H - 8} textAnchor="middle" fill="#94A3B8" fontSize="9">{p.label}</text>
        </g>
      ))}
      {forecastPts.map((p) => (
        <g key={`f-${p.label}`}>
          <circle cx={p.x} cy={p.y} r="3.5" fill="#0D111A" stroke="#C4B5FD" strokeWidth="2" />
          <text x={p.x} y={p.y - 9} textAnchor="middle" fill="#C4B5FD" fontSize="9.5" fontWeight="700">{p.predicted.toFixed(1)}</text>
          <text x={p.x} y={H - 8} textAnchor="middle" fill="#A78BFA" fontSize="9">E{p.episode_number}</text>
        </g>
      ))}
    </svg>
  );
}

export const EpisodeRatingPanel = React.memo(function EpisodeRatingPanel({
  anime,
  episodes,
  prediction,
  onRatingChanged,
  onSignalDismissed,
}: Props) {
  const [open, setOpen] = useState(true);
  const [selectedEp, setSelectedEp] = useState<number | null>(null);
  const [showAllChips, setShowAllChips] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [resettingCalib, setResettingCalib] = useState(false);
  const heroRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedEp(null);
    setShowAllChips(false);
    setError(null);
    setFeedback(null);
  }, [anime.id]);

  const season = Number(anime.current_season || 1);
  const watched = Number(anime.episodes_watched || 0);
  const nextEp = watched + 1;
  // Only the current "Up next" episode or already watched episodes can be scored.
  const activeEp = selectedEp !== null && selectedEp >= 1 && selectedEp <= nextEp ? selectedEp : nextEp;
  const ratingByEp = new Map<number, number>();
  for (const e of episodes) {
    if (
      Number(e.season_number) === season &&
      e.rating !== null &&
      e.rating !== undefined &&
      Number.isFinite(Number(e.rating))
    ) {
      ratingByEp.set(Number(e.episode_number), Number(e.rating));
    }
  }
  const activeRating = ratingByEp.has(activeEp) ? ratingByEp.get(activeEp)! : null;

  const episodeNumbers = Array.from({ length: Math.max(1, nextEp) }, (_, i) => i + 1);
  const visibleChips = showAllChips ? episodeNumbers : episodeNumbers.slice(-10);

  async function rate(episodeNumber: number, rating: number | null) {
    const key = `${episodeNumber}:${rating}`;
    setBusyKey(key);
    setError(null);
    setFeedback(null);
    try {
      const r = await api.rateEpisode(anime.id, { season_number: season, episode_number: episodeNumber, rating });
      const newWatched = Number(r.anime?.episodes_watched ?? watched);
      setSelectedEp(null); // follow auto-advance to the new "Up next"
      setFeedback(
        rating === null
          ? `Cleared your score for Ep ${episodeNumber}.`
          : `Ep ${episodeNumber} saved as ${rating}/10 · ${newWatched + 1 <= (anime.episodes_total || Infinity) ? `Ep ${newWatched + 1} is up next` : 'Series complete'}`
      );
      onRatingChanged(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save episode rating');
    } finally {
      setBusyKey(null);
    }
  }

  function pickEpisode(ep: number) {
    setSelectedEp(ep === nextEp ? null : ep);
    setFeedback(null);
    setError(null);
    setTimeout(() => heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
  }

  async function dismiss(signalId?: number) {
    if (!signalId) return;
    setDismissing(signalId);
    setError(null);
    try {
      const r = await api.dismissSignal(anime.id, signalId);
      onSignalDismissed(r.prediction);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not dismiss signal');
    } finally {
      setDismissing(null);
    }
  }

  async function handleResetDismissed() {
    setResettingCalib(true);
    setError(null);
    try {
      await api.resetSignalCalibration();
      const refreshed = await api.getLivePrediction(anime.id);
      onSignalDismissed(refreshed);
      setFeedback('Restored dismissed note signals.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset dismissed signals');
    } finally {
      setResettingCalib(false);
    }
  }

  const stats = prediction.episode_stats;
  const priorScore = Math.max(1, Math.min(10, 1 + (prediction.anchor_match_score || 60) / 11.1));
  const avgDelta = stats.avg !== null ? Number((stats.avg - priorScore).toFixed(1)) : null;
  const trendIcon = stats.trend === 'rising'
    ? <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
    : stats.trend === 'falling'
    ? <TrendingDown className="h-3.5 w-3.5 text-rose-400" />
    : <Minus className="h-3.5 w-3.5 text-slate-400" />;
  const activeSignals = (prediction.active_signals || []).filter((s) => !s.dismissed);
  const dismissedCount = (prediction.signals || []).filter((s) => Boolean(s.dismissed)).length;
  const chipTone = (s: number) => s <= 3 ? 'text-rose-300' : s <= 6 ? 'text-amber-300' : s <= 8 ? 'text-violet-300' : 'text-emerald-300';

  return (
    <div className="space-y-4 rounded-2xl border border-violet-500/25 bg-violet-500/[0.05] p-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Star className="h-4 w-4 text-violet-300" />
          <span className="text-xs font-bold uppercase tracking-wider text-violet-200">Rate Episodes & Live Prediction</span>
          <TierPill tier={prediction.predicted_tier} label={`Pred: ${prediction.predicted_tier} · ${prediction.match_score}%`} />
          <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold text-slate-200">
            {prediction.confidence}% · {prediction.confidence_label}
          </span>
        </div>
        {open ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
      </button>

      {open && (
        <div className="space-y-4">
          {/* 1. Focused episode scoring card — one clear task at a time */}
          <div ref={heroRef} className="space-y-3 rounded-[20px] border border-white/[0.08] bg-[#060711]/85 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-violet-300">
                  {activeEp === nextEp ? (activeRating !== null ? 'Up next · already rated' : 'Just finished an episode?') : 'Edit an episode score'}
                </p>
                <h4 className="text-lg font-extrabold text-white">
                  Episode {activeEp}
                  <span className="ml-1.5 text-xs font-semibold text-slate-400">· S{season}</span>
                </h4>
                <p className="text-[11px] text-slate-400">
                  {activeRating !== null
                    ? `Your score: ${activeRating}/10 · tap any number to change`
                    : 'Tap a number from 1 to 10 — your score saves instantly'}
                </p>
              </div>
              {activeEp !== nextEp && (
                <button
                  type="button"
                  onClick={() => pickEpisode(nextEp)}
                  className="ac-press inline-flex min-h-[36px] items-center rounded-lg bg-white/[0.06] px-2.5 text-[11px] font-bold text-violet-200 ring-1 ring-inset ring-white/10 hover:bg-white/[0.12]"
                >
                  Go to Ep {nextEp}
                </button>
              )}
            </div>

            {/* Quick episode switcher */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Jump to episode
                </span>
                {episodeNumbers.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllChips((v) => !v)}
                    className="ac-press inline-flex min-h-[32px] items-center rounded-lg px-2 text-[10px] font-semibold text-violet-300 hover:bg-white/[0.06] hover:text-violet-200"
                  >
                    {showAllChips ? 'Show recent' : `Show all ${episodeNumbers.length}`}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {visibleChips.map((ep) => {
                  const value = ratingByEp.has(ep) ? ratingByEp.get(ep)! : null;
                  const isNext = ep === nextEp;
                  const isActive = ep === activeEp;
                  return (
                    <button
                      key={ep}
                      type="button"
                      aria-label={`Select episode ${ep}${value !== null ? `, rated ${value} out of 10` : ''}`}
                      aria-pressed={isActive}
                      onClick={() => pickEpisode(ep)}
                      className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition ${
                        isActive
                          ? 'bg-violet-500 text-white shadow shadow-violet-500/25'
                          : isNext
                          ? 'bg-violet-500/15 text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/25'
                          : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.12]'
                      }`}
                    >
                      Ep {ep}
                      {value !== null ? (
                        <span className={`${isActive ? 'text-white' : chipTone(value)}`}>· {value}</span>
                      ) : (
                        <span className="text-[9px] font-medium opacity-70">{isNext ? 'up next' : 'unrated'}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Large, finger-friendly 1–10 scale (2 rows of 5 on phones) */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                {SCORES.map((score) => {
                  const selected = activeRating === score;
                  return (
                    <button
                      key={score}
                      type="button"
                      aria-label={`Rate episode ${activeEp} ${score} out of 10`}
                      aria-pressed={selected}
                      disabled={busyKey !== null}
                      onClick={() => rate(activeEp, score)}
                      className={`flex h-11 items-center justify-center rounded-xl text-sm font-extrabold ring-1 ring-inset transition ac-press disabled:opacity-45 ${
                        selected ? selectedTone(score) : `${scoreTone(score)}`
                      }`}
                    >
                      {score}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between px-0.5 text-[10px] font-medium text-slate-500">
                <span>1 · Not for me</span>
                <span>5 · Mixed</span>
                <span>10 · Instant classic</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-slate-500">
                Saving a score marks that episode watched and advances “Up next” automatically.
              </p>
              {activeRating !== null && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => rate(activeEp, null)}
                  className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[10px] font-semibold text-slate-400 hover:bg-white/[0.08] hover:text-rose-300 disabled:opacity-40"
                >
                  <X className="h-3 w-3" /> Clear Ep {activeEp} score
                </button>
              )}
            </div>

            {feedback && (
              <p className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-500/25">
                <Check className="h-3.5 w-3.5" /> {feedback}
              </p>
            )}
            {error && <p className="text-[11px] font-semibold text-rose-300">{error}</p>}
          </div>

          {/* 2. Live prediction + confidence */}
          <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#07090D]/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Live Taste Prediction
                </span>
                {prediction.early_signal && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[9px] font-bold text-amber-300 ring-1 ring-inset ring-amber-500/30">
                    Early signal
                  </span>
                )}
              </div>
              <span className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                {trendIcon}
                {stats.rated_count > 0
                  ? `${stats.rated_count} rated · ${stats.avg}/10 · ${stats.trend}`
                  : 'Based on S/A+ anchors'}
                {avgDelta !== null && Math.abs(avgDelta) >= 0.3 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      avgDelta > 0
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {avgDelta > 0 ? `+${avgDelta}` : avgDelta} vs prior
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#A78BFA]"
                  style={{ width: `${Math.max(4, Math.min(100, prediction.confidence))}%` }}
                />
              </div>
              <span className="text-[10px] font-bold text-slate-300">{prediction.confidence}% confidence</span>
            </div>
            <ul className="space-y-1">
              {(prediction.top_reasons || []).map((reason, i) => (
                <li key={i} className="text-[11px] leading-snug text-slate-300">• {reason}</li>
              ))}
            </ul>
          </div>

          {/* 3. Trajectory chart above signal chips */}
          <div className="rounded-xl border border-white/[0.07] bg-[#07090D]/60 p-2">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1 px-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                1–10 Score Trajectory
              </span>
              <span className="text-[10px] text-violet-300/80">Solid = your scores · Dashed + band = next 3 eps</span>
            </div>
            <EpisodeCurveChart episodes={episodes} prediction={prediction} season={season} />
          </div>

          {/* 4. Dismissible note-signal chips */}
          {(activeSignals.length > 0 || dismissedCount > 0) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Signals learned from your notes
                </p>
                {dismissedCount > 0 && (
                  <button
                    type="button"
                    disabled={resettingCalib}
                    onClick={handleResetDismissed}
                    className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-violet-300 hover:bg-white/[0.06] disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore {dismissedCount} dismissed
                  </button>
                )}
              </div>
              {activeSignals.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activeSignals.map((s) => (
                    <span
                      key={s.id ?? `${s.signal_key}-${s.source_field}`}
                      className={`inline-flex items-center gap-1 rounded-full pl-2.5 pr-1 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                        s.direction === 1
                          ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25'
                          : 'bg-rose-500/10 text-rose-300 ring-rose-500/25'
                      }`}
                    >
                      {s.direction === 1 ? '+' : '−'} {s.label}
                      <span className="text-[9px] opacity-60">{s.source}</span>
                      <button
                        type="button"
                        aria-label={`Dismiss ${s.label}`}
                        disabled={dismissing === s.id}
                        onClick={() => dismiss(s.id)}
                        className="ml-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
