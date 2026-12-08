import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { MediaRecord, Repository } from '@mediaflow/database';
import { PlatformError, toPublicFormat, type AdapterRegistry, type SafeHttpClient } from '@mediaflow/platform-adapters';
import type { DetectResult, MediaAnalysis, MediaFormat } from '@mediaflow/shared';
import type { AppConfig } from '../config';
import { CONFIG, HTTP_CLIENT, REGISTRY, REPOSITORY } from '../core/tokens';

const ANALYZE_TIMEOUT_MS = 45_000;

@Injectable()
export class MediaService {
  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(REPOSITORY) private readonly repo: Repository,
    @Inject(REGISTRY) private readonly registry: AdapterRegistry,
    @Inject(HTTP_CLIENT) private readonly http: SafeHttpClient,
  ) {}

  /** Cheap, local-only: which platform is this and what does it allow? */
  detect(url: string): DetectResult {
    try {
      const { adapter, normalizedUrl } = this.registry.detect(url);
      return {
        supportedUrl: true,
        normalizedUrl,
        platform: { id: adapter.id, name: adapter.getPlatformName(), capability: adapter.getDownloadCapability(this.cfg.auth) },
      };
    } catch (e) {
      if (e instanceof PlatformError) {
        // Recognised platform but malformed link: still tell the user which platform.
        return { supportedUrl: false, message: e.message };
      }
      throw e;
    }
  }

  async analyze(url: string, opts: { refresh?: boolean } = {}): Promise<MediaAnalysis> {
    const { adapter, normalizedUrl } = this.registry.detect(url);
    const now = new Date();
    if (!opts.refresh) {
      const cached = await this.repo.findFreshMedia(normalizedUrl, now);
      if (cached) return this.toAnalysis(cached);
    }

    const result = await this.registry.analyze(normalizedUrl, {
      http: this.http,
      auth: this.cfg.auth,
      limits: this.cfg.limits,
      signal: AbortSignal.timeout(ANALYZE_TIMEOUT_MS),
    });

    // Analysis expires with the earliest signed source link (e.g. Vimeo), capped by ANALYSIS_TTL.
    const linkExpiry = result.formats
      .map((f) => (f.expiresAt ? Date.parse(f.expiresAt) : NaN))
      .filter((t) => Number.isFinite(t))
      .reduce((min, t) => Math.min(min, t), Infinity);
    const expiresAt = new Date(Math.min(now.getTime() + this.cfg.analysisTtlMs, linkExpiry - 60_000));

    const m = result.resolved.metadata;
    const record: MediaRecord = {
      id: randomUUID(),
      platform: m.platform,
      sourceUrl: normalizedUrl,
      externalId: m.externalId,
      title: m.title,
      thumbnail: m.thumbnailUrl,
      duration: m.durationSeconds,
      creator: m.creator,
      metadata: m,
      analysis: {
        capability: adapter.getDownloadCapability(this.cfg.auth),
        limitations: adapter.getPlatformLimitations(),
        notes: result.notes,
        formats: result.formats,
      },
      createdAt: now,
      expiresAt,
    };
    await this.repo.createMedia(record);
    return this.toAnalysis(record);
  }

  async get(mediaId: string): Promise<MediaAnalysis> {
    const m = await this.repo.getMedia(mediaId);
    if (!m || m.expiresAt <= new Date()) {
      throw new NotFoundException({ message: 'This analysis has expired. Analyze the link again.', code: 'ANALYSIS_EXPIRED' });
    }
    return this.toAnalysis(m);
  }

  private toAnalysis(m: MediaRecord): MediaAnalysis {
    return {
      mediaId: m.id,
      metadata: m.metadata,
      capability: m.analysis.capability,
      limitations: m.analysis.limitations,
      notes: m.analysis.notes,
      formats: m.analysis.formats.map((f) => toPublicFormat(f) as MediaFormat),
      analyzedAt: m.createdAt.toISOString(),
      expiresAt: m.expiresAt.toISOString(),
    };
  }
}
