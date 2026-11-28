import { useOptionalAppData } from "@/app/app-data-context";
import type { MessageAttachment } from "@/lib/api/types";
import { mediaAccess } from "./api";

export const isManaged = (item: MessageAttachment) => item.url === `/api/v1/media/${item.id}/access`;

/** Opens an authorized download URL in a new tab without persisting it. */
export function useMediaDownload() {
  const data = useOptionalAppData();
  return async (item: MessageAttachment) => {
    if (!isManaged(item)) { window.open(item.url, "_blank", "noopener,noreferrer"); return; }
    if (!data?.ready) throw new Error("Media is unavailable.");
    window.open(await mediaAccess(data.api, item.id, undefined, true), "_blank", "noopener,noreferrer");
  };
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
