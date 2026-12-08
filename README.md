# MediaFlow — Universal Media Downloader

Paste a media link, see the formats its source **genuinely** offers, and download video or audio to your device. MediaFlow only uses official APIs and public endpoints that platforms permit third-party apps to use. It never bypasses DRM, paywalls, logins or private-account protections. When a platform doesn't allow downloads, it says so.

**Stack:** Next.js 15 (App Router) · Tailwind CSS 4 · Framer Motion · NestJS 11 · Prisma 6 / PostgreSQL · FFmpeg (bundled) · optional BullMQ/Redis worker · pnpm monorepo

---

## Platform support (honest status)

| Platform | Metadata | Downloads | How |
|---|---|---|---|
| **Internet Archive** | ✅ | ✅ video + audio | Public Metadata API; lending-library/dark/private files excluded |
| **Wikimedia Commons** | ✅ | ✅ video + audio | MediaWiki API (`videoinfo`), official transcodes verified with HEAD |
| **Vimeo** | ✅ (oEmbed) | ⚙️ with `VIMEO_ACCESS_TOKEN` | Only download links the official API returns for that account |
| **Direct media files** | ✅ | ⚙️ with `ENABLE_DIRECT_MEDIA=true` | Public `https://…/file.mp4` with SSRF protection and MIME checks |
| YouTube | ✅ (oEmbed) | ❌ | Terms of Service forbid third-party downloading; no download API |
| TikTok | ✅ (oEmbed) | ❌ | Terms don't permit third-party downloads |
| X (Twitter) | ✅ (oEmbed) | ❌ | Developer terms don't grant download rights |
| Reddit | ✅ (oEmbed) | ❌ | Data API terms don't grant download rights |
| Dailymotion | ✅ (Data API) | ❌ | No third-party download API |
| Instagram / Facebook | ⚙️ with `META_OEMBED_TOKEN` | ❌ | Meta terms forbid downloads; oEmbed needs an app token |
| Twitch | ⚙️ with Twitch credentials | ❌ | Helix API has no download endpoint |
| Pinterest | ❌ | ❌ | Recognized only; no permitted public API |

"Metadata" means the title, creator, thumbnail and duration that the platform exposes publicly. The live status of each platform on a given server is at `GET /api/platforms` and on the **About** page.

## What's real

- **Formats** come from the platform response: IA file lists, Commons derivatives (checked with HEAD; missing transcodes are dropped), and Vimeo `download[]`. Resolutions, codecs and sizes are never hardcoded. A size marked `~` is an estimate (bitrate × duration).
- **Derived options** are explicit:
  - MP4 at the **same** resolution: stream copy when the codecs allow it, otherwise labelled *Re-encoded*.
  - The original audio track extracted losslessly.
  - MP3 at bitrates **≤ the source's audio bitrate**.
- **Progress** is measured, never simulated: bytes received from the source, then FFmpeg's own `out_time` against the probed duration. Stages with no measurable progress show an indeterminate bar.
- **Every output is verified** with ffprobe before it is offered, so a "video" must contain a video stream and an "MP3" must decode as MP3.
- **Delivery** is reported honestly. *Saved* appears only when the File System Access API confirms the write. Otherwise the file is *handed to your browser*. The server marks a job *delivered* only after every byte has been sent.

## Quick start (no database, no Redis)

Requires Node ≥ 20.11 and pnpm (`corepack enable`).

```bash
pnpm install          # also downloads FFmpeg/ffprobe binaries for your OS
pnpm build:packages   # shared, adapters, database (prisma generate), processing
pnpm dev:api          # http://localhost:4000/api  · docs at /api/docs
pnpm dev:web          # http://localhost:3000
```

With no `DATABASE_URL`, the API uses **in-memory storage** and the **inline queue**: zero setup, single process, and all data is lost on restart. Try these links:

- `https://archive.org/details/Popeye_forPresident`
- `https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm`

The web app reads `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`); see `apps/web/.env.example`. API settings are documented in [`.env.example`](.env.example). For local overrides, copy that file to `apps/api/.env` and load it however you prefer, or export the variables in your shell.

### With PostgreSQL

```bash
export DATABASE_URL=postgresql://user:pass@localhost:5432/mediaflow
pnpm db:push          # creates tables from packages/database/prisma/schema.prisma
pnpm dev:api
```

### Full stack in Docker (Postgres + Redis + API + worker)

```bash
docker compose up --build
pnpm dev:web
```

## Tests

```bash
pnpm test                          # unit tests: URL validation, SSRF guards, adapters (fixtures), format derivation,
                                   # FFmpeg pipelines on generated media, job runner (MIME checks, no-audio, cancel + cleanup)
pnpm test:live                     # hits real APIs: Internet Archive, Commons, YouTube/Vimeo/X/TikTok oEmbed
pnpm e2e http://localhost:4000     # against a running API: analyze → job → SSE → download → ffprobe verify
```

## Project structure

```
apps/
  web/       Next.js frontend (home, /media/[id], /downloads, /settings, /about)
  api/       NestJS REST API (media, downloads + SSE, platforms, health, cleanup)
  worker/    BullMQ consumer (optional; same JobRunner as the inline queue)
packages/
  shared/             Types and utilities shared by all apps (formats, jobs, file names)
  platform-adapters/  PlatformAdapter interface, one adapter per platform, SSRF-safe HTTP client
  processing/         FFmpeg/ffprobe wrappers, source retrieval, JobRunner
  database/           Prisma schema, PrismaRepository + MemoryRepository
  config/             Shared tsconfig
docs/                 API.md, ARCHITECTURE.md (incl. how to add a platform)
```

## Security

- **SSRF protection.** A per-platform host allowlist is checked on every redirect hop. DNS results are validated *at connect time*, which blocks private, loopback, link-local, CGNAT and metadata IPs as well as DNS rebinding. Only https on ports 80/443 is allowed, URLs with embedded credentials are rejected, and FFmpeg only ever reads local temp files, never remote URLs.
- **Request limits.** Timeouts, byte caps (from Content-Length *and* while streaming) and MIME verification apply to every request.
- **Abuse limits.** Rate limits per IP (global, analyze, download), active-job limits per session, and caps on FFmpeg threads, wall-clock time and transcode height and duration.
- **Delivery.** Downloads use short-lived HMAC-signed URLs. File names are sanitized and use an RFC 6266 `Content-Disposition`, and the server only serves paths inside its temp directory.
- **Cleanup.** Temp files are deleted after delivery (with a grace period), on expiry, on failure or cancellation, and orphaned files are swept periodically.
- **No secrets in the browser.** Provider credentials stay server-side.

## Limitations

See [DEPLOYMENT.md](DEPLOYMENT.md#free-tier-realities). In short, free tiers sleep, have little CPU and disk, and can't run long 4K transcodes, so the default limits are conservative. Downloads are never unlimited.

## License & responsibility

Only download content you have the right to download. Commons and many IA items require attribution, and the license is shown on the results page.
