'use client';

import type { CapabilityStatus, PlatformInfo } from '@mediaflow/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { PlatformMark } from './platform-mark';
import { Badge, Skeleton, cn } from './ui';

export const STATUS_LABEL: Record<CapabilityStatus, { label: string; tone: 'success' | 'accent' | 'warn' | 'neutral' }> = {
  supported: { label: 'Downloads', tone: 'success' },
  'requires-configuration': { label: 'Needs setup', tone: 'warn' },
  'metadata-only': { label: 'Preview only', tone: 'neutral' },
  unsupported: { label: 'Not available', tone: 'neutral' },
};

export function usePlatforms() {
  const [platforms, setPlatforms] = useState<PlatformInfo[] | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    api
      .platforms()
      .then(setPlatforms)
      .catch((e) => setError((e as Error).message));
  }, []);
  return { platforms, error };
}

/** Live capabilities from the API — what *this* server actually supports. */
export function PlatformGrid({ compact = false }: { compact?: boolean }) {
  const { platforms, error } = usePlatforms();
  if (error) return <p className="text-center text-sm text-muted">Platform list unavailable: {error}</p>;
  const order: CapabilityStatus[] = ['supported', 'requires-configuration', 'metadata-only', 'unsupported'];
  const list = platforms ? [...platforms].sort((a, b) => order.indexOf(a.capability.status) - order.indexOf(b.capability.status)) : null;

  return (
    <div className={cn('grid gap-2.5', compact ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3')}>
      {!list && Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className={compact ? 'h-14' : 'h-24'} />)}
      {list?.map((p) => {
        const s = STATUS_LABEL[p.capability.status];
        return (
          <div key={p.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5 transition hover:border-line-strong" title={p.capability.summary}>
            <PlatformMark id={p.id} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="truncate text-sm font-medium">{p.name}</span>
                <Badge tone={s.tone}>{s.label}</Badge>
              </div>
              {!compact && <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted">{p.capability.summary}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
