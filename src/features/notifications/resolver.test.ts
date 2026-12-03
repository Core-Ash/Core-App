import { describe, expect, it } from "vitest";
import {
  isMuteActive,
  resolveChannelVisualState,
  resolveServerVisualState,
} from "./resolver";
import type { ChannelReadState } from "./types";

describe("Exact Indicator Matrix (resolveChannelVisualState)", () => {
  it("All Messages, ordinary message -> pill=true, badge=false, popup=true, sound=true", () => {
    const res = resolveChannelVisualState({
      effectiveMode: "all",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      channelMuted: false,
      serverMuted: false,
    });
    expect(res.hasUnreadMessages).toBe(true);
    expect(res.showUnreadServerPill).toBe(true);
    expect(res.showMentionBadge).toBe(false);
    expect(res.showDesktopPopup).toBe(true);
    expect(res.playNotificationSound).toBe(true);
  });

  it("Only @mentions, ordinary message -> pill=true, badge=false, popup=false, sound=false", () => {
    const res = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      channelMuted: false,
      serverMuted: false,
    });
    expect(res.showUnreadServerPill).toBe(true);
    expect(res.showMentionBadge).toBe(false);
    expect(res.showDesktopPopup).toBe(false);
    expect(res.playNotificationSound).toBe(false);
  });

  it("Only @mentions, direct mention -> pill=true, badge=true, popup=true, sound=true", () => {
    const res = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 1,
      isDirectMention: true,
      channelMuted: false,
      serverMuted: false,
    });
    expect(res.showUnreadServerPill).toBe(true);
    expect(res.showMentionBadge).toBe(true);
    expect(res.unreadMentionCount).toBe(1);
    expect(res.showDesktopPopup).toBe(true);
    expect(res.playNotificationSound).toBe(true);
  });

  it("Nothing, ordinary message and direct mention -> pill=true, badge=false, popup=false, sound=false", () => {
    const ordinary = resolveChannelVisualState({
      effectiveMode: "nothing",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      channelMuted: false,
      serverMuted: false,
    });
    expect(ordinary.showUnreadServerPill).toBe(true);
    expect(ordinary.showMentionBadge).toBe(false);
    expect(ordinary.showDesktopPopup).toBe(false);
    expect(ordinary.playNotificationSound).toBe(false);

    const mention = resolveChannelVisualState({
      effectiveMode: "nothing",
      hasUnreadMessages: true,
      unreadMentionCount: 1,
      isDirectMention: true,
      channelMuted: false,
      serverMuted: false,
    });
    expect(mention.showUnreadServerPill).toBe(true);
    expect(mention.showMentionBadge).toBe(false);
    expect(mention.unreadMentionCount).toBe(0);
    expect(mention.showDesktopPopup).toBe(false);
    expect(mention.playNotificationSound).toBe(false);
  });

  it("Channel muted, ordinary message and direct mention -> pill=false, badge=false, popup=false, sound=false", () => {
    const ordinary = resolveChannelVisualState({
      effectiveMode: "all",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      channelMuted: true,
      serverMuted: false,
    });
    expect(ordinary.hasUnreadMessages).toBe(true);
    expect(ordinary.showUnreadServerPill).toBe(false);
    expect(ordinary.showMentionBadge).toBe(false);
    expect(ordinary.showDesktopPopup).toBe(false);
    expect(ordinary.playNotificationSound).toBe(false);

    const mention = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 2,
      isDirectMention: true,
      channelMuted: true,
      serverMuted: false,
    });
    expect(mention.hasUnreadMessages).toBe(true);
    expect(mention.showUnreadServerPill).toBe(false);
    expect(mention.showMentionBadge).toBe(false);
    expect(mention.unreadMentionCount).toBe(0);
    expect(mention.showDesktopPopup).toBe(false);
    expect(mention.playNotificationSound).toBe(false);
  });

  it("Server muted -> ordinary=all false; direct mention / @everyone -> pill=false, badge=true (unless suppressed), popup=false", () => {
    const ordinary = resolveChannelVisualState({
      effectiveMode: "all",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      channelMuted: false,
      serverMuted: true,
    });
    expect(ordinary.showUnreadServerPill).toBe(false);
    expect(ordinary.showMentionBadge).toBe(false);
    expect(ordinary.showDesktopPopup).toBe(false);
    expect(ordinary.playNotificationSound).toBe(false);

    const directMention = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 1,
      isDirectMention: true,
      channelMuted: false,
      serverMuted: true,
    });
    expect(directMention.showUnreadServerPill).toBe(false);
    expect(directMention.showMentionBadge).toBe(true);
    expect(directMention.showDesktopPopup).toBe(false);
    expect(directMention.playNotificationSound).toBe(false);

    const everyoneAllowed = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      isEveryoneOrHere: true,
      suppressEveryone: false,
      channelMuted: false,
      serverMuted: true,
    });
    expect(everyoneAllowed.showUnreadServerPill).toBe(false);
    expect(everyoneAllowed.showMentionBadge).toBe(true);
    expect(everyoneAllowed.showDesktopPopup).toBe(false);

    const everyoneSuppressed = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 0,
      isEveryoneOrHere: true,
      suppressEveryone: true,
      channelMuted: false,
      serverMuted: true,
    });
    expect(everyoneSuppressed.showMentionBadge).toBe(false);
  });

  it("Direct mention with DND active -> pill=true, badge=true, popup=false, sound=false", () => {
    const res = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 1,
      isDirectMention: true,
      channelMuted: false,
      serverMuted: false,
      statusPreference: "busy",
    });
    expect(res.showUnreadServerPill).toBe(true);
    expect(res.showMentionBadge).toBe(true);
    expect(res.showDesktopPopup).toBe(false);
    expect(res.playNotificationSound).toBe(false);
  });

  it("Expired temporary mute stops suppressing indicators automatically", () => {
    const now = Date.parse("2026-12-03T10:00:00Z");
    expect(isMuteActive(true, "2026-12-03T09:59:59Z", now)).toBe(false);
    expect(isMuteActive(true, "2026-12-03T10:15:00Z", now)).toBe(true);
    expect(isMuteActive(true, null, now)).toBe(true);

    const res = resolveChannelVisualState({
      effectiveMode: "mentions",
      hasUnreadMessages: true,
      unreadMentionCount: 1,
      isDirectMention: true,
      channelMuted: true,
      channelMutedUntil: "2026-12-03T09:00:00Z",
      serverMuted: false,
      nowMs: now,
    });
    expect(res.isMuted).toBe(false);
    expect(res.showUnreadServerPill).toBe(true);
    expect(res.showMentionBadge).toBe(true);
    expect(res.showDesktopPopup).toBe(true);
  });
});

describe("Mixed server states (Dragons Den example)", () => {
  const mkChannel = (
    id: string,
    hasUnread: boolean,
    mentions: number,
    channelMuted: boolean,
  ): ChannelReadState => ({
    channel_id: id,
    community_id: "dragons-den",
    has_unread: hasUnread,
    mention_count: mentions,
    last_message_id: null,
    last_message_at: null,
    last_read_message_id: null,
    last_read_at: null,
    is_muted: channelMuted,
    is_channel_muted: channelMuted,
  });

  it("aggregates unread pill and mention badge independently and clears step-by-step", () => {
    // Initial: #general (3 ordinary unread), #announcements (2 mentions), #memes (10 unread, muted)
    const initial = [
      mkChannel("general", true, 0, false),
      mkChannel("announcements", true, 2, false),
      mkChannel("memes", true, 0, true),
    ];
    const s1 = resolveServerVisualState(initial, false, false);
    expect(s1.showUnreadServerPill).toBe(true);
    expect(s1.showMentionBadge).toBe(true);
    expect(s1.unreadMentionCount).toBe(2);

    // After reading #announcements: red badge disappears, white pill remains from #general
    const afterAnnouncements = [
      mkChannel("general", true, 0, false),
      mkChannel("announcements", false, 0, false),
      mkChannel("memes", true, 0, true),
    ];
    const s2 = resolveServerVisualState(afterAnnouncements, false, false);
    expect(s2.showUnreadServerPill).toBe(true);
    expect(s2.showMentionBadge).toBe(false);
    expect(s2.unreadMentionCount).toBe(0);

    // After reading #general: white pill disappears, even though muted #memes still has unread messages
    const afterGeneral = [
      mkChannel("general", false, 0, false),
      mkChannel("announcements", false, 0, false),
      mkChannel("memes", true, 0, true),
    ];
    const s3 = resolveServerVisualState(afterGeneral, false, false);
    expect(s3.hasUnreadMessages).toBe(true);
    expect(s3.showUnreadServerPill).toBe(false);
    expect(s3.showMentionBadge).toBe(false);
  });

  it("muted server suppresses white pill but retains eligible mention badges from unmuted channels", () => {
    const channels = [
      mkChannel("general", true, 0, false),
      mkChannel("announcements", true, 2, false),
      mkChannel("muted-ch", true, 5, true),
    ];
    const res = resolveServerVisualState(channels, true, false);
    expect(res.isMuted).toBe(true);
    expect(res.showUnreadServerPill).toBe(false);
    expect(res.showMentionBadge).toBe(true);
    // Muted channel's 5 mentions are excluded; unmuted #announcements' 2 mentions remain
    expect(res.unreadMentionCount).toBe(2);
  });
});
