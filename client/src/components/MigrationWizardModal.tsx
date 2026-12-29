import React, { useState } from 'react';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  FileCode2,
  Globe,
} from 'lucide-react';
import { api } from '../api';
import type { ImportPreviewResult } from '../types';
import { SheetModal } from './SheetModal';

interface Props {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

type SourceId = 'anilist_user' | 'anilist_file' | 'mal' | 'moonlit' | 'other';

export function MigrationWizardModal({ open, onClose, onImported }: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [source, setSource] = useState<SourceId>('anilist_user');
  const [anilistUsername, setAnilistUsername] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [conflictStrategy, setConflictStrategy] = useState<'merge_safe' | 'prefer_imported' | 'keep_existing' | 'skip'>('merge_safe');
  const [conflictOverrides, setConflictOverrides] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetAll = () => {
    setStep(1);
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    setConflictOverrides({});
  };

  const handleLoadAndPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      let targetFile = file;
      if (source === 'anilist_user') {
        if (!anilistUsername.trim()) {
          throw new Error('Enter your public AniList username (no password needed).');
        }
        const fetched = await api.fetchAniListUsername(anilistUsername.trim());
        const blob = new Blob([JSON.stringify(fetched.exportJson, null, 2)], { type: 'application/json' });
        targetFile = new File([blob], `anilist-${fetched.username}.json`, { type: 'application/json' });
        setFile(targetFile);
      }
      if (!targetFile) throw new Error('Choose an export file first.');
      const res = await api.previewImportFile(targetFile, { conflictStrategy });
      setPreview(res.preview);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.executeImportFile(file, {
        conflictStrategy,
        conflictOverrides,
      });
      setResult(res.summary || {});
      setStep(4);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Migration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    const batchId = Number(result?.batchId || 0);
    if (!batchId) return;
    setBusy(true);
    setError(null);
    try {
      await api.rollbackImportBatch(batchId);
      setResult((prev) => (prev ? { ...prev, rolledBack: true } : prev));
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setBusy(false);
    }
  };

  const ambiguousMatches = preview?.ambiguousMatches || [];

  return (
    <SheetModal
      open={open}
      onClose={() => {
        resetAll();
        onClose();
      }}
      ariaLabel="AniList & MyAnimeList Migration Wizard"
      maxWidthClass="max-w-3xl"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-white">Library migration</h2>
              <p className="text-xs text-slate-400">
                Step {step} of 4 · Preserves ratings, progress, dates, rewatches, notes &amp; custom lists
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetAll();
                onClose();
              }}
              className="ac-press rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/[0.12] hover:text-white"
            >
              Close
            </button>
          </div>
        </div>

        <div className="ac-scroll-contain flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* STEP 1: CHOOSE SOURCE */}
          {step === 1 && (
            <div className="space-y-3">
              <div className="text-sm font-bold text-white">1. Select where you are migrating from</div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'anilist_user' as const,
                      title: 'AniList Public Profile (Direct)',
                      desc: 'Fetch directly via official AniList GraphQL API using your username — zero passwords required.',
                      icon: Globe,
                    },
                    {
                      id: 'anilist_file' as const,
                      title: 'AniList JSON Export',
                      desc: 'Upload an exported AniList JSON file with full notes, custom lists & scores.',
                      icon: FileCode2,
                    },
                    {
                      id: 'mal' as const,
                      title: 'MyAnimeList (XML / CSV)',
                      desc: 'Supports official MAL XML exports (.xml) and MAL CSV exports including rewatch counts.',
                      icon: Upload,
                    },
                    {
                      id: 'moonlit' as const,
                      title: 'Moonlit Backup / Kitsu / Simkl / CSV',
                      desc: 'Auto-detects Moonlit lossless JSON, Yamtrack, Kitsu, Simkl, or generic CSV.',
                      icon: Sparkles,
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSource(opt.id)}
                      className={`flex flex-col items-start gap-1.5 rounded-2xl border p-4 text-left transition-all ${
                        source === opt.id
                          ? 'border-violet-400 bg-violet-500/15'
                          : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <Icon className="h-4 w-4 text-violet-300" />
                      <div className="text-xs font-bold text-white">{opt.title}</div>
                      <p className="text-[11px] text-slate-400">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 2: UPLOAD / AUTHORIZE & STRATEGY */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="text-sm font-bold text-white">
                2. {source === 'anilist_user' ? 'Enter your AniList username' : 'Upload your export file'}
              </div>
              {source === 'anilist_user' ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={anilistUsername}
                    onChange={(e) => setAnilistUsername(e.target.value)}
                    placeholder="Your public AniList username"
                    className="w-full rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-violet-400 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-400">
                    Moonlit never asks for your AniList password. Only public list entries, scores, dates, notes, and favorites are retrieved.
                  </p>
                </div>
              ) : (
                <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/15 bg-white/[0.02] p-8 text-center hover:border-violet-400/50">
                  <Upload className="h-6 w-6 text-violet-300" />
                  <span className="text-xs font-semibold text-white">
                    {file ? file.name : 'Click to select .xml, .json, or .csv export'}
                  </span>
                  <input
                    type="file"
                    accept=".xml,.json,.csv,.txt"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              )}

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-300">Default Conflict Resolution</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      { id: 'merge_safe', label: 'Merge Safe' },
                      { id: 'prefer_imported', label: 'Prefer Imported' },
                      { id: 'keep_existing', label: 'Keep Existing' },
                      { id: 'skip', label: 'Skip Existing' },
                    ] as const
                  ).map((cs) => (
                    <button
                      key={cs.id}
                      type="button"
                      onClick={() => setConflictStrategy(cs.id)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        conflictStrategy === cs.id
                          ? 'border-violet-400 bg-violet-500/20 text-white'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      {cs.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: PREVIEW, AMBIGUOUS MATCHES & CONFLICTS */}
          {step === 3 && preview && (
            <div className="space-y-4">
              <div className="text-sm font-bold text-white">
                3. Migration Preview ({preview.format})
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl bg-emerald-500/15 p-3">
                  <div className="text-[10px] uppercase text-emerald-300">To Add</div>
                  <div className="text-xl font-extrabold text-white tabular-nums">{preview.toAdd}</div>
                </div>
                <div className="rounded-xl bg-violet-500/15 p-3">
                  <div className="text-[10px] uppercase text-violet-300">To Merge / Update</div>
                  <div className="text-xl font-extrabold text-white tabular-nums">
                    {preview.toMerge + preview.toUpdate}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-500/15 p-3">
                  <div className="text-[10px] uppercase text-slate-300">Skipped</div>
                  <div className="text-xl font-extrabold text-white tabular-nums">{preview.toSkip}</div>
                </div>
                <div className="rounded-xl bg-amber-500/15 p-3">
                  <div className="text-[10px] uppercase text-amber-300">Ambiguous</div>
                  <div className="text-xl font-extrabold text-white tabular-nums">{ambiguousMatches.length}</div>
                </div>
              </div>

              {ambiguousMatches.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                    <AlertTriangle className="h-4 w-4" /> Ambiguous Title Matches (Kept Separate — Never Auto-Merged)
                  </div>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto text-[11px] text-amber-100">
                    {ambiguousMatches.slice(0, 10).map((m, idx) => (
                      <div key={idx} className="rounded-lg bg-black/25 px-2.5 py-1.5">
                        <strong>{m.title}</strong> resembles <em>{m.candidateTitle}</em> ({Math.round(m.confidence * 100)}%) — {m.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.conflicts && preview.conflicts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-slate-300">
                    Existing Matches &amp; Per-Item Conflict Resolution ({preview.conflicts.length})
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {preview.conflicts.slice(0, 30).map((item, idx) => {
                      const key = item.conflictKey || item.title.toLowerCase();
                      return (
                        <div
                          key={`${key}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-white">{item.title}</div>
                            <div className="text-[10px] text-slate-400">
                              Matches &ldquo;{item.existingTitle}&rdquo; · Default: {item.resolution}
                            </div>
                          </div>
                          <select
                            value={conflictOverrides[key] || conflictStrategy}
                            onChange={(e) =>
                              setConflictOverrides((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            className="ac-select rounded-lg border border-white/[0.10] bg-[#12152a] px-2.5 py-1.5 text-xs text-white"
                          >
                            <option value="merge_safe">Merge Safe</option>
                            <option value="prefer_imported">Prefer Imported</option>
                            <option value="keep_existing">Keep Existing</option>
                            <option value="skip">Skip</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: COMPLETION REPORT + ROLLBACK */}
          {step === 4 && result && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
                <span className="text-sm font-bold">
                  {result.rolledBack ? 'Migration Rolled Back Cleanly' : 'Migration Completed Successfully'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-white/[0.04] p-3">
                  <div className="text-[10px] uppercase text-slate-400">Added</div>
                  <div className="text-lg font-extrabold text-white">{Number(result.added || 0)}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-3">
                  <div className="text-[10px] uppercase text-slate-400">Updated / Merged</div>
                  <div className="text-lg font-extrabold text-white">
                    {Number(result.updated || 0) + Number(result.merged || 0)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-3">
                  <div className="text-[10px] uppercase text-slate-400">Preserved Notes</div>
                  <div className="text-lg font-extrabold text-violet-200">{Number(result.preservedNotes || 0)}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-3">
                  <div className="text-[10px] uppercase text-slate-400">Preserved Ratings</div>
                  <div className="text-lg font-extrabold text-amber-200">{Number(result.preservedRatings || 0)}</div>
                </div>
              </div>
              {Boolean(result.batchId) && !result.rolledBack && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRollback}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Undo &amp; Rollback This Migration
                </button>
              )}
            </div>
          )}
        </div>

        {/* Safe-area-aware Footer */}
        <div className="pb-safe flex shrink-0 items-center justify-between border-t border-white/[0.08] px-5 pt-3.5">
          {step > 1 && step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : 1))}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white/[0.06] px-4 text-xs font-medium text-slate-200 hover:bg-white/[0.12]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          ) : (
            <div />
          )}

          {step === 1 && (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200"
            >
              Continue <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {step === 2 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLoadAndPreview}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-45"
            >
              {busy ? 'Analyzing…' : 'Preview migration'} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleExecuteImport}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-45"
            >
              {busy ? 'Migrating…' : 'Run safe migration'}
            </button>
          )}
          {step === 4 && (
            <button
              type="button"
              onClick={() => {
                resetAll();
                onClose();
              }}
              className="ac-press inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#060711] hover:bg-slate-200"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </SheetModal>
  );
}
