'use client';

import { formatDuration, type MediaAnalysis } from '@mediaflow/shared';
import { motion } from 'framer-motion';
import { ArrowLeft, Clock, ExternalLink, Info, Lock, RefreshCw, Scale, TriangleAlert, User } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FormatList } from '@/components/format-list';
import { STATUS_LABEL } from '@/components/platform-grid';
import { PlatformMark } from '@/components/platform-mark';
import { Alert, Badge, ButtonLink, Card, EmptyState, Skeleton } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export default function MediaPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<MediaAnalysis>();
  const [error, setError] = useState<{ message: string; code?: string }>();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    api
      .media(id)
      .then((a) => {
        setData(a);
        document.title = `${a.metadata.title} · MediaFlow`;
      })
      .catch((e) => setError({ message: e instanceof ApiError ? e.message : 'Could not load this analysis.', code: (e as ApiError).code }));
  }, [id]);

  const reanalyze = useCallback(async () => {
    if (!data) return;
    setRefreshing(true);
    try {
      const fresh = await api.analyze(data.metadata.sourceUrl, true);
      router.replace(`/media/${fresh.mediaId}`);
    } catch (e) {
      setError({ message: e instanceof ApiError ? e.message : 'Re-analysis failed.' });
    } finally {
      setRefreshing(false);
    }
  }, [data, router]);

  if (error && !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={<TriangleAlert className="size-5" />}
          title={error.code === 'ANALYSIS_EXPIRED' ? 'This analysis has expired' : 'Couldn’t load this media'}
          action={<ButtonLink href="/" variant="primary">Analyze a link</ButtonLink>}
        >
          {error.message}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> New link
      </Link>

      {!data ? <ResultSkeleton /> : <Result data={data} onReanalyze={reanalyze} refreshing={refreshing} error={error?.message} />}
    </div>
  );
}

function Result({ data, onReanalyze, refreshing, error }: { data: MediaAnalysis; onReanalyze: () => void; refreshing: boolean; error?: string }) {
  const m = data.metadata;
  const cap = data.capability;
  const status = STATUS_LABEL[cap.status];
  const [imgOk, setImgOk] = useState(true);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-6">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-5 p-4 sm:flex-row sm:p-5">
          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-line bg-surface-2 sm:w-72">
            {m.thumbnailUrl && imgOk ? (
              // eslint-disable-next-line @next/next/no-img-element -- thumbnails come from many platform CDNs
              <img src={m.thumbnailUrl} alt="" className="size-full object-cover" referrerPolicy="no-referrer" onError={() => setImgOk(false)} />
            ) : (
              <div className="grid size-full place-items-center">
                <PlatformMark id={m.platform} size="lg" />
              </div>
            )}
            {m.durationSeconds && (
              <span className="absolute right-2 bottom-2 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[11px] text-white">{formatDuration(m.durationSeconds)}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <PlatformMark id={m.platform} size="sm" />
              <span className="text-sm text-muted">{m.platformName}</span>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <h1 className="mt-2.5 text-xl font-semibold tracking-tight text-balance break-words sm:text-2xl">{m.title}</h1>
            <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted">
              {m.creator && (
                <div className="flex items-center gap-1.5">
                  <User className="size-3.5" />
                  <dt className="sr-only">Creator</dt>
                  <dd className="max-w-[16rem] truncate">{m.creator}</dd>
                </div>
              )}
              {m.durationSeconds && (
                <div className="flex items-center gap-1.5">
                  <Clock className="size-3.5" />
                  <dt className="sr-only">Duration</dt>
                  <dd className="font-mono">{formatDuration(m.durationSeconds)}</dd>
                </div>
              )}
              {m.license && (
                <div className="flex items-center gap-1.5">
                  <Scale className="size-3.5" />
                  <dt className="sr-only">License</dt>
                  <dd className="max-w-[18rem] truncate">{m.license}</dd>
                </div>
              )}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={m.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
                View on {m.platformName} <ExternalLink className="size-3.5" />
              </a>
              <span className="text-muted/40">·</span>
              <button onClick={onReanalyze} disabled={refreshing} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg disabled:opacity-50">
                <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Re-analyze
              </button>
            </div>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger" icon={<TriangleAlert className="size-4" />}>{error}</Alert>}

      {cap.status !== 'supported' && (
        <Alert tone={cap.status === 'requires-configuration' ? 'warn' : 'neutral'} icon={<Lock className="size-4" />} title={cap.status === 'requires-configuration' ? 'Downloads need server setup' : 'Downloads aren’t available for this platform'}>
          {cap.summary}
        </Alert>
      )}

      {data.notes.length > 0 && (
        <Alert icon={<Info className="size-4" />}>
          <ul className="space-y-1">
            {data.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Alert>
      )}

      {data.formats.length > 0 ? (
        <FormatList analysis={data} />
      ) : (
        cap.status === 'supported' && (
          <EmptyState icon={<Info className="size-5" />} title="No downloadable files">
            The source didn’t provide any files for this media.
          </EmptyState>
        )
      )}

      {data.limitations.length > 0 && (
        <details className="group rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <summary className="cursor-pointer list-none text-muted group-open:text-fg">{m.platformName} limitations</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            {data.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </details>
      )}
    </motion.div>
  );
}

function ResultSkeleton() {
  return (
    <div className="space-y-6" aria-busy>
      <Card className="flex flex-col gap-5 p-4 sm:flex-row sm:p-5">
        <Skeleton className="aspect-video w-full sm:w-72" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </Card>
      <Skeleton className="h-10 w-56 rounded-xl" />
      <Card className="divide-y divide-line">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-6 p-5">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-64" />
            </div>
            <Skeleton className="h-10 w-28 rounded-xl" />
          </div>
        ))}
      </Card>
      <p className="sr-only">Loading…</p>
    </div>
  );
}
