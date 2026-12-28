import React, { useEffect, useState, useCallback } from 'react';
import {
  Server,
  RefreshCw,
  FlaskConical,
  Send,
  ShieldAlert,
  Check,
  X,
  Plus,
  Trash2,
  Sliders,
} from 'lucide-react';
import { api } from '../../api';
import type { IntegrationInstanceItem, UncertainMatchItem } from '../../types';

interface Props {
  isAdmin: boolean;
  settings: Record<string, unknown>;
  onChanged: () => void;
  onStatusMessage: (status: { ok: boolean; text: string }) => void;
}

export function V6IntegrationsAddon({ isAdmin, settings, onChanged, onStatusMessage }: Props) {
  const [busy, setBusy] = useState(false);

  // Emby settings
  const [embyUrl, setEmbyUrl] = useState(String(settings.emby_url || ''));
  const [embyApiKey, setEmbyApiKey] = useState('');
  const [embyUserId, setEmbyUserId] = useState(String(settings.emby_user_id || ''));
  const [embyLibraryId, setEmbyLibraryId] = useState(String(settings.emby_library_id || ''));
  const [embyWebhookSecret, setEmbyWebhookSecret] = useState('');
  const [embyMeta, setEmbyMeta] = useState<{
    users: { id: string; name: string }[];
    libraries: { id: string; name: string }[];
  } | null>(null);

  // Telegram & Email Webhook settings
  const [telegramToken, setTelegramToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState(String(settings.telegram_chat_id || ''));
  const [emailWebhookUrl, setEmailWebhookUrl] = useState('');
  const [emailTo, setEmailTo] = useState(String(settings.email_to || ''));

  // Arr Release Preferences
  const parsedPrefs = (() => {
    try {
      return typeof settings.arr_release_prefs === 'string'
        ? JSON.parse(settings.arr_release_prefs || '{}')
        : (settings.arr_release_prefs as Record<string, unknown>) || {};
    } catch {
      return {};
    }
  })();
  const [prefRes, setPrefRes] = useState(String(parsedPrefs.resolution || '1080p'));
  const [prefCodec, setPrefCodec] = useState(String(parsedPrefs.codec || ''));
  const [prefHdr, setPrefHdr] = useState(Boolean(parsedPrefs.preferHdr));
  const [prefLang, setPrefLang] = useState(String(parsedPrefs.language || ''));
  const [prefGroups, setPrefGroups] = useState(
    Array.isArray(parsedPrefs.preferredGroups) ? parsedPrefs.preferredGroups.join(', ') : ''
  );
  const [blockedGroups, setBlockedGroups] = useState(
    Array.isArray(parsedPrefs.blockedGroups) ? parsedPrefs.blockedGroups.join(', ') : ''
  );

  // Multi-Instance Registry & Uncertain Matches
  const [instances, setInstances] = useState<IntegrationInstanceItem[]>([]);
  const [uncertainMatches, setUncertainMatches] = useState<UncertainMatchItem[]>([]);
  const [instType, setInstType] = useState<IntegrationInstanceItem['service_type']>('sonarr');
  const [instName, setInstName] = useState('');
  const [instUrl, setInstUrl] = useState('');
  const [instSecret, setInstSecret] = useState('');

  const loadExtra = useCallback(async () => {
    const [umRes, instRes] = await Promise.all([
      api.getUncertainMatches('pending').catch(() => ({ matches: [] })),
      isAdmin ? api.getIntegrationInstances().catch(() => ({ instances: [] })) : Promise.resolve({ instances: [] }),
    ]);
    setUncertainMatches(umRes.matches || []);
    setInstances(instRes.instances || []);
  }, [isAdmin]);

  useEffect(() => {
    loadExtra();
  }, [loadExtra]);

  useEffect(() => {
    setEmbyUrl(String(settings.emby_url || ''));
    setEmbyUserId(String(settings.emby_user_id || ''));
    setEmbyLibraryId(String(settings.emby_library_id || ''));
    setTelegramChatId(String(settings.telegram_chat_id || ''));
    setEmailTo(String(settings.email_to || ''));
  }, [settings]);

  const saveV6Settings = async () => {
    setBusy(true);
    try {
      await api.saveIntegrations({
        emby_url: embyUrl,
        ...(embyApiKey ? { emby_api_key: embyApiKey } : {}),
        ...(embyWebhookSecret ? { emby_webhook_secret: embyWebhookSecret } : {}),
        emby_user_id: embyUserId,
        emby_library_id: embyLibraryId,
        ...(telegramToken ? { telegram_bot_token: telegramToken } : {}),
        telegram_chat_id: telegramChatId,
        ...(emailWebhookUrl ? { email_webhook_url: emailWebhookUrl } : {}),
        email_to: emailTo,
        arr_release_prefs: JSON.stringify({
          resolution: prefRes,
          codec: prefCodec,
          preferHdr: prefHdr,
          language: prefLang,
          preferredGroups: prefGroups.split(',').map((s: string) => s.trim()).filter(Boolean),
          blockedGroups: blockedGroups.split(',').map((s: string) => s.trim()).filter(Boolean),
        }),
      });
      setEmbyApiKey('');
      setEmbyWebhookSecret('');
      setTelegramToken('');
      setEmailWebhookUrl('');
      onStatusMessage({ ok: true, text: 'Emby, Telegram/Email, and Arr release preferences saved.' });
      onChanged();
    } catch (err) {
      onStatusMessage({ ok: false, text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Quick Dry-Run Sync & Library Refresh Bar */}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-sky-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">
            Dry-Run Sync &amp; Post-Acquisition Library Refresh
          </h3>
        </div>
        <p className="text-[11px] text-slate-400">
          Preview watch-history imports without writing to your database, or trigger a media-server library scan after Sonarr/Radarr downloads finish.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.syncPlexDryRun();
                onStatusMessage({ ok: true, text: r.summary });
              } catch (e) {
                onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Plex dry-run failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-full bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.14]"
          >
            Dry-Run Plex
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.syncJellyfinDryRun();
                onStatusMessage({ ok: true, text: r.summary });
              } catch (e) {
                onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Jellyfin dry-run failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-full bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.14]"
          >
            Dry-Run Jellyfin
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.syncEmby(true);
                onStatusMessage({ ok: true, text: r.summary });
              } catch (e) {
                onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Emby dry-run failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-full bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.14]"
          >
            Dry-Run Emby
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.refreshMediaLibraries();
                onStatusMessage({
                  ok: true,
                  text: `Triggered media library refresh: ${JSON.stringify(r.results)}`,
                });
              } catch (e) {
                onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Refresh failed' });
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
          >
            <RefreshCw className="h-3 w-3" /> Refresh Plex/JF/Emby Libraries
          </button>
        </div>
      </div>

      {/* Uncertain Match Review Queue */}
      {uncertainMatches.length > 0 && (
        <div className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.06] p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-300" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-100">
              Uncertain Media Matches Needing Review ({uncertainMatches.length})
            </h3>
          </div>
          <p className="text-[11px] text-amber-200/80">
            Moonlit refuses to silently merge low-confidence titles. Approve or dismiss below.
          </p>
          <div className="space-y-2">
            {uncertainMatches.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#060711] px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono text-[10px] uppercase text-violet-300">[{m.provider}]</span>{' '}
                  <strong className="text-white">{m.external_title}</strong>
                  {m.candidate_title && (
                    <span className="text-slate-400"> → {m.candidate_title} ({Math.round(m.confidence * 100)}%)</span>
                  )}
                </div>
                <div className="flex gap-1.5">
                  {m.candidate_anime_id && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.resolveUncertainMatch(m.id, { action: 'approve', animeId: m.candidate_anime_id });
                        loadExtra();
                        onChanged();
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200"
                    >
                      <Check className="h-3 w-3" /> Approve
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.resolveUncertainMatch(m.id, { action: 'reject' });
                      loadExtra();
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-200"
                  >
                    <X className="h-3 w-3" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Emby Server Card */}
      {isAdmin && (
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-emerald-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">Emby Server Integration</h3>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await api.testEmby({ url: embyUrl, apiKey: embyApiKey || undefined });
                    setEmbyMeta({ users: r.users, libraries: r.libraries });
                    onStatusMessage({ ok: true, text: `Connected to Emby "${r.serverName}" v${r.version}` });
                  } catch (e) {
                    onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Emby test failed' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-full bg-white/[0.08] px-3 py-1 text-[11px] font-semibold text-white hover:bg-white/[0.15]"
              >
                Test Emby
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await api.syncEmby(false);
                    onStatusMessage({ ok: true, text: r.summary });
                    onChanged();
                  } catch (e) {
                    onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Emby sync failed' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
              >
                Sync Emby
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="url"
              value={embyUrl}
              onChange={(e) => setEmbyUrl(e.target.value)}
              placeholder="Emby URL (e.g. http://192.168.1.50:8096)"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            <input
              type="password"
              value={embyApiKey}
              onChange={(e) => setEmbyApiKey(e.target.value)}
              placeholder={settings.emby_api_key_configured ? `API Key (${settings.emby_api_key_hint})` : 'Emby API Key'}
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            {embyMeta ? (
              <>
                <select
                  value={embyUserId}
                  onChange={(e) => setEmbyUserId(e.target.value)}
                  className="ac-select h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
                >
                  <option value="">Select Emby User…</option>
                  {embyMeta.users.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
                <select
                  value={embyLibraryId}
                  onChange={(e) => setEmbyLibraryId(e.target.value)}
                  className="ac-select h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
                >
                  <option value="">All Libraries</option>
                  {embyMeta.libraries.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <input
                  type="text"
                  value={embyUserId}
                  onChange={(e) => setEmbyUserId(e.target.value)}
                  placeholder="Emby User ID (click Test Emby to discover)"
                  className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
                />
                <input
                  type="password"
                  value={embyWebhookSecret}
                  onChange={(e) => setEmbyWebhookSecret(e.target.value)}
                  placeholder={settings.emby_webhook_secret_configured ? 'Webhook secret configured' : 'Emby Webhook Secret'}
                  className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
                />
              </>
            )}
          </div>
          <p className="font-mono text-[10px] text-slate-400">
            Webhook URL: /api/webhooks/emby?secret=YOUR_SECRET
          </p>
        </div>
      )}

      {/* Arr Release Scoring Preferences */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-violet-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Sonarr / Radarr Release Preferences
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={prefRes}
              onChange={(e) => setPrefRes(e.target.value)}
              className="ac-select h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            >
              <option value="2160p">Prefer 4K (2160p)</option>
              <option value="1080p">Prefer 1080p</option>
              <option value="720p">Prefer 720p</option>
            </select>
            <select
              value={prefCodec}
              onChange={(e) => setPrefCodec(e.target.value)}
              className="ac-select h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            >
              <option value="">Any Codec</option>
              <option value="hevc">HEVC / x265</option>
              <option value="x264">x264 / AVC</option>
              <option value="av1">AV1</option>
            </select>
            <input
              type="text"
              value={prefLang}
              onChange={(e) => setPrefLang(e.target.value)}
              placeholder="Language (e.g. dual audio, english)"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            <input
              type="text"
              value={prefGroups}
              onChange={(e) => setPrefGroups(e.target.value)}
              placeholder="Preferred groups (comma-separated, e.g. SubsPlease, Ember)"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white sm:col-span-2"
            />
            <label className="inline-flex items-center gap-2 px-2 text-xs text-slate-300">
              <input type="checkbox" checked={prefHdr} onChange={(e) => setPrefHdr(e.target.checked)} />
              Prefer HDR / 10-bit
            </label>
            <input
              type="text"
              value={blockedGroups}
              onChange={(e) => setBlockedGroups(e.target.value)}
              placeholder="Blocked release groups (comma-separated)"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white sm:col-span-3"
            />
          </div>
        </div>
      )}

      {/* Telegram & Email Notification Channels */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-sky-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Telegram Bot &amp; Email Relay Notifications
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="password"
              value={telegramToken}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder={settings.telegram_bot_token_configured ? `Telegram Bot Token (${settings.telegram_bot_token_hint})` : 'Telegram Bot Token'}
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            <input
              type="text"
              value={telegramChatId}
              onChange={(e) => setTelegramChatId(e.target.value)}
              placeholder="Telegram Chat ID"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            <input
              type="url"
              value={emailWebhookUrl}
              onChange={(e) => setEmailWebhookUrl(e.target.value)}
              placeholder={settings.email_webhook_url_configured ? 'Email Relay URL configured' : 'Email / SMTP Relay Webhook URL'}
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
            <input
              type="email"
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
              placeholder="Recipient Email Address"
              className="h-10 rounded-xl border border-white/10 bg-[#07090D] px-3 text-xs text-white"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={saveV6Settings}
            className="ac-press rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Save Emby, Release Prefs &amp; Extra Channels
          </button>
        </div>
      )}

      {/* Multi-Instance Servers Registry */}
      {isAdmin && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">
            Multi-Instance Server Registry ({instances.length})
          </h3>
          <p className="text-[11px] text-slate-400">
            Register additional Plex, Jellyfin, Emby, Sonarr (e.g. 4K instance), or Radarr servers with AES-256-GCM encrypted credentials.
          </p>
          {instances.length > 0 && (
            <div className="space-y-1.5">
              {instances.map((inst) => (
                <div
                  key={inst.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[#060711] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-violet-300">
                      {inst.service_type}
                    </span>{' '}
                    <strong className="text-white">{inst.name}</strong>
                    <span className="ml-2 text-slate-400">{inst.url}</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteIntegrationInstance(inst.id);
                      loadExtra();
                    }}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <select
              value={instType}
              onChange={(e) => setInstType(e.target.value as IntegrationInstanceItem['service_type'])}
              className="ac-select h-9 rounded-xl border border-white/10 bg-[#07090D] px-2.5 text-xs text-white"
            >
              <option value="sonarr">Sonarr</option>
              <option value="radarr">Radarr</option>
              <option value="plex">Plex</option>
              <option value="jellyfin">Jellyfin</option>
              <option value="emby">Emby</option>
            </select>
            <input
              type="text"
              value={instName}
              onChange={(e) => setInstName(e.target.value)}
              placeholder="Name (e.g. Sonarr 4K)"
              className="h-9 rounded-xl border border-white/10 bg-[#07090D] px-2.5 text-xs text-white"
            />
            <input
              type="url"
              value={instUrl}
              onChange={(e) => setInstUrl(e.target.value)}
              placeholder="Server URL"
              className="h-9 rounded-xl border border-white/10 bg-[#07090D] px-2.5 text-xs text-white"
            />
            <div className="flex gap-1.5">
              <input
                type="password"
                value={instSecret}
                onChange={(e) => setInstSecret(e.target.value)}
                placeholder="API Key / Token"
                className="h-9 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#07090D] px-2.5 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy || !instName.trim() || !instUrl.trim()}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.saveIntegrationInstance({
                      service_type: instType,
                      name: instName.trim(),
                      url: instUrl.trim(),
                      secret: instSecret.trim(),
                    });
                    setInstName('');
                    setInstUrl('');
                    setInstSecret('');
                    await loadExtra();
                    onStatusMessage({ ok: true, text: 'Server instance saved.' });
                  } catch (e) {
                    onStatusMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save instance' });
                  } finally {
                    setBusy(false);
                  }
                }}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-violet-600 px-3 text-xs font-bold text-white disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
