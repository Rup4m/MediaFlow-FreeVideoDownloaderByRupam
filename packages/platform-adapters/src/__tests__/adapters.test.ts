import { describe, expect, it } from 'vitest';
import { PlatformError } from '../adapter';
import { createDefaultRegistry } from '../registry';
import { fakeCtx, limits } from './helpers';
import { SafeHttpError } from '../net/safe-http';

const registry = createDefaultRegistry({ enableDirectMedia: true });
const detect = (u: string) => registry.detect(u);

describe('URL validation per adapter', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://vimeo.com/76979871', 'vimeo', 'https://vimeo.com/76979871'],
    ['https://player.vimeo.com/video/76979871?h=abcdef1234', 'vimeo', 'https://vimeo.com/76979871/abcdef1234'],
    ['https://vimeo.com/channels/staffpicks/76979871', 'vimeo', 'https://vimeo.com/76979871'],
    ['https://archive.org/details/Popeye_forPresident', 'internet-archive', 'https://archive.org/details/Popeye_forPresident'],
    ['https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm', 'wikimedia-commons', 'https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm'],
    ['https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en', 'tiktok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173'],
    ['https://twitter.com/jack/status/20', 'x', 'https://x.com/jack/status/20'],
    ['https://www.reddit.com/r/videos/comments/abc123/some_title/', 'reddit', 'https://www.reddit.com/r/videos/comments/abc123/some_title'],
    ['https://dai.ly/x8abcde', 'dailymotion', 'https://www.dailymotion.com/video/x8abcde'],
    ['https://www.instagram.com/reel/Cabc123xyz/', 'instagram', 'https://www.instagram.com/reel/Cabc123xyz/'],
    ['https://www.facebook.com/somepage/videos/1234567890/', 'facebook', 'https://www.facebook.com/watch/?v=1234567890'],
    ['https://www.pinterest.com/pin/123456789012/', 'pinterest', 'https://www.pinterest.com/pin/123456789012/'],
    ['https://www.twitch.tv/videos/1234567890', 'twitch', 'https://www.twitch.tv/videos/1234567890'],
    ['https://www.twitch.tv/somechannel/clip/FunnyClipSlug-abc', 'twitch', 'https://clips.twitch.tv/FunnyClipSlug-abc'],
  ])('%s → %s', (input, platform, normalized) => {
    const d = detect(input);
    expect(d.adapter.id).toBe(platform);
    expect(d.normalizedUrl).toBe(normalized);
  });

  it.each([
    'https://www.youtube.com/watch?v=short',
    'https://vimeo.com/about',
    'https://archive.org/search?query=x',
    'https://commons.wikimedia.org/wiki/Main_Page',
    'https://x.com/jack',
    'https://www.tiktok.com/@scout2015',
  ])('rejects %s', (input) => {
    expect(() => detect(input)).toThrow(PlatformError);
  });
});

describe('Internet Archive adapter', () => {
  const fixture = {
    metadata: { title: 'Popeye for President', creator: 'Fleischer Studios', licenseurl: 'http://creativecommons.org/licenses/publicdomain/' },
    files: [
      { name: 'Popeye.mpeg', source: 'original', format: 'MPEG2', size: '179044352', length: '370.2', height: '480', width: '640' },
      { name: 'Popeye.ogv', source: 'derivative', original: 'Popeye.mpeg', format: 'Ogg Video', size: '26138707', length: '370.3', height: '304', width: '400' },
      { name: 'Popeye_512kb.mp4', source: 'derivative', original: 'Popeye.mpeg', format: '512Kb MPEG4', size: '21000000', height: '240', width: '320' },
      { name: 'Popeye.gif', source: 'derivative', original: 'Popeye.mpeg', format: 'Animated GIF', size: '182548' },
      { name: 'secret.mp4', source: 'original', format: 'h.264', size: '100', private: 'true' },
    ],
  };

  it('returns real files with real resolutions and derived options', async () => {
    const ctx = fakeCtx({ json: { 'https://archive.org/metadata/Popeye': fixture } });
    const r = await registry.analyze('https://archive.org/details/Popeye', ctx);
    expect(r.resolved.metadata.title).toBe('Popeye for President');
    expect(r.resolved.metadata.durationSeconds).toBeCloseTo(370.2);
    const ids = r.formats.map((f) => f.id);
    // no gif, no private file
    expect(r.formats.every((f) => !f.ext.includes('gif'))).toBe(true);
    expect(ids.some((i) => i.includes('secret'))).toBe(false);
    const heights = r.formats.filter((f) => f.kind === 'video' && f.processing === 'none').map((f) => f.height);
    expect(heights).toEqual([480, 304, 240]);
    // 480p MPEG2 & 304p OGV have no native MP4 → transcode options; 240p already has mp4
    const transcodes = r.formats.filter((f) => f.processing === 'transcode').map((f) => f.height);
    expect(transcodes.sort()).toEqual([304, 480]);
    // audio: from a video with unknown audio bitrate → MP3 128/192/320 with honesty note, no "original audio" (codec unknown)
    const audio = r.formats.filter((f) => f.kind === 'audio');
    expect(audio.map((a) => a.id)).toEqual(['mp3-320', 'mp3-192', 'mp3-128']);
    expect(audio[0].notes.join(' ')).toMatch(/cannot exceed source quality/);
    // Server-side source URL points at archive.org download path
    expect(r.formats[0].sources[0].url).toBe('https://archive.org/download/Popeye/Popeye.mpeg');
  });

  it('rejects lending-library items', async () => {
    const ctx = fakeCtx({ json: { 'https://archive.org/metadata/lent': { metadata: { 'access-restricted-item': 'true' }, files: [] } } });
    await expect(registry.analyze('https://archive.org/details/lent', ctx)).rejects.toMatchObject({ code: 'PRIVATE_OR_RESTRICTED' });
  });

  it('reports missing items', async () => {
    const ctx = fakeCtx({ json: { 'https://archive.org/metadata/nope': {} } });
    await expect(registry.analyze('https://archive.org/details/nope', ctx)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('caps MP3 bitrates at the source bitrate for audio items', async () => {
    const ctx = fakeCtx({
      json: {
        'https://archive.org/metadata/song': {
          metadata: { title: 'Song' },
          files: [{ name: 'song.mp3', source: 'original', format: '192Kbps MP3', size: '4800000', length: '200' }],
        },
      },
    });
    const r = await registry.analyze('https://archive.org/details/song', ctx);
    const mp3 = r.formats.filter((f) => f.processing === 'convert-audio').map((f) => f.audioBitrateKbps);
    expect(mp3).toEqual([128]); // 192 exists natively; 256/320 would exceed the source
  });
});

describe('Wikimedia Commons adapter', () => {
  const api = {
    query: {
      pages: [
        {
          title: 'File:Clip.webm',
          videoinfo: [
            {
              size: 50_000_000,
              width: 1920,
              height: 1080,
              duration: 60,
              url: 'https://upload.wikimedia.org/wikipedia/commons/c/c0/Clip.webm?utm_source=commons',
              mime: 'video/webm',
              mediatype: 'VIDEO',
              thumburl: 'https://upload.wikimedia.org/thumb.jpg',
              metadata: [
                { name: 'video', value: [{ name: 'dataformat', value: 'vp8' }] },
                { name: 'audio', value: [{ name: 'dataformat', value: 'vorbis' }, { name: 'bitrate', value: 192000 }] },
              ],
              extmetadata: { Artist: { value: '<a href="x">Blender Foundation</a>' }, LicenseShortName: { value: 'CC BY 3.0' } },
              derivatives: [
                { src: 'https://upload.wikimedia.org/t/Clip.webm.720p.vp9.webm', type: 'video/webm; codecs="vp9, opus"', transcodekey: '720p.vp9.webm', width: 1280, height: 720, bandwidth: 2_000_000 },
                { src: 'https://upload.wikimedia.org/t/Clip.webm.360p.vp9.webm', type: 'video/webm; codecs="vp9, opus"', transcodekey: '360p.vp9.webm', width: 640, height: 360, bandwidth: 600_000 },
                { src: 'https://upload.wikimedia.org/t/Clip.webm.1080p.vp9.mpd', type: 'application/dash+xml', transcodekey: '1080p.vp9.mpd', width: 1920, height: 1080 },
              ],
            },
          ],
        },
      ],
    },
  };

  it('lists original + verified transcodes; drops missing ones and manifests', async () => {
    const ctx = fakeCtx({
      json: { 'https://commons.wikimedia.org/w/api.php': api },
      head: { 'https://upload.wikimedia.org/t/Clip.webm.720p': 15_000_000, 'https://upload.wikimedia.org/t/Clip.webm.360p': null },
    });
    const r = await registry.analyze('https://commons.wikimedia.org/wiki/File:Clip.webm', ctx);
    expect(r.resolved.metadata.creator).toBe('Blender Foundation');
    expect(r.resolved.metadata.license).toBe('CC BY 3.0');
    const natives = r.formats.filter((f) => f.processing === 'none');
    expect(natives.map((f) => [f.height, f.ext, f.sizeBytes, f.videoCodec])).toEqual([
      [1080, 'webm', 50_000_000, 'VP8'],
      [720, 'webm', 15_000_000, 'VP9'],
    ]);
    expect(natives[0].sources[0].url).not.toContain('utm_');
    // Original audio track is Vorbis → stream-copied to .ogg; MP3 capped at 192
    const audio = r.formats.filter((f) => f.kind === 'audio');
    expect(audio.find((a) => a.id === 'audio-original')).toMatchObject({ ext: 'ogg', audioCodec: 'Vorbis' });
    expect(audio.filter((a) => a.id.startsWith('mp3')).map((a) => a.audioBitrateKbps)).toEqual([192, 128]);
  });
});

describe('Vimeo adapter', () => {
  const oembed = { title: 'The New Vimeo Player', author_name: 'Vimeo Staff', thumbnail_url: 'https://i.vimeocdn.com/x.jpg', duration: 62 };

  it('without a token returns metadata only and explains why', async () => {
    const ctx = fakeCtx({ json: { 'https://vimeo.com/api/oembed.json': oembed } });
    const r = await registry.analyze('https://vimeo.com/76979871', ctx);
    expect(r.resolved.metadata.title).toBe('The New Vimeo Player');
    expect(r.formats).toEqual([]);
    expect(r.notes.join(' ')).toMatch(/VIMEO_ACCESS_TOKEN/);
    expect(r.adapter.getDownloadCapability({}).status).toBe('requires-configuration');
  });

  it('with a token uses only API-provided download links', async () => {
    const ctx = fakeCtx(
      {
        json: {
          'https://api.vimeo.com/videos/76979871': {
            name: 'Clip',
            duration: 62,
            user: { name: 'Owner' },
            download: [
              { quality: 'hd', rendition: '1080p', type: 'video/mp4', width: 1920, height: 1080, link: 'https://player.vimeo.com/play/1', size: 90_000_000, fps: 25 },
              { quality: 'sd', rendition: '540p', type: 'video/mp4', width: 960, height: 540, link: 'https://player.vimeo.com/play/2', size: 30_000_000, fps: 25 },
            ],
          },
        },
      },
      { vimeoAccessToken: 't' },
    );
    const r = await registry.analyze('https://vimeo.com/76979871', ctx);
    const video = r.formats.filter((f) => f.kind === 'video');
    expect(video.map((v) => v.label)).toEqual(['1080p Full HD', '540p']);
    expect(video.every((v) => v.processing === 'none')).toBe(true); // already MP4
  });
});

describe('metadata-only platforms never return formats', () => {
  it('YouTube oEmbed → metadata, zero formats', async () => {
    const ctx = fakeCtx({ json: { 'https://www.youtube.com/oembed': { title: 'Video', author_name: 'Chan', thumbnail_url: 'https://i.ytimg.com/a.jpg' } } });
    const r = await registry.analyze('https://youtu.be/dQw4w9WgXcQ', ctx);
    expect(r.resolved.metadata).toMatchObject({ title: 'Video', creator: 'Chan', platform: 'youtube' });
    expect(r.formats).toEqual([]);
    expect(r.adapter.getDownloadCapability({}).status).toBe('metadata-only');
  });

  it('YouTube private video → PRIVATE_OR_RESTRICTED', async () => {
    const ctx = fakeCtx({ json: {} });
    (ctx.http as unknown as { getJson: () => never }).getJson = () => {
      throw new SafeHttpError('BAD_STATUS', 'x', 401);
    };
    await expect(registry.analyze('https://youtu.be/dQw4w9WgXcQ', ctx)).rejects.toMatchObject({ code: 'PRIVATE_OR_RESTRICTED' });
  });

  it('X extracts post text from oEmbed HTML', async () => {
    const ctx = fakeCtx({
      json: { 'https://publish.x.com/oembed': { author_name: 'jack', html: '<blockquote><p lang="en">just setting up my twttr</p>&mdash; jack</blockquote>' } },
    });
    const r = await registry.analyze('https://x.com/jack/status/20', ctx);
    expect(r.resolved.metadata.title).toBe('just setting up my twttr');
    expect(r.resolved.metadata.creator).toBe('@jack');
  });

  it('Instagram without operator token is refused with an explanation', async () => {
    await expect(registry.analyze('https://www.instagram.com/p/Cabc123xyz/', fakeCtx({}))).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  it('Pinterest is recognised but not integrated', async () => {
    await expect(registry.analyze('https://www.pinterest.com/pin/123456789012/', fakeCtx({}))).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

describe('server limits', () => {
  it('marks oversized sources and above-limit transcodes unavailable', async () => {
    const ctx = fakeCtx({
      json: {
        'https://archive.org/metadata/big': {
          metadata: { title: 'Big' },
          files: [
            { name: 'big.mkv', source: 'original', format: 'Matroska', size: String(5 * 1024 ** 3), length: '100', height: '2160', width: '3840' },
            { name: 'small.ogv', source: 'derivative', original: 'big.mkv', format: 'Ogg Video', size: '1000', length: '100', height: '1440', width: '2560' },
          ],
        },
      },
    });
    const r = await registry.analyze('https://archive.org/details/big', { ...ctx, limits });
    const orig = r.formats.find((f) => f.isOriginal)!;
    expect(orig.availability).toBe('unavailable');
    expect(orig.unavailableReason).toMatch(/processing limit/);
    const t1440 = r.formats.find((f) => f.processing === 'transcode' && f.height === 1440)!;
    expect(t1440.unavailableReason).toMatch(/above 1080p/);
  });
});
