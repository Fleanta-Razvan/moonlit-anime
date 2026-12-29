import React, { useEffect, useState } from 'react';
import {
  Download,
  Search,
  Check,
  Loader2,
  BookmarkCheck,
  Bookmark,
  Link2,
  Save,
  AlertTriangle,
  HardDrive,
  Sparkles,
  RefreshCw,
  Server,
  Layers,
  CheckCircle2,
  Sliders,
} from 'lucide-react';
import { api } from '../../api';
import { getCachedValue, setCachedValue } from '../../hooks/useSwrCache';
import type {
  ArrAnimeDetails,
  ArrReleaseItem,
  CanonicalMappingResponse,
  UnifiedAnimeAvailability,
} from '../../types';
import { AcquisitionBadge } from '../SeasonalChartsView';

interface ArrPanelCache {
  arr: ArrAnimeDetails | null;
  availability: UnifiedAnimeAvailability | null;
  mapping: CanonicalMappingResponse | null;
}

interface Props {
  animeId: number;
  format: string;
  onUpdated: () => void;
}

export const ArrAcquisitionPanel = React.memo(function ArrAcquisitionPanel({
  animeId,
  format,
  onUpdated,
}: Props) {
  const initCache = getCachedValue<ArrPanelCache>(`arr-panel:${animeId}`);
  const [arr, setArr] = useState<ArrAnimeDetails | null>(() => initCache?.arr ?? null);
  const [availability, setAvailability] = useState<UnifiedAnimeAvailability | null>(
    () => initCache?.availability ?? null
  );
  const [mapping, setMapping] = useState<CanonicalMappingResponse | null>(() => initCache?.mapping ?? null);
  const [loading, setLoading] = useState(() => !initCache);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quality Profile & Root Folder switcher
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [selectedRootFolder, setSelectedRootFolder] = useState<string>('');
  const [selectedStrategy, setSelectedStrategy] = useState<string>('');
  const [savingArrSettings, setSavingArrSettings] = useState(false);

  // Interactive Release Search & Auto-Select
  const [searchingReleases, setSearchingReleases] = useState(false);
  const [autoSelecting, setAutoSelecting] = useState(false);
  const [releases, setReleases] = useState<ArrReleaseItem[] | null>(null);
  const [releaseContextLabel, setReleaseContextLabel] = useState<string>('');
  const [grabbedGuids, setGrabbedGuids] = useState<Set<string>>(new Set());
  const [grabbingGuid, setGrabbingGuid] = useState<string | null>(null);

  // Canonical ID & Episode Mapping Manual Override form
  const [tvdbId, setTvdbId] = useState('');
  const [anidbId, setAnidbId] = useState('');
  const [defaultSeason, setDefaultSeason] = useState('1');
  const [epOffset, setEpOffset] = useState('0');
  const [savingMap, setSavingMap] = useState(false);

  // Per-episode override form
  const [epCanSeason, setEpCanSeason] = useState('1');
  const [epCanNum, setEpCanNum] = useState('1');
  const [epExtSeason, setEpExtSeason] = useState('1');
  const [epExtNum, setEpExtNum] = useState('1');
  const [epType, setEpType] = useState('regular');

  async function loadAll() {
    const cacheKey = `arr-panel:${animeId}`;
    const cached = getCachedValue<ArrPanelCache>(cacheKey);
    if (cached) {
      setArr(cached.arr);
      setAvailability(cached.availability);
      setMapping(cached.mapping);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      // Avoid redundant duplicate Sonarr/Radarr fetch — /availability already returns `arr`!
      const [availRes, mapRes] = await Promise.all([
        api.getAnimeAvailability(animeId).catch(() => null),
        api.getAnimeMapping(animeId).catch(() => null),
      ]);

      let mergedArr = (availRes?.arr || null) as ArrAnimeDetails | null;
      if (!mergedArr) {
        mergedArr = await api.getArrDetails(animeId).catch((e) => ({
          configured: false,
          service: (format === 'MOVIE' ? 'radarr' : 'sonarr') as 'sonarr' | 'radarr',
          error: e instanceof Error ? e.message : String(e),
        }));
      }

      const nextAvail = availRes?.availability || null;
      setCachedValue(cacheKey, { arr: mergedArr, availability: nextAvail, mapping: mapRes });
      setArr(mergedArr);
      setAvailability(nextAvail);
      if (mergedArr?.qualityProfileId) setSelectedProfileId(String(mergedArr.qualityProfileId));
      if (mergedArr?.rootFolderPath) setSelectedRootFolder(mergedArr.rootFolderPath);

      if (mapRes) {
        setMapping(mapRes);
        setTvdbId(mapRes.canonical.tvdb_id ? String(mapRes.canonical.tvdb_id) : '');
        setAnidbId(mapRes.canonical.anidb_id ? String(mapRes.canonical.anidb_id) : '');
        setDefaultSeason(String(mapRes.canonical.default_tvdb_season ?? 1));
        setEpOffset(String(mapRes.canonical.tvdb_episode_offset ?? 0));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [animeId]);

  async function handleMonitor(seasonNumber: number | null, monitored: boolean) {
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.monitorArr(animeId, { seasonNumber, monitored, searchImmediately: false });
      setStatusMsg(
        monitored
          ? `Monitoring enabled on ${res.service === 'radarr' ? 'Radarr' : 'Sonarr'}${
              seasonNumber !== null ? ` (Season ${seasonNumber})` : ''
            }.`
          : `Unmonitored${seasonNumber !== null ? ` Season ${seasonNumber}` : ' title'}.`
      );
      await loadAll();
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Monitoring update failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveArrSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingArrSettings(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.updateAnimeArrSettings(animeId, {
        qualityProfileId: selectedProfileId ? Number(selectedProfileId) : null,
        rootFolderPath: selectedRootFolder || null,
        monitoringStrategy: selectedStrategy || null,
        instanceId: arr?.instanceId ?? null,
      });
      setStatusMsg('Updated quality profile / root folder settings.');
      await loadAll();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Arr settings');
    } finally {
      setSavingArrSettings(false);
    }
  }

  async function handleRefreshLibraries() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.scanMediaLibrary({ provider: 'all' });
      setStatusMsg(
        res.triggered && res.triggered.length > 0
          ? `Triggered library scan on: ${res.triggered.join(', ')}.`
          : 'No media servers configured for refresh.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Library refresh failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncWatchState() {
    setBusy(true);
    setError(null);
    try {
      await api.syncAnimeWatchState(animeId);
      setStatusMsg('Synchronized watch state to connected media servers.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Watch state sync failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoSelectBest() {
    setAutoSelecting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.autoSelectRelease({
        animeId,
        seasonNumber: arr?.service === 'sonarr' ? arr.targetSeason ?? 1 : null,
        dryRun: false,
      });
      if (!res.ok || !res.selected) {
        setError(res.reason || 'No clean release matched your preferences.');
      } else {
        setStatusMsg(
          `Auto-selected & sent "${res.selected.title}" (Score ${res.selected.preferenceScore ?? 0}) to ${serviceName}.`
        );
        onUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-select failed');
    } finally {
      setAutoSelecting(false);
    }
  }

  async function handleToggleEpisode(episodeId: number, monitored: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api.toggleArrEpisodes(animeId, [episodeId], monitored);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update episode monitoring');
    } finally {
      setBusy(false);
    }
  }

  async function handleSearchReleases(opts?: {
    seasonNumber?: number | null;
    episodeId?: number | null;
    label?: string;
  }) {
    setSearchingReleases(true);
    setError(null);
    setStatusMsg(null);
    setReleaseContextLabel(opts?.label || 'All Releases');
    try {
      const res = await api.searchArrReleases(animeId, {
        seasonNumber: opts?.seasonNumber,
        episodeId: opts?.episodeId,
      });
      setReleases(res.releases || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Interactive release search failed');
      setReleases(null);
    } finally {
      setSearchingReleases(false);
    }
  }

  async function handleGrab(rel: ArrReleaseItem) {
    setGrabbingGuid(rel.guid);
    setError(null);
    setStatusMsg(null);
    try {
      await api.grabArrRelease(animeId, { guid: rel.guid, indexerId: rel.indexerId });
      setGrabbedGuids((prev) => new Set(prev).add(rel.guid));
      setStatusMsg(`Sent "${rel.title}" to ${arr?.service === 'radarr' ? 'Radarr' : 'Sonarr'}.`);
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send release to downloader');
    } finally {
      setGrabbingGuid(null);
    }
  }

  async function handleSaveCanonicalOverride(e: React.FormEvent) {
    e.preventDefault();
    setSavingMap(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.saveCanonicalOverride(animeId, {
        tvdb_id: tvdbId.trim() ? Number(tvdbId) : null,
        anidb_id: anidbId.trim() ? Number(anidbId) : null,
        default_tvdb_season: Number(defaultSeason) || 1,
        tvdb_episode_offset: Number(epOffset) || 0,
      });
      setStatusMsg('Saved canonical identity & season/cour offset override.');
      await loadAll();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save mapping override');
    } finally {
      setSavingMap(false);
    }
  }

  async function handleSaveEpisodeOverride(e: React.FormEvent) {
    e.preventDefault();
    setSavingMap(true);
    setError(null);
    try {
      await api.saveEpisodeMappingOverride(animeId, {
        provider: 'tvdb',
        canonical_season: Number(epCanSeason) || 1,
        canonical_episode: Number(epCanNum) || 1,
        external_season: Number(epExtSeason) || 0,
        external_episode: Number(epExtNum) || 1,
        episode_type: epType,
      });
      setStatusMsg('Saved manual episode mapping override.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save episode mapping');
    } finally {
      setSavingMap(false);
    }
  }

  if (loading) {
    return <div className="h-56 animate-pulse rounded-2xl bg-white/[0.04]" />;
  }

  const serviceName = arr?.service === 'radarr' ? 'Radarr' : 'Sonarr';
  const sum = availability?.summary;

  return (
    <div className="space-y-5">
      {statusMsg && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* 0. Unified 7-State Media Availability Summary */}
      {availability && sum && (
        <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-emerald-300" />
              <h3 className="text-sm font-bold text-white">Unified Media Availability</h3>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 tabular-nums">
                {sum.availabilityPct}% Playable
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleRefreshLibraries}
                className="ac-press inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                Refresh Library
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSyncWatchState}
                className="ac-press inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3 w-3 text-violet-300" />
                Sync Watch State
              </button>
            </div>
          </div>

          {/* 7 Strictly Separated State Counters */}
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {[
              { label: 'Monitored', val: sum.monitoredCount, tone: 'text-violet-200 bg-violet-500/10 border-violet-400/20' },
              { label: 'Missing', val: sum.missingCount, tone: sum.missingCount > 0 ? 'text-amber-200 bg-amber-500/10 border-amber-400/20' : 'text-slate-400 bg-white/[0.02] border-white/[0.05]' },
              { label: 'Downloading', val: sum.downloadingCount, tone: sum.downloadingCount > 0 ? 'text-sky-200 bg-sky-500/15 border-sky-400/25' : 'text-slate-400 bg-white/[0.02] border-white/[0.05]' },
              { label: 'Imported', val: sum.importedCount, tone: 'text-indigo-200 bg-indigo-500/10 border-indigo-400/20' },
              { label: 'Indexed', val: sum.indexedCount, tone: 'text-cyan-200 bg-cyan-500/10 border-cyan-400/20' },
              { label: 'Playable', val: sum.playableCount, tone: 'text-emerald-200 bg-emerald-500/15 border-emerald-400/25' },
              { label: 'Watched', val: sum.watchedCount, tone: 'text-white bg-white/[0.07] border-white/[0.12]' },
            ].map((s) => (
              <div key={s.label} className={`rounded-xl border px-2 py-1.5 text-center ${s.tone}`}>
                <div className="text-sm font-extrabold tabular-nums">{s.val}</div>
                <div className="text-[9px] font-semibold uppercase tracking-wider opacity-80">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Connected Servers & Media Stream Traits */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {availability.servers.length === 0 ? (
              <span className="text-slate-400">Not indexed on any connected Plex or Jellyfin server yet.</span>
            ) : (
              availability.servers.map((srv) => (
                <span
                  key={`${srv.provider}:${srv.serverId}`}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-200"
                >
                  <Layers className="h-3 w-3" />
                  {srv.provider.toUpperCase()} ({srv.playableCount}/{srv.itemCount})
                </span>
              ))
            )}
            {availability.mediaTraits.resolutions.map((r) => (
              <span key={r} className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono font-bold text-white">
                {r}
              </span>
            ))}
            {availability.mediaTraits.videoCodecs.map((c) => (
              <span key={c} className="rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-violet-200">
                {c}
              </span>
            ))}
            {availability.mediaTraits.hdrFormats.map((h) => (
              <span key={h} className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">
                {h}
              </span>
            ))}
            {availability.mediaTraits.audioLanguages.length > 0 && (
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-200">
                Audio: {availability.mediaTraits.audioLanguages.join(', ')}
              </span>
            )}
            {availability.mediaTraits.subtitleLanguages.length > 0 && (
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-300">
                Subs: {availability.mediaTraits.subtitleLanguages.join(', ')}
              </span>
            )}
          </div>

          {(sum.unindexedImportsCount > 0 || sum.duplicateItemsCount > 0 || sum.inaccessibleCount > 0) && (
            <div className="flex flex-wrap gap-2 text-[11px]">
              {sum.unindexedImportsCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {sum.unindexedImportsCount} imported file(s) not yet indexed on Plex/Jellyfin — click Refresh Library
                </span>
              )}
              {sum.duplicateItemsCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 text-sky-200">
                  {sum.duplicateItemsCount} item(s) have multiple versions/copies
                </span>
              )}
              {sum.inaccessibleCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
                  {sum.inaccessibleCount} inaccessible / missing file(s) on server
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 1. Sonarr / Radarr Monitoring Section */}
      <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-sky-300" />
            <h3 className="text-sm font-bold text-white">{serviceName} Acquisition</h3>
            {arr?.instanceName && (
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-400">
                {arr.instanceName}
              </span>
            )}
            {arr?.acquisitionState && <AcquisitionBadge state={arr.acquisitionState} />}
          </div>

          {arr?.configured && arr.canManageDownloads && (
            <div className="flex flex-wrap items-center gap-2">
              {arr.inLibrary ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleMonitor(null, !arr.monitored)}
                  className={`ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold ${
                    arr.monitored
                      ? 'bg-violet-500/20 text-violet-200 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30'
                      : 'bg-white/[0.07] text-slate-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {arr.monitored ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                  {arr.monitored ? 'Monitored' : 'Unmonitored'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleMonitor(arr.targetSeason ?? 1, true)}
                  className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-sky-500 px-4 text-xs font-bold text-[#060711] hover:bg-sky-400 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Add &amp; Monitor on {serviceName}
                </button>
              )}

              {arr.inLibrary && (
                <>
                  <button
                    type="button"
                    disabled={searchingReleases}
                    onClick={() =>
                      handleSearchReleases({
                        seasonNumber: arr.service === 'sonarr' ? arr.targetSeason ?? 1 : null,
                        label:
                          arr.service === 'sonarr'
                            ? `Season ${arr.targetSeason ?? 1} Releases`
                            : 'Movie Releases',
                      })
                    }
                    className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.15] disabled:opacity-50"
                  >
                    {searchingReleases ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    Interactive Search
                  </button>
                  <button
                    type="button"
                    disabled={autoSelecting}
                    onClick={handleAutoSelectBest}
                    className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-violet-500/20 px-3.5 text-xs font-bold text-violet-100 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30 disabled:opacity-50"
                  >
                    {autoSelecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Auto-Select Best
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {!arr?.configured ? (
          <p className="text-xs text-slate-400">
            Configure {serviceName} in Media Center → Settings to monitor seasons, switch quality profiles, browse interactive releases, and watch live download progress.
          </p>
        ) : (
          <>
            {arr.inLibrary && arr.canManageDownloads && ((arr.qualityProfiles?.length || 0) > 0 || (arr.rootFolders?.length || 0) > 0) && (
              <form
                onSubmit={handleSaveArrSettings}
                className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.06] bg-[#060711]/60 p-3 sm:grid-cols-4"
              >
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                    <Sliders className="h-3 w-3" /> Quality Profile
                  </label>
                  <select
                    value={selectedProfileId}
                    onChange={(e) => setSelectedProfileId(e.target.value)}
                    className="ac-select h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  >
                    <option value="">Keep current</option>
                    {(arr.qualityProfiles || []).map((q) => (
                      <option key={q.id} value={String(q.id)}>
                        {q.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-semibold text-slate-400">Root Folder</label>
                  <select
                    value={selectedRootFolder}
                    onChange={(e) => setSelectedRootFolder(e.target.value)}
                    className="ac-select h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  >
                    <option value="">Keep current</option>
                    {(arr.rootFolders || []).map((rf) => (
                      <option key={rf.id} value={rf.path}>
                        {rf.path}
                      </option>
                    ))}
                  </select>
                </div>
                {arr.service === 'sonarr' && (
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold text-slate-400">Monitor Strategy</label>
                    <select
                      value={selectedStrategy}
                      onChange={(e) => setSelectedStrategy(e.target.value)}
                      className="ac-select h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                    >
                      <option value="">No change</option>
                      <option value="all">All Episodes</option>
                      <option value="future">Future Episodes</option>
                      <option value="missing">Missing Episodes</option>
                      <option value="existing">Existing Episodes</option>
                      <option value="latestSeason">Latest Season</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                )}
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={savingArrSettings}
                    className="ac-press inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-white text-[11px] font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
                  >
                    {savingArrSettings ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                    Apply
                  </button>
                </div>
              </form>
            )}

            {arr.targetSeason && arr.episodeOffset ? (
              <p className="rounded-xl border border-violet-400/20 bg-violet-500/[0.08] px-3 py-2 text-[11px] text-violet-200">
                Split-cour mapping active: maps to <strong>TVDB Season {arr.targetSeason}</strong> with{' '}
                <strong>+{arr.episodeOffset} episode offset</strong>.
              </p>
            ) : null}

            {/* Season Monitoring Rows */}
            {arr.seasons && arr.seasons.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Seasons ({arr.seasons.length})
                </p>
                {arr.seasons.map((s) => (
                  <div
                    key={s.seasonNumber}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                      s.isTargetSeason
                        ? 'border-violet-400/35 bg-violet-500/[0.08]'
                        : 'border-white/[0.06] bg-[#060711]/70'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">
                        {s.seasonNumber === 0 ? 'Specials / OVAs (S0)' : `Season ${s.seasonNumber}`}
                      </span>
                      {s.isTargetSeason && (
                        <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                          Matched Entry
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {s.episodeFileCount}/{s.episodeCount || s.totalEpisodeCount} imported ({s.percentOfEpisodes}%)
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={searchingReleases}
                        onClick={() =>
                          handleSearchReleases({
                            seasonNumber: s.seasonNumber,
                            label: s.seasonNumber === 0 ? 'Specials Releases' : `Season ${s.seasonNumber} Releases`,
                          })
                        }
                        className="ac-press inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/[0.07] px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.14]"
                      >
                        <Search className="h-3 w-3" /> Search
                      </button>

                      {arr.canManageDownloads && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleMonitor(s.seasonNumber, !s.monitored)}
                          className={`ac-press inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 text-[11px] font-bold ${
                            s.monitored
                              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30'
                              : 'bg-white/[0.06] text-slate-400 hover:text-white'
                          }`}
                        >
                          {s.monitored ? 'Monitored' : 'Monitor'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Episode-level monitoring preview */}
            {arr.episodes && arr.episodes.length > 0 && (
              <details className="rounded-xl border border-white/[0.06] bg-[#060711]/60">
                <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-300">
                  Episode-Level Monitoring ({arr.episodes.length} episodes in Sonarr)
                </summary>
                <div className="max-h-56 divide-y divide-white/[0.05] overflow-y-auto border-t border-white/[0.06]">
                  {arr.episodes.slice(0, 60).map((ep) => {
                    const availEp = availability?.items.find(
                      (i) => i.seasonNumber === ep.seasonNumber && i.episodeNumber === ep.episodeNumber
                    );
                    return (
                      <div key={ep.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                        <div className="min-w-0 flex-1 truncate text-slate-200">
                          <span className="mr-1.5 font-mono text-slate-400">
                            S{String(ep.seasonNumber).padStart(2, '0')}E{String(ep.episodeNumber).padStart(2, '0')}
                          </span>
                          {ep.title || 'Untitled'}
                          {availEp?.states.playable ? (
                            <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                              PLAYABLE
                            </span>
                          ) : ep.hasFile ? (
                            <span className="ml-2 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-200">
                              IMPORTED
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleSearchReleases({
                                episodeId: ep.id,
                                label: `S${String(ep.seasonNumber).padStart(2, '0')}E${String(ep.episodeNumber).padStart(2, '0')}`,
                              })
                            }
                            className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/[0.14]"
                          >
                            Search
                          </button>
                          {arr.canManageDownloads && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleEpisode(ep.id, !ep.monitored)}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                ep.monitored ? 'bg-violet-500/20 text-violet-200' : 'bg-white/[0.05] text-slate-500'
                              }`}
                            >
                              {ep.monitored ? 'Monitored' : 'Off'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </>
        )}
      </div>

      {/* 2. Interactive Release Search Results (Strictly separated from Grab) */}
      {releases !== null && (
        <div className="space-y-2.5 rounded-2xl border border-sky-400/25 bg-[#060711] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-white">
                Interactive Search: {releaseContextLabel} ({releases.length} releases)
              </h4>
              <p className="text-[11px] text-slate-400">
                Read-only scored results — nothing downloads until you click Send to {serviceName}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReleases(null)}
              className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>

          {releases.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">No releases returned by indexers.</p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {releases.map((rel) => {
                const grabbed = grabbedGuids.has(rel.guid);
                return (
                  <div
                    key={`${rel.indexerId}-${rel.guid}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-all font-mono text-[11px] font-semibold text-white">{rel.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 tabular-nums">
                        {rel.preferenceScore !== undefined && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-200">
                            Score {rel.preferenceScore}
                          </span>
                        )}
                        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-bold text-violet-200">
                          {rel.quality}
                        </span>
                        {rel.releaseGroup && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-semibold text-sky-200">
                            [{rel.releaseGroup}]
                          </span>
                        )}
                        {rel.codec && (
                          <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-slate-200">{rel.codec}</span>
                        )}
                        {rel.hdr && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">
                            {rel.hdr}
                          </span>
                        )}
                        {rel.dualAudio && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200">Dual Audio</span>
                        )}
                        {(rel.subtitleLanguages?.length || 0) > 0 && (
                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-300">
                            Sub: {rel.subtitleLanguages!.join(', ')}
                          </span>
                        )}
                        <span className="font-semibold text-slate-200">{rel.sizeFormatted}</span>
                        <span>{rel.indexer}</span>
                        <span className="uppercase">{rel.protocol}</span>
                        {rel.seeders !== null && <span className="text-emerald-300">S:{rel.seeders}</span>}
                        {rel.isDuplicate && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">Duplicate</span>
                        )}
                      </div>
                      {(rel.mappingWarnings?.length || 0) > 0 && (
                        <p className="flex items-center gap-1 text-[10px] text-rose-300">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {rel.mappingWarnings![0]}
                        </p>
                      )}
                      {(rel.rejectionReasons?.length || rel.rejections?.length || 0) > 0 && (
                        <p className="flex items-center gap-1 text-[10px] text-amber-300">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {(rel.rejectionReasons || rel.rejections)[0]}
                        </p>
                      )}
                    </div>

                    {arr?.canManageDownloads && (
                      <button
                        type="button"
                        disabled={grabbingGuid === rel.guid || grabbed}
                        onClick={() => handleGrab(rel)}
                        className={`ac-press inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[11px] font-bold ${
                          grabbed
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-sky-500 text-[#060711] hover:bg-sky-400 disabled:opacity-50'
                        }`}
                      >
                        {grabbingGuid === rel.guid ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : grabbed ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        {grabbed ? 'Sent' : `Send to ${serviceName}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Canonical Identity & Manual Episode Mapping Overrides */}
      {mapping && (
        <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-violet-300" />
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-white">
                Canonical IDs &amp; Episode Mapping
              </h4>
            </div>
            <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
              Source: {mapping.canonical.mapping_source} · {Math.round((mapping.canonical.mapping_confidence || 0) * 100)}%
              {mapping.canonical.manual_override ? ' (Manual Override)' : ''}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 font-mono text-[11px] text-slate-300">
            <span className="rounded-lg bg-[#060711] px-2.5 py-1">Canonical #{mapping.canonical.id}</span>
            {mapping.canonical.anilist_id && (
              <span className="rounded-lg bg-[#060711] px-2.5 py-1">AniList: {mapping.canonical.anilist_id}</span>
            )}
            {mapping.canonical.mal_id && (
              <span className="rounded-lg bg-[#060711] px-2.5 py-1">MAL: {mapping.canonical.mal_id}</span>
            )}
            {mapping.canonical.tvdb_id && (
              <span className="rounded-lg bg-[#060711] px-2.5 py-1">TVDB: {mapping.canonical.tvdb_id}</span>
            )}
            {mapping.canonical.anidb_id && (
              <span className="rounded-lg bg-[#060711] px-2.5 py-1">AniDB: {mapping.canonical.anidb_id}</span>
            )}
          </div>

          <p className="text-[11px] text-slate-400">
            Detected structure: <strong>{mapping.hints.episodeType.toUpperCase()}</strong> — {mapping.hints.reason}
          </p>

          <form onSubmit={handleSaveCanonicalOverride} className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">TVDB ID</label>
              <input
                type="number"
                value={tvdbId}
                onChange={(e) => setTvdbId(e.target.value)}
                placeholder="e.g. 267440"
                className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">AniDB ID</label>
              <input
                type="number"
                value={anidbId}
                onChange={(e) => setAnidbId(e.target.value)}
                placeholder="Optional"
                className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">TVDB Season</label>
              <input
                type="number"
                min={0}
                value={defaultSeason}
                onChange={(e) => setDefaultSeason(e.target.value)}
                className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-slate-400">Ep Offset</label>
              <input
                type="number"
                min={0}
                value={epOffset}
                onChange={(e) => setEpOffset(e.target.value)}
                className="h-8 w-full rounded-lg border border-white/[0.10] bg-[#060711] px-2.5 text-xs text-white tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={savingMap}
                className="ac-press inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg bg-white text-[11px] font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
              >
                <Save className="h-3 w-3" /> Override
              </button>
            </div>
          </form>

          {/* Per-Episode Mapping Correction */}
          <details className="rounded-xl border border-white/[0.06] bg-[#060711]/60">
            <summary className="cursor-pointer px-3 py-2 text-[11px] font-semibold text-slate-300">
              Manual Episode Number Override ({mapping.mappings.length} mapped episodes)
            </summary>
            <div className="space-y-3 border-t border-white/[0.06] p-3">
              <form onSubmit={handleSaveEpisodeOverride} className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                <div>
                  <label className="block text-[10px] text-slate-400">Canon S</label>
                  <input
                    type="number"
                    min={0}
                    value={epCanSeason}
                    onChange={(e) => setEpCanSeason(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400">Canon Ep</label>
                  <input
                    type="number"
                    min={1}
                    value={epCanNum}
                    onChange={(e) => setEpCanNum(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400">TVDB S</label>
                  <input
                    type="number"
                    min={0}
                    value={epExtSeason}
                    onChange={(e) => setEpExtSeason(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400">TVDB Ep</label>
                  <input
                    type="number"
                    min={1}
                    value={epExtNum}
                    onChange={(e) => setEpExtNum(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] px-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400">Type</label>
                  <select
                    value={epType}
                    onChange={(e) => setEpType(e.target.value)}
                    className="ac-select mt-0.5 h-9 w-full rounded-lg border border-white/[0.10] bg-[#0B0D1C] pl-2.5 text-xs text-white sm:h-8"
                  >
                    <option value="regular">Regular</option>
                    <option value="ova">OVA</option>
                    <option value="ona">ONA</option>
                    <option value="special">Special</option>
                    <option value="movie">Movie</option>
                    <option value="recap">Recap</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={savingMap}
                    className="h-8 w-full rounded-lg bg-violet-600 text-[11px] font-bold text-white hover:bg-violet-500"
                  >
                    Pin Ep
                  </button>
                </div>
              </form>

              {mapping.mappings.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-white/[0.06] font-mono text-[10px]">
                  {mapping.mappings.slice(0, 24).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between border-b border-white/[0.04] px-2.5 py-1 text-slate-300 last:border-b-0"
                    >
                      <span>
                        Canon S{m.canonical_season}E{m.canonical_episode} → TVDB S{m.external_season}E
                        {m.external_episode} ({m.episode_type})
                      </span>
                      <span className={m.is_manual_override ? 'font-bold text-violet-300' : 'text-slate-500'}>
                        {m.is_manual_override ? 'manual' : m.mapping_source}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
});
