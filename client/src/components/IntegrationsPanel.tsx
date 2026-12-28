import React, { useEffect, useState } from 'react';
import {
  Tv,
  RefreshCw,
  Download,
  Bell,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Server,
  Save,
  Send,
  BrainCircuit,
  Sparkles,
  Film,
  Activity,
  Database,
} from 'lucide-react';
import { api } from '../api';
import { V6IntegrationsAddon } from './settings/V6IntegrationsAddon';
import type {
  IntegrationSettingsResponse,
  UnimportedPlexItem,
  UnimportedJellyfinItem,
  SyncRunRecord,
  UserMediaServerLink,
} from '../types';

interface Props {
  isAdmin: boolean;
  onChanged: () => void;
}

export function IntegrationsPanel({ isAdmin, onChanged }: Props) {
  const [data, setData] = useState<IntegrationSettingsResponse | null>(null);
  const [syncRuns, setSyncRuns] = useState<SyncRunRecord[]>([]);
  const [userLinks, setUserLinks] = useState<Record<string, UserMediaServerLink>>({});
  const [jobs, setJobs] = useState<
    { id: number; job_type: string; status: string; progress_pct: number; progress_msg: string; last_error: string | null }[]
  >([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Plex form
  const [plexUrl, setPlexUrl] = useState('');
  const [plexToken, setPlexToken] = useState('');
  const [plexSection, setPlexSection] = useState('');
  const [plexPoll, setPlexPoll] = useState('20');
  const [plexWebhookSecret, setPlexWebhookSecret] = useState('');
  const [plexSections, setPlexSections] = useState<{ id: string; title: string; type: string }[]>([]);

  // Jellyfin form
  const [jfUrl, setJfUrl] = useState('');
  const [jfApiKey, setJfApiKey] = useState('');
  const [jfUserId, setJfUserId] = useState('');
  const [jfLibraryId, setJfLibraryId] = useState('');
  const [jfPoll, setJfPoll] = useState('20');
  const [jfWebhookSecret, setJfWebhookSecret] = useState('');
  const [jfUsers, setJfUsers] = useState<{ id: string; name: string; isAdmin: boolean }[]>([]);
  const [jfLibraries, setJfLibraries] = useState<{ id: string; title: string; type: string }[]>([]);
  const [myJfUserId, setMyJfUserId] = useState('');

  // Sonarr & Radarr form
  const [sonarrUrl, setSonarrUrl] = useState('');
  const [sonarrKey, setSonarrKey] = useState('');
  const [sonarrRoot, setSonarrRoot] = useState('');
  const [sonarrProfile, setSonarrProfile] = useState('');
  const [sonarrMeta, setSonarrMeta] = useState<{
    rootFolders: { id: number; path: string }[];
    qualityProfiles: { id: number; name: string }[];
  } | null>(null);

  const [radarrUrl, setRadarrUrl] = useState('');
  const [radarrKey, setRadarrKey] = useState('');
  const [radarrRoot, setRadarrRoot] = useState('');
  const [radarrProfile, setRadarrProfile] = useState('');
  const [radarrMeta, setRadarrMeta] = useState<{
    rootFolders: { id: number; path: string }[];
    qualityProfiles: { id: number; name: string }[];
  } | null>(null);
  const [allowNonAdminArr, setAllowNonAdminArr] = useState(false);

  // Notifications & Optional LLM
  const [ntfyUrl, setNtfyUrl] = useState('');
  const [ntfyToken, setNtfyToken] = useState('');
  const [discordUrl, setDiscordUrl] = useState('');
  const [llmProvider, setLlmProvider] = useState('ollama');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmModel, setLlmModel] = useState('');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmTimeout, setLlmTimeout] = useState('2500');

  // Unimported lists
  const [unimportedPlex, setUnimportedPlex] = useState<UnimportedPlexItem[] | null>(null);
  const [selectedPlexKeys, setSelectedPlexKeys] = useState<Set<string>>(new Set());
  const [unimportedJf, setUnimportedJf] = useState<UnimportedJellyfinItem[] | null>(null);
  const [selectedJfIds, setSelectedJfIds] = useState<Set<string>>(new Set());

  async function load() {
    const [res, status, jobRes] = await Promise.all([
      api.getIntegrations(),
      api.getSyncStatus().catch(() => ({ links: {} as Record<string, UserMediaServerLink>, runs: [] as SyncRunRecord[] })),
      api.getJobs().catch(() => ({ jobs: [] })),
    ]);
    setData(res);
    setSyncRuns(status.runs || []);
    setUserLinks(status.links || {});
    setJobs(jobRes.jobs || []);
    setMyJfUserId(status.links?.jellyfin?.external_user_id || '');
    setAllowNonAdminArr(Boolean(res.allowNonAdminArr));

    const s = res.settings;
    setPlexUrl(String(s.plex_url || ''));
    setPlexSection(String(s.plex_library_section_id || ''));
    setPlexPoll(String(s.plex_poll_interval_min || '20'));
    setJfUrl(String(s.jellyfin_url || ''));
    setJfUserId(String(s.jellyfin_user_id || ''));
    setJfLibraryId(String(s.jellyfin_library_id || ''));
    setJfPoll(String(s.jellyfin_poll_interval_min || '20'));
    setSonarrUrl(String(s.sonarr_url || ''));
    setSonarrRoot(String(s.sonarr_root_folder || ''));
    setSonarrProfile(String(s.sonarr_quality_profile_id || ''));
    setRadarrUrl(String(s.radarr_url || ''));
    setRadarrRoot(String(s.radarr_root_folder || ''));
    setRadarrProfile(String(s.radarr_quality_profile_id || ''));
    setNtfyUrl(String(s.ntfy_url || ''));
    setLlmProvider(String(s.llm_provider || 'ollama'));
    setLlmBaseUrl(String(s.llm_base_url || ''));
    setLlmModel(String(s.llm_model || ''));
    setLlmApiKey('');
    setLlmTimeout(String(s.llm_timeout_ms || '2500'));
  }

  useEffect(() => {
    load().catch(() => {});
  }, []);

  async function saveAll() {
    setBusy(true);
    setMsg(null);
    try {
      await api.saveIntegrations({
        plex_url: plexUrl,
        ...(plexToken ? { plex_token: plexToken } : {}),
        ...(plexWebhookSecret ? { plex_webhook_secret: plexWebhookSecret } : {}),
        plex_library_section_id: plexSection,
        plex_poll_interval_min: plexPoll,
        jellyfin_url: jfUrl,
        ...(jfApiKey ? { jellyfin_api_key: jfApiKey } : {}),
        ...(jfWebhookSecret ? { jellyfin_webhook_secret: jfWebhookSecret } : {}),
        jellyfin_user_id: jfUserId,
        jellyfin_library_id: jfLibraryId,
        jellyfin_poll_interval_min: jfPoll,
        sonarr_url: sonarrUrl,
        ...(sonarrKey ? { sonarr_api_key: sonarrKey } : {}),
        sonarr_root_folder: sonarrRoot,
        sonarr_quality_profile_id: sonarrProfile,
        radarr_url: radarrUrl,
        ...(radarrKey ? { radarr_api_key: radarrKey } : {}),
        radarr_root_folder: radarrRoot,
        radarr_quality_profile_id: radarrProfile,
        allow_non_admin_arr: allowNonAdminArr,
        ntfy_url: ntfyUrl,
        ...(ntfyToken ? { ntfy_token: ntfyToken } : {}),
        ...(discordUrl ? { discord_webhook_url: discordUrl } : {}),
        llm_provider: llmProvider,
        llm_base_url: llmBaseUrl,
        llm_model: llmModel,
        ...(llmApiKey ? { llm_api_key: llmApiKey } : {}),
        llm_timeout_ms: llmTimeout,
      });
      setPlexToken('');
      setPlexWebhookSecret('');
      setJfApiKey('');
      setJfWebhookSecret('');
      setSonarrKey('');
      setRadarrKey('');
      setNtfyToken('');
      setDiscordUrl('');
      await load();
      setMsg({ ok: true, text: 'Integration settings saved & background polling updated.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPlex() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.testPlex({ url: plexUrl, token: plexToken || undefined });
      setPlexSections(r.sections);
      if (!plexSection && r.sections[0]) setPlexSection(r.sections[0].id);
      setMsg({ ok: true, text: `Connected to Plex v${r.serverVersion} (${r.sections.length} libraries found).` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Plex connection failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestJellyfin() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.testJellyfin({ url: jfUrl, apiKey: jfApiKey || undefined });
      setJfUsers(r.users);
      setJfLibraries(r.libraries);
      if (!jfUserId && r.users[0]) setJfUserId(r.users[0].id);
      if (!jfLibraryId && r.libraries[0]) setJfLibraryId(r.libraries[0].id);
      setMsg({
        ok: true,
        text: `Connected to ${r.serverName} v${r.serverVersion} (${r.users.length} users, ${r.libraries.length} libraries).`,
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Jellyfin connection failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncPlex() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.syncPlex();
      setMsg({ ok: true, text: r.summary });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Plex sync failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncJellyfin() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.syncJellyfin();
      setMsg({ ok: true, text: r.summary });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Jellyfin sync failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMyJellyfinMapping() {
    setBusy(true);
    setMsg(null);
    try {
      await api.updateUserMediaLink('jellyfin', {
        external_user_id: myJfUserId.trim(),
        enabled: true,
        auto_sync: true,
      });
      await load();
      setMsg({ ok: true, text: 'Saved your personal Jellyfin User ID mapping.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not update mapping' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncArr() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.syncArrStatus();
      setMsg({ ok: true, text: `Synced Sonarr monitoring & file counts for ${r.matched} tracked series.` });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Sonarr status sync failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestArr(type: 'sonarr' | 'radarr') {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.testArr({
        type,
        url: type === 'sonarr' ? sonarrUrl : radarrUrl,
        apiKey: (type === 'sonarr' ? sonarrKey : radarrKey) || undefined,
      });
      if (type === 'sonarr') {
        setSonarrMeta({ rootFolders: r.rootFolders, qualityProfiles: r.qualityProfiles });
        if (!sonarrRoot && r.rootFolders[0]) setSonarrRoot(r.rootFolders[0].path);
        if (!sonarrProfile && r.qualityProfiles[0]) setSonarrProfile(String(r.qualityProfiles[0].id));
      } else {
        setRadarrMeta({ rootFolders: r.rootFolders, qualityProfiles: r.qualityProfiles });
        if (!radarrRoot && r.rootFolders[0]) setRadarrRoot(r.rootFolders[0].path);
        if (!radarrProfile && r.qualityProfiles[0]) setRadarrProfile(String(r.qualityProfiles[0].id));
      }
      setMsg({ ok: true, text: `Connected to ${r.appName} v${r.version}!` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : `${type} connection failed` });
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncMappingsDataset() {
    setBusy(true);
    setMsg(null);
    try {
      await api.syncCommunityMappingDataset();
      setMsg({ ok: true, text: 'Queued community AniList/MAL/AniDB/TVDB cross-reference dataset sync.' });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Mapping sync failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestLlm() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.testLlm({
        provider: llmProvider,
        base_url: llmBaseUrl || undefined,
        model: llmModel || undefined,
        api_key: llmApiKey || undefined,
        timeout_ms: Number(llmTimeout) || undefined,
      });
      setMsg({
        ok: r.ok,
        text: r.ok ? `LLM reachable (${r.signalCount} signals, ${r.latencyMs}ms).` : r.error || 'LLM test failed.',
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'LLM test failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTestNotify() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.testNotification();
      setMsg({ ok: true, text: `Test sent (ntfy: ${r.results.ntfy || 'off'}, discord: ${r.results.discord || 'off'})` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Notification failed' });
    } finally {
      setBusy(false);
    }
  }

  const s = data?.settings || {};

  return (
    <div className="space-y-4">
      {msg && (
        <div
          className={`flex items-start gap-2 rounded-2xl border p-3 text-xs ${
            msg.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {msg.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Synchronization Visibility Dashboard */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0B0E1E]/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Synchronization Status &amp; Idempotency Telemetry
            </h3>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncMappingsDataset}
              className="ac-press inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12]"
            >
              <Database className="h-3 w-3 text-violet-300" /> Refresh TVDB/AniDB Crossref
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(['plex', 'jellyfin'] as const).map((prov) => {
            const link = userLinks[prov];
            const lastRun = syncRuns.find((r) => r.provider === prov);
            return (
              <div key={prov} className="rounded-xl border border-white/[0.07] bg-[#060711] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold capitalize text-white">{prov}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      link?.last_status === 'ok'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : link?.last_status === 'error'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-white/[0.08] text-slate-400'
                    }`}
                  >
                    {link?.last_status || 'never synced'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Last sync: {link?.last_synced_at ? new Date(link.last_synced_at).toLocaleString() : '—'}
                </p>
                {lastRun && (
                  <div className="grid grid-cols-5 gap-1 pt-1 text-center text-[10px] tabular-nums">
                    <div className="rounded-lg bg-white/[0.03] py-1">
                      <p className="font-bold text-emerald-300">{lastRun.imported_count}</p>
                      <p className="text-slate-500">Imp</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] py-1">
                      <p className="font-bold text-sky-300">{lastRun.updated_count}</p>
                      <p className="text-slate-500">Upd</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] py-1">
                      <p className="font-bold text-slate-300">{lastRun.skipped_count}</p>
                      <p className="text-slate-500">Skip</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] py-1">
                      <p className="font-bold text-violet-300">{lastRun.duplicates_prevented}</p>
                      <p className="text-slate-500">Dedup</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] py-1">
                      <p className="font-bold text-rose-300">{lastRun.failed_count}</p>
                      <p className="text-slate-500">Fail</p>
                    </div>
                  </div>
                )}
                {link?.last_error && (
                  <p className="text-[11px] text-rose-300">Error: {link.last_error}</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Plex Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Tv className="h-4 w-4 text-amber-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Plex Media Server</h3>
          </div>
          {data?.plexConfigured && (
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleSyncPlex}
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-amber-500/15 px-3 text-[11px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-500/30 hover:bg-amber-500/25"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Sync Now
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await api.getUnimportedPlex();
                    setUnimportedPlex(r.items);
                    setSelectedPlexKeys(new Set(r.items.map((i) => i.ratingKey)));
                  } catch (e) {
                    setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed to load Plex library' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
              >
                <Download className="h-3 w-3" /> Import
              </button>
            </div>
          )}
        </div>

        {isAdmin && (
          <div className="space-y-2.5">
            <input
              type="url"
              value={plexUrl}
              onChange={(e) => setPlexUrl(e.target.value)}
              placeholder="Plex URL (e.g. http://192.168.1.50:32400)"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={plexToken}
                onChange={(e) => setPlexToken(e.target.value)}
                placeholder={s.plex_token_configured ? `X-Plex-Token (${s.plex_token_hint})` : 'X-Plex-Token'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleTestPlex}
                className="ac-press inline-flex min-h-[40px] items-center justify-center rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test &amp; Load Libraries
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {plexSections.length > 0 ? (
                <select
                  value={plexSection}
                  onChange={(e) => setPlexSection(e.target.value)}
                  className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white"
                >
                  {plexSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.title} ({sec.type})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={plexSection}
                  onChange={(e) => setPlexSection(e.target.value)}
                  placeholder="Library Section ID (e.g. 2)"
                  className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
                />
              )}
              <select
                value={plexPoll}
                onChange={(e) => setPlexPoll(e.target.value)}
                className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white"
              >
                <option value="15">Poll every 15 min</option>
                <option value="20">Poll every 20 min</option>
                <option value="30">Poll every 30 min</option>
                <option value="0">Manual sync only</option>
              </select>
              <input
                type="password"
                value={plexWebhookSecret}
                onChange={(e) => setPlexWebhookSecret(e.target.value)}
                placeholder={s.plex_webhook_secret_configured ? `Webhook Secret (${s.plex_webhook_secret_hint})` : 'Webhook Secret (optional)'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>
        )}

        {unimportedPlex && (
          <div className="space-y-2 rounded-xl border border-amber-500/25 bg-[#07090D] p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-200">{unimportedPlex.length} Unimported Anime on Plex</span>
              <button type="button" onClick={() => setUnimportedPlex(null)} className="text-xs text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            {unimportedPlex.length === 0 ? (
              <p className="text-xs text-slate-400">Everything in Plex is already in Moonlit.</p>
            ) : (
              <>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {unimportedPlex.map((item) => (
                    <label key={item.ratingKey} className="flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs hover:bg-white/[0.04]">
                      <span className="flex items-center gap-2 text-slate-200">
                        <input
                          type="checkbox"
                          checked={selectedPlexKeys.has(item.ratingKey)}
                          onChange={() => {
                            const next = new Set(selectedPlexKeys);
                            if (next.has(item.ratingKey)) next.delete(item.ratingKey);
                            else next.add(item.ratingKey);
                            setSelectedPlexKeys(next);
                          }}
                        />
                        {item.title}
                      </span>
                      <span className="text-[10px] text-slate-400">{item.watched}/{item.episodes} ep</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || selectedPlexKeys.size === 0}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const r = await api.importPlexItems([...selectedPlexKeys]);
                      setMsg({ ok: true, text: `Imported ${r.imported} anime from Plex.` });
                      setUnimportedPlex(null);
                      await load();
                      onChanged();
                    } catch (e) {
                      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Import failed' });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="ac-press min-h-[40px] w-full rounded-xl bg-amber-500 text-xs font-bold text-[#07090D]"
                >
                  Import {selectedPlexKeys.size} Selected
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Jellyfin Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-violet-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Jellyfin Media Server</h3>
          </div>
          {data?.jellyfinConfigured && (
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleSyncJellyfin}
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-violet-500/15 px-3 text-[11px] font-semibold text-violet-200 ring-1 ring-inset ring-violet-400/30 hover:bg-violet-500/25"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Sync Now
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await api.getUnimportedJellyfin();
                    setUnimportedJf(r.items);
                    setSelectedJfIds(new Set(r.items.map((i) => i.itemId)));
                  } catch (e) {
                    setMsg({ ok: false, text: e instanceof Error ? e.message : 'Failed to load Jellyfin library' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
              >
                <Download className="h-3 w-3" /> Import
              </button>
            </div>
          )}
        </div>

        {/* Per-user Jellyfin account mapping (isolates watch history per user!) */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.06] bg-[#060711] p-3">
          <input
            type="text"
            value={myJfUserId}
            onChange={(e) => setMyJfUserId(e.target.value)}
            placeholder="Your personal Jellyfin User ID (optional override for multi-user isolation)"
            className="h-9 min-w-[200px] flex-1 rounded-lg border border-white/10 bg-[#0B0E1E] px-3 text-xs text-white placeholder-slate-500"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveMyJellyfinMapping}
            className="ac-press inline-flex min-h-[36px] items-center rounded-lg bg-violet-600 px-3 text-xs font-bold text-white hover:bg-violet-500"
          >
            Save My Link
          </button>
        </div>

        {isAdmin && (
          <div className="space-y-2.5">
            <input
              type="url"
              value={jfUrl}
              onChange={(e) => setJfUrl(e.target.value)}
              placeholder="Jellyfin URL (e.g. http://192.168.1.50:8096)"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={jfApiKey}
                onChange={(e) => setJfApiKey(e.target.value)}
                placeholder={s.jellyfin_api_key_configured ? `API Key (${s.jellyfin_api_key_hint})` : 'Jellyfin API Key'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleTestJellyfin}
                className="ac-press inline-flex min-h-[40px] items-center justify-center rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test &amp; Load Users / Libraries
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {jfUsers.length > 0 ? (
                <select
                  value={jfUserId}
                  onChange={(e) => setJfUserId(e.target.value)}
                  className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white"
                >
                  {jfUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      User: {u.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={jfUserId}
                  onChange={(e) => setJfUserId(e.target.value)}
                  placeholder="Default Jellyfin User ID"
                  className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
                />
              )}

              {jfLibraries.length > 0 ? (
                <select
                  value={jfLibraryId}
                  onChange={(e) => setJfLibraryId(e.target.value)}
                  className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white"
                >
                  <option value="">All Libraries</option>
                  {jfLibraries.map((lib) => (
                    <option key={lib.id} value={lib.id}>
                      {lib.title} ({lib.type})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={jfLibraryId}
                  onChange={(e) => setJfLibraryId(e.target.value)}
                  placeholder="Anime Library ID (optional)"
                  className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
                />
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={jfPoll}
                onChange={(e) => setJfPoll(e.target.value)}
                className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white"
              >
                <option value="15">Poll every 15 min</option>
                <option value="20">Poll every 20 min</option>
                <option value="30">Poll every 30 min</option>
                <option value="0">Manual sync only</option>
              </select>
              <input
                type="password"
                value={jfWebhookSecret}
                onChange={(e) => setJfWebhookSecret(e.target.value)}
                placeholder={s.jellyfin_webhook_secret_configured ? `Webhook Secret (${s.jellyfin_webhook_secret_hint})` : 'Webhook Secret (optional)'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>
        )}

        {unimportedJf && (
          <div className="space-y-2 rounded-xl border border-violet-500/25 bg-[#07090D] p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-violet-200">{unimportedJf.length} Unimported Anime on Jellyfin</span>
              <button type="button" onClick={() => setUnimportedJf(null)} className="text-xs text-slate-400 hover:text-white">
                Close
              </button>
            </div>
            {unimportedJf.length === 0 ? (
              <p className="text-xs text-slate-400">Everything in Jellyfin is already in Moonlit.</p>
            ) : (
              <>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {unimportedJf.map((item) => (
                    <label key={item.itemId} className="flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs hover:bg-white/[0.04]">
                      <span className="flex items-center gap-2 text-slate-200">
                        <input
                          type="checkbox"
                          checked={selectedJfIds.has(item.itemId)}
                          onChange={() => {
                            const next = new Set(selectedJfIds);
                            if (next.has(item.itemId)) next.delete(item.itemId);
                            else next.add(item.itemId);
                            setSelectedJfIds(next);
                          }}
                        />
                        {item.title}
                      </span>
                      <span className="text-[10px] text-slate-400">{item.episodes} ep</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || selectedJfIds.size === 0}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const r = await api.importJellyfinItems([...selectedJfIds]);
                      setMsg({ ok: true, text: `Imported ${r.imported} anime from Jellyfin.` });
                      setUnimportedJf(null);
                      await load();
                      onChanged();
                    } catch (e) {
                      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Import failed' });
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="ac-press min-h-[40px] w-full rounded-xl bg-violet-500 text-xs font-bold text-white"
                >
                  Import {selectedJfIds.size} Selected
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Sonarr & Radarr Card */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-sky-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Sonarr &amp; Radarr Acquisition</h3>
            </div>
            {data?.sonarrConfigured && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSyncArr}
                className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-sky-500/15 px-3 text-[11px] font-semibold text-sky-300 ring-1 ring-inset ring-sky-400/30 hover:bg-sky-500/25"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Sync Status
              </button>
            )}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={allowNonAdminArr}
              onChange={(e) => setAllowNonAdminArr(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#060711]"
            />
            Let non-admin users monitor &amp; grab in Sonarr/Radarr and see the shared download queue, history &amp; torrents
          </label>

          {/* Sonarr */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-400">Sonarr (TV, Split-Cour &amp; OVAs)</p>
            <input
              type="url"
              value={sonarrUrl}
              onChange={(e) => setSonarrUrl(e.target.value)}
              placeholder="Sonarr URL (e.g. http://192.168.1.50:8989)"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={sonarrKey}
                onChange={(e) => setSonarrKey(e.target.value)}
                placeholder={s.sonarr_api_key_configured ? `API Key (${s.sonarr_api_key_hint})` : 'Sonarr API Key'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestArr('sonarr')}
                className="ac-press inline-flex min-h-[40px] items-center justify-center rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test Sonarr
              </button>
            </div>
            {sonarrMeta && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={sonarrRoot} onChange={(e) => setSonarrRoot(e.target.value)} className="ac-select h-10 w-full rounded-xl border border-white/10 bg-[#07090D] pl-3 text-xs text-white">
                  {sonarrMeta.rootFolders.map((r) => <option key={r.id} value={r.path}>{r.path}</option>)}
                </select>
                <select value={sonarrProfile} onChange={(e) => setSonarrProfile(e.target.value)} className="ac-select h-10 w-full rounded-xl border border-white/10 bg-[#07090D] pl-3 text-xs text-white">
                  {sonarrMeta.qualityProfiles.map((q) => <option key={q.id} value={String(q.id)}>{q.name}</option>)}
                </select>
              </div>
            )}
          </div>

          {/* Radarr */}
          <div className="space-y-2 border-t border-white/[0.06] pt-3">
            <p className="text-[11px] font-semibold text-slate-400">Radarr (Anime Movies)</p>
            <input
              type="url"
              value={radarrUrl}
              onChange={(e) => setRadarrUrl(e.target.value)}
              placeholder="Radarr URL (e.g. http://192.168.1.50:7878)"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={radarrKey}
                onChange={(e) => setRadarrKey(e.target.value)}
                placeholder={s.radarr_api_key_configured ? `API Key (${s.radarr_api_key_hint})` : 'Radarr API Key'}
                className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestArr('radarr')}
                className="ac-press inline-flex min-h-[40px] items-center justify-center rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test Radarr
              </button>
            </div>
            {radarrMeta && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={radarrRoot} onChange={(e) => setRadarrRoot(e.target.value)} className="ac-select h-10 w-full rounded-xl border border-white/10 bg-[#07090D] pl-3 text-xs text-white">
                  {radarrMeta.rootFolders.map((r) => <option key={r.id} value={r.path}>{r.path}</option>)}
                </select>
                <select value={radarrProfile} onChange={(e) => setRadarrProfile(e.target.value)} className="ac-select h-10 w-full rounded-xl border border-white/10 bg-[#07090D] pl-3 text-xs text-white">
                  {radarrMeta.qualityProfiles.map((q) => <option key={q.id} value={String(q.id)}>{q.name}</option>)}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Optional Local LLM / Ollama Enhancement */}
      {isAdmin && (
        <div className="rounded-2xl border border-violet-500/20 bg-violet-500/[0.05] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-violet-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Optional Ollama / LLM Refinement</h3>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleTestLlm}
              className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-violet-500/15 px-3 text-[11px] font-semibold text-violet-300 ring-1 ring-inset ring-violet-500/30 hover:bg-violet-500/25"
            >
              <Send className="h-3 w-3" /> Test
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Not required — Moonlit uses built-in local ONNX embeddings &amp; note analysis by default.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select value={llmProvider} onChange={(e) => setLlmProvider(e.target.value)} className="ac-select h-10 rounded-xl border border-white/[0.10] bg-[#060711] pl-3 text-xs text-white">
              <option value="ollama">Ollama (local)</option>
              <option value="openai">OpenAI-compatible</option>
            </select>
            <input type="text" value={llmModel} onChange={(e) => setLlmModel(e.target.value)} placeholder="Model (e.g. llama3.2)" className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white" />
            <input type="url" value={llmBaseUrl} onChange={(e) => setLlmBaseUrl(e.target.value)} placeholder="Base URL (e.g. http://localhost:11434)" className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white" />
            <input type="password" value={llmApiKey} onChange={(e) => setLlmApiKey(e.target.value)} placeholder={s.llm_api_key_configured ? `API Key (${s.llm_api_key_hint})` : 'API Key (optional)'} className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white" />
          </div>
        </div>
      )}

      {/* Push Notifications */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-violet-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Push Webhooks (ntfy / Discord)</h3>
            </div>
            <button type="button" disabled={busy} onClick={handleTestNotify} className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-full bg-violet-500/15 px-3 text-[11px] font-semibold text-violet-300">
              <Send className="h-3 w-3" /> Test Alert
            </button>
          </div>
          <input type="url" value={ntfyUrl} onChange={(e) => setNtfyUrl(e.target.value)} placeholder="ntfy Topic URL" className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white" />
          <input type="password" value={discordUrl} onChange={(e) => setDiscordUrl(e.target.value)} placeholder={s.discord_webhook_url_configured ? `Discord Webhook (${s.discord_webhook_url_hint})` : 'Discord Webhook URL'} className="h-10 w-full rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white" />
        </div>
      )}

      {isAdmin && (
        <button
          type="button"
          disabled={busy}
          onClick={saveAll}
          className="ac-press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 text-xs font-bold text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Integration Settings
        </button>
      )}

      {/* Emby, Dry-Run Sync, Multi-Instance Registry, Release Prefs, Telegram/Email & Uncertain Match Queue */}
      <V6IntegrationsAddon
        isAdmin={isAdmin}
        settings={s}
        onChanged={onChanged}
        onStatusMessage={(status) => setMsg(status)}
      />

      {/* Background Jobs Queue Monitor */}
      {jobs.length > 0 && (
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Recent Background Jobs ({jobs.length})
          </p>
          <div className="space-y-1.5">
            {jobs.slice(0, 8).map((j) => (
              <div key={j.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#060711] px-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-violet-300">{j.job_type}</span>
                  {j.progress_msg && <span className="ml-2 text-slate-400">{j.progress_msg}</span>}
                  {j.last_error && <p className="truncate text-[10px] text-rose-300">{j.last_error}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {j.status === 'failed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.retryJob(j.id);
                        load();
                      }}
                      className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                    >
                      Retry
                    </button>
                  )}
                  {(j.status === 'queued' || j.status === 'pending' || j.status === 'retry') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.cancelJob(j.id);
                        load();
                      }}
                      className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200 hover:bg-rose-500/30"
                    >
                      Cancel
                    </button>
                  )}
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      j.status === 'completed'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : j.status === 'failed'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {j.status} {j.status === 'running' ? `${j.progress_pct}%` : ''}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
