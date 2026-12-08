# Architecture

```
Browser (Next.js)                         API (NestJS)                               Sources
─────────────────                         ────────────                               ───────
URL form ── POST /media/detect ─────────► AdapterRegistry.detect (local)
         ── POST /media/analyze ────────► adapter.getMediaMetadata ──SafeHttpClient──► official API / oEmbed
                                          adapter.getAvailableFormats ──HEAD────────► (verify transcodes)
                                          deriveFormats (MP4 / original audio / MP3)
                                          Repository.createMedia (server-only source URLs)
Format row ─ POST /downloads/{kind} ────► Repository.createJob → JobQueue.enqueue
                                             │ inline: in-process FIFO (concurrency cap)
                                             │ bullmq: Redis → apps/worker
                                             ▼
                                          JobRunner.run
                                            retrieving   fetchSourceToFile ─────────► media bytes (allowlisted hosts)
                                            probe        ffprobe (local file)
                                            processing   ffmpeg (-progress pipe:1)
                                            preparing    ffprobe verify output
                                            ready        signed download URL
EventSource ◄─ GET /downloads/:id/events ─ polls Repository (works for both queues)
Save button ── GET /downloads/:id/file ──► stream file → delivered → history → delete after grace
```

## Key decisions

- **Adapters own truth.** Each platform module implements `PlatformAdapter` (`packages/platform-adapters/src/adapter.ts`). It declares the hosts it may contact (`fetchHosts`) and its real `DownloadCapability`. Metadata-only platforms return `[]` from `getAvailableFormats`.
- **Derivations are central.** `deriveFormats()` adds conversions under the same rules for every platform: never upscale, cap MP3 bitrate at the source, stream-copy when the codecs allow it, and apply server limits.
- **Source URLs never reach the browser.** `toPublicFormat()` strips `sources`. The client refers to formats by `formatId` only.
- **No remote input to FFmpeg.** Sources are downloaded through `SafeHttpClient` first, so the SSRF guards cover all network access.
- **Storage is an interface.** `Repository` has a Prisma implementation (Postgres) and a memory implementation (zero-setup dev).
- **Queue is an interface.** `JobQueue` has inline and BullMQ implementations. `JobRunner` is shared by both.

## Adding a platform

1. Create `packages/platform-adapters/src/adapters/<name>.adapter.ts` implementing `PlatformAdapter`:
   - `pageHosts`: the hosts that identify this platform's links.
   - `fetchHosts`: every host for API calls **and** media bytes, including CDN redirect targets.
   - `validateUrl()`: extract a stable id and return a normalized URL.
   - `getMediaMetadata()`: call the official API with `ctx.http`, and use `mapUpstreamError()` for failures.
   - `getAvailableFormats()`: return native files via `nativeVideo()` / `nativeAudio()`. Only set codecs and sizes the API actually reports.
   - `getDownloadCapability(auth)`: report the honest status, which may depend on configured credentials.
   - `getPlatformLimitations()`: user-facing caveats.
   - For metadata-only platforms, extend `MetadataOnlyAdapter` instead.
2. Add the id to `PlatformId` in `packages/shared/src/media.ts` and a mark to `apps/web/components/platform-mark.tsx`.
3. Register it in `createDefaultRegistry()` (`registry.ts`).
4. Add URL-validation and fixture tests in `src/__tests__/adapters.test.ts`, plus a live test in `platforms.live.test.ts`.

No changes to the API, processing or frontend code are needed.
