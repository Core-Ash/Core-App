import type { StatusPreference } from "@/lib/realtime/presence";
import type { ChannelReadState, ScopedNotificationMode } from "./types";

/**
 * Independent notification visual & presentation outputs.
 * Keeps underlying unread state strictly distinct from visible pills, badges, popups, and sounds.
 */
export interface NotificationVisualState {
  hasUnreadMessages: boolean;
  showUnreadServerPill: boolean;
  unreadMentionCount: number;
  showMentionBadge: boolean;
  showDesktopPopup: boolean;
  playNotificationSound: boolean;
  isMuted: boolean;
  mutedUntil: string | null;
}

export function isMuteActive(
  isMuted: boolean,
  mutedUntil: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!isMuted) return false;
  if (!mutedUntil) return true;
  const parsed = Date.parse(mutedUntil);
  if (Number.isNaN(parsed)) return true;
  return parsed > nowMs;
}

export interface ChannelMatrixInput {
  effectiveMode: ScopedNotificationMode;
  hasUnreadMessages: boolean;
  unreadMentionCount: number;
  isDirectMention?: boolean;
  isRoleMention?: boolean;
  isEveryoneOrHere?: boolean;
  suppressRoles?: boolean;
  suppressEveryone?: boolean;
  channelMuted: boolean;
  channelMutedUntil?: string | null;
  serverMuted: boolean;
  serverMutedUntil?: string | null;
  statusPreference?: StatusPreference;
  globalDesktopEnabled?: boolean;
  globalSoundsEnabled?: boolean;
  isActivelyViewing?: boolean;
  nowMs?: number;
}

/**
 * Resolves the exact Discord-style Core indicator matrix for a single channel event/state:
 * - All Messages + ordinary message: pill=true, badge=false, popup/sound=true
 * - Only @mentions + ordinary message: pill=true, badge=false, popup/sound=false
 * - Only @mentions + direct mention: pill=true, badge=true, popup/sound=true
 * - Nothing + ordinary/direct mention: pill=true, badge=false, popup/sound=false
 * - Channel muted + ordinary/direct mention: pill=false, badge=false, popup/sound=false
 * - Server muted + ordinary message: pill=false, badge=false, popup/sound=false
 * - Server muted + direct mention / @everyone (unless suppressed): pill=false, badge=true, popup/sound=false
 * - Direct mention with DND active: pill=true, badge=true, popup/sound=false
 */
export function resolveChannelVisualState(input: ChannelMatrixInput): NotificationVisualState {
  const nowMs = input.nowMs ?? Date.now();
  const chMuted = isMuteActive(input.channelMuted, input.channelMutedUntil, nowMs);
  const srvMuted = isMuteActive(input.serverMuted, input.serverMutedUntil, nowMs);
  const effectiveMuted = chMuted || srvMuted;
  const dnd = input.statusPreference === "busy";
  const desktopEnabled = input.globalDesktopEnabled ?? true;
  const soundsEnabled = input.globalSoundsEnabled ?? true;

  const hasEligibleMention =
    Boolean(input.isDirectMention) ||
    (Boolean(input.isRoleMention) && !input.suppressRoles) ||
    (Boolean(input.isEveryoneOrHere) && !input.suppressEveryone);

  const mentionCount =
    chMuted || input.effectiveMode === "nothing"
      ? 0
      : Math.max(
          0,
          input.unreadMentionCount > 0 ? input.unreadMentionCount : hasEligibleMention ? 1 : 0,
        );

  const showUnreadServerPill = input.hasUnreadMessages && !chMuted && !srvMuted;
  const showMentionBadge = mentionCount > 0;

  const alertEligible =
    !effectiveMuted &&
    !dnd &&
    !input.isActivelyViewing &&
    input.effectiveMode !== "nothing" &&
    (input.effectiveMode === "all" || hasEligibleMention || mentionCount > 0);

  return {
    hasUnreadMessages: input.hasUnreadMessages,
    showUnreadServerPill,
    unreadMentionCount: mentionCount,
    showMentionBadge,
    showDesktopPopup: alertEligible && desktopEnabled,
    playNotificationSound: alertEligible && soundsEnabled,
    isMuted: effectiveMuted,
    mutedUntil: chMuted
      ? (input.channelMutedUntil ?? null)
      : srvMuted
        ? (input.serverMutedUntil ?? null)
        : null,
  };
}

/**
 * Aggregates server-level sidebar visual state across all accessible channels in a server.
 * - Muted channels never contribute to the white unread pill OR the red mention badge.
 * - A muted server suppresses the white unread pill while retaining eligible mention badges
 *   from its unmuted channels.
 */
export function resolveServerVisualState(
  channels: ReadonlyArray<ChannelReadState>,
  serverMuted: boolean,
  isServerActive: boolean,
  nowMs = Date.now(),
): Pick<
  NotificationVisualState,
  "hasUnreadMessages" | "showUnreadServerPill" | "unreadMentionCount" | "showMentionBadge" | "isMuted"
> {
  let hasAnyUnread = false;
  let hasEligibleUnread = false;
  let totalMentions = 0;

  for (const ch of channels) {
    if (ch.has_unread) hasAnyUnread = true;
    const chMuted =
      ch.is_channel_muted !== undefined
        ? isMuteActive(ch.is_channel_muted, ch.muted_until, nowMs)
        : !serverMuted && isMuteActive(ch.is_muted, ch.muted_until, nowMs);

    if (chMuted) {
      // Explicitly muted channels contribute neither white unread pill nor mention badge.
      continue;
    }
    if (ch.has_unread) {
      hasEligibleUnread = true;
    }
    totalMentions += Math.max(0, ch.mention_count);
  }

  return {
    hasUnreadMessages: hasAnyUnread,
    showUnreadServerPill: hasEligibleUnread && !serverMuted && !isServerActive,
    unreadMentionCount: totalMentions,
    showMentionBadge: totalMentions > 0,
    isMuted: serverMuted,
  };
}
