import React from 'react';
import { Headphones, Subtitles, HelpCircle, AlertTriangle, Sparkles } from 'lucide-react';
import type { DubStatus, FitBar, DealbreakerWarning } from '../types';

const TIER_STYLES: Record<string, string> = {
  S: 'bg-amber-400/20 text-amber-300 ring-amber-400/45 shadow-sm shadow-amber-500/10',
  'A+': 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/40',
  A: 'bg-sky-400/15 text-sky-300 ring-sky-400/35',
  B: 'bg-orange-400/15 text-orange-300 ring-orange-400/35',
  C: 'bg-slate-500/20 text-slate-300 ring-slate-500/35',
  DROPPED: 'bg-rose-500/20 text-rose-300 ring-rose-500/40',
};

export function TierPill({
  tier,
  label,
  size = 'sm',
}: {
  tier: string;
  label?: string;
  size?: 'xs' | 'sm' | 'lg';
}) {
  const style = TIER_STYLES[tier] || TIER_STYLES.B;
  const sizeClass =
    size === 'lg'
      ? 'px-3.5 py-1.5 text-sm font-extrabold tracking-wide'
      : size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] font-bold'
      : 'px-2.5 py-0.5 text-xs font-bold';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full ring-1 ring-inset ${style} ${sizeClass}`}>
      {tier === 'S' && <Sparkles className={size === 'lg' ? 'h-4 w-4' : 'h-3 w-3'} />}
      <span>{label || `${tier} Tier`}</span>
    </span>
  );
}

export function DubPill({ status, compact = false }: { status: DubStatus; compact?: boolean }) {
  if (status === 'available') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
        <Headphones className="h-3 w-3" />
        {compact ? 'EN Dub' : 'English Dub'}
      </span>
    );
  }
  if (status === 'sub_only' || status === 'unavailable') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300 ring-1 ring-inset ring-rose-500/30">
        <Subtitles className="h-3 w-3" />
        No EN Dub
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-slate-400 ring-1 ring-inset ring-white/10">
      <HelpCircle className="h-3 w-3" />
      Dub Unverified
    </span>
  );
}

export function WarningPills({ warnings }: { warnings: DealbreakerWarning[] }) {
  if (!warnings?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {warnings.map((w) => {
        const cls =
          w.severity === 'critical' || w.severity === 'high'
            ? 'bg-rose-500/15 text-rose-200 ring-rose-500/35'
            : w.severity === 'medium'
            ? 'bg-amber-500/15 text-amber-200 ring-amber-500/30'
            : 'bg-white/[0.07] text-slate-300 ring-white/10';
        return (
          <span
            key={w.code}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${cls}`}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {w.label}
          </span>
        );
      })}
    </div>
  );
}

export function TasteFitBars({ bars, compact = false }: { bars: FitBar[]; compact?: boolean }) {
  return (
    <div className={`grid gap-x-5 gap-y-2.5 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
      {bars.map((bar) => {
        const pct = Math.max(8, Math.min(100, Math.round(bar.value * 10)));
        let fill = 'bg-indigo-400';
        let valueColor = 'text-slate-200';
        if (bar.inverted) {
          // Cringe risk: low is great (emerald), high is danger (rose)
          if (bar.value >= 6.5) {
            fill = 'bg-rose-500';
            valueColor = 'text-rose-300';
          } else if (bar.value >= 4.0) {
            fill = 'bg-amber-400';
            valueColor = 'text-amber-300';
          } else {
            fill = 'bg-emerald-400';
            valueColor = 'text-emerald-300';
          }
        } else {
          if (bar.value >= 8.4) {
            fill = 'bg-emerald-400';
            valueColor = 'text-emerald-300';
          } else if (bar.value >= 6.5) {
            fill = 'bg-indigo-400';
            valueColor = 'text-indigo-200';
          } else if (bar.value >= 4.8) {
            fill = 'bg-amber-400';
            valueColor = 'text-amber-200';
          } else {
            fill = 'bg-rose-500';
            valueColor = 'text-rose-300';
          }
        }

        return (
          <div key={bar.key} className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-400">{bar.label}</span>
              <span className={`font-bold tabular-nums ${valueColor}`}>
                {bar.value.toFixed(1)}
                <span className="text-slate-500 font-normal">/10</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`ac-bar-fill h-full rounded-full transition-all duration-300 ${fill}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
