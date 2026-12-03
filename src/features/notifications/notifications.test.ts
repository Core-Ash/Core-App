import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { notificationPresentation } from "@/features/presence/notifications";
import { applyUnreadUpdatedToCache, notificationQueryKeys } from "./api";
import { isViewingTarget, NotificationCoordinator } from "./coordinator";
import {
  formatNotificationBody,
  presentNotification,
  resolveNotificationTargetUrl,
} from "./desktop";
import {
  markAudioUnlockedForTests,
  playNotificationSound,
  resetSoundStateForTests,
} from "./sound";
import {
  DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
  type ReadStatesSnapshot,
  type RealtimeNotificationEvent,
} from "./types";

class MockNotification {
  static permission: NotificationPermission = "granted";
  static instances: MockNotification[] = [];
  title: string;
  options?: NotificationOptions;
  onclick: (() => void) | null = null;
  closed = false;

  constructor(title: string, options?: NotificationOptions) {
    this.title = title;
    this.options = options;
    MockNotification.instances.push(this);
  }

  close() {
    this.closed = true;
  }
}

class MockAudioContext {
  state = "running";
  currentTime = 0;
  destination = {};
  oscillatorsStarted = 0;

  resume() {
    return Promise.resolve();
  }

  createOscillator() {
    return {
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: () => {
        this.oscillatorsStarted++;
      },
      stop: vi.fn(),
    };
  }

  createGain() {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    };
  }
}

describe("Notification System", () => {
  const originalNotification = globalThis.Notification;
  const originalAudioContext = window.AudioContext;

  beforeEach(() => {
    MockNotification.instances = [];
    MockNotification.permission = "granted";
    globalThis.Notification = MockNotification as unknown as typeof Notification;
    window.AudioContext = MockAudioContext as unknown as typeof AudioContext;
    window.localStorage.clear();
    resetSoundStateForTests();
    markAudioUnlockedForTests();
  });

  afterEach(() => {
    globalThis.Notification = originalNotification;
    window.AudioContext = originalAudioContext;
    vi.restoreAllMocks();
  });

  const sampleDmEvent: RealtimeNotificationEvent = {
    id: "cmsg:1:user-a",
    type: "direct_message",
    title: "Ash",
    author_id: "user-ash",
    author_name: "Ash",
    body_preview: "Hey, are you joining the game?",
    conversation_id: "conv-123",
    conversation_type: "direct",
    message_id: "msg-1",
  };

  const sampleMentionEvent: RealtimeNotificationEvent = {
    id: "msg:2:user-a",
    type: "user_mention",
    title: "Dragons Den — #general",
    author_id: "user-ash",
    author_name: "Ash",
    body_preview: "@You check this out!",
    community_id: "comm-1",
    channel_id: "chan-9",
    message_id: "msg-2",
  };

  it("Scenario D: Do Not Disturb (busy) suppresses popups and sounds, while Invisible/Away/Online allow them", () => {
    const coord = new NotificationCoordinator("tab-1");
    const bgCtx = { isVisible: false, isFocused: false, pathname: "/app/friends", search: "" };

    const busyRes = presentNotification(sampleDmEvent, {
      coordinator: coord,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("busy"),
      focusContext: bgCtx,
      now: 10_000,
    });
    expect(busyRes.desktopShown).toBe(false);
    expect(busyRes.soundPlayed).toBe(false);
    expect(MockNotification.instances).toHaveLength(0);

    // Invisible still receives notifications normally
    const invRes = presentNotification(sampleDmEvent, {
      coordinator: coord,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("invisible"),
      focusContext: bgCtx,
      now: 12_000,
    });
    expect(invRes.desktopShown).toBe(true);
    expect(invRes.soundPlayed).toBe(true);
    expect(MockNotification.instances).toHaveLength(1);
    coord.close();
  });

  it("Scenario E: Active conversation suppresses desktop popup when focused on that conversation", () => {
    const coord = new NotificationCoordinator("tab-1");
    const activeDmCtx = {
      isVisible: true,
      isFocused: true,
      pathname: "/app/messages/conv-123",
      search: "",
    };
    expect(isViewingTarget(activeDmCtx, { conversationId: "conv-123" })).toBe(true);

    const res = presentNotification(sampleDmEvent, {
      coordinator: coord,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("online"),
      focusContext: activeDmCtx,
      now: 20_000,
    });
    expect(res.desktopShown).toBe(false);
    expect(res.soundPlayed).toBe(false);
    coord.close();
  });

  it("Scenario F: Multi-tab deduplication ensures only one tab presents a notification", () => {
    const tabA = new NotificationCoordinator("tab-A");
    const tabB = new NotificationCoordinator("tab-B");
    const bgCtx = { isVisible: false, isFocused: false, pathname: "/app", search: "" };

    const resA = presentNotification(sampleMentionEvent, {
      coordinator: tabA,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("online"),
      focusContext: bgCtx,
      now: 30_000,
    });
    const resB = presentNotification(sampleMentionEvent, {
      coordinator: tabB,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("online"),
      focusContext: bgCtx,
      now: 30_050,
    });

    expect(resA.claimed).toBe(true);
    expect(resA.desktopShown).toBe(true);
    expect(resB.claimed).toBe(false);
    expect(resB.desktopShown).toBe(false);
    expect(MockNotification.instances).toHaveLength(1);

    tabA.close();
    tabB.close();
  });

  it("Privacy mode hides message contents in desktop notifications", () => {
    const hiddenPrefs = {
      ...DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      hide_message_contents: true,
    };
    expect(formatNotificationBody(sampleDmEvent, hiddenPrefs)).toBe(
      "You have a new direct message.",
    );
    expect(formatNotificationBody(sampleMentionEvent, hiddenPrefs)).toBe(
      "You have a new notification.",
    );
    expect(
      formatNotificationBody(sampleDmEvent, DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES),
    ).toBe("Hey, are you joining the game?");
  });

  it("Clicking a desktop notification focuses the tab and navigates to the target conversation", () => {
    const coord = new NotificationCoordinator("tab-nav");
    const navigate = vi.fn();
    const focusSpy = vi.spyOn(window, "focus").mockImplementation(() => {});

    presentNotification(sampleMentionEvent, {
      coordinator: coord,
      preferences: DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
      presenceGate: notificationPresentation("online"),
      focusContext: { isVisible: false, isFocused: false, pathname: "/app/friends", search: "" },
      onNavigate: navigate,
      now: 40_000,
    });

    expect(MockNotification.instances).toHaveLength(1);
    const popup = MockNotification.instances[0]!;
    popup.onclick?.();

    expect(focusSpy).toHaveBeenCalled();
    expect(popup.closed).toBe(true);
    expect(navigate).toHaveBeenCalledWith("/app/communities/comm-1?channel=chan-9");
    expect(resolveNotificationTargetUrl(sampleDmEvent)).toBe("/app/messages/conv-123");
    coord.close();
  });

  it("Sound playback respects autoplay unlock and rapid-event cooldown", () => {
    resetSoundStateForTests();
    // Blocked before unlock
    expect(playNotificationSound("dm", { now: 10_000 })).toBe(false);

    markAudioUnlockedForTests();
    expect(playNotificationSound("dm", { now: 10_000 })).toBe(true);
    // Cooldown suppresses rapid duplicate within 1200ms
    expect(playNotificationSound("mention", { now: 10_500 })).toBe(false);
    // Allowed after cooldown
    expect(playNotificationSound("mention", { now: 11_500 })).toBe(true);
    // Force (Test Sound button) bypasses cooldown
    expect(playNotificationSound("friend_request", { force: true, now: 11_600 })).toBe(true);
  });

  it("applyUnreadUpdatedToCache updates channel, community, conversation, and friend badges in place", () => {
    const queries = new QueryClient();
    const initial: ReadStatesSnapshot = {
      channels: [
        {
          channel_id: "ch-1",
          community_id: "comm-1",
          has_unread: false,
          mention_count: 0,
          last_message_id: null,
          last_message_at: null,
          last_read_message_id: null,
          last_read_at: null,
          is_muted: false,
        },
      ],
      conversations: [
        {
          conversation_id: "conv-1",
          type: "direct",
          has_unread: false,
          mention_count: 0,
          last_message_at: null,
          last_read_message_id: null,
          last_read_at: null,
          is_muted: false,
          muted_until: null,
          notification_mode: "all",
        },
      ],
      muted_communities: [],
      pending_friend_requests: 0,
    };
    queries.setQueryData(notificationQueryKeys.readStates, initial);

    // Incoming mention in channel
    applyUnreadUpdatedToCache(queries, {
      scope_type: "channel",
      scope_id: "ch-1",
      community_id: "comm-1",
      has_unread: true,
      mention_count: 2,
    });
    let snap = queries.getQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates)!;
    expect(snap.channels[0]?.has_unread).toBe(true);
    expect(snap.channels[0]?.mention_count).toBe(2);

    // Mark community as read clears channel unread & mentions
    applyUnreadUpdatedToCache(queries, {
      scope_type: "community",
      scope_id: "comm-1",
      community_id: "comm-1",
      has_unread: false,
      mention_count: 0,
    });
    snap = queries.getQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates)!;
    expect(snap.channels[0]?.has_unread).toBe(false);
    expect(snap.channels[0]?.mention_count).toBe(0);

    // Incoming friend request updates pending count
    applyUnreadUpdatedToCache(queries, {
      scope_type: "friends",
      pending_friend_requests: 3,
    });
    snap = queries.getQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates)!;
    expect(snap.pending_friend_requests).toBe(3);

    // Incoming DM creates/updates shortcut metadata and sorts by latest activity
    applyUnreadUpdatedToCache(queries, {
      scope_type: "conversation",
      scope_id: "conv-new",
      conversation_type: "direct",
      display_name: "Josef",
      avatar_url: "https://cdn.example.com/josef.png",
      has_unread: true,
      mention_count: 1,
      last_message_at: "2026-12-03T02:00:00Z",
    });
    snap = queries.getQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates)!;
    expect(snap.conversations[0]?.conversation_id).toBe("conv-new");
    expect(snap.conversations[0]?.display_name).toBe("Josef");
    expect(snap.conversations[0]?.avatar_url).toBe("https://cdn.example.com/josef.png");

    // Marking DM as read clears unread & mention_count; stale older event cannot restore it
    applyUnreadUpdatedToCache(queries, {
      scope_type: "conversation",
      scope_id: "conv-new",
      has_unread: false,
      mention_count: 0,
      last_read_at: "2026-12-03T02:01:00Z",
    });
    applyUnreadUpdatedToCache(queries, {
      scope_type: "conversation",
      scope_id: "conv-new",
      has_unread: true,
      mention_count: 1,
      last_message_at: "2026-12-03T02:00:00Z",
    });
    snap = queries.getQueryData<ReadStatesSnapshot>(notificationQueryKeys.readStates)!;
    const convNew = snap.conversations.find((c) => c.conversation_id === "conv-new")!;
    expect(convNew.has_unread).toBe(false);
    expect(convNew.mention_count).toBe(0);
  });
});
