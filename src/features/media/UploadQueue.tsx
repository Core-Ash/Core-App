import { useEffect, useRef, useState } from "react";
import { Eye, FileText, Music, RotateCw, Trash2, X } from "lucide-react";
import type { MessageAttachment } from "@/lib/api/types";
import { MediaViewer } from "./MediaViewer";
import { cn } from "@/lib/utils";
import type { UploadItem } from "./use-media-upload";

function Preview({ file }: { file: File }) {
  const image = file.type.startsWith("image/");
  const video = file.type.startsWith("video/");
  const element = useRef<HTMLImageElement & HTMLVideoElement>(null);
  // Object URLs are attached imperatively so they are revoked with the element.
  useEffect(() => {
    if (!element.current) return;
    const value = URL.createObjectURL(file);
    element.current.src = video ? `${value}#t=0.1` : value;
    return () => URL.revokeObjectURL(value);
  }, [file, video]);
  if (image) return <img ref={element} alt="" className="upload-preview-media" />;
  // Muted, no autoplay: the first frame acts as a poster.
  if (video) return <video ref={element} muted preload="metadata" className="upload-preview-media" aria-hidden="true" />;
  const Icon = file.type.startsWith("audio/") ? Music : FileText;
  return <Icon className="upload-preview-icon" aria-hidden="true" />;
}

const busy = (status: UploadItem["status"]) => status === "selected" || status === "authorizing" || status === "uploading" || status === "processing";

function statusLabel(item: UploadItem) {
  switch (item.status) {
    case "selected": case "authorizing": return "Preparing upload…";
    case "uploading": return `Uploading… ${item.percent}%`;
    case "processing": return "Processing…";
    case "ready": return "Ready";
    case "cancelled": return "Upload cancelled";
    case "failed": return "Upload failed";
  }
}

/** Compact pending-attachment cards. Thumbnails are fixed-size; full images only open in the viewer. */
export function UploadQueue({ items, remove, retry, cancel }: { items: UploadItem[]; remove: (id: string) => void; retry: (id: string) => void; cancel: (id: string) => void }) {
  const [preview, setPreview] = useState<{ url: string; item: MessageAttachment } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  if (!items.length && !preview) return null;
  function open(item: UploadItem) {
    const url = URL.createObjectURL(item.file);
    setPreview({ url, item: { id: item.id, name: item.file.name, content_type: item.file.type, size_bytes: item.file.size, url } });
  }
  return <>
    {items.length > 0 && <ul className="upload-queue" aria-label="Uploads">{items.map((item) => {
      const failed = item.status === "failed" || item.status === "cancelled";
      const image = item.file.type.startsWith("image/");
      return <li key={item.id} className={cn("upload-card", failed && "is-failed", item.status === "ready" && "is-ready")}>
        <div className="upload-card-toolbar" role="toolbar" aria-label={`Actions for ${item.file.name}`}>
          {image && <button type="button" className="media-icon-button" title="Preview" aria-label={`Preview ${item.file.name}`} onClick={() => open(item)}><Eye aria-hidden="true" /></button>}
          {failed && <button type="button" className="media-icon-button" title="Retry upload" aria-label={`Retry ${item.file.name}`} onClick={() => retry(item.id)}><RotateCw aria-hidden="true" /></button>}
          {busy(item.status) && <button type="button" className="media-icon-button" title="Cancel upload" aria-label={`Cancel ${item.file.name}`} onClick={() => cancel(item.id)}><X aria-hidden="true" /></button>}
          <button type="button" className="media-icon-button is-danger" title="Remove attachment" aria-label={`Remove ${item.file.name}`} onClick={() => remove(item.id)}><Trash2 aria-hidden="true" /></button>
        </div>
        <div className="upload-card-preview">
          <Preview file={item.file} />
          {item.status !== "ready" && <div className="upload-card-overlay">
            <span role="status" className="upload-card-status">{statusLabel(item)}</span>
            {item.error && <span role="alert" className="upload-card-error" title={item.error}>{item.error}</span>}
            {busy(item.status) && <progress aria-label={`Uploading ${item.file.name}`} value={item.status === "uploading" || item.status === "processing" ? item.percent : undefined} max={100} />}
          </div>}
          {item.status === "ready" && <span role="status" className="sr-only">Ready</span>}
        </div>
        <p className="upload-card-name" title={item.file.name}>{item.file.name}</p>
      </li>;
    })}</ul>}
    <MediaViewer items={preview ? [preview.item] : []} index={preview ? 0 : null} onIndexChange={() => {}} onClose={() => setPreview(null)} />
  </>;
}
