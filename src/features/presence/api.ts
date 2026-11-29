import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppData } from "@/app/app-data-context";
import { ApiError } from "@/lib/api/errors";
import { isPresenceStatus, isStatusPreference, type PresenceStatus, type StatusPreference } from "@/lib/realtime/presence";
import { usePresenceStore, useSelfPresence } from "@/lib/realtime/use-presence";
import type { PresenceStatus as BadgeStatus } from "@/components/ui/status-indicator";

export interface MyStatus { selected_status: StatusPreference; effective_status: PresenceStatus }
const key = ["my-status"] as const;

function parseMyStatus(value: unknown): MyStatus {
  const v = value as Partial<MyStatus> | null;
  if (!v || !isStatusPreference(v.selected_status) || !isPresenceStatus(v.effective_status)) throw new ApiError("invalid_response");
  return { selected_status: v.selected_status, effective_status: v.effective_status };
}

/** The saved preference over HTTP; the fallback when realtime is not connected. */
export function useMyStatus() {
  const { api, ready } = useAppData();
  return useQuery({ queryKey: key, queryFn: async ({ signal }) => parseMyStatus(await api.get("/me/status", { signal })), enabled: ready, staleTime: 60_000 });
}

/** What others would see right after choosing `preference` (the server confirms). */
function predicted(preference: StatusPreference, current: PresenceStatus | undefined): PresenceStatus {
  if (preference === "invisible") return "offline";
  if (preference === "online") return current === "away" ? "away" : "online";
  return preference;
}

export function useSetStatus() {
  const { api, ready } = useAppData();
  const store = usePresenceStore();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (status: StatusPreference) => {
      if (!ready) throw new ApiError("unauthorized");
      return parseMyStatus(await api.patch("/me/status", { status }));
    },
    onMutate: (preference) => {
      const previous = store?.getSelf() ?? null;
      // Applied immediately; ordered `presence.self` events from the server then
      // settle the final state across every tab, so the HTTP response never
      // overwrites a newer change made elsewhere.
      if (previous) store?.setSelf({ preference, status: predicted(preference, previous.status) });
      return { previous };
    },
    onError: (_error, _preference, context) => {
      if (context?.previous && store?.getSelf()) store.setSelf(context.previous);
    },
    onSuccess: (data) => { queries.setQueryData(key, data); },
  });
}

/**
 * The signed-in user's own view: their chosen preference (including Invisible,
 * which nobody else can see) and the badge to draw for it.
 */
export function useOwnStatus(): { preference?: StatusPreference; badge?: BadgeStatus } {
  const self = useSelfPresence();
  const saved = useMyStatus();
  const preference = self?.preference ?? saved.data?.selected_status;
  if (!preference) return {};
  if (preference === "invisible") return { preference, badge: "invisible" };
  return { preference, badge: self ? self.status : preference };
}
