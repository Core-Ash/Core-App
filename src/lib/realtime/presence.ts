/** What other users see. Derived by the Rust backend from live connections. */
export type PresenceStatus = "online" | "away" | "busy" | "offline";
/** The account-wide choice, visible only to its owner. */
export type StatusPreference = "online" | "away" | "busy" | "invisible";
export interface SelfPresence { preference: StatusPreference; status: PresenceStatus }

const STATUSES: readonly string[] = ["online", "away", "busy", "offline"];
const PREFERENCES: readonly string[] = ["online", "away", "busy", "invisible"];
export const isPresenceStatus = (v: unknown): v is PresenceStatus => typeof v === "string" && STATUSES.includes(v);
export const isStatusPreference = (v: unknown): v is StatusPreference => typeof v === "string" && PREFERENCES.includes(v);

/** Matches the server's per-message batch limit. */
const BATCH = 100;
type Send = (type: string, data: unknown) => boolean;

/**
 * Reference-counted presence interest plus the latest statuses delivered by the
 * backend. Components declare which users they render; the store batches
 * `presence.subscribe`/`unsubscribe` and resubscribes after every reconnect.
 * Ordering uses the server's per-process `seq` (snapshots carry `as_of`), so a
 * snapshot can never overwrite a newer update. Nothing is persisted.
 */
export class PresenceStore {
  private statuses = new Map<string, PresenceStatus>();
  private order = new Map<string, number>();
  private interest = new Map<string, number>();
  private pending = { add: new Set<string>(), remove: new Set<string>() };
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private send: Send | null = null;
  private self: SelfPresence | null = null;
  private revision = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getRevision = () => this.revision;
  getSelf = () => this.self;
  /** `undefined` while unknown (not yet delivered for this connection). */
  get(userId: string): PresenceStatus | undefined { return this.statuses.get(userId); }

  private emit() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }

  /** Declares interest in a user's presence; returns the release function. */
  watch(userId: string) {
    const count = this.interest.get(userId) ?? 0;
    this.interest.set(userId, count + 1);
    if (count === 0) { this.pending.remove.delete(userId); this.pending.add.add(userId); this.schedule(); }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.interest.get(userId) ?? 1) - 1;
      if (left > 0) { this.interest.set(userId, left); return; }
      this.interest.delete(userId);
      this.pending.add.delete(userId);
      this.pending.remove.add(userId);
      this.schedule();
    };
  }

  private schedule() {
    if (this.flushTimer === undefined) this.flushTimer = setTimeout(() => this.flush(), 50);
  }

  private flush() {
    this.flushTimer = undefined;
    if (!this.send) return;
    const remove = [...this.pending.remove], add = [...this.pending.add];
    this.pending.remove.clear(); this.pending.add.clear();
    for (let i = 0; i < remove.length; i += BATCH) this.send("presence.unsubscribe", { user_ids: remove.slice(i, i + BATCH) });
    for (let i = 0; i < add.length; i += BATCH) this.send("presence.subscribe", { user_ids: add.slice(i, i + BATCH) });
    if (remove.length) {
      for (const id of remove) { this.statuses.delete(id); this.order.delete(id); }
      this.emit();
    }
  }

  /** A fresh connection: server state and `seq` restart, so resubscribe everything. */
  connected(send: Send) {
    this.send = send;
    this.statuses.clear();
    this.order.clear();
    this.pending.remove.clear();
    this.pending.add = new Set(this.interest.keys());
    clearTimeout(this.flushTimer);
    this.flush();
    this.emit();
  }

  /** Disconnected: statuses are no longer live; show nothing rather than stale data. */
  disconnected() {
    this.send = null;
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (this.statuses.size || this.self) { this.statuses.clear(); this.order.clear(); this.self = null; this.emit(); }
  }

  /** Optimistic own-preference update after a successful PATCH. */
  setSelf(self: SelfPresence) { this.self = self; this.emit(); }

  /** Applies a realtime event; returns whether it was a presence event. */
  handle(type: string, seq: number, data: unknown): boolean {
    if (!type.startsWith("presence.")) return false;
    const d = data as Record<string, unknown> | null;
    if (!d || typeof d !== "object") return true;
    if (type === "presence.self") {
      if (isStatusPreference(d.preference) && isPresenceStatus(d.status)) this.setSelf({ preference: d.preference, status: d.status });
    } else if (type === "presence.updated") {
      if (typeof d.user_id === "string" && isPresenceStatus(d.status) && this.apply(d.user_id, d.status, seq)) this.emit();
    } else if (type === "presence.snapshot") {
      const asOf = typeof d.as_of === "number" ? d.as_of : seq;
      let changed = false;
      for (const [id, status] of Object.entries((d.statuses ?? {}) as Record<string, unknown>)) {
        if (isPresenceStatus(status) && this.apply(id, status, asOf)) changed = true;
      }
      if (changed) this.emit();
    }
    return true;
  }

  private apply(id: string, status: PresenceStatus, seq: number) {
    if (!this.interest.has(id) || (this.order.get(id) ?? -1) >= seq) return false;
    this.order.set(id, seq);
    if (this.statuses.get(id) === status) return false;
    this.statuses.set(id, status);
    return true;
  }
}
