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
} from 'lucide-react';
import { api } from '../api';
import type { IntegrationSettingsResponse, UnimportedPlexItem } from '../types';

interface Props {
  isAdmin: boolean;
  onChanged: () => void;
}

export function IntegrationsPanel({ isAdmin, onChanged }: Props) {
  const [data, setData] = useState<IntegrationSettingsResponse | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Form states
  const [plexUrl, setPlexUrl] = useState('');
  const [plexToken, setPlexToken] = useState('');
  const [plexSection, setPlexSection] = useState('');
  const [plexPoll, setPlexPoll] = useState('20');
  const [plexSections, setPlexSections] = useState<{ id: string; title: string; type: string }[]>([]);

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

  const [ntfyUrl, setNtfyUrl] = useState('');
  const [ntfyToken, setNtfyToken] = useState('');
  const [discordUrl, setDiscordUrl] = useState('');

  // v3.2: Local LLM / note-signal analysis
  const [llmProvider, setLlmProvider] = useState('ollama');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmModel, setLlmModel] = useState('');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmTimeout, setLlmTimeout] = useState('2500');

  // Plex one-click import state
  const [unimported, setUnimported] = useState<UnimportedPlexItem[] | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  async function load() {
    const res = await api.getIntegrations();
    setData(res);
    const s = res.settings;
    setPlexUrl(String(s.plex_url || ''));
    setPlexSection(String(s.plex_library_section_id || ''));
    setPlexPoll(String(s.plex_poll_interval_min || '20'));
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
        plex_library_section_id: plexSection,
        plex_poll_interval_min: plexPoll,
        sonarr_url: sonarrUrl,
        ...(sonarrKey ? { sonarr_api_key: sonarrKey } : {}),
        sonarr_root_folder: sonarrRoot,
        sonarr_quality_profile_id: sonarrProfile,
        radarr_url: radarrUrl,
        ...(radarrKey ? { radarr_api_key: radarrKey } : {}),
        radarr_root_folder: radarrRoot,
        radarr_quality_profile_id: radarrProfile,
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
      setSonarrKey('');
      setRadarrKey('');
      setNtfyToken('');
      setDiscordUrl('');
      await load();
      setMsg({ ok: true, text: 'Integration settings saved & polling updated.' });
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
      setMsg({ ok: r.ok, text: r.ok ? `LLM reachable (signalCount ${r.signalCount}, ${r.latencyMs}ms).` : r.error || 'LLM test failed.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'LLM test failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyzeLibrary() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.analyzeLibrarySignals();
      setMsg({ ok: true, text: `Analyzed ${r.analyzed} title(s) via ${r.source}. Active signals: ${r.activeSignals}.` });
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Analysis failed' });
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
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Sync failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadUnimported() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.getUnimportedPlex();
      setUnimported(r.items);
      setSelectedKeys(new Set(r.items.map((i) => i.ratingKey)));
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not fetch Plex library' });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportSelected() {
    if (selectedKeys.size === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.importPlexItems([...selectedKeys]);
      setMsg({ ok: true, text: `Imported ${r.imported} anime from Plex with AniList metadata & audio check.` });
      setUnimported(null);
      await load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Import failed' });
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

      {/* Plex Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
        <div className="flex items-center justify-between">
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
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-500/30 hover:bg-amber-500/25"
              >
                <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                Sync Now
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleLoadUnimported}
                className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
              >
                <Download className="h-3 w-3" />
                Import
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
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="password"
                value={plexToken}
                onChange={(e) => setPlexToken(e.target.value)}
                placeholder={s.plex_token_configured ? `X-Plex-Token (${s.plex_token_hint})` : 'X-Plex-Token'}
                className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleTestPlex}
                className="ac-press inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test & Load Libraries
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {plexSections.length > 0 ? (
                <select
                  value={plexSection}
                  onChange={(e) => setPlexSection(e.target.value)}
                  className="ac-select rounded-xl border border-white/[0.10] bg-[#060711] h-10 pl-3 text-xs text-white"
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
                  className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
                />
              )}
              <select
                value={plexPoll}
                onChange={(e) => setPlexPoll(e.target.value)}
                className="ac-select rounded-xl border border-white/[0.10] bg-[#060711] h-10 pl-3 text-xs text-white"
              >
                <option value="15">Poll every 15 min</option>
                <option value="20">Poll every 20 min</option>
                <option value="30">Poll every 30 min</option>
                <option value="0">Manual sync only</option>
              </select>
            </div>
          </div>
        )}

        {/* Unimported Plex Checklist */}
        {unimported && (
          <div className="mt-2 rounded-xl border border-amber-500/25 bg-[#07090D] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-200">
                {unimported.length} Unimported Anime on Plex
              </span>
              <button
                type="button"
                onClick={() => setUnimported(null)}
                className="ac-press inline-flex min-h-[36px] items-center rounded-lg px-2 text-[11px] font-semibold text-slate-400 hover:bg-white/[0.08] hover:text-white"
              >
                Close
              </button>
            </div>
            {unimported.length === 0 ? (
              <p className="text-xs text-slate-400">Everything in your Plex Anime library is already in Moonlit!</p>
            ) : (
              <>
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {unimported.map((item) => {
                    const checked = selectedKeys.has(item.ratingKey);
                    return (
                      <label
                        key={item.ratingKey}
                        className="flex min-h-[36px] cursor-pointer items-center justify-between rounded-lg px-2 text-xs hover:bg-white/[0.04]"
                      >
                        <span className="flex items-center gap-2 text-slate-200">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(selectedKeys);
                              if (checked) next.delete(item.ratingKey);
                              else next.add(item.ratingKey);
                              setSelectedKeys(next);
                            }}
                          />
                          <span className="truncate">{item.title}</span>
                          {item.year && <span className="text-[10px] text-slate-500">({item.year})</span>}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {item.watched}/{item.episodes} ep
                        </span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={busy || selectedKeys.size === 0}
                  onClick={handleImportSelected}
                  className="ac-press w-full rounded-xl bg-amber-500 min-h-[44px] py-2 text-xs font-bold text-[#07090D] hover:bg-amber-400 disabled:opacity-50"
                >
                  Import {selectedKeys.size} Selected Anime
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Sonarr & Radarr Direct Card */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-sky-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Sonarr & Radarr (Direct Requests)</h3>
          </div>

          {/* Sonarr */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-400">Sonarr (TV & Series)</p>
            <input
              type="url"
              value={sonarrUrl}
              onChange={(e) => setSonarrUrl(e.target.value)}
              placeholder="Sonarr URL (e.g. http://192.168.1.50:8989)"
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="password"
                value={sonarrKey}
                onChange={(e) => setSonarrKey(e.target.value)}
                placeholder={s.sonarr_api_key_configured ? `API Key (${s.sonarr_api_key_hint})` : 'Sonarr API Key'}
                className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestArr('sonarr')}
                className="ac-press inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test Sonarr
              </button>
            </div>
            {sonarrMeta && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={sonarrRoot}
                  onChange={(e) => setSonarrRoot(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-2.5 text-xs text-white"
                >
                  {sonarrMeta.rootFolders.map((r) => (
                    <option key={r.id} value={r.path}>{r.path}</option>
                  ))}
                </select>
                <select
                  value={sonarrProfile}
                  onChange={(e) => setSonarrProfile(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-2.5 text-xs text-white"
                >
                  {sonarrMeta.qualityProfiles.map((q) => (
                    <option key={q.id} value={String(q.id)}>{q.name}</option>
                  ))}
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
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="password"
                value={radarrKey}
                onChange={(e) => setRadarrKey(e.target.value)}
                placeholder={s.radarr_api_key_configured ? `API Key (${s.radarr_api_key_hint})` : 'Radarr API Key'}
                className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleTestArr('radarr')}
                className="ac-press inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/[0.07] px-3 text-xs font-semibold text-white hover:bg-white/15"
              >
                Test Radarr
              </button>
            </div>
            {radarrMeta && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={radarrRoot}
                  onChange={(e) => setRadarrRoot(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-2.5 text-xs text-white"
                >
                  {radarrMeta.rootFolders.map((r) => (
                    <option key={r.id} value={r.path}>{r.path}</option>
                  ))}
                </select>
                <select
                  value={radarrProfile}
                  onChange={(e) => setRadarrProfile(e.target.value)}
                  className="rounded-xl border border-white/10 bg-[#07090D] h-10 px-2.5 text-xs text-white"
                >
                  {radarrMeta.qualityProfiles.map((q) => (
                    <option key={q.id} value={String(q.id)}>{q.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Local LLM / Note-Signal Analysis Card (v3.2) */}
      <div className="rounded-2xl border border-violet-500/20 bg-violet-500/[0.06] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-violet-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Note-Signal Analysis</h3>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={handleTestLlm}
              className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-violet-500/15 px-2.5 text-[11px] font-semibold text-violet-300 ring-1 ring-inset ring-violet-500/30 hover:bg-violet-500/25 disabled:opacity-40"
            >
              <Send className="h-3 w-3" /> Test LLM
            </button>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">
          {isAdmin
            ? 'Optional Ollama (local) or OpenAI-compatible endpoint. Off by default — the offline lexicon is always used. Secrets are stored server-side only.'
            : 'Extracts taste signals from your liked/disliked summaries and notes using the built-in offline lexicon (plus admin-configured LLM if enabled).'}
        </p>
        {isAdmin && (
          <>
            <select value={llmProvider} onChange={(e) => setLlmProvider(e.target.value)} className="ac-select rounded-xl border border-white/[0.10] bg-[#060711] h-10 pl-3 text-xs text-white">
              <option value="ollama">Ollama (local)</option>
              <option value="openai">OpenAI-compatible</option>
            </select>
            <input
              type="url"
              value={llmBaseUrl}
              onChange={(e) => setLlmBaseUrl(e.target.value)}
              placeholder="LLM base URL (e.g. http://localhost:11434)"
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <input
              type="text"
              value={llmModel}
              onChange={(e) => setLlmModel(e.target.value)}
              placeholder="LLM model name (e.g. llama3.2)"
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <input
              type="password"
              value={llmApiKey}
              onChange={(e) => setLlmApiKey(e.target.value)}
              placeholder={
                s.llm_api_key_configured
                  ? `API Key (${s.llm_api_key_hint})`
                  : 'API key (OpenAI-compatible only, optional)'
              }
              className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
            />
            <input
              type="number"
              min={500}
              step={500}
              value={llmTimeout}
              onChange={(e) => setLlmTimeout(e.target.value)}
              placeholder="Timeout (ms, default 2500)"
              className="w-32 rounded-xl border border-white/10 bg-[#07090D] h-10 px-2.5 text-xs text-white"
            />
          </>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={handleAnalyzeLibrary}
          className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-40"
        >
          <Sparkles className="h-3.5 w-3.5" /> Analyze my library (one-time)
        </button>
      </div>

      {/* Push Notifications Card */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-violet-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Push Alerts (ntfy / Discord)</h3>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleTestNotify}
              className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full bg-violet-500/15 px-2.5 text-[11px] font-semibold text-violet-300 ring-1 ring-inset ring-violet-500/30 hover:bg-violet-500/25"
            >
              <Send className="h-3 w-3" />
              Test Alert
            </button>
          </div>
          <input
            type="url"
            value={ntfyUrl}
            onChange={(e) => setNtfyUrl(e.target.value)}
            placeholder="ntfy Topic URL (e.g. https://ntfy.sh/moonlit-anime-alerts)"
            className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
          />
          <input
            type="password"
            value={discordUrl}
            onChange={(e) => setDiscordUrl(e.target.value)}
            placeholder={
              s.discord_webhook_url_configured
                ? `Discord Webhook (${s.discord_webhook_url_hint})`
                : 'Discord Webhook URL (optional)'
            }
            className="w-full rounded-xl border border-white/10 bg-[#07090D] h-10 px-3 text-xs text-white placeholder-slate-500"
          />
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

      {/* Recent Sync Log */}
      {data?.logs && data.logs.length > 0 && (
        <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5 space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Recent Sync Activity</p>
          {data.logs.slice(0, 6).map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2 text-[11px]">
              <span className={l.status === 'error' ? 'text-rose-300' : 'text-slate-300'}>
                <span className="font-mono uppercase text-slate-500">[{l.source}]</span> {l.summary}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
