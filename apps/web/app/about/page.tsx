'use client';

import { Ban, FileCheck2, Lock, Scale, ShieldCheck, Trash2 } from 'lucide-react';
import { Faq } from '@/components/faq';
import { STATUS_LABEL, usePlatforms } from '@/components/platform-grid';
import { PlatformMark } from '@/components/platform-mark';
import { Badge, Card, Skeleton } from '@/components/ui';

export default function AboutPage() {
  const { platforms, error } = usePlatforms();

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-12 max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">About MediaFlow</h1>
        <p className="mt-4 text-[17px] leading-relaxed text-muted">
          MediaFlow is a media downloader built around one rule: only offer what the source genuinely provides and permits. Resolutions, codecs and sizes come from
          each platform’s own API, conversions are labelled, and platforms that don’t allow third-party downloads are clearly marked instead of worked around.
        </p>
      </header>

      <section id="platforms" className="mb-16 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">Supported platforms</h2>
        <p className="mt-1.5 text-sm text-muted">Live status from this server, including per-platform limitations.</p>
        <div className="mt-6 space-y-3">
          {error && <p className="text-sm text-danger">Could not load platforms: {error}</p>}
          {!platforms && !error && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          {platforms?.map((p) => (
            <Card key={p.id} className="p-5">
              <div className="flex flex-wrap items-center gap-3">
                <PlatformMark id={p.id} />
                <h3 className="font-medium">{p.name}</h3>
                <Badge tone={STATUS_LABEL[p.capability.status].tone}>{STATUS_LABEL[p.capability.status].label}</Badge>
                <span className="text-xs text-muted">
                  {[p.capability.metadata && 'metadata', p.capability.video && 'video', p.capability.audio && 'audio'].filter(Boolean).join(' · ') || 'no access'}
                </span>
              </div>
              <p className="mt-3 text-sm text-muted">{p.capability.summary}</p>
              {p.limitations.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">
                  {p.limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      </section>

      <section id="limitations" className="mb-16 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">Limitations</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Info icon={<Ban />} title="No DRM or paywall bypass">Protected, paid, private or login-only media is never accessed.</Info>
          <Info icon={<FileCheck2 />} title="Server limits">
            Free hosting has CPU, disk and time limits. Very large files and long conversions may be unavailable; the reason is shown on each format.
          </Info>
          <Info icon={<Scale />} title="No fake quality">Videos are never upscaled and MP3 bitrates are capped at the source’s own audio quality.</Info>
          <Info icon={<Lock />} title="Expiring links">Analyses and finished files expire. Re-analyze a link if a download has expired.</Info>
        </div>
      </section>

      <section id="privacy" className="mb-16 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">Privacy</h2>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Info icon={<ShieldCheck />} title="No accounts, no tracking">
            Your browser holds a random anonymous ID that scopes your history. No cookies, analytics or third-party trackers.
          </Info>
          <Info icon={<Trash2 />} title="Temporary files only">
            Media is stored only while being processed, then deleted after your browser receives it or when it expires.
          </Info>
        </div>
      </section>

      <section id="authorized-use" className="mb-16 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">Authorized use</h2>
        <Card className="mt-6 p-5 text-sm leading-relaxed text-muted">
          <p>
            Only download media you have the right to download: public-domain works, content under a license that permits it (always follow attribution
            requirements), your own uploads, or files the owner has made available for download. MediaFlow uses official APIs and public endpoints that
            platforms provide for third-party access, and respects their terms. If a platform does not permit downloads, MediaFlow says so.
          </p>
        </Card>
      </section>

      <section id="faq" className="scroll-mt-24">
        <h2 className="mb-6 text-xl font-semibold tracking-tight">FAQ</h2>
        <Faq />
      </section>
    </div>
  );
}

function Info({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="text-accent [&>svg]:size-5">{icon}</div>
      <h3 className="mt-3 text-[15px] font-medium">{title}</h3>
      <p className="mt-1 text-sm text-muted">{children}</p>
    </Card>
  );
}
