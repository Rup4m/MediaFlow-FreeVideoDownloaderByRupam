import type { ResolvedFormat } from '@mediaflow/platform-adapters';
import type { DownloadCapability, FileNameStyle, FormatKind, JobStatus, MediaMetadata } from '@mediaflow/shared';

export interface StoredAnalysis {
  capability: DownloadCapability;
  limitations: string[];
  notes: string[];
  formats: ResolvedFormat[];
}

export interface MediaRecord {
  id: string;
  platform: string;
  sourceUrl: string;
  externalId: string;
  title: string;
  thumbnail?: string;
  duration?: number;
  creator?: string;
  metadata: MediaMetadata;
  analysis: StoredAnalysis;
  createdAt: Date;
  expiresAt: Date;
}

export interface JobRecord {
  id: string;
  sessionId: string;
  mediaId: string;
  platform: string;
  title: string;
  thumbnail?: string;
  kind: FormatKind;
  formatId: string;
  format: string;
  quality: string;
  fileNameStyle: FileNameStyle;
  status: JobStatus;
  progress: number | null;
  bytesDownloaded?: number;
  bytesTotal?: number;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  outputPath?: string;
  error?: string;
  cancelRequested: boolean;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;
  expiresAt: Date;
}

export interface HistoryRecord {
  id: string;
  sessionId: string;
  jobId?: string;
  platform: string;
  title: string;
  kind: FormatKind;
  format: string;
  quality: string;
  fileSize?: number;
  sourceUrl: string;
  downloadedAt: Date;
}

export type JobPatch = Partial<Omit<JobRecord, 'id' | 'sessionId' | 'mediaId' | 'createdAt'>>;
export type NewJob = Omit<JobRecord, 'createdAt' | 'updatedAt' | 'cancelRequested' | 'progress'> & { progress?: number | null };

/**
 * Storage abstraction. Two implementations:
 *  - PrismaRepository: PostgreSQL (production, multi-process API + worker)
 *  - MemoryRepository: zero-setup local mode (single process, data lost on restart)
 */
export interface Repository {
  readonly kind: 'postgres' | 'memory';
  createMedia(m: MediaRecord): Promise<void>;
  getMedia(id: string): Promise<MediaRecord | null>;
  /** Most recent unexpired analysis of the same normalized source URL. */
  findFreshMedia(sourceUrl: string, now: Date): Promise<MediaRecord | null>;
  deleteExpiredMedia(now: Date): Promise<number>;

  createJob(j: NewJob): Promise<JobRecord>;
  getJob(id: string): Promise<JobRecord | null>;
  updateJob(id: string, patch: JobPatch): Promise<JobRecord | null>;
  listJobs(sessionId: string, limit: number): Promise<JobRecord[]>;
  countJobsWithStatus(statuses: readonly JobStatus[], sessionId?: string): Promise<number>;
  listJobsWithStatus(statuses: readonly JobStatus[], limit: number): Promise<JobRecord[]>;
  /** Jobs past expiresAt, or terminal jobs older than `olderThan`. */
  listExpiredJobs(now: Date): Promise<JobRecord[]>;
  deleteJob(id: string): Promise<void>;

  addHistory(h: HistoryRecord): Promise<void>;
  listHistory(sessionId: string, limit: number): Promise<HistoryRecord[]>;
  deleteHistory(sessionId: string, id: string): Promise<boolean>;
  clearHistory(sessionId: string): Promise<number>;
  deleteHistoryBefore(date: Date): Promise<number>;

  ping(): Promise<boolean>;
  close(): Promise<void>;
}
