import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, Copy, Check, Image as ImageIcon, Loader2, Share } from 'lucide-react';
import type { ScoredAnime, TierKey } from '../types';
import { renderTierListToCanvas, type TierExportOptions } from '../utils/tierImageExport';

interface Props {
  open: boolean;
  tiers: TierKey[];
  board: Record<TierKey, ScoredAnime[]>;
  username: string;
  displayName: string;
  onClose: () => void;
}

export function TierExportModal({ open, tiers, board, username, displayName, onClose }: Props) {
  const [opts, setOpts] = useState<TierExportOptions>({
    title: `${displayName}'s Anime Tier List`,
    username,
    theme: 'classic',
    showTitles: true,
    showFooter: true,
    includeEmptyTiers: false,
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [canvasRef, setCanvasRef] = useState<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const [copied, setCopied] = useState(false);

  const canShareFiles =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const renderPreview = useCallback(async () => {
    if (!open) return;
    setRendering(true);
    try {
      const canvas = await renderTierListToCanvas(tiers, board, opts);
      setCanvasRef(canvas);
      setPreviewUrl(canvas.toDataURL('image/png'));
    } finally {
      setRendering(false);
    }
  }, [open, tiers, board, opts]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(renderPreview, 140);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
    };
  }, [open, renderPreview]);

  if (!open) return null;

  async function handleShareOrSave() {
    if (!canvasRef) return;
    const blob: Blob | null = await new Promise((resolve) => canvasRef.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const file = new File([blob], `anime-tier-list-${username}.png`, { type: 'image/png' });
    if (canShareFiles && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: opts.title });
        return;
      } catch {
        // User cancelled or share unsupported — fall through cleanly
        return;
      }
    }
    handleDownload();
  }

  function handleDownload() {
    if (!canvasRef) return;
    const link = document.createElement('a');
    link.download = `anime-tier-list-${username}.png`;
    link.href = canvasRef.toDataURL('image/png');
    link.click();
  }

  async function handleCopy() {
    if (!canvasRef) return;
    try {
      const blob: Blob | null = await new Promise((resolve) => canvasRef.toBlob(resolve, 'image/png'));
      if (blob && navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        handleDownload();
      }
    } catch {
      handleDownload();
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Tier List as PNG"
      className="ac-backdrop-enter fixed inset-0 z-[80] flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h flex w-full max-w-3xl flex-col overflow-hidden rounded-t-[28px] border-t border-white/15 bg-[#0D111A] shadow-2xl sm:max-h-[90vh] sm:rounded-3xl sm:border sm:border-white/10"
      >
        {/* Mobile Grab Handle */}
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-inset ring-amber-400/30">
              <ImageIcon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white sm:text-base">Export Tier List PNG</h2>
              <p className="text-[11px] text-slate-400">2x Retina image · ready to save or share</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Single Clean Scrollable Body (never squishes on iOS!) */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {/* Preview Frame */}
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#06080C] p-2">
            {rendering && !previewUrl ? (
              <div className="flex h-48 items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                Rendering 2x PNG...
              </div>
            ) : previewUrl ? (
              <>
                {rendering && (
                  <div className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-2.5 py-1 text-[10px] font-semibold text-indigo-300 backdrop-blur">
                    <Loader2 className="h-3 w-3 animate-spin" /> Updating
                  </div>
                )}
                <img
                  src={previewUrl}
                  alt="Tier List Preview"
                  className="mx-auto max-h-[38vh] w-auto rounded-xl object-contain sm:max-h-[46vh]"
                />
              </>
            ) : null}
          </div>

          {/* Clean Controls */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
            <div>
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Image Title
              </label>
              <input
                type="text"
                value={opts.title}
                onChange={(e) => setOpts((o) => ({ ...o, title: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#07090D] px-3.5 py-2.5 text-sm text-white focus:border-indigo-400 focus:outline-none sm:py-2 sm:text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['classic', 'oled'] as const).map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setOpts((o) => ({ ...o, theme: th }))}
                  className={`ac-press rounded-xl py-2.5 text-xs font-bold transition ring-1 ring-inset ${
                    opts.theme === th
                      ? 'bg-white text-[#07090D] ring-white'
                      : 'bg-[#07090D] text-slate-400 ring-white/10 hover:text-white'
                  }`}
                >
                  {th === 'classic' ? 'Classic Dark' : 'OLED Pure Black'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setOpts((o) => ({ ...o, showTitles: !o.showTitles }))}
                className={`ac-press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ring-1 ring-inset ${
                  opts.showTitles
                    ? 'bg-indigo-500/20 text-indigo-200 ring-indigo-400/40'
                    : 'bg-white/[0.04] text-slate-400 ring-white/10'
                }`}
              >
                {opts.showTitles ? '✓ ' : ''}Show Titles
              </button>

              <button
                type="button"
                onClick={() => setOpts((o) => ({ ...o, showFooter: !o.showFooter }))}
                className={`ac-press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ring-1 ring-inset ${
                  opts.showFooter
                    ? 'bg-indigo-500/20 text-indigo-200 ring-indigo-400/40'
                    : 'bg-white/[0.04] text-slate-400 ring-white/10'
                }`}
              >
                {opts.showFooter ? '✓ ' : ''}Footer & Date
              </button>

              <button
                type="button"
                onClick={() => setOpts((o) => ({ ...o, includeEmptyTiers: !o.includeEmptyTiers }))}
                className={`ac-press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ring-1 ring-inset ${
                  opts.includeEmptyTiers
                    ? 'bg-indigo-500/20 text-indigo-200 ring-indigo-400/40'
                    : 'bg-white/[0.04] text-slate-400 ring-white/10'
                }`}
              >
                {opts.includeEmptyTiers ? '✓ ' : ''}Empty Rows
              </button>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="pb-safe flex items-center gap-2.5 border-t border-white/[0.08] bg-[#0B0F17] px-5 pt-3.5 sm:justify-end sm:px-6 sm:pb-4">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!canvasRef || rendering}
            className="ac-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-white/[0.08] px-4 text-xs font-bold text-white ring-1 ring-inset ring-white/15 hover:bg-white/[0.15] disabled:opacity-50 sm:flex-none sm:px-5"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copied!' : 'Copy'}
          </button>

          {canShareFiles ? (
            <button
              type="button"
              onClick={handleShareOrSave}
              disabled={!canvasRef || rendering}
              className="ac-press inline-flex min-h-[44px] flex-[1.5] items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-[#07090D] hover:bg-slate-200 disabled:opacity-50 sm:flex-none sm:px-6"
            >
              <Share className="h-4 w-4" />
              Save / Share PNG
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDownload}
              disabled={!canvasRef || rendering}
              className="ac-press inline-flex min-h-[44px] flex-[1.5] items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-[#07090D] hover:bg-slate-200 disabled:opacity-50 sm:flex-none sm:px-6"
            >
              <Download className="h-4 w-4" />
              Download PNG
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
