import { useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { RealtimeContext } from "./context";
import type { PresenceStatus, PresenceStore, SelfPresence } from "./presence";

const noop = () => () => undefined;
const zero = () => 0;

function usePresenceRevision(store: PresenceStore | undefined) {
  return useSyncExternalStore(store?.subscribe ?? noop, store?.getRevision ?? zero, zero);
}

/** True while presence is live (realtime connected); otherwise statuses are unknown. */
export function usePresenceAvailable() {
  const realtime = useContext(RealtimeContext);
  return realtime?.state === "connected";
}

/**
 * Watches one user's public status. `undefined` means unknown (no realtime, not yet
 * delivered), so callers can avoid showing a misleading "offline".
 */
export function usePresence(userId: string | undefined): PresenceStatus | undefined {
  const store = useContext(RealtimeContext)?.presence;
  usePresenceRevision(store);
  useEffect(() => (store && userId ? store.watch(userId) : undefined), [store, userId]);
  return userId ? store?.get(userId) : undefined;
}

/** Watches many users at once (member and friend lists). */
export function usePresenceList(userIds: readonly string[]) {
  const store = useContext(RealtimeContext)?.presence;
  const revision = usePresenceRevision(store);
  const key = userIds.join(",");
  useEffect(() => {
    if (!store || !key) return;
    const releases = key.split(",").map((id) => store.watch(id));
    return () => releases.forEach((release) => release());
  }, [store, key]);
  return useMemo(
    () => ({ revision, get: (id: string) => store?.get(id) }),
    [store, revision],
  );
}

/** The signed-in user's own preference and public status (owner-only data). */
export function useSelfPresence(): SelfPresence | null {
  const store = useContext(RealtimeContext)?.presence;
  usePresenceRevision(store);
  return store?.getSelf() ?? null;
}

export function usePresenceStore() {
  return useContext(RealtimeContext)?.presence ?? null;
}
