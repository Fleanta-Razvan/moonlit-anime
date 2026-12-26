import React, { useState, useEffect } from 'react';
import { m } from 'motion/react';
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
import type { AuthUser, DealbreakerSettings, DealbreakerDef } from '../types';
import { SheetModal } from './SheetModal';
import { IntegrationsPanel } from './IntegrationsPanel';
import { AnimatedToggle, SPRING_PILL } from '../motion/primitives';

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
  const [dealbreakerDefs, setDealbreakerDefs] = useState<DealbreakerDef[]>([]);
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
    api
      .getDealbreakers()
      .then((res) => {
        setDealbreakers(res.settings);
        setDealbreakerDefs(res.defs || []);
      })
      .catch(() => {});
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setBuildInfo({ version: h.version || '4.1.0', buildTime: h.buildTime || '' }))
      .catch(() => {});
    if (user.role === 'admin') {
      api
        .getUsers()
        .then((r) => {
          setUsers(r.users);
          setRegOpen(r.registrationOpen);
        })
        .catch(() => {});
    }
  }, [open, user.role]);

  async function toggleRule(key: keyof DealbreakerSettings) {
    if (!dealbreakers) return;
    const prev = dealbreakers;
    const optimistic = { ...dealbreakers, [key]: !dealbreakers[key] };
    setDealbreakers(optimistic);
    try {
      const updated = await api.updateDealbreakers({ [key]: !prev[key] });
      setDealbreakers(updated);
      onChanged();
    } catch (err) {
      setDealbreakers(prev);
      setDataMsg(err instanceof Error ? err.message : 'Failed to update rule');
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    try {
      await api.changePassword({ currentPassword: currPw, newPassword: newPw });
      setCurrPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: 'Password updated. Other active sessions were signed out.' });
    } catch (err) {
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to update password' });
    }
  }

  async function toggleReg() {
    const prev = regOpen;
    setRegOpen(!prev);
    try {
      const res = await api.updateAuthConfig({ registrationOpen: !prev });
      setRegOpen(res.registrationOpen);
    } catch (err) {
      setRegOpen(prev);
      setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not update registration setting' });
    }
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
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : 'Enrichment failed');
    } finally {
      setBusy(false);
    }
  }

  const initials = (user.display_name || user.username).slice(0, 2).toUpperCase();

  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Account & Settings" maxWidthClass="max-w-xl" panelClassName="h-[44rem] sm:h-[42rem]">
      {/* Profile Hero Header */}
      <div className="flex items-center justify-between px-5 pb-3 pt-3 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 text-sm font-extrabold text-white shadow-lg shadow-violet-500/25">
            {initials}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-extrabold text-white">{user.display_name}</h2>
              <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-300 ring-1 ring-inset ring-violet-400/30">
                {user.role}
              </span>
            </div>
            <p className="text-xs text-slate-400 tabular-nums">
              @{user.username}
              {buildInfo ? ` · v${buildInfo.version}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="ac-press flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Segmented Tab Control with layoutId shared highlight */}
      <div className="border-b border-white/[0.07] px-5 pb-3.5 sm:px-6">
        <div className="grid grid-cols-4 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.07]">
          {(
            [
              { id: 'rules' as const, label: 'Rules', icon: Sliders },
              { id: 'library' as const, label: 'Library', icon: Database },
              { id: 'integrations' as const, label: 'Plex/Arr', icon: Plug },
              { id: 'account' as const, label: 'Account', icon: UserCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`ac-press relative isolate flex min-h-[38px] items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-colors ${
                  active ? 'text-[#060711]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {active && (
                  <m.span
                    layoutId="account-tab-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 z-0 rounded-full bg-white"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div key={tab} className="pb-safe min-h-0 flex-1 overflow-y-auto p-5 [scrollbar-gutter:stable] sm:p-6">
        {tab === 'rules' && dealbreakers && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <Shield className="h-3.5 w-3.5 text-violet-400" />
              Genre-Aware Dealbreaker Engine
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Romance keeps its tuned rules while other genres apply their own dimensions. Toggle what matters to you.
            </p>

            {(dealbreakerDefs.length > 0
              ? dealbreakerDefs.map((def) => ({
                  key: def.key,
                  title: def.label,
                  description:
                    def.description +
                    (def.appliesTo ? ` (${def.appliesTo.join(', ').replace(/_/g, ' ')} only)` : ''),
                }))
              : [
                  { key: 'hide_no_dub' as const, title: 'Hard-hide no EN dub', description: 'Removes sub-only shows.' },
                  { key: 'penalize_slow_burn' as const, title: 'Slow-burn stalemates', description: 'Romance only.' },
                  { key: 'penalize_cringe' as const, title: 'High cringe / deadpan', description: 'Romance & comedy.' },
                  { key: 'penalize_no_milestones' as const, title: 'Missing milestones', description: 'Romance only.' },
                  { key: 'penalize_episodic_loop' as const, title: 'Repetitive episodic loops', description: 'All genres.' },
                ]
            ).map((row) => (
              <div
                key={row.key}
                className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white sm:text-[13px]">{row.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{row.description}</p>
                </div>
                <AnimatedToggle
                  checked={Boolean(dealbreakers[row.key])}
                  onChange={() => toggleRule(row.key)}
                  label={row.title}
                />
              </div>
            ))}
          </div>
        )}

        {tab === 'library' && (
          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Data, Metadata &amp; Exports
            </p>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTasteExport();
              }}
              className="ac-press flex w-full items-center justify-between rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4 text-left hover:bg-violet-500/15"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/20 text-violet-300">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Export Taste Profile &amp; Dataset</p>
                  <p className="text-xs text-slate-400">Markdown AI prompt, ML .jsonl, JSON &amp; CSV</p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-violet-300" />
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
                    {busy ? 'Enriching via AniList…' : 'Enrich Missing Metadata'}
                  </p>
                  <p className="text-xs text-slate-400">Fetch missing posters, tags, scores &amp; EN dub checks</p>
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

        {tab === 'integrations' && (
          <IntegrationsPanel isAdmin={user.role === 'admin'} onChanged={onChanged} />
        )}

        {tab === 'account' && (
          <div className="space-y-5">
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <KeyRound className="h-4 w-4 text-violet-400" />
                Change Password
              </div>
              <form onSubmit={handleChangePassword} className="space-y-2.5">
                <input
                  type="password"
                  required
                  value={currPw}
                  onChange={(e) => setCurrPw(e.target.value)}
                  placeholder="Current password"
                  className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3.5 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none sm:text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="New password (at least 6 characters)"
                  className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3.5 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none sm:text-xs"
                />
                <button
                  type="submit"
                  className="ac-press min-h-[44px] w-full rounded-full bg-violet-600 py-2.5 text-xs font-bold text-white hover:bg-violet-500"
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

            {user.role === 'admin' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <Users className="h-3.5 w-3.5 text-violet-400" />
                  Homelab Admin ({users.length} {users.length === 1 ? 'user' : 'users'})
                </div>

                <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5">
                  <div>
                    <p className="text-xs font-bold text-white">Allow new account registrations</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Turn OFF to lock down signups on your Homelab.
                    </p>
                  </div>
                  <AnimatedToggle
                    checked={regOpen}
                    onChange={toggleReg}
                    label="Allow new account registrations"
                  />
                </div>

                <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
                  {users.map((u) => (
                    <div key={u.id} className="flex items-center justify-between px-4 py-3 text-xs">
                      <div>
                        <p className="font-bold text-white">{u.display_name}</p>
                        <p className="text-[11px] text-slate-400">@{u.username}</p>
                      </div>
                      <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold uppercase text-violet-300">
                        {u.role}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={onLogout}
                className="ac-press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-rose-500/15 text-xs font-bold text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/25"
              >
                <LogOut className="h-4 w-4" />
                Sign Out of @{user.username}
              </button>
              {buildInfo && (
                <p className="text-center font-mono text-[11px] text-slate-500 tabular-nums">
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
    </SheetModal>
  );
}
