import React, { useEffect, useState, useCallback } from 'react';
import {
  Workflow,
  Zap,
  Filter,
  Play,
  Plus,
  Trash2,
  Power,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowDown,
  ChevronUp,
  ChevronDown,
  History,
  FlaskConical,
} from 'lucide-react';
import { api } from '../api';
import type {
  AutomationAction,
  AutomationExecutionItem,
  AutomationMetaResponse,
  AutomationRule,
  AutomationWorkflowItem,
  ScoredAnime,
} from '../types';

interface Props {
  libraryItems: ScoredAnime[];
}

export function AutomationsPage({ libraryItems }: Props) {
  const [meta, setMeta] = useState<AutomationMetaResponse | null>(null);
  const [workflows, setWorkflows] = useState<AutomationWorkflowItem[]>([]);
  const [executions, setExecutions] = useState<AutomationExecutionItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Builder Draft Form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState('anime.rated');
  const [combinator, setCombinator] = useState<'AND' | 'OR'>('AND');
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [actions, setActions] = useState<AutomationAction[]>([]);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [isDraft, setIsDraft] = useState(false);

  // Dry-run test panel
  const [testAnimeId, setTestAnimeId] = useState('');
  const [testRating, setTestRating] = useState('9.5');
  const [dryRunResult, setDryRunResult] = useState<{
    executed: boolean;
    status: string;
    actionsLog: { type: string; ok: boolean; simulated?: boolean; detail?: string; error?: string }[];
    error?: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, data] = await Promise.all([api.getAutomationMeta(), api.getAutomations()]);
      setMeta(m);
      setWorkflows(data.workflows || []);
      setExecutions(data.executions || []);
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to load automations.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadIntoBuilder = (wf: AutomationWorkflowItem) => {
    setSelectedId(wf.id);
    setName(wf.name);
    setDescription(wf.description || '');
    setTriggerType(wf.trigger_type);
    setCombinator(wf.conditions?.combinator || 'AND');
    setRules(wf.conditions?.rules || []);
    setActions(wf.actions || []);
    setCooldownSec(wf.cooldown_sec || 0);
    setEnabled(wf.enabled);
    setIsDraft(wf.is_draft);
    setDryRunResult(null);
  };

  const resetToNew = () => {
    setSelectedId(null);
    setName('My Custom Anime Rule');
    setDescription('');
    setTriggerType('anime.rated');
    setCombinator('AND');
    setRules([{ type: 'rating', operator: '>=', value: 9 }]);
    setActions([{ type: 'add_tag', config: { tag: 'favorite' } }]);
    setCooldownSec(0);
    setEnabled(true);
    setIsDraft(false);
    setDryRunResult(null);
  };

  const applyTemplate = (tplKey: string) => {
    const tpl = meta?.templates.find((t) => t.key === tplKey);
    if (!tpl) return;
    setSelectedId(null);
    setName(tpl.name);
    setDescription(tpl.description);
    setTriggerType(tpl.trigger_type);
    setCombinator(tpl.conditions.combinator);
    setRules(tpl.conditions.rules);
    setActions(tpl.actions);
    setCooldownSec(tpl.cooldown_sec || 0);
    setEnabled(true);
    setIsDraft(false);
    setDryRunResult(null);
    setBanner({ ok: true, text: `Loaded starter template "${tpl.name}". Customize and click Save Workflow.` });
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setBanner({ ok: false, text: 'Enter a workflow name.' });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        trigger_type: triggerType,
        conditions: { combinator, rules },
        actions,
        cooldown_sec: cooldownSec,
        enabled: isDraft ? false : enabled,
        is_draft: isDraft,
      };
      if (selectedId) {
        const res = await api.updateAutomation(selectedId, payload);
        loadIntoBuilder(res.workflow);
        setBanner({ ok: true, text: 'Automation workflow updated.' });
      } else {
        const res = await api.createAutomation(payload);
        loadIntoBuilder(res.workflow);
        setBanner({ ok: true, text: 'Automation workflow created and active!' });
      }
      await load();
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not save workflow.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDryRun = async () => {
    if (!selectedId) {
      setBanner({ ok: false, text: 'Save the workflow first to run a dry-run trace.' });
      return;
    }
    try {
      const samplePayload: Record<string, unknown> = {
        rating: Number(testRating) || 9.5,
        watchStatus: 'completed',
      };
      if (testAnimeId) samplePayload.animeId = Number(testAnimeId);
      else if (libraryItems[0]) samplePayload.animeId = libraryItems[0].id;
      const res = await api.testAutomation(selectedId, samplePayload);
      setDryRunResult(res);
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Dry run failed.' });
    }
  };

  const moveAction = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= actions.length) return;
    const copy = [...actions];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setActions(copy);
  };

  return (
    <div className="pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-24 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Visual Automation Builder
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Build safe TRIGGER → CONDITIONS → ACTIONS workflows with idempotency, loop protection, and live dry-run testing.
          </p>
        </div>
        <button
          type="button"
          onClick={resetToNew}
          className="ac-press inline-flex items-center gap-1.5 self-start rounded-full bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400"
        >
          <Plus className="h-4 w-4" /> New Workflow
        </button>
      </div>

      {banner && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-medium ${
            banner.ok
              ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Starter Templates Strip */}
      {meta && (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-violet-300" /> Safe Starter Templates
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {meta.templates.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => applyTemplate(tpl.key)}
                className="ac-press flex flex-col items-start gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 text-left hover:border-violet-400/40 hover:bg-violet-500/10"
              >
                <div className="text-xs font-bold text-white">{tpl.name}</div>
                <p className="line-clamp-2 text-[11px] text-slate-400">{tpl.description}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* LEFT COLUMN: SAVED WORKFLOWS + RECENT EXECUTIONS */}
        <div className="space-y-4 lg:col-span-1">
          <section className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
              <Workflow className="h-4 w-4 text-violet-400" /> Your Workflows ({workflows.length})
            </h2>
            {loading && !meta ? (
              <div className="ac-skeleton h-24 rounded-xl" />
            ) : workflows.length === 0 ? (
              <p className="text-xs text-slate-400">Pick a starter template above or build your first flow on the right.</p>
            ) : (
              <div className="space-y-2">
                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    onClick={() => loadIntoBuilder(wf)}
                    className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                      selectedId === wf.id
                        ? 'border-violet-400 bg-violet-500/15'
                        : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-white">{wf.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.updateAutomation(wf.id, { enabled: !wf.enabled, is_draft: false });
                            load();
                          }}
                          className={`rounded-full p-1 ${
                            wf.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/[0.06] text-slate-400'
                          }`}
                          title={wf.enabled ? 'Disable' : 'Enable'}
                        >
                          <Power className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.deleteAutomation(wf.id);
                            if (selectedId === wf.id) resetToNew();
                            load();
                          }}
                          className="rounded-full p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                          aria-label={`Delete ${wf.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      {wf.trigger_type} · {wf.actions.length} actions · {wf.run_count} runs
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <History className="h-3.5 w-3.5" /> Execution History
            </h3>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {executions.map((ex) => (
                <div key={ex.id} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-[11px]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-bold text-white">{ex.workflow_name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        ex.status === 'ok'
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : ex.status === 'loop_blocked'
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-white/[0.08] text-slate-300'
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {ex.trigger_event} · {ex.duration_ms}ms · {new Date(ex.created_at).toLocaleTimeString()}
                  </div>
                  {ex.error && <div className="mt-1 text-[10px] text-rose-300">{ex.error}</div>}
                </div>
              ))}
              {executions.length === 0 && (
                <p className="text-xs text-slate-400">No executions logged yet.</p>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT 2 COLUMNS: VISUAL FLOW CANVAS */}
        <div className="space-y-4 lg:col-span-2">
          <div className="space-y-4 rounded-2xl border border-white/[0.09] bg-[#0A0C1B] p-5">
            {/* Workflow Metadata */}
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Workflow name..."
                className="rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-sm font-bold text-white placeholder-slate-400"
              />
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={enabled && !isDraft}
                    onChange={(e) => {
                      setEnabled(e.target.checked);
                      if (e.target.checked) setIsDraft(false);
                    }}
                    className="accent-violet-500"
                  />
                  Active
                </label>
                <label className="flex items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={isDraft}
                    onChange={(e) => setIsDraft(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Draft
                </label>
                <label className="flex items-center gap-1 text-slate-400">
                  Cooldown(s):
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(Number(e.target.value) || 0)}
                    className="w-16 rounded-lg border border-white/15 bg-white/[0.05] px-2 py-1 text-xs text-white"
                  />
                </label>
              </div>
            </div>

            {/* NODE 1: TRIGGER */}
            <div className="rounded-2xl border border-violet-400/40 bg-violet-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-violet-200">
                <Zap className="h-4 w-4 text-violet-300" /> 1. Trigger (When This Happens)
              </div>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#111428] px-3 py-2 text-xs font-semibold text-white"
              >
                {(meta?.triggers || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.category}] {t.label} — {t.description}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-center">
              <ArrowDown className="h-5 w-5 text-violet-400/70" />
            </div>

            {/* NODE 2: CONDITIONS (AND / OR) */}
            <div className="rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-sky-200">
                  <Filter className="h-4 w-4 text-sky-300" /> 2. Conditions (Optional Filter)
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={combinator}
                    onChange={(e) => setCombinator(e.target.value as 'AND' | 'OR')}
                    className="rounded-lg border border-white/15 bg-[#111428] px-2 py-1 text-[11px] font-bold text-sky-200"
                  >
                    <option value="AND">Match ALL (AND)</option>
                    <option value="OR">Match ANY (OR)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setRules([...rules, { type: 'rating', operator: '>=', value: 8 }])}
                    className="inline-flex items-center gap-1 rounded-full bg-sky-500/25 px-2.5 py-1 text-[11px] font-bold text-sky-100 hover:bg-sky-500/35"
                  >
                    <Plus className="h-3 w-3" /> Add Condition
                  </button>
                </div>
              </div>

              {rules.length === 0 ? (
                <p className="text-[11px] text-slate-300">No conditions — runs every time the trigger fires.</p>
              ) : (
                <div className="space-y-2">
                  {rules.map((r, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2 rounded-xl bg-black/30 p-2">
                      <select
                        value={r.type}
                        onChange={(e) => {
                          const copy = [...rules];
                          copy[idx] = { ...copy[idx], type: e.target.value };
                          setRules(copy);
                        }}
                        className="rounded-lg border border-white/15 bg-[#111428] px-2 py-1 text-xs text-white"
                      >
                        {(meta?.conditions || []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={r.operator}
                        onChange={(e) => {
                          const copy = [...rules];
                          copy[idx] = { ...copy[idx], operator: e.target.value };
                          setRules(copy);
                        }}
                        className="rounded-lg border border-white/15 bg-[#111428] px-2 py-1 text-xs text-white"
                      >
                        {['>=', '<=', '==', '!=', 'includes', 'excludes', 'is', 'between'].map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={String(r.value ?? '')}
                        onChange={(e) => {
                          const copy = [...rules];
                          copy[idx] = { ...copy[idx], value: e.target.value };
                          setRules(copy);
                        }}
                        placeholder="Value..."
                        className="min-w-[100px] flex-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setRules(rules.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
                        aria-label="Remove condition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-center">
              <ArrowDown className="h-5 w-5 text-emerald-400/70" />
            </div>

            {/* NODE 3: ACTIONS */}
            <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-200">
                  <Play className="h-4 w-4 text-emerald-300" /> 3. Actions (Do This In Order)
                </div>
                <button
                  type="button"
                  onClick={() => setActions([...actions, { type: 'add_tag', config: { tag: 'automated' } }])}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-2.5 py-1 text-[11px] font-bold text-emerald-100 hover:bg-emerald-500/35"
                >
                  <Plus className="h-3 w-3" /> Add Action
                </button>
              </div>

              <div className="space-y-2">
                {actions.map((act, idx) => (
                  <div key={idx} className="space-y-2 rounded-xl bg-black/35 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={act.type}
                        onChange={(e) => {
                          const copy = [...actions];
                          copy[idx] = { type: e.target.value, config: {} };
                          setActions(copy);
                        }}
                        className="flex-1 rounded-lg border border-white/15 bg-[#111428] px-2.5 py-1.5 text-xs font-semibold text-white"
                      >
                        {(meta?.actions || []).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label} {a.requiresPermission !== 'user' ? `(${a.requiresPermission})` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveAction(idx, -1)}
                          className="rounded-lg bg-white/[0.06] p-1 text-slate-300 hover:text-white"
                          aria-label="Move action up"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveAction(idx, 1)}
                          className="rounded-lg bg-white/[0.06] p-1 text-slate-300 hover:text-white"
                          aria-label="Move action down"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActions(actions.filter((_, i) => i !== idx))}
                          className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
                          aria-label="Delete action"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Dynamic Action Config Fields */}
                    {(act.type === 'add_tag' || act.type === 'update_preferences') && (
                      <input
                        type="text"
                        value={String(act.config.tag || '')}
                        onChange={(e) => {
                          const copy = [...actions];
                          copy[idx] = { ...act, config: { ...act.config, tag: e.target.value } };
                          setActions(copy);
                        }}
                        placeholder="Tag name (e.g. favorite)"
                        className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white"
                      />
                    )}
                    {(act.type === 'add_to_list' || act.type === 'remove_from_list') && (
                      <input
                        type="number"
                        value={String(act.config.listId || '')}
                        onChange={(e) => {
                          const copy = [...actions];
                          copy[idx] = { ...act, config: { ...act.config, listId: Number(e.target.value) } };
                          setActions(copy);
                        }}
                        placeholder="Target Custom List ID"
                        className="w-full rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white"
                      />
                    )}
                    {act.type === 'change_status' && (
                      <select
                        value={String(act.config.status || 'watching')}
                        onChange={(e) => {
                          const copy = [...actions];
                          copy[idx] = { ...act, config: { ...act.config, status: e.target.value } };
                          setActions(copy);
                        }}
                        className="w-full rounded-lg border border-white/15 bg-[#111428] px-2.5 py-1.5 text-xs text-white"
                      >
                        {['wishlist', 'watching', 'completed', 'on_hold', 'dropped'].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    )}
                    {(act.type === 'create_diary_entry' || act.type === 'send_notification') && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={String(act.config.title || '')}
                          onChange={(e) => {
                            const copy = [...actions];
                            copy[idx] = { ...act, config: { ...act.config, title: e.target.value } };
                            setActions(copy);
                          }}
                          placeholder="Title (supports {{title}})"
                          className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={String(act.config.body || act.config.message || '')}
                          onChange={(e) => {
                            const copy = [...actions];
                            const key = act.type === 'create_diary_entry' ? 'body' : 'message';
                            copy[idx] = { ...act, config: { ...act.config, [key]: e.target.value } };
                            setActions(copy);
                          }}
                          placeholder="Message / Diary body..."
                          className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Save + Dry-Run Test Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={testAnimeId}
                  onChange={(e) => setTestAnimeId(e.target.value)}
                  className="rounded-xl border border-white/15 bg-[#111428] px-2.5 py-2 text-xs text-white"
                >
                  <option value="">Sample anime for dry-run…</option>
                  {libraryItems.slice(0, 60).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.5"
                  value={testRating}
                  onChange={(e) => setTestRating(e.target.value)}
                  className="w-16 rounded-xl border border-white/15 bg-white/[0.05] px-2 py-2 text-xs text-white"
                  title="Sample rating for dry run"
                />
                <button
                  type="button"
                  onClick={handleDryRun}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/25"
                >
                  <FlaskConical className="h-3.5 w-3.5" /> Dry-Run Test
                </button>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="ac-press rounded-full bg-violet-500 px-5 py-2 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
              >
                {saving ? 'Saving…' : selectedId ? 'Update Workflow' : 'Save Workflow'}
              </button>
            </div>

            {/* Dry-Run Trace Output */}
            {dryRunResult && (
              <div className="rounded-2xl border border-sky-400/30 bg-sky-500/10 p-3.5 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-sky-100">
                  {dryRunResult.executed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-300" />
                  )}
                  Dry-Run Result: {dryRunResult.status} (zero database writes performed)
                </div>
                {dryRunResult.actionsLog.map((a, i) => (
                  <div key={i} className="rounded-lg bg-black/35 px-2.5 py-1.5 text-[11px] text-slate-200">
                    <strong>{a.type}:</strong> {a.detail || a.error}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
