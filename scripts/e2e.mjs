#!/usr/bin/env node
/**
 * End-to-end check against a running API (real network, real FFmpeg):
 *   analyze → create job → follow SSE progress → download file → verify with ffprobe
 *
 * Usage: node scripts/e2e.mjs [apiBase] [url] [formatId...]
 *   node scripts/e2e.mjs http://localhost:4000 https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm mp3-128 t-240p-vp9-webm
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ffprobe = process.env.FFPROBE_PATH || require(require.resolve('ffprobe-static', { paths: ['packages/processing'] })).path;

const [api = 'http://localhost:4000', url = 'https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm', ...formatIds] = process.argv.slice(2);
const formats = formatIds.length ? formatIds : ['mp3-128', 't-240p-vp9-webm'];
const session = randomBytes(16).toString('hex');
const headers = { 'content-type': 'application/json', 'x-mediaflow-session': session };
const out = mkdtempSync(path.join(os.tmpdir(), 'mediaflow-e2e-'));

async function json(res) {
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${body.message}`);
  return body;
}

function followSse(jobId) {
  // Minimal SSE reader over fetch (Node has no EventSource).
  return new Promise(async (resolve, reject) => {
    const res = await fetch(`${api}/api/downloads/${jobId}/events?session=${session}`);
    if (!res.ok) return reject(new Error(`SSE ${res.status}`));
    const reader = res.body.getReader();
    let buf = '';
    let last;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return resolve(last);
      buf += Buffer.from(value).toString();
      const events = buf.split('\n\n');
      buf = events.pop();
      for (const ev of events) {
        const data = ev.split('\n').find((l) => l.startsWith('data: '));
        if (!data || !ev.includes('event: job')) continue;
        last = JSON.parse(data.slice(6));
        const pct = last.progress == null ? '   ?' : `${Math.round(last.progress * 100)}%`.padStart(4);
        const bytes = last.bytesDownloaded ? ` ${(last.bytesDownloaded / 1e6).toFixed(1)}/${last.bytesTotal ? (last.bytesTotal / 1e6).toFixed(1) : '?'} MB` : '';
        process.stdout.write(`\r   ${last.statusLabel.padEnd(28)} ${pct}${bytes}        `);
      }
    }
  });
}

const analysis = await json(await fetch(`${api}/api/media/analyze`, { method: 'POST', headers, body: JSON.stringify({ url }) }));
console.log(`Analyzed: ${analysis.metadata.title} (${analysis.metadata.platformName}) — ${analysis.formats.length} formats`);

let failures = 0;
for (const formatId of formats) {
  const f = analysis.formats.find((x) => x.id === formatId);
  if (!f) {
    console.log(`✗ ${formatId}: not offered`);
    failures++;
    continue;
  }
  console.log(`→ ${f.label} [${f.ext}, ${f.processing}]`);
  const job = await json(await fetch(`${api}/api/downloads/${f.kind}`, { method: 'POST', headers, body: JSON.stringify({ mediaId: analysis.mediaId, formatId }) }));
  const final = await followSse(job.id);
  process.stdout.write('\n');
  if (final?.status !== 'ready') {
    console.log(`✗ ${formatId}: ${final?.status} ${final?.error ?? ''}`);
    failures++;
    continue;
  }
  const res = await fetch(api + final.downloadUrl);
  const cd = res.headers.get('content-disposition');
  const buf = Buffer.from(await res.arrayBuffer());
  const file = path.join(out, final.fileName);
  writeFileSync(file, buf);
  const probe = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]).toString());
  const streams = probe.streams.map((s) => `${s.codec_type}:${s.codec_name}${s.width ? ` ${s.width}x${s.height}` : ''}${s.bit_rate ? ` ${Math.round(s.bit_rate / 1000)}k` : ''}`);
  const ok = buf.length === final.fileSize && res.headers.get('content-type') === f.mimeType && cd?.includes(encodeURIComponent(final.fileName).slice(0, 10));
  console.log(`${ok ? '✓' : '✗'} ${final.fileName} — ${(buf.length / 1e6).toFixed(2)} MB, ${res.headers.get('content-type')}, ${Number(probe.format.duration).toFixed(1)}s, ${streams.join(', ')}`);
  if (!ok) failures++;
  // After delivery the job should be marked delivered and appear in history.
  await new Promise((r) => setTimeout(r, 300));
  const st = await json(await fetch(`${api}/api/downloads/${job.id}/status`, { headers }));
  console.log(`   job status after transfer: ${st.status}`);
}
const history = await json(await fetch(`${api}/api/downloads/history`, { headers }));
console.log(`History entries: ${history.length}`);
rmSync(out, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
