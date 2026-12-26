import React, { useState, useEffect, useCallback } from 'react';
import { X, Download, Copy, Check, Image as ImageIcon, Loader2, Share } from 'lucide-react';
import type { ScoredAnime, TierKey } from '../types';
import { renderTierListToCanvas, type TierExportOptions } from '../utils/tierImageExport';
import { SheetModal } from './SheetModal';
import { IconCrossfade } from '../motion/primitives';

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
  const [renderError, setRenderError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const canShareFiles =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const renderPreview = useCallback(async () => {
    if (!open) return;
    setRendering(true);
    setRenderError(null);
    try {
      const canvas = await renderTierListToCanvas(tiers, board, opts);
      setCanvasRef(canvas);
      setPreviewUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : 'Could not render tier list preview');
    } finally {
      setRendering(false);
    }
  }, [open, tiers, board, opts]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(renderPreview, 120);
    return () => window.clearTimeout(t);
  }, [open, renderPreview]);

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
        window.setTimeout(() => setCopied(false), 2000);
      } else {
        handleDownload();
      }
    } catch {
      handleDownload();
    }
  }

  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Export Tier List as PNG" maxWidthClass="max-w-3xl">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 ring-1 ring-inset ring-amber-400/30">
            <ImageIcon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-extrabold text-white sm:text-base">
              Export Tier List PNG
            </h2>
            <p className="text-[11px] text-slate-400">2x Retina image · ready to save or share</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close export PNG"
          className="ac-press flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        {renderError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {renderError}
          </div>
        )}

        <div className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#060711] p-2">
          {rendering && !previewUrl ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
              Rendering 2x PNG…
            </div>
          ) : previewUrl ? (
            <>
              {rendering && (
                <div className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-2.5 py-1 text-[10px] font-semibold text-violet-300 backdrop-blur">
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

        <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Image Title
            </label>
            <input
              type="text"
              value={opts.title}
              onChange={(e) => setOpts((o) => ({ ...o, title: e.target.value }))}
              className="h-10 w-full rounded-xl border border-white/[0.10] bg-[#060711] px-3.5 text-sm text-white focus:border-violet-400 focus:outline-none sm:text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['classic', 'oled'] as const).map((th) => (
              <button
                key={th}
                type="button"
                onClick={() => setOpts((o) => ({ ...o, theme: th }))}
                className={`ac-press inline-flex min-h-[38px] items-center justify-center rounded-full px-3.5 text-xs font-bold ring-1 ring-inset transition-colors ${
                  opts.theme === th
                    ? 'bg-white text-[#060711] ring-white'
                    : 'bg-[#060711] text-slate-400 ring-white/[0.10] hover:text-white'
                }`}
              >
                {th === 'classic' ? 'Midnight Indigo' : 'OLED Pure Black'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-0.5">
            {(
              [
                { key: 'showTitles' as const, label: 'Show Titles' },
                { key: 'showFooter' as const, label: 'Footer & Date' },
                { key: 'includeEmptyTiers' as const, label: 'Empty Rows' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setOpts((o) => ({ ...o, [opt.key]: !o[opt.key] }))}
                className={`ac-press inline-flex min-h-[36px] items-center rounded-full px-3.5 text-xs font-semibold ring-1 ring-inset transition-colors ${
                  opts[opt.key]
                    ? 'bg-violet-500/20 text-violet-200 ring-violet-400/40'
                    : 'bg-white/[0.04] text-slate-400 ring-white/[0.09]'
                }`}
              >
                {opts[opt.key] ? '✓ ' : ''}
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pb-safe flex items-center gap-2.5 border-t border-white/[0.08] bg-[#080A17] px-5 pt-3.5 sm:justify-end sm:px-6 sm:pb-4">
        <button
          type="button"
          onClick={handleCopy}
          disabled={!canvasRef || rendering}
          className="ac-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-white/[0.08] px-4 text-xs font-bold text-white ring-1 ring-inset ring-white/[0.14] hover:bg-white/[0.14] disabled:opacity-50 sm:flex-none sm:px-5"
        >
          <IconCrossfade iconKey={copied ? 'check' : 'copy'}>
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </IconCrossfade>
          {copied ? 'Copied!' : 'Copy'}
        </button>

        {canShareFiles ? (
          <button
            type="button"
            onClick={handleShareOrSave}
            disabled={!canvasRef || rendering}
            className="ac-press inline-flex min-h-[44px] flex-[1.5] items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50 sm:flex-none sm:px-6"
          >
            <Share className="h-4 w-4" />
            Save / Share PNG
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDownload}
            disabled={!canvasRef || rendering}
            className="ac-press inline-flex min-h-[44px] flex-[1.5] items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50 sm:flex-none sm:px-6"
          >
            <Download className="h-4 w-4" />
            Download PNG
          </button>
        )}
      </div>
    </SheetModal>
  );
}
