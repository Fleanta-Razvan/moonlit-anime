import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  AlertTriangle,
  Compass,
  ShieldCheck,
  BookOpen,
} from 'lucide-react';
import type { RecommendationExplanation } from '../types';

interface Props {
  explanation?: RecommendationExplanation | null;
  matchScore?: number;
  defaultOpen?: boolean;
  compact?: boolean;
  /** Render flat editorial sections without an outer card/toggle wrapper (e.g. inside a SheetModal) */
  embedded?: boolean;
}

const MATCH_TIER_LABELS: Record<string, string> = {
  strong: 'Strong match',
  moderate: 'Good match',
  potential: 'Potential match',
  exploratory: 'Exploratory pick',
};

const CONFIDENCE_LABELS: Record<string, string> = {
  high: 'High confidence',
  limited: 'Limited signal',
  exploratory: 'Discovery signal',
};

export function RecommendationExplanationDrawer({
  explanation,
  matchScore,
  defaultOpen = false,
  compact = false,
  embedded = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen || embedded);
  if (!explanation) return null;

  const matchLabel = MATCH_TIER_LABELS[explanation.match_tier || 'moderate'] || 'Good match';
  const confLabel = CONFIDENCE_LABELS[explanation.confidence_tier || 'limited'] || 'Limited signal';
  const narrative = explanation.narrative || explanation.why_selected;
  const dimensions = explanation.dimension_breakdown || [];
  const similar = explanation.similar_anime_reasoning || [];
  const prefSources: { label: string; source: 'explicit' | 'inferred' }[] = [
    ...(explanation.preference_sources?.explicit || []).map((label) => ({ label, source: 'explicit' as const })),
    ...(explanation.preference_sources?.inferred || []).map((label) => ({ label, source: 'inferred' as const })),
  ];

  const body = (
    <div className={embedded ? 'space-y-5' : `space-y-5 border-t border-white/[0.07] ${compact ? 'p-3.5' : 'p-4'}`}>
      {/* Grounded Narrative */}
      <p className="text-[13.5px] leading-relaxed text-slate-200">{narrative}</p>

      {/* Clean Tabular Summary Strip */}
      <div className="grid grid-cols-3 divide-x divide-white/[0.08] rounded-xl border border-white/[0.07] bg-white/[0.02] py-2.5 text-center">
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Match</div>
          <div className="mt-0.5 text-sm font-semibold text-white tabular-nums">
            {matchScore !== undefined ? `${matchScore}%` : matchLabel}
          </div>
        </div>
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Confidence</div>
          <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-xs font-medium text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-violet-300" />
            <span>{explanation.confidence_label || confLabel}</span>
          </div>
        </div>
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Mode</div>
          <div className="mt-0.5 text-xs font-medium capitalize text-slate-200">
            {explanation.is_exploratory ? 'Discovery' : explanation.recommendation_type || 'Balanced'}
          </div>
        </div>
      </div>

      {/* Matched Preferences (Explicit vs Inferred) */}
      {prefSources.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-400">Matched preferences</div>
          <div className="flex flex-wrap gap-1.5">
            {prefSources.map((ps, idx) => (
              <span
                key={`${ps.label}-${idx}`}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ${
                  ps.source === 'explicit'
                    ? 'bg-violet-500/15 text-violet-100 ring-1 ring-inset ring-violet-400/25'
                    : 'bg-white/[0.04] text-slate-300 ring-1 ring-inset ring-white/[0.08]'
                }`}
              >
                <span>{ps.label}</span>
                <span className="text-[10px] text-slate-400">
                  {ps.source === 'explicit' ? 'set by you' : 'inferred'}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Clean Relative Dimension Breakdown */}
      {dimensions.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-slate-400">Why it scored here</div>
          <div className="space-y-3">
            {dimensions.map((dim) => (
              <div key={dim.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-100">{dim.label}</span>
                  <span
                    className={`text-[11px] font-medium ${
                      dim.direction === 'negative'
                        ? 'text-rose-300'
                        : dim.strength === 'strong'
                        ? 'text-violet-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {dim.direction === 'negative' ? 'Penalty' : `${dim.strength} fit`}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={`h-full rounded-full ${
                      dim.direction === 'negative' ? 'bg-rose-400/80' : 'bg-violet-400/90'
                    }`}
                    style={{ width: `${Math.max(8, Math.min(100, dim.relativePct))}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-400">{dim.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Similar-Anime Reasoning */}
      {similar.length > 0 && (
        <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
          <div className="text-xs font-medium text-slate-400">Because you enjoyed</div>
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
            {similar.slice(0, 2).map((sim) => (
              <div key={sim.id} className="space-y-1 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-white">{sim.title}</span>
                  <span className="shrink-0 font-mono text-[11px] text-violet-300">{sim.tier}</span>
                </div>
                {sim.overlap.length > 0 && (
                  <p className="text-slate-300">
                    <span className="text-slate-400">Shared:</span> {sim.overlap.join(', ')}
                  </p>
                )}
                {sim.differences.length > 0 && (
                  <p className="text-slate-400">
                    <span>Different:</span> {sim.differences.join(', ')}
                  </p>
                )}
                {sim.why_despite_differences && (
                  <p className="pt-0.5 text-[11px] text-slate-300">{sim.why_despite_differences}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Influenced by Personal Notes */}
      {explanation.influenced_by_notes && explanation.influenced_by_notes.length > 0 && (
        <div className="space-y-2 border-t border-white/[0.07] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <BookOpen className="h-3.5 w-3.5" /> From your notes
          </div>
          <div className="space-y-1.5">
            {explanation.influenced_by_notes.slice(0, 3).map((n, i) => (
              <div
                key={i}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  n.polarity === 'negative'
                    ? 'border-rose-500/20 bg-rose-500/[0.06] text-rose-200'
                    : 'border-white/[0.07] bg-white/[0.02] text-slate-200'
                }`}
              >
                <span className="font-medium text-white">{n.sourceTitle}:</span> &ldquo;{n.snippet}&rdquo;
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Potential Caveats */}
      {explanation.potential_conflicts && explanation.potential_conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3 text-xs text-amber-100">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" /> Caveats to keep in mind
          </div>
          <ul className="list-disc space-y-0.5 pl-4 text-amber-100/90">
            {explanation.potential_conflicts.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  if (embedded) return body;

  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.03]"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
          <span className="font-medium text-white">Why this pick</span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-300">{matchLabel}</span>
          {explanation.is_exploratory && (
            <span className="inline-flex items-center gap-1 text-slate-400">
              · <Compass className="h-3 w-3" /> Discovery
            </span>
          )}
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        )}
      </button>

      {open && body}
    </div>
  );
}
