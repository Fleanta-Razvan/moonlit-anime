import React, { useState, useEffect } from 'react';
import {
  X,
  Shield,
  KeyRound,
  LogOut,
  Upload,
  Download,
  RefreshCw,
  Users,
  CheckCircle2,
  Sliders,
  Database,
  UserCheck,
  ChevronRight,
  Plug,
} from 'lucide-react';
import { api } from '../api';
import type { AuthUser, DealbreakerSettings } from '../types';
import { IntegrationsPanel } from './IntegrationsPanel';

type SettingsTab = 'rules' | 'library' | 'integrations' | 'account';

interface Props {
  open: boolean;
  user: AuthUser;
  onClose: () => void;
  onLogout: () => void;
  onChanged: () => void;
  onOpenTasteExport: () => void;
}

export function AccountModal({ open, user, onClose, onLogout, onChanged, onOpenTasteExport }: Props) {
  const [tab, setTab] = useState<SettingsTab>('rules');
  const [dealbreakers, setDealbreakers] = useState<DealbreakerSettings | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [regOpen, setRegOpen] = useState(true);

  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dataMsg, setDataMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [buildInfo, setBuildInfo] = useState<{ version: string; buildTime: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    api.getDealbreakers().then(setDealbreakers);
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setBuildInfo({ version: h.version || '2.3.0', buildTime: h.buildTime || '' }))
      .catch(() => {});
    if (user.role === 'admin') {
      api.getUsers().then((r) => {
        setUsers(r.users);
        setRegOpen(r.registrationOpen);
      });
    }
  }, [open, user.role]);

  if (!open) return null;

  async function toggleRule(key: keyof DealbreakerSettings) {
    if (!dealbreakers) return;
    const updated = await api.updateDealbreakers({ [key]: !dealbreakers[key] });
    setDealbreakers(updated);
    onChanged();
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    try {
      await api.changePassword({ currentPassword: currPw, newPassword: newPw });
      setCurrPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: 'Password updated successfully.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to update password' });
    }
  }

  async function toggleReg() {
    const res = await api.updateAuthConfig({ registrationOpen: !regOpen });
    setRegOpen(res.registrationOpen);
  }

  async function handleCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setDataMsg(null);
    try {
      const res = await api.importCsvFile(file);
      const s = res.summary as Record<string, number>;
      setDataMsg(`Imported ${s.animeImported} new anime (${s.nonAnimeExcluded} non-anime skipped).`);
      onChanged();
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleEnrich() {
    setBusy(true);
    setDataMsg(null);
    try {
      const res = await api.enrichLibrary();
      setDataMsg(`Enriched ${res.enriched} anime via AniList (${res.remaining} remaining).`);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const initials = (user.display_name || user.username).slice(0, 2).toUpperCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account & Settings"
      className="ac-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h flex w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] border-t border-white/15 bg-[#0D111A] shadow-2xl sm:max-h-[88vh] sm:rounded-3xl sm:border sm:border-white/10"
      >
        {/* Grab Handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* Profile Hero Header */}
        <div className="flex items-center justify-between px-5 pb-3 pt-3 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/25">
              {initials}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">{user.display_name}</h2>
                <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-300 ring-1 ring-inset ring-indigo-500/30">
                  {user.role}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                @{user.username}
                {buildInfo ? ` · v${buildInfo.version}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tab Control */}
        <div className="border-b border-white/[0.07] px-5 pb-3.5 sm:px-6">
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.07]">
            {[
              { id: 'rules' as const, label: 'Rules', icon: Sliders },
              { id: 'library' as const, label: 'Library', icon: Database },
              { id: 'integrations' as const, label: 'Plex/Arr', icon: Plug },
              { id: 'account' as const, label: 'Account', icon: UserCheck },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`ac-press flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                    active ? 'bg-white text-[#07090D] shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Content */}
        <div className="pb-safe flex-1 overflow-y-auto p-5 sm:p-6">
          {/* TAB 1: DEALBREAKER RULES */}
          {tab === 'rules' && dealbreakers && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Shield className="h-3.5 w-3.5 text-indigo-400" />
                Automatic Dealbreaker Engine
              </div>

              <IosSwitchRow
                title="Hard-hide anime with no English dub"
                description="Automatically removes sub-only shows from Discover & main Watchlist."
                checked={dealbreakers.hide_no_dub}
                onChange={() => toggleRule('hide_no_dub')}
              />
              <IosSwitchRow
                title="Penalize slow-burn stalemates"
                description="Heavy penalty + warning badge when mutual feelings drag 24+ episodes."
                checked={dealbreakers.penalize_slow_burn}
                onChange={() => toggleRule('penalize_slow_burn')}
              />
              <IosSwitchRow
                title="Penalize high cringe & deadpan comedy"
                description="Flags overthinking or expressionless comedy (e.g. Aharen-san)."
                checked={dealbreakers.penalize_cringe}
                onChange={() => toggleRule('penalize_cringe')}
              />
              <IosSwitchRow
                title="Penalize missing romantic milestones"
                description="Flags ambiguous romance lacking confessions or kisses (e.g. Irina)."
                checked={dealbreakers.penalize_no_milestones}
                onChange={() => toggleRule('penalize_no_milestones')}
              />
              <IosSwitchRow
                title="Penalize repetitive episodic loops"
                description="Moderate penalty for problem-of-the-week pacing formulas."
                checked={dealbreakers.penalize_episodic_loop}
                onChange={() => toggleRule('penalize_episodic_loop')}
              />
            </div>
          )}

          {/* TAB 2: LIBRARY & EXPORT */}
          {tab === 'library' && (
            <div className="space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Data, Metadata & Exports
              </p>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTasteExport();
                }}
                className="ac-press flex w-full items-center justify-between rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-left hover:bg-indigo-500/15"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                    <Download className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Export Taste Profile & Dataset</p>
                    <p className="text-xs text-slate-400">Markdown AI prompt, ML .jsonl, JSON & CSV</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-indigo-300" />
              </button>

              <label className="ac-press flex w-full cursor-pointer items-center justify-between rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 hover:bg-white/[0.06]">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-slate-200">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Import Sequel CSV</p>
                    <p className="text-xs text-slate-400">Merges new shows while preserving your Tier List</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-500" />
                <input type="file" accept=".csv" className="hidden" onChange={handleCsv} disabled={busy} />
              </label>

              <button
                type="button"
                disabled={busy}
                onClick={handleEnrich}
                className="ac-press flex w-full items-center justify-between rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left hover:bg-white/[0.06] disabled:opacity-50"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-emerald-300">
                    <RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">
                      {busy ? 'Enriching via AniList...' : 'Enrich Missing Metadata'}
                    </p>
                    <p className="text-xs text-slate-400">Fetch missing posters, tags, scores & EN dub checks</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-500" />
              </button>

              {dataMsg && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-200">
                  {dataMsg}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: INTEGRATIONS (PLEX / SONARR / RADARR / ALERTS) */}
          {tab === 'integrations' && (
            <IntegrationsPanel isAdmin={user.role === 'admin'} onChanged={onChanged} />
          )}

          {/* TAB 4: ACCOUNT & HOMELAB ADMIN */}
          {tab === 'account' && (
            <div className="space-y-5">
              {/* Change Password Card */}
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <KeyRound className="h-4 w-4 text-indigo-400" />
                  Change Password
                </div>
                <form onSubmit={handleChangePassword} className="space-y-2.5">
                  <input
                    type="password"
                    required
                    value={currPw}
                    onChange={(e) => setCurrPw(e.target.value)}
                    placeholder="Current password"
                    className="w-full rounded-xl border border-white/10 bg-[#07090D] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none sm:text-xs"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="New password (at least 6 characters)"
                    className="w-full rounded-xl border border-white/10 bg-[#07090D] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none sm:text-xs"
                  />
                  <button
                    type="submit"
                    className="ac-press w-full rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white hover:bg-indigo-500"
                  >
                    Update Password
                  </button>
                </form>
                {pwMsg && (
                  <p
                    className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                      pwMsg.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {pwMsg.ok && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {pwMsg.text}
                  </p>
                )}
              </div>

              {/* Homelab Admin Section */}
              {user.role === 'admin' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Users className="h-3.5 w-3.5 text-indigo-400" />
                    Homelab Admin ({users.length} {users.length === 1 ? 'user' : 'users'})
                  </div>

                  <IosSwitchRow
                    title="Allow new account registrations"
                    description="Turn OFF to lock down signups on your Homelab."
                    checked={regOpen}
                    onChange={toggleReg}
                  />

                  <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02] divide-y divide-white/[0.06]">
                    {users.map((u) => (
                      <div key={u.id} className="flex items-center justify-between px-4 py-3 text-xs">
                        <div>
                          <p className="font-bold text-white">{u.display_name}</p>
                          <p className="text-[11px] text-slate-400">@{u.username}</p>
                        </div>
                        <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold uppercase text-indigo-300">
                          {u.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sign Out & Version */}
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={onLogout}
                  className="ac-press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-rose-500/15 text-xs font-bold text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/25"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out of @{user.username}
                </button>
                {buildInfo && (
                  <p className="text-center font-mono text-[11px] text-slate-500">
                    Moonlit Anime v{buildInfo.version}
                    {buildInfo.buildTime && buildInfo.buildTime !== 'unknown'
                      ? ` · Built ${new Date(buildInfo.buildTime).toLocaleDateString()}`
                      : ''}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function IosSwitchRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="ac-press flex w-full items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5 text-left transition hover:bg-white/[0.06]"
    >
      <div className="min-w-0">
        <p className="text-xs font-bold text-white sm:text-[13px]">{title}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{description}</p>
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? 'bg-indigo-500' : 'bg-white/15'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}
