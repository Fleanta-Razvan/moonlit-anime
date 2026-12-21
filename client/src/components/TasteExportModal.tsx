import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Download, FileText, Database, Table2, Sparkles } from 'lucide-react';
import { api } from '../api';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function TasteExportModal({ open, onClose }: Props) {
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .getTasteMarkdownRaw()
      .then((res) => setMarkdown(res.content))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function handleCopy() {
    if (!markdown) return;
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export My Preferences"
      className="ac-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="ac-modal-enter modal-max-h flex w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border-t border-white/15 bg-[#0D111A] shadow-2xl sm:max-h-[88vh] sm:rounded-3xl sm:border sm:border-white/10"
      >
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 ring-1 ring-inset ring-indigo-500/30">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white sm:text-base">Export Taste Preferences</h2>
              <p className="text-[11px] text-slate-400">AI prompts, backups & ML-ready datasets</p>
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

        {/* Scrollable Body */}
        <div className="pb-safe flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {/* Primary Hero Action: Copy AI Prompt */}
          <button
            type="button"
            onClick={handleCopy}
            disabled={!markdown || loading}
            className="ac-press flex w-full items-center justify-between rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 p-4 text-left shadow-lg shadow-indigo-600/20 transition hover:brightness-110 disabled:opacity-50"
          >
            <div>
              <p className="text-sm font-extrabold text-white">
                {copied ? 'Copied Taste Prompt!' : 'Copy Taste Prompt for AI'}
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-100/85">
                Paste straight into Gemini, ChatGPT, or Claude with your S-Tier DNA & liked/disliked summaries
              </p>
            </div>
            <div className="ml-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-white">
              {copied ? <Check className="h-5 w-5" /> : <Copy className="h-4 w-4" />}
            </div>
          </button>

          {/* 2x2 Download Grid */}
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Download Files
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <a
                href="/api/export/preferences?format=md"
                className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 hover:border-indigo-400/50 hover:bg-white/[0.06]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Markdown</p>
                  <p className="text-[10px] text-slate-400">.md Taste Log</p>
                </div>
              </a>

              <a
                href="/api/export/preferences?format=jsonl"
                className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 hover:border-emerald-400/50 hover:bg-white/[0.06]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                  <Database className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">ML Dataset</p>
                  <p className="text-[10px] text-slate-400">.jsonl for NN/LLM</p>
                </div>
              </a>

              <a
                href="/api/export/preferences?format=json"
                className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 hover:border-sky-400/50 hover:bg-white/[0.06]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                  <Download className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Full Backup</p>
                  <p className="text-[10px] text-slate-400">.json Archive</p>
                </div>
              </a>

              <a
                href="/api/export/preferences?format=csv"
                className="ac-press flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5 hover:border-amber-400/50 hover:bg-white/[0.06]"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                  <Table2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Spreadsheet</p>
                  <p className="text-[10px] text-slate-400">.csv Table</p>
                </div>
              </a>
            </div>
          </div>

          {/* Collapsible Live Preview */}
          <details className="group rounded-2xl border border-white/[0.08] bg-[#07090D]">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-bold text-slate-300">
              <span>Preview Markdown Output</span>
              <span className="text-[11px] font-medium text-indigo-300 group-open:hidden">Expand ↓</span>
              <span className="hidden text-[11px] font-medium text-slate-500 group-open:inline">Collapse ↑</span>
            </summary>
            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap border-t border-white/[0.06] p-4 font-mono text-[11px] leading-relaxed text-slate-300">
              {loading ? 'Generating your taste profile...' : markdown}
            </pre>
          </details>
        </div>
      </div>
    </div>
  );
}
