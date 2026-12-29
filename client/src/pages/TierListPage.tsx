import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { LoadError } from '../components/LoadError';
import {
  Sparkles,
  Image as ImageIcon,
  Download,
  Swords,
  Undo2,
  Search,
  ChevronLeft,
  ChevronRight,
  Info,
  X,
  GripVertical,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import { api } from '../api';
import { getCachedValue, setCachedValue } from '../hooks/useSwrCache';
import type { TierBoardResponse, TierKey, ScoredAnime, AuthUser } from '../types';
import { TasteFitBars } from '../components/TierBadges';
import { TierExportModal } from '../components/TierExportModal';
import { HeadToHeadModal } from '../components/HeadToHeadModal';

const TIER_META: Record<TierKey, { label: string; subtitle: string; bg: string; chipBg: string; ring: string }> = {
  S: { label: 'S', subtitle: 'Peak favorites', bg: 'bg-amber-400 text-[#07090D]', chipBg: 'bg-amber-400/20 text-amber-300 ring-amber-400/40', ring: 'ring-amber-400/60' },
  'A+': { label: 'A+', subtitle: 'Strong loves', bg: 'bg-emerald-400 text-[#07090D]', chipBg: 'bg-emerald-400/20 text-emerald-300 ring-emerald-400/40', ring: 'ring-emerald-400/55' },
  A: { label: 'A', subtitle: 'Good w/ caveats', bg: 'bg-sky-400 text-[#07090D]', chipBg: 'bg-sky-400/20 text-sky-300 ring-sky-400/40', ring: 'ring-sky-400/50' },
  B: { label: 'B', subtitle: 'Mild friction', bg: 'bg-orange-400 text-[#07090D]', chipBg: 'bg-orange-400/20 text-orange-300 ring-orange-400/40', ring: 'ring-orange-400/50' },
  C: { label: 'C', subtitle: 'Not a fit', bg: 'bg-slate-400 text-[#07090D]', chipBg: 'bg-slate-400/20 text-slate-200 ring-slate-400/40', ring: 'ring-slate-400/45' },
  DROPPED: { label: 'DROP', subtitle: 'Hard negatives', bg: 'bg-rose-500 text-white', chipBg: 'bg-rose-500/20 text-rose-300 ring-rose-500/40', ring: 'ring-rose-500/55' },
};

const TRAY_WINDOW_SIZE = 48;

interface UndoAction {
  animeId: number;
  title: string;
  prevTier: TierKey | null;
  prevOrder: number[];
  targetTier: TierKey | null;
}

interface TouchDragState {
  anime: ScoredAnime;
  fromTier: TierKey | null;
}

interface TierPosterTileProps {
  anime: ScoredAnime;
  tierKey: TierKey;
  isSelected: boolean;
  isBeingTouchDragged: boolean;
  isInsertBefore: boolean;
  onDragStartPoster: (anime: ScoredAnime, fromTier: TierKey) => void;
  onDragEndPoster: () => void;
  onDragOverPoster: (tierKey: TierKey, animeId: number) => void;
  onDropOnPoster: (tierKey: TierKey, beforeAnimeId: number) => void;
  onTouchStartPoster: (e: React.TouchEvent, anime: ScoredAnime, fromTier: TierKey) => void;
  onTouchMoveBeforeLift: (e: React.TouchEvent) => void;
  onCancelHold: () => void;
  onClickPoster: (anime: ScoredAnime, tierKey: TierKey, isSelected: boolean) => void;
  onDoubleClickPoster: (anime: ScoredAnime) => void;
}

const TierPosterTile = React.memo(function TierPosterTile({
  anime,
  tierKey,
  isSelected,
  isBeingTouchDragged,
  isInsertBefore,
  onDragStartPoster,
  onDragEndPoster,
  onDragOverPoster,
  onDropOnPoster,
  onTouchStartPoster,
  onTouchMoveBeforeLift,
  onCancelHold,
  onClickPoster,
  onDoubleClickPoster,
}: TierPosterTileProps) {
  return (
    <div
      data-drop-tier={tierKey}
      data-drop-anime-id={anime.id}
      draggable
      onDragStart={(e) => {
        onDragStartPoster(anime, tierKey);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={onDragEndPoster}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDragOverPoster(tierKey, anime.id);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDropOnPoster(tierKey, anime.id);
      }}
      onTouchStart={(e) => onTouchStartPoster(e, anime, tierKey)}
      onTouchMove={onTouchMoveBeforeLift}
      onTouchEnd={onCancelHold}
      onTouchCancel={onCancelHold}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => onClickPoster(anime, tierKey, isSelected)}
      onDoubleClick={() => onDoubleClickPoster(anime)}
      className={`group relative aspect-[2/3] w-full select-none cursor-grab overflow-hidden rounded-xl bg-slate-900 active:cursor-grabbing sm:h-[120px] sm:w-[84px] sm:aspect-auto ${
        isBeingTouchDragged
          ? 'opacity-40'
          : isSelected
          ? 'z-10 ring-2 ring-white'
          : 'ring-1 ring-white/10 hover:ring-white/35'
      } ${isInsertBefore ? 'ring-2 ring-violet-400' : ''}`}
    >
      {/* Zero-layout-shift insertion indicator bar */}
      {isInsertBefore && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-20 w-1 bg-violet-400" />
      )}
      {anime.poster_url ? (
        <img
          src={anime.poster_url}
          alt={anime.title}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="pointer-events-none h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full items-center justify-center p-2 text-center text-[11px] font-medium text-slate-400">
          {anime.title}
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/45 to-transparent px-2 pb-1.5 pt-7 sm:px-1.5 sm:pb-1 sm:pt-5">
        <p className="line-clamp-2 text-[11px] font-bold leading-tight text-white sm:text-[9px]">
          {anime.title}
        </p>
      </div>
    </div>
  );
});

interface TierRowProps {
  tierKey: TierKey;
  items: ScoredAnime[];
  isDropTarget: boolean;
  selectedId: number | null;
  hasSelected: boolean;
  selectedTitle: string | null;
  touchDraggedId: number | null;
  insertBeforeId: number | null;
  onSelectTierHeader: (tierKey: TierKey) => void;
  onDragOverRow: (tierKey: TierKey) => void;
  onDragLeaveRow: (tierKey: TierKey) => void;
  onDropRow: (tierKey: TierKey) => void;
  onDragStartPoster: (anime: ScoredAnime, fromTier: TierKey) => void;
  onDragEndPoster: () => void;
  onDragOverPoster: (tierKey: TierKey, animeId: number) => void;
  onDropOnPoster: (tierKey: TierKey, beforeAnimeId: number) => void;
  onTouchStartPoster: (e: React.TouchEvent, anime: ScoredAnime, fromTier: TierKey) => void;
  onTouchMoveBeforeLift: (e: React.TouchEvent) => void;
  onCancelHold: () => void;
  onClickPoster: (anime: ScoredAnime, tierKey: TierKey, isSelected: boolean) => void;
  onDoubleClickPoster: (anime: ScoredAnime) => void;
}

const TierRow = React.memo(function TierRow({
  tierKey,
  items,
  isDropTarget,
  selectedId,
  hasSelected,
  selectedTitle,
  touchDraggedId,
  insertBeforeId,
  onSelectTierHeader,
  onDragOverRow,
  onDragLeaveRow,
  onDropRow,
  onDragStartPoster,
  onDragEndPoster,
  onDragOverPoster,
  onDropOnPoster,
  onTouchStartPoster,
  onTouchMoveBeforeLift,
  onCancelHold,
  onClickPoster,
  onDoubleClickPoster,
}: TierRowProps) {
  const meta = TIER_META[tierKey];
  return (
    <div
      data-drop-tier={tierKey}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOverRow(tierKey);
      }}
      onDragLeave={() => onDragLeaveRow(tierKey)}
      onDrop={(e) => {
        e.preventDefault();
        onDropRow(tierKey);
      }}
      className={`flex flex-col overflow-hidden rounded-3xl border [contain:layout_style_paint] sm:min-h-[118px] sm:flex-row ${
        isDropTarget
          ? `border-violet-400 bg-violet-500/15 ring-2 ${meta.ring}`
          : 'border-white/[0.09] bg-surface/90 shadow-glass'
      }`}
    >
      {/* Tier Header */}
      <button
        type="button"
        onClick={() => onSelectTierHeader(tierKey)}
        className={`flex items-center justify-between px-4 py-2.5 sm:w-24 sm:shrink-0 sm:flex-col sm:justify-center sm:px-2 sm:py-0 ${meta.bg} ${
          hasSelected ? 'cursor-pointer brightness-110' : 'cursor-default'
        }`}
      >
        <div className="flex items-baseline gap-2 sm:flex-col sm:items-center sm:gap-0">
          <span className="font-display text-base font-extrabold tracking-wide sm:text-2xl">
            {meta.label}
          </span>
          <span className="text-[11px] font-semibold opacity-80 sm:hidden">
            {meta.subtitle}
          </span>
        </div>
        <span className="rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-bold sm:mt-0.5 sm:bg-transparent sm:px-0 sm:py-0 sm:text-[10px] sm:opacity-75">
          {items.length} {items.length === 1 ? 'show' : 'shows'}
        </span>
      </button>

      {/* Poster Grid */}
      <div className="flex-1 p-3">
        {items.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500 sm:px-2 sm:py-8 sm:text-left">
            {selectedTitle
              ? `Tap the ${meta.label} bar to place "${selectedTitle}" here`
              : 'Drag or hold any poster to drop here'}
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
            {items.map((anime) => (
              <TierPosterTile
                key={anime.id}
                anime={anime}
                tierKey={tierKey}
                isSelected={selectedId === anime.id}
                isBeingTouchDragged={touchDraggedId === anime.id}
                isInsertBefore={insertBeforeId === anime.id}
                onDragStartPoster={onDragStartPoster}
                onDragEndPoster={onDragEndPoster}
                onDragOverPoster={onDragOverPoster}
                onDropOnPoster={onDropOnPoster}
                onTouchStartPoster={onTouchStartPoster}
                onTouchMoveBeforeLift={onTouchMoveBeforeLift}
                onCancelHold={onCancelHold}
                onClickPoster={onClickPoster}
                onDoubleClickPoster={onDoubleClickPoster}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

interface Props {
  user: AuthUser;
  refreshKey: number;
  exportPngTrigger?: number;
  onOpenDetail: (anime: ScoredAnime) => void;
  onOpenTasteExport: () => void;
  onTierChanged: (msg?: string, undoFn?: () => Promise<void>) => void;
}

export function TierListPage({
  user,
  refreshKey,
  exportPngTrigger = 0,
  onOpenDetail,
  onOpenTasteExport,
  onTierChanged,
}: Props) {
  const [data, setData] = useState<TierBoardResponse | null>(() => getCachedValue<TierBoardResponse>('tiers') ?? null);
  const [loading, setLoading] = useState(() => !getCachedValue('tiers'));

  // Desktop HTML5 drag state — mirrored in refs so repetitive dragover events NEVER spam React renders!
  const dragItemRef = useRef<{ anime: ScoredAnime; fromTier: TierKey | null } | null>(null);
  const dragOverTierRef = useRef<TierKey | 'TRAY' | null>(null);
  const dragOverAnimeIdRef = useRef<number | null>(null);
  const [dragOverTier, setDragOverTier] = useState<TierKey | 'TRAY' | null>(null);
  const [dragOverAnimeId, setDragOverAnimeId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);

  // iOS / Touch Hold-and-Drag state (native touch events, works on iOS Safari & PWA!)
  const [touchDrag, setTouchDrag] = useState<TouchDragState | null>(null);
  const touchDragRef = useRef<TouchDragState | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const currentTargetRef = useRef<{ tier: TierKey | 'TRAY' | null; animeId: number | null }>({
    tier: null,
    animeId: null,
  });
  const hitTestFrameRef = useRef<number | null>(null);
  const hitTestPendingRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);
  const touchDragActiveRef = useRef(false);
  const suppressNextClickRef = useRef(false);

  // Tap-to-place state
  const [selected, setSelected] = useState<{ anime: ScoredAnime; currentTier: TierKey | null } | null>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  // Unranked Tray state
  const [trayTab, setTrayTab] = useState<'watchlist' | 'watched' | 'all'>('watchlist');
  const [traySearch, setTraySearch] = useState('');
  const [trayCollapsed, setTrayCollapsed] = useState(false);
  const [mobileTrayOpen, setMobileTrayOpen] = useState(false);
  const [trayLimit, setTrayLimit] = useState(TRAY_WINDOW_SIZE);

  // Undo history & persistence feedback
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Modals (mounted lazily ONLY when open to keep Tier List renders zero-cost!)
  const [exportPngOpen, setExportPngOpen] = useState(false);
  const [duelOpen, setDuelOpen] = useState(false);
  const [dnaGenre, setDnaGenre] = useState('romance');

  const dataRef = useRef<TierBoardResponse | null>(data);
  const updateData = useCallback(
    (next: TierBoardResponse | ((prev: TierBoardResponse | null) => TierBoardResponse | null)) => {
      const resolved = typeof next === 'function' ? next(dataRef.current) : next;
      dataRef.current = resolved;
      if (resolved) setCachedValue('tiers', resolved);
      setData(resolved);
    },
    []
  );
  const moveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const moveSeqRef = useRef(0);

  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await api.getTiers();
      updateData(res);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [updateData]);

  const lastExportTriggerRef = useRef(exportPngTrigger);
  useEffect(() => {
    if (exportPngTrigger > lastExportTriggerRef.current) {
      lastExportTriggerRef.current = exportPngTrigger;
      setExportPngOpen(true);
    }
  }, [exportPngTrigger]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    setTrayLimit(TRAY_WINDOW_SIZE);
  }, [trayTab, traySearch]);

  const setDragOverTierGuarded = useCallback((next: TierKey | 'TRAY' | null) => {
    if (dragOverTierRef.current !== next) {
      dragOverTierRef.current = next;
      setDragOverTier(next);
    }
  }, []);

  const setDragOverAnimeGuarded = useCallback((next: number | null) => {
    if (dragOverAnimeIdRef.current !== next) {
      dragOverAnimeIdRef.current = next;
      setDragOverAnimeId(next);
    }
  }, []);

  const clearDragHover = useCallback(() => {
    setDragOverTierGuarded(null);
    setDragOverAnimeGuarded(null);
  }, [setDragOverTierGuarded, setDragOverAnimeGuarded]);

  const placeAnime = useCallback(
    async (
      anime: ScoredAnime,
      fromTier: TierKey | null,
      targetTier: TierKey | null,
      beforeAnimeId?: number | null,
      skipUndo = false
    ) => {
      const currentData = dataRef.current;
      if (!currentData) return;

      const prevOrder = fromTier ? (currentData.board[fromTier] || []).map((a) => a.id) : [];

      const nextBoard = { ...currentData.board };
      if (fromTier) {
        nextBoard[fromTier] = (nextBoard[fromTier] || []).filter((a) => a.id !== anime.id);
      } else {
        nextBoard.UNRANKED_WATCHED = (nextBoard.UNRANKED_WATCHED || []).filter((a) => a.id !== anime.id);
        nextBoard.UNRANKED_WATCHLIST = (nextBoard.UNRANKED_WATCHLIST || []).filter((a) => a.id !== anime.id);
      }

      if (targetTier) {
        const destList = (nextBoard[targetTier] || []).filter((a) => a.id !== anime.id);
        const updatedAnime = { ...anime, tier: targetTier };
        if (beforeAnimeId && beforeAnimeId !== anime.id) {
          const idx = destList.findIndex((a) => a.id === beforeAnimeId);
          if (idx >= 0) destList.splice(idx, 0, updatedAnime);
          else destList.push(updatedAnime);
        } else {
          destList.push(updatedAnime);
        }
        nextBoard[targetTier] = destList;
      } else {
        const unranked = { ...anime, tier: null };
        if (anime.watch_status === 'completed') {
          nextBoard.UNRANKED_WATCHED = [unranked, ...(nextBoard.UNRANKED_WATCHED || [])];
        } else {
          nextBoard.UNRANKED_WATCHLIST = [unranked, ...(nextBoard.UNRANKED_WATCHLIST || [])];
        }
      }

      updateData({ ...currentData, board: nextBoard });
      setSelected(null);

      if (!skipUndo) {
        setUndoStack((s) => [
          ...s.slice(-14),
          { animeId: anime.id, title: anime.title, prevTier: fromTier, prevOrder, targetTier },
        ]);
      }

      const seq = ++moveSeqRef.current;
      const normalizedBeforeId = beforeAnimeId && beforeAnimeId !== anime.id ? beforeAnimeId : null;
      const send = async () => {
        try {
          setSaveError(null);
          const res = await api.moveTier(anime.id, targetTier, normalizedBeforeId);
          if (seq === moveSeqRef.current) {
            updateData((prev) => (prev ? { ...prev, board: res.board, summary: res.summary } : prev));
            const undoMove = skipUndo
              ? undefined
              : async () => {
                  let restored = await api.moveTier(anime.id, fromTier);
                  if (fromTier && prevOrder.length > 0) {
                    restored = await api.reorderTier(fromTier, prevOrder);
                  }
                  updateData((prev) =>
                    prev ? { ...prev, board: restored.board, summary: restored.summary } : prev
                  );
                };
            onTierChanged(
              targetTier ? `Placed "${anime.title}" in ${targetTier}` : `Moved "${anime.title}" back to Tray`,
              undoMove
            );
          }
        } catch (err) {
          if (seq === moveSeqRef.current) {
            setSaveError(
              err instanceof Error
                ? `Could not save tier change: ${err.message}. Board restored.`
                : 'Could not save tier change. Board restored.'
            );
            await load();
            onTierChanged();
          }
        }
      };
      moveQueueRef.current = moveQueueRef.current.then(send, send);
    },
    [onTierChanged, load, updateData]
  );

  // === Stable Memoized Row & Poster Handlers ===
  const handleDragStartPoster = useCallback((anime: ScoredAnime, fromTier: TierKey) => {
    dragItemRef.current = { anime, fromTier };
    setDraggingId(anime.id);
  }, []);

  const handleDragEndPoster = useCallback(() => {
    dragItemRef.current = null;
    setDraggingId(null);
    clearDragHover();
  }, [clearDragHover]);

  const handleDragOverRow = useCallback(
    (tierKey: TierKey) => {
      setDragOverTierGuarded(tierKey);
    },
    [setDragOverTierGuarded]
  );

  const handleDragLeaveRow = useCallback(
    (tierKey: TierKey) => {
      if (dragOverTierRef.current === tierKey) {
        setDragOverTierGuarded(null);
      }
    },
    [setDragOverTierGuarded]
  );

  const handleDropRow = useCallback(
    (tierKey: TierKey) => {
      const item = dragItemRef.current;
      const beforeId = dragOverAnimeIdRef.current;
      dragItemRef.current = null;
      setDraggingId(null);
      clearDragHover();
      if (item) {
        placeAnime(item.anime, item.fromTier, tierKey, beforeId);
      }
    },
    [clearDragHover, placeAnime]
  );

  const handleDragOverPoster = useCallback(
    (tierKey: TierKey, animeId: number) => {
      setDragOverTierGuarded(tierKey);
      setDragOverAnimeGuarded(animeId);
    },
    [setDragOverTierGuarded, setDragOverAnimeGuarded]
  );

  const handleDropOnPoster = useCallback(
    (tierKey: TierKey, beforeAnimeId: number) => {
      const item = dragItemRef.current;
      dragItemRef.current = null;
      setDraggingId(null);
      clearDragHover();
      if (item) {
        placeAnime(item.anime, item.fromTier, tierKey, beforeAnimeId);
      }
    },
    [clearDragHover, placeAnime]
  );

  const handleSelectTierHeader = useCallback(
    (tierKey: TierKey) => {
      const cur = selectedRef.current;
      if (cur) {
        placeAnime(cur.anime, cur.currentTier, tierKey);
      }
    },
    [placeAnime]
  );

  const handleClickPoster = useCallback((anime: ScoredAnime, tierKey: TierKey, isSelected: boolean) => {
    if (suppressNextClickRef.current) return;
    setSelected(isSelected ? null : { anime, currentTier: tierKey });
  }, []);

  // === Native iOS/Touch Hold-and-Drag Handlers ===
  const cancelHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const startTouchWatch = useCallback(
    (e: React.TouchEvent, anime: ScoredAnime, fromTier: TierKey | null, closeTrayOnLift = false) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchOriginRef.current = { x: t.clientX, y: t.clientY };
      touchDragActiveRef.current = false;
      cancelHoldTimer();

      holdTimerRef.current = window.setTimeout(() => {
        touchDragActiveRef.current = true;
        suppressNextClickRef.current = true;
        if (closeTrayOnLift) setMobileTrayOpen(false);
        setSelected(null);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(15);
          } catch {}
        }
        const nextDrag = { anime, fromTier };
        touchDragRef.current = nextDrag;
        lastPointerRef.current = { x: t.clientX, y: t.clientY };
        currentTargetRef.current = { tier: null, animeId: null };
        setTouchDrag(nextDrag);
      }, 170);
    },
    [cancelHoldTimer]
  );

  const handleTouchStartRanked = useCallback(
    (e: React.TouchEvent, anime: ScoredAnime, fromTier: TierKey) => {
      startTouchWatch(e, anime, fromTier, false);
    },
    [startTouchWatch]
  );

  const runHitTest = useCallback(() => {
    hitTestPendingRef.current = false;
    hitTestFrameRef.current = null;
    const { x, y } = lastPointerRef.current;
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const posterEl = el?.closest('[data-drop-anime-id]') as HTMLElement | null;
    const tierEl = el?.closest('[data-drop-tier]') as HTMLElement | null;
    const tierVal = (tierEl?.getAttribute('data-drop-tier') as TierKey | 'TRAY' | null) || null;
    const animeId = posterEl ? Number(posterEl.getAttribute('data-drop-anime-id')) : null;
    if (tierVal !== currentTargetRef.current.tier) {
      currentTargetRef.current.tier = tierVal;
      setDragOverTierGuarded(tierVal);
    }
    if (animeId !== currentTargetRef.current.animeId) {
      currentTargetRef.current.animeId = animeId;
      setDragOverAnimeGuarded(animeId);
    }
  }, [setDragOverTierGuarded, setDragOverAnimeGuarded]);

  const isTouchDragging = touchDrag !== null;

  useEffect(() => {
    if (!isTouchDragging) return;

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      const t = e.touches[0];
      lastPointerRef.current = { x: t.clientX, y: t.clientY };
      if (ghostRef.current) {
        ghostRef.current.style.transform = `translate3d(${t.clientX}px, ${t.clientY}px, 0) translate(-50%, -60%)`;
      }
      if (!hitTestPendingRef.current) {
        hitTestPendingRef.current = true;
        hitTestFrameRef.current = window.requestAnimationFrame(runHitTest);
      }

      if (t.clientY < 90) window.scrollBy(0, -10);
      else if (t.clientY > window.innerHeight - 110) window.scrollBy(0, 10);
    };

    const onTouchEnd = () => {
      if (hitTestPendingRef.current) runHitTest();
      const currentDrag = touchDragRef.current;
      const target = currentTargetRef.current.tier;
      const beforeId = currentTargetRef.current.animeId;

      if (hitTestFrameRef.current !== null) {
        window.cancelAnimationFrame(hitTestFrameRef.current);
        hitTestFrameRef.current = null;
      }
      hitTestPendingRef.current = false;
      currentTargetRef.current = { tier: null, animeId: null };
      touchDragRef.current = null;
      setTouchDrag(null);
      clearDragHover();
      touchDragActiveRef.current = false;

      if (currentDrag && target) {
        if (target === 'TRAY') {
          if (currentDrag.fromTier) {
            placeAnime(currentDrag.anime, currentDrag.fromTier, null);
          }
        } else {
          placeAnime(currentDrag.anime, currentDrag.fromTier, target, beforeId);
        }
      }
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 80);
    };

    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    return () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      if (hitTestFrameRef.current !== null) {
        window.cancelAnimationFrame(hitTestFrameRef.current);
        hitTestFrameRef.current = null;
      }
      hitTestPendingRef.current = false;
    };
  }, [isTouchDragging, placeAnime, runHitTest, clearDragHover]);

  const handleTouchMoveBeforeLift = useCallback(
    (e: React.TouchEvent) => {
      if (touchDragActiveRef.current || !touchOriginRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dist = Math.hypot(t.clientX - touchOriginRef.current.x, t.clientY - touchOriginRef.current.y);
      if (dist > 10) {
        cancelHoldTimer();
      }
    },
    [cancelHoldTimer]
  );

  const handleUndo = useCallback(async () => {
    if (!undoStack.length || !dataRef.current) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));

    try {
      let res = await api.moveTier(last.animeId, last.prevTier);
      if (last.prevTier && last.prevOrder.length > 0) {
        res = await api.reorderTier(last.prevTier, last.prevOrder);
      }
      updateData((prev) => (prev ? { ...prev, board: res.board, summary: res.summary } : prev));
      onTierChanged(`Undid move for "${last.title}"`);
    } catch {
      await load();
      onTierChanged();
    }
  }, [undoStack, onTierChanged, load, updateData]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && undoStack.length > 0) {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoStack.length, handleUndo]);

  const nudgeSelected = async (dir: -1 | 1) => {
    const currentData = dataRef.current;
    if (!selected || !selected.currentTier || !currentData) return;
    const tier = selected.currentTier;
    const list = [...(currentData.board[tier] || [])];
    const idx = list.findIndex((a) => a.id === selected.anime.id);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
    updateData({ ...currentData, board: { ...currentData.board, [tier]: list } });
    try {
      const res = await api.reorderTier(tier, list.map((a) => a.id));
      updateData((prev) => (prev ? { ...prev, board: res.board, summary: res.summary } : prev));
      onTierChanged();
    } catch {
      await load();
      onTierChanged();
    }
  };

  const totalUnranked =
    (data?.board.UNRANKED_WATCHLIST?.length || 0) + (data?.board.UNRANKED_WATCHED?.length || 0);

  const trayItems = useMemo(() => {
    if (!data) return [];
    const watched = data.board.UNRANKED_WATCHED || [];
    const watchlist = data.board.UNRANKED_WATCHLIST || [];
    let base =
      trayTab === 'watched' ? watched : trayTab === 'watchlist' ? watchlist : [...watched, ...watchlist];
    const q = traySearch.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (a) => a.title.toLowerCase().includes(q) || (a.genres || []).some((g) => g.toLowerCase().includes(q))
      );
    }
    return base;
  }, [data, trayTab, traySearch]);

  const visibleTrayItems = useMemo(
    () => (traySearch.trim() ? trayItems : trayItems.slice(0, trayLimit)),
    [trayItems, traySearch, trayLimit]
  );

  const dnaProfile = useMemo(
    () => data?.genreProfiles?.find((p) => p.key === dnaGenre),
    [data?.genreProfiles, dnaGenre]
  );

  const idealBars = useMemo(() => {
    if (!data) return [];
    const romanceFallback: Record<string, number> = {
      romance_pacing: 9.0,
      post_confession: 8.5,
      chemistry: 9.4,
      atmosphere: 8.8,
      emotional_payoff: 9.2,
      cringe_risk: 2.0,
    };
    const dnaDims = data.summary.idealDimsByGenre?.[dnaGenre] || {};
    return dnaProfile?.dimDefs?.length
      ? dnaProfile.dimDefs.map((def) => ({
          key: def.key,
          label: dnaGenre === 'romance' && def.key === 'cringe_risk' ? 'Max Cringe Tolerance' : def.label,
          value:
            dnaDims[def.key] ??
            (dnaGenre === 'romance'
              ? romanceFallback[def.key] ?? 8.2
              : def.inverted
              ? 2.0
              : 8.2),
          inverted: def.inverted,
        }))
      : [
          { key: 'romance_pacing', label: 'Romance Pacing', value: dnaDims.romance_pacing ?? 8.5, inverted: false },
          { key: 'post_confession', label: 'Post-Confession', value: dnaDims.post_confession ?? 8.0, inverted: false },
          { key: 'chemistry', label: 'Chemistry', value: dnaDims.chemistry ?? 9.2, inverted: false },
          { key: 'atmosphere', label: 'Atmosphere', value: dnaDims.atmosphere ?? 8.6, inverted: false },
          { key: 'emotional_payoff', label: 'Emotional Payoff', value: dnaDims.emotional_payoff ?? 9.0, inverted: false },
          { key: 'cringe_risk', label: 'Max Cringe Tolerance', value: dnaDims.cringe_risk ?? 2.2, inverted: true },
        ];
  }, [data, dnaGenre, dnaProfile]);

  if (!data && loadError) {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl px-4 sm:px-6">
        <LoadError
          what="your tier list"
          detail={loadError}
          onRetry={() => {
            setLoading(true);
            load();
          }}
        />
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="pt-nav-safe mx-auto max-w-6xl space-y-4 px-4 sm:px-6">
        <div className="ac-skeleton h-10 w-60 rounded-2xl" />
        <div className="ac-skeleton h-28 rounded-2xl" />
        <div className="ac-skeleton h-28 rounded-2xl" />
        <div className="ac-skeleton h-28 rounded-2xl" />
      </div>
    );
  }

  const activeDraggingId = draggingId ?? touchDrag?.anime.id ?? null;

  return (
    <div className="ac-view-enter pt-nav-safe mx-auto max-w-6xl space-y-5 overflow-x-clip px-4 pb-32 sm:space-y-6 sm:px-6 sm:pb-48">
      {/* Header & Power Toolbar */}
      <div className="flex flex-col gap-3 border-b border-white/[0.07] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Tier List
          </h1>
          <p className="mt-1 text-xs text-slate-400 sm:text-sm">
            <span className="sm:hidden">Hold &amp; drag any poster to move it anywhere — or tap to quick-place.</span>
            <span className="hidden sm:inline">Drag posters across rows or left-to-right to rank — or click any poster to quick-place.</span>
          </p>
        </div>

        <div data-tour="tiers-toolbar" className="flex flex-wrap items-center gap-2">
          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              title="Undo last tier move (Ctrl+Z)"
              className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-slate-200 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12]"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setDuelOpen(true)}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-violet-200 ring-1 ring-inset ring-violet-400/25 hover:bg-violet-500/20"
          >
            <Swords className="h-3.5 w-3.5" /> Settle Ties
          </button>
          <button
            type="button"
            onClick={onOpenTasteExport}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-slate-200 ring-1 ring-inset ring-white/[0.10] hover:bg-white/[0.12]"
          >
            <Download className="h-3.5 w-3.5" /> Export Taste
          </button>
          <button
            type="button"
            onClick={() => setExportPngOpen(true)}
            className="ac-press inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#060711] hover:bg-slate-200"
          >
            <ImageIcon className="h-3.5 w-3.5" /> Export PNG
          </button>
        </div>
      </div>

      {/* Persistence Error Alert */}
      {saveError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-3xl border border-rose-500/35 bg-rose-500/[0.12] px-4 py-3 text-xs text-rose-200"
        >
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            aria-label="Dismiss error"
            className="rounded-full p-1 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible S-Tier Taste DNA */}
      <details className="ac-surface-card group px-4 py-3.5 sm:px-5">
        <summary className="flex min-h-[40px] cursor-pointer list-none items-center justify-between text-xs font-bold text-white">
          <span className="inline-flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            Target S-Tier Taste DNA · {dnaProfile?.label || 'Romance'} ({data.summary.counts.S} S · {data.summary.counts['A+']} A+)
          </span>
          <span className="text-[11px] font-medium text-slate-400 group-open:hidden">Show ↓</span>
          <span className="hidden text-[11px] font-medium text-slate-400 group-open:inline">Hide ↑</span>
        </summary>
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Profile</span>
            {(data.genreProfiles || []).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setDnaGenre(p.key)}
                className={`ac-press inline-flex min-h-[36px] items-center rounded-full px-3 text-[10px] font-bold transition-colors ${
                  dnaGenre === p.key
                    ? 'bg-violet-600 text-white'
                    : 'bg-white/[0.05] text-slate-400 ring-1 ring-inset ring-white/10 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <TasteFitBars bars={idealBars} />
          {data.summary.signalSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  <strong className="text-white tabular-nums">
                    {data.summary.signalSummary.totalRatedEpisodes ?? 0}
                  </strong>{' '}
                  {(data.summary.signalSummary.totalRatedEpisodes ?? 0) === 1 ? 'episode' : 'episodes'} rated
                  {data.summary.signalSummary.avgEpisodeScore != null
                    ? ` (${data.summary.signalSummary.avgEpisodeScore}/10 avg)`
                    : ''}
                </span>
                <span>
                  <strong className="text-white tabular-nums">
                    {data.summary.signalSummary.activeSignalCount ?? 0}
                  </strong>{' '}
                  learned {(data.summary.signalSummary.activeSignalCount ?? 0) === 1 ? 'note signal' : 'note signals'}
                </span>
                {(() => {
                  const topDrop = Object.entries(data.summary.dropReasonCounts || {})
                    .filter(([, c]) => c > 0)
                    .sort((a, b) => b[1] - a[1])[0];
                  if (!topDrop) return null;
                  const label = data.dropReasonChips.find((c) => c.id === topDrop[0])?.label || topDrop[0];
                  return (
                    <span>
                      Top drop trigger: <strong className="text-rose-300">{label}</strong> ({topDrop[1]}×)
                    </span>
                  );
                })()}
              </div>
              {Object.values(data.summary.signalSummary.calibration || {}).some((c) => c.dismissed_count > 0) && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.resetSignalCalibration().catch(() => {});
                    onTierChanged('Restored dismissed note-signal calibrations');
                    load();
                  }}
                  className="ac-press inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-violet-300 hover:bg-white/[0.12]"
                >
                  <Undo2 className="h-3 w-3" /> Reset Signal Calibrations
                </button>
              )}
            </div>
          )}
        </div>
      </details>

      {/* TIER ROWS (Memoized per row — dragging/selecting in one row never re-renders the others!) */}
      <div className="space-y-3.5 sm:space-y-2.5">
        {data.tiers.map((tierKey) => {
          const items = data.board[tierKey] || [];
          const isDropTarget = dragOverTier === tierKey;
          const rowSelectedId = selected?.currentTier === tierKey ? selected.anime.id : null;
          const rowTouchDragId = touchDrag?.fromTier === tierKey ? touchDrag.anime.id : null;
          const rowInsertBefore =
            isDropTarget && dragOverAnimeId !== null && dragOverAnimeId !== activeDraggingId
              ? dragOverAnimeId
              : null;

          return (
            <TierRow
              key={tierKey}
              tierKey={tierKey}
              items={items}
              isDropTarget={isDropTarget}
              selectedId={rowSelectedId}
              hasSelected={Boolean(selected)}
              selectedTitle={selected?.anime.title ?? null}
              touchDraggedId={rowTouchDragId}
              insertBeforeId={rowInsertBefore}
              onSelectTierHeader={handleSelectTierHeader}
              onDragOverRow={handleDragOverRow}
              onDragLeaveRow={handleDragLeaveRow}
              onDropRow={handleDropRow}
              onDragStartPoster={handleDragStartPoster}
              onDragEndPoster={handleDragEndPoster}
              onDragOverPoster={handleDragOverPoster}
              onDropOnPoster={handleDropOnPoster}
              onTouchStartPoster={handleTouchStartRanked}
              onTouchMoveBeforeLift={handleTouchMoveBeforeLift}
              onCancelHold={cancelHoldTimer}
              onClickPoster={handleClickPoster}
              onDoubleClickPoster={onOpenDetail}
            />
          );
        })}
      </div>

      {/* MOBILE FLOATING GHOST POSTER WHILE TOUCH-DRAGGING (positioned via GPU transform ref) */}
      {touchDrag && (
        <div
          ref={ghostRef}
          style={{
            transform: `translate3d(${lastPointerRef.current.x}px, ${lastPointerRef.current.y}px, 0) translate(-50%, -60%)`,
          }}
          className="pointer-events-none fixed left-0 top-0 z-[70] h-32 w-24 overflow-hidden rounded-2xl bg-slate-900 shadow-2xl shadow-violet-500/40 ring-2 ring-white will-change-transform"
        >
          {touchDrag.anime.poster_url && (
            <img src={touchDrag.anime.poster_url} alt="" decoding="async" className="h-full w-full object-cover" />
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 to-transparent px-1.5 pb-1 pt-5">
            <p className="line-clamp-1 text-[10px] font-bold text-white">{touchDrag.anime.title}</p>
          </div>
        </div>
      )}

      {/* MOBILE FLOATING DROP-TO-UNRANK ZONE WHILE DRAGGING A RANKED SHOW */}
      {touchDrag && touchDrag.fromTier && (
        <div
          data-drop-tier="TRAY"
          className={`mobile-above-nav fixed left-4 right-4 z-[60] flex items-center justify-center rounded-2xl border-2 border-dashed py-3.5 text-xs font-extrabold sm:hidden ${
            dragOverTier === 'TRAY'
              ? 'border-rose-400 bg-rose-500/35 text-white'
              : 'border-white/25 bg-[#121726]/95 text-slate-200'
          }`}
        >
          Drop here to move back to Unranked Tray
        </div>
      )}

      {/* MOBILE FLOATING "UNRANKED TRAY" PILL */}
      {!selected && !touchDrag && (
        <div className="mobile-above-nav fixed left-0 right-0 z-30 flex justify-center px-4 sm:hidden">
          <button
            type="button"
            onClick={() => setMobileTrayOpen(true)}
            className="ac-press inline-flex items-center gap-2 rounded-full border border-white/15 bg-[rgb(var(--bg-surface-rgb)/0.95)] px-5 py-3 text-xs font-bold text-white shadow-floating"
          >
            <Layers className="h-4 w-4 text-violet-400" />
            <span>Unranked Tray</span>
            <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[11px] font-extrabold text-violet-200">
              {totalUnranked}
            </span>
          </button>
        </div>
      )}

      {/* MOBILE BOTTOM-SHEET UNRANKED TRAY */}
      {mobileTrayOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Unranked Tray"
          className="ac-backdrop-enter fixed inset-0 z-50 flex flex-col justify-end bg-black/75 sm:hidden"
          onClick={() => setMobileTrayOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ac-sheet-enter modal-max-h pb-safe flex flex-col rounded-t-[28px] border-t border-white/15 bg-[rgb(var(--bg-surface-rgb)/0.98)] shadow-2xl"
          >
            <div className="flex justify-center pt-2.5">
              <div className="h-1 w-10 rounded-full bg-white/20" />
            </div>

            <div className="flex items-center justify-between px-5 pb-2 pt-2">
              <div>
                <h2 className="text-base font-extrabold text-white">Unranked Tray</h2>
                <p className="text-[11px] text-slate-400">Hold &amp; drag into any tier, or tap to quick-place</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileTrayOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 border-b border-white/[0.07] px-5 pb-3.5 pt-1">
              <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.05] p-1 text-xs">
                {[
                  { id: 'watchlist', label: `Queue (${data.board.UNRANKED_WATCHLIST?.length || 0})` },
                  { id: 'watched', label: `Watched (${data.board.UNRANKED_WATCHED?.length || 0})` },
                  { id: 'all', label: 'All' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTrayTab(t.id as typeof trayTab)}
                    className={`ac-press inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-full px-2 text-[11px] font-bold transition-colors ${
                      trayTab === t.id ? 'bg-white text-[#07090D]' : 'text-slate-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={traySearch}
                  onChange={(e) => setTraySearch(e.target.value)}
                  placeholder="Search unranked shows..."
                  className="h-10 w-full rounded-full border border-white/10 bg-white/[0.04] pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 pb-8">
              {visibleTrayItems.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  All shows here are already placed in your Tier List!
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    {visibleTrayItems.map((anime) => (
                      <button
                        key={anime.id}
                        type="button"
                        onTouchStart={(e) => startTouchWatch(e, anime, null, true)}
                        onTouchMove={handleTouchMoveBeforeLift}
                        onTouchEnd={cancelHoldTimer}
                        onTouchCancel={cancelHoldTimer}
                        onContextMenu={(e) => e.preventDefault()}
                        onClick={() => {
                          if (suppressNextClickRef.current) return;
                          setMobileTrayOpen(false);
                          setSelected({ anime, currentTier: null });
                        }}
                        className="ac-press relative aspect-[2/3] w-full select-none overflow-hidden rounded-xl bg-slate-900 text-left ring-1 ring-white/15"
                      >
                        {anime.poster_url && (
                          <img
                            src={anime.poster_url}
                            alt={anime.title}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="pointer-events-none h-full w-full object-cover"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/45 to-transparent px-2 pb-1.5 pt-7">
                          <p className="line-clamp-2 text-[11px] font-bold leading-tight text-white">
                            {anime.title}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                  {!traySearch.trim() && trayItems.length > visibleTrayItems.length && (
                    <div className="mt-4 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setTrayLimit((n) => n + TRAY_WINDOW_SIZE)}
                        className="rounded-full bg-white/[0.08] px-4 py-2 text-xs font-bold text-white"
                      >
                        Show more ({trayItems.length - visibleTrayItems.length} left)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FLOATING QUICK-PLACE DOCK (Opaque elevated surface — zero GPU blur stall) */}
      {selected && (
        <div className="ac-sheet-enter mobile-above-nav fixed left-3 right-3 z-40 mx-auto max-w-2xl rounded-3xl border border-violet-400/45 bg-[rgb(var(--bg-surface-rgb)/0.98)] p-3.5 shadow-2xl sm:bottom-6">
          <div className="flex items-center justify-between gap-2 pb-3">
            <div className="flex min-w-0 items-center gap-3">
              {selected.anime.poster_url && (
                <img
                  src={selected.anime.poster_url}
                  alt=""
                  decoding="async"
                  className="h-12 w-8 shrink-0 rounded-lg object-cover ring-1 ring-white/15"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{selected.anime.title}</p>
                <p className="text-[11px] text-slate-400">
                  {selected.currentTier ? `In ${selected.currentTier} Tier · tap tier or ←/→` : 'Tap a tier below to place'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {selected.currentTier && (
                <>
                  <button
                    type="button"
                    onClick={() => nudgeSelected(-1)}
                    className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-slate-200 hover:bg-white/20"
                    title="Move earlier"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeSelected(1)}
                    className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-slate-200 hover:bg-white/20"
                    title="Move later"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  const a = selected.anime;
                  setSelected(null);
                  onOpenDetail(a);
                }}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-white/[0.08] px-3 text-xs font-semibold text-slate-200 hover:bg-white/20"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="ac-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
            {data.tiers.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => placeAnime(selected.anime, selected.currentTier, t)}
                className={`ac-press min-h-[42px] rounded-2xl px-2 text-xs font-extrabold ring-1 ring-inset sm:flex-1 ${
                  selected.currentTier === t
                    ? 'bg-white text-[#07090D] ring-white'
                    : TIER_META[t].chipBg
                }`}
              >
                {t === 'DROPPED' ? 'DROP' : t}
              </button>
            ))}
            {selected.currentTier && (
              <button
                type="button"
                onClick={() => placeAnime(selected.anime, selected.currentTier, null)}
                className="ac-press col-span-2 min-h-[42px] rounded-2xl bg-white/[0.06] px-3 text-xs font-semibold text-slate-300 ring-1 ring-inset ring-white/10 hover:bg-rose-500/20 hover:text-rose-200 sm:flex-none"
              >
                Unrank
              </button>
            )}
          </div>
        </div>
      )}

      {/* DESKTOP STICKY BOTTOM UNRANKED TRAY (Opaque surface — zero full-width scroll blur stall!) */}
      <section
        data-drop-tier="TRAY"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverTierGuarded('TRAY');
        }}
        onDragLeave={() => {
          if (dragOverTierRef.current === 'TRAY') setDragOverTierGuarded(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const item = dragItemRef.current;
          dragItemRef.current = null;
          setDraggingId(null);
          clearDragHover();
          if (item && item.fromTier) {
            placeAnime(item.anime, item.fromTier, null);
          }
        }}
        className={`fixed bottom-0 left-0 right-0 z-30 hidden border-t shadow-[0_-12px_36px_rgba(0,0,0,0.45)] sm:block ${
          dragOverTier === 'TRAY'
            ? 'border-rose-400 bg-rose-950/95'
            : 'border-white/[0.10] bg-[rgb(var(--bg-surface-rgb)/0.97)]'
        }`}
      >
        <div className="mx-auto max-w-6xl px-6 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GripVertical className="h-4 w-4 text-slate-500" />
              <span className="text-xs font-bold text-white">Unranked Tray</span>
              <div className="flex items-center gap-1 rounded-full bg-white/[0.05] p-1 text-xs">
                {[
                  { id: 'watchlist', label: `Watchlist (${data.board.UNRANKED_WATCHLIST?.length || 0})` },
                  { id: 'watched', label: `Watched (${data.board.UNRANKED_WATCHED?.length || 0})` },
                  { id: 'all', label: 'All' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTrayTab(t.id as typeof trayTab);
                      setTrayCollapsed(false);
                    }}
                    className={`ac-press inline-flex min-h-[34px] items-center rounded-full px-2.5 text-xs font-semibold transition-colors ${
                      trayTab === t.id ? 'bg-white text-[#07090D]' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!trayCollapsed && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={traySearch}
                    onChange={(e) => setTraySearch(e.target.value)}
                    placeholder="Filter tray..."
                    className="h-9 w-40 rounded-full border border-white/10 bg-white/[0.04] pl-7 pr-2.5 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setTrayCollapsed((c) => !c)}
                aria-label={trayCollapsed ? 'Expand unranked tray' : 'Collapse unranked tray'}
                className="ac-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-white/15"
              >
                {trayCollapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {!trayCollapsed && (
            <div className="mt-2.5 flex items-center gap-2.5 overflow-x-auto pb-1">
              {visibleTrayItems.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">
                  All shows in this tray are ranked! Drag any poster down here to unrank it.
                </p>
              ) : (
                <>
                  {visibleTrayItems.map((anime) => {
                    const isSelected = selected?.anime.id === anime.id;
                    return (
                      <div
                        key={anime.id}
                        draggable
                        onDragStart={(e) => {
                          dragItemRef.current = { anime, fromTier: null };
                          setDraggingId(anime.id);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={handleDragEndPoster}
                        onClick={() => setSelected(isSelected ? null : { anime, currentTier: null })}
                        onDoubleClick={() => onOpenDetail(anime)}
                        className={`group relative h-[96px] w-[68px] shrink-0 cursor-grab overflow-hidden rounded-xl bg-slate-900 active:cursor-grabbing ${
                          isSelected
                            ? 'ring-2 ring-violet-400'
                            : 'ring-1 ring-white/10 hover:ring-white/40'
                        }`}
                      >
                        {anime.poster_url && (
                          <img
                            src={anime.poster_url}
                            alt={anime.title}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1 pb-0.5 pt-4">
                          <p className="line-clamp-2 text-[9px] font-bold leading-tight text-white">
                            {anime.title}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  {!traySearch.trim() && trayItems.length > visibleTrayItems.length && (
                    <button
                      type="button"
                      onClick={() => setTrayLimit((n) => n + TRAY_WINDOW_SIZE)}
                      className="ac-press flex h-[96px] shrink-0 items-center justify-center rounded-xl border border-dashed border-white/20 px-4 text-xs font-bold text-slate-300 hover:border-violet-400/50 hover:text-white"
                    >
                      +{trayItems.length - visibleTrayItems.length} more
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Modals (Mounted ONLY when open so idle Tier List interactions pay zero modal overhead) */}
      {exportPngOpen && (
        <TierExportModal
          open={exportPngOpen}
          tiers={data.tiers}
          board={data.board}
          username={user.username}
          displayName={user.display_name}
          onClose={() => setExportPngOpen(false)}
        />
      )}

      {duelOpen && (
        <HeadToHeadModal
          open={duelOpen}
          tiers={data.tiers}
          board={data.board}
          onClose={() => setDuelOpen(false)}
          onUpdated={() => {
            onTierChanged('Tie settled — tier order updated!');
            load();
          }}
        />
      )}
    </div>
  );
}
