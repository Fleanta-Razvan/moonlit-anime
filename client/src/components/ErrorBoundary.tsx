import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Moonlit UI ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="pt-safe pb-safe flex min-h-[100dvh] items-center justify-center bg-[#07090D] p-6 text-slate-100">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/25 bg-[#10141F] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/30">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-extrabold text-white">Something went wrong</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Moonlit Anime caught a rendering error so your data stays safe. Try recovering the view or reloading the app.
          </p>
          {this.state.message && (
            <p className="mt-3 rounded-xl border border-white/[0.07] bg-black/40 px-3 py-2 font-mono text-[11px] text-rose-200">
              {this.state.message}
            </p>
          )}
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="ac-press inline-flex min-h-[42px] items-center justify-center rounded-full bg-white/[0.08] px-4 text-xs font-bold text-slate-200 ring-1 ring-inset ring-white/10 hover:bg-white/15"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ac-press inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full bg-violet-600 px-5 text-xs font-bold text-white hover:bg-violet-500"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
