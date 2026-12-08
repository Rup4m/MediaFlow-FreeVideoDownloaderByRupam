import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Res, Sse, type MessageEvent } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Repository } from '@mediaflow/database';
import { JOB_STATUS_LABELS, TERMINAL_JOB_STATUSES, type DownloadJobDto } from '@mediaflow/shared';
import type { Response } from 'express';
import { defer, distinctUntilChanged, filter, interval, map, merge, Observable, startWith, switchMap, takeWhile } from 'rxjs';
import { SESSION_HEADER, SessionId } from '../common/session';
import { REPOSITORY } from '../core/tokens';
import { CreateDownloadDto } from './downloads.dto';
import { DownloadsService } from './downloads.service';

@ApiTags('downloads')
@ApiHeader({ name: SESSION_HEADER, description: 'Random anonymous session id (16–64 chars [A-Za-z0-9_-])', required: true })
@Controller('downloads')
export class DownloadsController {
  constructor(
    private readonly downloads: DownloadsService,
    @Inject(REPOSITORY) private readonly repo: Repository,
  ) {}

  // ── History (declared before :jobId routes so "history" isn't parsed as an id) ──

  @Get('history')
  @ApiOperation({ summary: 'Download history for this session' })
  history(@SessionId() sid: string) {
    return this.downloads.history(sid);
  }

  @Delete('history')
  @ApiOperation({ summary: 'Clear all history for this session' })
  clearHistory(@SessionId() sid: string) {
    return this.downloads.clearHistory(sid);
  }

  @Delete('history/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove one history entry' })
  async deleteHistory(@SessionId() sid: string, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.downloads.deleteHistory(sid, id);
  }

  // ── Jobs ──

  @Post('video')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start a video download job' })
  video(@SessionId() sid: string, @Body() dto: CreateDownloadDto) {
    return this.downloads.create(sid, 'video', dto);
  }

  @Post('audio')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Start an audio download job (original audio or MP3)' })
  audio(@SessionId() sid: string, @Body() dto: CreateDownloadDto) {
    return this.downloads.create(sid, 'audio', dto);
  }

  @Get()
  @ApiOperation({ summary: 'Recent jobs for this session' })
  list(@SessionId() sid: string) {
    return this.downloads.list(sid);
  }

  @Get(':jobId/status')
  @SkipThrottle()
  @ApiOperation({ summary: 'Job status (poll) — prefer /events for live updates' })
  status(@SessionId() sid: string, @Param('jobId', new ParseUUIDPipe()) id: string) {
    return this.downloads.status(sid, id);
  }

  /**
   * Server-Sent Events. Emits whenever the job record changes (status,
   * progress, bytes) and completes once the job is ready or terminal.
   * EventSource can't set headers, so the session id comes via ?session=.
   */
  @Sse(':jobId/events')
  @SkipThrottle()
  @ApiOperation({ summary: 'Live job updates (SSE). Pass ?session=<id>' })
  async events(@SessionId() sid: string, @Param('jobId', new ParseUUIDPipe()) id: string): Promise<Observable<MessageEvent>> {
    await this.downloads.getOwned(sid, id); // 404 before opening the stream
    const updates = interval(600).pipe(
      startWith(0),
      switchMap(() => defer(() => this.repo.getJob(id))),
      filter((j): j is NonNullable<typeof j> => j !== null),
      distinctUntilChanged((a, b) => a.updatedAt.getTime() === b.updatedAt.getTime() && a.status === b.status),
      map((j) => this.downloads.toDto(j)),
      takeWhile((j: DownloadJobDto) => j.status !== 'ready' && !TERMINAL_JOB_STATUSES.includes(j.status), true),
      map((j): MessageEvent => ({ type: 'job', data: { ...j, statusLabel: JOB_STATUS_LABELS[j.status] } })),
    );
    // Heartbeat comment keeps proxies (Render/Vercel/Cloudflare) from closing idle streams.
    const heartbeat = interval(15_000).pipe(map((): MessageEvent => ({ type: 'ping', data: '' })));
    return new Observable<MessageEvent>((sub) => {
      const hb = heartbeat.subscribe((e) => sub.next(e));
      const s = merge(updates).subscribe({
        next: (e) => sub.next(e),
        error: (e) => sub.error(e),
        complete: () => {
          hb.unsubscribe();
          sub.complete();
        },
      });
      return () => {
        hb.unsubscribe();
        s.unsubscribe();
      };
    });
  }

  @Get(':jobId/file')
  @SkipThrottle()
  @ApiOperation({ summary: 'Download the finished file (signed, short-lived URL from job.downloadUrl)' })
  file(@Param('jobId', new ParseUUIDPipe()) id: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    return this.downloads.sendFile(id, exp, sig, res);
  }

  @Post(':jobId/retry')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Retry a failed/cancelled/expired job with the same format' })
  retry(@SessionId() sid: string, @Param('jobId', new ParseUUIDPipe()) id: string) {
    return this.downloads.retry(sid, id);
  }

  @Delete(':jobId')
  @ApiOperation({ summary: 'Cancel an active job or discard a ready file' })
  cancel(@SessionId() sid: string, @Param('jobId', new ParseUUIDPipe()) id: string) {
    return this.downloads.cancel(sid, id);
  }
}
