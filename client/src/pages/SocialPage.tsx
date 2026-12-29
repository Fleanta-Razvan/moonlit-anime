import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { LoadError } from '../components/LoadError';
import {
  Users,
  Search,
  UserPlus,
  Check,
  X,
  Shield,
  Ban,
  ListChecks,
  MessageSquare,
  History,
  Plus,
  Trash2,
  Eye,
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect, type MoonlitSelectOption } from '../components/MoonlitSelect';
import type {
  AuthUser,
  PublicProfileResponse,
  ScoredAnime,
  SharedListDetailResponse,
  SharedListSummary,
  SocialOverviewResponse,
  SocialUserBadge,
} from '../types';
import { SheetModal } from '../components/SheetModal';
import { PublicProfileView } from '../components/PublicProfileView';
import { ProfileStudioPanel } from '../components/ProfileStudioPanel';

interface Props {
  user: AuthUser;
  libraryItems: ScoredAnime[];
  onUserUpdated: (user: AuthUser) => void;
  onRefreshLibrary: () => void;
}

type SocialSubTab = 'friends' | 'shared_lists' | 'privacy';

export function SocialPage({ user, libraryItems, onUserUpdated }: Props) {
  const [subTab, setSubTab] = useState<SocialSubTab>('friends');
  const [overview, setOverview] = useState<SocialOverviewResponse | null>(null);
  const [sharedLists, setSharedLists] = useState<{
    ownedLists: SharedListSummary[];
    sharedWithMe: SharedListSummary[];
  }>({ ownedLists: [], sharedWithMe: [] });
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // User search
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<SocialUserBadge[]>([]);
  const [searching, setSearching] = useState(false);

  // Public profile modal
  const [profileModal, setProfileModal] = useState<PublicProfileResponse | null>(null);

  // Selected shared list workspace
  const [selectedListId, setSelectedListId] = useState<number | null>(null);
  const [listDetail, setListDetail] = useState<SharedListDetailResponse | null>(null);
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [addAnimeId, setAddAnimeId] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [newListName, setNewListName] = useState('');

  const animeOptions = useMemo<MoonlitSelectOption[]>(() => {
    return libraryItems.slice(0, 300).map((a) => ({
      value: String(a.id),
      label: a.title,
      imageUrl: a.poster_url || null,
      description: [a.format, a.release_year].filter(Boolean).join(' · '),
    }));
  }, [libraryItems]);

  const [loadError, setLoadError] = useState<string | null>(null);
  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [ov, sl] = await Promise.all([api.getSocialOverview(), api.getSharedLists()]);
      setOverview(ov);
      setSharedLists(sl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadListDetail = useCallback(async (id: number) => {
    try {
      const res = await api.getSharedListDetail(id);
      setListDetail(res);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not open shared list.' });
    }
  }, []);

  useEffect(() => {
    if (selectedListId) loadListDetail(selectedListId);
    else setListDetail(null);
  }, [selectedListId, loadListDetail]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQ.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await api.searchSocialUsers(searchQ.trim());
      setSearchResults(res.users || []);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Search failed.' });
    } finally {
      setSearching(false);
    }
  };

  const handleViewProfile = async (username: string) => {
    setStatusMsg(null);
    try {
      const res = await api.getPublicProfile(username);
      setProfileModal(res);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Profile is private.' });
    }
  };

  const handleCreateSharedList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    try {
      const res = await api.createList({ name: newListName.trim(), description: 'Collaborative anime list' });
      setNewListName('');
      await loadAll();
      if (res.list?.id) setSelectedListId(res.list.id);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not create list.' });
    }
  };

  if (loadError && !overview) {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl px-4 sm:px-6">
        <LoadError what="friends and lists" detail={loadError} onRetry={loadAll} />
      </div>
    );
  }

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 overflow-x-clip px-4 pb-28 sm:px-6 sm:pb-20">
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Friends &amp; Lists
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Opt-in profile sharing, friend preview, and collaborative watchlists. Personal notes are never exposed.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Social sections"
          data-tour="social-tabs"
          className="grid w-full grid-cols-3 rounded-full border border-white/[0.09] bg-white/[0.04] p-1 sm:inline-flex sm:w-auto"
        >
          {(
            [
              { id: 'friends' as const, label: 'Friends', icon: Users },
              { id: 'shared_lists' as const, label: 'Shared lists', icon: ListChecks },
              { id: 'privacy' as const, label: 'My Profile', icon: Shield },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={subTab === t.id}
                onClick={() => setSubTab(t.id)}
                className={`ac-press inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors sm:px-4 ${
                  subTab === t.id ? 'bg-white text-[#060711] shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            statusMsg.ok
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-400/25 bg-rose-500/10 text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* ==================== FRIENDS TAB ==================== */}
      {subTab === 'friends' && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left: Find People & Incoming Requests */}
          <div className="space-y-5 lg:col-span-1">
            <section className="ac-surface-card space-y-3 p-5">
              <h2 className="font-display text-sm font-semibold text-white">Find people</h2>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Username"
                    className="h-10 w-full rounded-full border border-white/[0.09] bg-white/[0.04] pl-9 pr-3.5 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="ac-press h-10 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200"
                >
                  Find
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="divide-y divide-white/[0.06] pt-1">
                  {searchResults.map((u) => (
                    <div key={u.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-white">{u.display_name}</div>
                        <div className="truncate text-[11px] text-slate-400">@{u.username}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {u.profile_visibility !== 'private' && (
                          <button
                            type="button"
                            onClick={() => handleViewProfile(u.username)}
                            className="ac-press rounded-full bg-white/[0.06] p-2 text-slate-300 hover:bg-white/[0.12] hover:text-white"
                            title="View profile"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {u.is_friend ? (
                          <span className="text-[11px] font-medium text-emerald-300">Friend</span>
                        ) : u.friendship_status === 'pending' ? (
                          <span className="text-[11px] font-medium text-slate-400">Pending</span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await api.sendFriendRequest(u.username);
                                setStatusMsg({ ok: true, text: `Friend request sent to @${u.username}.` });
                                await loadAll();
                              } catch (err) {
                                setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Request failed.' });
                              }
                            }}
                            className="ac-press inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-3 py-1.5 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/30"
                          >
                            <UserPlus className="h-3 w-3" /> Add
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="ac-surface-card space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-white">Incoming requests</h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {overview?.incomingRequests.length || 0}
                </span>
              </div>
              {overview?.incomingRequests.length ? (
                <div className="divide-y divide-white/[0.06]">
                  {overview.incomingRequests.map((req) => (
                    <div key={req.friendship_id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-white">{req.user.display_name}</div>
                        <div className="text-[11px] text-slate-400">@{req.user.username}</div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondFriendRequest(req.friendship_id, 'accept');
                            loadAll();
                          }}
                          className="ac-press rounded-full bg-white px-2.5 py-1.5 text-[#060711] hover:bg-slate-200"
                          aria-label="Accept friend request"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondFriendRequest(req.friendship_id, 'reject');
                            loadAll();
                          }}
                          className="ac-press rounded-full bg-white/[0.06] p-1.5 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
                          aria-label="Decline friend request"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No pending requests.</p>
              )}
            </section>
          </div>

          {/* Right: Friends Directory */}
          <div className="space-y-5 lg:col-span-2">
            <section className="ac-surface-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">Friends</h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {overview?.friends.length || 0}
                </span>
              </div>
              {loading && !overview ? (
                <div className="ac-skeleton h-28 rounded-2xl" />
              ) : overview?.friends.length ? (
                <div className="divide-y divide-white/[0.06]">
                  {overview.friends.map((f) => (
                    <div
                      key={f.friendship_id}
                      className="flex flex-col justify-between gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-white">{f.user.display_name}</div>
                        <div className="text-xs text-slate-400">
                          @{f.user.username} · {f.user.profile_visibility}
                        </div>
                        {f.user.bio && <p className="mt-1 line-clamp-1 text-xs text-slate-400">{f.user.bio}</p>}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleViewProfile(f.user.username)}
                          className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.14]"
                        >
                          <Eye className="h-3.5 w-3.5" /> Taste match
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.removeFriend(f.user.id);
                            loadAll();
                          }}
                          className="ac-press min-h-[36px] rounded-full px-3 text-xs text-slate-400 hover:bg-white/[0.06] hover:text-white"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.blockUser(f.user.id);
                            setStatusMsg({ ok: true, text: `Blocked @${f.user.username}.` });
                            loadAll();
                          }}
                          className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs text-slate-400 hover:bg-rose-500/15 hover:text-rose-200"
                        >
                          <Ban className="h-3.5 w-3.5" /> Block
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  No friends connected yet. Search a username to connect and compare taste profiles.
                </p>
              )}
            </section>

            {overview && overview.blockedUsers.length > 0 && (
              <section className="ac-surface-card space-y-3 p-5">
                <h3 className="text-xs font-medium text-slate-400">Blocked users</h3>
                <div className="flex flex-wrap gap-2">
                  {overview.blockedUsers.map((b) => (
                    <div
                      key={b.friendship_id}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-200"
                    >
                      <span>@{b.user.username}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.unblockUser(b.user.id);
                          loadAll();
                        }}
                        className="font-medium text-rose-300 hover:text-white"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* ==================== SHARED LISTS TAB ==================== */}
      {subTab === 'shared_lists' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-1">
            <form
              onSubmit={handleCreateSharedList}
              className="ac-surface-card space-y-3 p-5"
            >
              <h2 className="font-display text-sm font-semibold text-white">New shared list</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="List name"
                  className="h-10 flex-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-3.5 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                />
                <button
                  type="submit"
                  className="ac-press inline-flex h-10 items-center gap-1 rounded-full bg-white px-4 text-xs font-bold text-[#060711] hover:bg-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" /> Create
                </button>
              </div>
            </form>

            <section className="ac-surface-card space-y-2 p-5">
              <h3 className="mb-2 text-xs font-medium text-slate-400">Your lists</h3>
              <div className="divide-y divide-white/[0.06]">
                {sharedLists.ownedLists.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedListId(l.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-left text-xs transition-colors ${
                      selectedListId === l.id ? 'bg-white/[0.09] text-white' : 'text-slate-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-white">{l.name}</div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {l.item_count} anime · {l.member_count} members
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {sharedLists.ownedLists.length === 0 && (
                <p className="text-xs text-slate-500">Create a list above to collaborate.</p>
              )}
            </section>

            <section className="ac-surface-card space-y-2 p-5">
              <h3 className="mb-2 text-xs font-medium text-slate-400">Shared with you</h3>
              <div className="divide-y divide-white/[0.06]">
                {sharedLists.sharedWithMe.map((l) => (
                  <div key={l.id} className="space-y-2 py-2.5 first:pt-0 last:pb-0 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={l.status !== 'accepted'}
                        onClick={() => setSelectedListId(l.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium text-white">{l.name}</div>
                        <div className="text-[11px] text-slate-400">
                          @{l.owner_username} · {l.role}
                        </div>
                      </button>
                      <span className="text-[11px] capitalize text-slate-400">{l.status}</span>
                    </div>
                    {l.status === 'pending' && (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondSharedListInvite(l.id, true);
                            await loadAll();
                            setSelectedListId(l.id);
                          }}
                          className="ac-press rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-[#060711]"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondSharedListInvite(l.id, false);
                            loadAll();
                          }}
                          className="ac-press rounded-full bg-white/[0.06] px-3.5 py-1.5 text-[11px] text-slate-300"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {sharedLists.sharedWithMe.length === 0 && (
                <p className="text-xs text-slate-500">No shared lists yet.</p>
              )}
            </section>
          </div>

          {/* Right: Active Collaborative List Workspace */}
          <div className="lg:col-span-2">
            {listDetail ? (
              <div className="ac-surface-card space-y-5 p-5">
                <div className="border-b border-white/[0.07] pb-4">
                  <h2 className="font-display text-lg font-semibold text-white">{listDetail.list.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Owned by @{listDetail.list.owner_username} · Role:{' '}
                    <span className="capitalize text-slate-200">{listDetail.list.my_role}</span>
                  </p>
                </div>

                {listDetail.list.can_edit && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="flex-1">
                      <MoonlitSelect
                        value={addAnimeId}
                        onChange={setAddAnimeId}
                        ariaLabel="Choose anime to add"
                        searchable
                        clearable
                        size="sm"
                        placeholder="Add anime from your library…"
                        searchPlaceholder="Search your library…"
                        options={animeOptions}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!addAnimeId}
                      onClick={async () => {
                        try {
                          await api.addSharedListItem(listDetail.list.id, Number(addAnimeId));
                          setAddAnimeId('');
                          await loadListDetail(listDetail.list.id);
                          await loadAll();
                        } catch (err) {
                          setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to add anime.' });
                        }
                      }}
                      className="ac-press min-h-[40px] rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
                    >
                      Add
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-400">
                    Entries ({listDetail.items.length})
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {listDetail.items.map((it) => (
                      <div key={it.anime_id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          {it.poster_url && (
                            <img src={it.poster_url} alt="" className="h-12 w-9 rounded-xl object-cover" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-white">{it.title}</div>
                            <div className="text-[11px] text-slate-400">
                              {it.format} {it.release_year ? `· ${it.release_year}` : ''}
                            </div>
                          </div>
                        </div>
                        {listDetail.list.can_edit && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.removeSharedListItem(listDetail.list.id, it.anime_id);
                              loadListDetail(listDetail.list.id);
                            }}
                            className="ac-press rounded-full p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            aria-label={`Remove ${it.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {listDetail.items.length === 0 && (
                    <p className="text-xs text-slate-500">No entries added yet.</p>
                  )}
                </div>

                {/* Collaborators */}
                <div className="space-y-3 border-t border-white/[0.07] pt-5">
                  <div className="text-xs font-medium text-slate-400">
                    Collaborators ({listDetail.members.length + 1})
                  </div>
                  {listDetail.list.my_role === 'owner' && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={inviteUsername}
                        onChange={(e) => setInviteUsername(e.target.value)}
                        placeholder="Username to invite"
                        className="h-10 min-w-[160px] flex-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-3.5 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                      />
                      <MoonlitSelect
                        value={inviteRole}
                        onChange={(v) => setInviteRole(v as 'editor' | 'viewer')}
                        ariaLabel="Collaborator role"
                        size="sm"
                        className="w-32"
                        options={[
                          { value: 'editor', label: 'Editor' },
                          { value: 'viewer', label: 'Viewer' },
                        ]}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!inviteUsername.trim()) return;
                          try {
                            await api.inviteSharedListMember(listDetail.list.id, inviteUsername.trim(), inviteRole);
                            setInviteUsername('');
                            setStatusMsg({ ok: true, text: 'Collaborator invited.' });
                            loadListDetail(listDetail.list.id);
                          } catch (err) {
                            setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Invite failed.' });
                          }
                        }}
                        className="ac-press h-10 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200"
                      >
                        Invite
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {listDetail.members.map((m) => (
                      <div
                        key={m.id}
                        className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-white">@{m.username}</span>
                        <span className="text-[11px] capitalize text-slate-400">
                          {m.role} · {m.status}
                        </span>
                        {listDetail.list.my_role === 'owner' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.removeSharedListMember(listDetail.list.id, m.user_id);
                              loadListDetail(listDetail.list.id);
                            }}
                            className="text-slate-400 hover:text-rose-300"
                            aria-label={`Remove @${m.username}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Discussion & Activity */}
                <div className="grid gap-5 border-t border-white/[0.07] pt-5 sm:grid-cols-2">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <MessageSquare className="h-3.5 w-3.5 text-slate-400" /> Discussion
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Add a note…"
                        className="h-9 flex-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-3.5 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!commentBody.trim()) return;
                          await api.addSharedListComment(listDetail.list.id, commentBody.trim());
                          setCommentBody('');
                          loadListDetail(listDetail.list.id);
                        }}
                        className="ac-press h-9 rounded-full bg-white/[0.08] px-3.5 text-xs font-semibold text-white hover:bg-white/[0.15]"
                      >
                        Post
                      </button>
                    </div>
                    <div className="max-h-40 divide-y divide-white/[0.05] overflow-y-auto">
                      {listDetail.comments.map((c) => (
                        <div key={c.id} className="py-2 text-xs">
                          <span className="font-medium text-white">@{c.username}</span>{' '}
                          <span className="text-slate-300">{c.body}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <History className="h-3.5 w-3.5 text-slate-400" /> Activity log
                    </div>
                    <div className="max-h-44 divide-y divide-white/[0.05] overflow-y-auto text-xs text-slate-400">
                      {listDetail.audit.map((a) => (
                        <div key={a.id} className="py-1.5">
                          <span className="font-medium text-slate-200">@{a.actor_username}</span>{' '}
                          {a.action.replace(/_/g, ' ')}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="ac-surface-card flex h-64 items-center justify-center px-6 text-center text-xs text-slate-400">
                Select a shared list to view entries, collaborators, and notes.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MY PROFILE, PREVIEW & PRIVACY TAB ==================== */}
      {subTab === 'privacy' && (
        <ProfileStudioPanel
          user={user}
          libraryItems={libraryItems}
          compactHeader
          onUserUpdated={(updated) => {
            onUserUpdated(updated);
            loadAll();
          }}
        />
      )}

      {/* PUBLIC PROFILE SHEET */}
      <SheetModal
        open={Boolean(profileModal)}
        onClose={() => setProfileModal(null)}
        ariaLabel="Friend Profile"
        maxWidthClass="max-w-2xl"
        showGrabHandle
      >
        {profileModal && (
          <div className="ac-scroll-contain pb-safe relative flex-1 overflow-y-auto p-4 sm:p-6">
            <button
              type="button"
              onClick={() => setProfileModal(null)}
              aria-label="Close profile"
              className="ac-press absolute right-5 top-5 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-black/85 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <PublicProfileView data={profileModal} />
          </div>
        )}
      </SheetModal>
    </div>
  );
}
