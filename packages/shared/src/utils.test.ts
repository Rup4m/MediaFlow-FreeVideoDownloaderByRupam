import { describe, expect, it } from 'vitest';
import { buildFileName, contentDisposition, formatBytes, formatDuration, resolutionLabel, sanitizeFileName } from './utils';

describe('shared utils', () => {
  it('sanitizes dangerous file names', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('etc passwd');
    expect(sanitizeFileName('a<b>c:d"e|f?g*h')).toBe('a b c d e f g h');
    expect(sanitizeFileName('CON')).toBe('media');
    expect(sanitizeFileName('  ...  ')).toBe('media');
    expect(sanitizeFileName('x'.repeat(300)).length).toBe(120);
    expect(sanitizeFileName('line\nbreak\u0000')).toBe('linebreak');
  });

  it('builds file names by style', () => {
    const base = { title: 'My Clip', platformName: 'Vimeo', quality: '720p HD', ext: 'MP4' };
    expect(buildFileName({ ...base, style: 'title' })).toBe('My Clip.mp4');
    expect(buildFileName({ ...base, style: 'title-quality' })).toBe('My Clip - 720p HD.mp4');
    expect(buildFileName({ ...base, style: 'platform-title-quality' })).toBe('Vimeo - My Clip - 720p HD.mp4');
  });

  it('encodes content-disposition for unicode names', () => {
    const cd = contentDisposition('Café "x".mp4');
    expect(cd).toContain('filename="Caf_ _x_.mp4"');
    expect(cd).toContain("filename*=UTF-8''Caf%C3%A9%20%22x%22.mp4");
  });

  it('labels resolutions using the short side', () => {
    expect(resolutionLabel(1920, 1080)).toBe('1080p Full HD');
    expect(resolutionLabel(1080, 1920)).toBe('1080p Full HD');
    expect(resolutionLabel(426, 240)).toBe('240p');
    expect(resolutionLabel(3840, 2160)).toBe('2160p 4K');
  });

  it('formats bytes and durations', () => {
    expect(formatBytes(undefined)).toBe('—');
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(65)).toBe('1:05');
  });
});
