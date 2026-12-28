import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  AlertTriangle,
  Compass,
  ShieldCheck,
  BookOpen,
  Layers,
} from 'lucide-react';
import type { RecommendationExplanation } from '../types';

interface Props {
  explanation?: RecommendationExplanation | null;
  matchScore?: number;
  defaultOpen?: boolean;
  compact?: boolean;
}

const MATCH_TIER_STYLES: Record<string, { label: string; cls: string }> = {
  strong: { label: 'Strong Match', cls: 'bg-emerald-500/20 text-emerald-200 ring-emerald-400/35' },
  moderate: { label: 'Moderate Match', cls: 'bg-violet-500/20 text-violet-200 ring-violet-400/35' },
  potential: { label: 'Potential Match', cls: 'bg-sky-500/20 text-sky-200 ring-sky-400/35' },
  exploratory: { label: 'Exploratory Pick', cls: 'bg-amber-500/20 text-amber-200 ring-amber-400/35' },
};

const CONFIDENCE_TIER_STYLES: Record<string, { label: string; cls: string }> = {
  high: { label: 'High Confidence', cls: 'text-emerald-300' },
  limited: { label: 'Limited Signal', cls: 'text-amber-300' },
  exploratory: { label: 'Discovery Signal', cls: 'text-sky-300' },
};

export function RecommendationExplanationDrawer({
  explanation,
  matchScore,
  defaultOpen = false,
  compact = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  if (!explanation) return null;

  const matchMeta = MATCH_TIER_STYLES[explanation.match_tier || 'moderate'] || MATCH_TIER_STYLES.moderate;
  const confMeta =
    CONFIDENCE_TIER_STYLES[explanation.confidence_tier || 'limited'] || CONFIDENCE_TIER_STYLES.limited;
  const narrative = explanation.narrative || explanation.why_selected;
  const dimensions = explanation.dimension_breakdown || [];
  const similar = explanation.similar_anime_reasoning || [];
  const prefSources: { label: string; source: 'explicit' | 'inferred' }[] = [
    ...(explanation.preference_sources?.explicit || []).map((label) => ({ label, source: 'explicit' as const })),
    ...(explanation.preference_sources?.inferred || []).map((label) => ({ label, source: 'inferred' as const })),
  ];

  return (
    <div className="rounded-2xl border border-white/[0.09] bg-black/35 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
          <span className="text-xs font-bold text-white">Why this pick?</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${matchMeta.cls}`}>
            {matchMeta.label}
          </span>
          {explanation.is_exploratory && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
              <Compass className="h-2.5 w-2.5" /> Beyond Usual
            </span>
          )}
          <span className={`text-[10px] font-semibold ${confMeta.cls}`}>
            · {confMeta.label}
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>

      {open && (
        <div className={`space-y-4 border-t border-white/[0.07] ${compact ? 'p-3' : 'p-4'}`}>
          {/* Grounded narrative */}
          <p className="text-xs leading-relaxed text-slate-200">{narrative}</p>

          {/* Confidence vs Predicted Match clarity */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2 text-[11px]">
            {matchScore !== undefined && (
              <div>
                <span className="text-slate-400">Predicted Fit: </span>
                <strong className="text-white tabular-nums">{matchScore}%</strong>
              </div>
            )}
            <div className="flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              <span className="text-slate-400">Evidence Confidence: </span>
              <strong className={confMeta.cls}>{explanation.confidence_label}</strong>
            </div>
            <div>
              <span className="text-slate-400">Style: </span>
              <strong className="capitalize text-slate-200">
                {explanation.recommendation_type || 'balanced'}
              </strong>
            </div>
          </div>

          {/* Explicit vs Inferred preferences */}
          {prefSources.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Matched Preferences (Explicit vs Inferred)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {prefSources.map((ps, idx) => (
                  <span
                    key={`${ps.label}-${idx}`}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                      ps.source === 'explicit'
                        ? 'bg-violet-500/20 text-violet-100 ring-violet-400/35'
                        : 'bg-white/[0.05] text-slate-200 ring-white/15'
                    }`}
                  >
                    <span>{ps.label}</span>
                    <span className="text-[9px] uppercase tracking-wider opacity-70">
                      {ps.source}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Understandable Relative Dimension Breakdown */}
          {dimensions.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Layers className="h-3 w-3" /> Score Contribution Breakdown
              </div>
              <div className="space-y-2">
                {dimensions.map((dim) => (
                  <div key={dim.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-200">{dim.label}</span>
                      <span
                        className={`text-[10px] font-bold capitalize ${
                          dim.direction === 'negative'
                            ? 'text-rose-300'
                            : dim.direction === 'positive'
                            ? 'text-emerald-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {dim.direction === 'negative' ? 'Penalty' : `${dim.strength} match`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full ${
                          dim.direction === 'negative'
                            ? 'bg-rose-400/80'
                            : dim.strength === 'strong'
                            ? 'bg-emerald-400/85'
                            : 'bg-violet-400/80'
                        }`}
                        style={{ width: `${Math.max(8, Math.min(100, dim.relativePct))}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-slate-400">{dim.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Similar-Anime Reasoning (Overlap + Differences + Why Despite Differences) */}
          {similar.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Because You Enjoyed
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {similar.slice(0, 2).map((sim) => (
                  <div
                    key={sim.id}
                    className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1 font-bold text-white">
                      <span className="truncate">{sim.title}</span>
                      <span className="shrink-0 rounded-full bg-violet-500/20 px-1.5 py-0.5 text-[10px] text-violet-200">
                        {sim.tier}
                      </span>
                    </div>
                    {sim.overlap.length > 0 && (
                      <p className="mt-1 text-emerald-200/90">
                        <strong>Shared:</strong> {sim.overlap.join(', ')}
                      </p>
                    )}
                    {sim.differences.length > 0 && (
                      <p className="mt-0.5 text-slate-400">
                        <strong>Different:</strong> {sim.differences.join(', ')}
                      </p>
                    )}
                    {sim.why_despite_differences && (
                      <p className="mt-1 text-[10px] italic text-slate-300">
                        {sim.why_despite_differences}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Influenced by Personal Notes */}
          {explanation.influenced_by_notes && explanation.influenced_by_notes.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <BookOpen className="h-3 w-3" /> Influenced by Your Written Notes
              </div>
              <div className="space-y-1.5">
                {explanation.influenced_by_notes.slice(0, 3).map((n, i) => (
                  <div
                    key={i}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                      n.polarity === 'negative'
                        ? 'bg-rose-500/10 text-rose-200'
                        : 'bg-emerald-500/10 text-emerald-200'
                    }`}
                  >
                    <span className="font-semibold">{n.sourceTitle}:</span> &ldquo;{n.snippet}&rdquo;
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Potential Conflicts */}
          {explanation.potential_conflicts && explanation.potential_conflicts.length > 0 && (
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
              <div className="mb-1 flex items-center gap-1.5 font-bold text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5" /> Potential Taste Caveats
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {explanation.potential_conflicts.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
