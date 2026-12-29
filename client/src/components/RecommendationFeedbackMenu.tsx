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
  { code: 'weak_character_dev', label: 'Weak character dev' },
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
    { type: 'not_interested', label: 'Not for me', icon: ThumbsDown, negative: true },
    { type: 'something_different', label: 'Something different', icon: Shuffle, negative: true },
    { type: 'hide', label: 'Hide', icon: EyeOff },
  ];

  return (
    <div className="space-y-3">
      <div className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {actions.map((a) => {
          const Icon = a.icon;
          const active = currentFeedback === a.type;
          const pending = pendingNegative === a.type;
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
              className={`ac-press inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                active || pending
                  ? 'border-violet-400/50 bg-violet-500/20 text-white'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{a.label}</span>
            </button>
          );
        })}
      </div>

      {currentFeedback && currentFeedbackId && (
        <button
          type="button"
          disabled={busy}
          onClick={undoFeedback}
          className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Undo previous feedback
        </button>
      )}

      {pendingNegative && (
        <div className="space-y-2.5 rounded-xl border border-white/[0.09] bg-white/[0.02] p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-200">Optional reason (teaches your taste profile)</span>
            <button
              type="button"
              onClick={() => sendFeedback(pendingNegative, '')}
              className="shrink-0 text-xs font-medium text-violet-300 hover:text-violet-200"
            >
              Skip
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REASON_OPTIONS.map((r) => (
              <button
                key={r.code}
                type="button"
                disabled={busy}
                onClick={() => sendFeedback(pendingNegative, r.code)}
                className="ac-press min-h-[34px] rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-xs text-slate-200 hover:border-rose-400/35 hover:bg-rose-500/15 hover:text-white"
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="text-xs text-rose-300">{error}</p>}
    </div>
  );
}
