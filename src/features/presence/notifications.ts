import type { StatusPreference } from "@/lib/realtime/presence";
import { useOwnStatus } from "./api";

export interface NotificationPresentation {
  /** Whether a desktop (OS) notification popup may be shown. */
  desktopPopups: boolean;
  /** Whether a notification sound may be played. */
  sounds: boolean;
}

/**
 * The single gate any notification presenter must consult before showing a desktop
 * popup or playing a sound. Do Not Disturb (`busy`) suppresses both. It is purely
 * presentational: message delivery, realtime events, unread counters and mention
 * tracking are never affected. Explicit per-user notification settings, once they
 * exist, should be combined with this (both must allow presentation).
 */
export function notificationPresentation(preference: StatusPreference | undefined): NotificationPresentation {
  const doNotDisturb = preference === "busy";
  return { desktopPopups: !doNotDisturb, sounds: !doNotDisturb };
}

export function useNotificationPresentation(): NotificationPresentation {
  return notificationPresentation(useOwnStatus().preference);
}
