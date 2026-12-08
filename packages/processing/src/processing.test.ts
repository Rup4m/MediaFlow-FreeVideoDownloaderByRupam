import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryRepository, type MediaRecord } from '@mediaflow/database';
import { createDefaultRegistry, type ResolvedFormat, type SafeHttpClient } from '@mediaflow/platform-adapters';
import { probe, runFfmpeg } from './ffmpeg';
import { buildPlan } from './plan';
import { JobRunner } from './job-runner';

let dir: string;
const f = (name: string) => path.join(dir, name);

/** Generate real test media with ffmpeg's lavfi sources (no network, no fixtures). */
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'mediaflow-test-'));
  const src = ['-f', 'lavfi', '-i', 'testsrc2=size=321x241:rate=25:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3'];
  // VP9 + Opus WebM (odd dimensions on purpose)
  await runFfmpeg([...src, '-c:v', 'libvpx-vp9', '-b:v', '200k', '-deadline', 'realtime', '-c:a', 'libopus', '-shortest', f('vp9.webm')]);
  // H.264 video-only MP4 + AAC-only M4A (for merge)
  await runFfmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f('video-only.mp4')]);
  await runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:a', 'aac', f('audio-only.m4a')]);
  // H.264/AAC in MKV (for remux) and 5.1 FLAC (for MP3 downmix)
  await runFfmpeg([...src, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=320:240', '-c:a', 'aac', '-shortest', f('h264.mkv')]);
  await runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-af', 'pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0', '-c:a', 'flac', f('surround.flac')]);
}, 120_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const run = async (plan: ReturnType<typeof buildPlan>) => {
  const ticks: Array<number | null> = [];
  await runFfmpeg(plan.args, { durationSeconds: plan.durationSeconds, onProgress: (p) => ticks.push(p) });
  return ticks;
};

describe('ffmpeg plans produce valid files', () => {
  it('transcodes VP9/Opus WebM to H.264/AAC MP4 without upscaling', async () => {
    const input = await probe(f('vp9.webm'));
    const plan = buildPlan({ processing: 'transcode', inputs: [f('vp9.webm')], probes: [input], output: f('t.mp4') });
    const ticks = await run(plan);
    const out = await probe(f('t.mp4'));
    expect(out.video?.codec_name).toBe('h264');
    expect(out.audio?.codec_name).toBe('aac');
    expect([out.video?.width, out.video?.height]).toEqual([320, 240]); // odd dims rounded down, never up
    expect(out.durationSeconds).toBeGreaterThan(2.5);
    expect(ticks.at(-1)).toBe(1);
    expect(ticks.filter((t) => t !== null).every((t) => t! >= 0 && t! <= 1)).toBe(true);
  });

  it('remuxes H.264/AAC MKV to MP4 by stream copy', async () => {
    const input = await probe(f('h264.mkv'));
    const plan = buildPlan({ processing: 'remux', inputs: [f('h264.mkv')], probes: [input], output: f('r.mp4') });
    expect(plan.reencodes).toBe(false);
    expect(plan.args).toContain('copy');
    await run(plan);
    const out = await probe(f('r.mp4'));
    expect(out.formatName).toContain('mp4');
    expect(out.video?.codec_name).toBe('h264');
  });

  it('merges separate video and audio streams (stream copy)', async () => {
    const probes = [await probe(f('video-only.mp4')), await probe(f('audio-only.m4a'))];
    const plan = buildPlan({ processing: 'merge', inputs: [f('video-only.mp4'), f('audio-only.m4a')], probes, output: f('m.mp4') });
    expect(plan.reencodes).toBe(false);
    await run(plan);
    const out = await probe(f('m.mp4'));
    expect(out.video?.codec_name).toBe('h264');
    expect(out.audio?.codec_name).toBe('aac');
  });

  it('converts to MP3 with ID3 tags, downmixing 5.1 to stereo', async () => {
    const input = await probe(f('surround.flac'));
    expect(input.audio?.channels).toBe(6);
    const plan = buildPlan({
      processing: 'convert-audio',
      inputs: [f('surround.flac')],
      probes: [input],
      output: f('a.mp3'),
      audioBitrateKbps: 192,
      metadata: { title: 'Test Tone', artist: 'MediaFlow' },
    });
    await run(plan);
    const out = await probe(f('a.mp3'));
    expect(out.audio?.codec_name).toBe('mp3');
    expect(out.audio?.channels).toBe(2);
    expect(Number(out.audio?.bit_rate)).toBe(192_000);
    const head = (await readFile(f('a.mp3'))).subarray(0, 3).toString('latin1');
    expect(head).toBe('ID3');
    expect((await readFile(f('a.mp3'))).includes(Buffer.from('Test Tone'))).toBe(true);
  });

  it('extracts the original Opus track without re-encoding', async () => {
    const input = await probe(f('vp9.webm'));
    const plan = buildPlan({ processing: 'extract-audio', inputs: [f('vp9.webm')], probes: [input], output: f('x.opus') });
    expect(plan.reencodes).toBe(false);
    await run(plan);
    const out = await probe(f('x.opus'));
    expect(out.audio?.codec_name).toBe('opus');
    expect(out.video).toBeUndefined();
  });

  it('refuses audio extraction when the source has no audio track', async () => {
    const input = await probe(f('video-only.mp4'));
    expect(() => buildPlan({ processing: 'convert-audio', inputs: [f('video-only.mp4')], probes: [input], output: f('n.mp3') })).toThrow(
      /no audio/,
    );
  });

  it('rejects stream-copying an audio codec into the wrong container', async () => {
    const input = await probe(f('vp9.webm'));
    expect(() => buildPlan({ processing: 'extract-audio', inputs: [f('vp9.webm')], probes: [input], output: f('bad.m4a') })).toThrow();
  });
});

describe('JobRunner end to end (local fake source)', () => {
  /** Serves local files as if they were remote sources; avoids network in unit tests. */
  const fakeHttp = (file: string, contentType: string) =>
    ({
      async request() {
        const size = (await stat(file)).size;
        return { status: 200, headers: { 'content-type': contentType, 'content-length': String(size) }, url: 'https://archive.org/x', body: createReadStream(file) };
      },
    }) as unknown as SafeHttpClient;

  async function setup(format: Partial<ResolvedFormat>, file: string, ctype: string) {
    const repo = new MemoryRepository();
    const registry = createDefaultRegistry({ enableDirectMedia: false });
    const media: MediaRecord = {
      id: 'media-1',
      platform: 'internet-archive',
      sourceUrl: 'https://archive.org/details/test',
      externalId: 'test',
      title: 'Test Clip',
      metadata: { platform: 'internet-archive', platformName: 'Internet Archive', sourceUrl: 'https://archive.org/details/test', externalId: 'test', title: 'Test Clip', creator: 'Tester' },
      analysis: {
        capability: { status: 'supported', metadata: true, video: true, audio: true, summary: '' },
        limitations: [],
        notes: [],
        formats: [
          {
            id: 'fmt',
            kind: 'audio',
            label: 'MP3 128 kbps',
            ext: 'mp3',
            mimeType: 'audio/mpeg',
            sizeIsEstimate: true,
            processing: 'convert-audio',
            isOriginal: false,
            availability: 'available',
            notes: [],
            audioBitrateKbps: 128,
            sources: [{ url: 'https://archive.org/download/test/a', role: 'combined' }],
            ...format,
          } as ResolvedFormat,
        ],
      },
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    };
    await repo.createMedia(media);
    const job = await repo.createJob({
      id: 'job-0000-1111',
      sessionId: 's',
      mediaId: 'media-1',
      platform: 'internet-archive',
      title: 'Test Clip',
      kind: format.kind ?? 'audio',
      formatId: 'fmt',
      format: format.ext ?? 'mp3',
      quality: format.label ?? 'MP3 128 kbps',
      fileNameStyle: 'title-quality',
      status: 'queued',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const runner = new JobRunner(repo, registry, fakeHttp(file, ctype), {
      tempDir: dir,
      maxSourceBytes: 50 * 1024 * 1024,
      readyTtlMs: 60_000,
      ffmpegThreads: 2,
      ffmpegTimeoutMs: 60_000,
    });
    return { repo, runner, job };
  }

  it('retrieves, converts to MP3, verifies and names the file', async () => {
    const { runner, job } = await setup({}, f('vp9.webm'), 'video/webm');
    const result = await runner.run(job.id, new AbortController().signal);
    expect(result?.status).toBe('ready');
    expect(result?.fileName).toBe('Test Clip - MP3 128 kbps.mp3');
    expect(result?.mimeType).toBe('audio/mpeg');
    const out = await probe(result!.outputPath!);
    expect(out.audio?.codec_name).toBe('mp3');
    expect(result?.fileSize).toBe((await stat(result!.outputPath!)).size);
  });

  it('fails with a clear message when the source has no audio', async () => {
    const { runner, job } = await setup({}, f('video-only.mp4'), 'video/mp4');
    const result = await runner.run(job.id, new AbortController().signal);
    expect(result?.status).toBe('failed');
    expect(result?.error).toMatch(/no audio track/);
  });

  it('rejects non-media responses (MIME verification)', async () => {
    const { runner, job } = await setup({}, f('vp9.webm'), 'text/html');
    const result = await runner.run(job.id, new AbortController().signal);
    expect(result?.status).toBe('failed');
    expect(result?.error).toMatch(/instead of a media file/);
  });

  it('supports cancellation and cleans up temp files', async () => {
    const { runner, job } = await setup(
      { id: 'fmt', kind: 'video', label: '240p', ext: 'mp4', mimeType: 'video/mp4', processing: 'transcode' },
      f('vp9.webm'),
      'video/webm',
    );
    const ac = new AbortController();
    const p = runner.run(job.id, ac.signal);
    ac.abort();
    const result = await p;
    expect(result?.status).toBe('cancelled');
    await expect(stat(path.join(dir, job.id))).rejects.toThrow();
  });
});
