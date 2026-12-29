import { cloneElement, isValidElement, useId } from 'react';
import React from 'react';
import { CheckCircle2, AlertCircle, Loader2, Save } from 'lucide-react';
import type { AuthUser } from '../../types';
import { AnimatedToggle } from '../../motion/primitives';

export function UserAvatar({
  user,
  size = 'md',
  className = '',
}: {
  user: Pick<AuthUser, 'display_name' | 'username' | 'avatar_url'>;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const dims =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
      ? 'h-14 w-14 text-base'
      : size === 'xl'
      ? 'h-20 w-20 text-xl'
      : 'h-10 w-10 text-xs';
  const initials = (user.display_name || user.username || 'U').slice(0, 2).toUpperCase();

  if (user.avatar_url) {
    return (
      <img
        src={user.avatar_url}
        alt={user.display_name || user.username}
        className={`${dims} rounded-full object-cover ring-1 ring-white/20 ${className}`}
      />
    );
  }
  return (
    <div
      className={`${dims} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 font-extrabold text-white ring-1 ring-inset ring-white/20 ${className}`}
    >
      {initials}
    </div>
  );
}

export function SettingsPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
      <div className="space-y-1">
        <h1 className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
          {title}
        </h1>
        <p className="text-xs leading-relaxed text-slate-400 sm:text-[13px]">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SettingsSection({
  title,
  description,
  icon: Icon,
  headerRight,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="ac-surface-card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            {Icon && <Icon className="h-4 w-4 text-violet-400" />}
            <h2 className="text-sm font-bold text-white">{title}</h2>
          </div>
          {description && <p className="text-xs text-slate-400">{description}</p>}
        </div>
        {headerRight}
      </div>
      {children}
    </section>
  );
}

export function SettingsField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  const generatedId = useId();
  // Associate the label with a native control so screen readers (and label clicks) reach it
  const isNativeControl =
    isValidElement<{ id?: string }>(children) &&
    typeof children.type === 'string' &&
    ['input', 'textarea', 'select'].includes(children.type);
  const controlId = isNativeControl ? children.props.id ?? generatedId : undefined;

  return (
    <div className="space-y-1.5">
      <label htmlFor={controlId} className="block text-xs font-semibold text-slate-200">
        {label}
      </label>
      {isNativeControl ? cloneElement(children, { id: controlId }) : children}
      {error ? (
        <p className="text-[11px] font-medium text-rose-300">{error}</p>
      ) : hint ? (
        <p className="text-[11px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function SettingsBanner({
  status,
}: {
  status: { ok: boolean; text: string } | null;
}) {
  if (!status) return null;
  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium ${
        status.ok
          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
      }`}
    >
      {status.ok ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
      )}
      <span>{status.text}</span>
    </div>
  );
}

export function SettingsToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.025] px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-xs font-bold text-white sm:text-[13px]">{title}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{description}</p>
      </div>
      <AnimatedToggle checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

export function SettingsSaveButton({
  saving,
  label = 'Save Changes',
  onClick,
  type = 'button',
}: {
  saving: boolean;
  label?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      disabled={saving}
      onClick={onClick}
      className="ac-press inline-flex min-h-[40px] items-center justify-center gap-2 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg shadow-violet-600/20 hover:bg-violet-500 disabled:opacity-50"
    >
      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
      {saving ? 'Saving…' : label}
    </button>
  );
}

export const INPUT_CLS =
  'h-10 w-full rounded-2xl border border-white/[0.10] bg-white/[0.04] px-3.5 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none';

export const SELECT_CLS =
  'ac-select h-10 w-full rounded-2xl border border-white/[0.10] bg-white/[0.04] pl-3.5 text-xs text-white focus:border-violet-400 focus:outline-none';

export const TEXTAREA_CLS =
  'w-full rounded-2xl border border-white/[0.10] bg-white/[0.04] p-3 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none';
