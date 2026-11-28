# Managed media

The React frontend uses Core's Rust media API and uploads binary content directly to the private Cloudflare R2 `core-media` bucket. PostgreSQL stores metadata and explicit entity references. Better Auth and the existing Rust authorization middleware remain authoritative.

## Uploads

`src/features/media/api.ts` implements authorization, an XMLHttpRequest PUT with real progress and no cookies, and backend finalization. `use-media-upload.ts` owns cancellation, retry, selection and ready media. The message composer supports multiple files, drag-and-drop, pending previews and attachment-only messages. It sends `attachment_ids` through the existing channel, conversation and thread message APIs. The backend supplies attachment metadata; clients cannot submit trusted object keys or URLs.

Upload stages are selected, authorizing, uploading, processing, ready, failed and cancelled. Only ready files can be sent. A failed transfer can be retried using the selected file. Pending uploads can be cancelled or removed. Uploads stop when their component or session is torn down.

`MediaAttachmentList` resolves protected access URLs through the session-scoped API (`MediaUrl`, `use-media-url.tsx`). Images render inline without a card (single image, or a 2/3/4/5+ grid with cropped thumbnails only), with hover/focus action toolbars, and open in `MediaViewer`, a full-viewport dialog portaled to `document.body` with the author/time header, a zoom/download toolbar, previous/next arrows, a thumbnail strip, click/wheel zoom with bounded panning, Escape and focus restoration. `src/test/media-preview.html` is a fixture page for visual checks against the dev server. Videos render inline; audio and documents use compact file cards. The composer shows pending uploads in a unified preview panel (`UploadQueue`) and a window-level file drop overlay (`use-file-drop-zone.ts`). Existing HTTPS attachment data remains readable. Signed R2 URLs are not stored in messages, forwarded snapshots, browser storage or WebSocket events. Authors can remove an attachment from a message that will still have text or another attachment; delete an attachment-only message to remove its final file.

`AssetUpload` provides image selection, positioning/cropping, upload preview, confirmation, replacement and removal for user avatars, user banners, server icons and server banners. `ExpressionUpload` integrates existing emoji, sticker and soundboard management. Server and profile changes invalidate session caches and emit account-scoped `media.updated` notifications to relevant users connected to that backend instance.

## Backend contract

All paths below are relative to the existing `/api/v1` base.

| Operation | Route |
| --- | --- |
| Authorize | `POST /media/uploads` |
| Finalize | `POST /media/uploads/{id}/complete` |
| Cancel | `POST /media/uploads/{id}/abort` |
| Uploader metadata | `GET /media/{id}` |
| Resolve protected URL | `GET /media/{id}/access` |
| Authorized image redirect | `GET /media/{id}/content` |
| Delete unbound media | `DELETE /media/{id}` |
| Set/remove profile or server asset | `PATCH /media/assets/{entity_id}` |
| Profile banner reference | `GET /media/profiles/{user_id}` |
| Remove a message attachment | `DELETE /media/messages/{channel|conversation}/{message_id}/attachments/{media_id}` |

Authorize with `purpose`, `context: {type,id}`, `filename`, `content_type` and `size_bytes`. Context types are channel, thread, conversation, user and community. Purposes are message_attachment, user_avatar, user_banner, server_icon, server_banner, custom_emoji, sticker and soundboard. Attach an asset with `{purpose, media_id}`; null restores the default. New emoji/sticker/soundboard creation accepts the managed `media_id` and its backend-issued delivery URL.

Finalization independently reads HEAD and GET metadata/content, validates bytes, rechecks permissions and writes validated content under a separate managed key. Image decoding is bounded; orientation is applied and metadata-free WebP variants are generated. A row lock makes completion idempotent. An outstanding staging PUT cannot overwrite a managed object. Cleanup waits beyond the upload capability lifetime.

Migration `0022_managed_media.sql` in the sibling Core repository adds media metadata, references, cleanup jobs and stable asset identifiers while preserving existing URL data. It also repairs older unnamed message-body constraints that otherwise reject attachment-only messages. Core's migration runner grants explicit runtime privileges, and the runtime privilege guard includes those allowances.

## Limits and security

The existing 25,000,000-byte attachment limit is preserved for every message category, including video/audio. Limits are 10 MB for avatars/icons, 20 MB for banners, 2 MB for emoji, 10 attachments and 100 MB combined per message. The backend accepts lower purpose limits through configuration. Authorizations expire in five minutes; pending records expire after ten minutes. Default quotas are 1 GB per user, 10 GB per server, ten simultaneous pending uploads and twenty authorizations per rate-limit window. Database locks serialize quota reservations across backend replicas; reservations include bounded image variant expansion.

Allowed formats: PNG, JPEG, WebP, GIF, MP4, WebM, MP3, OGG, WAV, PDF and UTF-8 text. Signatures are checked; images are decoded and re-encoded. SVG, HTML and executables are rejected. Documents are download-only. Download names are sanitized. Public and private assets share a private bucket; even profile images currently use authenticated backend delivery rather than public bucket access.

Access resolves live message/entity references and rechecks membership, channel/history/thread permissions and direct-message blocking. A previously issued signed GET remains usable for up to 60 seconds after revocation. R2 supports byte ranges for playback; after an access URL expires a new one must be requested. The viewer offers retry for expired or failed media. No public CDN caching is enabled for protected content.

The cleanup worker runs once per minute, retires expired staging uploads and unbound ready assets after one day, removes dead references, and retries object deletions. Row locks and a final reference check prevent cleanup from racing with attachment. PostgreSQL transactions do not require R2 deletion to succeed. Shared forwarded assets are retained while referenced. Deleted account/server entities lose their references; unreferenced assets enter cleanup while forwarded copies remain retained. Cleanup only addresses keys created by this media subsystem.

## Cloudflare and Railway

On 2026-11-28 the Cloudflare MCP connection was authenticated and `core-media` was verified empty, in EEUR, Standard class, with public `r2.dev` access disabled and no custom domain. Its existing seven-day multipart-abort lifecycle rule was preserved. CORS was configured and read back successfully:

```json
{
  "rules": [{
    "id": "core-browser-media",
    "allowed": {
      "origins": ["https://core-app-weld.vercel.app", "http://localhost:5173", "https://localhost:5173"],
      "methods": ["PUT", "GET", "HEAD"],
      "headers": ["Content-Type", "Range"]
    },
    "exposeHeaders": ["ETag", "Content-Length", "Content-Range"],
    "maxAgeSeconds": 600
  }]
}
```

Railway's production backend was inspected without exposing credentials or modifying its variables. It has no R2 runtime keys configured. Set these **backend-only** variables using Railway secrets:

```dotenv
R2_ACCOUNT_ID=<your Cloudflare account ID>
R2_BUCKET_NAME=core-media
R2_ACCESS_KEY_ID=<bucket-scoped object read/write access key>
R2_SECRET_ACCESS_KEY=<matching secret>
MEDIA_DELIVERY_BASE_URL=https://core-app-weld.vercel.app/api/v1
```

The SDK derives `https://<account>.r2.cloudflarestorage.com` and uses region `auto`, five-minute signed PUTs and one-minute signed GETs. MCP authorization does not supply runtime S3 credentials. No R2 credential belongs in a `VITE_` variable. The delivery base must use the frontend's existing same-origin authenticated API proxy so avatar image requests carry the correct session cookie.

Optional backend variables: `MEDIA_ICON_MAX_BYTES`, `MEDIA_BANNER_MAX_BYTES`, `MEDIA_EMOJI_MAX_BYTES`, `MEDIA_ATTACHMENT_MAX_BYTES`, `MEDIA_USER_QUOTA_BYTES`, `MEDIA_SERVER_QUOTA_BYTES`. Purpose byte limits can only lower the established defaults. A completely absent R2 configuration disables media operations without preventing normal application startup; partial credential configuration fails startup.

## Verification and limits

Automated coverage includes direct-upload transport/progress/cancellation, hostile storage origins, finalization gating, retry, composer integration, S3 presigning and failure behavior, content validation, and isolated PostgreSQL ownership/permission/reference checks. The backend database test uses a fresh loopback cluster and a local S3 HTTP mock; it never reads `DATABASE_URL`. Run it on Windows with `python tests/media_database.py` from Core.

Live browser-to-R2 uploads, deployed cookie delivery, video codecs/range playback and deployment resource usage remain unverified until runtime credentials are configured and both applications are deployed. No deployment or production schema migration was performed. The Cloudflare CORS policy is the only infrastructure change.

There is no malware scanner or video transcoder. Video/audio checks validate container signatures, not every codec or payload; unsafe document formats are never rendered inline. Animated images currently produce static WebP variants. Multipart upload is intentionally omitted at the preserved 25 MB cap. Private signed delivery has a 60-second revocation window. Cross-replica live profile notifications inherit the existing process-local WebSocket hub's limitations; database state remains authoritative and reconnect/refetch resolves current assets. Public CDN delivery and adaptive streaming are future extensions.

References: [Cloudflare R2 Rust SDK configuration](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-rust/), [AWS Rust S3 presigning](https://docs.rs/aws-sdk-s3/latest/aws_sdk_s3/presigning/index.html).
