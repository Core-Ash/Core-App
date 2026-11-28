import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOptionalAppData } from "@/app/app-data-context";
import type { MessageAttachment } from "@/lib/api/types";
import { mediaAccess } from "./api";
import { isManaged } from "./media-utils";


export interface MediaUrlState { url?: string; error: boolean; fail: () => void; retry: () => void }

/** Resolves a short-lived authorized URL for managed media. */
function useManagedMediaUrl(item: MessageAttachment, thumbnail: boolean, enabled: boolean): MediaUrlState {
  const data = useOptionalAppData();
  const [failed, setFailed] = useState(false);
  const access = useQuery({
    queryKey: [thumbnail ? "media-access" : "media-access-full", item.id, thumbnail],
    queryFn: ({ signal }) => mediaAccess(data!.api, item.id, signal, false, thumbnail),
    enabled: enabled && Boolean(data?.ready),
    staleTime: 40_000,
    gcTime: 50_000,
    retry: false,
  });
  return { url: failed ? undefined : access.data, error: failed || Boolean(access.error) || !data?.ready, fail: () => setFailed(true), retry: () => { setFailed(false); void access.refetch(); } };
}

/** Legacy HTTPS attachments render directly and need no query client. */
function useLegacyMediaUrl(item: MessageAttachment): MediaUrlState {
  const [failed, setFailed] = useState(false);
  return { url: failed ? undefined : item.url, error: failed, fail: () => setFailed(true), retry: () => setFailed(false) };
}

function ManagedUrl({ item, thumbnail, enabled, children }: { item: MessageAttachment; thumbnail: boolean; enabled: boolean; children: (media: MediaUrlState) => ReactNode }) {
  return children(useManagedMediaUrl(item, thumbnail, enabled));
}
function LegacyUrl({ item, children }: { item: MessageAttachment; children: (media: MediaUrlState) => ReactNode }) {
  return children(useLegacyMediaUrl(item));
}
/** Render-prop so the right hook is chosen per attachment kind. */
export function MediaUrl({ item, thumbnail, enabled = true, children }: { item: MessageAttachment; thumbnail: boolean; enabled?: boolean; children: (media: MediaUrlState) => ReactNode }) {
  return isManaged(item) ? <ManagedUrl item={item} thumbnail={thumbnail} enabled={enabled}>{children}</ManagedUrl> : <LegacyUrl item={item}>{children}</LegacyUrl>;
}

