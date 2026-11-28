import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Download, ExternalLink, X, ZoomIn, ZoomOut } from "lucide-react";
import type { MessageAttachment } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { MediaUrl, type MediaUrlState } from "./use-media-url";
import { isManaged } from "./media-utils";

/** Where the media came from; shown in the viewer header. Omit fields that are unknown. */
export interface MediaOrigin { authorName: string; avatar?: ReactNode; createdAt?: string }

const MAX = 4;
const STEP = 0.5;
const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });

interface Pan { x: number; y: number }

function ViewerImage({ item, media, scale, offset, onPan, onToggleZoom }: { item: MessageAttachment; media: MediaUrlState; scale: number; offset: Pan; onPan: (pan: Pan, bounds: { w: number; h: number }) => void; onToggleZoom: () => void }) {
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const [loaded, setLoaded] = useState(false);
  if (media.error) return <div role="alert" className="media-viewer-status">Image unavailable. <button type="button" onClick={media.retry}>Retry</button></div>;
  function down(event: ReactPointerEvent<HTMLImageElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y, moved: false };
  }
  function move(event: ReactPointerEvent<HTMLImageElement>) {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) start.moved = true;
    if (scale > 1 && start.moved) onPan({ x: start.ox + dx, y: start.oy + dy }, { w: event.currentTarget.offsetWidth, h: event.currentTarget.offsetHeight });
  }
  function up() {
    const start = drag.current;
    drag.current = null;
    if (start && !start.moved) onToggleZoom();
  }
  return <>
    {(!media.url || !loaded) && <div role="status" className="media-viewer-spinner"><span className="sr-only">Loading image…</span></div>}
    {media.url && <img
      src={media.url}
      alt={item.name}
      referrerPolicy="no-referrer"
      draggable={false}
      className={cn("media-viewer-image", !loaded && "is-loading")}
      data-zoomed={scale > 1 || undefined}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => { drag.current = null; }}
      onLoad={() => setLoaded(true)}
      onError={media.fail}
    />}
  </>;
}

function Thumb({ item, active, onSelect }: { item: MessageAttachment; active: boolean; onSelect: () => void }) {
  return <MediaUrl item={item} thumbnail>{(media) =>
    <button type="button" className={cn("media-viewer-thumb", active && "is-active")} aria-label={`Show ${item.name}`} aria-current={active || undefined} onClick={onSelect}>
      {media.url && <img src={media.url} alt="" referrerPolicy="no-referrer" draggable={false} onError={media.fail} />}
    </button>}
  </MediaUrl>;
}

/**
 * Full-viewport image viewer. Radix portals it into document.body, so no chat
 * container (overflow, transforms, grid) can constrain or resize it.
 */
export function MediaViewer({ items, index, onIndexChange, onClose, onDownload, origin }: {
  items: readonly MessageAttachment[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onDownload?: (item: MessageAttachment) => void;
  origin?: MediaOrigin;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const item = index === null ? undefined : items[index];
  if (index === null || !item) return null;
  return <Dialog.Root open onOpenChange={(value) => { if (!value) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="media-viewer-overlay" />
      <Dialog.Content
        ref={content}
        className="media-viewer"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
          // Focus the dialog itself so no toolbar button shows a focus ring on open.
          event.preventDefault(); content.current?.focus();
        }}
        onCloseAutoFocus={(event) => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); opener.current = null; }}
      >
        <ViewerBody key={item.id} items={items} index={index} item={item} origin={origin} onIndexChange={onIndexChange} onClose={onClose} onDownload={onDownload} />
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

/** Keyed per image so zoom and pan reset to fit-to-screen when navigating. */
function ViewerBody({ items, index, item, origin, onIndexChange, onClose, onDownload }: { items: readonly MessageAttachment[]; index: number; item: MessageAttachment; origin?: MediaOrigin; onIndexChange: (index: number) => void; onClose: () => void; onDownload?: (item: MessageAttachment) => void }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Pan>({ x: 0, y: 0 });
  const many = items.length > 1;
  const go = (step: number) => onIndexChange((index + step + items.length) % items.length);
  const zoom = (next: number) => {
    const value = Math.min(MAX, Math.max(1, next));
    // Shrink the pan proportionally so the image stays in view.
    const ratio = scale > 1 ? (value - 1) / (scale - 1) : 0;
    setScale(value);
    setOffset((current) => ({ x: current.x * ratio, y: current.y * ratio }));
  };
  const pan = (next: Pan, bounds: { w: number; h: number }) => {
    const limitX = bounds.w * (scale - 1) / 2, limitY = bounds.h * (scale - 1) / 2;
    setOffset({ x: Math.max(-limitX, Math.min(limitX, next.x)), y: Math.max(-limitY, Math.min(limitY, next.y)) });
  };
  return <div
    className={cn("media-viewer-body", many && "has-strip")}
    onKeyDown={(event) => {
      if (many && event.key === "ArrowLeft") { event.preventDefault(); go(-1); }
      else if (many && event.key === "ArrowRight") { event.preventDefault(); go(1); }
      else if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(scale + STEP); }
      else if (event.key === "-") { event.preventDefault(); zoom(scale - STEP); }
      else if (event.key === "0") zoom(1);
    }}
    onWheel={(event) => zoom(scale - Math.sign(event.deltaY) * 0.25)}
  >
    <header className="media-viewer-header">
      {origin ? <div className="media-viewer-origin">
        <span className="media-viewer-avatar" aria-hidden="true">{origin.avatar ?? origin.authorName.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0">
          <Dialog.Title className="media-viewer-author">{origin.authorName}</Dialog.Title>
          {origin.createdAt && <time className="media-viewer-time" dateTime={origin.createdAt}>{stamp.format(new Date(origin.createdAt))}</time>}
        </div>
      </div> : <Dialog.Title className="media-viewer-author media-viewer-filename" title={item.name}>{item.name}</Dialog.Title>}
      <div className="media-viewer-controls">
        <div className="media-viewer-toolbar" role="toolbar" aria-label="Image actions">
          <button type="button" className="media-icon-button" aria-label="Zoom out" title="Zoom out (−)" disabled={scale <= 1} onClick={() => zoom(scale - STEP)}><ZoomOut aria-hidden="true" /></button>
          <button type="button" className="media-icon-button" aria-label="Zoom in" title="Zoom in (+)" disabled={scale >= MAX} onClick={() => zoom(scale + STEP)}><ZoomIn aria-hidden="true" /></button>
          {(onDownload || !isManaged(item)) && <span className="media-viewer-separator" aria-hidden="true" />}
          {onDownload && <button type="button" className="media-icon-button" aria-label={`Download ${item.name}`} title="Download" onClick={() => onDownload(item)}><Download aria-hidden="true" /></button>}
          {!isManaged(item) && /^https?:/.test(item.url) && <a className="media-icon-button" href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Open original" title="Open original"><ExternalLink aria-hidden="true" /></a>}
        </div>
        <Dialog.Close className="media-viewer-close" aria-label="Close image viewer" title="Close (Esc)"><X aria-hidden="true" /></Dialog.Close>
      </div>
    </header>
    <div className="media-viewer-stage" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <MediaUrl item={item} thumbnail={false}>{(media) => <ViewerImage item={item} media={media} scale={scale} offset={offset} onPan={pan} onToggleZoom={() => zoom(scale > 1 ? 1 : 2)} />}</MediaUrl>
    </div>
    {many && <>
      <button type="button" className="media-viewer-nav is-prev" aria-label="Previous image" onClick={() => go(-1)}><ChevronLeft aria-hidden="true" /></button>
      <button type="button" className="media-viewer-nav is-next" aria-label="Next image" onClick={() => go(1)}><ChevronRight aria-hidden="true" /></button>
      <nav className="media-viewer-strip" aria-label="Images in this message">
        <span className="sr-only" aria-live="polite">Image {index + 1} of {items.length}</span>
        {items.map((entry, position) => <Thumb key={entry.id} item={entry} active={position === index} onSelect={() => onIndexChange(position)} />)}
      </nav>
    </>}
  </div>;
}
