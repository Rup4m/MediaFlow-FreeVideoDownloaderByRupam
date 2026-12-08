import type { FileNameStyle } from './jobs';

export function formatBytes(bytes: number | undefined | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[i]}`;
}

export function formatDuration(seconds: number | undefined | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Marketing-style label for a real pixel height. Uses the *shorter* side so portrait video is labelled correctly. */
export function resolutionLabel(width: number | undefined, height: number | undefined): string {
  if (!height && !width) return 'Unknown resolution';
  const short = width && height ? Math.min(width, height) : (height ?? width)!;
  const name =
    short >= 2160 ? ' 4K' : short >= 1440 ? ' 2K' : short >= 1080 ? ' Full HD' : short >= 720 ? ' HD' : '';
  return `${short}p${name}`;
}

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * Produce a filename that is safe on Windows, macOS and Linux and inside a
 * Content-Disposition header. Strips path separators, control characters and
 * reserved names; collapses whitespace; limits length.
 */
export function sanitizeFileName(input: string, maxLength = 120): string {
  let name = (input || '')
    .normalize('NFKC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name || RESERVED_WINDOWS.test(name)) name = 'media';
  if (name.length > maxLength) name = name.slice(0, maxLength).trim();
  return name;
}

export function buildFileName(opts: {
  style: FileNameStyle;
  title: string;
  platformName: string;
  quality: string;
  ext: string;
}): string {
  const ext = opts.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const parts =
    opts.style === 'title'
      ? [opts.title]
      : opts.style === 'title-quality'
        ? [opts.title, opts.quality]
        : [opts.platformName, opts.title, opts.quality];
  const base = sanitizeFileName(parts.filter(Boolean).join(' - '));
  return `${base}.${ext}`;
}

/** ASCII fallback for the legacy `filename=` parameter of Content-Disposition. */
export function asciiFileName(name: string): string {
  return name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
}

export function contentDisposition(fileName: string): string {
  return `attachment; filename="${asciiFileName(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
