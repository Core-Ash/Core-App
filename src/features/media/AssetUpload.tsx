import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppData } from "@/app/app-data-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { safeImageUrl } from "@/lib/api/contracts";
import { ImageCropDialog, type CropMode } from "./ImageCropDialog";
import { invalidateMediaQueries } from "./media-cache";
import { uploadMedia, validateFile, type MediaContext, type MediaPurpose } from "./api";

const modes: Partial<Record<MediaPurpose, CropMode>> = { user_avatar: "avatar", user_banner: "server-banner", server_icon: "server-icon", server_banner: "server-banner" };
const accept = "image/png,image/jpeg,image/webp,image/gif";

/**
 * Discord-style image picker: preview, change, remove. Selection → crop → upload to R2 →
 * attach through Rust. The previous image stays in place until the attach succeeds.
 * `currentUrl === undefined` means the caller renders the current image elsewhere.
 */
export function AssetUpload({ context, purpose, label, currentUrl, fallback, changeLabel = "Change Image", removeLabel = "Remove", description, disabled }: {
  context: MediaContext; purpose: MediaPurpose; label: string; currentUrl?: string | null; fallback?: ReactNode; changeLabel?: string; removeLabel?: string; description?: string; disabled?: boolean;
}) {
  const { api, ready } = useAppData(); const queries = useQueryClient();
  const mode = modes[purpose] ?? "server-icon";
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [crop, setCrop] = useState<File | null>(null);
  // Shown after a successful save until refreshed server data replaces `base`. null = removed.
  const [optimistic, setOptimistic] = useState<{ base: string | null | undefined; value: string | null } | null>(null);
  const busy = Boolean(status);

  useEffect(() => () => controller.current?.abort(), []);

  /** Attaches a ready media object (or clears with null). The old image stays until this succeeds. */
  async function attach(id: string | null) {
    const result = await api.patch<{ url: string | null }>(`/media/assets/${context.id}`, { purpose, media_id: id });
    setOptimistic({ base: currentUrl, value: id ? safeImageUrl(result.url) : null });
    await invalidateMediaQueries(queries);
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const abort = new AbortController(); controller.current = abort;
    setError("");
    try { await work(abort.signal); }
    catch (failure) {
      if (!abort.signal.aborted) setError(failure instanceof Error && failure.message ? `${failure.message} Your previous image was kept.` : `Could not update the ${label.toLowerCase()}. Your previous image was kept.`);
    } finally { setStatus(""); controller.current = null; }
  }
  /** Uploads a cropped image and attaches it. Throws so the crop dialog can show the error and allow retry. */
  async function uploadCropped(file: File) {
    validateFile(file, purpose);
    const abort = new AbortController(); controller.current = abort;
    setError(""); setStatus("Preparing…");
    try {
      const media = await uploadMedia(api, file, purpose, context, abort.signal, (step, percent) => setStatus(step === "uploading" ? `Uploading ${percent}%` : step === "processing" ? "Processing…" : "Preparing…"));
      setStatus("Saving…");
      try { await attach(media.id); }
      catch (failure) { void api.delete(`/media/${media.id}`).catch(() => {}); throw failure; }
      setCrop(null);
    } finally { setStatus(""); controller.current = null; }
  }
  function remove() { setStatus("Saving…"); void run(() => attach(null)); }

  function select(file?: File) {
    if (!file || busy || disabled) return;
    try { validateFile(file, purpose); setError(""); setCrop(file); } catch (failure) { setError(failure instanceof Error ? failure.message : "Unsupported image."); }
  }

  const shown = (optimistic && optimistic.base === currentUrl ? optimistic.value : currentUrl);
  const removable = currentUrl === undefined ? true : Boolean(shown);
  const banner = mode === "server-banner";

  return <div className={cn("asset-upload space-y-3", banner ? "is-banner" : "is-square")}
    onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); select(event.dataTransfer.files[0]); }}>
    <div className={cn("flex gap-4", banner ? "flex-col" : "items-center")}>
      {currentUrl !== undefined && <button type="button" disabled={busy || disabled} onClick={() => input.current?.click()} aria-label={`${changeLabel}: ${label}`}
        className={cn("group relative shrink-0 overflow-hidden bg-muted text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed",
          mode === "avatar" && "size-20 rounded-full", mode === "server-icon" && "size-20 rounded-[30%]", banner && "aspect-[2/1] w-full max-w-md rounded-lg")}>
        {shown ? <img src={shown} alt="" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-xl font-bold">{fallback}</span>}
        <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] font-bold uppercase tracking-wide text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{status || changeLabel}</span>
        {status && <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs font-semibold text-white" aria-hidden="true">{status}</span>}
      </button>}
      <div className="space-y-2">
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy || disabled || !ready} onClick={() => input.current?.click()}>{changeLabel}</Button>
          {removable && <Button type="button" size="sm" variant="ghost" disabled={busy || disabled} onClick={remove}>{removeLabel}</Button>}
        </div>
        <p className="min-h-4 text-xs text-muted-foreground" aria-live="polite">{status}</p>
      </div>
    </div>
    <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-label={`${changeLabel}: ${label}`} onChange={(event) => { select(event.target.files?.[0]); event.target.value = ""; }} />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {crop && <ImageCropDialog file={crop} mode={mode} status={status} onCancel={() => setCrop(null)} onConfirm={uploadCropped} />}
  </div>;
}
