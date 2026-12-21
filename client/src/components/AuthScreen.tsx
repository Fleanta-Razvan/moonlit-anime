import React, { useState } from 'react';
import { Lock, User, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { AuthStatus, AuthUser } from '../types';

interface Props {
  status: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({ status, onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>(status.needsSetup ? 'register' : 'login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({
          username,
          password,
          displayName: displayName || username,
        });
        onAuthenticated(res.user);
      } else {
        const res = await api.login({ username, password });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="pt-safe pb-safe relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#07090D] px-4 py-12">
      {/* Subtle atmospheric glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[780px] -translate-x-1/2 rounded-full bg-indigo-600/15 blur-[140px]" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-[360px] w-[480px] rounded-full bg-violet-600/10 blur-[130px]" />

      <div className="relative w-full max-w-md">
        {/* Brand */}
        <div className="mb-8 text-center">
          <img
            src="/logo-stacked-white.svg"
            alt="Moonlit Anime"
            className="mx-auto h-24 w-auto select-none"
          />
          <p className="mt-3 text-sm text-slate-400">
            {status.needsSetup
              ? 'First-run Homelab Setup — create your admin account'
              : 'Tier-List-Anchored Watchlist Intelligence'}
          </p>
        </div>

        {/* Glass Card */}
        <div className="rounded-3xl border border-white/[0.09] bg-[#10141F]/90 p-7 shadow-2xl backdrop-blur-xl">
          {status.needsSetup && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Your first account becomes the Homelab <strong>Admin</strong> and automatically imports your pre-seeded library & S/A+ Tier List.
              </span>
            </div>
          )}

          {!status.needsSetup && status.registrationOpen && (
            <div className="mb-6 grid grid-cols-2 rounded-xl bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'login' ? 'bg-white text-[#07090D] shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'register' ? 'bg-white text-[#07090D] shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Username</label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. radu"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:bg-white/[0.06] focus:outline-none"
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Display Name <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How should we greet you?"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:bg-white/[0.06] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:bg-white/[0.06] focus:outline-none"
                />
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Confirm Password</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-indigo-400 focus:bg-white/[0.06] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-[#07090D] transition hover:bg-slate-200 disabled:opacity-50"
            >
              {mode === 'register' ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  {loading
                    ? 'Creating Account...'
                    : status.needsSetup
                    ? 'Create Admin Account & Launch'
                    : 'Create Account'}
                </>
              ) : (
                <>
                  {loading ? 'Signing In...' : 'Sign In'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Self-hosted & private · Passwords hashed with scrypt · SQLite persisted locally
        </p>
      </div>
    </div>
  );
}
