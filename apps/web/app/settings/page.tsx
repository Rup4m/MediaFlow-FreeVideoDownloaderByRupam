'use client';

import { buildFileName } from '@mediaflow/shared';
import { Check, Monitor, Moon, RotateCcw, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { PlatformGrid } from '@/components/platform-grid';
import { Alert, Button, Card, cn } from '@/components/ui';
import { api } from '@/lib/api';
import { useDownloads } from '@/lib/downloads';
import { useSettings, type Settings } from '@/lib/settings';

export default function SettingsPage() {
  const { settings, update, reset } = useSettings();
  const { supportsSaveDialog } = useDownloads();
  const [cleared, setCleared] = useState<string>();

  const example = buildFileName({ style: settings.fileNameStyle, title: 'Popeye for President', platformName: 'Internet Archive', quality: '480p', ext: 'mp4' });

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>
        <p className="mt-1.5 text-sm text-muted">Saved in this browser only.</p>
      </header>

      <div className="space-y-6">
        <Group title="Appearance">
          <Row label="Theme">
            <Segmented
              value={settings.theme}
              onChange={(theme) => update({ theme })}
              options={[
                { value: 'system', label: 'System', icon: <Monitor className="size-3.5" /> },
                { value: 'light', label: 'Light', icon: <Sun className="size-3.5" /> },
                { value: 'dark', label: 'Dark', icon: <Moon className="size-3.5" /> },
              ]}
            />
          </Row>
        </Group>

        <Group title="Download defaults" description="Used to highlight your default option. Only formats the source really offers are ever shown.">
          <Row label="Default tab">
            <Segmented value={settings.defaultKind} onChange={(defaultKind) => update({ defaultKind })} options={[{ value: 'video', label: 'Video' }, { value: 'audio', label: 'Audio' }]} />
          </Row>
          <Row label="Video quality" hint="Closest available at or below this">
            <Select<Settings['videoQuality']>
              value={settings.videoQuality}
              onChange={(videoQuality) => update({ videoQuality })}
              options={[
                ['highest', 'Highest available'],
                ['2160', '2160p 4K'],
                ['1440', '1440p 2K'],
                ['1080', '1080p Full HD'],
                ['720', '720p HD'],
                ['480', '480p'],
                ['360', '360p'],
                ['smallest', 'Smallest file'],
              ]}
            />
          </Row>
          <Row label="Prefer MP4" hint="Pick MP4 when it exists or can be produced">
            <Toggle checked={settings.preferMp4} onChange={(preferMp4) => update({ preferMp4 })} />
          </Row>
          <Row label="Audio format">
            <Select<Settings['audio']>
              value={settings.audio}
              onChange={(audio) => update({ audio })}
              options={[
                ['original', 'Original audio'],
                ['mp3-320', 'MP3 320 kbps'],
                ['mp3-256', 'MP3 256 kbps'],
                ['mp3-192', 'MP3 192 kbps'],
                ['mp3-128', 'MP3 128 kbps'],
              ]}
            />
          </Row>
          <Row label="File names" hint={<span className="font-mono break-all">{example}</span>}>
            <Select<Settings['fileNameStyle']>
              value={settings.fileNameStyle}
              onChange={(fileNameStyle) => update({ fileNameStyle })}
              options={[
                ['title', 'Title'],
                ['title-quality', 'Title – Quality'],
                ['platform-title-quality', 'Platform – Title – Quality'],
              ]}
            />
          </Row>
        </Group>

        <Group title="Saving files">
          <Row label="Start download automatically" hint="When processing finishes, hand the file to the browser">
            <Toggle checked={settings.autoDeliver} onChange={(autoDeliver) => update({ autoDeliver })} />
          </Row>
          <Row
            label="Save method"
            hint={supportsSaveDialog ? 'Your browser supports choosing a save location.' : 'Your browser saves to its default download folder.'}
          >
            <Select<Settings['delivery']>
              value={settings.delivery}
              onChange={(delivery) => update({ delivery })}
              options={[
                ['auto', supportsSaveDialog ? 'Ask where to save (on click)' : 'Automatic'],
                ['browser', 'Browser download manager'],
              ]}
            />
          </Row>
          <p className="px-1 text-xs text-muted">
            Browsers can’t write silently to arbitrary folders. “Ask where to save” uses the File System Access API when you click Save; automatic downloads go to your
            browser’s download folder.
          </p>
        </Group>

        <Group title="History & privacy">
          <Row label="Download history" hint="Stored on the server under an anonymous ID from this browser; expires automatically">
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                if (!confirm('Clear your download history?')) return;
                const r = await api.clearHistory().catch(() => null);
                setCleared(r ? `Removed ${r.deleted} entr${r.deleted === 1 ? 'y' : 'ies'}.` : 'Could not clear history.');
              }}
            >
              <Trash2 className="size-3.5" /> Clear history
            </Button>
          </Row>
          {cleared && <p className="px-1 text-xs text-success">{cleared}</p>}
          <Alert icon={<ShieldCheck className="size-4" />} title="What MediaFlow stores">
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>A random anonymous ID in your browser — no account, email or name.</li>
              <li>Download history (title, format, date) linked to that ID, deleted after the retention period.</li>
              <li>Media files only while processing; deleted after delivery or expiry (≈30 min).</li>
              <li>No cookies, no analytics, no third-party trackers.</li>
            </ul>
          </Alert>
        </Group>

        <Group title="Supported platforms" description="Live from this server.">
          <PlatformGrid />
        </Group>

        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw className="size-3.5" /> Reset settings
          </Button>
        </div>
      </div>
    </div>
  );
}

function Group({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-medium">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      <Card className="mt-3 divide-y divide-line [&>*]:px-4 [&>*]:py-3.5">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string; icon?: ReactNode }> }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn('flex items-center gap-1.5 rounded-md px-3 py-1 text-[13px] transition', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
          aria-pressed={value === o.value}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Select<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string]> }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="h-9 w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] outline-none focus:border-accent sm:w-56"
    >
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-6 w-10 items-center rounded-full border transition', checked ? 'border-accent bg-accent' : 'border-line bg-surface-2')}
    >
      <span className={cn('grid size-4.5 place-items-center rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-[3px]')}>
        {checked && <Check className="size-3 text-accent" />}
      </span>
    </button>
  );
}
