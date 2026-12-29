import React, { useEffect, useState, useCallback, useMemo } from 'react';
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
} from 'lucide-react';
import { api } from '../api';
import { MoonlitSelect, type MoonlitSelectOption } from '../components/MoonlitSelect';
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

  const animeOptions = useMemo<MoonlitSelectOption[]>(() => {
    return libraryItems.slice(0, 300).map((a) => ({
      value: String(a.id),
      label: a.title,
      imageUrl: a.poster_url || null,
      description: [a.format, a.release_year].filter(Boolean).join(' · '),
    }));
  }, [libraryItems]);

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
      setStatusMsg({ ok: true, text: 'Privacy preferences saved.' });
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
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6">
      <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Friends &amp; Lists
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Opt-in sharing. Profiles start private and personal diary notes are never exposed.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Social sections"
          className="grid w-full grid-cols-3 rounded-xl border border-white/[0.09] bg-white/[0.03] p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
          {(
            [
              { id: 'friends' as const, label: 'Friends', icon: Users },
              { id: 'shared_lists' as const, label: 'Shared lists', icon: ListChecks },
              { id: 'privacy' as const, label: 'Privacy', icon: Shield },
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
                className={`ac-press inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors sm:rounded-full ${
                  subTab === t.id ? 'bg-white text-[#060711]' : 'text-slate-400 hover:text-white'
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
            <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
              <h2 className="font-display text-sm font-semibold text-white">Find people</h2>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Username"
                    className="h-10 w-full rounded-xl border border-white/[0.09] bg-white/[0.03] pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="ac-press h-10 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#060711] hover:bg-slate-200"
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
                            className="ac-press rounded-lg bg-white/[0.05] p-2 text-slate-300 hover:bg-white/[0.1] hover:text-white"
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
                            className="ac-press inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1.5 text-[11px] font-medium text-violet-100 hover:bg-violet-500/30"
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

            <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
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
                          className="ac-press rounded-lg bg-white px-2.5 py-1.5 text-[#060711] hover:bg-slate-200"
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
                          className="ac-press rounded-lg bg-white/[0.06] p-1.5 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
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
            <section className="rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">Friends</h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {overview?.friends.length || 0}
                </span>
              </div>
              {loading && !overview ? (
                <div className="ac-skeleton h-28 rounded-xl" />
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
                          className="ac-press inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-xs font-medium text-white hover:bg-white/[0.14]"
                        >
                          <Eye className="h-3.5 w-3.5" /> Taste match
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.removeFriend(f.user.id);
                            loadAll();
                          }}
                          className="ac-press min-h-[36px] rounded-lg px-2.5 text-xs text-slate-400 hover:bg-white/[0.05] hover:text-white"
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
                          className="ac-press inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs text-slate-400 hover:bg-rose-500/15 hover:text-rose-200"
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
              <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
                <h3 className="text-xs font-medium text-slate-400">Blocked users</h3>
                <div className="flex flex-wrap gap-2">
                  {overview.blockedUsers.map((b) => (
                    <div
                      key={b.friendship_id}
                      className="inline-flex items-center gap-2 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-200"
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
              className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5"
            >
              <h2 className="font-display text-sm font-semibold text-white">New shared list</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="List name"
                  className="h-10 flex-1 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                />
                <button
                  type="submit"
                  className="ac-press inline-flex h-10 items-center gap-1 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#060711] hover:bg-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" /> Create
                </button>
              </div>
            </form>

            <section className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
              <h3 className="mb-2 text-xs font-medium text-slate-400">Your lists</h3>
              <div className="divide-y divide-white/[0.06]">
                {sharedLists.ownedLists.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedListId(l.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs transition-colors ${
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

            <section className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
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
                          className="ac-press rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#060711]"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.respondSharedListInvite(l.id, false);
                            loadAll();
                          }}
                          className="ac-press rounded-lg bg-white/[0.06] px-3 py-1.5 text-[11px] text-slate-300"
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
              <div className="space-y-5 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5">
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
                      className="ac-press min-h-[40px] rounded-xl bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200 disabled:opacity-40"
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
                            <img src={it.poster_url} alt="" className="h-12 w-9 rounded-md object-cover" />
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
                            className="ac-press rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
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
                        className="h-10 min-w-[160px] flex-1 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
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
                        className="ac-press h-10 rounded-xl bg-white px-4 text-xs font-semibold text-[#060711] hover:bg-slate-200"
                      >
                        Invite
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {listDetail.members.map((m) => (
                      <div
                        key={m.id}
                        className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs"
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
                        className="h-9 flex-1 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs text-white placeholder-slate-500 focus:border-violet-400/60 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!commentBody.trim()) return;
                          await api.addSharedListComment(listDetail.list.id, commentBody.trim());
                          setCommentBody('');
                          loadListDetail(listDetail.list.id);
                        }}
                        className="ac-press h-9 rounded-xl bg-white/[0.08] px-3 text-xs font-medium text-white hover:bg-white/[0.15]"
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
              <div className="flex h-64 items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0B0D1C] px-6 text-center text-xs text-slate-400">
                Select a shared list to view entries, collaborators, and notes.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== PRIVACY TAB ==================== */}
      {subTab === 'privacy' && (
        <section className="max-w-2xl space-y-6 rounded-2xl border border-white/[0.08] bg-[#0B0D1C] p-5 sm:p-6">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Profile visibility</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Your private anime diary, personal notes, watch timestamps, and media-server credentials are never shared in any visibility mode.
            </p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            {(
              [
                { id: 'private' as const, label: 'Private', desc: 'Only you can view your profile.', icon: Lock },
                { id: 'friends' as const, label: 'Friends', desc: 'Accepted friends see enabled sections.', icon: UserCheck },
                { id: 'public' as const, label: 'Public', desc: 'Signed-in members see enabled sections.', icon: Globe },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = visibility === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleUpdatePrivacy(opt.id, sections)}
                  className={`ac-press flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors ${
                    active
                      ? 'border-violet-400/60 bg-violet-500/15 text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? 'text-violet-300' : 'text-slate-400'}`} />
                  <div className="text-xs font-semibold text-white">{opt.label}</div>
                  <p className="text-[11px] text-slate-400">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="divide-y divide-white/[0.06] border-t border-white/[0.07] pt-4">
            <div className="pb-2 text-xs font-medium text-slate-400">Sections shared when visible</div>
            {(
              [
                ['favorites', 'Favorite anime (S-tier & top rated)'],
                ['tiers', 'Tier list board'],
                ['stats', 'Aggregate viewing statistics'],
                ['watchlist', 'Watching & planned watchlist'],
                ['goals', 'Annual completion goals'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex min-h-[44px] cursor-pointer items-center justify-between py-2 text-xs text-slate-200"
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

      {/* PUBLIC PROFILE SHEET */}
      <SheetModal
        open={Boolean(profileModal)}
        onClose={() => setProfileModal(null)}
        ariaLabel="Friend Profile"
        maxWidthClass="max-w-xl"
      >
        {profileModal && (
          <div className="ac-scroll-contain pb-safe flex-1 space-y-5 overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-white">{profileModal.profile.display_name}</h2>
                <p className="text-xs text-slate-400">@{profileModal.profile.username}</p>
                {profileModal.profile.bio && (
                  <p className="mt-1.5 text-xs text-slate-300">{profileModal.profile.bio}</p>
                )}
              </div>
              {profileModal.taste_compatibility && (
                <div className="shrink-0 text-right">
                  <div className="text-[11px] text-violet-300">Taste overlap</div>
                  <div className="font-display text-2xl font-bold text-white tabular-nums">
                    {profileModal.taste_compatibility.compatibilityPct}%
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {profileModal.taste_compatibility.sharedAnimeCount} shared
                  </div>
                </div>
              )}
            </div>

            {profileModal.sections.stats && (
              <div className="grid grid-cols-3 divide-x divide-white/[0.07] rounded-xl border border-white/[0.07] bg-white/[0.02] py-3 text-center">
                <div>
                  <div className="text-[11px] text-slate-400">Completed</div>
                  <div className="mt-0.5 font-display text-lg font-semibold text-white tabular-nums">
                    {profileModal.sections.stats.overview.completedCount ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Episodes</div>
                  <div className="mt-0.5 font-display text-lg font-semibold text-white tabular-nums">
                    {profileModal.sections.stats.overview.episodesWatched ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Avg rating</div>
                  <div className="mt-0.5 font-display text-lg font-semibold text-amber-300 tabular-nums">
                    {profileModal.sections.stats.overview.averageRating ?? '—'}
                  </div>
                </div>
              </div>
            )}

            {profileModal.sections.favorites && profileModal.sections.favorites.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-slate-400">Favorites</h3>
                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
                  {profileModal.sections.favorites.slice(0, 9).map((a, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <span className="truncate font-medium text-white">{String(a.title || '')}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {a.tier ? `Tier ${a.tier}` : ''} {a.rating ? `· ★ ${a.rating}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Object.keys(profileModal.sections).length === 0 && (
              <p className="text-xs text-slate-400">
                This user hasn&apos;t shared any profile sections yet.
              </p>
            )}
          </div>
        )}
      </SheetModal>
    </div>
  );
}
