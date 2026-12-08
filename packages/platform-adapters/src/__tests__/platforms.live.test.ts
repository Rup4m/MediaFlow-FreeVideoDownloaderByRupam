import { describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../registry';
import { liveCtx } from './helpers';

/**
 * Live integration tests against real platform APIs. Not part of `pnpm test`
 * (network-dependent); run with `pnpm --filter @mediaflow/platform-adapters test:live`.
 */
const registry = createDefaultRegistry({ enableDirectMedia: true });

describe('live: Internet Archive', () => {
  it('analyzes a public-domain film with real files', async () => {
    const r = await registry.analyze('https://archive.org/details/Popeye_forPresident', liveCtx());
    expect(r.resolved.metadata.title).toMatch(/Popeye/i);
    expect(r.resolved.metadata.durationSeconds).toBeGreaterThan(300);
    const native = r.formats.filter((f) => f.processing === 'none');
    expect(native.length).toBeGreaterThan(0);
    expect(native.every((f) => f.sizeBytes && f.sizeBytes > 0)).toBe(true);
  });
});

describe('live: Wikimedia Commons', () => {
  it('lists only transcodes that exist', async () => {
    const r = await registry.analyze('https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm', liveCtx());
    expect(r.resolved.metadata.license).toBeTruthy();
    const heights = r.formats.filter((f) => f.kind === 'video' && f.processing === 'none').map((f) => f.height);
    expect(heights).toContain(1080);
    // Commons has no 360p VP9 transcode for this file — only the 360p MPEG-4 .mov exists
    const p360 = r.formats.filter((f) => f.processing === 'none' && f.height === 360);
    expect(p360.map((f) => f.ext)).toEqual(['mov']);
    for (const f of r.formats.filter((x) => x.processing === 'none' && !x.isOriginal)) {
      // Real size from HEAD; if Wikimedia rate-limits the HEAD, the size must be flagged as an estimate.
      expect(f.sizeBytes).toBeGreaterThan(0);
      if (f.sizeIsEstimate) expect(f.bitrateKbps).toBeGreaterThan(0);
    }
  });
});

describe('live: metadata-only platforms', () => {
  it('YouTube oEmbed', async () => {
    const r = await registry.analyze('https://www.youtube.com/watch?v=dQw4w9WgXcQ', liveCtx());
    expect(r.resolved.metadata.title.length).toBeGreaterThan(3);
    expect(r.formats).toEqual([]);
  });
  it('Vimeo oEmbed (no token)', async () => {
    const r = await registry.analyze('https://vimeo.com/76979871', liveCtx());
    expect(r.resolved.metadata.title.length).toBeGreaterThan(3);
    expect(r.formats).toEqual([]);
  });
  it('X oEmbed', async () => {
    const r = await registry.analyze('https://x.com/jack/status/20', liveCtx());
    expect(r.resolved.metadata.title).toMatch(/twttr/);
  });
  it('TikTok oEmbed', async () => {
    const r = await registry.analyze('https://www.tiktok.com/@scout2015/video/6718335390845095173', liveCtx());
    expect(r.resolved.metadata.platform).toBe('tiktok');
    expect(r.resolved.metadata.title.length).toBeGreaterThan(0);
    expect(r.formats).toEqual([]);
  });
});
