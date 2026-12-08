'use client';

import type { DetectResult } from '@mediaflow/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ClipboardPaste, Info, Link2, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '@/lib/api';
import { PlatformMark } from './platform-mark';
import { Button, cn } from './ui';

type Stage = 'idle' | 'validating' | 'detecting' | 'fetching';

const STAGES: Array<{ key: Exclude<Stage, 'idle'>; label: string }> = [
  { key: 'validating', label: 'Analyzing URL' },
  { key: 'detecting', label: 'Detecting platform' },
  { key: 'fetching', label: 'Fetching metadata' },
];

function localValidate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Paste a link first.';
  if (/\s/.test(v)) return 'Links cannot contain spaces.';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`);
    if (!['http:', 'https:'].includes(u.protocol)) return 'Only http(s) links are supported.';
    if (!u.hostname.includes('.')) return "That doesn't look like a valid link.";
  } catch {
    return "That doesn't look like a valid link.";
  }
  return null;
}

export function UrlForm({ initialUrl = '' }: { initialUrl?: string }) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string>();
  const [detected, setDetected] = useState<DetectResult['platform']>();
  const [slow, setSlow] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setCanPaste(typeof navigator !== 'undefined' && !!navigator.clipboard?.readText), []);

  const busy = stage !== 'idle';

  async function analyze(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError(undefined);
    setDetected(undefined);
    setStage('validating');
    const localErr = localValidate(url);
    if (localErr) {
      setStage('idle');
      setError(localErr);
      inputRef.current?.focus();
      return;
    }
    const slowTimer = setTimeout(() => setSlow(true), 4000);
    let navigating = false;
    try {
      setStage('detecting');
      const d = await api.detect(url.trim());
      if (!d.supportedUrl || !d.platform) {
        setError(d.message ?? 'This link is not supported.');
        return;
      }
      setDetected(d.platform);
      if (!d.platform.capability.metadata) {
        // Recognised platform with no permitted integration: explain, don't pretend.
        setError(d.platform.capability.summary);
        return;
      }
      setStage('fetching');
      const analysis = await api.analyze(d.normalizedUrl ?? url.trim());
      navigating = true; // keep "Fetching metadata" visible while the results page loads
      router.push(`/media/${analysis.mediaId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      if (!navigating) setStage('idle');
    }
  }

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setError(undefined);
        inputRef.current?.focus();
      }
    } catch {
      setError('Clipboard access was blocked. Paste with Ctrl/⌘ + V instead.');
    }
  }

  const stageIndex = STAGES.findIndex((s) => s.key === stage);

  return (
    <div className="w-full">
      <form onSubmit={analyze} className="group relative" noValidate>
        <div
          className={cn(
            'flex flex-col gap-2 rounded-2xl border bg-surface p-2 shadow-[0_20px_60px_-24px_var(--glow)] transition sm:flex-row sm:items-center',
            error ? 'border-danger/50' : 'border-line focus-within:border-accent/60',
          )}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 pl-2">
            <Link2 className="size-5 shrink-0 text-muted" aria-hidden />
            <label htmlFor="media-url" className="sr-only">
              Media URL
            </label>
            <input
              ref={inputRef}
              id="media-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste a video or media link here..."
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(undefined);
              }}
              disabled={busy}
              className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted/70 disabled:opacity-70"
              aria-invalid={!!error}
              aria-describedby={error ? 'url-error' : undefined}
            />
            {url && !busy && (
              <button type="button" onClick={() => setUrl('')} className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg" aria-label="Clear">
                <X className="size-4" />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            {canPaste && (
              <Button type="button" variant="ghost" onClick={paste} disabled={busy} className="flex-1 sm:flex-none">
                <ClipboardPaste className="size-4" /> Paste
              </Button>
            )}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="flex-1 sm:flex-none">
              {!busy && <>Analyze Media <ArrowRight className="size-4" /></>}
              {busy && 'Analyzing'}
            </Button>
          </div>
        </div>
      </form>

      <div className="min-h-[56px] pt-3" aria-live="polite">
        <AnimatePresence mode="wait">
          {busy && (
            <motion.ol key="stages" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[13px]">
              {STAGES.map((s, i) => (
                <li key={s.key} className={cn('flex items-center gap-1.5', i < stageIndex ? 'text-success' : i === stageIndex ? 'text-fg' : 'text-muted/60')}>
                  {i < stageIndex ? <Check className="size-3.5" /> : i === stageIndex ? <LoaderCircle className="size-3.5 animate-spin" /> : <span className="size-1.5 rounded-full bg-current" />}
                  {s.label}
                  {s.key === 'detecting' && detected && i < stageIndex && <span className="text-muted">· {detected.name}</span>}
                </li>
              ))}
              {slow && (
                <li className="w-full text-center text-xs text-muted">
                  The server may be waking up from sleep (free hosting) — this can take up to a minute the first time.
                </li>
              )}
            </motion.ol>
          )}
          {!busy && error && (
            <motion.div key="err" id="url-error" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mx-auto flex max-w-2xl items-start gap-2.5 rounded-xl border border-danger/25 bg-danger/5 px-3.5 py-2.5 text-left text-sm" role="alert">
              {detected ? <PlatformMark id={detected.id} size="sm" className="mt-0.5" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />}
              <div>
                {detected && <p className="font-medium">{detected.name} · {detected.capability.status === 'unsupported' ? 'Not available' : 'Limited'}</p>}
                <p className="text-muted">{error}</p>
              </div>
            </motion.div>
          )}
          {!busy && !error && (
            <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center justify-center gap-1.5 text-xs text-muted">
              <Info className="size-3.5" /> Try a public-domain film: archive.org/details/Popeye_forPresident
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
