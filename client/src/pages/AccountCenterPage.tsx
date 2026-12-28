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
} from 'lucide-react';
import { api } from '../api';
import type { AuthUser, DealbreakerSettings, DealbreakerDef, UserSessionInfo } from '../types';
import { IntegrationsPanel } from '../components/IntegrationsPanel';
import { RatingTemplatesPanel } from '../components/settings/RatingTemplatesPanel';
import { DataManagementPanel } from '../components/settings/DataManagementPanel';
import { AiTastePanel } from '../components/settings/AiTastePanel';
import { PluginManagerPanel } from '../components/settings/PluginManagerPanel';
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
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onChanged: () => void;
  onOpenTasteExport: () => void;
  onRestartOnboarding?: () => void;
  onOpenMigrationWizard?: () => void;
  onBack: () => void;
}

export function AccountCenterPage({
  user,
  onUserUpdated,
  onLogout,
  onChanged,
  onOpenTasteExport,
  onRestartOnboarding,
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
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      {/* Top Breadcrumb Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="ac-press inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 ring-1 ring-inset ring-white/[0.09] hover:bg-white/[0.12] hover:text-white"
            aria-label="Back to app"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-violet-300">Account Center</p>
            <h1 className="font-display text-xl font-extrabold text-white sm:text-2xl">
              {profile.display_name} <span className="text-sm font-normal text-slate-400">@{profile.username}</span>
            </h1>
          </div>
        </div>

        {/* Mobile Section Switcher */}
        <div className="w-full md:hidden">
          <select
            value={section}
            onChange={(e) => setSection(e.target.value as AccountSectionId)}
            aria-label="Account Center section"
            className={SELECT_CLS}
          >
            {NAV_ITEMS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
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

            <nav aria-label="Account settings navigation" className="space-y-1">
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
                    <select value={language} onChange={(e) => setLanguage(e.target.value)} className={SELECT_CLS}>
                      <option value="en">English</option>
                      <option value="ja">Japanese (Romaji Titles Preferred)</option>
                      <option value="de">Deutsch</option>
                      <option value="fr">Français</option>
                      <option value="es">Español</option>
                      <option value="ro">Română</option>
                    </select>
                  </SettingsField>
                  <SettingsField label="Time Zone" hint="Used for episode airing schedules and sync timestamps.">
                    <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className={SELECT_CLS}>
                      {['UTC', 'Europe/Bucharest', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo'].map((tz) => (
                        <option key={tz} value={tz}>{tz}</option>
                      ))}
                    </select>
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
            </div>
          )}

          {section === 'profile' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Profile Customization"
                description="Customize your profile picture, display name, username, and bio."
                actions={
                  <SettingsSaveButton
                    saving={saving}
                    onClick={() =>
                      saveProfileFields({ display_name: displayName, username, bio }, 'Profile updated.')
                    }
                  />
                }
              />
              <SettingsBanner status={banner} />

              <SettingsSection
                title="Profile Picture"
                description="PNG, JPEG, WebP, or GIF up to 2 MB. Validated by file signature and stored persistently."
                icon={Camera}
              >
                <div className="flex flex-wrap items-center gap-5">
                  <UserAvatar user={profile} size="xl" />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="ac-press inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200">
                      <Camera className="h-3.5 w-3.5" />
                      {profile.has_avatar ? 'Replace Picture' : 'Upload Picture'}
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={handleAvatarUpload} disabled={saving} />
                    </label>
                    {profile.has_avatar && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleAvatarDelete}
                        className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-rose-500/15 px-4 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </SettingsSection>

              <SettingsSection title="Identity & Bio" icon={User}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SettingsField label="Display Name">
                    <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={48} className={INPUT_CLS} />
                  </SettingsField>
                  <SettingsField label="Username" hint="3–32 characters (letters, numbers, ., _, -).">
                    <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={32} className={INPUT_CLS} />
                  </SettingsField>
                </div>
                <SettingsField label="Biography" hint={`${bio.length}/400 characters`}>
                  <textarea rows={3} maxLength={400} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Share your anime taste or favorite studio..." className={TEXTAREA_CLS} />
                </SettingsField>
              </SettingsSection>
            </div>
          )}

          {section === 'appearance' && (
            <div className="space-y-6">
              <SettingsPageHeader
                title="Appearance & Display Preferences"
                description="Customize your Moonlit theme, accent color and download display."
                actions={
                  <SettingsSaveButton
                    saving={saving}
                    onClick={() =>
                      saveProfileFields(
                        { profile_theme: profileTheme, accent_color: accentColor, display_prefs: displayPrefs },
                        'Appearance settings saved.'
                      )
                    }
                  />
                }
              />
              <SettingsBanner status={banner} />
              <SettingsSection title="Theme & Accent" icon={Palette}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <SettingsField label="Surface Theme">
                    <select value={profileTheme} onChange={(e) => setProfileTheme(e.target.value)} className={SELECT_CLS}>
                      <option value="midnight">Midnight Cinema (Default)</option>
                      <option value="obsidian">Obsidian OLED</option>
                      <option value="aurora">Aurora Indigo</option>
                      <option value="slate">Soft Slate</option>
                      <option value="light">Daylight Crisp (Light)</option>
                    </select>
                  </SettingsField>
                  <SettingsField label="Accent Highlight">
                    <select value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className={SELECT_CLS}>
                      <option value="violet">Moonlit Violet</option>
                      <option value="sky">Sky Cyan</option>
                      <option value="emerald">Emerald</option>
                      <option value="rose">Sakura Rose</option>
                      <option value="amber">Warm Amber</option>
                    </select>
                  </SettingsField>
                </div>
                <div className="space-y-2.5 pt-2">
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
                description="Permanently delete your account, watchlist, ratings, notes, journal entries, and backups. This cannot be undone."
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
