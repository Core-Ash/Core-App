import { useEffect, useRef, useState } from "react";
import { useOptionalAppData } from "@/app/app-data-context";
import { uploadMedia, type Media, type MediaContext, type MediaPurpose } from "./api";
export interface UploadItem { id: string; file: File; status: "selected" | "authorizing" | "uploading" | "processing" | "ready" | "failed" | "cancelled"; percent: number; error?: string; media?: Media }
export function useMediaUpload(context: MediaContext | undefined, purpose: MediaPurpose = "message_attachment") {
  const data = useOptionalAppData();
  const [items, setItems] = useState<UploadItem[]>([]);
  const current = useRef<UploadItem[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const update = (fn: (items: UploadItem[]) => UploadItem[]) => { current.current = fn(current.current); setItems(current.current); };
  const key = context ? `${context.type}:${context.id}:${purpose}` : "";
  useEffect(() => () => { for (const c of controllers.current.values()) c.abort(); controllers.current.clear(); }, [key]);
  async function run(item: UploadItem) {
    if (!data?.ready || !context) return;
    const controller = new AbortController(); controllers.current.set(item.id, controller);
    update((all) => all.map((entry) => entry.id === item.id ? { ...entry, status: "selected", error: undefined } : entry));
    try {
      const media = await uploadMedia(data.api, item.file, purpose, context, controller.signal, (status, percent) => update((all) => all.map((entry) => entry.id === item.id ? { ...entry, status, percent } : entry)));
      if (!controller.signal.aborted) update((all) => all.map((entry) => entry.id === item.id ? { ...entry, media, status: "ready", percent: 100 } : entry));
    } catch (error) {
      update((all) => all.map((entry) => entry.id === item.id ? { ...entry, status: controller.signal.aborted ? "cancelled" : "failed", error: controller.signal.aborted ? undefined : error instanceof Error ? error.message : "Upload failed." } : entry));
    } finally { controllers.current.delete(item.id); }
  }
  /** Queues files for upload up to the attachment limit; returns how many were accepted. */
  function add(files: File[]) {
    const capacity = Math.max(0, (purpose === "message_attachment" ? 10 : 1) - current.current.length);
    const additions: UploadItem[] = files.slice(0, capacity).map((file) => ({ id: crypto.randomUUID(), file, status: "selected", percent: 0 }));
    update((all) => [...all, ...additions]); for (const item of additions) void run(item);
    return additions.length;
  }
  function remove(id: string) {
    controllers.current.get(id)?.abort();
    const item = current.current.find((entry) => entry.id === id);
    if (item?.media) void data?.api.delete(`/media/${item.media.id}`).catch(() => {});
    update((all) => all.filter((item) => item.id !== id));
  }
  return { items, add, remove, retry: (id: string) => { const item = current.current.find((entry) => entry.id === id); if (item) void run(item); }, cancel: (id: string) => controllers.current.get(id)?.abort(), clear: () => update(() => []), available: Boolean(context && data?.ready), ready: items.every((item) => item.status === "ready") };
}
