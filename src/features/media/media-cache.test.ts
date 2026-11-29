import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMediaRefreshScheduler, invalidateMediaQueries } from "./media-cache";

function client() {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  const fetched: string[] = [];
  const active = (key: string[]) => {
    const observer = new QueryObserver(queries, { queryKey: key, queryFn: async () => { fetched.push(key.join("/")); return key; } });
    return observer.subscribe(() => undefined);
  };
  return { queries, fetched, active };
}

describe("media cache refresh", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("refetches only on-screen queries that embed images, never unrelated data", async () => {
    const { queries, fetched, active } = client();
    for (const key of [["members", "c1"], ["messages", "ch1"], ["profile"], ["channels", "c1"], ["mention-notifications"], ["server-roles", "c1"]]) active(key);
    queries.setQueryData(["messages", "other-channel"], []);
    await vi.runAllTimersAsync();
    fetched.length = 0;
    await invalidateMediaQueries(queries);
    expect(fetched.sort()).toEqual(["members/c1", "messages/ch1", "profile"]);
    // Off-screen histories are only marked stale, not refetched.
    expect(queries.getQueryCache().find({ queryKey: ["messages", "other-channel"] })?.isStale()).toBe(true);
    expect(queries.getQueryCache().find({ queryKey: ["channels", "c1"] })?.isStale()).toBe(false);
  });

  it("coalesces a burst of media events into one jittered refresh", async () => {
    const { queries, fetched, active } = client();
    active(["profile"]);
    await vi.runAllTimersAsync();
    fetched.length = 0;
    const scheduler = createMediaRefreshScheduler(queries, { baseMs: 300, jitterMs: 2000, random: () => 0.5 });
    for (let i = 0; i < 20; i++) scheduler.schedule();
    await vi.advanceTimersByTimeAsync(1299);
    expect(fetched).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetched).toEqual(["profile"]);
  });
});
