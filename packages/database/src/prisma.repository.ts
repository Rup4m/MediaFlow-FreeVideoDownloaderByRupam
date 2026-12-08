import { Prisma, PrismaClient } from '@prisma/client';
import type { FileNameStyle, FormatKind, JobStatus, MediaMetadata } from '@mediaflow/shared';
import type { HistoryRecord, JobPatch, JobRecord, MediaRecord, NewJob, Repository, StoredAnalysis } from './types';

type DbJob = Prisma.DownloadJobGetPayload<object>;
type DbMedia = Prisma.MediaGetPayload<object>;
type DbHistory = Prisma.DownloadHistoryGetPayload<object>;

const num = (v: bigint | null | undefined) => (v == null ? undefined : Number(v));
const big = (v: number | undefined | null) => (v == null ? null : BigInt(Math.round(v)));
const opt = <T>(v: T | null) => (v === null ? undefined : v);

function toJob(r: DbJob): JobRecord {
  return {
    id: r.id,
    sessionId: r.sessionId,
    mediaId: r.mediaId,
    platform: r.platform,
    title: r.title,
    thumbnail: opt(r.thumbnail),
    kind: r.kind as FormatKind,
    formatId: r.formatId,
    format: r.format,
    quality: r.quality,
    fileNameStyle: r.fileNameStyle as FileNameStyle,
    status: r.status as JobStatus,
    progress: r.progress,
    bytesDownloaded: num(r.bytesDownloaded),
    bytesTotal: num(r.bytesTotal),
    fileName: opt(r.fileName),
    fileSize: num(r.fileSize),
    mimeType: opt(r.mimeType),
    outputPath: opt(r.outputPath),
    error: opt(r.error),
    cancelRequested: r.cancelRequested,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    completedAt: opt(r.completedAt),
    expiresAt: r.expiresAt,
  };
}

function toMedia(r: DbMedia): MediaRecord {
  return {
    id: r.id,
    platform: r.platform,
    sourceUrl: r.sourceUrl,
    externalId: r.externalId,
    title: r.title,
    thumbnail: opt(r.thumbnail),
    duration: opt(r.duration),
    creator: opt(r.creator),
    metadata: r.metadata as unknown as MediaMetadata,
    analysis: r.analysis as unknown as StoredAnalysis,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
  };
}

function toHistory(r: DbHistory): HistoryRecord {
  return {
    id: r.id,
    sessionId: r.sessionId,
    jobId: opt(r.jobId),
    platform: r.platform,
    title: r.title,
    kind: r.kind as FormatKind,
    format: r.format,
    quality: r.quality,
    fileSize: num(r.fileSize),
    sourceUrl: r.sourceUrl,
    downloadedAt: r.downloadedAt,
  };
}

/** Convert a JobPatch to Prisma's update input (BigInt columns, undefined → null for explicit clears). */
function patchToData(p: JobPatch): Prisma.DownloadJobUpdateInput {
  const d: Prisma.DownloadJobUpdateInput = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === 'bytesDownloaded' || k === 'bytesTotal' || k === 'fileSize') {
      (d as Record<string, unknown>)[k] = big(v as number | undefined);
    } else {
      (d as Record<string, unknown>)[k] = v === undefined ? null : v;
    }
  }
  return d;
}

export class PrismaRepository implements Repository {
  readonly kind = 'postgres' as const;
  readonly client: PrismaClient;

  constructor(databaseUrl?: string) {
    this.client = new PrismaClient(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);
  }

  async createMedia(m: MediaRecord) {
    await this.client.media.create({
      data: {
        ...m,
        thumbnail: m.thumbnail ?? null,
        duration: m.duration ?? null,
        creator: m.creator ?? null,
        metadata: m.metadata as unknown as Prisma.InputJsonValue,
        analysis: m.analysis as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async getMedia(id: string) {
    const r = await this.client.media.findUnique({ where: { id } });
    return r ? toMedia(r) : null;
  }

  async findFreshMedia(sourceUrl: string, now: Date) {
    const r = await this.client.media.findFirst({ where: { sourceUrl, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } });
    return r ? toMedia(r) : null;
  }

  async deleteExpiredMedia(now: Date) {
    // Keep media still referenced by unexpired jobs.
    const r = await this.client.media.deleteMany({ where: { expiresAt: { lte: now }, jobs: { none: { expiresAt: { gt: now } } } } });
    return r.count;
  }

  async createJob(j: NewJob) {
    const r = await this.client.downloadJob.create({
      data: {
        id: j.id,
        sessionId: j.sessionId,
        mediaId: j.mediaId,
        platform: j.platform,
        title: j.title,
        thumbnail: j.thumbnail ?? null,
        kind: j.kind,
        formatId: j.formatId,
        format: j.format,
        quality: j.quality,
        fileNameStyle: j.fileNameStyle,
        status: j.status,
        progress: j.progress ?? null,
        expiresAt: j.expiresAt,
      },
    });
    return toJob(r);
  }

  async getJob(id: string) {
    const r = await this.client.downloadJob.findUnique({ where: { id } });
    return r ? toJob(r) : null;
  }

  async updateJob(id: string, patch: JobPatch) {
    try {
      const r = await this.client.downloadJob.update({ where: { id }, data: patchToData(patch) });
      return toJob(r);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') return null;
      throw e;
    }
  }

  async listJobs(sessionId: string, limit: number) {
    const rows = await this.client.downloadJob.findMany({ where: { sessionId }, orderBy: { createdAt: 'desc' }, take: limit });
    return rows.map(toJob);
  }

  async countJobsWithStatus(statuses: readonly JobStatus[], sessionId?: string) {
    return this.client.downloadJob.count({ where: { status: { in: [...statuses] }, ...(sessionId ? { sessionId } : {}) } });
  }

  async listJobsWithStatus(statuses: readonly JobStatus[], limit: number) {
    const rows = await this.client.downloadJob.findMany({ where: { status: { in: [...statuses] } }, orderBy: { createdAt: 'asc' }, take: limit });
    return rows.map(toJob);
  }

  async listExpiredJobs(now: Date) {
    const rows = await this.client.downloadJob.findMany({ where: { expiresAt: { lte: now } }, take: 500 });
    return rows.map(toJob);
  }

  async deleteJob(id: string) {
    await this.client.downloadJob.deleteMany({ where: { id } });
  }

  async addHistory(h: HistoryRecord) {
    await this.client.downloadHistory.create({ data: { ...h, jobId: h.jobId ?? null, fileSize: big(h.fileSize) } });
  }

  async listHistory(sessionId: string, limit: number) {
    const rows = await this.client.downloadHistory.findMany({ where: { sessionId }, orderBy: { downloadedAt: 'desc' }, take: limit });
    return rows.map(toHistory);
  }

  async deleteHistory(sessionId: string, id: string) {
    const r = await this.client.downloadHistory.deleteMany({ where: { id, sessionId } });
    return r.count > 0;
  }

  async clearHistory(sessionId: string) {
    return (await this.client.downloadHistory.deleteMany({ where: { sessionId } })).count;
  }

  async deleteHistoryBefore(date: Date) {
    return (await this.client.downloadHistory.deleteMany({ where: { downloadedAt: { lt: date } } })).count;
  }

  async ping() {
    try {
      await this.client.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  async close() {
    await this.client.$disconnect();
  }
}
