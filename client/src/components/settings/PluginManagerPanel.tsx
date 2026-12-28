import React, { useEffect, useState, useCallback } from 'react';
import {
  Puzzle,
  ShieldCheck,
  Power,
  Trash2,
  Download,
  Terminal,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../../api';
import type {
  DiscoveredPluginItem,
  InstalledPluginItem,
  PluginLogItem,
  PluginPermissionDef,
} from '../../types';

export function PluginManagerPanel() {
  const [apiVersion, setApiVersion] = useState('6.0.0');
  const [isAdmin, setIsAdmin] = useState(false);
  const [installed, setInstalled] = useState<InstalledPluginItem[]>([]);
  const [available, setAvailable] = useState<DiscoveredPluginItem[]>([]);
  const [permissions, setPermissions] = useState<PluginPermissionDef[]>([]);
  const [selectedLogs, setSelectedLogs] = useState<{ pluginId: string; logs: PluginLogItem[] } | null>(null);
  const [widgetPreview, setWidgetPreview] = useState<{ pluginId: string; data: Record<string, unknown> } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getPlugins();
      setApiVersion(res.apiVersion);
      setIsAdmin(res.isAdmin);
      setInstalled(res.installed || []);
      setAvailable(res.available || []);
      setPermissions(res.permissions || []);
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not load plugins.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const permLookup = new Map(permissions.map((p) => [p.id, p]));

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Puzzle className="h-5 w-5 text-violet-400" />
            <div>
              <h2 className="text-base font-bold text-white">Controlled Plugin Architecture</h2>
              <p className="text-xs text-slate-400">
                Least-privilege scoped SDK (v{apiVersion}) · Admin-approved lifecycle · Zero direct DB or secret access
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" /> Sandboxed SDK
          </span>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-3.5 py-2 text-xs ${
            banner.ok
              ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Installed Plugins */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Installed Plugins ({installed.length})
        </h3>
        {installed.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/[0.1] p-4 text-xs text-slate-400">
            No plugins installed yet. {isAdmin ? 'Install a local verified plugin below to get started.' : 'Administrators can install approved local plugins.'}
          </p>
        ) : (
          <div className="space-y-3">
            {installed.map((p) => (
              <div key={p.plugin_id} className="space-y-3 rounded-2xl border border-white/[0.09] bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{p.name}</span>
                      <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        v{p.version}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.enabled
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : p.status === 'error'
                            ? 'bg-rose-500/20 text-rose-200'
                            : 'bg-slate-500/20 text-slate-300'
                        }`}
                      >
                        {p.enabled ? 'Active' : p.status}
                      </span>
                    </div>
                    {p.manifest.description && (
                      <p className="mt-1 text-xs text-slate-400">{p.manifest.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {p.granted_permissions.map((perm) => {
                        const def = permLookup.get(perm);
                        return (
                          <span
                            key={perm}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              def?.risk === 'high'
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-violet-500/15 text-violet-200'
                            }`}
                          >
                            {perm}
                          </span>
                        );
                      })}
                    </div>
                    {p.last_error && (
                      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-300">
                        <AlertTriangle className="h-3.5 w-3.5" /> {p.last_error}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.enabled && (p.manifest.extensionPoints || []).includes('dashboard_widget') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const w = await api.getPluginWidget(p.plugin_id);
                            if (w.supported && w.data) setWidgetPreview({ pluginId: p.plugin_id, data: w.data });
                          } catch (err) {
                            setBanner({ ok: false, text: err instanceof Error ? err.message : 'Widget error.' });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-3 py-1.5 text-[11px] font-bold text-violet-100 hover:bg-violet-500/35"
                      >
                        <Sparkles className="h-3 w-3" /> Preview Widget
                      </button>
                    )}
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === p.plugin_id}
                          onClick={async () => {
                            setBusyId(p.plugin_id);
                            try {
                              if (p.enabled) await api.disablePlugin(p.plugin_id);
                              else await api.enablePlugin(p.plugin_id);
                              await load();
                            } catch (err) {
                              setBanner({ ok: false, text: err instanceof Error ? err.message : 'Action failed.' });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold ${
                            p.enabled
                              ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                              : 'bg-emerald-500/25 text-emerald-100 hover:bg-emerald-500/35'
                          }`}
                        >
                          <Power className="h-3 w-3" /> {p.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.getPluginLogs(p.plugin_id);
                            setSelectedLogs({ pluginId: p.plugin_id, logs: res.logs || [] });
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.12]"
                        >
                          <Terminal className="h-3 w-3" /> Logs
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.plugin_id}
                          onClick={async () => {
                            setBusyId(p.plugin_id);
                            try {
                              await api.uninstallPlugin(p.plugin_id);
                              setBanner({ ok: true, text: `Uninstalled ${p.name}.` });
                              await load();
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="rounded-full bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                          aria-label={`Uninstall ${p.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Typed Config Schema Form (Admin) */}
                {isAdmin && p.manifest.configSchema && p.manifest.configSchema.length > 0 && (
                  <div className="grid gap-2 border-t border-white/[0.07] pt-3 sm:grid-cols-2">
                    {p.manifest.configSchema.map((field) => (
                      <label key={field.key} className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-300">{field.label}</span>
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          defaultValue={String(p.config[field.key] ?? field.default ?? '')}
                          onBlur={async (e) => {
                            const val = field.type === 'number' ? Number(e.target.value) : e.target.value;
                            await api.configurePlugin(p.plugin_id, { config: { [field.key]: val } });
                            setBanner({ ok: true, text: `Saved ${field.label} for ${p.name}.` });
                          }}
                          className="w-full rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Widget Output Preview */}
      {widgetPreview && (
        <section className="rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-violet-100">
              Widget Output — {widgetPreview.pluginId}
            </span>
            <button
              type="button"
              onClick={() => setWidgetPreview(null)}
              className="text-xs text-slate-300 hover:text-white"
            >
              Close
            </button>
          </div>
          <pre className="max-h-48 overflow-auto rounded-xl bg-black/40 p-3 text-[11px] text-slate-200">
            {JSON.stringify(widgetPreview.data, null, 2)}
          </pre>
        </section>
      )}

      {/* Plugin Audit Logs */}
      {selectedLogs && (
        <section className="rounded-2xl border border-white/[0.09] bg-black/40 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">Plugin Logs — {selectedLogs.pluginId}</span>
            <button
              type="button"
              onClick={() => setSelectedLogs(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="max-h-48 space-y-1 overflow-y-auto font-mono text-[11px]">
            {selectedLogs.logs.map((l) => (
              <div key={l.id} className="text-slate-300">
                <span className="text-slate-500">[{new Date(l.created_at).toLocaleTimeString()}]</span>{' '}
                <span className={l.level === 'error' ? 'text-rose-300' : 'text-emerald-300'}>
                  {l.level.toUpperCase()}
                </span>{' '}
                {l.message}
              </div>
            ))}
            {selectedLogs.logs.length === 0 && <p className="text-slate-500">No log entries recorded yet.</p>}
          </div>
        </section>
      )}

      {/* Discovered Local Plugins (Admin Install) */}
      {isAdmin && (
        <section className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Available Local Plugins ({available.length})
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {available.map((item) => (
              <div
                key={item.plugin_id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{item.manifest.name}</span>
                    {item.validation.compatible ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                        <CheckCircle2 className="h-3 w-3" /> Compatible
                      </span>
                    ) : (
                      <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                        Incompatible
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">{item.manifest.description}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(item.manifest.permissions || []).map((perm) => (
                      <span
                        key={perm}
                        className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300"
                      >
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  {item.installed ? (
                    <span className="text-xs font-semibold text-emerald-300">Already installed</span>
                  ) : (
                    <button
                      type="button"
                      disabled={!item.validation.valid || busyId === item.plugin_id}
                      onClick={async () => {
                        setBusyId(item.plugin_id);
                        setBanner(null);
                        try {
                          await api.installPlugin(item.plugin_id, item.manifest.permissions);
                          setBanner({ ok: true, text: `Installed ${item.manifest.name}. Click Enable to activate.` });
                          await load();
                        } catch (err) {
                          setBanner({ ok: false, text: err instanceof Error ? err.message : 'Install failed.' });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-40"
                    >
                      <Download className="h-3.5 w-3.5" /> Install Plugin
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
