/** Watch progress as a moon that fills from new to full. Decorative: the episode count sits beside it. */
export function MoonPhase({ pct }: { pct: number }) {
  const f = Math.min(100, Math.max(0, pct)) / 100;
  return (
    <svg viewBox="0 0 12 12" className="mr-1.5 inline-block h-3 w-3 -translate-y-px align-middle" aria-hidden="true">
      <circle cx="6" cy="6" r="5" className="fill-white/10" />
      <path d={`M6 1 A5 5 0 0 1 6 11 A${5 * Math.abs(1 - 2 * f)} 5 0 0 ${f > 0.5 ? 1 : 0} 6 1Z`} className="fill-violet-300" />
    </svg>
  );
}
