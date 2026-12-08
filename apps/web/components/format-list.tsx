'use client';

import { formatBytes, type FormatKind, type MediaAnalysis, type MediaFormat } from '@mediaflow/shared';
import { motion } from 'framer-motion';
import { ArrowDownToLine, Ban, Film, Music, RotateCcw, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ApiError } from '@/lib/api';
import { useDownloads } from '@/lib/downloads';
import { useSettings, type Settings } from '@/lib/settings';
import { JobProgress, isActive } from './job-progress';
import { Badge, Button, cn } from './ui';

const PROCESSING_BADGE: Record<MediaFormat['processing'], { label: string; tone: 'neutral' | 'accent' | 'warn' | 'success' } | null> = {
  none: null,
  remux: { label: 'Stream copy', tone: 'success' },
  merge: { label: 'Merged', tone: 'accent' },
  transcode: { label: 'Re-encoded', tone: 'warn' },
  'extract-audio': { label: 'Lossless extract', tone: 'success' },
  'convert-audio': { label: 'Converted', tone: 'warn' },
};

const shortSide = (f: MediaFormat) => (f.height ? Math.min(f.height, f.width ?? f.height) : 0);

/** Choose the format that best matches the user's saved preferences (only among real, available ones). */
export function recommend(formats: MediaFormat[], kind: FormatKind, s: Settings): string | undefined {
  const avail = formats.filter((f) => f.kind === kind && f.availability === 'available');
  if (!avail.length) return undefined;
  if (kind === 'audio') {
    if (s.audio === 'original') return (avail.find((f) => f.processing === 'none' && f.isOriginal) ?? avail.find((f) => f.id === 'audio-original') ?? avail[0]).id;
    const want = Number(s.audio.split('-')[1]);
    const mp3 = avail.filter((f) => f.ext === 'mp3').sort((a, b) => (b.audioBitrateKbps ?? 0) - (a.audioBitrateKbps ?? 0));
    return (mp3.find((f) => (f.audioBitrateKbps ?? 0) <= want) ?? mp3.at(-1) ?? avail[0]).id;
  }
  const byPref = [...avail].sort((a, b) => {
    // Prefer no processing, then MP4 if requested.
    const cost = (f: MediaFormat) => (f.processing === 'none' ? 0 : f.processing === 'remux' ? 1 : 2) - (s.preferMp4 && f.ext === 'mp4' ? 1.5 : 0);
    return cost(a) - cost(b);
  });
  const heights = [...new Set(avail.map(shortSide))].sort((a, b) => b - a);
  let target: number;
  if (s.videoQuality === 'highest') target = heights[0];
  else if (s.videoQuality === 'smallest') target = heights.at(-1)!;
  else target = heights.find((h) => h <= Number(s.videoQuality)) ?? heights.at(-1)!;
  return byPref.find((f) => shortSide(f) === target)?.id ?? byPref[0].id;
}

export function FormatList({ analysis }: { analysis: MediaAnalysis }) {
  const { settings } = useSettings();
  const counts = { video: analysis.formats.filter((f) => f.kind === 'video').length, audio: analysis.formats.filter((f) => f.kind === 'audio').length };
  const [tab, setTab] = useState<FormatKind>(counts[settings.defaultKind] ? settings.defaultKind : counts.video ? 'video' : 'audio');
  const recommended = useMemo(() => recommend(analysis.formats, tab, settings), [analysis.formats, tab, settings]);
  const rows = analysis.formats.filter((f) => f.kind === tab);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist">
          {(['video', 'audio'] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              disabled={!counts[k]}
              className={cn('relative flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition disabled:opacity-40', tab === k ? 'text-fg' : 'text-muted hover:text-fg')}
            >
              {tab === k && <motion.span layoutId="fmt-tab" className="absolute inset-0 -z-10 rounded-lg bg-surface-2" />}
              {k === 'video' ? <Film className="size-4" /> : <Music className="size-4" />}
              {k === 'video' ? 'Video' : 'Audio'}
              <span className="font-mono text-xs text-muted">{counts[k]}</span>
            </button>
          ))}
        </div>
        <p className="hidden text-xs text-muted sm:block">~ = estimated size</p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {rows.map((f, i) => (
          <FormatRow key={f.id} format={f} mediaId={analysis.mediaId} recommended={f.id === recommended} first={i === 0} />
        ))}
      </div>
    </div>
  );
}

function FormatRow({ format: f, mediaId, recommended, first }: { format: MediaFormat; mediaId: string; recommended: boolean; first: boolean }) {
  const { jobs, delivery, start, retry } = useDownloads();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const job = jobs.find((j) => j.mediaId === mediaId && j.formatId === f.id);
  const unavailable = f.availability !== 'available';
  const proc = PROCESSING_BADGE[f.processing];

  const specs = [
    f.width && f.height ? `${f.width}×${f.height}` : null,
    f.fps ? `${Math.round(f.fps)} fps` : null,
    [f.videoCodec, f.audioCodec].filter(Boolean).join(' / ') || null,
    f.kind === 'audio' && f.audioBitrateKbps && f.processing !== 'convert-audio' ? `${f.audioBitrateKbps} kbps` : null,
  ].filter(Boolean);

  async function download() {
    setBusy(true);
    setError(undefined);
    try {
      if (job && ['failed', 'cancelled', 'expired'].includes(job.status)) await retry(job.id);
      else await start(mediaId, f);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start the download.');
    } finally {
      setBusy(false);
    }
  }

  const showJob = job && !['cancelled'].includes(job.status);

  return (
    <div className={cn('flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-6 sm:px-5', !first && 'border-t border-line', unavailable && 'opacity-60', recommended && !unavailable && 'bg-accent/[0.035]')}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[15px] font-medium">{f.label}</span>
          <Badge className="font-mono uppercase">{f.ext}</Badge>
          {f.isOriginal && <Badge tone="accent">Original</Badge>}
          {proc && <Badge tone={proc.tone}>{proc.label}</Badge>}
          {recommended && !unavailable && (
            <Badge tone="accent">
              <Sparkles className="size-3" /> Your default
            </Badge>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted">
          {specs.map((s) => (
            <span key={s}>{s}</span>
          ))}
          <span className="font-mono tabular-nums">{f.sizeBytes ? `${f.sizeIsEstimate ? '~' : ''}${formatBytes(f.sizeBytes)}` : 'Size after processing'}</span>
        </div>
        {(f.notes.length > 0 || f.unavailableReason) && (
          <p className="mt-1 text-xs text-muted/80">{unavailable ? f.unavailableReason : f.notes.join(' · ')}</p>
        )}
        {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:w-64 sm:justify-end">
        {unavailable ? (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Ban className="size-3.5" /> Unavailable
          </span>
        ) : showJob && job ? (
          <div className="flex w-full flex-col items-stretch gap-2 sm:items-end">
            <JobProgress job={job} delivery={delivery[job.id]} compact />
            {['failed', 'expired'].includes(job.status) && (
              <Button size="sm" variant="secondary" onClick={download} loading={busy} className="self-start sm:self-end">
                <RotateCcw className="size-3.5" /> Retry
              </Button>
            )}
            {isActive(job) && (
              <Link href="/downloads" className="text-right text-xs text-muted hover:text-fg">
                View in Download Center →
              </Link>
            )}
          </div>
        ) : (
          <Button variant={recommended ? 'primary' : 'secondary'} size="md" onClick={download} loading={busy} className="w-full sm:w-auto">
            {!busy && <ArrowDownToLine className="size-4" />} Download
          </Button>
        )}
      </div>
    </div>
  );
}
