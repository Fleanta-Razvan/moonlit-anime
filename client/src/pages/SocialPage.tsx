import React, { useEffect, useState, useCallback } from 'react';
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
  Lock,
  Globe,
  UserCheck,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import type {
  PublicProfileResponse,
  PublicProfileSections,
  ScoredAnime,
  SharedListDetailResponse,
  SharedListSummary,
  SocialOverviewResponse,
  SocialUserBadge,
} from '../types';
import { SheetModal } from '../components/SheetModal';

interface Props {
  libraryItems: ScoredAnime[];
  onRefreshLibrary: () => void;
}

type SocialSubTab = 'friends' | 'shared_lists' | 'privacy';

export function SocialPage({ libraryItems }: Props) {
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, sl] = await Promise.all([api.getSocialOverview(), api.getSharedLists()]);
      setOverview(ov);
      setSharedLists(sl);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to load social workspace.' });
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

  const handleUpdatePrivacy = async (
    visibility: 'private' | 'friends' | 'public',
    sections: PublicProfileSections
  ) => {
    setStatusMsg(null);
    try {
      await api.updateSocialSettings({ profile_visibility: visibility, public_sections: sections });
      setStatusMsg({ ok: true, text: 'Profile privacy settings saved.' });
      await loadAll();
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to save privacy settings.' });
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

  const visibility = overview?.settings.profile_visibility || 'private';
  const sections = overview?.settings.public_sections || {
    favorites: false,
    tiers: false,
    stats: false,
    watchlist: false,
    goals: false,
  };

  return (
    <div className="pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-24 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Friends &amp; Collaborative Lists
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Strictly opt-in social sharing. Your profile stays private by default and personal diary notes are never shared.
          </p>
        </div>

        <div className="inline-flex rounded-full border border-white/[0.1] bg-white/[0.04] p-1">
          {(
            [
              { id: 'friends' as const, label: 'Friends', icon: Users },
              { id: 'shared_lists' as const, label: 'Shared Lists', icon: ListChecks },
              { id: 'privacy' as const, label: 'Visibility', icon: Shield },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`ac-press inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-colors ${
                  subTab === t.id ? 'bg-violet-500 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-medium ${
            statusMsg.ok
              ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* ==================== FRIENDS TAB ==================== */}
      {subTab === 'friends' && (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Left: Find People & Pending Requests */}
          <div className="space-y-4 lg:col-span-1">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Find Friends by Username</h2>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Search username..."
                    className="w-full rounded-xl border border-white/15 bg-white/[0.05] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-400 focus:border-violet-400 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="rounded-xl bg-violet-500 px-3 text-xs font-bold text-white hover:bg-violet-400"
                >
                  Find
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="space-y-2 pt-1">
                  {searchResults.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">{u.display_name}</div>
                        <div className="truncate text-[10px] text-slate-400">@{u.username}</div>
                      </div>
                      <div className="flex items-center gap-1">
                        {u.profile_visibility !== 'private' && (
                          <button
                            type="button"
                            onClick={() => handleViewProfile(u.username)}
                            className="rounded-full bg-white/[0.07] p-1.5 text-slate-300 hover:text-white"
                            title="View profile"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {u.is_friend ? (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                            Friend
                          </span>
                        ) : u.friendship_status === 'pending' ? (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                            Pending
                          </span>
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
                            className="inline-flex items-center gap-1 rounded-full bg-violet-500/25 px-2.5 py-1 text-[10px] font-bold text-violet-100 hover:bg-violet-500/40"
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

            {/* Incoming Requests */}
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">
                Incoming Requests ({overview?.incomingRequests.length || 0})
              </h2>
              {overview?.incomingRequests.length ? (
                <div className="space-y-2">
                  {overview.incomingRequests.map((req) => (
                    <div
                      key={req.friendship_id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">{req.user.display_name}</div>
                        <div className="text-[10px] text-slate-400">@{req.user.username}</div>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondFriendRequest(req.friendship_id, 'accept');
                            loadAll();
                          }}
                          className="rounded-full bg-emerald-500/25 p-1.5 text-emerald-200 hover:bg-emerald-500/40"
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
                          className="rounded-full bg-rose-500/20 p-1.5 text-rose-200 hover:bg-rose-500/35"
                          aria-label="Decline friend request"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">No pending incoming friend requests.</p>
              )}
            </section>
          </div>

          {/* Right: Friends Directory & Blocked Users */}
          <div className="space-y-4 lg:col-span-2">
            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 space-y-3">
              <h2 className="text-sm font-bold text-white">Your Friends ({overview?.friends.length || 0})</h2>
              {loading && !overview ? (
                <div className="ac-skeleton h-28 rounded-xl" />
              ) : overview?.friends.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {overview.friends.map((f) => (
                    <div
                      key={f.friendship_id}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-white">{f.user.display_name}</div>
                          <div className="text-[11px] text-slate-400">
                            @{f.user.username} · {f.user.profile_visibility}
                          </div>
                          {f.user.bio && <p className="mt-1 line-clamp-2 text-xs text-slate-300">{f.user.bio}</p>}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleViewProfile(f.user.username)}
                          className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-3 py-1 text-[11px] font-bold text-violet-100 hover:bg-violet-500/35"
                        >
                          <Eye className="h-3 w-3" /> Profile &amp; Taste Overlap
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.removeFriend(f.user.id);
                            loadAll();
                          }}
                          className="rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.blockUser(f.user.id);
                            setStatusMsg({ ok: true, text: `Blocked @${f.user.username} and revoked shared access.` });
                            loadAll();
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                        >
                          <Ban className="h-3 w-3" /> Block
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  No friends connected yet. Search a username on the left to connect and compare taste profiles.
                </p>
              )}
            </section>

            {overview && overview.blockedUsers.length > 0 && (
              <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Blocked Users</h3>
                <div className="flex flex-wrap gap-2">
                  {overview.blockedUsers.map((b) => (
                    <div
                      key={b.friendship_id}
                      className="inline-flex items-center gap-2 rounded-full border border-rose-400/25 bg-rose-500/10 px-3 py-1 text-xs text-rose-100"
                    >
                      <span>@{b.user.username}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.unblockUser(b.user.id);
                          loadAll();
                        }}
                        className="font-bold text-rose-300 hover:text-white"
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
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-1">
            <form
              onSubmit={handleCreateSharedList}
              className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-2.5"
            >
              <h2 className="text-sm font-bold text-white">Create Collaborative List</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="e.g., Cozy Weekend Watch Club"
                  className="flex-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-xs text-white placeholder-slate-400"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-violet-500 px-3 text-xs font-bold text-white hover:bg-violet-400"
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </button>
              </div>
            </form>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Your Lists</h3>
              {sharedLists.ownedLists.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setSelectedListId(l.id)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                    selectedListId === l.id
                      ? 'border-violet-400 bg-violet-500/20 text-white'
                      : 'border-white/[0.07] bg-white/[0.02] text-slate-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold">{l.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {l.item_count} anime · {l.member_count} members
                    </div>
                  </div>
                  <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                    Owner
                  </span>
                </button>
              ))}
              {sharedLists.ownedLists.length === 0 && (
                <p className="text-xs text-slate-400">Create a list above to collaborate with friends.</p>
              )}
            </section>

            <section className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Shared With Me</h3>
              {sharedLists.sharedWithMe.map((l) => (
                <div
                  key={l.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={l.status !== 'accepted'}
                      onClick={() => setSelectedListId(l.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-bold text-white">{l.name}</div>
                      <div className="text-[10px] text-slate-400">
                        by @{l.owner_username} · role: {l.role}
                      </div>
                    </button>
                    <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] capitalize text-slate-300">
                      {l.status}
                    </span>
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
                        className="rounded-full bg-emerald-500/25 px-3 py-1 text-[10px] font-bold text-emerald-100"
                      >
                        Accept Invite
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.respondSharedListInvite(l.id, false);
                          loadAll();
                        }}
                        className="rounded-full bg-rose-500/20 px-3 py-1 text-[10px] font-bold text-rose-200"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {sharedLists.sharedWithMe.length === 0 && (
                <p className="text-xs text-slate-400">No lists shared with you yet.</p>
              )}
            </section>
          </div>

          {/* Right: Active Collaborative List Workspace */}
          <div className="lg:col-span-2">
            {listDetail ? (
              <div className="space-y-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.08] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-white">{listDetail.list.name}</h2>
                    <p className="text-xs text-slate-400">
                      Owner: @{listDetail.list.owner_username} · Your Role:{' '}
                      <strong className="capitalize text-violet-300">{listDetail.list.my_role}</strong>
                    </p>
                  </div>
                </div>

                {/* Add Anime (Owners & Editors only) */}
                {listDetail.list.can_edit && (
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={addAnimeId}
                      onChange={(e) => setAddAnimeId(e.target.value)}
                      className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-[#121528] px-3 py-2 text-xs text-white"
                    >
                      <option value="">Select anime from your library to add…</option>
                      {libraryItems.slice(0, 200).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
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
                      className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-40"
                    >
                      + Add Anime
                    </button>
                  </div>
                )}

                {/* Items */}
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Anime Entries ({listDetail.items.length})
                  </div>
                  {listDetail.items.map((it) => (
                    <div
                      key={it.anime_id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {it.poster_url && (
                          <img src={it.poster_url} alt="" className="h-12 w-9 rounded-md object-cover" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-white">{it.title}</div>
                          <div className="text-[10px] text-slate-400">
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
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          aria-label={`Remove ${it.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {listDetail.items.length === 0 && (
                    <p className="text-xs text-slate-400">No anime in this shared list yet.</p>
                  )}
                </div>

                {/* Collaborators Management (Owner Invite) */}
                <div className="space-y-2.5 border-t border-white/[0.08] pt-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Collaborators ({listDetail.members.length + 1})
                  </div>
                  {listDetail.list.my_role === 'owner' && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={inviteUsername}
                        onChange={(e) => setInviteUsername(e.target.value)}
                        placeholder="Invite username..."
                        className="min-w-[160px] flex-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white"
                      />
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                        className="rounded-xl border border-white/15 bg-[#121528] px-3 py-1.5 text-xs text-white"
                      >
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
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
                        className="rounded-xl bg-violet-500 px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Invite
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {listDetail.members.map((m) => (
                      <div
                        key={m.id}
                        className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-xs"
                      >
                        <span className="font-semibold text-white">@{m.username}</span>
                        <span className="text-[10px] capitalize text-violet-300">
                          {m.role} ({m.status})
                        </span>
                        {listDetail.list.my_role === 'owner' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.removeSharedListMember(listDetail.list.id, m.user_id);
                              loadListDetail(listDetail.list.id);
                            }}
                            className="text-rose-300 hover:text-rose-100"
                            aria-label={`Remove @${m.username}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Comments & Audit Trail */}
                <div className="grid gap-4 border-t border-white/[0.08] pt-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <MessageSquare className="h-3.5 w-3.5 text-violet-300" /> Discussion
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Add a note for collaborators..."
                        className="flex-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!commentBody.trim()) return;
                          await api.addSharedListComment(listDetail.list.id, commentBody.trim());
                          setCommentBody('');
                          loadListDetail(listDetail.list.id);
                        }}
                        className="rounded-xl bg-white/[0.1] px-3 py-1.5 text-xs font-bold text-white hover:bg-white/[0.2]"
                      >
                        Post
                      </button>
                    </div>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto">
                      {listDetail.comments.map((c) => (
                        <div key={c.id} className="rounded-xl bg-white/[0.03] px-2.5 py-2 text-xs">
                          <span className="font-bold text-violet-200">@{c.username}: </span>
                          <span className="text-slate-200">{c.body}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <History className="h-3.5 w-3.5 text-sky-300" /> Audit Log
                    </div>
                    <div className="max-h-44 space-y-1.5 overflow-y-auto text-[11px] text-slate-400">
                      {listDetail.audit.map((a) => (
                        <div key={a.id} className="rounded-lg bg-white/[0.02] px-2.5 py-1.5">
                          <strong className="text-slate-200">@{a.actor_username}</strong> {a.action.replace(/_/g, ' ')}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-white/[0.1] text-xs text-slate-400">
                Select a list on the left to manage items, collaborators, comments, and audit history.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== PRIVACY & OPT-IN VISIBILITY TAB ==================== */}
      {subTab === 'privacy' && (
        <section className="max-w-2xl space-y-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5">
          <div>
            <h2 className="text-base font-bold text-white">Opt-In Profile Visibility</h2>
            <p className="mt-1 text-xs text-slate-400">
              Your private anime diary, personal notes, watch history timestamps, and integration data are{' '}
              <strong className="text-white">never exposed</strong>, regardless of visibility mode.
            </p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            {(
              [
                { id: 'private' as const, label: 'Private (Default)', desc: 'Only you can view your profile.', icon: Lock },
                { id: 'friends' as const, label: 'Friends Only', desc: 'Accepted friends can see enabled sections.', icon: UserCheck },
                { id: 'public' as const, label: 'Public', desc: 'Signed-in users can view enabled sections.', icon: Globe },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleUpdatePrivacy(opt.id, sections)}
                  className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3.5 text-left transition-all ${
                    visibility === opt.id
                      ? 'border-violet-400 bg-violet-500/20 text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="h-4 w-4 text-violet-300" />
                  <div className="text-xs font-bold">{opt.label}</div>
                  <p className="text-[11px] text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-2 border-t border-white/[0.08] pt-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Choose Which Sections to Share When Visible
            </div>
            {(
              [
                ['favorites', 'Favorite Anime (S-tier & top rated)'],
                ['tiers', 'Tier List Board'],
                ['stats', 'Aggregate Viewing Statistics'],
                ['watchlist', 'Watching & Planned Watchlist'],
                ['goals', 'Annual Completion Goals'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5 text-xs text-slate-200"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(sections[key])}
                  onChange={(e) => handleUpdatePrivacy(visibility, { ...sections, [key]: e.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {/* PUBLIC PROFILE MODAL */}
      <SheetModal
        open={Boolean(profileModal)}
        onClose={() => setProfileModal(null)}
        ariaLabel="Friend Profile"
        maxWidthClass="max-w-2xl"
      >
        {profileModal && (
          <div className="max-h-[85dvh] space-y-4 overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3">
              <div>
                <h2 className="text-lg font-extrabold text-white">{profileModal.profile.display_name}</h2>
                <p className="text-xs text-slate-400">@{profileModal.profile.username}</p>
                {profileModal.profile.bio && (
                  <p className="mt-1 text-xs text-slate-300">{profileModal.profile.bio}</p>
                )}
              </div>
              {profileModal.taste_compatibility && (
                <div className="rounded-2xl border border-violet-400/35 bg-violet-500/15 px-3.5 py-2 text-right">
                  <div className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase text-violet-200">
                    <Sparkles className="h-3 w-3" /> Taste Match
                  </div>
                  <div className="text-xl font-extrabold text-white tabular-nums">
                    {profileModal.taste_compatibility.compatibilityPct}%
                  </div>
                  <div className="text-[10px] text-slate-300">
                    {profileModal.taste_compatibility.sharedAnimeCount} shared titles
                  </div>
                </div>
              )}
            </div>

            {profileModal.sections.stats && (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/[0.04] p-3 text-center">
                  <div className="text-[10px] uppercase text-slate-400">Completed</div>
                  <div className="text-lg font-bold text-white">
                    {profileModal.sections.stats.overview.completedCount ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-3 text-center">
                  <div className="text-[10px] uppercase text-slate-400">Episodes</div>
                  <div className="text-lg font-bold text-white">
                    {profileModal.sections.stats.overview.episodesWatched ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.04] p-3 text-center">
                  <div className="text-[10px] uppercase text-slate-400">Avg Rating</div>
                  <div className="text-lg font-bold text-amber-300">
                    {profileModal.sections.stats.overview.averageRating ?? '—'}
                  </div>
                </div>
              </div>
            )}

            {profileModal.sections.favorites && profileModal.sections.favorites.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Favorites</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {profileModal.sections.favorites.slice(0, 9).map((a, idx) => (
                    <div key={idx} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-2 text-xs">
                      <div className="truncate font-bold text-white">{String(a.title || '')}</div>
                      <div className="text-[10px] text-violet-300">
                        {a.tier ? `Tier ${a.tier}` : ''} {a.rating ? `· ★ ${a.rating}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Object.keys(profileModal.sections).length === 0 && (
              <p className="text-xs text-slate-400">
                This user has not opted into sharing any specific profile sections yet.
              </p>
            )}
          </div>
        )}
      </SheetModal>
    </div>
  );
}
