import type { QueryClient } from "@tanstack/react-query";

/**
 * Queries whose payloads embed avatar, banner or server-icon URLs. Every backend
 * request is verified against Core-auth, so refreshing *everything* after a media
 * change (as `invalidateQueries()` would) multiplies across every related client
 * and can exhaust the auth service's rate limit. Only these are refreshed.
 */
const MEDIA_QUERY_ROOTS = new Set([
  "profile",
  "profile-media",
  "communities",
  "members",
  "relationships",
  "conversations",
  "server-settings",
  "messages",
  "thread-messages",
  "conversation-messages",
]);

/**
 * Marks matching queries stale; only those currently on screen refetch now
 * (one message history at most). Inactive ones refresh when next shown.
 */
export async function invalidateMediaQueries(queries: QueryClient) {
  await queries.invalidateQueries({
    predicate: (query) => MEDIA_QUERY_ROOTS.has(String(query.queryKey[0])),
    refetchType: "active",
  });
}

/**
 * Coalesces bursts of `media.updated` events into one narrow refresh, delayed by
 * a random jitter so the many clients receiving the same broadcast do not all
 * refetch (and re-verify their sessions) in the same instant.
 */
export function createMediaRefreshScheduler(queries: QueryClient, { baseMs = 300, jitterMs = 2500, random = Math.random } = {}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    schedule() {
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; void invalidateMediaQueries(queries); }, baseMs + Math.floor(random() * jitterMs));
    },
    cancel() { clearTimeout(timer); timer = undefined; },
  };
}
