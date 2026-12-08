import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived signed download URLs: HMAC-SHA256(jobId.expiry). Lets a plain
 * <a href> / browser navigation download the file (no custom headers needed)
 * while preventing guessing or reuse after expiry.
 */
export function signDownload(secret: string, jobId: string, expiresAtMs: number): string {
  return createHmac('sha256', secret).update(`${jobId}.${expiresAtMs}`).digest('base64url');
}

export function verifyDownload(secret: string, jobId: string, exp: string | undefined, sig: string | undefined, now = Date.now()): boolean {
  if (!exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  const expMs = Number(exp);
  if (expMs < now) return false;
  const expected = Buffer.from(signDownload(secret, jobId, expMs));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
