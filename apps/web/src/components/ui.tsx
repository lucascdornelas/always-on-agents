import type { ReactNode } from 'react';
import type { BotAvatarVariant, TraceLevel } from '@always-on/shared';

export type BadgeVariant = 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'dark';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  info: 'bg-info-bg text-info-text',
  success: 'bg-success-bg text-success-text',
  warning: 'bg-warning-bg text-warning-text',
  danger: 'bg-danger-bg text-danger-text',
  neutral: 'bg-surface-subtle text-ink-700 border border-ink-200',
  dark: 'bg-ink-900 text-white',
};

export function StatusBadge({
  variant = 'info',
  children,
  className = '',
}: {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-sm ${BADGE_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

const AVATAR_CLASSES: Record<BotAvatarVariant, string> = {
  brand: 'bg-brand-500 text-white',
  navy: 'bg-ink-900 text-accent-lime',
  azure: 'bg-brand-700 text-white',
  info: 'bg-info-bg text-info-text border border-brand-200',
};

export function BotAvatar({
  name,
  variant = 'brand',
  size = 'md',
}: {
  name: string;
  variant?: BotAvatarVariant;
  size?: 'sm' | 'md' | 'lg';
}) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'sm'
      ? 'w-7 h-7 text-xs'
      : size === 'lg'
        ? 'w-10 h-10 text-sm'
        : 'w-8 h-8 text-xs';

  return (
    <div
      className={`shrink-0 rounded-lg font-display font-semibold flex items-center justify-center ${sizeClass} ${AVATAR_CLASSES[variant]}`}
    >
      {initials || 'B'}
    </div>
  );
}

export function traceLevelToBadge(level: TraceLevel): BadgeVariant {
  if (level === 'success') return 'success';
  if (level === 'warning') return 'warning';
  if (level === 'error') return 'danger';
  return 'info';
}

export function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}
