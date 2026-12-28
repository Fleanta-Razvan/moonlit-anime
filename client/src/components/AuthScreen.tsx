import React, { useRef, useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { Lock, User, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { AuthStatus, AuthUser } from '../types';
import { EASE_OUT, SPRING_PILL } from '../motion/primitives';

interface Props {
  status: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
}

/**
 * Smoothly collapses/expands optional form fields via natively interruptible CSS
 * grid-template-rows (0fr <-> 1fr) + opacity + subtle translateY so switching between
 * Sign In and Create Account never jumps, flickers, or remounts shared inputs.
 */
function CollapsibleFormField({
  open,
  reducedMotion,
  children,
}: {
  open: boolean;
  reducedMotion: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      aria-hidden={!open}
      className={`grid ${
        reducedMotion
          ? ''
          : 'transition-[grid-template-rows,opacity,margin] duration-250 ease-[cubic-bezier(0.23,1,0.32,1)]'
      }`}
      style={{
        gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        marginTop: open ? '1rem' : '0px',
      }}
    >
      <div className="overflow-hidden">
        <div
          className={
            reducedMotion
              ? ''
              : 'transition-transform duration-250 ease-[cubic-bezier(0.23,1,0.32,1)]'
          }
          style={{ transform: open ? 'translateY(0)' : 'translateY(-6px)' }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function AuthScreen({ status, onAuthenticated }: Props) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [mode, setMode] = useState<'login' | 'register'>(status.needsSetup ? 'register' : 'login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const isRegister = mode === 'register';

  function switchMode(next: 'login' | 'register') {
    if (loading || next === mode) return;
    setMode(next);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError(null);

    if (isRegister) {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      if (isRegister) {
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
      submittingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="pt-safe pb-safe relative flex min-h-[100dvh] flex-col items-center justify-start overflow-x-hidden bg-[#060711] px-4 pb-12 pt-[max(2.25rem,9dvh)] sm:pt-[max(3.5rem,11dvh)]">
      {/* Subtle midnight ambient gradient */}
      <div
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 65% 45% at 50% 10%, rgba(139,92,246,0.22), transparent 68%), radial-gradient(ellipse 45% 40% at 85% 90%, rgba(99,102,241,0.14), transparent 70%)',
        }}
        className="pointer-events-none fixed inset-0"
      />

      {/* Top-anchored column keeps the brand header & card top rock-steady while optional fields expand downward */}
      <m.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.26, ease: EASE_OUT }}
        className="relative w-full max-w-md"
      >
        {/* Brand */}
        <div className="mb-7 text-center">
          <img
            src="/logo-stacked-white.svg"
            alt="Moonlit Anime"
            className="mx-auto h-22 w-auto select-none sm:h-24"
          />
          <p className="mt-3 text-sm text-slate-400">
            {status.needsSetup
              ? 'First-run Homelab Setup — create your admin account'
              : 'Personal Anime Streaming Intelligence'}
          </p>
        </div>

        {/* Glass Auth Card */}
        <div className="ac-glass-heavy rounded-[28px] border border-white/[0.11] p-6 shadow-[0_28px_80px_rgba(0,0,0,0.75)] sm:p-7">
          {status.needsSetup && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Your first account becomes the Homelab <strong>Admin</strong> and automatically imports your seeded library &amp; Tier List.
              </span>
            </div>
          )}

          {!status.needsSetup && status.registrationOpen && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mb-6 grid grid-cols-2 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.08]"
            >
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
                    role="tab"
                    aria-selected={active}
                    disabled={loading}
                    onClick={() => switchMode(tab.id)}
                    className={`ac-press relative isolate inline-flex min-h-[38px] items-center justify-center rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
                      active ? 'text-[#060711]' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {active && (
                      <m.span
                        layoutId="auth-mode-pill"
                        transition={prefersReducedMotion ? { duration: 0 } : SPRING_PILL}
                        className="absolute inset-0 z-0 rounded-full bg-white"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate={false}>
            {/* Shared Username field — stays mounted continuously to preserve focus, input & autofill */}
            <div>
              <label htmlFor="auth-username" className="mb-1.5 block text-xs font-medium text-slate-300">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="auth-username"
                  name="username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 transition-colors focus:border-violet-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Smoothly collapsible Display Name (Create Account only) */}
            <CollapsibleFormField open={isRegister} reducedMotion={prefersReducedMotion}>
              <label htmlFor="auth-display-name" className="mb-1.5 block text-xs font-medium text-slate-300">
                Display Name <span className="text-slate-500">(optional)</span>
              </label>
              <input
                id="auth-display-name"
                name="displayName"
                type="text"
                tabIndex={isRegister ? 0 : -1}
                disabled={!isRegister}
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="How should we greet you?"
                className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 px-3.5 text-sm text-white placeholder-slate-500 transition-colors focus:border-violet-400 focus:outline-none"
              />
            </CollapsibleFormField>

            {/* Shared Password field — stays mounted continuously */}
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                {isRegister && (
                  <span className="text-[10px] font-medium text-slate-400">8+ characters</span>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  required
                  minLength={isRegister ? 8 : 1}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'}
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 transition-colors focus:border-violet-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Smoothly collapsible Confirm Password (Create Account only) */}
            <CollapsibleFormField open={isRegister} reducedMotion={prefersReducedMotion}>
              <label htmlFor="auth-confirm-password" className="mb-1.5 block text-xs font-medium text-slate-300">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="auth-confirm-password"
                  name="confirmPassword"
                  type="password"
                  required={isRegister}
                  minLength={isRegister ? 8 : undefined}
                  tabIndex={isRegister ? 0 : -1}
                  disabled={!isRegister}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                  className="h-11 w-full rounded-xl border border-white/[0.10] bg-[#060711]/85 pl-10 pr-4 text-sm text-white placeholder-slate-500 transition-colors focus:border-violet-400 focus:outline-none"
                />
              </div>
            </CollapsibleFormField>

            {/* Smoothly collapsible validation/server error banner */}
            <CollapsibleFormField open={Boolean(error)} reducedMotion={prefersReducedMotion}>
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200"
              >
                {error || ''}
              </div>
            </CollapsibleFormField>

            <button
              type="submit"
              disabled={loading}
              className="ac-press mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-[#060711] hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {isRegister ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {loading
                      ? 'Creating Account…'
                      : status.needsSetup
                      ? 'Create Admin Account & Launch'
                      : 'Create Account'}
                  </span>
                </>
              ) : (
                <>
                  <span>{loading ? 'Signing In…' : 'Sign In'}</span>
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
