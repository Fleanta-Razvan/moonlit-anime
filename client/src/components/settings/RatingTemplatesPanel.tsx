import React, { useEffect, useState } from 'react';
import { Sliders, Plus, Trash2, ArrowUp, ArrowDown, Star, Check } from 'lucide-react';
import { api } from '../../api';
import type { RatingTemplate } from '../../types';
import {
  SettingsPageHeader,
  SettingsSection,
  SettingsField,
  SettingsBanner,
  SettingsSaveButton,
  INPUT_CLS,
  SELECT_CLS,
} from './SettingsPrimitives';

interface DraftCriterion {
  id?: number;
  key?: string;
  label: string;
  description: string;
  weight: number;
}

export function RatingTemplatesPanel({ onChanged }: { onChanged: () => void }) {
  const [templates, setTemplates] = useState<RatingTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<number | 'new'>('new');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scaleMax, setScaleMax] = useState(10);
  const [scaleStep, setScaleStep] = useState(0.5);
  const [isDefault, setIsDefault] = useState(false);
  const [criteria, setCriteria] = useState<DraftCriterion[]>([]);

  function populateEditor(tpl: RatingTemplate | null) {
    if (!tpl) {
      setSelectedId('new');
      setName('Custom Rubric');
      setDescription('');
      setScaleMax(10);
      setScaleStep(0.5);
      setIsDefault(false);
      setCriteria([
        { label: 'Story', description: '', weight: 25 },
        { label: 'Characters', description: '', weight: 25 },
        { label: 'Emotional Impact', description: '', weight: 25 },
        { label: 'Pacing & Ending', description: '', weight: 25 },
      ]);
      return;
    }
    setSelectedId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description || '');
    setScaleMax(tpl.scale_max);
    setScaleStep(tpl.scale_step);
    setIsDefault(tpl.is_default);
    setCriteria(
      tpl.criteria.map((c) => ({
        id: c.id,
        key: c.key,
        label: c.label,
        description: c.description || '',
        weight: c.weight,
      }))
    );
  }

  async function load(keepId?: number) {
    setLoading(true);
    try {
      const res = await api.getRatingTemplates();
      setTemplates(res.templates);
      const target =
        (keepId ? res.templates.find((t) => t.id === keepId) : null) ||
        res.templates.find((t) => t.is_default) ||
        res.templates[0] ||
        null;
      populateEditor(target);
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Failed to load rating templates' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const totalWeight = criteria.reduce((s, c) => s + Math.max(0, Number(c.weight) || 0), 0) || 1;

  function moveCriterion(idx: number, dir: -1 | 1) {
    const next = [...criteria];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setCriteria(next);
  }

  async function handleSave() {
    if (!name.trim()) {
      setBanner({ ok: false, text: 'Give your template a name before saving.' });
      return;
    }
    const cleanCriteria = criteria.filter((c) => c.label.trim());
    if (cleanCriteria.length === 0) {
      setBanner({ ok: false, text: 'Add at least one criterion with a label.' });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      if (selectedId === 'new') {
        const res = await api.createRatingTemplate({
          name: name.trim(),
          description: description.trim(),
          scale_max: scaleMax,
          scale_step: scaleStep,
          is_default: isDefault,
          criteria: cleanCriteria,
        });
        await load(res.template.id);
        setBanner({ ok: true, text: `Created template "${res.template.name}".` });
      } else {
        const res = await api.updateRatingTemplate(selectedId, {
          name: name.trim(),
          description: description.trim(),
          scale_max: scaleMax,
          scale_step: scaleStep,
          is_default: isDefault,
          criteria: cleanCriteria,
        });
        await load(res.template.id);
        setBanner({ ok: true, text: `Saved "${res.template.name}" and recalculated weighted anime scores.` });
      }
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Could not save template' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (selectedId === 'new') return;
    setSaving(true);
    setBanner(null);
    try {
      await api.deleteRatingTemplate(selectedId);
      await load();
      setBanner({ ok: true, text: 'Template deleted.' });
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Could not delete template' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Weighted Sub-Rating Templates"
        description="Build custom rating criteria with normalized weights. Missing criteria are automatically excluded instead of being counted as zero, and per-criterion scores directly inform recommendations."
        actions={
          <button
            type="button"
            onClick={() => {
              setBanner(null);
              populateEditor(null);
            }}
            className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200"
          >
            <Plus className="h-3.5 w-3.5" /> New Template
          </button>
        }
      />

      <SettingsBanner status={banner} />

      {loading ? (
        <div className="h-44 animate-pulse rounded-[22px] bg-white/[0.04]" />
      ) : (
        <>
          {/* Template Selector Strip */}
          <div className="flex flex-wrap gap-2">
            {templates.map((t) => {
              const active = selectedId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setBanner(null);
                    populateEditor(t);
                  }}
                  className={`ac-press inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/20'
                      : 'bg-white/[0.05] text-slate-300 ring-1 ring-inset ring-white/[0.08] hover:bg-white/[0.10] hover:text-white'
                  }`}
                >
                  {t.is_default && <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />}
                  <span>{t.name}</span>
                  <span className="text-[10px] opacity-75">/{t.scale_max}</span>
                </button>
              );
            })}
          </div>

          <SettingsSection
            title={selectedId === 'new' ? 'Create New Rating Template' : `Edit "${name}"`}
            description="Adjust scale, criteria order, and relative weights. Weights normalize automatically to 100%."
            icon={Sliders}
            headerRight={
              selectedId !== 'new' && templates.length > 1 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-rose-500/15 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              ) : null
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SettingsField label="Template Name">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Romance & Character Focus"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Description">
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional note on when you use this rubric"
                  className={INPUT_CLS}
                />
              </SettingsField>
              <SettingsField label="Rating Scale">
                <select
                  value={scaleMax}
                  onChange={(e) => {
                    const nextMax = Number(e.target.value);
                    setScaleMax(nextMax);
                    setScaleStep(nextMax === 100 ? 1 : 0.5);
                  }}
                  className={SELECT_CLS}
                >
                  <option value={10}>10-point scale (0–10)</option>
                  <option value={5}>5-star scale (0–5)</option>
                  <option value={100}>100-point scale (0–100)</option>
                </select>
              </SettingsField>
              <SettingsField label="Increment Step">
                <select
                  value={scaleStep}
                  onChange={(e) => setScaleStep(Number(e.target.value))}
                  className={SELECT_CLS}
                >
                  <option value={0.5}>0.5 increments</option>
                  <option value={1}>Whole numbers (1)</option>
                  <option value={0.1}>0.1 fine precision</option>
                </select>
              </SettingsField>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-[#060711] text-violet-500"
              />
              Set as my default rating template
            </label>

            {/* Criteria List */}
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Criteria ({criteria.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setCriteria([...criteria, { label: '', description: '', weight: 10 }])
                  }
                  className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/[0.07] px-3 text-[11px] font-bold text-white hover:bg-white/[0.14]"
                >
                  <Plus className="h-3 w-3" /> Add Criterion
                </button>
              </div>

              <div className="space-y-2">
                {criteria.map((c, idx) => {
                  const pct = ((Math.max(0, Number(c.weight) || 0) / totalWeight) * 100).toFixed(1);
                  return (
                    <div
                      key={c.id ?? `draft-${idx}`}
                      className="grid grid-cols-1 gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 sm:grid-cols-[1fr_110px_auto]"
                    >
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={c.label}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setCriteria(next);
                          }}
                          placeholder="Criterion name (e.g. Character Chemistry)"
                          className={INPUT_CLS}
                        />
                        <input
                          type="text"
                          value={c.description}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setCriteria(next);
                          }}
                          placeholder="Optional description"
                          className="h-8 w-full rounded-lg border border-white/[0.06] bg-[#060711]/70 px-3 text-[11px] text-slate-300 placeholder-slate-600 focus:border-violet-400 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[10px] font-semibold uppercase text-slate-400">
                          Weight ({pct}%)
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          max={1000}
                          step={1}
                          value={c.weight}
                          onChange={(e) => {
                            const next = [...criteria];
                            next[idx] = { ...next[idx], weight: Math.max(0.5, Number(e.target.value) || 1) };
                            setCriteria(next);
                          }}
                          className={`${INPUT_CLS} tabular-nums`}
                        />
                      </div>

                      <div className="flex items-center justify-end gap-1 sm:self-center">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCriterion(idx, -1)}
                          aria-label="Move criterion up"
                          className="ac-press flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] text-slate-300 hover:bg-white/[0.12] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === criteria.length - 1}
                          onClick={() => moveCriterion(idx, 1)}
                          aria-label="Move criterion down"
                          className="ac-press flex h-9 w-9 items-center justify-center rounded-lg bg-white/[0.05] text-slate-300 hover:bg-white/[0.12] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={criteria.length <= 1}
                          onClick={() => setCriteria(criteria.filter((_, i) => i !== idx))}
                          aria-label="Remove criterion"
                          className="ac-press flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.07] pt-4">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <Check className="h-3.5 w-3.5 text-emerald-400" /> Weights automatically normalize to 100%
              </span>
              <SettingsSaveButton saving={saving} label="Save Template" onClick={handleSave} />
            </div>
          </SettingsSection>
        </>
      )}
    </div>
  );
}
