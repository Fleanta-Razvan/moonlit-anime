import React, { useEffect, useState } from 'react';
import { BrainCircuit, Sparkles, RefreshCw, Cpu, ThumbsUp, ThumbsDown, X, Trash2, RotateCcw } from 'lucide-react';
import { api } from '../../api';
import type { InferredPreferenceItem, RecommendationFeedbackRecord } from '../../types';
import {
  SettingsPageHeader,
  SettingsSection,
  SettingsField,
  SettingsBanner,
  SettingsSaveButton,
  SettingsToggleRow,
  INPUT_CLS,
  TEXTAREA_CLS,
} from './SettingsPrimitives';

export function AiTastePanel({ onChanged }: { onChanged: () => void }) {
  const [axesMeta, setAxesMeta] = useState<{ key: string; label: string; description: string }[]>([]);
  const [explicitPrefs, setExplicitPrefs] = useState<Record<string, any>>({});
  const [rawLists, setRawLists] = useState<Record<string, string>>({});
  const [aiStatus, setAiStatus] = useState<{
    configuredModel: string;
    activeBackend: string;
    onnxLoadError: string | null;
    cachedVectors: number;
  } | null>(null);
  const [feedbackList, setFeedbackList] = useState<RecommendationFeedbackRecord[]>([]);
  const [inferredPrefs, setInferredPrefs] = useState<InferredPreferenceItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [busyJob, setBusyJob] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const [tp, status, fb, inf] = await Promise.all([
      api.getTasteProfile(),
      api.getAiStatus().catch(() => null),
      api.getRecommendationFeedback().catch(() => ({ feedback: [] })),
      api.getInferredPreferences().catch(() => ({ preferences: [] })),
    ]);
    const prefs: Record<string, any> = tp.explicit_preferences || {};
    const axes: Record<string, any> = prefs.axes || {};
    setAxesMeta(tp.axes_meta || []);
    setExplicitPrefs(prefs);
    setRawLists({
      'genres.loved': Array.isArray(axes.genres?.loved) ? axes.genres.loved.join(', ') : '',
      'genres.avoided': Array.isArray(axes.genres?.avoided) ? axes.genres.avoided.join(', ') : '',
      'themes.loved': Array.isArray(axes.themes?.loved) ? axes.themes.loved.join(', ') : '',
      'themes.avoided': Array.isArray(axes.themes?.avoided) ? axes.themes.avoided.join(', ') : '',
      'dealbreakers.list': Array.isArray(axes.dealbreakers?.list) ? axes.dealbreakers.list.join(', ') : '',
    });
    setAiStatus(status);
    setFeedbackList(fb.feedback || []);
    setInferredPrefs(inf.preferences || []);
  }

  function updateCommaListAxis(axisKey: string, field: string, rawText: string) {
    setRawLists((prev) => ({ ...prev, [`${axisKey}.${field}`]: rawText }));
    updateAxisValue(
      axisKey,
      field,
      rawText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  function updateAxisValue(axisKey: string, field: string, value: unknown) {
    setExplicitPrefs((prev) => ({
      ...prev,
      axes: {
        ...(prev.axes || {}),
        [axisKey]: {
          ...((prev.axes || {})[axisKey] || {}),
          [field]: value,
        },
      },
    }));
  }

  function toggleExecutionPref(key: string) {
    setExplicitPrefs((prev) => ({
      ...prev,
      execution_preferences: {
        ...(prev.execution_preferences || {}),
        [key]: !prev.execution_preferences?.[key],
      },
    }));
  }

  async function handleSave() {
    setSaving(true);
    setBanner(null);
    try {
      await api.saveTasteProfile(explicitPrefs);
      setBanner({
        ok: true,
        text: 'Taste profile saved locally — recommendations and AI exports updated immediately.',
      });
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  }

  async function handleRebuildEmbeddings() {
    setBusyJob(true);
    setBanner(null);
    try {
      const res = await api.rebuildEmbeddings();
      setBanner({
        ok: true,
        text: res.deduplicated
          ? 'An embedding rebuild job is already queued/running.'
          : 'Queued background local ONNX embedding refresh for your anime & personal notes.',
      });
      setTimeout(() => api.getAiStatus().then(setAiStatus).catch(() => {}), 1500);
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Could not enqueue embedding rebuild' });
    } finally {
      setBusyJob(false);
    }
  }

  async function handleAnalyzeNotes() {
    setBusyJob(true);
    setBanner(null);
    try {
      const r = await api.analyzeLibrarySignals();
      setBanner({
        ok: true,
        text: `Analyzed notes across ${r.analyzed} anime (${r.activeSignals} active preference signals extracted locally).`,
      });
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Note analysis failed' });
    } finally {
      setBusyJob(false);
    }
  }

  const execPrefs = explicitPrefs.execution_preferences || {};

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Local AI & Taste Profile"
        description="100% local semantic embeddings and nuanced note understanding. Your personal notes and preference signals never leave your server."
        actions={<SettingsSaveButton saving={saving} label="Save Taste Profile" onClick={handleSave} />}
      />

      <SettingsBanner status={banner} />

      {/* Local Embedding Engine Card */}
      <SettingsSection
        title="Local Semantic Embedding Engine"
        description="Generates cached 384-dim vectors from anime metadata and your positive/negative notes using local ONNX Runtime with automatic offline fallback."
        icon={Cpu}
        headerRight={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyJob}
              onClick={handleAnalyzeNotes}
              className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 text-xs font-bold text-white hover:bg-white/[0.14] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-300" /> Re-Analyze Notes
            </button>
            <button
              type="button"
              disabled={busyJob}
              onClick={handleRebuildEmbeddings}
              className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyJob ? 'animate-spin' : ''}`} /> Rebuild Embeddings
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Model</p>
            <p className="mt-1 truncate font-mono text-xs font-semibold text-white">
              {aiStatus?.configuredModel || 'Xenova/all-MiniLM-L6-v2'}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Runtime Status</p>
            <p className="mt-1 truncate text-xs font-semibold text-emerald-300">
              {aiStatus?.activeBackend || 'Ready (lazy-loaded on first job)'}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Cached Vectors</p>
            <p className="mt-1 text-base font-extrabold text-white tabular-nums">
              {aiStatus?.cachedVectors ?? 0}
            </p>
          </div>
        </div>
      </SettingsSection>

      {/* Narrative Execution Nuances */}
      <SettingsSection
        title="How You Like Genres Executed"
        description="Distinguish between liking a genre and liking specific execution patterns (e.g. romance with real relationship development vs endless confession stalling)."
        icon={BrainCircuit}
      >
        <SettingsField
          label="Personal Taste Statement"
          hint="Write in plain English what makes an anime unforgettable for you — embedded locally and included in AI exports."
        >
          <textarea
            rows={3}
            value={explicitPrefs.freeform_taste_statement || ''}
            onChange={(e) =>
              setExplicitPrefs((p) => ({ ...p, freeform_taste_statement: e.target.value }))
            }
            placeholder="e.g. I love heartfelt romance where the couple actually dates and communicates honestly, rather than dragging out a confession until the final episode..."
            className={TEXTAREA_CLS}
          />
        </SettingsField>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <SettingsToggleRow
            title="Prefer post-confession relationship development"
            description="Boosts romances showing actual dating and couple growth."
            checked={Boolean(execPrefs.prefer_post_confession_development)}
            onChange={() => toggleExecutionPref('prefer_post_confession_development')}
          />
          <SettingsToggleRow
            title="Avoid confession-only stalling"
            description="Penalizes will-they-won't-they loops without progression."
            checked={Boolean(execPrefs.avoid_confession_only_stalling)}
            onChange={() => toggleExecutionPref('avoid_confession_only_stalling')}
          />
          <SettingsToggleRow
            title="Prefer mature, clear communication"
            description="Favors emotionally intelligent leads over contrived misunderstandings."
            checked={Boolean(execPrefs.prefer_mature_communication)}
            onChange={() => toggleExecutionPref('prefer_mature_communication')}
          />
          <SettingsToggleRow
            title="Prefer complete adaptations & closure"
            description="Boosts finished stories with satisfying endings."
            checked={Boolean(execPrefs.prefer_complete_adaptations)}
            onChange={() => toggleExecutionPref('prefer_complete_adaptations')}
          />
        </div>
      </SettingsSection>

      {/* Structured 18-Axis Taste Profile */}
      <SettingsSection
        title="Structured 18-Axis Taste Profile"
        description="Fine-tune your preferences across all 18 anime dimensions. Leave any axis blank to let your ratings and notes infer it automatically."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {axesMeta.map((axis) => {
            const val = explicitPrefs.axes?.[axis.key] || {};
            if (axis.key === 'genres' || axis.key === 'themes') {
              return (
                <div key={axis.key} className="space-y-2 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3.5 sm:col-span-2">
                  <p className="text-xs font-bold text-white">{axis.label}</p>
                  <p className="text-[11px] text-slate-400">{axis.description}</p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={
                        rawLists[`${axis.key}.loved`] ??
                        (Array.isArray(val.loved) ? val.loved.join(', ') : '')
                      }
                      onChange={(e) => updateCommaListAxis(axis.key, 'loved', e.target.value)}
                      placeholder={`Loved ${axis.label.toLowerCase()} (comma-separated)`}
                      className={INPUT_CLS}
                    />
                    <input
                      type="text"
                      value={
                        rawLists[`${axis.key}.avoided`] ??
                        (Array.isArray(val.avoided) ? val.avoided.join(', ') : '')
                      }
                      onChange={(e) => updateCommaListAxis(axis.key, 'avoided', e.target.value)}
                      placeholder={`Avoided ${axis.label.toLowerCase()} (comma-separated)`}
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              );
            }
            if (axis.key === 'dealbreakers') {
              return (
                <div key={axis.key} className="space-y-1.5 rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-3.5 sm:col-span-2">
                  <p className="text-xs font-bold text-rose-200">{axis.label}</p>
                  <input
                    type="text"
                    value={
                      rawLists['dealbreakers.list'] ??
                      (Array.isArray(val.list) ? val.list.join(', ') : '')
                    }
                    onChange={(e) => updateCommaListAxis(axis.key, 'list', e.target.value)}
                    placeholder="Personal dealbreakers (e.g. amnesia arcs, dense harem MC, abrupt manga-ad ending)"
                    className={INPUT_CLS}
                  />
                </div>
              );
            }
            return (
              <SettingsField key={axis.key} label={axis.label} hint={axis.description}>
                <input
                  type="text"
                  value={val.preferred || ''}
                  onChange={(e) => updateAxisValue(axis.key, 'preferred', e.target.value)}
                  placeholder={`Your preference for ${axis.label.toLowerCase()}...`}
                  className={INPUT_CLS}
                />
              </SettingsField>
            );
          })}
        </div>

        <div className="flex justify-end pt-2">
          <SettingsSaveButton saving={saving} label="Save Taste Profile" onClick={handleSave} />
        </div>
      </SettingsSection>

      {/* Editable Inferred Preferences from Personal Notes */}
      {inferredPrefs.length > 0 && (
        <SettingsSection
          title={`Inferred Note Preferences (${inferredPrefs.filter((p) => !p.dismissed).length} active)`}
          description="Automatically extracted from your personal notes with negation & conditional detection. Adjust strength or dismiss any incorrect inference."
          icon={Sparkles}
        >
          <div className="space-y-2">
            {inferredPrefs.map((pref) => (
              <div
                key={pref.pref_key}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  pref.dismissed
                    ? 'border-white/[0.05] bg-white/[0.01] opacity-55'
                    : pref.polarity === 'negative'
                    ? 'border-rose-500/20 bg-rose-500/[0.05]'
                    : 'border-emerald-500/20 bg-emerald-500/[0.05]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white">{pref.label}</span>
                    <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-300 tabular-nums">
                      {Math.round((pref.confidence || 0) * 100)}% conf · {pref.evidence_count} notes
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={pref.strength}
                    onChange={async (e) => {
                      const nextStrength = e.target.value as InferredPreferenceItem['strength'];
                      const nextPolarity =
                        nextStrength === 'dislike' || nextStrength === 'dealbreaker' ? 'negative' : 'positive';
                      await api.updateInferredPreference(pref.pref_key, {
                        strength: nextStrength,
                        polarity: nextPolarity,
                        dismissed: false,
                      });
                      await load();
                      onChanged();
                    }}
                    className="ac-select rounded-lg border border-white/10 bg-[#060711] px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <option value="strong">Strong Preference</option>
                    <option value="mild">Mild Preference</option>
                    <option value="dislike">Dislike</option>
                    <option value="dealbreaker">Dealbreaker</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.updateInferredPreference(pref.pref_key, { dismissed: !pref.dismissed });
                      await load();
                      onChanged();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/[0.14] hover:text-white"
                  >
                    <X className="h-3 w-3" /> {pref.dismissed ? 'Restore' : 'Dismiss'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </SettingsSection>
      )}

      {/* Feedback History with Undo/Edit & Reset Learning */}
      {feedbackList.length > 0 && (
        <SettingsSection
          title={`Recommendation Feedback Loop (${feedbackList.length})`}
          description="Feedback actively reinforces liked semantic clusters and penalizes rejected patterns in future rankings. Remove individual items or reset learning anytime."
          headerRight={
            <button
              type="button"
              onClick={async () => {
                await api.resetRecommendationLearning();
                setBanner({ ok: true, text: 'Cleared recommendation feedback learning cleanly.' });
                await load();
                onChanged();
              }}
              className="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-500/15 px-3 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25"
            >
              <RotateCcw className="h-3 w-3" /> Reset Learning
            </button>
          }
        >
          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02]">
            {feedbackList.slice(0, 20).map((fb) => {
              const positive = ['excellent', 'interested', 'more_like_this', 'watched_enjoyed', 'added_to_watchlist'].includes(
                fb.feedback_type
              );
              return (
                <div key={fb.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-white">{fb.title}</p>
                    {(fb.reason_code || fb.notes) && (
                      <p className="truncate text-[11px] text-slate-400">
                        {[fb.reason_code?.replace(/_/g, ' '), fb.notes].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        positive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {positive ? <ThumbsUp className="h-3 w-3" /> : <ThumbsDown className="h-3 w-3" />}
                      {fb.feedback_type.replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteRecommendationFeedback(fb.id);
                        await load();
                        onChanged();
                      }}
                      aria-label={`Remove feedback for ${fb.title}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsSection>
      )}
    </div>
  );
}
