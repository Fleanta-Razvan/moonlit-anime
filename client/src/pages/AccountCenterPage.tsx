import React, { useEffect, useState } from 'react';
import {
  User,
  Settings,
  Palette,
  Lock,
  Shield,
  Sliders,
  Bell,
  Plug,
  BrainCircuit,
  Database,
  KeyRound,
  Camera,
  Trash2,
  LogOut,
  Users,
  Laptop,
  ArrowLeft,
  Puzzle,
  Sparkles,
  Upload,
  BookOpen,
} from 'lucide-react';
import { api } from '../api';
import type { AuthUser, DealbreakerSettings, DealbreakerDef, ScoredAnime, UserSessionInfo } from '../types';
import { IntegrationsPanel } from '../components/IntegrationsPanel';
import { RatingTemplatesPanel } from '../components/settings/RatingTemplatesPanel';
import { DataManagementPanel } from '../components/settings/DataManagementPanel';
import { AiTastePanel } from '../components/settings/AiTastePanel';
import { PluginManagerPanel } from '../components/settings/PluginManagerPanel';
import { ProfileStudioPanel } from '../components/ProfileStudioPanel';
import { MoonlitSelect } from '../components/MoonlitSelect';
import {
  UserAvatar,
  SettingsPageHeader,
  SettingsSection,
  SettingsField,
  SettingsBanner,
  SettingsToggleRow,
  SettingsSaveButton,
  INPUT_CLS,
  SELECT_CLS,
  TEXTAREA_CLS,
} from '../components/settings/SettingsPrimitives';

export type AccountSectionId =
  | 'general'
  | 'profile'
  | 'appearance'
  | 'privacy'
  | 'anime_prefs'
  | 'ratings'
  | 'notifications'
  | 'integrations'
  | 'ai'
  | 'plugins'
  | 'data'
  | 'security';

const NAV_ITEMS: { id: AccountSectionId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'anime_prefs', label: 'Anime Preferences', icon: Shield },
  { id: 'ratings', label: 'Ratings', icon: Sliders },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'ai', label: 'AI & Recommendations', icon: BrainCircuit },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'data', label: 'Data Management', icon: Database },
  { id: 'security', label: 'Account Security', icon: KeyRound },
];

interface Props {
  user: AuthUser;
  libraryItems: ScoredAnime[];
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onChanged: () => void;
  onOpenTasteExport: () => void;
  onRestartOnboarding?: () => void;
  onOpenTutorial?: () => void;
  onOpenMigrationWizard?: () => void;
  onBack: () => void;
}

export function AccountCenterPage({
  user,
  libraryItems,
  onUserUpdated,
  onLogout,
  onChanged,
  onOpenTasteExport,
  onRestartOnboarding,
  onOpenTutorial,
  onOpenMigrationWizard,
  onBack,
}: Props) {
  const [section, setSection] = useState<AccountSectionId>('profile');
  const [profile, setProfile] = useState<AuthUser>(user);
  const [stats, setStats] = useState({ total: 0, completed: 0, watching: 0, episodes_watched: 0, total_rewatches: 0 });
  const [dealbreakers, setDealbreakers] = useState<DealbreakerSettings | null>(null);
  const [dealbreakerDefs, setDealbreakerDefs] = useState<DealbreakerDef[]>([]);
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [regOpen, setRegOpen] = useState(true);
  const [buildInfo, setBuildInfo] = useState<{ version: string; dialect: string } | null>(null);

  // Editable fields
  const [displayName, setDisplayName] = useState(user.display_name || '');
  const [username, setUsername] = useState(user.username || '');
  const [bio, setBio] = useState(user.bio || '');
  const [language, setLanguage] = useState(user.language || 'en');
  const [timezone, setTimezone] = useState(user.timezone || 'UTC');
  const [profileTheme, setProfileTheme] = useState(user.profile_theme || 'midnight');
  const [accentColor, setAccentColor] = useState(user.accent_color || 'violet');
  const [displayPrefs, setDisplayPrefs] = useState<Record<string, any>>(user.display_prefs || {});
  const [privacyPrefs, setPrivacyPrefs] = useState<Record<string, any>>(user.privacy_prefs || {});
  const [notifPrefs, setNotifPrefs] = useState<Record<string, any>>(user.notification_prefs || {});

  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [deletePw, setDeletePw] = useState('');
  const [deletingAcct, setDeletingAcct] = useState(false);
  const [rotatingKeys, setRotatingKeys] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setBanner(null);
  }, [section]);

  useEffect(() => {
    api
      .getProfile()
      .then((res) => {
        setProfile(res.profile);
        setStats(res.stats);
        setDisplayName(res.profile.display_name || '');
        setUsername(res.profile.username || '');
        setBio(res.profile.bio || '');
        setLanguage(res.profile.language || 'en');
        setTimezone(res.profile.timezone || 'UTC');
        setProfileTheme(res.profile.profile_theme || 'midnight');
        setAccentColor(res.profile.accent_color || 'violet');
        setDisplayPrefs(res.profile.display_prefs || {});
        setPrivacyPrefs(res.profile.privacy_prefs || {});
        setNotifPrefs(res.profile.notification_prefs || {});
      })
      .catch(() => {});

    api
      .getDealbreakers()
      .then((r) => {
        setDealbreakers(r.settings);
        setDealbreakerDefs(r.defs || []);
      })
      .catch(() => {});

    api.getSessions().then((r) => setSessions(r.sessions || [])).catch(() => {});
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setBuildInfo({ version: h.version || '5.0.0', dialect: h.dialect || 'sqlite' }))
      .catch(() => {});

    if (user.role === 'admin') {
      api
        .getUsers()
        .then((r) => {
          setUsers(r.users || []);
          setRegOpen(r.registrationOpen);
        })
        .catch(() => {});
    }
  }, [user.role]);

  async function saveProfileFields(patch: Partial<AuthUser>, successMsg: string) {
    setSaving(true);
    setBanner(null);
    try {
      const res = await api.updateProfile(patch);
      setProfile(res.profile);
      onUserUpdated(res.profile);
      setBanner({ ok: true, text: successMsg });
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : 'Failed to save changes' });
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setBanner({ ok: false, text: 'Profile image must be 2 MB or smaller.' });
      e.target.value = '';
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      const res = await api.uploadAvatar(file);
      setProfile(res.profile);
      onUserUpdated(res.profile);
      setBanner({ ok: true, text: 'Profile picture updated.' });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Avatar upload failed' });
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  }

  async function handleAvatarDelete() {
    setSaving(true);
    setBanner(null);
    try {
      const res = await api.deleteAvatar();
      setProfile(res.profile);
      onUserUpdated(res.profile);
      setBanner({ ok: true, text: 'Profile picture removed.' });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not remove avatar' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleRule(key: keyof DealbreakerSettings) {
    if (!dealbreakers) return;
    const prev = dealbreakers;
    setDealbreakers({ ...dealbreakers, [key]: !dealbreakers[key] });
    try {
      const updated = await api.updateDealbreakers({ [key]: !prev[key] });
      setDealbreakers(updated);
      onChanged();
    } catch (err) {
      setDealbreakers(prev);
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not update preference' });
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      await api.changePassword({ currentPassword: currPw, newPassword: newPw });
      setCurrPw('');
      setNewPw('');
      setSessions((await api.getSessions()).sessions || []);
      setBanner({ ok: true, text: 'Password updated and other sessions were signed out.' });
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Password update failed' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      {/* Top Breadcrumb Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12] hover:text-white"
            aria-label="Back to app"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-300">Account Center</p>
            <h1 className="truncate font-display text-xl font-extrabold text-white sm:text-2xl">
              {profile.display_name} <span className="text-sm font-normal text-slate-400">@{profile.username}</span>
            </h1>
          </div>
        </div>

        {/* Mobile Section Switcher */}
        <div data-tour="account-nav" className="w-full md:hidden">
          <MoonlitSelect
            value={section}
            onChange={(v) => setSection(v as AccountSectionId)}
            ariaLabel="Account Center section"
            options={NAV_ITEMS.map((item) => ({ value: item.id, label: item.label }))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[240px_1fr]">
        {/* Standardized Sidebar (Desktop) */}
        <aside className="hidden md:block">
          <div className="sticky top-24 space-y-4">
            <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#0B0E1E]/90 p-3.5">
              <UserAvatar user={profile} size="md" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">{profile.display_name}</p>
                <p className="truncate text-[11px] text-slate-400">
                  @{profile.username} · {profile.role}
                </p>
              </div>
            </div>

            <nav aria-label="Account settings navigation" data-tour="account-nav" className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`ac-press flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3.5 text-left text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-violet-500/20 text-white ring-1 ring-inset ring-violet-400/35'
                        : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-violet-300' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Active Settings Content */}
        <div className="min-w-0 space-y-6">
          {section === 'general' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="General Preferences"
                description="Regional formatting, language, timezone, and Moonlit Anime runtime details."
                actions={
                  <SettingsSaveButton
                    saving={saving}
                    onClick={() => saveProfileFields({ language, timezone }, 'General settings saved.')}
                  />
                }
              />
              <SettingsBanner status={banner} />
              <SettingsSection title="Language & Time Zone" icon={Settings}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SettingsField label="Interface Language">
                    <MoonlitSelect
                      value={language}
                      onChange={setLanguage}
                      ariaLabel="Interface language"
                      options={[
                        { value: 'en', label: 'English' },
                        { value: 'ja', label: 'Japanese (Romaji Titles Preferred)' },
                        { value: 'de', label: 'Deutsch' },
                        { value: 'fr', label: 'Français' },
                        { value: 'es', label: 'Español' },
                        { value: 'ro', label: 'Română' },
                      ]}
                    />
                  </SettingsField>
                  <SettingsField label="Time Zone" hint="Used for episode airing schedules and sync timestamps.">
                    <MoonlitSelect
                      value={timezone}
                      onChange={setTimezone}
                      ariaLabel="Time zone"
                      searchable
                      options={[
                        'UTC',
                        'Europe/Bucharest',
                        'Europe/London',
                        'Europe/Berlin',
                        'America/New_York',
                        'America/Los_Angeles',
                        'Asia/Tokyo',
                      ].map((tz) => ({ value: tz, label: tz }))}
                    />
                  </SettingsField>
                </div>
              </SettingsSection>
              <SettingsSection title="Platform Runtime" description="Database engine and version details.">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded-xl bg-[#060711] p-3">
                    <p className="text-[10px] text-slate-500 uppercase">Version</p>
                    <p className="mt-1 font-mono font-bold text-white">v{buildInfo?.version || '5.0.0'}</p>
                  </div>
                  <div className="rounded-xl bg-[#060711] p-3">
                    <p className="text-[10px] text-slate-500 uppercase">Database</p>
                    <p className="mt-1 font-mono font-bold text-emerald-300 uppercase">{buildInfo?.dialect || 'sqlite'}</p>
                  </div>
                  <div className="rounded-xl bg-[#060711] p-3">
                    <p className="text-[10px] text-slate-500 uppercase">Library Size</p>
                    <p className="mt-1 font-bold text-white tabular-nums">{stats.total} anime</p>
                  </div>
                  <div className="rounded-xl bg-[#060711] p-3">
                    <p className="text-[10px] text-slate-500 uppercase">Rewatches</p>
                    <p className="mt-1 font-bold text-violet-300 tabular-nums">{stats.total_rewatches}</p>
                  </div>
                </div>
              </SettingsSection>
              {(onOpenTutorial || onRestartOnboarding) && (
                <SettingsSection
                  title="Guided Walkthrough & Setup"
                  description="Replay the interactive feature tutorial covering all Moonlit Anime features or recalibrate your taste onboarding."
                  icon={BookOpen}
                >
                  <div className="flex flex-wrap gap-2.5">
                    {onOpenTutorial && (
                      <button
                        type="button"
                        onClick={onOpenTutorial}
                        className="ac-press inline-flex min-h-[40px] items-center gap-2 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg hover:bg-violet-500"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Launch Feature Tutorial
                      </button>
                    )}
                    {onRestartOnboarding && (
                      <button
                        type="button"
                        onClick={onRestartOnboarding}
                        className="ac-press inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white/[0.07] px-5 text-xs font-semibold text-slate-200 ring-1 ring-inset ring-white/[0.12] hover:bg-white/[0.13] hover:text-white"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                        Restart Taste Onboarding
                      </button>
                    )}
                  </div>
                </SettingsSection>
              )}
            </div>
          )}

          {section === 'profile' && (
            <ProfileStudioPanel
              user={profile}
              libraryItems={libraryItems}
              onUserUpdated={(updated) => {
                setProfile(updated);
                onUserUpdated(updated);
              }}
            />
          )}

          {section === 'appearance' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Appearance Studio"
                description="Live-preview themes, accent hues, glass blur, corner roundness, motion, and watchlist overlays — then save to sync across devices."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const defaultPrefs = {
                          ...displayPrefs,
                          glass_intensity: 'balanced',
                          corner_style: 'soft',
                          card_density: 'comfortable',
                          ambient_glow: true,
                          reduce_motion: false,
                          show_match_badges: true,
                          show_live_downloads: true,
                          show_live_plex: true,
                        };
                        setProfileTheme('midnight');
                        setAccentColor('violet');
                        setDisplayPrefs(defaultPrefs);
                        document.documentElement.dataset.theme = 'midnight';
                        document.documentElement.dataset.accent = 'violet';
                        document.documentElement.dataset.glass = 'balanced';
                        document.documentElement.dataset.corners = 'soft';
                        document.documentElement.dataset.density = 'comfortable';
                        document.documentElement.dataset.ambient = 'on';
                        document.documentElement.dataset.motion = 'normal';
                        document.documentElement.dataset.matchBadges = 'on';
                      }}
                      className="ac-press inline-flex min-h-[40px] items-center rounded-full bg-white/[0.06] px-4 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12] hover:text-white"
                    >
                      Reset Defaults
                    </button>
                    <SettingsSaveButton
                      saving={saving}
                      onClick={() =>
                        saveProfileFields(
                          { profile_theme: profileTheme, accent_color: accentColor, display_prefs: displayPrefs },
                          'Appearance settings saved.'
                        )
                      }
                    />
                  </div>
                }
              />
              <SettingsBanner status={banner} />

              <SettingsSection
                title="Surface Theme"
                description="Click any theme to preview it live right away."
                icon={Palette}
              >
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      { id: 'midnight', label: 'Midnight Cinema', desc: 'Deep twilight navy', bg: '#070812', card: '#11162B', ring: '#8B5CF6' },
                      { id: 'obsidian', label: 'Obsidian OLED', desc: 'True pure black', bg: '#020205', card: '#0C0D16', ring: '#A78BFA' },
                      { id: 'aurora', label: 'Aurora Indigo', desc: 'Deep ocean teal', bg: '#04131A', card: '#0B222E', ring: '#38BDF8' },
                      { id: 'slate', label: 'Soft Slate', desc: 'Calm graphite blue', bg: '#0F141E', card: '#192234', ring: '#94A3B8' },
                      { id: 'sakura', label: 'Sakura Dusk', desc: 'Plum night blossom', bg: '#130916', card: '#24122B', ring: '#F472B6' },
                      { id: 'light', label: 'Daylight Crisp', desc: 'Clean bright mode', bg: '#F4F6FC', card: '#FFFFFF', ring: '#7C3AED' },
                    ] as const
                  ).map((th) => {
                    const active = profileTheme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => {
                          setProfileTheme(th.id);
                          document.documentElement.dataset.theme = th.id;
                        }}
                        className={`ac-press flex flex-col gap-2 rounded-2xl border p-3 text-left transition-all ${
                          active
                            ? 'border-violet-400 bg-violet-500/[0.12] ring-2 ring-violet-400/30'
                            : 'border-white/[0.09] bg-white/[0.02] hover:border-white/25'
                        }`}
                      >
                        <div
                          className="flex h-11 w-full items-end gap-1.5 rounded-xl border border-white/10 p-2"
                          style={{ backgroundColor: th.bg }}
                        >
                          <span className="h-4 flex-1 rounded-md" style={{ backgroundColor: th.card }} />
                          <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: th.ring }} />
                        </div>
                        <div>
                          <div className="text-xs font-bold text-white">{th.label}</div>
                          <div className="text-[10px] text-slate-400">{th.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </SettingsSection>

              <SettingsSection
                title="Accent Highlight"
                description="Applies dynamically across active pills, progress bars, highlights, and focus rings."
                icon={Sparkles}
              >
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'violet', label: 'Moonlit Violet', dot: 'bg-violet-500' },
                      { id: 'indigo', label: 'Deep Indigo', dot: 'bg-indigo-500' },
                      { id: 'sky', label: 'Sky Cyan', dot: 'bg-sky-400' },
                      { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-400' },
                      { id: 'rose', label: 'Sakura Rose', dot: 'bg-rose-400' },
                      { id: 'crimson', label: 'Crimson', dot: 'bg-red-500' },
                      { id: 'amber', label: 'Warm Amber', dot: 'bg-amber-400' },
                    ] as const
                  ).map((ac) => {
                    const active = accentColor === ac.id;
                    return (
                      <button
                        key={ac.id}
                        type="button"
                        onClick={() => {
                          setAccentColor(ac.id);
                          document.documentElement.dataset.accent = ac.id;
                        }}
                        className={`ac-press inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 text-xs font-bold ring-1 ring-inset transition-colors ${
                          active
                            ? 'bg-white text-[#060711] ring-white shadow-sm'
                            : 'bg-white/[0.05] text-slate-200 ring-white/[0.10] hover:bg-white/[0.11]'
                        }`}
                      >
                        <span className={`h-3 w-3 rounded-full ${ac.dot}`} />
                        {ac.label}
                      </button>
                    );
                  })}
                </div>
              </SettingsSection>

              <SettingsSection
                title="Glassmorphism, Roundness & Layout Density"
                description="Fine-tune surface depth, corner softness, and card spacing."
                icon={Sliders}
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <SettingsField label="Glass Blur Intensity">
                    <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.09]">
                      {(
                        [
                          { id: 'subtle', label: 'Subtle' },
                          { id: 'balanced', label: 'Balanced' },
                          { id: 'frosted', label: 'Frosted' },
                        ] as const
                      ).map((g) => {
                        const active = (displayPrefs.glass_intensity || 'balanced') === g.id;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                              setDisplayPrefs((p) => ({ ...p, glass_intensity: g.id }));
                              document.documentElement.dataset.glass = g.id;
                            }}
                            className={`ac-press min-h-[34px] rounded-full text-[11px] font-bold transition-colors ${
                              active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {g.label}
                          </button>
                        );
                      })}
                    </div>
                  </SettingsField>

                  <SettingsField label="Corner Roundness">
                    <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.09]">
                      {(
                        [
                          { id: 'sleek', label: 'Sleek' },
                          { id: 'soft', label: 'Soft' },
                          { id: 'pill', label: 'Plush' },
                        ] as const
                      ).map((c) => {
                        const active = (displayPrefs.corner_style || 'soft') === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setDisplayPrefs((p) => ({ ...p, corner_style: c.id }));
                              document.documentElement.dataset.corners = c.id;
                            }}
                            className={`ac-press min-h-[34px] rounded-full text-[11px] font-bold transition-colors ${
                              active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </SettingsField>

                  <SettingsField label="Poster Wall Density">
                    <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.09]">
                      {(
                        [
                          { id: 'cozy', label: 'Cozy' },
                          { id: 'comfortable', label: 'Normal' },
                          { id: 'compact', label: 'Compact' },
                        ] as const
                      ).map((d) => {
                        const active = (displayPrefs.card_density || 'comfortable') === d.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              setDisplayPrefs((p) => ({ ...p, card_density: d.id }));
                              document.documentElement.dataset.density = d.id;
                            }}
                            className={`ac-press min-h-[34px] rounded-full text-[11px] font-bold transition-colors ${
                              active ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </SettingsField>
                </div>

                <div className="space-y-2.5 border-t border-white/[0.07] pt-4">
                  <SettingsToggleRow
                    title="Dynamic ambient anime glow"
                    description="Tint the Discover background subtly using your #1 recommended anime's mood and palette."
                    checked={displayPrefs.ambient_glow !== false}
                    onChange={() => {
                      const next = displayPrefs.ambient_glow === false;
                      setDisplayPrefs((p) => ({ ...p, ambient_glow: next }));
                      document.documentElement.dataset.ambient = next ? 'on' : 'off';
                    }}
                  />
                  <SettingsToggleRow
                    title="Reduce animations & motion"
                    description="Minimize card hover transforms and view animations for calmer or battery-saving browsing."
                    checked={displayPrefs.reduce_motion === true}
                    onChange={() => {
                      const next = displayPrefs.reduce_motion !== true;
                      setDisplayPrefs((p) => ({ ...p, reduce_motion: next }));
                      document.documentElement.dataset.motion = next ? 'reduced' : 'normal';
                    }}
                  />
                  <SettingsToggleRow
                    title="Show Match % badges on poster cards"
                    description="Display personalized match percentages on Discover & Watchlist posters."
                    checked={displayPrefs.show_match_badges !== false}
                    onChange={() => {
                      const next = displayPrefs.show_match_badges === false;
                      setDisplayPrefs((p) => ({ ...p, show_match_badges: next }));
                      document.documentElement.dataset.matchBadges = next ? 'on' : 'off';
                    }}
                  />
                  <SettingsToggleRow
                    title="Show Live Plex Watchlist sync bar in Watchlist"
                    description="Displays active Plex playback and one-click two-way watched episode sync inside Watchlist."
                    checked={displayPrefs.show_live_plex !== false}
                    onChange={() => setDisplayPrefs((p) => ({ ...p, show_live_plex: p.show_live_plex === false }))}
                  />
                  <SettingsToggleRow
                    title="Show live Sonarr/Radarr download progress in Watchlist"
                    description="Displays active download bars directly inside your watchlist view."
                    checked={displayPrefs.show_live_downloads !== false}
                    onChange={() => setDisplayPrefs((p) => ({ ...p, show_live_downloads: p.show_live_downloads === false }))}
                  />
                </div>
              </SettingsSection>
            </div>
          )}

          {section === 'privacy' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Privacy & Local-First Controls"
                description="Control data visibility and confirm local-only processing for your notes and recommendations."
                actions={
                  <SettingsSaveButton
                    saving={saving}
                    onClick={() => saveProfileFields({ privacy_prefs: privacyPrefs }, 'Privacy preferences saved.')}
                  />
                }
              />
              <SettingsBanner status={banner} />
              <SettingsSection title="Data Isolation & Local AI" icon={Lock}>
                <SettingsToggleRow
                  title="Enable local AI & semantic recommendations"
                  description="Turn OFF to disable local semantic embeddings and note-based taste scoring completely."
                  checked={privacyPrefs.ai_enabled !== false}
                  onChange={() => setPrivacyPrefs((p) => ({ ...p, ai_enabled: p.ai_enabled === false }))}
                />
                <SettingsToggleRow
                  title="Strict local-only AI processing"
                  description="Keep all embeddings, taste profile calculations, and personal notes 100% on your local server."
                  checked={privacyPrefs.local_only_ai !== false}
                  onChange={() => setPrivacyPrefs((p) => ({ ...p, local_only_ai: p.local_only_ai === false }))}
                />
                <SettingsToggleRow
                  title="Include personal notes in AI prompt exports"
                  description="Always include positive, negative, and general notes when exporting preferences."
                  checked={privacyPrefs.include_notes_in_ai_export !== false}
                  onChange={() => setPrivacyPrefs((p) => ({ ...p, include_notes_in_ai_export: p.include_notes_in_ai_export === false }))}
                />
              </SettingsSection>
            </div>
          )}

          {section === 'anime_prefs' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Anime Preferences & Dealbreakers"
                description="Genre-aware rules and dealbreaker penalties that immediately reshape Tonight's Pick and Watchlist rankings."
              />
              <SettingsBanner status={banner} />
              {dealbreakers && (
                <SettingsSection title="Genre-Aware Dealbreaker Engine" icon={Shield}>
                  <div className="space-y-2.5">
                    {dealbreakerDefs.map((def) => (
                      <SettingsToggleRow
                        key={def.key}
                        title={def.label}
                        description={
                          def.description +
                          (def.appliesTo ? ` (${def.appliesTo.join(', ').replace(/_/g, ' ')} only)` : '')
                        }
                        checked={Boolean(dealbreakers[def.key])}
                        onChange={() => toggleRule(def.key)}
                      />
                    ))}
                  </div>
                </SettingsSection>
              )}
            </div>
          )}

          {section === 'ratings' && <RatingTemplatesPanel onChanged={onChanged} />}

          {section === 'notifications' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Notification Preferences"
                description="Choose which anime events trigger push notifications via ntfy or Discord."
                actions={
                  <SettingsSaveButton
                    saving={saving}
                    onClick={() => saveProfileFields({ notification_prefs: notifPrefs }, 'Notification preferences saved.')}
                  />
                }
              />
              <SettingsBanner status={banner} />
              <SettingsSection title="Alert Triggers" icon={Bell}>
                <SettingsToggleRow
                  title="Newly airing tracked sequels"
                  description="Notify when a tracked Not-Yet-Released anime begins airing."
                  checked={notifPrefs.sequel_airing !== false}
                  onChange={() => setNotifPrefs((p) => ({ ...p, sequel_airing: p.sequel_airing === false }))}
                />
                <SettingsToggleRow
                  title="Media server arrivals (Plex & Jellyfin)"
                  description="Notify when a requested anime becomes locally available."
                  checked={notifPrefs.media_available !== false}
                  onChange={() => setNotifPrefs((p) => ({ ...p, media_available: p.media_available === false }))}
                />
                <SettingsToggleRow
                  title="Weekly discovery digest"
                  description="Notify when fresh weekly hybrid recommendations are ready."
                  checked={notifPrefs.weekly_discovery !== false}
                  onChange={() => setNotifPrefs((p) => ({ ...p, weekly_discovery: p.weekly_discovery === false }))}
                />
              </SettingsSection>
            </div>
          )}

          {section === 'integrations' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Media Servers, Acquisition & Background Jobs"
                description="Configure Plex, Jellyfin, Sonarr, Radarr, per-user account mappings, and inspect idempotent sync telemetry."
              />
              <IntegrationsPanel isAdmin={user.role === 'admin'} onChanged={onChanged} />
            </div>
          )}

          {section === 'ai' && (
            <div className="space-y-4">
              {onRestartOnboarding && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4">
                  <div>
                    <div className="text-sm font-bold text-white">Guided Taste Onboarding Wizard</div>
                    <p className="text-xs text-slate-300">
                      Re-calibrate favorite anime, storytelling preferences, and dealbreakers anytime.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRestartOnboarding}
                    className="ac-press inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Run Onboarding Wizard
                  </button>
                </div>
              )}
              <AiTastePanel onChanged={onChanged} />
            </div>
          )}

          {section === 'plugins' && <PluginManagerPanel />}

          {section === 'data' && (
            <div className="space-y-4">
              {onOpenMigrationWizard && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4">
                  <div>
                    <div className="text-sm font-bold text-white">AniList / MyAnimeList Migration Wizard</div>
                    <p className="text-xs text-slate-300">
                      Guided migration with AniList username lookup, ambiguous match protection, conflict preview, and atomic rollback.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenMigrationWizard}
                    className="ac-press inline-flex items-center gap-1.5 rounded-full bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400"
                  >
                    <Upload className="h-3.5 w-3.5" /> Open Migration Wizard
                  </button>
                </div>
              )}
              <DataManagementPanel onChanged={onChanged} onOpenTasteExport={onOpenTasteExport} />
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Account Security & Sessions"
                description="Manage your password, active sessions across devices, and homelab access controls."
              />
              <SettingsBanner status={banner} />

              <SettingsSection title="Change Password" icon={KeyRound}>
                <form onSubmit={handleChangePassword} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <SettingsField label="Current Password">
                      <input type="password" required value={currPw} onChange={(e) => setCurrPw(e.target.value)} className={INPUT_CLS} />
                    </SettingsField>
                    <SettingsField label="New Password (6+ characters)">
                      <input type="password" required minLength={6} value={newPw} onChange={(e) => setNewPw(e.target.value)} className={INPUT_CLS} />
                    </SettingsField>
                  </div>
                  <SettingsSaveButton type="submit" saving={saving} label="Update Password" />
                </form>
              </SettingsSection>

              <SettingsSection
                title={`Active Sessions (${sessions.length})`}
                description="Sessions use HttpOnly SameSite=Lax cookies hashed with SHA-256 on the server."
                icon={Laptop}
                headerRight={
                  sessions.length > 1 ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.revokeOtherSessions();
                        setSessions((await api.getSessions()).sessions || []);
                        setBanner({ ok: true, text: 'Signed out all other active devices.' });
                      }}
                      className="ac-press rounded-full bg-rose-500/15 px-3 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/25"
                    >
                      Revoke Other Devices
                    </button>
                  ) : null
                }
              >
                <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.07] bg-[#060711]">
                  {sessions.map((sess) => (
                    <div key={sess.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">
                          {sess.user_agent}
                          {sess.current && (
                            <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              Current
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Last active: {new Date(sess.last_seen_at).toLocaleString()}
                        </p>
                      </div>
                      {!sess.current && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.revokeSession(sess.id);
                            setSessions((await api.getSessions()).sessions || []);
                          }}
                          className="text-xs font-semibold text-rose-300 hover:text-rose-200"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </SettingsSection>

              {user.role === 'admin' && (
                <SettingsSection title={`Homelab Administration (${users.length} users)`} icon={Users}>
                  <SettingsToggleRow
                    title="Allow new account registrations"
                    description="Turn OFF to lock down new signups on your server."
                    checked={regOpen}
                    onChange={async () => {
                      const next = !regOpen;
                      setRegOpen(next);
                      const r = await api.updateAuthConfig({ registrationOpen: next });
                      setRegOpen(r.registrationOpen);
                    }}
                  />
                  <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.07] bg-[#060711]">
                    {users.map((u) => (
                      <div key={u.id} className="flex items-center justify-between px-4 py-3 text-xs">
                        <div className="flex items-center gap-2.5">
                          <UserAvatar user={u} size="sm" />
                          <div>
                            <p className="font-bold text-white">{u.display_name}</p>
                            <p className="text-[11px] text-slate-400">@{u.username}</p>
                          </div>
                        </div>
                        <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold uppercase text-violet-300">
                          {u.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </SettingsSection>
              )}

              {user.role === 'admin' && (
                <SettingsSection
                  title="At-Rest Credential Encryption (AES-256-GCM)"
                  description="All saved Plex, Jellyfin, Emby, Sonarr, Radarr, Telegram, and webhook secrets are encrypted at rest."
                  icon={KeyRound}
                >
                  <button
                    type="button"
                    disabled={rotatingKeys}
                    onClick={async () => {
                      setRotatingKeys(true);
                      try {
                        const r = await api.rotateEncryptionKeys();
                        setBanner({
                          ok: true,
                          text: `Master encryption key rotated (${r.rotatedSettings} settings & ${r.rotatedInstances} server instances re-encrypted).`,
                        });
                      } catch (err) {
                        setBanner({ ok: false, text: err instanceof Error ? err.message : 'Key rotation failed' });
                      } finally {
                        setRotatingKeys(false);
                      }
                    }}
                    className="ac-press inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/15 px-4 text-xs font-bold text-violet-200 hover:bg-violet-500/25 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {rotatingKeys ? 'Rotating Encryption Key…' : 'Rotate Master Encryption Key'}
                  </button>
                </SettingsSection>
              )}

              <SettingsSection
                title="Delete Account"
                description="Permanently delete your account, watchlist, ratings, personal notes, and backups. This cannot be undone."
                icon={Trash2}
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="password"
                    value={deletePw}
                    onChange={(e) => setDeletePw(e.target.value)}
                    placeholder="Enter current password to confirm…"
                    className={`${INPUT_CLS} max-w-xs`}
                  />
                  <button
                    type="button"
                    disabled={deletingAcct || !deletePw}
                    onClick={async () => {
                      if (!window.confirm('Permanently delete your Moonlit Anime account and all personal data?')) return;
                      setDeletingAcct(true);
                      try {
                        await api.deleteAccount(deletePw);
                        onLogout();
                      } catch (err) {
                        setBanner({ ok: false, text: err instanceof Error ? err.message : 'Could not delete account' });
                        setDeletingAcct(false);
                      }
                    }}
                    className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600/80 px-4 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingAcct ? 'Deleting…' : 'Permanently Delete Account'}
                  </button>
                </div>
              </SettingsSection>

              <button
                type="button"
                onClick={onLogout}
                className="ac-press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-rose-500/15 text-xs font-bold text-rose-300 ring-1 ring-inset ring-rose-500/30 hover:bg-rose-500/25"
              >
                <LogOut className="h-4 w-4" /> Sign Out of @{profile.username}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
