import { RefreshCw } from 'lucide-react';

/** Shared "this didn't load" state: says what failed and always offers a way forward. */
export function LoadError({ what, detail, onRetry }: { what: string; detail?: string | null; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="ac-surface-card mx-auto max-w-md rounded-[26px] border border-white/[0.08] p-8 text-center"
    >
      <p className="text-sm font-semibold text-white">Couldn’t load {what}</p>
      {detail && <p className="mt-1.5 break-words text-xs text-slate-400">{detail}</p>}
      <button
        type="button"
        onClick={onRetry}
        className="ac-press mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-slate-950"
      >
        <RefreshCw className="h-3.5 w-3.5" /> Retry
      </button>
    </div>
  );
}
