import React, { useEffect, useRef, useState } from 'react';
import {
  LazyMotion,
  domMax,
  MotionConfig,
  AnimatePresence,
  m,
  useReducedMotion,
} from 'motion/react';

/* === Shared Precision Motion Tokens === */
export const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
export const EASE_IN_OUT: [number, number, number, number] = [0.77, 0, 0.175, 1];
export const EASE_DRAWER: [number, number, number, number] = [0.32, 0.72, 0, 1];

export const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 440, damping: 34, mass: 0.85 };
export const SPRING_SHEET = { type: 'spring' as const, stiffness: 360, damping: 34, mass: 0.95 };
export const SPRING_PILL = { type: 'spring' as const, stiffness: 500, damping: 38, mass: 0.8 };

/** 30ms stagger capped at 8 items (~240ms max) so long lists stay instant */
export function staggerDelay(index: number, stepSec = 0.03, capIndex = 8): number {
  return Math.min(index, capIndex) * stepSec;
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domMax} strict={false}>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: EASE_OUT }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/**
 * Tactile Toggle Switch with ~12% horizontal knob stretch during transition.
 */
export function AnimatedToggle({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const reduce = useReducedMotion();
  const [stretching, setStretching] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  function handleClick() {
    if (disabled) return;
    if (!reduce) {
      setStretching(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setStretching(false);
        timerRef.current = null;
      }, 150);
    }
    onChange();
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={handleClick}
      className={`ac-press relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-violet-400 disabled:opacity-45 ${
        checked ? 'bg-violet-500' : 'bg-white/15'
      }`}
    >
      <m.span
        layout={false}
        animate={{
          x: checked ? 20 : 0,
          scaleX: stretching ? 1.12 : 1,
          scaleY: stretching ? 0.94 : 1,
        }}
        transition={
          reduce
            ? { duration: 0.08 }
            : {
                x: { duration: 0.2, ease: EASE_IN_OUT },
                scaleX: { duration: 0.14, ease: EASE_OUT },
                scaleY: { duration: 0.14, ease: EASE_OUT },
              }
        }
        style={{ transformOrigin: checked ? 'right center' : 'left center' }}
        className="block h-4 w-4 rounded-full bg-white shadow-sm"
      />
    </button>
  );
}

/**
 * Icon Crossfade with subtle blur(4px) overlap — ideal for checkmarks, play/pause, bookmark, filter state.
 */
export function IconCrossfade({
  iconKey,
  children,
  className = 'inline-flex items-center justify-center',
}: {
  iconKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <span className={`relative ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={iconKey}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.86, filter: 'blur(3px)' }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.86, filter: 'blur(3px)' }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="inline-flex items-center justify-center"
        >
          {children}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * Popover anchored to its trigger's transform-origin:
 * Starts at scale 0.95 (180ms ease-out), exits 20% faster (144ms) back toward trigger.
 */
export function TriggeredPopover({
  open,
  origin = 'top right',
  className = '',
  children,
}: {
  open: boolean;
  origin?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
          animate={
            reduce
              ? { opacity: 1, transition: { duration: 0.12 } }
              : { opacity: 1, scale: 1, transition: { duration: 0.18, ease: EASE_OUT } }
          }
          exit={
            reduce
              ? { opacity: 0, transition: { duration: 0.1 } }
              : {
                  opacity: 0,
                  scale: 0.95,
                  pointerEvents: 'none',
                  transition: { duration: 0.144, ease: EASE_OUT },
                }
          }
          style={{ transformOrigin: origin }}
          className={className}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Geometric point-in-triangle test for Amazon Safe-Triangle nested hover menus.
 */
function sign(p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }) {
  return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
}

export function isPointInSafeTriangle(
  pt: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number }
): boolean {
  const d1 = sign(pt, a, b);
  const d2 = sign(pt, b, c);
  const d3 = sign(pt, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Safe-Triangle Nested Submenu hook:
 * Keeps a hover submenu open while the cursor travels diagonally from the trigger
 * toward either edge of the submenu panel, preventing accidental dismissal.
 */
export function useSafeTriangleSubmenu() {
  const [open, setOpen] = useState(false);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const anchorPointRef = useRef<{ x: number; y: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  const handleTriggerEnter = (e: React.PointerEvent | React.MouseEvent) => {
    clearTimer();
    anchorPointRef.current = { x: e.clientX, y: e.clientY };
    setOpen(true);
  };

  const handleTriggerLeave = (e: React.PointerEvent | React.MouseEvent) => {
    const sub = submenuRef.current;
    const anchor = anchorPointRef.current;
    if (!sub || !anchor) {
      closeTimerRef.current = window.setTimeout(() => setOpen(false), 90);
      return;
    }
    const rect = sub.getBoundingClientRect();
    const isLeft = rect.left > anchor.x;
    const cornerTop = { x: isLeft ? rect.left : rect.right, y: rect.top - 12 };
    const cornerBottom = { x: isLeft ? rect.left : rect.right, y: rect.bottom + 12 };
    const pt = { x: e.clientX, y: e.clientY };

    if (isPointInSafeTriangle(pt, anchor, cornerTop, cornerBottom)) {
      // User is moving diagonally inside the safe corridor toward the submenu
      clearTimer();
      closeTimerRef.current = window.setTimeout(() => setOpen(false), 320);
    } else {
      clearTimer();
      closeTimerRef.current = window.setTimeout(() => setOpen(false), 85);
    }
  };

  const handleSubmenuEnter = () => {
    clearTimer();
    setOpen(true);
  };

  const handleSubmenuLeave = () => {
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 110);
  };

  return {
    open,
    setOpen,
    submenuRef,
    handleTriggerEnter,
    handleTriggerLeave,
    handleSubmenuEnter,
    handleSubmenuLeave,
  };
}
