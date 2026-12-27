import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Download, FileText, Database, Table2, Sparkles, Archive } from 'lucide-react';
import { api } from '../api';
import { copyToClipboard } from '../utils/clipboard';
import { SheetModal } from './SheetModal';
import { IconCrossfade } from '../motion/primitives';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function TasteExportModal({ open, onClose }: Props) {
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getTasteMarkdownRaw()
      .then((res) => {
        if (!cancelled) setMarkdown(res.content);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to generate taste export');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function handleCopy() {
    if (!markdown) return;
    const ok = await copyToClipboard(markdown);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      setError('Could not access clipboard — expand preview below to copy manually.');
    }
  }

  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Export My Preferences" maxWidthClass="max-w-2xl">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300 ring-1 ring-inset ring-violet-400/30">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-extrabold text-white sm:text-base">
              Export Taste Preferences
            </h2>
            <p className="text-[11px] text-slate-400">AI prompts, backups &amp; ML-ready datasets</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close export modal"
          className="ac-press flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="pb-safe flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleCopy}
          disabled={!markdown || loading}
          className={`ac-press flex w-full items-center justify-between rounded-2xl bg-violet-600 p-4 text-left shadow-lg shadow-violet-600/20 hover:bg-violet-500 disabled:opacity-50 ${
            copied ? 'ac-pulse-confirm' : ''
          }`}
        >
          <div>
            <p className="text-sm font-extrabold text-white">
              {copied ? 'Copied Taste Prompt!' : 'Copy Taste Prompt for AI'}
            </p>
            <p className="mt-0.5 text-[11px] text-violet-100/85">
              Includes your S–DROP tiers, sub-ratings, dealbreakers, and ALL written positive, negative, and session notes
            </p>
          </div>
          <div className="ml-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-white">
            <IconCrossfade iconKey={copied ? 'check' : 'copy'}>
              {copied ? <Check className="h-5 w-5" /> : <Copy className="h-4 w-4" />}
            </IconCrossfade>
          </div>
        </button>

        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Download Files
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[
              { href: '/api/export/lossless', title: 'Lossless Backup', sub: 'v5.0 .json (Full Round-Trip)', icon: Download, tint: 'bg-sky-500/15 text-sky-300' },
              { href: '/api/export/csv-zip', title: 'Multi-Table ZIP', sub: '.zip Documented CSVs', icon: Archive, tint: 'bg-violet-500/15 text-violet-300' },
              { href: '/api/export/preferences?format=md', title: 'AI Markdown', sub: '.md + All Notes', icon: FileText, tint: 'bg-fuchsia-500/15 text-fuchsia-300' },
              { href: '/api/export/preferences?format=jsonl', title: 'ML Dataset', sub: '.jsonl for NN/LLM', icon: Database, tint: 'bg-emerald-500/15 text-emerald-300' },
              { href: '/api/export/preferences?format=csv', title: 'Flat CSV', sub: '.csv Spreadsheet', icon: Table2, tint: 'bg-amber-500/15 text-amber-300' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.title}
                  href={item.href}
                  className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 hover:border-white/[0.18] hover:bg-white/[0.06]"
                >
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.tint}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">{item.title}</p>
                    <p className="text-[10px] text-slate-400">{item.sub}</p>
                  </div>
                </a>
              );
            })}
          </div>
        </div>

        <details className="group rounded-2xl border border-white/[0.08] bg-[#060711]">
          <summary className="flex min-h-[42px] cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-bold text-slate-300">
            <span>Preview Markdown Output</span>
            <span className="text-[11px] font-medium text-violet-300 group-open:hidden">Expand</span>
            <span className="hidden text-[11px] font-medium text-slate-500 group-open:inline">Collapse</span>
          </summary>
          <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap border-t border-white/[0.06] p-4 font-mono text-[11px] leading-relaxed text-slate-300">
            {loading ? 'Generating your taste profile…' : markdown}
          </pre>
        </details>
      </div>
    </SheetModal>
  );
}
