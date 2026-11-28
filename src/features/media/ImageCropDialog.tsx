import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ModalContent } from "@/components/ui/modal-content";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type CropMode = "avatar" | "server-icon" | "server-banner";

interface CropConfig { title: string; aspect: number; frameWidth: number; output: number; radius: string; preview: { width: number; height: number }; hint: string }
const cropConfigs: Record<CropMode, CropConfig> = {
  avatar: { title: "Edit Image", aspect: 1, frameWidth: 280, output: 512, radius: "50%", preview: { width: 80, height: 80 }, hint: "Drag to reposition. Your avatar is shown as a circle." },
  "server-icon": { title: "Edit Image", aspect: 1, frameWidth: 280, output: 512, radius: "30%", preview: { width: 48, height: 48 }, hint: "Drag to reposition. We recommend at least 512×512 px." },
  "server-banner": { title: "Edit Banner", aspect: 2, frameWidth: 440, output: 1920, radius: "8px", preview: { width: 240, height: 112 }, hint: "Drag to reposition. Recommended ratio 2:1, at least 960×480 px." },
};
const MAX_ZOOM = 4;

/** Fit offset so the scaled image always covers the frame. */
function clamp(offset: { x: number; y: number }, size: { w: number; h: number }, frame: { w: number; h: number }) {
  const mx = Math.max(0, (size.w - frame.w) / 2); const my = Math.max(0, (size.h - frame.h) / 2);
  return { x: Math.min(mx, Math.max(-mx, offset.x)), y: Math.min(my, Math.max(-my, offset.y)) };
}

export function ImageCropDialog({ file, mode, onCancel, onConfirm, status }: { file: File; mode: CropMode; onCancel: () => void; onConfirm: (file: File) => Promise<void>; status?: string }) {
  const config = cropConfigs[mode];
  const frame = { w: config.frameWidth, h: config.frameWidth / config.aspect };
  // Radix mounts content in a portal after the first effect, so the object URL is
  // attached by callback ref when each <img> actually mounts.
  const source = useRef<{ file: File; url: string } | null>(null);
  const attachSource = useCallback((element: HTMLImageElement | null) => {
    if (!element) return;
    if (source.current?.file !== file) {
      if (source.current) URL.revokeObjectURL(source.current.url);
      source.current = { file, url: URL.createObjectURL(file) };
    }
    if (element.src !== source.current.url) element.src = source.current.url;
  }, [file]);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{ id: number; x: number; y: number; start: { x: number; y: number } } | null>(null);

  useEffect(() => () => { if (source.current) { URL.revokeObjectURL(source.current.url); source.current = null; } }, []);

  const base = natural ? Math.max(frame.w / natural.w, frame.h / natural.h) : 1;
  const scale = base * zoom;
  const size = natural ? { w: natural.w * scale, h: natural.h * scale } : { w: frame.w, h: frame.h };
  const fit = (next: { x: number; y: number }, nextSize = size) => clamp(next, nextSize, frame);

  function changeZoom(value: number) {
    const next = Math.min(MAX_ZOOM, Math.max(1, value));
    if (!natural) return;
    const ratio = next / zoom;
    setZoom(next);
    setOffset((current) => fit({ x: current.x * ratio, y: current.y * ratio }, { w: natural.w * base * next, h: natural.h * base * next }));
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (working || !natural) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: offset };
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current; if (!state || state.id !== event.pointerId) return;
    setOffset(fit({ x: state.start.x + event.clientX - state.x, y: state.start.y + event.clientY - state.y }));
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const move = moves[event.key];
    if (move) { event.preventDefault(); setOffset((current) => fit({ x: current.x + move[0], y: current.y + move[1] })); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); changeZoom(zoom + 0.1); }
    else if (event.key === "-") { event.preventDefault(); changeZoom(zoom - 0.1); }
  }

  async function apply() {
    if (!natural) return;
    setWorking(true); setError("");
    let output: File;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      try {
        // Source rectangle in natural pixels that is visible inside the frame.
        const sw = frame.w / scale; const sh = frame.h / scale;
        const sx = natural.w / 2 - offset.x / scale - sw / 2; const sy = natural.h / 2 - offset.y / scale - sh / 2;
        // Never upscale beyond the source resolution.
        const width = Math.max(1, Math.round(Math.min(config.output, sw))); const height = Math.max(1, Math.round(width / config.aspect));
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
        const context = canvas.getContext("2d"); if (!context) throw new Error("canvas");
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
        // Re-encoding strips EXIF/metadata. Browsers without WebP encoding fall back to PNG.
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("encode")), "image/webp", 0.92));
        const type = blob.type === "image/webp" ? "image/webp" : "image/png";
        output = new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "image"}.${type === "image/webp" ? "webp" : "png"}`, { type });
      } finally { bitmap.close(); }
    } catch { setError("This image could not be processed. Choose another image."); setWorking(false); return; }
    // Stay open while uploading so a failure keeps the selection and can be retried.
    try { await onConfirm(output); }
    catch (failure) { setError(failure instanceof Error && failure.message ? `${failure.message} Your previous image was kept.` : "Could not save this image. Your previous image was kept."); }
    finally { setWorking(false); }
  }

  const imageStyle = { width: size.w, height: size.h, transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)` };
  const previewScale = config.preview.width / frame.w;
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !working) onCancel(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <ModalContent className="image-crop-dialog flex w-[min(520px,calc(100vw-2rem))] flex-col gap-4 p-5">
        <Dialog.Title className="text-lg font-semibold">{config.title}</Dialog.Title>
        <Dialog.Description className="text-sm text-muted-foreground">{config.hint}</Dialog.Description>
        <div className="flex justify-center overflow-hidden rounded-lg bg-black/60 p-6">
          <div
            role="application"
            aria-label="Crop area. Drag or use arrow keys to reposition; plus and minus keys zoom."
            tabIndex={0}
            className={cn("relative shrink-0 touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-primary", natural ? "cursor-grab active:cursor-grabbing" : "")}
            style={{ width: frame.w, height: frame.h, borderRadius: config.radius }}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
            onWheel={(event) => changeZoom(zoom - event.deltaY * 0.002)}
            onKeyDown={keyDown}
          >
            <img ref={attachSource} alt="" draggable={false} decoding="async" className="pointer-events-none absolute left-1/2 top-1/2 max-w-none opacity-90" style={natural ? imageStyle : { visibility: "hidden" }}
              onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth, h: event.currentTarget.naturalHeight })}
              onError={() => setError("This image could not be loaded. Choose another image.")} />
            {/* Dim everything outside the crop shape. */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 ring-2 ring-white/80" style={{ borderRadius: config.radius, boxShadow: "0 0 0 9999px rgba(0,0,0,0.6)" }} />
          </div>
        </div>
        <div className="flex items-center gap-4">
          <label className="flex flex-1 items-center gap-3 text-sm text-muted-foreground">
            <span>Zoom</span>
            <input className="w-full accent-primary" type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={(event) => changeZoom(Number(event.target.value))} disabled={working || !natural} aria-valuetext={`${Math.round(zoom * 100)}%`} />
          </label>
          <div className="flex shrink-0 flex-col items-center gap-1 text-xs text-muted-foreground">
            <div aria-hidden="true" className="relative overflow-hidden bg-background" style={{ width: config.preview.width, height: config.preview.height, borderRadius: mode === "server-banner" ? 4 : config.radius }}>
              <img ref={attachSource} alt="" className="absolute left-1/2 top-1/2 max-w-none" style={natural ? { width: size.w * previewScale, height: size.h * previewScale, transform: `translate(-50%, -50%) translate(${offset.x * previewScale}px, ${offset.y * previewScale}px)` } : { visibility: "hidden" }} />
            </div>
            <span>Preview</span>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { setZoom(1); setOffset({ x: 0, y: 0 }); }} disabled={working || !natural}>Reset</Button>
          <Button variant="ghost" onClick={onCancel} disabled={working}>Cancel</Button>
          <Button onClick={() => void apply()} disabled={working || !natural}>{working ? status || "Applying…" : error && !error.startsWith("This image") ? "Retry" : "Apply"}</Button>
        </div>
      </ModalContent>
    </Dialog.Portal>
  </Dialog.Root>;
}
