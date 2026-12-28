import React, { useEffect, useState } from 'react';
import {
  Database,
  Upload,
  Download,
  RefreshCw,
  FileArchive,
  FileJson,
  FileText,
  Table2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ShieldCheck,
  RotateCcw,
  Lock,
  Trash2,
} from 'lucide-react';
import { api } from '../../api';
import type { BackupSnapshotItem, ImportBatchItem, ImportPreviewResult } from '../../types';
import {
  SettingsPageHeader,
  SettingsSection,
  SettingsBanner,
  SELECT_CLS,
  INPUT_CLS,
} from './SettingsPrimitives';

export function DataManagementPanel({
  onChanged,
  onOpenTasteExport,
}: {
  onChanged: () => void;
  onOpenTasteExport: () => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formatOverride, setFormatOverride] = useState('auto');
  const [conflictStrategy, setConflictStrategy] = useState<'merge_safe' | 'skip_existing' | 'overwrite_imported'>('merge_safe');
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<
    { id: number; filename: string; imported_at: string; total_rows: number; anime_imported: number; anime_updated: number }[]
  >([]);
  const [cacheHealth, setCacheHealth] = useState<{
    providers: { provider: string; entries: number; failingEntries: number }[];
    rateLimits: { provider: string; remaining: number | null; inCooldown: boolean; consecutiveFailures: number }[];
  } | null>(null);
  const [importBatches, setImportBatches] = useState<ImportBatchItem[]>([]);
  const [backups, setBackups] = useState<BackupSnapshotItem[]>([]);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [integrityReport, setIntegrityReport] = useState<{
    ok: boolean;
    dialect: string;
    integrity: string;
    foreignKeyViolations: number;
    dbSizeBytes: number;
  } | null>(null);

  async function loadMeta() {
    const [hist, health, batchRes, snapRes] = await Promise.all([
      api.getImportHistory().catch(() => ({ history: [] })),
      api.getMetadataHealth().catch(() => null),
      api.getImportBatches().catch(() => ({ batches: [] })),
      api.getBackups().catch(() => ({ snapshots: [] })),
    ]);
    setHistory(hist.history || []);
    setCacheHealth(health);
    setImportBatches(batchRes.batches || []);
    setBackups(snapRes.snapshots || []);
  }

  useEffect(() => {
    loadMeta();
  }, []);

  async function runPreview(file: File, fmt = formatOverride, strat = conflictStrategy) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.previewImportFile(file, { format: fmt, conflictStrategy: strat });
      setPreview(res.preview);
    } catch (e) {
      setPreview(null);
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Preview failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    await runPreview(file, formatOverride, conflictStrategy);
  }

  async function handleExecuteImport() {
    if (!selectedFile) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.executeImportFile(selectedFile, {
        format: formatOverride,
        conflictStrategy,
      });
      const s = res.summary as Record<string, number>;
      setBanner({
        ok: true,
        text: `Import complete (${res.summary.format}): ${s.added} added, ${s.merged} merged, ${s.updated} updated, ${s.skipped} skipped${s.subRatingsRestored ? ` · ${s.subRatingsRestored} sub-ratings restored` : ''}.`,
      });
      setPreview(null);
      setSelectedFile(null);
      await loadMeta();
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Import failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleEnrich() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.enrichLibrary();
      setBanner({
        ok: true,
        text: `Enriched ${res.enriched} anime via cached AniList/MAL metadata (${res.remaining} remaining).`,
      });
      await loadMeta();
      onChanged();
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Metadata enrichment failed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Data Management, Importers & Lossless Backups"
        description="Import from MyAnimeList (XML/CSV), AniList JSON, Yamtrack, Sequel CSV, or restore a lossless Moonlit JSON archive with full conflict preview."
      />

      <SettingsBanner status={banner} />

      {/* One-Click Multi-Format Importer */}
      <SettingsSection
        title="One-Click Importer (Auto-Detect & Preview)"
        description="Always previews additions, merges, updates, and skipped duplicates before writing to your database."
        icon={Upload}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-400">Source Format</label>
            <select
              value={formatOverride}
              onChange={(e) => {
                setFormatOverride(e.target.value);
                if (selectedFile) runPreview(selectedFile, e.target.value, conflictStrategy);
              }}
              className={SELECT_CLS}
            >
              <option value="auto">Auto-detect (Recommended)</option>
              <option value="mal_xml">MyAnimeList XML (.xml / .xml.gz)</option>
              <option value="mal_csv">MyAnimeList CSV (.csv)</option>
              <option value="anilist_json">AniList Export (.json)</option>
              <option value="kitsu_json">Kitsu Export (.json)</option>
              <option value="simkl_json">Simkl Export (.json)</option>
              <option value="yamtrack_csv">Yamtrack CSV (.csv)</option>
              <option value="yamtrack_json">Yamtrack JSON (.json)</option>
              <option value="sequel_csv">Sequel Library CSV (.csv)</option>
              <option value="moonlit_json">Moonlit Lossless Backup (.json)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-400">Conflict Resolution</label>
            <select
              value={conflictStrategy}
              onChange={(e) => {
                const next = e.target.value as 'merge_safe' | 'skip_existing' | 'overwrite_imported';
                setConflictStrategy(next);
                if (selectedFile) runPreview(selectedFile, formatOverride, next);
              }}
              className={SELECT_CLS}
            >
              <option value="merge_safe">Safe Merge (fill gaps, keep existing notes &amp; tiers)</option>
              <option value="skip_existing">Skip Existing (add brand-new anime only)</option>
              <option value="overwrite_imported">Update Existing from Import File</option>
            </select>
          </div>
        </div>

        <label className="ac-press flex cursor-pointer items-center justify-between rounded-2xl border border-dashed border-violet-400/35 bg-violet-500/[0.06] p-4 hover:bg-violet-500/[0.12]">
          <div className="flex items-center gap-3">
            <Upload className="h-5 w-5 text-violet-300" />
            <div>
              <p className="text-xs font-bold text-white">
                {selectedFile ? selectedFile.name : 'Choose MAL XML/CSV, AniList, Yamtrack, or Moonlit JSON file'}
              </p>
              <p className="text-[11px] text-slate-400">
                Supports .xml, .xml.gz, .csv, .json up to 25 MB · Dry-run preview first
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/[0.08] px-3 py-1 text-[11px] font-bold text-white">Browse</span>
          <input
            type="file"
            accept=".xml,.gz,.csv,.json"
            className="hidden"
            onChange={handleFilePicked}
            disabled={busy}
          />
        </label>

        {preview && (
          <div className="space-y-3 rounded-2xl border border-white/[0.10] bg-[#060711] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white">
                  Preview: <span className="text-violet-300">{preview.format}</span> ({preview.totalItems} records)
                </p>
                <p className="text-[11px] text-slate-400">
                  {preview.hasTemplates ? 'Includes rating templates · ' : ''}
                  {preview.hasSubRatings ? 'Includes custom sub-ratings · ' : ''}
                  {preview.hasWatchSessions ? 'Includes watch sessions/rewatches' : 'Standard library import'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold tabular-nums">
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-300">+{preview.toAdd} Add</span>
                <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-sky-300">~{preview.toMerge} Merge</span>
                <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-300">↻{preview.toUpdate} Update</span>
                <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-slate-400">={preview.toSkip} Skip</span>
              </div>
            </div>

            {preview.conflicts.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5" /> {preview.conflicts.length} Existing Title(s) Matched
                </p>
                <div className="max-h-32 space-y-1 overflow-y-auto text-[11px] text-slate-300">
                  {preview.conflicts.slice(0, 8).map((c, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.title}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {c.existingStatus} → {c.incomingStatus} ({c.resolution})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setSelectedFile(null);
                }}
                className="ac-press min-h-[38px] rounded-full bg-white/[0.06] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.12]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleExecuteImport}
                className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-emerald-400 px-5 text-xs font-bold text-[#060711] hover:bg-emerald-300 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy ? 'Importing…' : `Confirm Import (${preview.toAdd + preview.toMerge + preview.toUpdate} changes)`}
              </button>
            </div>
          </div>
        )}
      </SettingsSection>

      {/* Lossless Export & AI Prompt Export */}
      <SettingsSection
        title="Lossless Backups & AI Preference Exports"
        description="JSON v5.0 is the authoritative lossless archive (round-trip restores ratings, templates, sub-ratings, rewatches, notes, tiers, and feedback)."
        icon={Download}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <a
            href="/api/export/lossless"
            className="ac-press flex items-center gap-3 rounded-2xl border border-sky-400/30 bg-sky-500/10 p-4 hover:bg-sky-500/15"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
              <FileJson className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-white">Lossless JSON Archive (v5.0)</p>
              <p className="text-[11px] text-slate-400">100% round-trip backup of all tables &amp; notes</p>
            </div>
          </a>

          <a
            href="/api/export/csv-zip"
            className="ac-press flex items-center gap-3 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 hover:bg-amber-500/15"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <FileArchive className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-white">Multi-Table CSV ZIP</p>
              <p className="text-[11px] text-slate-400">Separate documented CSVs for anime, rewatches, sub-ratings &amp; episodes</p>
            </div>
          </a>

          <button
            type="button"
            onClick={onOpenTasteExport}
            className="ac-press flex items-center gap-3 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4 text-left hover:bg-violet-500/15"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-white">AI Taste Profile Prompt (.md)</p>
              <p className="text-[11px] text-slate-400">Includes ALL positive/negative/general notes, sub-ratings &amp; tiers</p>
            </div>
          </button>

          <a
            href="/api/export/preferences?format=csv"
            className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 hover:bg-white/[0.06]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-slate-200">
              <Table2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-bold text-white">Flat Library CSV</p>
              <p className="text-[11px] text-slate-400">Single spreadsheet with IDs, scores, tiers &amp; notes</p>
            </div>
          </a>
        </div>
      </SettingsSection>

      {/* Metadata Cache & Enrichment */}
      <SettingsSection
        title="Local Metadata Cache & Enrichment"
        description="Database-backed stale-while-revalidate cache protects pages from AniList/MAL rate limits."
        icon={Database}
        headerRight={
          <button
            type="button"
            disabled={busy}
            onClick={handleEnrich}
            className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-emerald-500/15 px-3.5 text-xs font-bold text-emerald-300 ring-1 ring-inset ring-emerald-400/30 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Enrich Missing Metadata
          </button>
        }
      >
        {cacheHealth && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {cacheHealth.providers.map((p) => (
              <div key={p.provider} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{p.provider}</p>
                <p className="mt-1 text-base font-extrabold text-white tabular-nums">{p.entries}</p>
                <p className="text-[10px] text-slate-500">cached records</p>
              </div>
            ))}
            {cacheHealth.providers.length === 0 && (
              <p className="col-span-full text-xs text-slate-500">No external metadata cached yet.</p>
            )}
          </div>
        )}

        {history.length > 0 && (
          <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recent Imports</p>
            {history.slice(0, 5).map((h) => (
              <div key={h.id} className="flex items-center justify-between text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <FileText className="h-3.5 w-3.5 text-slate-500" /> {h.filename}
                </span>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                  +{h.anime_imported} / ~{h.anime_updated}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>

      {/* Non-Destructive Import Batch Rollback */}
      {importBatches.length > 0 && (
        <SettingsSection
          title="Import Rollback Snapshots"
          description="Safely undo a recent import: removes newly added titles and restores prior ratings, tiers, and notes."
          icon={RotateCcw}
        >
          <div className="space-y-2">
            {importBatches.slice(0, 6).map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#060711] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-white">
                    {b.filename || b.format}{' '}
                    <span className="font-mono text-[10px] text-violet-300">({b.format})</span>
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    +{b.added_count} added · ~{b.modified_count} modified · {new Date(b.created_at).toLocaleString()}
                  </p>
                </div>
                {b.rolled_back ? (
                  <span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] font-bold text-slate-400">
                    Rolled Back
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm(`Rollback import "${b.filename}"?`)) return;
                      setBusy(true);
                      try {
                        const r = await api.rollbackImportBatch(b.id);
                        setBanner({
                          ok: true,
                          text: `Rolled back import: removed ${r.removedCount} added anime, restored ${r.restoredCount} modified anime.`,
                        });
                        await loadMeta();
                        onChanged();
                      } catch (e) {
                        setBanner({ ok: false, text: e instanceof Error ? e.message : 'Rollback failed' });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="ac-press inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" /> Rollback
                  </button>
                )}
              </div>
            ))}
          </div>
        </SettingsSection>
      )}

      {/* Verified & AES-256-GCM Encrypted Backups + DB Integrity */}
      <SettingsSection
        title="Verified & Encrypted Backup Snapshots (AES-256-GCM)"
        description="Atomic server-side backup snapshots with SHA-256 integrity checks, optional passphrase encryption, and one-click restore."
        icon={Lock}
        headerRight={
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await api.checkDatabaseIntegrity();
                setIntegrityReport(res);
                setBanner({
                  ok: res.ok,
                  text: res.ok
                    ? `Database integrity OK (${res.dialect}, ${res.foreignKeyViolations} FK violations, ${(res.dbSizeBytes / 1024).toFixed(1)} KB).`
                    : `Database integrity issue detected: ${res.integrity}`,
                });
              } catch (e) {
                setBanner({ ok: false, text: e instanceof Error ? e.message : 'Integrity check requires admin access' });
              } finally {
                setBusy(false);
              }
            }}
            className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[11px] font-bold text-slate-200 hover:bg-white/[0.12]"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> DB Integrity Check
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="password"
            value={backupPassphrase}
            onChange={(e) => setBackupPassphrase(e.target.value)}
            placeholder="Optional passphrase (6+ chars for AES-256-GCM encryption)"
            className={`${INPUT_CLS} min-w-[240px] flex-1`}
          />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.createBackup({
                  passphrase: backupPassphrase.trim() || undefined,
                });
                setBackupPassphrase('');
                setBanner({
                  ok: true,
                  text: `Snapshot created: ${r.snapshot.filename} (${r.snapshot.encrypted ? 'AES-256-GCM encrypted' : 'plain JSON'}, SHA-256 verified).`,
                });
                await loadMeta();
              } catch (e) {
                setBanner({ ok: false, text: e instanceof Error ? e.message : 'Backup failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" /> Create Snapshot
          </button>
        </div>

        {integrityReport && (
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
            Integrity: <strong>{integrityReport.integrity}</strong> · Foreign-key violations:{' '}
            <strong>{integrityReport.foreignKeyViolations}</strong>
          </div>
        )}

        {backups.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                placeholder="Passphrase for restoring encrypted snapshots…"
                className={`${INPUT_CLS} max-w-xs`}
              />
            </div>
            {backups.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#060711] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">
                    {snap.filename}{' '}
                    {snap.encrypted && (
                      <span className="ml-1 rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                        Encrypted
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {snap.anime_count} anime · {(snap.size_bytes / 1024).toFixed(1)} KB · {snap.trigger_type} ·{' '}
                    {new Date(snap.created_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const v = await api.verifyBackup(snap.id);
                      setBanner({
                        ok: v.valid,
                        text: v.valid ? `Checksum verified (${v.checksum?.slice(0, 12)}…)` : `Verification failed: ${v.reason}`,
                      });
                    }}
                    className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.14]"
                  >
                    Verify
                  </button>
                  <a
                    href={`/api/backups/${snap.id}/download`}
                    className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.14]"
                  >
                    Download
                  </a>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm(`Restore snapshot "${snap.filename}" using safe merge?`)) return;
                      setBusy(true);
                      try {
                        const r = await api.restoreBackup({
                          snapshotId: snap.id,
                          passphrase: restorePassphrase || undefined,
                          conflictStrategy: 'merge_safe',
                        });
                        setBanner({
                          ok: true,
                          text: `Restored snapshot: +${r.added} added, ~${r.merged} merged${r.decrypted ? ' (decrypted AES-256-GCM)' : ''}.`,
                        });
                        onChanged();
                      } catch (e) {
                        setBanner({ ok: false, text: e instanceof Error ? e.message : 'Restore failed' });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    aria-label="Delete snapshot"
                    onClick={async () => {
                      await api.deleteBackup(snap.id);
                      loadMeta();
                    }}
                    className="rounded-full p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
    </div>
  );
}
