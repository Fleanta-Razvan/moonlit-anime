import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileDown,
  Film,
  FolderSync,
  HardDrive,
  Layers,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  Tv,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect } from '../components/MoonlitSelect';
import type {
  ArrDownloadItem,
  ArrReleaseItem,
  AuthUser,
  BackgroundJobItem,
  IntegrationInstanceItem,
  MediaActivityItem,
  MediaCenterOverviewResponse,
  MediaServiceHealth,
  QbittorrentItem,
  ScoredAnime,
  SyncRunRecord,
  UncertainMatchItem,
} from '../types';

type MediaTab =
  | 'overview'
  | 'libraries'
  | 'acquisition'
  | 'downloads'
  | 'releases'
  | 'sync'
  | 'activity'
  | 'diagnostics'
  | 'settings';

const MEDIA_TABS: { id: MediaTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: Server },
  { id: 'libraries', label: 'Libraries', icon: Layers },
  { id: 'acquisition', label: 'Acquisition', icon: Sparkles },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'releases', label: 'Release Search', icon: Search },
  { id: 'sync', label: 'Synchronization', icon: FolderSync },
  { id: 'activity', label: 'Activity & Logs', icon: Activity },
  { id: 'diagnostics', label: 'Diagnostics', icon: Stethoscope },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface Props {
  user: AuthUser;
  libraryItems: ScoredAnime[];
  onOpenAnime: (animeId: number) => void;
  onChanged: () => void;
}

export function MediaCenterPage({ user, libraryItems, onOpenAnime, onChanged }: Props) {
  const [tab, setTab] = useState<MediaTab>('overview');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  // Overview
  const [overview, setOverview] = useState<MediaCenterOverviewResponse | null>(null);

  // Libraries
  const [libraries, setLibraries] = useState<Awaited<ReturnType<typeof api.getMediaCenterLibraries>> | null>(null);
  const [libSubTab, setLibSubTab] = useState<'recent' | 'unmatched' | 'duplicates' | 'inaccessible' | 'removed' | 'uncertain'>('recent');

  // Acquisition
  const [acquisition, setAcquisition] = useState<Awaited<ReturnType<typeof api.getMediaCenterAcquisition>> | null>(null);
  const [selectedBulkIds, setSelectedBulkIds] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  // Downloads
  const [downloads, setDownloads] = useState<Awaited<ReturnType<typeof api.getMediaCenterDownloads>> | null>(null);
  const [confirmCancelKey, setConfirmCancelKey] = useState<string | null>(null);

  // Release Search
  const [searchAnimeId, setSearchAnimeId] = useState<string>('');
  const [searchSeason, setSearchSeason] = useState<string>('');
  const [searchingRel, setSearchingRel] = useState(false);
  const [releases, setReleases] = useState<ArrReleaseItem[] | null>(null);
  const [grabbedGuids, setGrabbedGuids] = useState<Set<string>>(new Set());

  // Sync
  const [syncData, setSyncData] = useState<Awaited<ReturnType<typeof api.getMediaCenterSync>> | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  // Activity
  const [activityItems, setActivityItems] = useState<MediaActivityItem[]>([]);
  const [activityProvider, setActivityProvider] = useState<string>('all');

  // Diagnostics
  const [diagnostics, setDiagnostics] = useState<Awaited<ReturnType<typeof api.getMediaCenterDiagnostics>> | null>(null);

  // Settings (Multi-Instance + Release Prefs)
  const [instances, setInstances] = useState<IntegrationInstanceItem[]>([]);
  const [newInstType, setNewInstType] = useState<IntegrationInstanceItem['service_type']>('plex');
  const [newInstName, setNewInstName] = useState('');
  const [newInstUrl, setNewInstUrl] = useState('');
  const [newInstSecret, setNewInstSecret] = useState('');
  const [newInstTls, setNewInstTls] = useState(false);
  const [savingInst, setSavingInst] = useState(false);

  // Release prefs form
  const [prefRes, setPrefRes] = useState('1080p');
  const [prefCodec, setPrefCodec] = useState('hevc');
  const [prefHdr, setPrefHdr] = useState(false);
  const [prefLang, setPrefLang] = useState('english');
  const [prefSub, setPrefSub] = useState('');
  const [prefMaxGb, setPrefMaxGb] = useState('');
  const [prefGroups, setPrefGroups] = useState('SubsPlease, Erai-raws, EMBER');
  const [blockedGroups, setBlockedGroups] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);

  const notify = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 4500);
  };

  const loadTabData = useCallback(
    async (target: MediaTab, fresh = false) => {
      setLoading(true);
      try {
        if (target === 'overview') {
          setOverview(await api.getMediaCenterOverview(true));
        } else if (target === 'libraries') {
          setLibraries(await api.getMediaCenterLibraries());
        } else if (target === 'acquisition') {
          setAcquisition(await api.getMediaCenterAcquisition());
        } else if (target === 'downloads') {
          setDownloads(await api.getMediaCenterDownloads(fresh));
        } else if (target === 'sync') {
          setSyncData(await api.getMediaCenterSync());
        } else if (target === 'activity') {
          const r = await api.getMediaCenterActivity({ provider: activityProvider, limit: 80 });
          setActivityItems(r.items);
        } else if (target === 'diagnostics') {
          setDiagnostics(await api.getMediaCenterDiagnostics());
        } else if (target === 'settings' && user.role === 'admin') {
          const [instRes, setRes] = await Promise.all([
            api.getIntegrationInstances().catch(() => ({ instances: [] })),
            api.getIntegrations().catch(() => null),
          ]);
          setInstances(instRes.instances || []);
          const rawPrefs = setRes?.settings?.arr_release_prefs;
          if (rawPrefs) {
            try {
              const p = typeof rawPrefs === 'string' ? JSON.parse(rawPrefs) : rawPrefs;
              if (p.resolution) setPrefRes(String(p.resolution));
              if (p.codec) setPrefCodec(String(p.codec));
              setPrefHdr(Boolean(p.preferHdr));
              if (p.language !== undefined) setPrefLang(String(p.language));
              if (p.subtitles !== undefined) setPrefSub(String(p.subtitles));
              if (p.maxSizeGb) setPrefMaxGb(String(p.maxSizeGb));
              if (Array.isArray(p.preferredGroups)) setPrefGroups(p.preferredGroups.join(', '));
              if (Array.isArray(p.blockedGroups)) setBlockedGroups(p.blockedGroups.join(', '));
            } catch {
              // ignore malformed JSON
            }
          }
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load Media Center data', 'err');
      } finally {
        setLoading(false);
      }
    },
    [activityProvider, user.role]
  );

  useEffect(() => {
    loadTabData(tab);
  }, [tab, loadTabData]);

  // Live polling for Downloads tab every 8 seconds without full page reload
  useEffect(() => {
    if (tab !== 'downloads') return;
    const id = window.setInterval(() => {
      api
        .getMediaCenterDownloads(true)
        .then((d) => setDownloads(d))
        .catch(() => {});
    }, 8000);
    return () => window.clearInterval(id);
  }, [tab]);

  // Set default selected anime for Release Search
  useEffect(() => {
    if (!searchAnimeId && libraryItems.length > 0) {
      setSearchAnimeId(String(libraryItems[0].id));
    }
  }, [libraryItems, searchAnimeId]);

  async function handleScanLibrary(provider: 'plex' | 'jellyfin' | 'all', instanceId?: number, libraryId?: string) {
    try {
      await api.scanMediaLibrary({ provider, instanceId, libraryId });
      notify(`Triggered ${provider.toUpperCase()} library scan.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Library scan failed', 'err');
    }
  }

  async function handleRunSync(provider: 'plex' | 'jellyfin' | 'all', dryRun = false) {
    setSyncBusy(true);
    try {
      const res = await api.runMediaCenterSync({ provider, dryRun });
      notify(`${dryRun ? '[Dry Run] ' : ''}Completed ${provider.toUpperCase()} sync.`);
      if (!dryRun) onChanged();
      await loadTabData('sync');
      void res;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Synchronization failed', 'err');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleResolveUncertain(id: number, decision: 'approve' | 'reject') {
    try {
      await api.resolveUncertainMatch(id, { action: decision });
      notify(`Uncertain match ${decision === 'approve' ? 'approved' : 'dismissed'}.`);
      await loadTabData(tab);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not resolve match', 'err');
    }
  }

  async function handleBulkAction(action: string) {
    const ids = Array.from(selectedBulkIds);
    if (!ids.length) {
      notify('Select at least one anime first.', 'err');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await api.bulkArrAcquisition({ animeIds: ids, action, searchImmediately: action === 'bulk_search_missing' });
      notify(`${action.replace(/_/g, ' ')}: ${res.succeeded}/${res.totalTargeted} succeeded.`);
      setSelectedBulkIds(new Set());
      await loadTabData('acquisition');
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bulk operation failed', 'err');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleRetryFailed(item: ArrDownloadItem) {
    try {
      const res = await api.retryFailedDownload({
        service: item.service,
        queueId: item.rawQueueId ?? item.queueId,
        seriesId: item.seriesId,
        seasonNumber: item.seasonNumber,
        episodeId: item.episodeId,
        movieId: item.movieId,
        instanceId: item.instanceId,
      });
      notify(res.searchTriggered ? `Blocklisted & re-searched via ${res.command}` : 'Removed failed item from queue.');
      await loadTabData('downloads', true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed', 'err');
    }
  }

  async function handleCancelQueue(item: ArrDownloadItem, blocklist = false) {
    try {
      await api.cancelArrDownload(
        item.service,
        item.rawQueueId ?? Number(String(item.queueId).split(':').pop()),
        blocklist
      );
      setConfirmCancelKey(null);
      notify(`Cancelled "${item.animeTitle}" download.`);
      await loadTabData('downloads', true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'err');
    }
  }

  async function handleQbitControl(t: QbittorrentItem, action: 'pause' | 'resume') {
    try {
      await api.controlQbittorrent(t.hash, action, t.instanceId);
      notify(`${action === 'pause' ? 'Paused' : 'Resumed'} "${t.name}".`);
      await loadTabData('downloads', true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'qBittorrent action failed', 'err');
    }
  }

  async function handleSearchReleasesSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!searchAnimeId) return;
    setSearchingRel(true);
    setReleases(null);
    try {
      const res = await api.searchArrReleases(Number(searchAnimeId), {
        seasonNumber: searchSeason ? Number(searchSeason) : null,
      });
      setReleases(res.releases || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Release search failed', 'err');
    } finally {
      setSearchingRel(false);
    }
  }

  async function handleAutoSelect(dryRun: boolean) {
    if (!searchAnimeId) return;
    setSearchingRel(true);
    try {
      const res = await api.autoSelectRelease({
        animeId: Number(searchAnimeId),
        seasonNumber: searchSeason ? Number(searchSeason) : null,
        dryRun,
      });
      if (!res.ok || !res.selected) {
        notify(res.reason || 'No eligible release matched preferences.', 'err');
      } else {
        notify(
          dryRun
            ? `Best match: ${res.selected.title} (Score ${res.selected.preferenceScore ?? 0})`
            : `Grabbed "${res.selected.title}"!`
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Auto-select failed', 'err');
    } finally {
      setSearchingRel(false);
    }
  }

  async function handleGrabRelease(rel: ArrReleaseItem) {
    if (!searchAnimeId) return;
    try {
      await api.grabArrRelease(Number(searchAnimeId), { guid: rel.guid, indexerId: rel.indexerId });
      setGrabbedGuids((prev) => new Set(prev).add(rel.guid));
      notify(`Sent "${rel.title}" to download client.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Grab failed', 'err');
    }
  }

  async function handleAddInstance(e: React.FormEvent) {
    e.preventDefault();
    setSavingInst(true);
    try {
      const res = await api.saveIntegrationInstance({
        service_type: newInstType,
        name: newInstName.trim() || `${newInstType.toUpperCase()} Server`,
        url: newInstUrl.trim(),
        secret: newInstSecret.trim(),
        config: { allowInsecureTls: newInstTls },
        enabled: true,
        allow_insecure_tls: newInstTls,
      } as Parameters<typeof api.saveIntegrationInstance>[0]);
      setInstances(res.instances || []);
      setNewInstName('');
      setNewInstUrl('');
      setNewInstSecret('');
      setNewInstTls(false);
      notify('Added integration server instance.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add server instance', 'err');
    } finally {
      setSavingInst(false);
    }
  }

  async function handleDeleteInstance(id: number) {
    try {
      await api.deleteIntegrationInstance(id);
      setInstances((prev) => prev.filter((i) => i.id !== id));
      notify('Removed server instance.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err');
    }
  }

  async function handleSaveReleasePrefs(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const payload = {
        resolution: prefRes,
        codec: prefCodec,
        preferHdr: prefHdr,
        language: prefLang,
        subtitles: prefSub,
        maxSizeGb: prefMaxGb ? Number(prefMaxGb) : 0,
        preferredGroups: prefGroups
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        blockedGroups: blockedGroups
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await api.saveIntegrations({ arr_release_prefs: JSON.stringify(payload) });
      notify('Saved release scoring preferences.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'err');
    } finally {
      setSavingPrefs(false);
    }
  }

  const allServices: MediaServiceHealth[] = overview
    ? [
        ...overview.services.plex,
        ...overview.services.jellyfin,
        ...overview.services.sonarr,
        ...overview.services.radarr,
      ]
    : [];

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-5 overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/[0.07] pb-5">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Media Center
          </h1>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            Unified control plane for Plex, Jellyfin, Sonarr, Radarr, 10-state availability, and acquisition.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => loadTabData(tab, true)}
          className="ac-press inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-medium ${
            toast.tone === 'ok'
              ? 'border-emerald-400/30 bg-emerald-500/[0.12] text-emerald-100'
              : 'border-rose-400/30 bg-rose-500/[0.12] text-rose-100'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* 9-Tab Navigation Bar (scrollable on mobile, unified white active pill) */}
      <div
        data-tour="media-tabs"
        className="no-scrollbar ac-glass inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 ring-1 ring-inset ring-white/[0.09]"
      >
        {MEDIA_TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`ac-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-white text-[#060711] shadow-sm'
                  : 'text-slate-400 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: OVERVIEW                                                   */}
      {/* ================================================================= */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {loading && !overview ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="ac-skeleton h-28 rounded-2xl" />
              ))}
            </div>
          ) : overview ? (
            <>
              {/* Service Health Strip */}
              <section className="space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Connected Core Services ({allServices.length})
                </h2>
                {allServices.length === 0 ? (
                  <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                    No Plex, Jellyfin, Sonarr, or Radarr servers configured yet. Add them in the{' '}
                    <button
                      type="button"
                      onClick={() => setTab('settings')}
                      className="font-bold text-violet-300 underline"
                    >
                      Settings
                    </button>{' '}
                    tab or Account Center → Integrations.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {allServices.map((svc) => (
                      <div
                        key={`${svc.provider}-${svc.instanceId}`}
                        className={`rounded-2xl border p-4 ${
                          svc.ok
                            ? 'border-white/[0.09] bg-white/[0.03]'
                            : 'border-rose-500/30 bg-rose-500/[0.06]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-white">{svc.name}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              svc.ok
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {svc.ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                            {svc.ok ? 'Online' : 'Offline'}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                          <span className="uppercase text-violet-300">{svc.provider}</span>
                          {svc.serverVersion && <span>v{svc.serverVersion}</span>}
                          {svc.latencyMs !== null && <span>{svc.latencyMs}ms</span>}
                          {svc.scanning && (
                            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-200">
                              Scanning
                            </span>
                          )}
                        </div>
                        {svc.error && (
                          <p className="mt-2 line-clamp-2 text-[11px] text-rose-300">{svc.error}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Library & Queue Statistics */}
              <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                {[
                  { label: 'Total Anime', val: overview.stats.totalAnime, tone: 'text-white' },
                  { label: 'Playable Eps', val: overview.stats.availableEpisodes, tone: 'text-emerald-300' },
                  { label: 'Missing Eps', val: overview.stats.missingEpisodes, tone: 'text-amber-300' },
                  { label: 'Monitored Series', val: overview.stats.monitoredSeries, tone: 'text-violet-300' },
                  { label: 'Active Downloads', val: overview.stats.activeDownloads, tone: 'text-sky-300' },
                  { label: 'Unindexed Imports', val: overview.stats.unindexedImports, tone: overview.stats.unindexedImports > 0 ? 'text-amber-300' : 'text-slate-400' },
                  { label: 'Stalled / Failed', val: overview.stats.stalledDownloads + overview.stats.failedDownloads, tone: overview.stats.stalledDownloads + overview.stats.failedDownloads > 0 ? 'text-rose-300' : 'text-slate-400' },
                  { label: 'Pending Jobs', val: overview.stats.pendingJobs, tone: 'text-slate-200' },
                  { label: 'Dead-Letter Jobs', val: overview.stats.deadLetterJobs, tone: overview.stats.deadLetterJobs > 0 ? 'text-rose-300' : 'text-slate-400' },
                  { label: 'Unmatched Media', val: overview.stats.unmatchedRecords, tone: 'text-slate-300' },
                  { label: 'Duplicates', val: overview.stats.duplicateMediaRecords, tone: 'text-slate-300' },
                  { label: 'Inaccessible', val: overview.stats.inaccessibleRecords, tone: overview.stats.inaccessibleRecords > 0 ? 'text-rose-300' : 'text-slate-400' },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3"
                  >
                    <div className={`text-xl font-extrabold tabular-nums ${s.tone}`}>{s.val}</div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {s.label}
                    </div>
                  </div>
                ))}
              </section>

              {/* Active Playback Sessions */}
              <section className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Active Playback Sessions ({overview.activeSessions.length})
                  </h2>
                </div>
                {overview.activeSessions.length === 0 ? (
                  <p className="text-xs text-slate-500">No active Plex or Jellyfin streams right now.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {overview.activeSessions.map((sess) => (
                      <div
                        key={sess.sessionKey}
                        className="rounded-xl border border-white/[0.07] bg-[#060711]/70 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-bold text-white">
                            {sess.seriesTitle || sess.title}
                            {sess.episodeNumber !== null ? ` · S${sess.seasonNumber ?? 1}E${sess.episodeNumber}` : ''}
                          </span>
                          <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-200">
                            {sess.provider} · {sess.state}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            {sess.user} on {sess.client}
                            {sess.transcoding ? ' (Transcoding)' : ' (Direct)'}
                          </span>
                          <span className="font-mono tabular-nums">{sess.progressPct}%</span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                          <div className="h-full rounded-full bg-violet-400" style={{ width: `${sess.progressPct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Optional Companion Services (Prowlarr, Bazarr, Seerr, qBittorrent) */}
              {(overview.optionalServices.prowlarr.configured ||
                overview.optionalServices.bazarr.configured ||
                overview.optionalServices.seerr.configured ||
                overview.optionalServices.qbittorrent.configured) && (
                <section className="space-y-2.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Optional Companion Services
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {overview.optionalServices.prowlarr.configured && (
                      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">Prowlarr Indexers</span>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await api.triggerProwlarrSync();
                                  notify('Triggered Prowlarr indexer sync.');
                                } catch (e) {
                                  notify(e instanceof Error ? e.message : 'Sync failed', 'err');
                                }
                              }}
                              className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/[0.15]"
                            >
                              Sync Apps
                            </button>
                          )}
                        </div>
                        {overview.optionalServices.prowlarr.instances.map((p, idx) => (
                          <p key={idx} className="mt-1.5 text-slate-400">
                            {String(p.name)}: {p.ok ? `${Number(p.enabledCount || 0)} active · ${Number(p.failingCount || 0)} failing` : String(p.error)}
                          </p>
                        ))}
                      </div>
                    )}
                    {overview.optionalServices.bazarr.configured && (
                      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
                        <span className="font-bold text-white">Bazarr Subtitles</span>
                        {overview.optionalServices.bazarr.instances.map((b, idx) => (
                          <p key={idx} className="mt-1.5 text-slate-400">
                            {String(b.name)}: {b.ok ? `${Number(b.missingEpisodesTotal || 0)} missing ep subs · ${Number(b.missingMoviesTotal || 0)} missing movie subs` : String(b.error)}
                          </p>
                        ))}
                      </div>
                    )}
                    {overview.optionalServices.seerr.configured && (
                      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
                        <span className="font-bold text-white">Seerr Requests</span>
                        {overview.optionalServices.seerr.instances.map((s, idx) => (
                          <div key={idx} className="mt-1.5 space-y-1.5">
                            <p className="text-slate-400">
                              {String(s.name)}: {s.ok ? `${Number(s.pendingCount || 0)} pending request(s)` : String(s.error)}
                            </p>
                            {Array.isArray(s.requests) &&
                              (s.requests as Record<string, unknown>[])
                                .filter((r) => r.status === 'pending')
                                .slice(0, 3)
                                .map((r) => (
                                  <div key={String(r.id)} className="flex items-center justify-between gap-2 rounded-lg bg-[#060711] px-2.5 py-1.5">
                                    <span className="truncate text-slate-200">{String(r.title)}</span>
                                    {user.role === 'admin' && (
                                      <div className="flex gap-1">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await api.updateSeerrRequest(Number(r.id), 'approve');
                                            notify(`Approved request #${r.id}`);
                                            loadTabData('overview');
                                          }}
                                          className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200"
                                        >
                                          Approve
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await api.updateSeerrRequest(Number(r.id), 'decline');
                                            notify(`Declined request #${r.id}`);
                                            loadTabData('overview');
                                          }}
                                          className="rounded bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200"
                                        >
                                          Decline
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ))}
                          </div>
                        ))}
                      </div>
                    )}
                    {overview.optionalServices.qbittorrent.configured && (
                      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
                        <span className="font-bold text-white">qBittorrent</span>
                        {overview.optionalServices.qbittorrent.instances.map((q, idx) => (
                          <p key={idx} className="mt-1.5 text-slate-400">
                            {String(q.name)}: {q.ok ? `${String(q.dlSpeedFormatted || '0 B/s')} · ${Number(q.activeCount || 0)} active · ${Number(q.stalledCount || 0)} stalled` : String(q.error)}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: LIBRARIES                                                  */}
      {/* ================================================================= */}
      {tab === 'libraries' && libraries && (
        <div className="space-y-5">
          {/* Discovered Media Server Libraries with Targeted Refresh */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(libraries.servers as unknown as MediaServiceHealth[]).map((srv) => (
              <div
                key={`${srv.provider}-${srv.instanceId}`}
                className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white">{srv.name}</h3>
                    <p className="text-[11px] text-slate-400">
                      {srv.provider.toUpperCase()} {srv.serverVersion ? `v${srv.serverVersion}` : ''} ·{' '}
                      {srv.ok ? `${srv.latencyMs ?? 0}ms` : srv.error}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleScanLibrary(srv.provider as 'plex' | 'jellyfin', srv.instanceId)}
                    className="ac-press inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.15]"
                  >
                    <RefreshCw className="h-3 w-3" /> Scan All
                  </button>
                </div>
                {(srv.libraries || []).length > 0 && (
                  <div className="space-y-1.5">
                    {(srv.libraries || []).map((lib) => (
                      <div
                        key={lib.id}
                        className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#060711]/70 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-white">{lib.title}</span>
                          <span className="ml-2 text-[11px] text-slate-400">
                            {lib.type}
                            {lib.itemCount !== null && lib.itemCount !== undefined ? ` · ${lib.itemCount} items` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleScanLibrary(srv.provider as 'plex' | 'jellyfin', srv.instanceId, lib.id)}
                          className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-[10px] font-bold text-violet-200 hover:bg-violet-500/30"
                        >
                          Scan
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Inventory & Anomaly Filters */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['recent', `Indexed (${libraries.summary.totalIndexed})`],
                ['unmatched', `Unmatched (${libraries.summary.unmatchedCount})`],
                ['duplicates', `Duplicates (${libraries.summary.duplicateCount})`],
                ['inaccessible', `Inaccessible (${libraries.summary.inaccessibleCount})`],
                ['removed', `Removed (${libraries.summary.removedCount})`],
                ['uncertain', `Uncertain (${libraries.summary.uncertainCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setLibSubTab(k)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  libSubTab === k ? 'bg-white text-[#060711]' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {libSubTab === 'uncertain' ? (
            <div className="space-y-2">
              {libraries.uncertainMatches.length === 0 ? (
                <p className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                  No uncertain matches pending review.
                </p>
              ) : (
                libraries.uncertainMatches.map((m: UncertainMatchItem) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">
                        [{m.provider.toUpperCase()}] {m.external_title} → {m.candidate_title || 'Unlinked'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Confidence {Math.round(m.confidence * 100)}% · {m.reason}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleResolveUncertain(m.id, 'approve')}
                        className="rounded-full bg-emerald-500/20 px-3 py-1 font-bold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        Confirm Match
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveUncertain(m.id, 'reject')}
                        className="rounded-full bg-white/[0.08] px-3 py-1 text-slate-300 hover:bg-white/[0.15]"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {(libSubTab === 'recent'
                ? libraries.recentIndexed
                : libSubTab === 'unmatched'
                ? libraries.unmatched
                : libSubTab === 'duplicates'
                ? libraries.duplicates
                : libSubTab === 'inaccessible'
                ? libraries.inaccessible
                : libraries.removed
              ).map((r) => (
                <div
                  key={String(r.id)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-violet-200">
                        {String(r.provider)}
                      </span>
                      <button
                        type="button"
                        disabled={!r.anime_id}
                        onClick={() => r.anime_id && onOpenAnime(Number(r.anime_id))}
                        className="truncate font-bold text-white hover:text-violet-300 disabled:cursor-default"
                      >
                        {String(r.anime_title || r.title)}
                      </button>
                      {String(r.media_type) !== 'movie' && (
                        <span className="font-mono text-[11px] text-slate-400">
                          S{String(r.season_number).padStart(2, '0')}E{String(r.episode_number).padStart(2, '0')}
                        </span>
                      )}
                    </div>
                    {r.file_path ? (
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{String(r.file_path)}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    {r.resolution ? <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-bold text-white">{String(r.resolution)}</span> : null}
                    {r.video_codec ? <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-300">{String(r.video_codec)}</span> : null}
                    {r.hdr_format ? <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">{String(r.hdr_format)}</span> : null}
                    {Array.isArray(r.audio_languages) && r.audio_languages.length > 0 && (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-200">
                        Audio: {(r.audio_languages as string[]).join(',')}
                      </span>
                    )}
                    {Number(r.copy_count || 1) > 1 && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">
                        {String(r.copy_count)} copies
                      </span>
                    )}
                    {!r.accessible && (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">Inaccessible</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: ACQUISITION (Missing, Bulk/Franchise, Unindexed, Upgrades) */}
      {/* ================================================================= */}
      {tab === 'acquisition' && acquisition && (
        <div className="space-y-5">
          {/* Bulk Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3.5">
            <span className="text-xs font-semibold text-slate-300">
              {selectedBulkIds.size} anime selected for bulk acquisition
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                ['bulk_monitor', 'Monitor Selected'],
                ['franchise_monitor', 'Monitor Franchise'],
                ['bulk_search_missing', 'Search Missing'],
                ['bulk_unmonitor', 'Unmonitor'],
              ].map(([action, label]) => (
                <button
                  key={action}
                  type="button"
                  disabled={bulkBusy || selectedBulkIds.size === 0}
                  onClick={() => handleBulkAction(action)}
                  className="ac-press rounded-full bg-violet-500/20 px-3 py-1.5 text-[11px] font-bold text-violet-100 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30 disabled:opacity-40"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Unindexed Arr Imports Alert */}
          {acquisition.unindexedImports.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-amber-400/30 bg-amber-500/[0.07] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-200">
                  <AlertTriangle className="h-4 w-4" />
                  Imported in Sonarr/Radarr but not yet indexed in Plex/Jellyfin ({acquisition.unindexedImports.length})
                </span>
                <button
                  type="button"
                  onClick={() => handleScanLibrary('all')}
                  className="rounded-full bg-amber-400/20 px-3 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-400/30"
                >
                  Refresh Media Servers
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {acquisition.unindexedImports.map((u) => (
                  <div key={String(u.animeId)} className="flex items-center justify-between rounded-lg bg-[#060711]/70 px-3 py-1.5 text-xs">
                    <button type="button" onClick={() => onOpenAnime(Number(u.animeId))} className="truncate font-semibold text-white hover:text-violet-300">
                      {String(u.title)}
                    </button>
                    <span className="font-mono text-[11px] text-amber-200 tabular-nums">
                      {String(u.indexedCount)}/{String(u.importedCount)} indexed
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quality Upgrades */}
          {acquisition.recommendedUpgrades.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                Recommended Quality Upgrades ({acquisition.recommendedUpgrades.length})
              </h3>
              <div className="space-y-1.5">
                {acquisition.recommendedUpgrades.map((up, i) => (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#060711]/70 px-3 py-2 text-xs">
                    <div>
                      <span className="font-bold text-white">{String(up.animeTitle)}</span>
                      <span className="ml-2 text-[11px] text-slate-400">{String(up.reason)}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="rounded bg-white/[0.07] px-2 py-0.5 text-slate-300">{String(up.currentQuality)}</span>
                      <span className="text-sky-300">→</span>
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 font-bold text-sky-200">{String(up.targetQuality)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Missing Series / Movies / OVAs */}
          {[
            { title: 'Missing Episodes (Series)', items: acquisition.missingSeries, icon: Tv },
            { title: 'Missing Anime Movies', items: acquisition.missingMovies, icon: Film },
            { title: 'Missing OVAs & Specials', items: acquisition.missingOvasSpecials, icon: Sparkles },
          ].map((sec) => (
            <section key={sec.title} className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <sec.icon className="h-3.5 w-3.5" /> {sec.title} ({sec.items.length})
              </h3>
              {sec.items.length === 0 ? (
                <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-xs text-slate-500">
                  Nothing missing here.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {sec.items.slice(0, 24).map((m) => {
                    const id = Number(m.animeId);
                    const checked = selectedBulkIds.has(id);
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-xs"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedBulkIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(id)) next.delete(id);
                                else next.add(id);
                                return next;
                              })
                            }
                            className="h-4 w-4 rounded border-white/20 bg-[#060711] accent-violet-500"
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenAnime(id)}
                              className="block truncate text-left font-bold text-white hover:text-violet-300"
                            >
                              {String(m.title)}
                            </button>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {String(m.playableCount)}/{String(m.expectedCount || '?')} playable ·{' '}
                              {m.monitored ? 'Monitored' : 'Unmonitored'}
                            </span>
                          </div>
                        </label>
                        <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200 tabular-nums">
                          -{String(m.missingCount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: DOWNLOADS (Live Arr Queue + qBittorrent + History)         */}
      {/* ================================================================= */}
      {tab === 'downloads' && downloads && (
        <div className="space-y-5">
          <section className="space-y-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Sonarr &amp; Radarr Live Queue ({downloads.queue.items.length})
            </h2>
            {downloads.queue.items.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                Download queue is empty.
              </div>
            ) : (
              <div className="space-y-2.5">
                {downloads.queue.items.map((item) => (
                  <div
                    key={item.queueId}
                    className="space-y-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-sky-200">
                            {item.service}
                          </span>
                          <span className="font-bold text-white">{item.animeTitle}</span>
                          {item.episodeNumber !== null && (
                            <span className="font-mono text-slate-400">
                              S{String(item.seasonNumber ?? 1).padStart(2, '0')}E{String(item.episodeNumber).padStart(2, '0')}
                            </span>
                          )}
                          {item.stalled && (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                              STALLED
                            </span>
                          )}
                          {item.pendingImport && (
                            <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                              PENDING IMPORT
                            </span>
                          )}
                          {item.status === 'failed' && (
                            <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                              FAILED
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">{item.releaseTitle}</p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {(item.status === 'failed' || item.stalled) && (
                          <button
                            type="button"
                            onClick={() => handleRetryFailed(item)}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/30"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        )}
                        {confirmCancelKey === item.queueId ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCancelQueue(item, false)}
                              className="rounded-full bg-rose-500 px-2.5 py-1 text-[10px] font-bold text-white"
                            >
                              Confirm Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelKey(null)}
                              className="rounded-full bg-white/[0.08] px-2 py-1 text-[10px] text-slate-300"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelKey(item.queueId)}
                            className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
                          >
                            <Trash2 className="h-3 w-3" /> Cancel
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className={`h-full rounded-full ${
                          item.status === 'failed'
                            ? 'bg-rose-500'
                            : item.stalled
                            ? 'bg-amber-400'
                            : 'bg-sky-400'
                        }`}
                        style={{ width: `${item.percent}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                      <span>
                        {item.downloadedFormatted} / {item.sizeFormatted} ({item.percent}%)
                        {item.remainingFormatted ? ` · ${item.remainingFormatted} left` : ''}
                      </span>
                      <span>
                        {item.speedFormatted || '0 B/s'}
                        {item.timeleft ? ` · ETA ${item.timeleft}` : ''}
                        {item.downloadClient ? ` · ${item.downloadClient}` : ''}
                      </span>
                    </div>
                    {item.errorMessage && <p className="text-[11px] text-rose-300">{item.errorMessage}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Optional qBittorrent Live Torrents */}
          {downloads.qbittorrent.configured && (
            <section className="space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                qBittorrent Torrents ({downloads.qbittorrent.torrents.length})
              </h2>
              <div className="space-y-2">
                {downloads.qbittorrent.torrents.slice(0, 20).map((t) => (
                  <div
                    key={t.hash}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-white">{t.name}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {t.state} · {t.progressPct}% · {t.sizeFormatted}
                        {t.dlspeedFormatted ? ` · ${t.dlspeedFormatted}` : ''}
                      </p>
                    </div>
                    {user.role === 'admin' && (
                      <div className="flex gap-1.5">
                        {t.paused ? (
                          <button
                            type="button"
                            onClick={() => handleQbitControl(t, 'resume')}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200"
                          >
                            <Play className="h-3 w-3" /> Resume
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleQbitControl(t, 'pause')}
                            className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-1 text-[11px] font-semibold text-slate-200"
                          >
                            <Pause className="h-3 w-3" /> Pause
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Download & Import History */}
          <section className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Recent Download &amp; Import History ({downloads.history.length})
            </h2>
            <div className="max-h-72 divide-y divide-white/[0.06] overflow-y-auto rounded-2xl border border-white/[0.07] bg-white/[0.02]">
              {downloads.history.length === 0 ? (
                <p className="p-4 text-center text-xs text-slate-500">
                  {downloads.restricted
                    ? 'Download history is only visible to administrators.'
                    : 'No download history available.'}
                </p>
              ) : (
                downloads.history.map((h) => (
                  <div key={String(h.id)} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="mr-2 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                        {String(h.service)} · {String(h.eventType)}
                      </span>
                      <span className="break-all font-mono text-[11px] text-slate-200">{String(h.sourceTitle)}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      {h.date ? new Date(String(h.date)).toLocaleString() : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: RELEASE SEARCH                                             */}
      {/* ================================================================= */}
      {tab === 'releases' && (
        <div className="space-y-4">
          <form
            onSubmit={handleSearchReleasesSubmit}
            className="grid grid-cols-1 gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-6">
              <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Target Anime</label>
              <MoonlitSelect
                value={searchAnimeId}
                onChange={setSearchAnimeId}
                ariaLabel="Target anime for release search"
                searchable
                size="sm"
                placeholder="Select anime…"
                searchPlaceholder="Search your library…"
                options={libraryItems.map((a) => ({
                  value: String(a.id),
                  label: a.title,
                  imageUrl: a.poster_url || null,
                  badge: a.format,
                }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Season (Opt)</label>
              <input
                type="number"
                min={0}
                value={searchSeason}
                onChange={(e) => setSearchSeason(e.target.value)}
                placeholder="Auto"
                className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
              />
            </div>
            <div className="flex items-end gap-1.5 sm:col-span-4">
              <button
                type="submit"
                disabled={searchingRel || !searchAnimeId}
                className="ac-press inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-bold text-[#060711] hover:bg-sky-400 disabled:opacity-50"
              >
                {searchingRel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Search
              </button>
              <button
                type="button"
                disabled={searchingRel || !searchAnimeId}
                onClick={() => handleAutoSelect(true)}
                className="ac-press inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-violet-500/20 px-3 text-xs font-bold text-violet-100 ring-1 ring-inset ring-violet-400/35 hover:bg-violet-500/30 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" /> Preview Best
              </button>
            </div>
          </form>

          {releases && (
            <div className="space-y-2">
              {releases.length === 0 ? (
                <p className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                  No releases found.
                </p>
              ) : (
                releases.map((rel) => {
                  const grabbed = grabbedGuids.has(rel.guid);
                  return (
                    <div
                      key={`${rel.indexerId}-${rel.guid}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="break-all font-mono text-[11px] font-semibold text-white">{rel.title}</p>
                        <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400 tabular-nums">
                          {rel.preferenceScore !== undefined && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-200">
                              Score {rel.preferenceScore}
                            </span>
                          )}
                          <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-bold text-violet-200">{rel.quality}</span>
                          {rel.releaseGroup && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-200">[{rel.releaseGroup}]</span>}
                          {rel.codec && <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-slate-200">{rel.codec}</span>}
                          {rel.hdr && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-200">{rel.hdr}</span>}
                          <span className="font-semibold text-slate-200">{rel.sizeFormatted}</span>
                          <span>{rel.indexer}</span>
                          {rel.seeders !== null && <span className="text-emerald-300">S:{rel.seeders}</span>}
                          {rel.isDuplicate && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-200">Duplicate</span>}
                        </div>
                        {(rel.mappingWarnings || []).map((w, idx) => (
                          <p key={idx} className="text-[10px] text-rose-300">⚠ {w}</p>
                        ))}
                        {(rel.rejectionReasons || []).map((r, idx) => (
                          <p key={idx} className="text-[10px] text-amber-300">• {r}</p>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={grabbed}
                        onClick={() => handleGrabRelease(rel)}
                        className={`ac-press rounded-full px-3.5 py-2 text-[11px] font-bold ${
                          grabbed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500 text-[#060711] hover:bg-sky-400'
                        }`}
                      >
                        {grabbed ? 'Sent' : 'Grab Release'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: SYNCHRONIZATION                                            */}
      {/* ================================================================= */}
      {tab === 'sync' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => handleRunSync('all', false)}
              className="ac-press inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
            >
              {syncBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderSync className="h-3.5 w-3.5" />}
              Sync All Servers
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => handleRunSync('plex', false)}
              className="ac-press rounded-full bg-white/[0.08] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.15]"
            >
              Sync Plex
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => handleRunSync('plex', true)}
              className="ac-press rounded-full bg-white/[0.05] px-3 py-2 text-xs text-slate-300 hover:bg-white/[0.10]"
            >
              Dry-Run Plex
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => handleRunSync('jellyfin', false)}
              className="ac-press rounded-full bg-white/[0.08] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/[0.15]"
            >
              Sync Jellyfin
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => handleRunSync('jellyfin', true)}
              className="ac-press rounded-full bg-white/[0.05] px-3 py-2 text-xs text-slate-300 hover:bg-white/[0.10]"
            >
              Dry-Run Jellyfin
            </button>
          </div>

          {syncData && (
            <>
              {/* Dead-letter / Failed Jobs */}
              {syncData.deadLetterJobs.length > 0 && (
                <section className="space-y-2 rounded-2xl border border-rose-500/25 bg-rose-500/[0.06] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-rose-200">
                    Failed &amp; Dead-Letter Jobs ({syncData.deadLetterJobs.length})
                  </h3>
                  {syncData.deadLetterJobs.map((j: BackgroundJobItem) => (
                    <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#060711]/70 px-3 py-2 text-xs">
                      <div>
                        <span className="font-bold text-white">{j.job_type || j.type}</span>
                        <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-200">
                          {j.status}
                        </span>
                        {j.last_error && <p className="text-[11px] text-rose-300">{j.last_error}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.retryMediaJob(j.id);
                          notify(`Re-queued job #${j.id}`);
                          loadTabData('sync');
                        }}
                        className="rounded-full bg-white/[0.10] px-3 py-1 font-bold text-white hover:bg-white/[0.20]"
                      >
                        Retry Job
                      </button>
                    </div>
                  ))}
                </section>
              )}

              {/* Sync Cursors */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Synchronization Cursors ({syncData.cursors.length})
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {syncData.cursors.map((c) => (
                    <div key={String(c.id)} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3 text-xs">
                      <div className="flex items-center justify-between font-bold text-white">
                        <span className="uppercase">{String(c.provider)} (Inst #{String(c.instance_id)})</span>
                        <span className="font-mono text-[11px] text-slate-400">{c.last_latency_ms ? `${c.last_latency_ms}ms` : ''}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                        Seen: {String(c.items_seen)} · Added: {String(c.items_added)} · Removed: {String(c.items_removed)}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Last reconcile: {c.last_full_reconcile_at ? new Date(String(c.last_full_reconcile_at)).toLocaleString() : 'Never'}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Sync History */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Recent Sync Runs ({syncData.runs.length})
                </h3>
                <div className="space-y-1.5">
                  {syncData.runs.map((r: SyncRunRecord) => (
                    <div key={r.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold uppercase text-white">{r.provider}</span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${r.status === 'ok' ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}>
                            {r.status}
                          </span>
                          <span className="text-[11px] text-slate-400">{r.trigger_type}</span>
                        </div>
                        <span className="text-[10px] text-slate-500">{new Date(r.started_at).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300">{r.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 7: ACTIVITY & LOGS                                            */}
      {/* ================================================================= */}
      {tab === 'activity' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {['all', 'plex', 'jellyfin', 'sonarr', 'radarr', 'prowlarr', 'seerr', 'qbittorrent', 'system'].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setActivityProvider(p)}
                className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
                  activityProvider === p ? 'bg-white text-[#060711]' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
            {activityItems.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No activity recorded for this filter yet.</p>
            ) : (
              activityItems.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          ev.severity === 'error'
                            ? 'bg-rose-500/20 text-rose-200'
                            : ev.severity === 'warning'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-violet-500/20 text-violet-200'
                        }`}
                      >
                        {ev.provider}
                      </span>
                      <span className="font-bold text-white">{ev.title}</span>
                    </div>
                    {ev.detail && <p className="mt-0.5 text-[11px] text-slate-400">{ev.detail}</p>}
                  </div>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {new Date(ev.created_at).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 8: DIAGNOSTICS                                                */}
      {/* ================================================================= */}
      {tab === 'diagnostics' && diagnostics && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              Diagnostics checked at {new Date(diagnostics.generatedAt).toLocaleTimeString()} · Secrets redacted automatically
            </div>
            {user.role === 'admin' && (
              <a
                href={api.getDiagnosticsExportUrl()}
                download="moonlit-media-diagnostics.json"
                className="ac-press inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#060711] hover:bg-slate-200"
              >
                <FileDown className="h-3.5 w-3.5" /> Export Diagnostic JSON
              </a>
            )}
          </div>

          {/* Webhooks Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['Plex Webhook Secret', diagnostics.webhooks.plexConfigured],
              ['Jellyfin Webhook Secret', diagnostics.webhooks.jellyfinConfigured],
              ['Emby Webhook Secret', diagnostics.webhooks.embyConfigured],
            ].map(([label, ok]) => (
              <div key={String(label)} className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-xs">
                <span className="text-slate-300">{String(label)}</span>
                <span className={`font-bold ${ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {ok ? 'Configured' : 'Unconfigured'}
                </span>
              </div>
            ))}
          </div>

          {/* Root Folders & Download Clients */}
          {[...diagnostics.services.sonarr, ...diagnostics.services.radarr].map((arrSvc) => (
            <div key={`${arrSvc.provider}-${arrSvc.instanceId}`} className="space-y-2 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">
                  {arrSvc.name} ({arrSvc.provider.toUpperCase()} {arrSvc.serverVersion})
                </span>
                <span className={arrSvc.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {arrSvc.ok ? `OK (${arrSvc.latencyMs}ms)` : arrSvc.error}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                {(arrSvc.rootFolders || []).map((rf) => (
                  <span key={rf.id} className="rounded bg-[#060711] px-2 py-1 font-mono">
                    <HardDrive className="mr-1 inline h-3 w-3" />
                    {rf.path} ({rf.freeSpaceFormatted || 'OK'})
                  </span>
                ))}
                {(arrSvc.downloadClients || []).map((dc) => (
                  <span key={dc.id} className="rounded bg-sky-500/15 px-2 py-1 text-sky-200">
                    Client: {dc.name} ({dc.protocol})
                  </span>
                ))}
              </div>
            </div>
          ))}

          {/* Duplicate Anime Detection */}
          <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 text-xs">
            <h3 className="font-bold text-white">
              Duplicate Anime Detector ({diagnostics.duplicateAnime.length} group(s))
            </h3>
            {diagnostics.duplicateAnime.length === 0 ? (
              <p className="text-slate-400">No duplicate anime detected in your library.</p>
            ) : (
              diagnostics.duplicateAnime.map((g, i) => (
                <div key={i} className="rounded-xl bg-[#060711]/70 px-3 py-2">
                  <span className="font-semibold text-amber-200">{g.reason}:</span>{' '}
                  {g.items.map((it) => `${String(it.title)} (#${it.id})`).join(' · ')}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 9: SETTINGS (Multi-Instance & Release Preferences)            */}
      {/* ================================================================= */}
      {tab === 'settings' && (
        <div className="space-y-6">
          {user.role !== 'admin' ? (
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 text-center text-xs text-slate-400">
              Administrator permissions are required to configure server instances and API credentials.
            </div>
          ) : (
            <>
              {/* Multi-Instance Registry */}
              <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                <h2 className="text-sm font-bold text-white">Multi-Instance Server Registry</h2>
                <p className="text-xs text-slate-400">
                  Add multiple Plex, Jellyfin, Sonarr, Radarr, or optional Prowlarr, Bazarr, Seerr, and qBittorrent instances (supports custom ports, reverse-proxy URL base paths, and self-signed HTTPS).
                </p>

                <form onSubmit={handleAddInstance} className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="sm:col-span-2">
                    <MoonlitSelect
                      value={newInstType}
                      onChange={(v) => setNewInstType(v as IntegrationInstanceItem['service_type'])}
                      ariaLabel="Service type"
                      size="sm"
                      options={[
                        { value: 'plex', label: 'Plex' },
                        { value: 'jellyfin', label: 'Jellyfin' },
                        { value: 'emby', label: 'Emby' },
                        { value: 'sonarr', label: 'Sonarr' },
                        { value: 'radarr', label: 'Radarr' },
                        { value: 'prowlarr', label: 'Prowlarr' },
                        { value: 'bazarr', label: 'Bazarr' },
                        { value: 'seerr', label: 'Seerr' },
                        { value: 'qbittorrent', label: 'qBittorrent' },
                      ]}
                    />
                  </div>
                  <input
                    value={newInstName}
                    onChange={(e) => setNewInstName(e.target.value)}
                    placeholder="Label (e.g. 4K Sonarr)"
                    className="h-9 rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white sm:col-span-2"
                  />
                  <input
                    required
                    value={newInstUrl}
                    onChange={(e) => setNewInstUrl(e.target.value)}
                    placeholder="http://192.168.1.6:8989"
                    className="h-9 rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white sm:col-span-3"
                  />
                  <input
                    type="password"
                    value={newInstSecret}
                    onChange={(e) => setNewInstSecret(e.target.value)}
                    placeholder="API Key / Token / Password"
                    className="h-9 rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white sm:col-span-3"
                  />
                  <button
                    type="submit"
                    disabled={savingInst}
                    className="ac-press inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-white text-xs font-bold text-[#060711] hover:bg-slate-200 sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                  <label className="flex items-center gap-2 text-[11px] text-slate-400 sm:col-span-12">
                    <input
                      type="checkbox"
                      checked={newInstTls}
                      onChange={(e) => setNewInstTls(e.target.checked)}
                      className="h-3.5 w-3.5 accent-violet-500"
                    />
                    Allow self-signed HTTPS certificate for this homelab server only
                  </label>
                </form>

                <div className="space-y-1.5 pt-2">
                  {instances.map((inst) => (
                    <div
                      key={inst.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#060711]/70 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-violet-200">
                          {inst.service_type}
                        </span>
                        <span className="font-bold text-white">{inst.name}</span>
                        <span className="font-mono text-[11px] text-slate-400">{inst.url}</span>
                        {inst.allow_insecure_tls && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">Self-Signed TLS</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteInstance(inst.id)}
                        className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              {/* Release Scoring & Upgrade Preferences */}
              <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
                <h2 className="text-sm font-bold text-white">Anime Release Scoring Preferences</h2>
                <form onSubmit={handleSaveReleasePrefs} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Preferred Resolution</label>
                    <MoonlitSelect
                      value={prefRes}
                      onChange={setPrefRes}
                      ariaLabel="Preferred resolution"
                      size="sm"
                      options={[
                        { value: '2160p', label: '2160p (4K)' },
                        { value: '1080p', label: '1080p' },
                        { value: '720p', label: '720p' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Preferred Codec</label>
                    <MoonlitSelect
                      value={prefCodec}
                      onChange={setPrefCodec}
                      ariaLabel="Preferred video codec"
                      size="sm"
                      options={[
                        { value: '', label: 'Any' },
                        { value: 'hevc', label: 'HEVC / x265' },
                        { value: 'av1', label: 'AV1' },
                        { value: 'x264', label: 'H.264 / x264' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Max File Size (GB)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={prefMaxGb}
                      onChange={(e) => setPrefMaxGb(e.target.value)}
                      placeholder="No limit"
                      className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Preferred Audio</label>
                    <input
                      value={prefLang}
                      onChange={(e) => setPrefLang(e.target.value)}
                      placeholder="english / dual audio"
                      className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Preferred Subtitles</label>
                    <input
                      value={prefSub}
                      onChange={(e) => setPrefSub(e.target.value)}
                      placeholder="english / multi-sub"
                      className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex h-9 items-center gap-2 text-xs text-slate-200">
                      <input
                        type="checkbox"
                        checked={prefHdr}
                        onChange={(e) => setPrefHdr(e.target.checked)}
                        className="h-4 w-4 accent-violet-500"
                      />
                      Prefer HDR / Dolby Vision / 10-bit
                    </label>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Preferred Release Groups (comma-separated)</label>
                    <input
                      value={prefGroups}
                      onChange={(e) => setPrefGroups(e.target.value)}
                      placeholder="SubsPlease, Erai-raws, EMBER, Judas"
                      className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Blocked Groups</label>
                    <input
                      value={blockedGroups}
                      onChange={(e) => setBlockedGroups(e.target.value)}
                      placeholder="BadGroup"
                      className="h-9 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3 text-xs text-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <button
                      type="submit"
                      disabled={savingPrefs}
                      className="ac-press inline-flex h-9 items-center gap-1.5 rounded-full bg-violet-500 px-5 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" /> Save Release Preferences
                    </button>
                  </div>
                </form>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
