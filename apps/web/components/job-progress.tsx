'use client';

import { formatBytes, JOB_STATUS_LABELS, type DownloadJobDto } from '@mediaflow/shared';
import { CircleCheck, CircleX, Download, FolderDown, LoaderCircle } from 'lucide-react';
import type { DeliveryState } from '@/lib/downloads';
import { useDownloads } from '@/lib/downloads';
import { Button, ProgressBar, cn } from './ui';

/** Ordered processing stages for the stepper (only the ones this job passes through are "real"). */
export const STAGE_ORDER = ['queued', 'retrieving', 'processing_video', 'extracting_audio', 'merging', 'preparing', 'ready'] as const;

export function isActive(j: DownloadJobDto) {
  return ['queued', 'retrieving', 'processing_video', 'extracting_audio', 'merging', 'preparing'].includes(j.status);
}

/** Compact backend-status + browser-delivery readout used in format rows and job cards. */
export function JobProgress({ job, delivery, compact = false }: { job: DownloadJobDto; delivery?: DeliveryState; compact?: boolean }) {
  const { deliver, supportsSaveDialog } = useDownloads();
  const d = delivery ?? { phase: 'idle' as const };

  if (isActive(job)) {
    const bytes =
      job.status === 'retrieving' && job.bytesDownloaded != null
        ? `${formatBytes(job.bytesDownloaded)}${job.bytesTotal ? ` / ${formatBytes(job.bytesTotal)}` : ''}`
        : null;
    return (
      <div className={cn('w-full', compact ? 'space-y-1.5' : 'space-y-2')}>
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-fg">
            <LoaderCircle className="size-3.5 animate-spin text-accent" />
            {JOB_STATUS_LABELS[job.status]}
          </span>
          <span className="font-mono text-muted tabular-nums">
            {bytes ?? (job.progress != null ? `${Math.round(job.progress * 100)}%` : '')}
          </span>
        </div>
        <ProgressBar value={job.status === 'queued' ? null : job.progress} />
      </div>
    );
  }

  if (job.status === 'failed') {
    return (
      <p className="flex items-start gap-1.5 text-xs text-danger">
        <CircleX className="mt-px size-3.5 shrink-0" /> {job.error ?? 'Failed'}
      </p>
    );
  }
  if (job.status === 'cancelled' || job.status === 'expired') {
    return <p className="text-xs text-muted">{JOB_STATUS_LABELS[job.status]}</p>;
  }

  // ready / delivered → browser delivery state
  if (d.phase === 'transferring') {
    return (
      <div className="w-full space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5">
            <LoaderCircle className="size-3.5 animate-spin text-accent" /> {d.method === 'save-dialog' ? 'Saving to your device' : 'Transferring to browser'}
          </span>
          <span className="font-mono text-muted tabular-nums">
            {formatBytes(d.received)}
            {d.total ? ` / ${formatBytes(d.total)}` : ''}
          </span>
        </div>
        <ProgressBar value={d.total ? d.received / d.total : null} />
      </div>
    );
  }
  if (d.phase === 'saved') {
    return (
      <p className="flex items-center gap-1.5 text-xs text-success">
        <CircleCheck className="size-3.5" /> Saved to your device
      </p>
    );
  }

  const canSave = !!job.downloadUrl;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {d.phase === 'handed-off' && (
        <span className="flex items-center gap-1.5 text-xs text-success">
          <CircleCheck className="size-3.5" /> Handed to your browser — check your downloads
        </span>
      )}
      {d.phase === 'failed' && <span className="text-xs text-danger">{d.error}</span>}
      {d.phase === 'idle' && job.status === 'delivered' && <span className="text-xs text-success">Sent to browser</span>}
      {canSave && (
        <Button size="sm" variant={d.phase === 'idle' && job.status === 'ready' ? 'primary' : 'secondary'} onClick={() => deliver(job.id, true)}>
          {supportsSaveDialog ? <FolderDown className="size-3.5" /> : <Download className="size-3.5" />}
          {d.phase === 'idle' && job.status === 'ready' ? (supportsSaveDialog ? 'Save as…' : 'Save file') : 'Save again'}
        </Button>
      )}
      {!canSave && job.status === 'delivered' && d.phase !== 'handed-off' && <span className="text-xs text-muted">File removed from server</span>}
    </div>
  );
}
