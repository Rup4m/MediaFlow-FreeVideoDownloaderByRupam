'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from 'react';

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-[background,color,border,box-shadow,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 select-none whitespace-nowrap';
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg shadow-[0_1px_0_0_rgba(255,255,255,0.15)_inset,0_8px_24px_-8px_var(--glow)] hover:brightness-110',
  secondary: 'border border-line bg-surface text-fg hover:bg-surface-2 hover:border-line-strong',
  ghost: 'text-muted hover:text-fg hover:bg-surface-2',
  danger: 'border border-danger/30 text-danger hover:bg-danger/10',
};
const sizes: Record<Size, string> = { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4 text-sm', lg: 'h-12 px-6 text-[15px]' };

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button className={cn(base, variants[variant], sizes[size], className)} disabled={loading || props.disabled} {...props}>
      {loading && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = 'secondary', size = 'md', className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={cn(base, variants[variant], sizes[size], className)} {...props} />;
}

type Tone = 'neutral' | 'accent' | 'success' | 'danger' | 'warn';
const tones: Record<Tone, string> = {
  neutral: 'border-line bg-surface-2 text-muted',
  accent: 'border-accent/25 bg-accent/10 text-accent',
  success: 'border-success/25 bg-success/10 text-success',
  danger: 'border-danger/25 bg-danger/10 text-danger',
  warn: 'border-warn/25 bg-warn/10 text-warn',
};

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-4', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Card({ className, children, ...rest }: ComponentProps<'div'>) {
  return (
    <div className={cn('rounded-2xl border border-line bg-surface', className)} {...rest}>
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-lg', className)} aria-hidden />;
}

/** Real progress only: pass null to show an indeterminate bar (never a fake percentage). */
export function ProgressBar({ value, tone = 'accent', className }: { value: number | null | undefined; tone?: 'accent' | 'success' | 'danger'; className?: string }) {
  const color = tone === 'success' ? 'bg-success' : tone === 'danger' ? 'bg-danger' : 'bg-accent';
  const indeterminate = value == null;
  return (
    <div
      className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-surface-2', indeterminate && 'progress-indeterminate', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}
    >
      {!indeterminate && <div className={cn('h-full rounded-full transition-[width] duration-300 ease-out', color)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      <div className="mb-4 grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-muted">{icon}</div>
      <h3 className="text-[15px] font-medium">{title}</h3>
      {children && <p className="mt-1.5 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SectionHeading({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      {eyebrow && <p className="mb-2 text-xs font-medium tracking-wide text-accent uppercase">{eyebrow}</p>}
      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
      {children && <p className="mt-3 text-[15px] text-muted">{children}</p>}
    </div>
  );
}

export function Alert({ tone = 'neutral', icon, title, children, className }: { tone?: Tone; icon?: ReactNode; title?: string; children?: ReactNode; className?: string }) {
  const border = { neutral: 'border-line', accent: 'border-accent/30', success: 'border-success/30', danger: 'border-danger/30', warn: 'border-warn/30' }[tone];
  const bg = { neutral: 'bg-surface', accent: 'bg-accent/5', success: 'bg-success/5', danger: 'bg-danger/5', warn: 'bg-warn/5' }[tone];
  const fg = { neutral: 'text-muted', accent: 'text-accent', success: 'text-success', danger: 'text-danger', warn: 'text-warn' }[tone];
  return (
    <div className={cn('flex gap-3 rounded-xl border p-4 text-sm', border, bg, className)} role={tone === 'danger' ? 'alert' : undefined}>
      {icon && <div className={cn('mt-0.5 shrink-0', fg)}>{icon}</div>}
      <div className="min-w-0">
        {title && <p className="font-medium text-fg">{title}</p>}
        {children && <div className={cn('text-muted', title && 'mt-1')}>{children}</div>}
      </div>
    </div>
  );
}
