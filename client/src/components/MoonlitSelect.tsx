import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useReducedMotion } from 'motion/react';

export interface MoonlitSelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  imageUrl?: string | null;
  icon?: React.ReactNode;
  disabled?: boolean;
  keywords?: string;
}

export interface MoonlitSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: MoonlitSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  menuClassName?: string;
  clearable?: boolean;
}

/**
 * Unified custom dropdown system for Moonlit Anime:
 * - Portal-mounted so it never clips inside modals, drawers, or overflow containers
 * - Viewport-aware positioning (auto-flips above trigger when space below is tight)
 * - Full ARIA combobox/listbox semantics & keyboard navigation (Arrows, Home/End, Enter, Escape)
 * - Optional instant search filter, poster thumbnails, badges, and descriptions
 * - Respects prefers-reduced-motion & adapts cleanly to dark/light themes
 */
export function MoonlitSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  ariaLabel,
  searchable = false,
  searchPlaceholder = 'Search…',
  emptyText = 'No matching options',
  disabled = false,
  size = 'md',
  className = '',
  menuClassName = '',
  clearable = false,
}: MoonlitSelectProps) {
  const prefersReducedMotion = useReducedMotion();
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: 'bottom' | 'top';
  }>({ top: 0, left: 0, width: 220, maxHeight: 300, placement: 'bottom' });

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const hay = `${o.label} ${o.description || ''} ${o.badge || ''} ${o.keywords || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const preferredHeight = Math.min(340, Math.max(180, filteredOptions.length * 44 + (searchable ? 56 : 16)));

    const placement: 'bottom' | 'top' =
      spaceBelow < 210 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const avail = placement === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(140, Math.min(340, avail - 8));
    const width = Math.max(rect.width, Math.min(320, vw - margin * 2));
    const clampedLeft = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const top =
      placement === 'bottom'
        ? rect.bottom + 6
        : Math.max(margin, rect.top - Math.min(preferredHeight, maxHeight) - 6);

    setCoords({ top, left: clampedLeft, width, maxHeight, placement });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();

    const selIdx = filteredOptions.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(selIdx >= 0 ? selIdx : filteredOptions.findIndex((o) => !o.disabled));

    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    const onScrollOrResize = () => computePosition();
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    computePosition();
    const firstEnabled = filteredOptions.findIndex((o) => !o.disabled);
    setActiveIndex((prev) => {
      if (prev >= 0 && prev < filteredOptions.length && !filteredOptions[prev]?.disabled) return prev;
      return firstEnabled;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filteredOptions.length]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = optionRefs.current.get(activeIndex);
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const moveActive = (delta: number) => {
    if (filteredOptions.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < filteredOptions.length; step += 1) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const selectIndex = (idx: number) => {
    const opt = filteredOptions[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const idx = filteredOptions.findIndex((o) => !o.disabled);
      if (idx >= 0) setActiveIndex(idx);
    } else if (e.key === 'End') {
      e.preventDefault();
      for (let i = filteredOptions.length - 1; i >= 0; i -= 1) {
        if (!filteredOptions[i].disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0) selectIndex(activeIndex);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const triggerSizeCls =
    size === 'sm'
      ? 'min-h-[36px] rounded-xl px-2.5 py-1.5 text-xs'
      : 'min-h-[42px] rounded-xl px-3 py-2 text-sm';

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`flex w-full items-center justify-between gap-2 border bg-white/[0.045] text-left transition-colors focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${triggerSizeCls} ${
          open
            ? 'border-violet-400/55 bg-white/[0.07] ring-2 ring-violet-500/20'
            : 'border-white/[0.11] hover:border-white/[0.22] hover:bg-white/[0.06]'
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {selectedOption?.imageUrl && (
            <img
              src={selectedOption.imageUrl}
              alt=""
              className="h-6 w-4 shrink-0 rounded object-cover ring-1 ring-white/15"
            />
          )}
          {selectedOption?.icon && <span className="shrink-0 text-slate-400">{selectedOption.icon}</span>}
          <span className={`truncate font-medium ${selectedOption ? 'text-white' : 'text-slate-400'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
              {selectedOption.badge}
            </span>
          )}
        </span>

        <span className="flex shrink-0 items-center gap-1">
          {clearable && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="rounded-md p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 ${
              prefersReducedMotion ? '' : 'transition-transform duration-150'
            } ${open ? 'rotate-180 text-violet-300' : ''}`}
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 1200,
              transformOrigin: coords.placement === 'bottom' ? 'top center' : 'bottom center',
            }}
            className={`flex flex-col overflow-hidden rounded-2xl border border-white/[0.13] bg-[#0D1022]/[0.98] shadow-[0_18px_48px_rgba(0,0,0,0.68)] ring-1 ring-white/[0.05] backdrop-blur-xl ${
              prefersReducedMotion ? '' : 'animate-[fadeIn_120ms_ease-out]'
            } ${menuClassName}`}
          >
            {searchable && (
              <div className="border-b border-white/[0.08] p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full rounded-xl border border-white/[0.1] bg-white/[0.05] py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-slate-500 focus:border-violet-400/50 focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="overflow-y-auto p-1.5">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-400">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      ref={(node) => {
                        if (node) optionRefs.current.set(idx, node);
                        else optionRefs.current.delete(idx);
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                      onClick={() => selectIndex(idx)}
                      className={`flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        isSelected
                          ? 'bg-violet-500/20 text-white'
                          : isActive
                          ? 'bg-white/[0.08] text-white'
                          : 'text-slate-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        {opt.imageUrl && (
                          <img
                            src={opt.imageUrl}
                            alt=""
                            loading="lazy"
                            className="h-9 w-6 shrink-0 rounded-md object-cover ring-1 ring-white/10"
                          />
                        )}
                        {opt.icon && <span className="shrink-0 text-slate-400">{opt.icon}</span>}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold leading-tight">{opt.label}</span>
                          {opt.description && (
                            <span className="mt-0.5 block truncate text-[10px] text-slate-400">
                              {opt.description}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {opt.badge && (
                          <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-bold text-violet-200 tabular-nums">
                            {opt.badge}
                          </span>
                        )}
                        {isSelected && <Check className="h-3.5 w-3.5 text-violet-300" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default MoonlitSelect;
