'use client';

import { formatBytes, JOB_STATUS_LABELS, type DownloadHistoryDto, type DownloadJobDto } from '@mediaflow/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Clock, Download, History, Inbox, RotateCcw, Square, Trash2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { JobProgress, STAGE_ORDER, isActive } from '@/components/job-progress';
import { PlatformMark } from '@/components/platform-mark';
import { Alert, Badge, Button, ButtonLink, Card, EmptyState, Skeleton, cn } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useDownloads } from '@/lib/downloads';

function relTime(iso: string) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function DownloadsPage() {
  const { jobs, loaded, loadError, refresh } = useDownloads();
  const active = jobs.filter(isActive);
  const ready = jobs.filter((j) => j.status === 'ready');
  const finished = jobs.filter((j) => !isActive(j) && j.status !== 'ready');

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Download Center</h1>
          <p className="mt-1.5 text-sm text-muted">Processing happens on the server; saving happens in your browser. Both are shown separately.</p>
        </div>
        <ButtonLink href="/" variant="primary" size="md">
          <Download className="size-4" /> New download
        </ButtonLink>
      </header>

      {loadError && (
        <Alert tone="danger" icon={<TriangleAlert className="size-4" />} className="mb-6">
          {loadError}{' '}
          <button onClick={() => void refresh()} className="underline underline-offset-2">
            Retry
          </button>
        </Alert>
      )}

      <Section title="In progress" count={active.length}>
        {!loaded ? (
          <Skeleton className="h-28 rounded-2xl" />
        ) : active.length ? (
          <JobList jobs={active} />
        ) : (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">Nothing processing right now.</p>
        )}
      </Section>

      {ready.length > 0 && (
        <Section title="Ready to save" count={ready.length}>
          <JobList jobs={ready} />
        </Section>
      )}

      {finished.length > 0 && (
        <Section title="Recent" count={finished.length}>
          <JobList jobs={finished} />
        </Section>
      )}

      <HistorySection />
    </div>
  );
}

function Section({ title, count, children, action }: { title: string; count?: number; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="mb-10">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-medium text-muted">
          {title}
          {count != null && <span className="font-mono text-xs">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function JobList({ jobs }: { jobs: DownloadJobDto[] }) {
  return (
    <div className="space-y-3">
      <AnimatePresence initial={false}>
        {jobs.map((j) => (
          <motion.div key={j.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }}>
            <JobCard job={j} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function JobCard({ job }: { job: DownloadJobDto }) {
  const { delivery, cancel, retry } = useDownloads();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex gap-4">
        <div className="relative hidden aspect-video w-28 shrink-0 overflow-hidden rounded-lg border border-line bg-surface-2 sm:block">
          {job.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={job.thumbnailUrl} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="grid size-full place-items-center">
              <PlatformMark id={job.platform} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/media/${job.mediaId}`} className="line-clamp-1 font-medium hover:text-accent">
                {job.title}
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <PlatformMark id={job.platform} size="sm" />
                <span>{job.formatLabel}</span>
                <Badge className="font-mono uppercase">{job.ext}</Badge>
                {job.fileSize != null && <span className="font-mono">{formatBytes(job.fileSize)}</span>}
                <span>· {relTime(job.createdAt)}</span>
              </div>
            </div>
            <div className="flex shrink-0 gap-1">
              {isActive(job) && (
                <Button size="sm" variant="ghost" onClick={() => run(() => cancel(job.id))} loading={busy} aria-label="Cancel">
                  <Square className="size-3.5" /> Cancel
                </Button>
              )}
              {['failed', 'cancelled', 'expired'].includes(job.status) && (
                <Button size="sm" variant="secondary" onClick={() => run(() => retry(job.id))} loading={busy}>
                  <RotateCcw className="size-3.5" /> Retry
                </Button>
              )}
              {job.status === 'ready' && (
                <Button size="sm" variant="ghost" onClick={() => run(() => cancel(job.id))} loading={busy} aria-label="Discard file">
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          {isActive(job) && <Stepper job={job} />}
          <div className="mt-3">
            <JobProgress job={job} delivery={delivery[job.id]} />
          </div>
          {err && <p className="mt-2 text-xs text-danger">{err}</p>}
        </div>
      </div>
    </Card>
  );
}

/** Shows the pipeline stages this job type actually goes through. */
function Stepper({ job }: { job: DownloadJobDto }) {
  const processingStage = job.kind === 'audio' ? 'extracting_audio' : 'processing_video';
  const stages = STAGE_ORDER.filter((s) => s === 'queued' || s === 'retrieving' || s === 'preparing' || s === 'ready' || s === processingStage || (s === 'merging' && job.status === 'merging'));
  const current = stages.indexOf(job.status as (typeof stages)[number]);
  return (
    <ol className="mt-3 hidden items-center gap-1.5 text-[11px] sm:flex">
      {stages.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5">
          <span
            className={cn(
              'flex items-center gap-1 rounded-md px-1.5 py-0.5',
              i < current ? 'text-success' : i === current ? 'bg-accent/10 text-accent' : 'text-muted/60',
            )}
          >
            {i < current && <Check className="size-3" />}
            {s === processingStage && job.kind === 'video' ? 'Processing' : JOB_STATUS_LABELS[s].replace('Retrieving authorized media', 'Retrieving').replace('Preparing download', 'Verifying').replace('Download ready', 'Ready')}
          </span>
          {i < stages.length - 1 && <span className="h-px w-3 bg-line" />}
        </li>
      ))}
    </ol>
  );
}

function HistorySection() {
  const [items, setItems] = useState<DownloadHistoryDto[] | null>(null);
  const [error, setError] = useState<string>();
  const { jobs } = useDownloads();
  const deliveredCount = jobs.filter((j) => j.status === 'delivered').length;

  const load = useCallback(() => {
    api
      .history()
      .then((h) => {
        setItems(h);
        setError(undefined);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load, deliveredCount]);

  const remove = async (id: string) => {
    setItems((list) => list?.filter((h) => h.id !== id) ?? null);
    await api.deleteHistory(id).catch(load);
  };
  const clear = async () => {
    if (!confirm('Clear your entire download history? This cannot be undone.')) return;
    await api.clearHistory().then(load).catch((e) => setError((e as Error).message));
  };

  return (
    <Section
      title="History"
      count={items?.length}
      action={
        items && items.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={clear}>
            <Trash2 className="size-3.5" /> Clear all
          </Button>
        ) : undefined
      }
    >
      {error && <Alert tone="danger" icon={<TriangleAlert className="size-4" />}>{error}</Alert>}
      {!items && !error && <Skeleton className="h-40 rounded-2xl" />}
      {items && items.length === 0 && (
        <EmptyState icon={<History className="size-5" />} title="No downloads yet">
          Files you download appear here. History is tied to this browser only and expires automatically.
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <Card className="divide-y divide-line">
          {items.map((h) => (
            <div key={h.id} className="flex items-center gap-3 px-4 py-3">
              <PlatformMark id={h.platform} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{h.title}</p>
                <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                  <span>{h.quality}</span>
                  <span className="font-mono uppercase">{h.format}</span>
                  {h.fileSize != null && <span className="font-mono">{formatBytes(h.fileSize)}</span>}
                  <span className="flex items-center gap-1">
                    <Clock className="size-3" /> {new Date(h.downloadedAt).toLocaleString()}
                  </span>
                </p>
              </div>
              <Link href={`/?url=${encodeURIComponent(h.sourceUrl)}`} className="hidden text-xs text-muted hover:text-fg sm:block">
                Analyze again
              </Link>
              <button onClick={() => remove(h.id)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger" aria-label="Remove from history">
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </Card>
      )}
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
        <Inbox className="size-3.5" /> “Sent to browser” means the server delivered every byte; your browser’s download list shows whether it was saved.
      </p>
    </Section>
  );
}
