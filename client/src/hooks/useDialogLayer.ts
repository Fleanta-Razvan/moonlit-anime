import { useEffect, useRef, type RefObject } from 'react';

/**
 * Shared behaviour for stacked modal dialogs:
 * - Escape closes only the top-most layer
 * - Tab / Shift+Tab stay inside the top-most layer
 * - body scroll is locked once and released when the last layer closes,
 *   whatever order the layers close in
 * - focus returns to whatever opened the layer
 */
interface Layer {
  panel: RefObject<HTMLElement | null>;
  close: () => void;
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const layers: Layer[] = [];
let previousOverflow: { body: string; html: string } | null = null;

function onKeyDown(event: KeyboardEvent) {
  const top = layers[layers.length - 1];
  if (!top || event.defaultPrevented) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    top.close();
    return;
  }
  if (event.key !== 'Tab' || !top.panel.current) return;

  const panel = top.panel.current;
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0
  );
  if (items.length === 0) {
    event.preventDefault();
    panel.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const outside = !active || !panel.contains(active);
  if (event.shiftKey && (outside || active === first || active === panel)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (outside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

export function useDialogLayer(open: boolean, panel: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const layer: Layer = { panel, close: () => closeRef.current() };

    if (layers.length === 0) {
      previousOverflow = {
        body: document.body.style.overflow,
        html: document.documentElement.style.overflow,
      };
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      window.addEventListener('keydown', onKeyDown);
    }
    layers.push(layer);

    const focusTimer = window.setTimeout(() => {
      const el = panel.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    }, 30);

    return () => {
      window.clearTimeout(focusTimer);
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0 && previousOverflow) {
        document.body.style.overflow = previousOverflow.body;
        document.documentElement.style.overflow = previousOverflow.html;
        previousOverflow = null;
        window.removeEventListener('keydown', onKeyDown);
      }
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, panel]);
}
