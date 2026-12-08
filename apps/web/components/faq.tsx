'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from './ui';

export const FAQ_ITEMS: Array<{ q: string; a: ReactNode }> = [
  {
    q: 'Why can’t I download YouTube, TikTok or Instagram videos?',
    a: 'Those platforms’ terms don’t allow third-party apps to download content, and they offer no download API. MediaFlow shows a metadata preview for those links and explains the limitation instead of working around it. Use the platform’s own offline or download features where available.',
  },
  {
    q: 'Which sources fully work today?',
    a: 'Internet Archive and Wikimedia Commons (public-domain and freely licensed media) work out of the box. Vimeo works when the server operator configures an API token and the video owner allows downloads. Direct links to public media files can be enabled by the operator.',
  },
  {
    q: 'Are the listed qualities real?',
    a: 'Yes. Every resolution and file comes from the platform’s own API, and transcodes are checked to exist before they’re listed. Sizes marked “~” are estimates (bitrate × duration); everything else is reported by the source.',
  },
  {
    q: 'Will MP3 320 kbps sound better than the original?',
    a: 'No. Converting can never add quality that isn’t in the source. MediaFlow only offers bitrates up to the source’s own audio quality when that is known, and labels conversions clearly.',
  },
  {
    q: 'Do you store my files?',
    a: 'Only temporarily, while processing. Finished files are deleted shortly after your browser receives them, or automatically when they expire (30 minutes by default). Nothing is kept permanently.',
  },
  {
    q: 'Do I need an account?',
    a: 'No. Your browser keeps a random anonymous ID so you can see your own download history. There is no sign-up, and history can be cleared at any time in Settings.',
  },
  {
    q: 'Why is the first request slow sometimes?',
    a: 'On free hosting, the server sleeps when idle and takes a little while to wake up. After that, requests are fast.',
  },
];

export function Faq({ items = FAQ_ITEMS }: { items?: typeof FAQ_ITEMS }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {items.map((item, i) => (
        <div key={item.q}>
          <button
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[15px] font-medium transition hover:text-accent"
            onClick={() => setOpen(open === i ? null : i)}
            aria-expanded={open === i}
          >
            {item.q}
            <ChevronDown className={cn('size-4 shrink-0 text-muted transition-transform', open === i && 'rotate-180')} />
          </button>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                <p className="px-5 pb-5 text-sm leading-relaxed text-muted">{item.a}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}
