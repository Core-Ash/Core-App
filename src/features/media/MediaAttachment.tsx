import { useContext, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { Download, FileText, Maximize2, Music, Trash2 } from "lucide-react";
import { useOptionalAppData } from "@/app/app-data-context";
import type { MessageAttachment } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { MediaViewer, type MediaOrigin } from "./MediaViewer";
import { MediaUrl, type MediaUrlState } from "./use-media-url";
import { formatBytes, useMediaDownload } from "./media-utils";

export interface AttachmentRemoval { kind: "channel" | "conversation"; messageId: string }

const imageTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const isImage = (item: MessageAttachment) => imageTypes.includes(item.content_type);

/** Shared failure/actions wiring for one attachment. */
function useAttachmentActions(item: MessageAttachment, removal?: AttachmentRemoval) {
  const data = useOptionalAppData();
  const queries = useContext(QueryClientContext);
  const download = useMediaDownload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy, error,
    download: () => { setError(null); download(item).catch(() => setError("Download unavailable. Try again.")); },
    remove: removal && data ? async () => {
      setBusy(true); setError(null);
      try { await data.api.delete(`/media/messages/${removal.kind}/${removal.messageId}/attachments/${item.id}`); await queries?.invalidateQueries({ predicate: (query) => ["messages", "thread-messages", "conversation-messages", "conversations"].includes(String(query.queryKey[0])) }); }
      catch { setError("Could not remove the attachment."); }
      finally { setBusy(false); }
    } : undefined,
  };
}

function ActionBar({ item, actions, onOpen }: { item: MessageAttachment; actions: ReturnType<typeof useAttachmentActions>; onOpen?: () => void }) {
  return <div className="media-action-bar" role="toolbar" aria-label={`Actions for ${item.name}`}>
    {onOpen && <button type="button" className="media-icon-button" aria-label={`Open ${item.name}`} title="Open" onClick={onOpen}><Maximize2 aria-hidden="true" /></button>}
    <button type="button" className="media-icon-button" aria-label={`Download ${item.name}`} title="Download" onClick={actions.download}><Download aria-hidden="true" /></button>
    {actions.remove && <button type="button" className="media-icon-button is-danger" aria-label={`Remove attachment ${item.name}`} title="Remove attachment" disabled={actions.busy} onClick={() => void actions.remove?.()}><Trash2 aria-hidden="true" /></button>}
  </div>;
}

function ImageTile({ item, media, removal, onOpen, tiled, className }: { item: MessageAttachment; media: MediaUrlState; removal?: AttachmentRemoval; onOpen: () => void; tiled: boolean; className?: string }) {
  const actions = useAttachmentActions(item, removal);
  const [loaded, setLoaded] = useState(false);
  return <div className={cn("media-image-tile", tiled && "is-tiled", !loaded && "is-loading", className)}>
    {media.error ? <div role="alert" className="media-unavailable">Image unavailable. <button type="button" onClick={media.retry}>Retry</button></div>
      : media.url ? <button type="button" className="media-image-button" onClick={onOpen} aria-label={`Open image ${item.name}`}>
        <img src={media.url} alt={item.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={() => setLoaded(true)} onError={media.fail} />
      </button>
      : <span role="status" className="sr-only">Loading {item.name}</span>}
    {media.url && !media.error && <ActionBar item={item} actions={actions} />}
    {actions.error && <p role="alert" className="media-inline-error">{actions.error}</p>}
  </div>;
}

function VideoAttachment({ item, media, removal }: { item: MessageAttachment; media: MediaUrlState; removal?: AttachmentRemoval }) {
  const actions = useAttachmentActions(item, removal);
  return <div className="media-video">
    {media.error ? <div role="alert" className="media-unavailable">Video unavailable. <button type="button" onClick={media.retry}>Retry</button></div>
      : media.url ? <video src={media.url} controls preload="metadata" playsInline aria-label={item.name} onError={media.fail}>Your browser cannot play this video.</video>
      : <div role="status" className="media-video-placeholder">Loading video…</div>}
    <ActionBar item={item} actions={actions} />
    {actions.error && <p role="alert" className="media-inline-error">{actions.error}</p>}
  </div>;
}

function FileAttachment({ item, media, removal }: { item: MessageAttachment; media: MediaUrlState; removal?: AttachmentRemoval }) {
  const audio = item.content_type.startsWith("audio/");
  const actions = useAttachmentActions(item, removal);
  const Icon = audio ? Music : FileText;
  return <div className={cn("media-file-card", audio && "is-audio")}>
    <div className="media-file-row">
      <Icon className="media-file-icon" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <button type="button" className="media-file-name" title={item.name} onClick={actions.download}>{item.name}</button>
        <p className="media-file-size">{formatBytes(item.size_bytes)}</p>
      </div>
      <button type="button" className="media-icon-button" aria-label={`Download ${item.name}`} title="Download" onClick={actions.download}><Download aria-hidden="true" /></button>
      {actions.remove && <button type="button" className="media-icon-button is-danger" aria-label={`Remove attachment ${item.name}`} title="Remove attachment" disabled={actions.busy} onClick={() => void actions.remove?.()}><Trash2 aria-hidden="true" /></button>}
    </div>
    {audio && (media.error ? <p role="alert" className="media-inline-error">Audio unavailable. <button type="button" onClick={media.retry}>Retry</button></p>
      : media.url ? <audio src={media.url} controls preload="metadata" aria-label={`Play ${item.name}`} onError={media.fail}>Your browser cannot play this audio.</audio>
      : <p role="status" className="media-file-size">Loading audio…</p>)}
    {actions.error && <p role="alert" className="media-inline-error">{actions.error}</p>}
  </div>;
}

/**
 * Discord-style gallery: a 6-column grid where tiles span 2 (three per row).
 * Leftovers go first so rows stay full: one extra becomes a full-width lead
 * tile, two extras become a half-width pair. 2 and 4 images use halves.
 */
function tileClass(count: number, index: number) {
  if (count === 3) return index === 0 ? "is-lead-tall" : "is-side";
  if (count === 2 || count === 4) return "is-half";
  const extra = count % 3;
  if (extra === 1 && index === 0) return "is-full";
  if (extra === 2 && index < 2) return "is-half";
  return "is-third";
}

/** Discord-style inline rendering of all attachments on one message. */
export function MediaAttachmentList({ attachments, removal, origin }: { attachments: readonly MessageAttachment[]; removal?: AttachmentRemoval; origin?: MediaOrigin }) {
  const images = attachments.filter(isImage);
  const others = attachments.filter((item) => !isImage(item));
  const [viewing, setViewing] = useState<number | null>(null);
  const download = useMediaDownload();
  const single = images.length === 1 ? images[0] : undefined;
  return <>
    {single && <MediaUrl item={single} thumbnail>{(media) => <ImageTile item={single} media={media} removal={removal} tiled={false} onOpen={() => setViewing(0)} />}</MediaUrl>}
    {images.length > 1 && <div className={cn("media-gallery", images.length === 3 && "is-three")}>
      {images.map((item, index) => <MediaUrl key={item.id} item={item} thumbnail>{(media) => <ImageTile item={item} media={media} removal={removal} tiled className={tileClass(images.length, index)} onOpen={() => setViewing(index)} />}</MediaUrl>)}
    </div>}
    {others.map((item) => {
      const video = item.content_type.startsWith("video/");
      // Only playable media needs an access URL; documents stay download-only.
      return <MediaUrl key={item.id} item={item} thumbnail={false} enabled={video || item.content_type.startsWith("audio/")}>
        {(media) => video ? <VideoAttachment item={item} media={media} removal={removal} /> : <FileAttachment item={item} media={media} removal={removal} />}
      </MediaUrl>;
    })}
    <MediaViewer items={images} index={viewing} origin={origin} onIndexChange={setViewing} onClose={() => setViewing(null)} onDownload={(item) => void download(item).catch(() => {})} />
  </>;
}

export function MediaAttachment({ attachment, removal }: { attachment: MessageAttachment; removal?: AttachmentRemoval }) {
  return <MediaAttachmentList attachments={[attachment]} removal={removal} />;
}
