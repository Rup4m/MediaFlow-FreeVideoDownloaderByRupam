import type { JobStatus } from '@mediaflow/shared';
import type { HistoryRecord, JobPatch, JobRecord, MediaRecord, NewJob, Repository } from './types';

/**
 * In-process repository for local development without PostgreSQL.
 * Single-process only (the inline queue), data is lost on restart, and
 * sizes are bounded so a long-running dev server cannot grow unbounded.
 */
export class MemoryRepository implements Repository {
  readonly kind = 'memory' as const;
  private media = new Map<string, MediaRecord>();
  private jobs = new Map<string, JobRecord>();
  private history = new Map<string, HistoryRecord>();
  private static readonly MAX_MEDIA = 500;
  private static readonly MAX_HISTORY = 5000;

  async createMedia(m: MediaRecord) {
    if (this.media.size >= MemoryRepository.MAX_MEDIA) {
      const oldest = [...this.media.values()].sort((a, b) => +a.createdAt - +b.createdAt)[0];
      if (oldest) this.media.delete(oldest.id);
    }
    this.media.set(m.id, structuredClone(m));
  }

  async getMedia(id: string) {
    const m = this.media.get(id);
    return m ? structuredClone(m) : null;
  }

  async findFreshMedia(sourceUrl: string, now: Date) {
    const hits = [...this.media.values()].filter((m) => m.sourceUrl === sourceUrl && m.expiresAt > now);
    hits.sort((a, b) => +b.createdAt - +a.createdAt);
    return hits[0] ? structuredClone(hits[0]) : null;
  }

  async deleteExpiredMedia(now: Date) {
    let n = 0;
    const activeMediaIds = new Set([...this.jobs.values()].map((j) => j.mediaId));
    for (const [id, m] of this.media) {
      if (m.expiresAt <= now && !activeMediaIds.has(id)) {
        this.media.delete(id);
        n++;
      }
    }
    return n;
  }

  async createJob(j: NewJob) {
    const now = new Date();
    const rec: JobRecord = { progress: null, ...j, cancelRequested: false, createdAt: now, updatedAt: now };
    this.jobs.set(rec.id, rec);
    return structuredClone(rec);
  }

  async getJob(id: string) {
    const j = this.jobs.get(id);
    return j ? structuredClone(j) : null;
  }

  async updateJob(id: string, patch: JobPatch) {
    const j = this.jobs.get(id);
    if (!j) return null;
    Object.assign(j, patch, { updatedAt: new Date() });
    return structuredClone(j);
  }

  async listJobs(sessionId: string, limit: number) {
    return [...this.jobs.values()]
      .filter((j) => j.sessionId === sessionId)
      .sort((a, b) => +b.createdAt - +a.createdAt)
      .slice(0, limit)
      .map((j) => structuredClone(j));
  }

  async countJobsWithStatus(statuses: readonly JobStatus[], sessionId?: string) {
    return [...this.jobs.values()].filter((j) => statuses.includes(j.status) && (!sessionId || j.sessionId === sessionId)).length;
  }

  async listJobsWithStatus(statuses: readonly JobStatus[], limit: number) {
    return [...this.jobs.values()]
      .filter((j) => statuses.includes(j.status))
      .sort((a, b) => +a.createdAt - +b.createdAt)
      .slice(0, limit)
      .map((j) => structuredClone(j));
  }

  async listExpiredJobs(now: Date) {
    return [...this.jobs.values()].filter((j) => j.expiresAt <= now).map((j) => structuredClone(j));
  }

  async deleteJob(id: string) {
    this.jobs.delete(id);
  }

  async addHistory(h: HistoryRecord) {
    if (this.history.size >= MemoryRepository.MAX_HISTORY) {
      const oldest = [...this.history.values()].sort((a, b) => +a.downloadedAt - +b.downloadedAt)[0];
      if (oldest) this.history.delete(oldest.id);
    }
    this.history.set(h.id, structuredClone(h));
  }

  async listHistory(sessionId: string, limit: number) {
    return [...this.history.values()]
      .filter((h) => h.sessionId === sessionId)
      .sort((a, b) => +b.downloadedAt - +a.downloadedAt)
      .slice(0, limit)
      .map((h) => structuredClone(h));
  }

  async deleteHistory(sessionId: string, id: string) {
    const h = this.history.get(id);
    if (!h || h.sessionId !== sessionId) return false;
    this.history.delete(id);
    return true;
  }

  async clearHistory(sessionId: string) {
    let n = 0;
    for (const [id, h] of this.history) if (h.sessionId === sessionId && this.history.delete(id)) n++;
    return n;
  }

  async deleteHistoryBefore(date: Date) {
    let n = 0;
    for (const [id, h] of this.history) if (h.downloadedAt < date && this.history.delete(id)) n++;
    return n;
  }

  async ping() {
    return true;
  }

  async close() {}
}
