import { describe, expect, it } from 'vitest';
import { MemoryRepository } from './memory.repository';
import type { MediaRecord } from './types';

const media = (id: string, sourceUrl: string, expiresInMs: number): MediaRecord => ({
  id,
  platform: 'internet-archive',
  sourceUrl,
  externalId: 'x',
  title: 'T',
  metadata: { platform: 'internet-archive', platformName: 'Internet Archive', sourceUrl, externalId: 'x', title: 'T' },
  analysis: { capability: { status: 'supported', metadata: true, video: true, audio: true, summary: '' }, limitations: [], notes: [], formats: [] },
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + expiresInMs),
});

const newJob = (id: string, sessionId: string) => ({
  id,
  sessionId,
  mediaId: 'm1',
  platform: 'internet-archive',
  title: 'T',
  kind: 'video' as const,
  formatId: 'f',
  format: 'mp4',
  quality: '720p',
  fileNameStyle: 'title' as const,
  status: 'queued' as const,
  expiresAt: new Date(Date.now() + 60_000),
});

describe('MemoryRepository', () => {
  it('returns only fresh cached analyses', async () => {
    const repo = new MemoryRepository();
    await repo.createMedia(media('old', 'https://a', -1000));
    expect(await repo.findFreshMedia('https://a', new Date())).toBeNull();
    await repo.createMedia(media('new', 'https://a', 60_000));
    expect((await repo.findFreshMedia('https://a', new Date()))?.id).toBe('new');
    expect(await repo.deleteExpiredMedia(new Date())).toBe(1);
  });

  it('scopes jobs and history to the session', async () => {
    const repo = new MemoryRepository();
    await repo.createJob(newJob('j1', 'alice'));
    await repo.createJob(newJob('j2', 'bob'));
    expect((await repo.listJobs('alice', 10)).map((j) => j.id)).toEqual(['j1']);
    expect(await repo.countJobsWithStatus(['queued'], 'alice')).toBe(1);

    await repo.addHistory({ id: 'h1', sessionId: 'alice', platform: 'x', title: 't', kind: 'video', format: 'mp4', quality: 'q', sourceUrl: 's', downloadedAt: new Date() });
    expect(await repo.deleteHistory('bob', 'h1')).toBe(false); // can't delete someone else's entry
    expect(await repo.listHistory('alice', 10)).toHaveLength(1);
    expect(await repo.clearHistory('alice')).toBe(1);
  });

  it('returns copies so callers cannot mutate stored state', async () => {
    const repo = new MemoryRepository();
    const j = await repo.createJob(newJob('j1', 's'));
    j.status = 'failed';
    expect((await repo.getJob('j1'))?.status).toBe('queued');
    const updated = await repo.updateJob('j1', { status: 'retrieving', progress: 0.5 });
    expect(updated).toMatchObject({ status: 'retrieving', progress: 0.5 });
    expect(await repo.updateJob('missing', { status: 'failed' })).toBeNull();
  });
});
