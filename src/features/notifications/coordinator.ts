/**
 * Cross-tab notification deduplication and active-conversation / focus awareness.
 *
 * Ensures that when one user has multiple Core tabs open, only a single tab
 * displays a desktop popup and plays a notification sound for a given event ID,
 * while every tab still receives authoritative unread/mention state updates.
 */

const CHANNEL_NAME = "core-notifications-v1";
const CLAIM_PREFIX = "core:notif-claim:";
const MAX_RECENT_IDS = 256;
const CLAIM_TTL_MS = 15_000;

export class NotificationCoordinator {
  private readonly tabId: string;
  private readonly seenIds = new Set<string>();
  private channel: BroadcastChannel | null = null;

  constructor(tabId?: string) {
    this.tabId =
      tabId ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`);

    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event: MessageEvent) => {
          const data = event.data as { type?: string; id?: string; tabId?: string } | null;
          if (data?.type === "claimed" && typeof data.id === "string" && data.tabId !== this.tabId) {
            this.remember(data.id);
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private remember(id: string): void {
    this.seenIds.add(id);
    if (this.seenIds.size > MAX_RECENT_IDS) {
      const oldest = this.seenIds.values().next().value;
      if (oldest !== undefined) this.seenIds.delete(oldest);
    }
  }

  /**
   * Attempts to claim presentation ownership of a notification event across all open tabs.
   * Returns `true` if this tab should present the desktop popup/sound, `false` if already
   * presented by this tab or another tab.
   */
  claim(eventId: string, now = Date.now()): boolean {
    if (!eventId) return false;
    if (this.seenIds.has(eventId)) return false;

    // Cross-tab synchronous claim via localStorage (works even before BroadcastChannel delivers)
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const key = `${CLAIM_PREFIX}${eventId}`;
        const existingRaw = window.localStorage.getItem(key);
        if (existingRaw) {
          const parsed = JSON.parse(existingRaw) as { tabId?: string; at?: number };
          if (parsed.tabId !== this.tabId && typeof parsed.at === "number" && now - parsed.at < CLAIM_TTL_MS) {
            this.remember(eventId);
            return false;
          }
        }
        window.localStorage.setItem(key, JSON.stringify({ tabId: this.tabId, at: now }));
        // Re-read to reduce race window between simultaneous tabs
        const verifyRaw = window.localStorage.getItem(key);
        if (verifyRaw) {
          const verified = JSON.parse(verifyRaw) as { tabId?: string };
          if (verified.tabId !== this.tabId) {
            this.remember(eventId);
            return false;
          }
        }
        this.pruneStaleClaims(now);
      } catch {
        // Storage may be unavailable in private/sandboxed contexts; fall back to memory + BroadcastChannel.
      }
    }

    this.remember(eventId);
    try {
      this.channel?.postMessage({ type: "claimed", id: eventId, tabId: this.tabId });
    } catch {
      // Ignore BroadcastChannel post errors
    }
    return true;
  }

  private pruneStaleClaims(now: number): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      const staleKeys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k || !k.startsWith(CLAIM_PREFIX)) continue;
        const raw = window.localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as { at?: number };
        if (typeof parsed.at !== "number" || now - parsed.at >= CLAIM_TTL_MS) {
          staleKeys.push(k);
        }
      }
      for (const k of staleKeys) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  close(): void {
    try {
      this.channel?.close();
    } catch {
      // Ignore close errors
    }
    this.channel = null;
  }
}

export interface BrowserFocusContext {
  isVisible: boolean;
  isFocused: boolean;
  pathname: string;
  search: string;
}

export function getBrowserFocusContext(): BrowserFocusContext {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { isVisible: false, isFocused: false, pathname: "", search: "" };
  }
  return {
    isVisible: document.visibilityState === "visible",
    isFocused: typeof document.hasFocus === "function" ? document.hasFocus() : document.visibilityState === "visible",
    pathname: window.location.pathname,
    search: window.location.search,
  };
}

/**
 * Checks whether the current browser tab is actively viewing the notification's target conversation/channel.
 */
export function isViewingTarget(
  ctx: BrowserFocusContext,
  target: { communityId?: string; channelId?: string; conversationId?: string },
): boolean {
  if (!ctx.isVisible || !ctx.isFocused) return false;
  if (target.conversationId) {
    return ctx.pathname === `/app/messages/${target.conversationId}`;
  }
  if (target.channelId) {
    const params = new URLSearchParams(ctx.search);
    const activeChannel = params.get("channel");
    if (activeChannel && activeChannel === target.channelId) {
      return true;
    }
  }
  return false;
}
