import { useContext, useEffect, useRef } from "react";
import {
  QueryClient,
  QueryClientContext,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAppData, useOptionalAppData } from "@/app/app-data-context";
import { ApiError } from "@/lib/api/errors";
import { queryKeys } from "@/features/community/api/hooks";
import { categoryQueryKeys } from "@/features/community/categories/api";
import {
  DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
  type ConversationNotificationSettings,
  type GlobalNotificationPreferences,
  type NotificationMode,
  type ReadStatesSnapshot,
  type ScopedNotificationMode,
  type ServerNotificationSettings,
  type ThreadNotificationSettings,
  type UnreadUpdatedEvent,
} from "./types";

export const notificationQueryKeys = {
  globalPreferences: ["notification-preferences"] as const,
  readStates: ["read-states"] as const,
  serverSettings: (communityId: string | undefined) =>
    ["server-notification-settings", communityId] as const,
  conversationSettings: (conversationId: string | undefined) =>
    ["conversation-notification-settings", conversationId] as const,
  threadSettings: (threadId: string | undefined) =>
    ["thread-notification-settings", threadId] as const,
};

export function useGlobalNotificationPreferences() {
  const { api, ready } = useAppData();
  return useQuery({
    queryKey: notificationQueryKeys.globalPreferences,
    queryFn: ({ signal }) =>
      api.get<GlobalNotificationPreferences>("/notifications/preferences", { signal }),
    enabled: ready,
    staleTime: 60_000,
    placeholderData: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
  });
}

export function useUpdateGlobalNotificationPreferences() {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<GlobalNotificationPreferences>) => {
      if (!ready) throw new ApiError("unauthorized");
      return api.patch<GlobalNotificationPreferences>("/notifications/preferences", patch);
    },
    onMutate: async (patch) => {
      await queries.cancelQueries({ queryKey: notificationQueryKeys.globalPreferences });
      const previous = queries.getQueryData<GlobalNotificationPreferences>(
        notificationQueryKeys.globalPreferences,
      );
      queries.setQueryData<GlobalNotificationPreferences>(
        notificationQueryKeys.globalPreferences,
        (old) => ({
          ...(old ?? DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES),
          ...patch,
        }),
      );
      return { previous };
    },
    onError: (_err, _patch, ctx) => {
      if (ctx?.previous) {
        queries.setQueryData(notificationQueryKeys.globalPreferences, ctx.previous);
      }
    },
    onSuccess: (updated) => {
      queries.setQueryData(notificationQueryKeys.globalPreferences, updated);
    },
  });
}

const FALLBACK_QUERY_CLIENT = new QueryClient();

export function useReadStates() {
  const appData = useOptionalAppData();
  const existingClient = useContext(QueryClientContext);
  return useQuery(
    {
      queryKey: notificationQueryKeys.readStates,
      queryFn: ({ signal }) =>
        appData!.api.get<ReadStatesSnapshot>("/notifications/read-states", { signal }),
      enabled: Boolean(appData?.ready && existingClient),
      staleTime: 30_000,
    },
    existingClient ?? FALLBACK_QUERY_CLIENT,
  );
}

export function useServerNotificationSettings(communityId?: string) {
  const { api, ready } = useAppData();
  return useQuery({
    queryKey: notificationQueryKeys.serverSettings(communityId),
    queryFn: ({ signal }) =>
      api.get<ServerNotificationSettings>(`/communities/${communityId}/notification-settings`, {
        signal,
      }),
    enabled: ready && Boolean(communityId),
  });
}

export function useUpdateServerNotificationSettings(communityId?: string) {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      notification_mode?: NotificationMode;
      is_muted?: boolean;
      duration_minutes?: number;
      suppress_everyone?: boolean;
      suppress_roles?: boolean;
      hide_muted_channels?: boolean;
    }) => {
      if (!ready || !communityId) throw new ApiError("unauthorized");
      return api.patch<ServerNotificationSettings>(
        `/communities/${communityId}/notification-settings`,
        payload,
      );
    },
    onSuccess: (updated) => {
      queries.setQueryData(notificationQueryKeys.serverSettings(communityId), updated);
      void queries.invalidateQueries({ queryKey: notificationQueryKeys.readStates });
      if (communityId) {
        void queries.invalidateQueries({ queryKey: categoryQueryKeys.categories(communityId) });
        void queries.invalidateQueries({ queryKey: queryKeys.channels(communityId) });
      }
    },
  });
}

export function useConversationNotificationSettings(conversationId?: string) {
  const { api, ready } = useAppData();
  return useQuery({
    queryKey: notificationQueryKeys.conversationSettings(conversationId),
    queryFn: ({ signal }) =>
      api.get<ConversationNotificationSettings>(
        `/conversations/${conversationId}/notification-settings`,
        { signal },
      ),
    enabled: ready && Boolean(conversationId),
  });
}

export function useUpdateConversationNotificationSettings(conversationId?: string) {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      notification_mode?: ScopedNotificationMode;
      is_muted?: boolean;
      duration_minutes?: number;
    }) => {
      if (!ready || !conversationId) throw new ApiError("unauthorized");
      return api.patch<ConversationNotificationSettings>(
        `/conversations/${conversationId}/notification-settings`,
        payload,
      );
    },
    onSuccess: (updated) => {
      queries.setQueryData(notificationQueryKeys.conversationSettings(conversationId), updated);
      void queries.invalidateQueries({ queryKey: notificationQueryKeys.readStates });
    },
  });
}

export function useThreadNotificationSettings(threadId?: string) {
  const { api, ready } = useAppData();
  return useQuery({
    queryKey: notificationQueryKeys.threadSettings(threadId),
    queryFn: ({ signal }) =>
      api.get<ThreadNotificationSettings>(`/threads/${threadId}/notification-settings`, {
        signal,
      }),
    enabled: ready && Boolean(threadId),
  });
}

export function useUpdateThreadNotificationSettings(threadId?: string) {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      notification_mode?: ScopedNotificationMode;
      is_muted?: boolean;
      duration_minutes?: number;
    }) => {
      if (!ready || !threadId) throw new ApiError("unauthorized");
      return api.patch<ThreadNotificationSettings>(
        `/threads/${threadId}/notification-settings`,
        payload,
      );
    },
    onSuccess: (updated) => {
      queries.setQueryData(notificationQueryKeys.threadSettings(threadId), updated);
    },
  });
}

export function useMarkChannelRead() {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({
      channelId,
      lastReadMessageId,
    }: {
      channelId: string;
      communityId?: string;
      lastReadMessageId?: string;
    }) => {
      if (!ready) throw new ApiError("unauthorized");
      return api.post<void>(
        `/channels/${channelId}/read`,
        lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {},
      );
    },
    onMutate: ({ channelId, communityId, lastReadMessageId }) => {
      applyUnreadUpdatedToCache(queries, {
        scope_type: "channel",
        scope_id: channelId,
        community_id: communityId,
        has_unread: false,
        mention_count: 0,
        last_read_message_id: lastReadMessageId ?? null,
      });
    },
  });
}

export function useMarkCommunityRead() {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (communityId: string) => {
      if (!ready) throw new ApiError("unauthorized");
      return api.post<void>(`/communities/${communityId}/read`, {});
    },
    onMutate: (communityId) => {
      applyUnreadUpdatedToCache(queries, {
        scope_type: "community",
        scope_id: communityId,
        community_id: communityId,
        has_unread: false,
        mention_count: 0,
      });
    },
  });
}

export function useMarkConversationRead() {
  const { api, ready } = useAppData();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({
      conversationId,
      lastReadMessageId,
    }: {
      conversationId: string;
      lastReadMessageId?: string;
    }) => {
      if (!ready) throw new ApiError("unauthorized");
      return api.post<void>(
        `/conversations/${conversationId}/read`,
        lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {},
      );
    },
    onMutate: ({ conversationId, lastReadMessageId }) => {
      applyUnreadUpdatedToCache(queries, {
        scope_type: "conversation",
        scope_id: conversationId,
        has_unread: false,
        mention_count: 0,
        last_read_message_id: lastReadMessageId ?? null,
      });
    },
  });
}

export function useMarkThreadRead() {
  const { api, ready } = useAppData();
  return useMutation({
    mutationFn: ({
      threadId,
      lastReadMessageId,
    }: {
      threadId: string;
      lastReadMessageId?: string;
    }) => {
      if (!ready) throw new ApiError("unauthorized");
      return api.post<void>(
        `/threads/${threadId}/read`,
        lastReadMessageId ? { last_read_message_id: lastReadMessageId } : {},
      );
    },
  });
}

/**
 * Marks the currently active channel or conversation as read only when the browser tab
 * is visible and focused, and automatically re-evaluates when the user returns focus
 * or switches back to the tab.
 */
export function useAutoMarkRead(shouldMarkRead: boolean, onMarkRead: () => void): void {
  const cbRef = useRef(onMarkRead);
  useEffect(() => {
    cbRef.current = onMarkRead;
  }, [onMarkRead]);

  useEffect(() => {
    if (!shouldMarkRead) return;

    function tryMark() {
      if (typeof document === "undefined") return;
      if (document.visibilityState !== "visible") return;
      if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
      cbRef.current();
    }

    tryMark();
    if (typeof window === "undefined" || typeof document === "undefined") return;
    document.addEventListener("visibilitychange", tryMark);
    window.addEventListener("focus", tryMark);
    return () => {
      document.removeEventListener("visibilitychange", tryMark);
      window.removeEventListener("focus", tryMark);
    };
  }, [shouldMarkRead]);
}

/**
 * Applies a real-time `notification.unread_updated` event directly into the cached
 * `ReadStatesSnapshot` without triggering a full refetch.
 */
export function applyUnreadUpdatedToCache(
  queries: QueryClient,
  event: UnreadUpdatedEvent,
): void {
  queries.setQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates, (old) => {
    if (!old) return old;

    if (event.scope_type === "friends" && typeof event.pending_friend_requests === "number") {
      return {
        ...old,
        pending_friend_requests: event.pending_friend_requests,
      };
    }

    if (event.scope_type === "community" && event.community_id) {
      const targetIds = event.channel_ids ? new Set(event.channel_ids) : null;
      return {
        ...old,
        channels: old.channels.map((ch) =>
          ch.community_id === event.community_id && (!targetIds || targetIds.has(ch.channel_id))
            ? { ...ch, has_unread: false, mention_count: 0 }
            : ch,
        ),
      };
    }

    if (event.scope_type === "channel" && event.scope_id) {
      const idx = old.channels.findIndex((c) => c.channel_id === event.scope_id);
      if (idx === -1) {
        if (!event.community_id) return old;
        return {
          ...old,
          channels: [
            ...old.channels,
            {
              channel_id: event.scope_id,
              community_id: event.community_id,
              has_unread: Boolean(event.has_unread),
              mention_count: event.mention_count ?? event.mention_delta ?? 0,
              last_message_id: event.last_message_id ?? null,
              last_message_at: event.last_message_at ?? null,
              last_read_message_id: event.last_read_message_id ?? null,
              last_read_at: null,
              is_muted: false,
            },
          ],
        };
      }
      const next = [...old.channels];
      const cur = next[idx]!;
      // Prevent stale unread events from restoring an already-cleared channel badge.
      if (
        event.has_unread === true &&
        cur.last_read_at &&
        event.last_message_at &&
        event.last_message_at <= cur.last_read_at
      ) {
        return old;
      }
      next[idx] = {
        ...cur,
        has_unread: event.has_unread ?? cur.has_unread,
        mention_count:
          typeof event.mention_count === "number"
            ? Math.max(0, event.mention_count)
            : Math.max(0, cur.mention_count + (event.mention_delta ?? 0)),
        last_message_id:
          event.last_message_id !== undefined ? event.last_message_id : cur.last_message_id,
        last_message_at:
          event.last_message_at !== undefined ? event.last_message_at : cur.last_message_at,
        last_read_message_id:
          event.last_read_message_id !== undefined
            ? event.last_read_message_id
            : cur.last_read_message_id,
        last_read_at:
          event.last_read_at !== undefined
            ? event.last_read_at
            : event.has_unread === false
              ? new Date().toISOString()
              : cur.last_read_at,
      };
      return { ...old, channels: next };
    }

    if (event.scope_type === "conversation" && event.scope_id) {
      const idx = old.conversations.findIndex((c) => c.conversation_id === event.scope_id);
      if (idx === -1) {
        const created = {
          conversation_id: event.scope_id,
          type: event.conversation_type ?? "direct",
          display_name: event.display_name,
          avatar_url: event.avatar_url ?? null,
          other_user_id: event.other_user_id ?? null,
          has_unread: Boolean(event.has_unread),
          mention_count: Math.max(0, event.mention_count ?? event.mention_delta ?? 0),
          last_message_at: event.last_message_at ?? null,
          last_read_message_id: event.last_read_message_id ?? null,
          last_read_at: event.last_read_at ?? null,
          is_muted: false,
          muted_until: null,
          notification_mode: "all" as const,
        };
        return {
          ...old,
          conversations: [created, ...old.conversations],
        };
      }
      const next = [...old.conversations];
      const cur = next[idx]!;
      // Prevent stale unread events from restoring an already-cleared DM shortcut.
      if (
        event.has_unread === true &&
        cur.last_read_at &&
        event.last_message_at &&
        event.last_message_at <= cur.last_read_at
      ) {
        return old;
      }
      next[idx] = {
        ...cur,
        type: event.conversation_type ?? cur.type,
        display_name: event.display_name ?? cur.display_name,
        avatar_url: event.avatar_url !== undefined ? event.avatar_url : cur.avatar_url,
        other_user_id: event.other_user_id !== undefined ? event.other_user_id : cur.other_user_id,
        has_unread: event.has_unread ?? cur.has_unread,
        mention_count:
          typeof event.mention_count === "number"
            ? Math.max(0, event.mention_count)
            : Math.max(0, cur.mention_count + (event.mention_delta ?? 0)),
        last_message_at:
          event.last_message_at !== undefined ? event.last_message_at : cur.last_message_at,
        last_read_message_id:
          event.last_read_message_id !== undefined
            ? event.last_read_message_id
            : cur.last_read_message_id,
        last_read_at:
          event.last_read_at !== undefined
            ? event.last_read_at
            : event.has_unread === false
              ? new Date().toISOString()
              : cur.last_read_at,
      };
      next.sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
      return { ...old, conversations: next };
    }

    return old;
  });
}
