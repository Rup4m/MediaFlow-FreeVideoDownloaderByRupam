import type { AdapterContext } from '../adapter';
import { SafeHttpClient, SafeHttpError } from '../net/safe-http';

export const limits = { maxSourceBytes: 2 * 1024 ** 3, maxTranscodeHeight: 1080, maxTranscodeSeconds: 3600 };

/** Fake HTTP client: maps URL prefixes to JSON bodies / HEAD sizes. Unmatched → 404. */
export function fakeCtx(routes: { json?: Record<string, unknown>; head?: Record<string, number | null> }, auth = {}): AdapterContext {
  const find = <T>(map: Record<string, T> | undefined, url: string) => {
    const key = Object.keys(map ?? {}).find((k) => url.startsWith(k));
    return key === undefined ? undefined : { value: map![key] };
  };
  const http = {
    async getJson(url: string) {
      const hit = find(routes.json, url);
      if (!hit) throw new SafeHttpError('BAD_STATUS', 'HTTP 404', 404);
      return structuredClone(hit.value);
    },
    async head(url: string) {
      const hit = find(routes.head, url);
      if (!hit || hit.value === null) return { status: 404, headers: {}, url };
      return { status: 200, headers: { 'content-length': String(hit.value) }, url };
    },
  } as unknown as SafeHttpClient;
  return { http, auth, limits };
}

export const liveCtx = (): AdapterContext => ({
  http: new SafeHttpClient({ userAgent: 'MediaFlow/0.1 (self-hosted media tool; test suite)' }),
  auth: {},
  limits,
});
