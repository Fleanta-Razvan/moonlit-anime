import React, { useState } from 'react';
import {
  ThumbsUp,
  ThumbsDown,
  Check,
  Sparkles,
  Shuffle,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import { api } from '../api';
import type { RecommendationFeedbackType } from '../types';

const REASON_OPTIONS = [
  { code: 'not_my_genre', label: 'Not my genre' },
  { code: 'too_slow', label: 'Too slow' },
  { code: 'too_much_romance', label: 'Too much romance' },
  { code: 'weak_character_dev', label: 'Not enough character dev' },
  { code: 'seen_similar', label: 'Seen something similar' },
  { code: 'not_interested_premise', label: 'Premise not for me' },
];

interface Props {
  animeId?: number | null;
  anilistId?: number | null;
  title: string;
  currentFeedback?: RecommendationFeedbackType | null;
  currentFeedbackId?: number | null;
  onChanged: () => void;
  compact?: boolean;
}

export function RecommendationFeedbackMenu({
  animeId,
  anilistId,
  title,
  currentFeedback,
  currentFeedbackId,
  onChanged,
  compact = false,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [pendingNegative, setPendingNegative] = useState<RecommendationFeedbackType | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sendFeedback = async (feedbackType: RecommendationFeedbackType, reasonCode = '') => {
    setBusy(true);
    setError(null);
    try {
      await api.submitRecommendationFeedback({
        anime_id: animeId ?? null,
        anilist_id: anilistId ?? null,
        title,
        feedback_type: feedbackType,
        reason_code: reasonCode,
      });
      setPendingNegative(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save feedback');
    } finally {
      setBusy(false);
    }
  };

  const undoFeedback = async () => {
    if (!currentFeedbackId) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteRecommendationFeedback(currentFeedbackId);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to undo feedback');
    } finally {
      setBusy(false);
    }
  };

  const actions: {
    type: RecommendationFeedbackType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    negative?: boolean;
  }[] = [
    { type: 'interested', label: 'Interested', icon: ThumbsUp },
    { type: 'more_like_this', label: 'More like this', icon: Sparkles },
    { type: 'already_watched', label: 'Seen it', icon: Check },
    { type: 'not_interested', label: 'Not interested', icon: ThumbsDown, negative: true },
    { type: 'something_different', label: 'Different', icon: Shuffle, negative: true },
    { type: 'hide', label: 'Hide', icon: EyeOff },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {actions.map((a) => {
          const Icon = a.icon;
          const active = currentFeedback === a.type;
          return (
            <button
              key={a.type}
              type="button"
              disabled={busy}
              onClick={() => {
                if (a.negative) {
                  setPendingNegative((prev) => (prev === a.type ? null : a.type));
                } else {
                  sendFeedback(a.type);
                }
              }}
              className={`ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold ring-1 ring-inset transition-colors ${
                active
                  ? 'bg-violet-500/35 text-white ring-violet-300/60'
                  : 'bg-black/40 text-slate-300 ring-white/15 hover:bg-white/15 hover:text-white'
              } ${compact ? 'px-2 text-[10px]' : ''}`}
            >
              <Icon className="h-3 w-3" />
              <span>{a.label}</span>
            </button>
          );
        })}

        {currentFeedback && currentFeedbackId && (
          <button
            type="button"
            disabled={busy}
            onClick={undoFeedback}
            className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-amber-200 ring-1 ring-inset ring-amber-400/30 hover:bg-amber-500/20"
          >
            <RotateCcw className="h-3 w-3" />
            Undo
          </button>
        )}
      </div>

      {pendingNegative && (
        <div className="rounded-xl border border-white/[0.10] bg-[#0E1124]/95 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-300">
            <span className="font-semibold">Why? (Optional — teaches the engine)</span>
            <button
              type="button"
              onClick={() => sendFeedback(pendingNegative, '')}
              className="text-[10px] font-bold text-violet-300 hover:text-violet-200"
            >
              Skip reason
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REASON_OPTIONS.map((r) => (
              <button
                key={r.code}
                type="button"
                disabled={busy}
                onClick={() => sendFeedback(pendingNegative, r.code)}
                className="rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-rose-400/40 hover:bg-rose-500/20 hover:text-white"
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
}
