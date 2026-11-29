/** Public statuses plus the owner-only `invisible` choice. */
export type PresenceStatus = "online" | "away" | "busy" | "offline" | "invisible";

export const STATUS_LABELS: Record<PresenceStatus, string> = {
  online: "Online",
  away: "Idle",
  busy: "Do Not Disturb",
  offline: "Offline",
  invisible: "Invisible",
};
