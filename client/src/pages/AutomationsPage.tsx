import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Power,
  CheckCircle2,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  FlaskConical,
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect, type MoonlitSelectOption } from '../components/MoonlitSelect';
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

const INPUT_CLS =
  'h-10 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none';

export function AutomationsPage({ libraryItems }: Props) {
  const [meta, setMeta] = useState<AutomationMetaResponse | null>(null);
  const [workflows, setWorkflows] = useState<AutomationWorkflowItem[]>([]);
  const [executions, setExecutions] = useState<AutomationExecutionItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);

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
      if ((data.workflows || []).length === 0) {
        setShowTemplates(true);
      }
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to load automations.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const triggerOptions = useMemo<MoonlitSelectOption[]>(() => {
    return (meta?.triggers || []).map((t) => ({
      value: t.id,
      label: t.label,
      badge: t.category,
      description: t.description,
    }));
  }, [meta?.triggers]);

  const conditionOptions = useMemo<MoonlitSelectOption[]>(() => {
    return (meta?.conditions || []).map((c) => ({ value: c.id, label: c.label }));
  }, [meta?.conditions]);

  const actionOptions = useMemo<MoonlitSelectOption[]>(() => {
    return (meta?.actions || []).map((a) => ({
      value: a.id,
      label: a.label,
      badge: a.requiresPermission !== 'user' ? a.requiresPermission : undefined,
    }));
  }, [meta?.actions]);

  const sampleAnimeOptions = useMemo<MoonlitSelectOption[]>(() => {
    return [
      { value: '', label: 'Sample anime…' },
      ...libraryItems.slice(0, 80).map((a) => ({ value: String(a.id), label: a.title })),
    ];
  }, [libraryItems]);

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
    setName('My custom rule');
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
    setShowTemplates(false);
    setBanner({ ok: true, text: `Loaded "${tpl.name}". Review the steps and save.` });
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
        setBanner({ ok: true, text: 'Workflow updated.' });
      } else {
        const res = await api.createAutomation(payload);
        loadIntoBuilder(res.workflow);
        setBanner({ ok: true, text: 'Workflow saved.' });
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
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6">
      {/* Editorial Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Automations
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Trigger-to-action rules with loop protection and zero-write dry runs
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meta && meta.templates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowTemplates((v) => !v)}
              className="ac-press inline-flex min-h-[40px] items-center rounded-full border border-white/[0.10] bg-white/[0.04] px-4 text-xs font-medium text-slate-200 hover:bg-white/[0.08] hover:text-white"
            >
              {showTemplates ? 'Hide templates' : 'Starter templates'}
            </button>
          )}
          <button
            type="button"
            onClick={resetToNew}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200"
          >
            <Plus className="h-3.5 w-3.5" /> New workflow
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            banner.ok
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-400/25 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Collapsible Starter Templates */}
      {meta && showTemplates && (
        <section className="space-y-2.5">
          <div className="text-xs font-medium text-slate-400">Starter templates</div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {meta.templates.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() => applyTemplate(tpl.key)}
                className="ac-press flex flex-col items-start gap-1 rounded-xl border border-white/[0.08] bg-[#0B0D1C] p-4 text-left transition-colors hover:border-white/[0.18]"
              >
                <div className="text-xs font-semibold text-white">{tpl.name}</div>
                <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-400">{tpl.description}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* LEFT: SAVED WORKFLOWS + RECENT LOG */}
        <div className="space-y-5 lg:col-span-1">
          <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">Saved workflows</h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums">{workflows.length}</span>
            </div>
            {loading && !meta ? (
              <div className="ac-skeleton h-24 rounded-xl" />
            ) : workflows.length === 0 ? (
              <p className="text-xs text-slate-400">Pick a starter template or build a rule in the editor.</p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    onClick={() => loadIntoBuilder(wf)}
                    className={`cursor-pointer rounded-lg px-2.5 py-3 transition-colors ${
                      selectedId === wf.id ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            wf.enabled ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        <span className="truncate text-xs font-medium text-white">{wf.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.updateAutomation(wf.id, { enabled: !wf.enabled, is_draft: false });
                            load();
                          }}
                          className={`rounded-lg p-1.5 ${
                            wf.enabled ? 'text-emerald-300 hover:bg-white/[0.06]' : 'text-slate-500 hover:text-white'
                          }`}
                          title={wf.enabled ? 'Disable' : 'Enable'}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.deleteAutomation(wf.id);
                            if (selectedId === wf.id) resetToNew();
                            load();
                          }}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={`Delete ${wf.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 pl-4 font-mono text-[10px] text-slate-400 tabular-nums">
                      {wf.trigger_type} · {wf.actions.length} actions · {wf.run_count} runs
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
            <h3 className="mb-3 font-display text-sm font-semibold text-white">Recent runs</h3>
            <div className="max-h-64 divide-y divide-white/[0.06] overflow-y-auto">
              {executions.map((ex) => (
                <div key={ex.id} className="py-2.5 first:pt-0 last:pb-0 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-100">{ex.workflow_name}</span>
                    <span
                      className={`shrink-0 font-mono text-[10px] ${
                        ex.status === 'ok'
                          ? 'text-emerald-300'
                          : ex.status === 'loop_blocked'
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                    {ex.trigger_event} · {ex.duration_ms}ms · {new Date(ex.created_at).toLocaleTimeString()}
                  </div>
                  {ex.error && <div className="mt-1 text-[11px] text-rose-300">{ex.error}</div>}
                </div>
              ))}
              {executions.length === 0 && <p className="text-xs text-slate-500">No executions logged yet.</p>}
            </div>
          </section>
        </div>

        {/* RIGHT: CALM VERTICAL PIPELINE BUILDER */}
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
            {/* Workflow Metadata Row */}
            <div className="grid gap-3 border-b border-white/[0.07] pb-5 sm:grid-cols-[1fr_auto]">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Workflow name"
                className="h-10 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3.5 text-sm font-medium text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-200">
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
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-400">
                  <input
                    type="checkbox"
                    checked={isDraft}
                    onChange={(e) => setIsDraft(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Draft
                </label>
                <label className="inline-flex items-center gap-1.5 text-slate-400">
                  Cooldown
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(Number(e.target.value) || 0)}
                    className="h-8 w-16 rounded-lg border border-white/[0.09] bg-white/[0.03] px-2 text-xs text-white tabular-nums"
                  />
                  <span className="text-[11px]">s</span>
                </label>
              </div>
            </div>

            {/* Quiet Vertical Pipeline */}
            <div className="pt-5">
              {/* STEP 01: TRIGGER */}
              <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-[11px] text-violet-300">01</span>
                  <span className="font-semibold text-white">Trigger</span>
                  <span className="text-slate-500">— when this event happens</span>
                </div>
                <MoonlitSelect
                  value={triggerType}
                  onChange={setTriggerType}
                  ariaLabel="Workflow trigger event"
                  searchable
                  size="sm"
                  options={triggerOptions}
                />
              </div>

              <div className="mx-auto h-5 w-px bg-white/[0.14]" />

              {/* STEP 02: CONDITIONS */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-[11px] text-violet-300">02</span>
                    <span className="font-semibold text-white">Conditions</span>
                    <span className="text-slate-500">— optional filter</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MoonlitSelect
                      value={combinator}
                      onChange={(v) => setCombinator(v as 'AND' | 'OR')}
                      ariaLabel="Condition match mode"
                      size="sm"
                      className="w-28"
                      options={[
                        { value: 'AND', label: 'Match all' },
                        { value: 'OR', label: 'Match any' },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => setRules([...rules, { type: 'rating', operator: '>=', value: 8 }])}
                      className="ac-press inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                    >
                      <Plus className="h-3 w-3" /> Rule
                    </button>
                  </div>
                </div>

                {rules.length === 0 ? (
                  <p className="text-xs text-slate-500">Runs every time the trigger fires.</p>
                ) : (
                  <div className="space-y-2">
                    {rules.map((r, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_110px_1fr_auto]">
                        <MoonlitSelect
                          value={r.type}
                          onChange={(val) => {
                            const copy = [...rules];
                            copy[idx] = { ...copy[idx], type: val };
                            setRules(copy);
                          }}
                          ariaLabel="Condition field"
                          size="sm"
                          options={conditionOptions}
                        />
                        <MoonlitSelect
                          value={r.operator}
                          onChange={(val) => {
                            const copy = [...rules];
                            copy[idx] = { ...copy[idx], operator: val };
                            setRules(copy);
                          }}
                          ariaLabel="Condition operator"
                          size="sm"
                          options={['>=', '<=', '==', '!=', 'includes', 'excludes', 'is', 'between'].map((op) => ({
                            value: op,
                            label: op,
                          }))}
                        />
                        <input
                          type="text"
                          value={String(r.value ?? '')}
                          onChange={(e) => {
                            const copy = [...rules];
                            copy[idx] = { ...copy[idx], value: e.target.value };
                            setRules(copy);
                          }}
                          placeholder="Value"
                          className={INPUT_CLS}
                        />
                        <button
                          type="button"
                          onClick={() => setRules(rules.filter((_, i) => i !== idx))}
                          className="ac-press flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label="Remove condition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mx-auto h-5 w-px bg-white/[0.14]" />

              {/* STEP 03: ACTIONS */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-[11px] text-violet-300">03</span>
                    <span className="font-semibold text-white">Actions</span>
                    <span className="text-slate-500">— executed in order</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActions([...actions, { type: 'add_tag', config: { tag: 'automated' } }])}
                    className="ac-press inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.09] bg-white/[0.04] px-2.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08]"
                  >
                    <Plus className="h-3 w-3" /> Action
                  </button>
                </div>

                <div className="space-y-2.5">
                  {actions.map((act, idx) => (
                    <div key={idx} className="space-y-2 rounded-xl border border-white/[0.07] bg-[#0B0D1C] p-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <MoonlitSelect
                            value={act.type}
                            onChange={(val) => {
                              const copy = [...actions];
                              copy[idx] = { type: val, config: {} };
                              setActions(copy);
                            }}
                            ariaLabel="Action type"
                            size="sm"
                            options={actionOptions}
                          />
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveAction(idx, -1)}
                            className="ac-press rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                            aria-label="Move action up"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveAction(idx, 1)}
                            className="ac-press rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                            aria-label="Move action down"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActions(actions.filter((_, i) => i !== idx))}
                            className="ac-press rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            aria-label="Delete action"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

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
                          className={`w-full ${INPUT_CLS}`}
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
                          className={`w-full ${INPUT_CLS}`}
                        />
                      )}
                      {act.type === 'change_status' && (
                        <MoonlitSelect
                          value={String(act.config.status || 'watching')}
                          onChange={(val) => {
                            const copy = [...actions];
                            copy[idx] = { ...act, config: { ...act.config, status: val } };
                            setActions(copy);
                          }}
                          ariaLabel="Target watch status"
                          size="sm"
                          options={[
                            { value: 'wishlist', label: 'Wishlist' },
                            { value: 'watching', label: 'Watching' },
                            { value: 'completed', label: 'Completed' },
                            { value: 'on_hold', label: 'On Hold' },
                            { value: 'dropped', label: 'Dropped' },
                          ]}
                        />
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
                            className={INPUT_CLS}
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
                            placeholder="Message or diary text"
                            className={INPUT_CLS}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer: Dry-Run Test + Save */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-5">
              <div className="flex flex-wrap items-center gap-2">
                <MoonlitSelect
                  value={testAnimeId}
                  onChange={setTestAnimeId}
                  ariaLabel="Sample anime for dry run"
                  size="sm"
                  className="w-44"
                  options={sampleAnimeOptions}
                />
                <input
                  type="number"
                  step="0.5"
                  value={testRating}
                  onChange={(e) => setTestRating(e.target.value)}
                  className="h-10 w-16 rounded-xl border border-white/[0.09] bg-white/[0.03] px-2.5 text-xs text-white tabular-nums"
                  title="Sample rating"
                />
                <button
                  type="button"
                  onClick={handleDryRun}
                  className="ac-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.10] bg-white/[0.04] px-3.5 text-xs font-medium text-slate-200 hover:bg-white/[0.08] hover:text-white"
                >
                  <FlaskConical className="h-3.5 w-3.5" /> Dry run
                </button>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="ac-press min-h-[40px] rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
              >
                {saving ? 'Saving…' : selectedId ? 'Update workflow' : 'Save workflow'}
              </button>
            </div>

            {dryRunResult && (
              <div className="mt-4 space-y-2 rounded-xl border border-white/[0.09] bg-white/[0.02] p-3.5 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-white">
                  {dryRunResult.executed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-300" />
                  )}
                  Dry-run result: {dryRunResult.status} (zero writes performed)
                </div>
                {dryRunResult.actionsLog.map((a, i) => (
                  <div key={i} className="font-mono text-[11px] text-slate-300">
                    {a.type}: {a.detail || a.error}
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
