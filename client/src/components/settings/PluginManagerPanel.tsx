import React, { useEffect, useState, useCallback } from 'react';
import {
  Power,
  Trash2,
  Download,
  Terminal,
  AlertTriangle,
  Eye,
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.07] pb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">Plugins</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Sandboxed local extensions (SDK v{apiVersion}) with explicit permission grants
          </p>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {installed.length} installed
        </span>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            banner.ok
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-400/25 bg-rose-500/10 text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Installed Plugins */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-medium text-slate-400">Installed</h3>
        {installed.length === 0 ? (
          <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 text-xs text-slate-400">
            No plugins installed.{' '}
            {isAdmin ? 'Install an approved local plugin below.' : 'Administrators can manage plugins.'}
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0B0D1C]">
            {installed.map((p) => (
              <div key={p.plugin_id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          p.enabled
                            ? 'bg-emerald-400'
                            : p.status === 'error'
                            ? 'bg-rose-400'
                            : 'bg-slate-600'
                        }`}
                      />
                      <span className="text-sm font-medium text-white">{p.name}</span>
                      <span className="font-mono text-[11px] text-slate-500">v{p.version}</span>
                      <span className="text-[11px] text-slate-400">
                        · {p.enabled ? 'Active' : p.status}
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
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] ${
                              def?.risk === 'high'
                                ? 'bg-amber-500/15 text-amber-200'
                                : 'bg-white/[0.05] text-slate-300'
                            }`}
                          >
                            {perm}
                          </span>
                        );
                      })}
                    </div>
                    {p.last_error && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-300">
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
                        className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs font-medium text-slate-200 hover:bg-white/[0.12]"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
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
                          className={`ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg px-3 text-xs font-medium ${
                            p.enabled
                              ? 'bg-white/[0.06] text-slate-200 hover:bg-white/[0.12]'
                              : 'bg-white text-[#060711] hover:bg-slate-200'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" /> {p.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.getPluginLogs(p.plugin_id);
                            setSelectedLogs({ pluginId: p.plugin_id, logs: res.logs || [] });
                          }}
                          className="ac-press inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-white/[0.05] px-2.5 text-xs font-medium text-slate-300 hover:bg-white/[0.10]"
                        >
                          <Terminal className="h-3.5 w-3.5" /> Logs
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
                          className="ac-press rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={`Uninstall ${p.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isAdmin && p.manifest.configSchema && p.manifest.configSchema.length > 0 && (
                  <div className="grid gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
                    {p.manifest.configSchema.map((field) => (
                      <label key={field.key} className="space-y-1 text-xs">
                        <span className="text-slate-400">{field.label}</span>
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          defaultValue={String(p.config[field.key] ?? field.default ?? '')}
                          onBlur={async (e) => {
                            const val = field.type === 'number' ? Number(e.target.value) : e.target.value;
                            await api.configurePlugin(p.plugin_id, { config: { [field.key]: val } });
                            setBanner({ ok: true, text: `Saved ${field.label}.` });
                          }}
                          className="h-9 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white focus:border-violet-400/60 focus:outline-none"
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

      {widgetPreview && (
        <section className="space-y-2 rounded-xl border border-white/[0.09] bg-[#0B0D1C] p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Widget output · {widgetPreview.pluginId}</span>
            <button
              type="button"
              onClick={() => setWidgetPreview(null)}
              className="text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <pre className="max-h-48 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-[11px] text-slate-300">
            {JSON.stringify(widgetPreview.data, null, 2)}
          </pre>
        </section>
      )}

      {selectedLogs && (
        <section className="space-y-2 rounded-xl border border-white/[0.09] bg-[#0B0D1C] p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-white">Logs · {selectedLogs.pluginId}</span>
            <button
              type="button"
              onClick={() => setSelectedLogs(null)}
              className="text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="max-h-48 space-y-1 overflow-y-auto font-mono text-[11px]">
            {selectedLogs.logs.map((l) => (
              <div key={l.id} className="text-slate-300">
                <span className="text-slate-500">[{new Date(l.created_at).toLocaleTimeString()}]</span>{' '}
                <span className={l.level === 'error' ? 'text-rose-300' : 'text-slate-400'}>
                  {l.level}
                </span>{' '}
                {l.message}
              </div>
            ))}
            {selectedLogs.logs.length === 0 && <p className="text-slate-500">No log entries yet.</p>}
          </div>
        </section>
      )}

      {isAdmin && available.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-medium text-slate-400">Available local plugins</h3>
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0B0D1C]">
            {available.map((item) => (
              <div key={item.plugin_id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white">{item.manifest.name}</span>
                    <span
                      className={`text-[11px] ${
                        item.validation.compatible ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      · {item.validation.compatible ? 'Compatible' : 'Incompatible'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{item.manifest.description}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {(item.manifest.permissions || []).map((perm) => (
                      <span
                        key={perm}
                        className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-400"
                      >
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
                {item.installed ? (
                  <span className="text-xs text-slate-400">Installed</span>
                ) : (
                  <button
                    type="button"
                    disabled={!item.validation.valid || busyId === item.plugin_id}
                    onClick={async () => {
                      setBusyId(item.plugin_id);
                      setBanner(null);
                      try {
                        await api.installPlugin(item.plugin_id, item.manifest.permissions);
                        setBanner({ ok: true, text: `Installed ${item.manifest.name}. Enable it above to activate.` });
                        await load();
                      } catch (err) {
                        setBanner({ ok: false, text: err instanceof Error ? err.message : 'Install failed.' });
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" /> Install
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
