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
 * Accessible Swipe-to-Dismiss Sheet (mobile) / Cinema Dialog (desktop).
 * - Always portals to document.body at z-[80] (iOS PWA safe)
 * - 1:1 finger tracking via useMotionValue (zero React renders during drag, zero transition while held)
 * - Linked backdrop opacity fades synchronously with swipe distance
 * - Rubber-band resistance when pulling upward past top boundary
 * - Velocity-seeded release spring; dismisses on distance (> 110px) OR fast flick (> 520px/s)
 * - Focus restoration + Escape key + non-blocking exit (pointer-events: none while exiting)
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

  // Parents pass inline callbacks; keeping it in a ref stops every re-render from stealing input focus
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    dragY.set(0);
    openerRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);

    // Move focus into dialog gracefully
    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus({ preventScroll: true });
    }, 30);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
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
          animate={{ opacity: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
          exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.16, ease: EASE_OUT } }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-5"
        >
          {/* Backdrop layer linked 1:1 to swipe distance */}
          <m.div
            aria-hidden="true"
            style={{ opacity: backdropDragFactor }}
            className="pointer-events-none absolute inset-0 bg-[#03040A]/90"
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
            dragElastic={{ top: 0.14, bottom: 0.22 }}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 520) {
                onClose();
              } else {
                animate(dragY, 0, {
                  ...SPRING_SHEET,
                  velocity: info.velocity.y,
                });
              }
            }}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
            animate={
              reduce
                ? { opacity: 1, transition: { duration: 0.14 } }
                : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.24, ease: EASE_OUT } }
            }
            exit={
              reduce
                ? { opacity: 0, transition: { duration: 0.12 } }
                : {
                    opacity: 0,
                    y: 28,
                    scale: 0.96,
                    pointerEvents: 'none',
                    transition: { duration: 0.19, ease: EASE_OUT },
                  }
            }
            style={{ y: dragY }}
            className={`modal-max-h relative z-10 flex w-full ${maxWidthClass} flex-col overflow-hidden rounded-t-[28px] border-t border-white/[0.12] bg-[#0B0D1C] shadow-[0_32px_90px_rgba(0,0,0,0.75)] outline-none sm:max-h-[90vh] sm:rounded-[28px] sm:border sm:border-white/[0.10] ${panelClassName}`}
          >
            {/* Mobile Swipe Grab Zone (1:1 pointer capture) */}
            {showGrabHandle && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="flex cursor-grab touch-none items-center justify-center pb-1 pt-3 active:cursor-grabbing sm:hidden"
                aria-hidden="true"
              >
                <div className="h-1 w-11 rounded-full bg-white/25" />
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
