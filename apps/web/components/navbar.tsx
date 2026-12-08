'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Download, Menu, Monitor, Moon, Sun, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ACTIVE_JOB_STATUSES } from '@mediaflow/shared';
import { useDownloads } from '@/lib/downloads';
import { useSettings, type ThemePref } from '@/lib/settings';
import { cn } from './ui';

const LINKS = [
  { href: '/', label: 'Home' },
  { href: '/downloads', label: 'Downloads' },
  { href: '/settings', label: 'Settings' },
  { href: '/about', label: 'About & FAQ' },
];

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight" aria-label="MediaFlow home">
      <span className="grid size-7 place-items-center rounded-lg bg-accent text-accent-fg shadow-[0_6px_20px_-6px_var(--glow)]">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 17c3 0 4-10 8-10s5 10 8 10" />
          <path d="M12 3v4" />
        </svg>
      </span>
      <span className="text-[15px]">MediaFlow</span>
    </Link>
  );
}

export function ThemeToggle() {
  const { settings, update } = useSettings();
  const order: ThemePref[] = ['system', 'light', 'dark'];
  const next = order[(order.indexOf(settings.theme) + 1) % order.length];
  const Icon = settings.theme === 'light' ? Sun : settings.theme === 'dark' ? Moon : Monitor;
  return (
    <button
      onClick={() => update({ theme: next })}
      className="grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg"
      aria-label={`Theme: ${settings.theme}. Switch to ${next}`}
      title={`Theme: ${settings.theme}`}
    >
      <Icon className="size-[18px]" />
    </button>
  );
}

export function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { jobs } = useDownloads();
  const active = jobs.filter((j) => (ACTIVE_JOB_STATUSES as string[]).includes(j.status)).length;

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={cn('sticky top-0 z-40 border-b transition-colors', scrolled || open ? 'glass border-line' : 'border-transparent')}>
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6" aria-label="Main">
        <Logo />
        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                'relative rounded-lg px-3 py-1.5 text-sm transition',
                pathname === l.href ? 'text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {pathname === l.href && <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-lg bg-surface-2" transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }} />}
              {l.label}
              {l.href === '/downloads' && active > 0 && (
                <span className="ml-1.5 inline-grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-fg">{active}</span>
              )}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Link href="/downloads" className="relative grid size-9 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg md:hidden" aria-label="Downloads">
            <Download className="size-[18px]" />
            {active > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent" />}
          </Link>
          <button className="grid size-9 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-fg md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
            {open ? <X className="size-[18px]" /> : <Menu className="size-[18px]" />}
          </button>
        </div>
      </nav>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-line md:hidden">
            <div className="flex flex-col p-2">
              {LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={cn('rounded-lg px-3 py-2.5 text-sm', pathname === l.href ? 'bg-surface-2 text-fg' : 'text-muted')}>
                  {l.label}
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
