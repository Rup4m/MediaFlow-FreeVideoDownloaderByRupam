'use client';

import { motion } from 'framer-motion';
import { AudioLines, ClipboardPaste, Download, Gauge, Layers, ScanSearch, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Faq } from '@/components/faq';
import { PlatformGrid } from '@/components/platform-grid';
import { ButtonLink, SectionHeading } from '@/components/ui';
import { UrlForm } from '@/components/url-form';

const FEATURES = [
  { icon: ScanSearch, title: 'Real format detection', body: 'Resolutions, codecs and sizes come straight from the source API — nothing hardcoded, nothing invented.' },
  { icon: Layers, title: 'Smart processing', body: 'Stream-copy when possible, re-encode only when you ask for MP4 from another codec. Never upscaled.' },
  { icon: AudioLines, title: 'Honest audio', body: 'Extract the original track losslessly, or convert to MP3 at bitrates that don’t exceed the source.' },
  { icon: Gauge, title: 'Live progress', body: 'Every percentage is measured: bytes received and FFmpeg’s own timeline. No fake progress bars.' },
  { icon: ShieldCheck, title: 'Authorized only', body: 'No DRM bypass, no private content, no cookie tricks. Unsupported platforms say so plainly.' },
  { icon: Trash2, title: 'Nothing kept', body: 'Files are temporary and deleted after delivery. No account required, history is yours to clear.' },
];

const STEPS = [
  { icon: ClipboardPaste, title: 'Paste a link', body: 'From Internet Archive, Wikimedia Commons, Vimeo or another supported source.' },
  { icon: Sparkles, title: 'Pick a real format', body: 'See only the qualities the source genuinely offers, with exact sizes and codecs.' },
  { icon: Download, title: 'Save to your device', body: 'We process it on the server and your browser downloads the file directly.' },
];

const fadeUp = { initial: { opacity: 0, y: 16 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.45 } };

function HeroForm() {
  const params = useSearchParams();
  return <UrlForm initialUrl={params.get('url') ?? ''} />;
}

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="hero-backdrop pointer-events-none absolute inset-0 -z-10" aria-hidden />
        <div className="mx-auto max-w-3xl px-4 pt-16 pb-12 text-center sm:px-6 sm:pt-24">
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-xs text-muted">
              <span className="size-1.5 rounded-full bg-success" /> Authorized sources · No sign-up
            </span>
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.05 }}
            className="mt-6 text-4xl font-semibold tracking-[-0.035em] text-balance sm:text-6xl"
          >
            Download Your Media.{' '}
            <span className="bg-gradient-to-r from-accent to-fuchsia-400 bg-clip-text text-transparent">Your Way.</span>
          </motion.h1>
          <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }} className="mx-auto mt-5 max-w-xl text-[17px] leading-relaxed text-pretty text-muted">
            One simple place to access authorized media in the formats and quality available from its original source.
          </motion.p>
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.15 }} className="mt-9">
            <Suspense fallback={<UrlForm />}>
              <HeroForm />
            </Suspense>
          </motion.div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" id="platforms">
        <SectionHeading eyebrow="Platforms" title="What works, and what doesn’t">
          Live capabilities from this server. We only list downloads where the platform permits them.
        </SectionHeading>
        <PlatformGrid compact />
        <div className="mt-6 text-center">
          <ButtonLink href="/about#platforms" variant="ghost" size="sm">
            Platform details and limitations →
          </ButtonLink>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <SectionHeading eyebrow="Features" title="Built to be accurate, not flashy" />
        <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <motion.div key={f.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.04 }} className="bg-surface p-6">
              <f.icon className="size-5 text-accent" />
              <h3 className="mt-4 text-[15px] font-medium">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <SectionHeading eyebrow="How it works" title="Three steps, no surprises" />
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <motion.li key={s.title} {...fadeUp} transition={{ ...fadeUp.transition, delay: i * 0.06 }} className="relative rounded-2xl border border-line bg-surface p-6">
              <span className="font-mono text-xs text-muted">0{i + 1}</span>
              <div className="mt-3 grid size-10 place-items-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
                <s.icon className="size-5" />
              </div>
              <h3 className="mt-4 text-[15px] font-medium">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.body}</p>
            </motion.li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-6" id="faq">
        <SectionHeading eyebrow="FAQ" title="Questions, answered honestly" />
        <Faq />
      </section>
    </>
  );
}
