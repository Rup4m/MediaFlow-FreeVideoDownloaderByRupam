import type { FormatKind, PlatformId } from './media';

/**
 * Backend job lifecycle. Each value maps to a real step in the processing
 * pipeline (see packages/processing/src/job-runner.ts).
 */
export type JobStatus =
  | 'queued'
  | 'retrieving' // downloading authorized source bytes to temp storage
  | 'processing_video' // transcoding / remuxing video
  | 'extracting_audio' // extracting or converting audio
  | 'merging' // merging separate video + audio streams
  | 'preparing' // verifying output with ffprobe, finalizing file
  | 'ready' // file is ready to be delivered to the browser
  | 'delivered' // server finished sending every byte to the client
  | 'failed'
  | 'cancelled'
  | 'expired';

export const ACTIVE_JOB_STATUSES: readonly JobStatus[] = [
  'queued',
  'retrieving',
  'processing_video',
  'extracting_audio',
  'merging',
  'preparing',
];

export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = ['delivered', 'failed', 'cancelled', 'expired'];

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: 'Queued',
  retrieving: 'Retrieving authorized media',
  processing_video: 'Processing video',
  extracting_audio: 'Extracting audio',
  merging: 'Merging streams',
  preparing: 'Preparing download',
  ready: 'Download ready',
  delivered: 'Sent to browser',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

export type FileNameStyle = 'title' | 'title-quality' | 'platform-title-quality';

export interface DownloadJobDto {
  id: string;
  mediaId: string;
  platform: PlatformId;
  title: string;
  thumbnailUrl?: string;
  kind: FormatKind;
  formatId: string;
  formatLabel: string;
  ext: string;
  status: JobStatus;
  /**
   * 0..1 progress of the *current* stage, or null when the stage has no
   * measurable progress (e.g. unknown Content-Length). Never simulated.
   */
  progress: number | null;
  bytesDownloaded?: number;
  bytesTotal?: number;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  expiresAt: string;
  /** Short-lived signed URL, present only when status === 'ready'. */
  downloadUrl?: string;
}

export interface DownloadHistoryDto {
  id: string;
  jobId?: string;
  platform: PlatformId;
  title: string;
  kind: FormatKind;
  format: string;
  quality: string;
  fileSize?: number;
  sourceUrl: string;
  downloadedAt: string;
}

export interface CreateDownloadRequest {
  mediaId: string;
  formatId: string;
  fileNameStyle?: FileNameStyle;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
}
