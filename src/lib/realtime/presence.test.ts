import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PresenceStore } from "./presence";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("presence store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function connected() {
    const store = new PresenceStore();
    const sent: [string, unknown][] = [];
    store.connected((type, data) => { sent.push([type, data]); return true; });
    return { store, sent };
  }

  it("batches reference-counted interest and unsubscribes only after the last release", () => {
    const { store, sent } = connected();
    const r1 = store.watch(A), r2 = store.watch(A), r3 = store.watch(B);
    vi.advanceTimersByTime(60);
    expect(sent).toEqual([["presence.subscribe", { user_ids: [A, B] }]]);
    r1(); r1();
    vi.advanceTimersByTime(60);
    expect(sent).toHaveLength(1);
    r2(); r3();
    vi.advanceTimersByTime(60);
    expect(sent[1]).toEqual(["presence.unsubscribe", { user_ids: [A, B] }]);
  });

  it("orders snapshots and updates by server sequence and ignores unwatched users", () => {
    const { store } = connected();
    store.watch(A);
    store.handle("presence.updated", 10, { user_id: A, status: "away" });
    // A snapshot taken before that update (as_of 9) must not overwrite it.
    store.handle("presence.snapshot", 11, { as_of: 9, statuses: { [A]: "online" } });
    expect(store.get(A)).toBe("away");
    store.handle("presence.updated", 12, { user_id: A, status: "busy" });
    store.handle("presence.updated", 8, { user_id: A, status: "online" });
    expect(store.get(A)).toBe("busy");
    store.handle("presence.updated", 13, { user_id: B, status: "online" });
    expect(store.get(B)).toBeUndefined();
    store.handle("presence.updated", 14, { user_id: A, status: "invisible" });
    expect(store.get(A)).toBe("busy");
  });

  it("deduplicates equal statuses without notifying listeners", () => {
    const { store } = connected();
    store.watch(A);
    store.handle("presence.updated", 1, { user_id: A, status: "online" });
    const listener = vi.fn();
    store.subscribe(listener);
    store.handle("presence.updated", 2, { user_id: A, status: "online" });
    expect(listener).not.toHaveBeenCalled();
  });

  it("drops live data on disconnect and resubscribes everything after reconnect", () => {
    const { store } = connected();
    store.watch(A); store.watch(B);
    vi.advanceTimersByTime(60);
    store.handle("presence.updated", 5, { user_id: A, status: "online" });
    store.handle("presence.self", 6, { preference: "invisible", status: "offline" });
    expect(store.getSelf()).toEqual({ preference: "invisible", status: "offline" });
    store.disconnected();
    expect(store.get(A)).toBeUndefined();
    expect(store.getSelf()).toBeNull();
    const sent: [string, unknown][] = [];
    store.connected((type, data) => { sent.push([type, data]); return true; });
    expect(sent).toEqual([["presence.subscribe", { user_ids: [A, B] }]]);
    // Sequence numbers restart with a new backend process.
    store.handle("presence.updated", 1, { user_id: A, status: "away" });
    expect(store.get(A)).toBe("away");
  });

  it("rejects malformed presence payloads", () => {
    const { store } = connected();
    store.watch(A);
    expect(store.handle("presence.updated", 1, null)).toBe(true);
    store.handle("presence.self", 2, { preference: "offline", status: "online" });
    expect(store.getSelf()).toBeNull();
    expect(store.handle("message.created", 3, {})).toBe(false);
  });
});
