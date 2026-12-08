import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { AuthorizationContext, AdapterLimits } from '@mediaflow/platform-adapters';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  trustProxy: boolean;
  databaseUrl?: string;
  queueDriver: 'inline' | 'bullmq';
  redisUrl?: string;
  tempDir: string;
  limits: AdapterLimits;
  maxConcurrentJobs: number;
  maxActiveJobsPerSession: number;
  ffmpegThreads: number;
  ffmpegTimeoutMs: number;
  readyTtlMs: number;
  analysisTtlMs: number;
  historyRetentionDays: number;
  deliveryGraceMs: number;
  downloadTokenTtlMs: number;
  downloadTokenSecret: string;
  enableDirectMedia: boolean;
  userAgent: string;
  auth: AuthorizationContext;
}

const int = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
};
const bool = (v: string | undefined, d: boolean) => (v == null || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()));

/**
 * All configuration comes from environment variables (see .env.example).
 * Defaults are tuned for a free-tier instance (512 MB RAM, shared CPU).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  let secret = env.DOWNLOAD_TOKEN_SECRET ?? '';
  if (secret.length < 32) {
    if (nodeEnv === 'production') throw new Error('DOWNLOAD_TOKEN_SECRET must be set (≥32 chars) in production');
    secret = randomBytes(32).toString('hex');
    console.warn('[config] DOWNLOAD_TOKEN_SECRET not set — using a random per-process secret (dev only)');
  }
  const queueDriver = env.QUEUE_DRIVER === 'bullmq' ? 'bullmq' : 'inline';
  if (queueDriver === 'bullmq' && (!env.REDIS_URL || !env.DATABASE_URL)) {
    throw new Error('QUEUE_DRIVER=bullmq requires REDIS_URL and DATABASE_URL (worker and API must share state)');
  }
  return {
    nodeEnv,
    port: int(env.PORT, 4000),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    trustProxy: bool(env.TRUST_PROXY, nodeEnv === 'production'),
    databaseUrl: env.DATABASE_URL || undefined,
    queueDriver,
    redisUrl: env.REDIS_URL || undefined,
    tempDir: path.resolve(env.TEMP_DIR || path.join(os.tmpdir(), 'mediaflow')),
    limits: {
      maxSourceBytes: int(env.MAX_SOURCE_MB, 500) * 1024 * 1024,
      maxTranscodeHeight: int(env.MAX_TRANSCODE_HEIGHT, 1080),
      maxTranscodeSeconds: int(env.MAX_TRANSCODE_MINUTES, 30) * 60,
    },
    maxConcurrentJobs: int(env.MAX_CONCURRENT_JOBS, 2),
    maxActiveJobsPerSession: int(env.MAX_ACTIVE_JOBS_PER_SESSION, 3),
    ffmpegThreads: int(env.FFMPEG_THREADS, 2),
    ffmpegTimeoutMs: int(env.FFMPEG_TIMEOUT_MINUTES, 30) * 60_000,
    readyTtlMs: int(env.READY_TTL_MINUTES, 30) * 60_000,
    analysisTtlMs: int(env.ANALYSIS_TTL_MINUTES, 30) * 60_000,
    historyRetentionDays: int(env.HISTORY_RETENTION_DAYS, 30),
    deliveryGraceMs: int(env.DELIVERY_GRACE_SECONDS, 120) * 1000,
    downloadTokenTtlMs: int(env.DOWNLOAD_TOKEN_TTL_MINUTES, 15) * 60_000,
    downloadTokenSecret: secret,
    enableDirectMedia: bool(env.ENABLE_DIRECT_MEDIA, false),
    userAgent: env.HTTP_USER_AGENT || 'MediaFlow/0.1 (self-hosted media tool)',
    auth: {
      vimeoAccessToken: env.VIMEO_ACCESS_TOKEN || undefined,
      metaOEmbedToken: env.META_OEMBED_TOKEN || undefined,
      twitchClientId: env.TWITCH_CLIENT_ID || undefined,
      twitchClientSecret: env.TWITCH_CLIENT_SECRET || undefined,
    },
  };
}
