import type { NotificationPresentation } from "@/features/presence/notifications";
import {
  getBrowserFocusContext,
  isViewingTarget,
  type BrowserFocusContext,
  type NotificationCoordinator,
} from "./coordinator";
import { playNotificationSound, type SoundKind } from "./sound";
import type { GlobalNotificationPreferences, RealtimeNotificationEvent } from "./types";

export interface PresentNotificationOptions {
  coordinator: NotificationCoordinator;
  preferences: GlobalNotificationPreferences;
  presenceGate: NotificationPresentation;
  focusContext?: BrowserFocusContext;
  onNavigate?: (path: string) => void;
  now?: number;
}

export interface PresentationResult {
  claimed: boolean;
  desktopShown: boolean;
  soundPlayed: boolean;
}

export function resolveNotificationTargetUrl(event: RealtimeNotificationEvent): string {
  if (event.conversation_id) {
    return `/app/messages/${event.conversation_id}`;
  }
  if (event.community_id && event.channel_id) {
    return `/app/communities/${event.community_id}?channel=${encodeURIComponent(event.channel_id)}`;
  }
  if (event.type === "friend_request" || event.type === "friend_request_accepted") {
    return "/app/friends";
  }
  return "/app";
}

export function formatNotificationBody(
  event: RealtimeNotificationEvent,
  preferences: GlobalNotificationPreferences,
): string {
  const showPreview =
    preferences.message_previews_enabled && !preferences.hide_message_contents;

  if (!showPreview) {
    if (event.type === "direct_message" || event.type === "group_direct_message") {
      return "You have a new direct message.";
    }
    if (event.type === "friend_request") {
      return "You have a new friend request.";
    }
    if (event.type === "friend_request_accepted") {
      return "Your friend request was accepted.";
    }
    return "You have a new notification.";
  }

  if (event.body_preview) {
    if (event.type === "friend_request" || event.type === "friend_request_accepted") {
      return event.body_preview;
    }
    if (event.author_name && event.type !== "direct_message") {
      return `${event.author_name}: ${event.body_preview}`;
    }
    return event.body_preview;
  }

  return "Sent a message";
}

function selectSoundKind(type: RealtimeNotificationEvent["type"]): SoundKind {
  switch (type) {
    case "direct_message":
    case "group_direct_message":
      return "dm";
    case "user_mention":
    case "role_mention":
    case "everyone_mention":
    case "here_mention":
    case "message_reply":
      return "mention";
    case "friend_request":
    case "friend_request_accepted":
      return "friend_request";
    default:
      return "message";
  }
}

function isSoundAllowedForType(
  type: RealtimeNotificationEvent["type"],
  prefs: GlobalNotificationPreferences,
): boolean {
  if (!prefs.sounds_enabled) return false;
  switch (type) {
    case "direct_message":
    case "group_direct_message":
      return prefs.dm_sounds_enabled;
    case "user_mention":
    case "role_mention":
    case "everyone_mention":
    case "here_mention":
    case "message_reply":
      return prefs.mention_sounds_enabled;
    case "friend_request":
    case "friend_request_accepted":
      return prefs.friend_request_enabled;
    default:
      return true;
  }
}

/**
 * Evaluates frontend presentation context (DND, global preferences, active conversation,
 * browser focus, cross-tab deduplication) and displays a browser notification popup
 * and/or plays a notification sound when eligible.
 */
export function presentNotification(
  event: RealtimeNotificationEvent,
  options: PresentNotificationOptions,
): PresentationResult {
  const { coordinator, preferences, presenceGate, onNavigate, now } = options;
  const ctx = options.focusContext ?? getBrowserFocusContext();

  // Friend request global toggle
  if (
    (event.type === "friend_request" || event.type === "friend_request_accepted") &&
    !preferences.friend_request_enabled
  ) {
    return { claimed: false, desktopShown: false, soundPlayed: false };
  }

  // Do Not Disturb suppression (purely presentational; unread/mention updates already occurred)
  const suppressedByDnd = preferences.suppress_in_dnd && !presenceGate.desktopPopups;
  if (suppressedByDnd) {
    return { claimed: false, desktopShown: false, soundPlayed: false };
  }

  // Active conversation suppression
  const viewingTarget = isViewingTarget(ctx, {
    communityId: event.community_id,
    channelId: event.channel_id,
    conversationId: event.conversation_id,
  });
  if (preferences.suppress_active_conversation && viewingTarget) {
    return { claimed: false, desktopShown: false, soundPlayed: false };
  }

  // Optional suppress when any Core window is focused
  if (preferences.suppress_when_focused && ctx.isVisible && ctx.isFocused) {
    return { claimed: false, desktopShown: false, soundPlayed: false };
  }

  // Multi-tab deduplication claim
  const claimed = coordinator.claim(event.id, now);
  if (!claimed) {
    return { claimed: false, desktopShown: false, soundPlayed: false };
  }

  let desktopShown = false;
  if (
    preferences.desktop_enabled &&
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    try {
      const showPreview =
        preferences.message_previews_enabled && !preferences.hide_message_contents;
      const title = showPreview ? `Core — ${event.title}` : "Core";
      const body = formatNotificationBody(event, preferences);
      const notification = new Notification(title, {
        body,
        tag: event.id,
        silent: true, // Core plays its own controlled sound to avoid double audio
      });
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus restrictions
        }
        notification.close();
        if (onNavigate) {
          onNavigate(resolveNotificationTargetUrl(event));
        }
      };
      desktopShown = true;
    } catch {
      desktopShown = false;
    }
  }

  let soundPlayed = false;
  if (presenceGate.sounds && isSoundAllowedForType(event.type, preferences)) {
    soundPlayed = playNotificationSound(selectSoundKind(event.type), { now });
  }

  return { claimed, desktopShown, soundPlayed };
}
