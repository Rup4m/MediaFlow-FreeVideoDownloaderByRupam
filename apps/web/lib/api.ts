import type {
  ApiErrorBody,
  CreateDownloadRequest,
  DetectResult,
  DownloadHistoryDto,
  DownloadJobDto,
  FormatKind,
  MediaAnalysis,
  PlatformInfo,
} from '@mediaflow/shared';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const SESSION_KEY = 'mf.session';
let memorySession: string | undefined;

/** Anonymous, random, per-browser id used to scope jobs and history. */
export function getSessionId(): string {
  const make = () => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  };
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = make();
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return (memorySession ??= make());
  }
}

async function request<T>(path: string, init: RequestInit & { session?: boolean; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (init.body) headers['content-type'] = 'application/json';
  if (init.session) headers['x-mediaflow-session'] = getSessionId();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(init.timeoutMs ?? 60_000) });
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') throw new ApiError(0, 'The server took too long to respond. It may be waking up — try again.', 'TIMEOUT');
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, "Can't reach the MediaFlow server. Check your connection or try again shortly.", 'NETWORK');
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const b = body as ApiErrorBody | null;
    throw new ApiError(res.status, b?.message ?? `Request failed (${res.status})`, b?.code);
  }
  return body as T;
}

export const api = {
  health: (signal?: AbortSignal) => request<{ status: string }>('/api/health', { signal, timeoutMs: 70_000 }),
  platforms: () => request<PlatformInfo[]>('/api/platforms'),
  detect: (url: string) => request<DetectResult>('/api/media/detect', { method: 'POST', body: JSON.stringify({ url }) }),
  analyze: (url: string, refresh = false) =>
    request<MediaAnalysis>('/api/media/analyze', { method: 'POST', body: JSON.stringify({ url, refresh }), timeoutMs: 90_000 }),
  media: (id: string) => request<MediaAnalysis>(`/api/media/${encodeURIComponent(id)}`),
  createDownload: (kind: FormatKind, body: CreateDownloadRequest) =>
    request<DownloadJobDto>(`/api/downloads/${kind}`, { method: 'POST', body: JSON.stringify(body), session: true }),
  jobs: () => request<DownloadJobDto[]>('/api/downloads', { session: true }),
  job: (id: string) => request<DownloadJobDto>(`/api/downloads/${id}/status`, { session: true }),
  cancel: (id: string) => request<DownloadJobDto>(`/api/downloads/${id}`, { method: 'DELETE', session: true }),
  retry: (id: string) => request<DownloadJobDto>(`/api/downloads/${id}/retry`, { method: 'POST', session: true }),
  history: () => request<DownloadHistoryDto[]>('/api/downloads/history', { session: true }),
  deleteHistory: (id: string) => request<void>(`/api/downloads/history/${id}`, { method: 'DELETE', session: true }),
  clearHistory: () => request<{ deleted: number }>('/api/downloads/history', { method: 'DELETE', session: true }),
  eventsUrl: (jobId: string) => `${API_URL}/api/downloads/${jobId}/events?session=${encodeURIComponent(getSessionId())}`,
  fileUrl: (downloadUrl: string) => `${API_URL}${downloadUrl}`,
};
