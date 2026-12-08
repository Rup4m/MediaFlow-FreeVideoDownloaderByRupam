'use client';

import type { FileNameStyle, FormatKind } from '@mediaflow/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type VideoQualityPref = 'highest' | '2160' | '1440' | '1080' | '720' | '480' | '360' | 'smallest';
export type AudioPref = 'original' | 'mp3-320' | 'mp3-256' | 'mp3-192' | 'mp3-128';
export type DeliveryPref = 'auto' | 'save-dialog' | 'browser';

export interface Settings {
  theme: ThemePref;
  defaultKind: FormatKind;
  videoQuality: VideoQualityPref;
  preferMp4: boolean;
  audio: AudioPref;
  fileNameStyle: FileNameStyle;
  /** Start the browser download automatically when processing finishes. */
  autoDeliver: boolean;
  delivery: DeliveryPref;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  defaultKind: 'video',
  videoQuality: '1080',
  preferMp4: true,
  audio: 'mp3-192',
  fileNameStyle: 'title-quality',
  autoDeliver: true,
  delivery: 'auto',
};

const KEY = 'mf.settings';
export const THEME_KEY = 'mf.theme';

interface Ctx {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  reset: () => void;
  resolvedTheme: 'light' | 'dark';
}

const SettingsContext = createContext<Ctx | null>(null);

function applyTheme(pref: ThemePref): 'light' | 'dark' {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  return dark ? 'dark' : 'light';
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [resolvedTheme, setResolved] = useState<'light' | 'dark'>('dark');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
    } catch {
      /* storage blocked: defaults */
    }
  }, []);

  useEffect(() => {
    setResolved(applyTheme(settings.theme));
    try {
      localStorage.setItem(THEME_KEY, settings.theme);
    } catch {}
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolved(applyTheme('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.theme]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const reset = useCallback(() => update(DEFAULT_SETTINGS), [update]);

  const value = useMemo(() => ({ settings, update, reset, resolvedTheme }), [settings, update, reset, resolvedTheme]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}

/** Inline script that sets the theme class before first paint (no flash). */
export const themeInitScript = `(function(){try{var p=localStorage.getItem('${THEME_KEY}')||'system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){document.documentElement.classList.add('dark');}})();`;
