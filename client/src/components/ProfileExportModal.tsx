import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, Image as ImageIcon, Loader2, Share, X } from 'lucide-react';
import type { PublicProfileResponse } from '../types';
import { renderProfileCardToCanvas, type ProfileExportOptions } from '../utils/profileImageExport';
import { SheetModal } from './SheetModal';
import { IconCrossfade } from '../motion/primitives';

interface Props {
  open: boolean;
  data: PublicProfileResponse;
  onClose: () => void;
}

export function ProfileExportModal({ open, data, onClose }: Props) {
  const [opts, setOpts] = useState<ProfileExportOptions>({
    layout: 'wide',
    showStats: true,
    showShowcase: true,
    showQuote: true,
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [canvasRef, setCanvasRef] = useState<HTMLCanvasElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const canShareFiles =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const renderPreview = useCallback(async () => {
    if (!open) return;
    setRendering(true);
    setError(null);
    try {
      const canvas = await renderProfileCardToCanvas(data, opts);
      setCanvasRef(canvas);
      setPreviewUrl(canvas.toDataURL('image/png'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not render profile card image');
    } finally {
      setRendering(false);
    }
  }, [open, data, opts]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(renderPreview, 100);
    return () => window.clearTimeout(t);
  }, [open, renderPreview]);

  function handleDownload() {
    if (!canvasRef) return;
    const link = document.createElement('a');
    link.download = `moonlit-profile-${data.profile.username}-${opts.layout}.png`;
    link.href = canvasRef.toDataURL('image/png');
    link.click();
  }

  async function handleShareOrSave() {
    if (!canvasRef) return;
    const blob: Blob | null = await new Promise((resolve) => canvasRef.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const file = new File([blob], `moonlit-profile-${data.profile.username}-${opts.layout}.png`, {
      type: 'image/png',
    });
    if (canShareFiles && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `${data.profile.display_name} — Moonlit Anime` });
        return;
      } catch {
        return;
      }
    }
    handleDownload();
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
    <SheetModal open={open} onClose={onClose} ariaLabel="Export Profile Card PNG" maxWidthClass="max-w-3xl" showGrabHandle>
      <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-500/20 text-violet-300 ring-1 ring-inset ring-violet-400/35">
            <ImageIcon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-extrabold text-white sm:text-base">Export Profile Card PNG</h2>
            <p className="text-[11px] text-slate-400">2x Retina shareable card for Discord, Instagram &amp; friends</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile export"
          className="ac-press flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="ac-scroll-contain flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="relative overflow-hidden rounded-3xl border border-white/[0.09] bg-[#060711] p-2.5">
          {rendering && !previewUrl ? (
            <div className="flex h-52 items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
              Rendering 2x Retina profile card…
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
                alt="Profile Card Preview"
                className="mx-auto max-h-[42vh] w-auto rounded-2xl object-contain sm:max-h-[48vh]"
              />
            </>
          ) : null}
        </div>

        <div className="space-y-3 rounded-3xl border border-white/[0.08] bg-white/[0.025] p-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'wide' as const, label: 'Wide Card (16:9)' },
                { id: 'story' as const, label: 'Phone Story Card' },
              ] as const
            ).map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setOpts((o) => ({ ...o, layout: l.id }))}
                className={`ac-press inline-flex min-h-[38px] items-center justify-center rounded-full px-3.5 text-xs font-bold ring-1 ring-inset transition-colors ${
                  opts.layout === l.id
                    ? 'bg-white text-[#060711] ring-white'
                    : 'bg-white/[0.04] text-slate-300 ring-white/[0.10] hover:text-white'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: 'showStats' as const, label: 'Include Stats' },
                { key: 'showShowcase' as const, label: 'Include Showcase Posters' },
                { key: 'showQuote' as const, label: 'Include Quote' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setOpts((o) => ({ ...o, [t.key]: !o[t.key] }))}
                className={`ac-press inline-flex min-h-[36px] items-center rounded-full px-3.5 text-xs font-semibold ring-1 ring-inset transition-colors ${
                  opts[t.key]
                    ? 'bg-violet-500/20 text-violet-200 ring-violet-400/40'
                    : 'bg-white/[0.04] text-slate-400 ring-white/[0.09]'
                }`}
              >
                {opts[t.key] ? '✓ ' : ''}
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="pb-safe flex items-center gap-2.5 border-t border-white/[0.08] bg-white/[0.02] px-5 pt-3.5 sm:justify-end sm:px-6 sm:pb-4">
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
