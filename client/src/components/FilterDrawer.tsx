import React, { useEffect } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Headphones, RotateCcw, X } from 'lucide-react';
import type { DealbreakerSettings, GenreProfileMeta, MoodOption } from '../types';
import { AnimatedToggle, EASE_OUT, SPRING_PILL } from '../motion/primitives';

interface Props {
  open: boolean;
  onClose: () => void;
  genreProfiles: GenreProfileMeta[];
  activeGenre: string;
  onChangeGenre: (genre: string) => void;
  moodOptions: MoodOption[];
  activeMood: string;
  onChangeMood: (mood: string) => void;
  dealbreakers: DealbreakerSettings | null;
  hiddenNoDubCount: number;
  onToggleHideNoDub: () => void;
  onResetFilters: () => void;
}

export function FilterDrawer({
  open,
  onClose,
  genreProfiles,
  activeGenre,
  onChangeGenre,
  moodOptions,
  activeMood,
  onChangeMood,
  dealbreakers,
  hiddenNoDubCount,
  onToggleHideNoDub,
  onResetFilters,
}: Props) {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const hasNonDefault = activeGenre !== 'all' || (activeMood && activeMood !== 'any');

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Click-outside subtle scrim — non-blocking on exit */}
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.14, ease: EASE_OUT } }}
            onClick={onClose}
            className="fixed inset-0 z-30 bg-[#03040A]/55"
            aria-hidden="true"
          />

          {/* Slide-Down Glass Filter Drawer anchored directly below floating top bar */}
          <m.aside
            aria-label="Streaming Filters Drawer"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.98 }}
            animate={
              reduce
                ? { opacity: 1, transition: { duration: 0.14 } }
                : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.21, ease: EASE_OUT } }
            }
            exit={
              reduce
                ? { opacity: 0, transition: { duration: 0.1 } }
                : {
                    opacity: 0,
                    y: -10,
                    scale: 0.98,
                    pointerEvents: 'none',
                    transition: { duration: 0.165, ease: EASE_OUT },
                  }
            }
            style={{ transformOrigin: 'top center' }}
            className="top-filter-drawer fixed inset-x-3 z-[35] mx-auto max-w-4xl sm:inset-x-6"
          >
            <div className="ac-glass-heavy ac-scroll-contain max-h-[calc(100dvh-8.5rem-var(--safe-top)-var(--safe-bottom))] overflow-y-auto rounded-[22px] border border-white/[0.12] p-5 shadow-[0_28px_70px_rgba(0,0,0,0.72)] sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-violet-300">
                    Tune Your Queue
                  </span>
                  {hasNonDefault && (
                    <button
                      type="button"
                      onClick={onResetFilters}
                      className="ac-press inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/[0.12] hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close filters drawer"
                  className="ac-press inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-5">
                {/* Genre Focus */}
                {genreProfiles.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Genre Focus
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[{ key: 'all', label: 'All Genres' }, ...genreProfiles].map((g) => {
                        const active = activeGenre === g.key;
                        return (
                          <button
                            key={g.key}
                            type="button"
                            onClick={() => onChangeGenre(g.key)}
                            className={`ac-press relative isolate inline-flex min-h-[34px] items-center rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 ${
                              active
                                ? 'text-white'
                                : 'bg-white/[0.04] text-slate-300 ring-1 ring-inset ring-white/[0.07] hover:bg-white/[0.09] hover:text-white'
                            }`}
                          >
                            {active && (
                              <m.span
                                layoutId="filter-genre-pill"
                                transition={SPRING_PILL}
                                className="absolute inset-0 z-0 rounded-full bg-violet-600 shadow-md shadow-violet-600/25"
                              />
                            )}
                            <span className="relative z-10">{g.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Tonight's Mood */}
                {moodOptions.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Tonight&apos;s Mood
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {moodOptions.map((opt) => {
                        const active = activeMood === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeMood(opt.id)}
                            className={`ac-press relative isolate inline-flex min-h-[34px] items-center rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 ${
                              active
                                ? 'text-[#060711]'
                                : 'bg-white/[0.04] text-slate-300 ring-1 ring-inset ring-white/[0.07] hover:bg-white/[0.09] hover:text-white'
                            }`}
                          >
                            {active && (
                              <m.span
                                layoutId="filter-mood-pill"
                                transition={SPRING_PILL}
                                className="absolute inset-0 z-0 rounded-full bg-white"
                              />
                            )}
                            <span className="relative z-10">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Audio / Dub Rule with 12%-stretch AnimatedToggle */}
                {dealbreakers && (
                  <div className="flex items-center justify-between gap-4 border-t border-white/[0.07] pt-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                        <Headphones className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white">English Dub Only</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {dealbreakers.hide_no_dub
                            ? `${hiddenNoDubCount} sub-only titles hidden from queue`
                            : 'Showing both English dub & subbed titles'}
                        </p>
                      </div>
                    </div>
                    <AnimatedToggle
                      checked={Boolean(dealbreakers.hide_no_dub)}
                      onChange={onToggleHideNoDub}
                      label="Toggle English Dub Only"
                    />
                  </div>
                )}
              </div>
            </div>
          </m.aside>
        </>
      )}
    </AnimatePresence>
  );
}
