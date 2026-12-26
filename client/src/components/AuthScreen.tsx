import React, { useState } from 'react';
import { m } from 'motion/react';
import { Lock, User, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { AuthStatus, AuthUser } from '../types';
import { EASE_OUT, SPRING_PILL } from '../motion/primitives';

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
    <div className="pt-safe pb-safe relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#060711] px-4 py-12">
      {/* Subtle midnight ambient gradient */}
      <div
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 10%, rgba(139,92,246,0.22), transparent 68%), radial-gradient(ellipse 45% 40% at 85% 90%, rgba(99,102,241,0.14), transparent 70%)',
        }}
        className="pointer-events-none fixed inset-0"
      />

      <m.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: EASE_OUT }}
        className="relative w-full max-w-md"
      >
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
              : 'Personal Anime Streaming Intelligence'}
          </p>
        </div>

        {/* Glass Auth Card */}
        <div className="ac-glass-heavy rounded-[28px] border border-white/[0.11] p-7 shadow-[0_28px_80px_rgba(0,0,0,0.75)]">
          {status.needsSetup && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Your first account becomes the Homelab <strong>Admin</strong> and automatically imports your seeded library &amp; Tier List.
              </span>
            </div>
          )}

          {!status.needsSetup && status.registrationOpen && (
            <div className="mb-6 grid grid-cols-2 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.08]">
              {(
                [
                  { id: 'login' as const, label: 'Sign In' },
                  { id: 'register' as const, label: 'Create Account' },
                ] as const
              ).map((tab) => {
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setMode(tab.id);
                      setError(null);
                    }}
                    className={`ac-press relative isolate inline-flex min-h-[38px] items-center justify-center rounded-full px-4 text-xs font-semibold transition-colors ${
                      active ? 'text-[#060711]' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {active && (
                      <m.span
                        layoutId="auth-mode-pill"
                        transition={SPRING_PILL}
                        className="absolute inset-0 z-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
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
                  placeholder="Enter username"
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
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
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 px-3.5 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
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
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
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
                    className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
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
              className="ac-press mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-[#060711] hover:bg-slate-200 disabled:opacity-50"
            >
              {mode === 'register' ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  {loading
                    ? 'Creating Account…'
                    : status.needsSetup
                    ? 'Create Admin Account & Launch'
                    : 'Create Account'}
                </>
              ) : (
                <>
                  {loading ? 'Signing In…' : 'Sign In'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Self-hosted &amp; private · scrypt hashed · SQLite persisted locally
        </p>
      </m.div>
    </div>
  );
}
