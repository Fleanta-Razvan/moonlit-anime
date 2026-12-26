import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { CheckCircle2, AlertCircle, Info, Undo2, X } from 'lucide-react';
import { EASE_OUT } from '../motion/primitives';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'error';
  undoLabel?: string;
  onUndo?: () => Promise<void> | void;
  durationMs: number;
  createdAt: number;
}

interface Props {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  onTriggerUndo: (toast: ToastItem) => void;
}

export function ToastHost({ toasts, onDismiss, onTriggerUndo }: Props) {
  const reduce = useReducedMotion();

  // Global Cmd+Z / Ctrl+Z triggers the latest actionable Undo toast when not typing
  useEffect(() => {
    const latestUndoable = [...toasts].reverse().find((t) => Boolean(t.onUndo));
    if (!latestUndoable) return;

    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      onTriggerUndo(latestUndoable);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toasts, onTriggerUndo]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      aria-live="polite"
      aria-atomic="false"
      className="mobile-above-nav pointer-events-none fixed inset-x-4 z-[95] flex flex-col items-center gap-2 sm:bottom-6 sm:left-auto sm:right-6 sm:w-auto sm:max-w-sm sm:items-end"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {toasts.map((toast) => {
          const ToneIcon =
            toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? AlertCircle : Info;
          const toneColor =
            toast.tone === 'success'
              ? 'text-emerald-400'
              : toast.tone === 'error'
              ? 'text-rose-400'
              : 'text-violet-300';

          return (
            <m.div
              key={toast.id}
              layout
              drag={reduce ? false : 'y'}
              dragConstraints={{ top: 0, bottom: 80 }}
              dragElastic={0.2}
              dragMomentum={false}
              onDragEnd={(_, info) => {
                if (info.offset.y > 32 || info.velocity.y > 300) {
                  onDismiss(toast.id);
                }
              }}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
              animate={
                reduce
                  ? { opacity: 1, transition: { duration: 0.14 } }
                  : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }
              }
              exit={
                reduce
                  ? { opacity: 0, transition: { duration: 0.1 } }
                  : {
                      opacity: 0,
                      y: 12,
                      scale: 0.96,
                      pointerEvents: 'none',
                      transition: { duration: 0.17, ease: EASE_OUT },
                    }
              }
              className={`ac-glass-heavy pointer-events-auto relative w-full overflow-hidden rounded-2xl border shadow-2xl shadow-black/60 sm:w-auto sm:min-w-[300px] ${
                toast.tone === 'error'
                  ? 'border-rose-500/35'
                  : toast.tone === 'success'
                  ? 'border-emerald-500/25'
                  : 'border-white/[0.12]'
              }`}
            >
              <div className="flex items-center gap-2.5 px-4 py-3">
                <ToneIcon className={`h-4 w-4 shrink-0 ${toneColor}`} />
                <p className="min-w-0 flex-1 text-xs font-semibold leading-snug text-white">
                  {toast.message}
                </p>
                {toast.onUndo && (
                  <button
                    type="button"
                    onClick={() => onTriggerUndo(toast)}
                    className="ac-press inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full bg-white px-3 text-[11px] font-bold text-[#060711] hover:bg-slate-200"
                  >
                    <Undo2 className="h-3 w-3" />
                    {toast.undoLabel || 'Undo'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="ac-press ac-hit-slop inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Smooth linear countdown hairline on undoable toasts */}
              {toast.onUndo && !reduce && (
                <m.div
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={{ duration: toast.durationMs / 1000, ease: 'linear' }}
                  style={{ transformOrigin: 'left center' }}
                  className="h-[2px] w-full bg-violet-400/75"
                />
              )}
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body
  );
}
