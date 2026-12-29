import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  m,
  useDragControls,
  useMotionValue,
  useTransform,
  animate,
  useReducedMotion,
} from 'motion/react';
import { EASE_OUT, SPRING_SHEET } from '../motion/primitives';

interface SheetModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  showGrabHandle?: boolean;
  panelClassName?: string;
}

/**
 * Native Swipe-to-Dismiss Sheet (mobile PWA) / Cinema Dialog (desktop).
 * - Portals to document.body at z-[80] so fixed transforms never clip on iOS/Android
 * - Locks both html & body scroll while preventing background touch-scroll bleed
 * - 1:1 finger tracking from the drag handle via useMotionValue (zero React renders)
 * - Respects dynamic viewport height (100dvh) and safe-area-inset-top / bottom
 */
export function SheetModal({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = 'max-w-3xl',
  children,
  showGrabHandle = true,
  panelClassName = '',
}: SheetModalProps) {
  const reduce = useReducedMotion();
  const dragControls = useDragControls();
  const dragY = useMotionValue(0);
  const backdropDragFactor = useTransform(dragY, [0, 360], [1, 0.15]);
  const openerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    dragY.set(0);
    openerRef.current = document.activeElement as HTMLElement | null;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);

    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus({ preventScroll: true });
    }, 30);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKey);
      openerRef.current?.focus?.({ preventScroll: true });
    };
  }, [open, dragY]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.18, ease: EASE_OUT } }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.15, ease: EASE_OUT } }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-end justify-center overflow-hidden p-0 sm:items-center sm:p-5"
        >
          {/* Scrim with touch-none so background page never scrolls through (no fullscreen GPU backdrop-blur) */}
          <m.div
            aria-hidden="true"
            style={{ opacity: backdropDragFactor }}
            className="absolute inset-0 touch-none bg-[#03040A]/[0.82]"
          />

          {/* Sheet / Dialog surface */}
          <m.div
            ref={panelRef}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            drag={reduce ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.08, bottom: 0.25 }}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.y > 100 || info.velocity.y > 480) {
                onClose();
              } else {
                animate(dragY, 0, {
                  ...SPRING_SHEET,
                  velocity: info.velocity.y,
                });
              }
            }}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.985 }}
            animate={
              reduce
                ? { opacity: 1, transition: { duration: 0.14 } }
                : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }
            }
            exit={
              reduce
                ? { opacity: 0, transition: { duration: 0.12 } }
                : {
                    opacity: 0,
                    y: 32,
                    scale: 0.98,
                    pointerEvents: 'none',
                    transition: { duration: 0.17, ease: EASE_OUT },
                  }
            }
            style={{ y: dragY }}
            className={`modal-max-h relative z-10 flex w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-[32px] border-t border-white/[0.14] bg-[rgb(var(--bg-surface-rgb)/0.98)] shadow-floating outline-none [contain:layout_style] sm:max-h-[88dvh] sm:rounded-[32px] sm:border sm:border-white/[0.12] ${panelClassName}`}
          >
            {/* Mobile Swipe Grab Handle — owns vertical drag without fighting inner scroll */}
            {showGrabHandle && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="flex shrink-0 cursor-grab touch-none items-center justify-center pb-2 pt-3 active:cursor-grabbing sm:hidden"
                aria-hidden="true"
              >
                <div className="h-1 w-10 rounded-full bg-white/25" />
              </div>
            )}

            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
