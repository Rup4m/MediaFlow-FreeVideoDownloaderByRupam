# MediaFlow REST API

Base path: `/api`. Interactive Swagger docs: `GET /api/docs`.

Errors always look like:
```json
{ "statusCode": 422, "error": "UNPROCESSABLE_ENTITY", "message": "Human-readable, safe to show", "code": "UNSUPPORTED_URL" }
```

**Sessions.** Download and history routes require an `x-mediaflow-session` header: a random string the client generates and stores, 16–64 characters from `[A-Za-z0-9_-]`. The SSE route takes it as `?session=` instead. Sessions are anonymous and scope jobs and history; they are not authentication.

**Rate limits** (per IP): 120 requests/min overall, 20 requests/min for `analyze`, and 10 requests/min for creating or retrying downloads. A session can have at most `MAX_ACTIVE_JOBS_PER_SESSION` active jobs.

## Media

### `POST /media/detect`
Local-only platform detection; makes no outbound requests.
```json
// → { "url": "youtu.be/dQw4w9WgXcQ" }
{ "supportedUrl": true, "normalizedUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "platform": { "id": "youtube", "name": "YouTube", "capability": { "status": "metadata-only", "metadata": true, "video": false, "audio": false, "summary": "…" } } }
```

### `POST /media/analyze`
Body: `{ "url": string, "refresh"?: boolean }`. Fetches real metadata and formats, then stores the analysis (it expires after `ANALYSIS_TTL_MINUTES`, or earlier if signed source links expire). Responses for the same normalized URL are cached until expiry unless `refresh` is true.

Returns a `MediaAnalysis`:
```jsonc
{
  "mediaId": "uuid",
  "metadata": { "platform": "wikimedia-commons", "title": "…", "creator": "…", "thumbnailUrl": "…", "durationSeconds": 634.5, "license": "CC BY 3.0", "sourceUrl": "…" },
  "capability": { "status": "supported", … },
  "limitations": ["…"],
  "notes": ["…"],
  "formats": [
    { "id": "t-240p-vp9-webm", "kind": "video", "label": "240p", "ext": "webm", "mimeType": "video/webm",
      "width": 426, "height": 240, "videoCodec": "VP9", "audioCodec": "Opus", "sizeBytes": 30448117, "sizeIsEstimate": false,
      "processing": "none", "isOriginal": false, "availability": "available", "notes": ["Official Commons transcode"] },
    { "id": "mp3-128", "kind": "audio", "label": "MP3 128 kbps", "ext": "mp3", "processing": "convert-audio", "sizeIsEstimate": true, … }
  ],
  "analyzedAt": "…", "expiresAt": "…"
}
```
`processing` is one of `none | remux | merge | transcode | extract-audio | convert-audio`. Formats with `availability: "unavailable"` include an `unavailableReason`, such as exceeding a server limit.

Common error codes: `INVALID_URL` (400), `UNSUPPORTED_URL`, `NOT_CONFIGURED`, `NOT_PERMITTED`, `NO_MEDIA` (422), `NOT_FOUND` (404), `PRIVATE_OR_RESTRICTED` (403), `UPSTREAM_ERROR` (502/503/504).

### `GET /media/:mediaId` · `GET /media/:mediaId/formats`
Return a stored analysis. An expired analysis returns 404 with `ANALYSIS_EXPIRED`.

## Downloads

### `POST /downloads/video` · `POST /downloads/audio`
Body: `{ "mediaId": uuid, "formatId": string, "fileNameStyle"?: "title" | "title-quality" | "platform-title-quality" }`. Returns a `DownloadJobDto` with `status: "queued"`.
Errors: `FORMAT_NOT_FOUND` (404), `WRONG_KIND` (400), `FORMAT_UNAVAILABLE` (409), `TOO_MANY_ACTIVE` (429).

### `GET /downloads/:jobId/status`
Returns the current `DownloadJobDto`:
```jsonc
{ "id": "…", "status": "retrieving", "progress": 0.42, "bytesDownloaded": 12800000, "bytesTotal": 30448117,
  "formatLabel": "MP3 128 kbps", "ext": "mp3", "fileName": null, "downloadUrl": null, … }
```
`status` moves through `queued → retrieving → (processing_video | extracting_audio | merging) → preparing → ready → delivered`, or ends in `failed`, `cancelled` or `expired`. `progress` is a number from 0 to 1 for the **current** stage, or `null` when the stage has no measurable progress.

### `GET /downloads/:jobId/events?session=…` (Server-Sent Events)
Emits a `job` event whenever the job changes and completes once the job is `ready` or terminal. A `ping` event is sent every 15 seconds.

### `GET /downloads/:jobId/file?exp=…&sig=…`
Takes the signed URL from `downloadUrl`, which is valid for `DOWNLOAD_TOKEN_TTL_MINUTES`. It streams the file with the correct `Content-Type`, `Content-Length` and `Content-Disposition: attachment`. Once every byte is sent, the job becomes `delivered`, a history entry is written, and the file is deleted after `DELIVERY_GRACE_SECONDS`.

### `DELETE /downloads/:jobId`
Cancels an active job (aborting the transfer or FFmpeg and deleting temp files) or discards a ready file.

### `POST /downloads/:jobId/retry`
Creates a new job with the same media and format. It works for `failed`, `cancelled`, `expired` and `delivered` jobs.

### `GET /downloads`
Returns the session's 50 most recent jobs.

### History
- `GET /downloads/history`: returns up to 200 entries for the session.
- `DELETE /downloads/history/:id`: deletes one entry.
- `DELETE /downloads/history`: clears the session's history.

## Other
- `GET /platforms`: returns every adapter with its live `capability` and `limitations` on this server.
- `GET /health`: returns `{ status, uptimeSeconds, database: { kind, ok }, queue: { mode, running, waiting }, ffmpeg, limits }`.
