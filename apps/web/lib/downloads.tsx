'use client';

import { ACTIVE_JOB_STATUSES, TERMINAL_JOB_STATUSES, type DownloadJobDto, type MediaFormat } from '@mediaflow/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { useSettings } from './settings';

/**
 * Browser-side delivery state — kept separate from the backend job status so
 * the UI never conflates "server finished processing" with "file saved".
 *  - saved:      confirmed — File System Access API closed the file successfully
 *  - handed-off: given to the browser's download manager; we can't observe the save
 */
export type DeliveryState =
  | { phase: 'idle' }
  | { phase: 'transferring'; received: number; total?: number; method: 'save-dialog' | 'blob' }
  | { phase: 'saved' }
  | { phase: 'handed-off'; method: 'blob' | 'browser' }
  | { phase: 'failed'; error: string };

/** Above this, stream via the browser's own downloader instead of buffering a Blob in memory. */
const BLOB_LIMIT = 250 * 1024 * 1024;

interface FileSystemWritable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
type SavePicker = (opts: {
  suggestedName?: string;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<{ createWritable(): Promise<FileSystemWritable> }>;

interface Ctx {
  jobs: DownloadJobDto[];
  delivery: Record<string, DeliveryState>;
  loaded: boolean;
  loadError?: string;
  supportsSaveDialog: boolean;
  start: (mediaId: string, format: MediaFormat) => Promise<DownloadJobDto>;
  cancel: (id: string) => Promise<void>;
  retry: (id: string) => Promise<void>;
  deliver: (id: string, interactive: boolean) => Promise<void>;
  refresh: () => Promise<void>;
}

const DownloadsContext = createContext<Ctx | null>(null);

const isFinal = (j: DownloadJobDto) => j.status === 'ready' || (TERMINAL_JOB_STATUSES as string[]).includes(j.status);

export function DownloadsProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const [jobs, setJobs] = useState<Record<string, DownloadJobDto>>({});
  const [delivery, setDelivery] = useState<Record<string, DeliveryState>>({});
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [supportsSaveDialog, setSupportsSaveDialog] = useState(false);
  const streams = useRef(new Map<string, EventSource>());
  /** Jobs started in this tab — only these auto-deliver (never surprise-download old jobs on reload). */
  const startedHere = useRef(new Set<string>());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => setSupportsSaveDialog(typeof window !== 'undefined' && 'showSaveFilePicker' in window), []);

  const upsert = useCallback((j: DownloadJobDto) => setJobs((m) => ({ ...m, [j.id]: { ...m[j.id], ...j } })), []);
  const setDel = useCallback((id: string, s: DeliveryState) => setDelivery((m) => ({ ...m, [id]: s })), []);

  const deliver = useCallback(
    async (id: string, interactive: boolean) => {
      let job: DownloadJobDto;
      try {
        job = await api.job(id); // fresh signed URL
      } catch (e) {
        setDel(id, { phase: 'failed', error: (e as Error).message });
        return;
      }
      upsert(job);
      if (!job.downloadUrl) {
        setDel(id, { phase: 'failed', error: 'This file is no longer available on the server. Retry the download.' });
        return;
      }
      const url = api.fileUrl(job.downloadUrl);
      const pref = settingsRef.current.delivery;
      const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

      try {
        // 1) Save dialog (Chromium): user picks the location; we stream to disk and can confirm completion.
        //    Must run inside a user gesture, so only for interactive clicks.
        if (interactive && picker && pref !== 'browser') {
          let handle;
          try {
            handle = await picker({
              suggestedName: job.fileName,
              types: [{ description: job.ext.toUpperCase(), accept: { [job.mimeType ?? 'application/octet-stream']: [`.${job.ext}`] } }],
            });
          } catch (e) {
            if ((e as Error).name === 'AbortError') return; // user closed the dialog
            throw e;
          }
          const writable = await handle.createWritable();
          const res = await fetch(url);
          if (!res.ok || !res.body) throw new Error(`Server responded ${res.status}`);
          const total = Number(res.headers.get('content-length')) || undefined;
          const reader = res.body.getReader();
          let received = 0;
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              await writable.write(value);
              received += value.length;
              setDel(id, { phase: 'transferring', received, total, method: 'save-dialog' });
            }
            await writable.close();
          } catch (e) {
            await writable.abort().catch(() => undefined);
            throw e;
          }
          if (total && received !== total) throw new Error('Transfer incomplete');
          setDel(id, { phase: 'saved' });
        } else if (pref === 'browser' || (job.fileSize ?? Infinity) > BLOB_LIMIT) {
          // 2) Native browser download: Content-Disposition does the rest. Progress lives in the browser's UI.
          const a = document.createElement('a');
          a.href = url;
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setDel(id, { phase: 'handed-off', method: 'browser' });
        } else {
          // 3) Blob: we can show real transfer progress, then hand the file to the browser.
          const res = await fetch(url);
          if (!res.ok || !res.body) throw new Error(`Server responded ${res.status}`);
          const total = Number(res.headers.get('content-length')) || undefined;
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            chunks.push(value);
            received += value.length;
            setDel(id, { phase: 'transferring', received, total, method: 'blob' });
          }
          if (total && received !== total) throw new Error('Transfer incomplete');
          const blob = new Blob(chunks as BlobPart[], { type: job.mimeType ?? 'application/octet-stream' });
          const href = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = href;
          a.download = job.fileName ?? `download.${job.ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(href), 60_000);
          setDel(id, { phase: 'handed-off', method: 'blob' });
        }
      } catch (e) {
        setDel(id, { phase: 'failed', error: (e as Error).message || 'Download failed' });
      }
      // Server marks the job delivered once all bytes are sent; reflect that.
      setTimeout(() => void api.job(id).then(upsert).catch(() => undefined), 1500);
    },
    [setDel, upsert],
  );

  const watch = useCallback(
    (id: string) => {
      if (streams.current.has(id)) return;
      const es = new EventSource(api.eventsUrl(id));
      streams.current.set(id, es);
      const stop = () => {
        es.close();
        streams.current.delete(id);
      };
      es.addEventListener('job', (ev) => {
        const j = JSON.parse((ev as MessageEvent).data) as DownloadJobDto;
        upsert(j);
        if (isFinal(j)) {
          stop();
          if (j.status === 'ready' && startedHere.current.has(id) && settingsRef.current.autoDeliver) {
            startedHere.current.delete(id);
            void deliver(id, false);
          }
        }
      });
      es.onerror = () => {
        // Stream closed (server completed it, or network). Re-check once; re-watch if still active.
        stop();
        setTimeout(() => {
          api
            .job(id)
            .then((j) => {
              upsert(j);
              if (!isFinal(j)) watch(id);
              else if (j.status === 'ready' && startedHere.current.has(id) && settingsRef.current.autoDeliver) {
                startedHere.current.delete(id);
                void deliver(id, false);
              }
            })
            .catch(() => undefined);
        }, 1500);
      };
    },
    [deliver, upsert],
  );

  const refresh = useCallback(async () => {
    try {
      const list = await api.jobs();
      setJobs(Object.fromEntries(list.map((j) => [j.id, j])));
      setLoadError(undefined);
      for (const j of list) if ((ACTIVE_JOB_STATUSES as string[]).includes(j.status)) watch(j.id);
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : 'Could not load downloads.');
    } finally {
      setLoaded(true);
    }
  }, [watch]);

  useEffect(() => {
    void refresh();
    const s = streams.current;
    return () => {
      for (const es of s.values()) es.close();
      s.clear();
    };
  }, [refresh]);

  const start = useCallback(
    async (mediaId: string, format: MediaFormat) => {
      const job = await api.createDownload(format.kind, { mediaId, formatId: format.id, fileNameStyle: settingsRef.current.fileNameStyle });
      startedHere.current.add(job.id);
      upsert(job);
      watch(job.id);
      return job;
    },
    [upsert, watch],
  );

  const cancel = useCallback(
    async (id: string) => {
      const j = await api.cancel(id);
      upsert(j);
    },
    [upsert],
  );

  const retry = useCallback(
    async (id: string) => {
      const j = await api.retry(id);
      startedHere.current.add(j.id);
      upsert(j);
      watch(j.id);
    },
    [upsert, watch],
  );

  const sorted = useMemo(() => Object.values(jobs).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [jobs]);
  const value = useMemo(
    () => ({ jobs: sorted, delivery, loaded, loadError, supportsSaveDialog, start, cancel, retry, deliver, refresh }),
    [sorted, delivery, loaded, loadError, supportsSaveDialog, start, cancel, retry, deliver, refresh],
  );
  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}

export function useDownloads(): Ctx {
  const ctx = useContext(DownloadsContext);
  if (!ctx) throw new Error('useDownloads outside DownloadsProvider');
  return ctx;
}
