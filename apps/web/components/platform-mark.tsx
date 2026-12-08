import type { PlatformId } from '@mediaflow/shared';
import { Link2 } from 'lucide-react';
import { cn } from './ui';

/**
 * Neutral platform marks (monogram + tint). We deliberately don't reproduce
 * platform logos; names and a recognizable tint are enough for identification.
 */
export const PLATFORM_META: Record<PlatformId, { name: string; mono: string; tint: string }> = {
  'internet-archive': { name: 'Internet Archive', mono: 'IA', tint: '#a1a1aa' },
  'wikimedia-commons': { name: 'Wikimedia Commons', mono: 'W', tint: '#3b82f6' },
  vimeo: { name: 'Vimeo', mono: 'V', tint: '#22b8f0' },
  direct: { name: 'Direct file', mono: '', tint: '#8b5cf6' },
  youtube: { name: 'YouTube', mono: 'YT', tint: '#ef4444' },
  facebook: { name: 'Facebook', mono: 'f', tint: '#3b82f6' },
  instagram: { name: 'Instagram', mono: 'IG', tint: '#ec4899' },
  tiktok: { name: 'TikTok', mono: 'TT', tint: '#14b8a6' },
  x: { name: 'X (Twitter)', mono: 'X', tint: '#a1a1aa' },
  reddit: { name: 'Reddit', mono: 'R', tint: '#f97316' },
  dailymotion: { name: 'Dailymotion', mono: 'D', tint: '#6366f1' },
  pinterest: { name: 'Pinterest', mono: 'P', tint: '#e11d48' },
  twitch: { name: 'Twitch', mono: 'Tw', tint: '#a855f7' },
};

export function PlatformMark({ id, size = 'md', className }: { id: PlatformId; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const m = PLATFORM_META[id] ?? PLATFORM_META.direct;
  const dim = size === 'sm' ? 'size-5 text-[9px] rounded-md' : size === 'lg' ? 'size-10 text-sm rounded-xl' : 'size-7 text-[11px] rounded-lg';
  return (
    <span
      className={cn('inline-grid shrink-0 place-items-center border font-semibold tracking-tight', dim, className)}
      style={{ color: m.tint, borderColor: `color-mix(in oklab, ${m.tint} 35%, transparent)`, background: `color-mix(in oklab, ${m.tint} 12%, transparent)` }}
      aria-hidden
    >
      {m.mono || <Link2 className="size-3.5" />}
    </span>
  );
}
