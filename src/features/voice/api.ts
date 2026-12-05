import { skipToken, useQuery } from "@tanstack/react-query";
import { useAppData } from "@/app/app-data-context";
import type { ApiClient } from "@/lib/api/client";
import type {
  CommunityVoiceStates,
  VoiceChannelSnapshot,
  VoiceJoinGrant,
  VoiceMoveRequest,
  VoiceParticipantSnapshot,
} from "./types";

const isObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const bool = (v: unknown) => v === true;

export const voiceQueryKey = (communityId: string) => ["voice-states", communityId] as const;

export function parseJoinGrant(raw: unknown): VoiceJoinGrant {
  if (!isObject(raw)) throw new Error("Invalid voice grant");
  const url = str(raw.url), token = str(raw.token), room = str(raw.room);
  const community = str(raw.community_id), channel = str(raw.channel_id);
  if (!url || !/^wss?:\/\//.test(url) || !token || !room || !community || !channel) {
    throw new Error("Invalid voice grant");
  }
  return {
    url,
    token,
    room,
    community_id: community,
    channel_id: channel,
    can_speak: bool(raw.can_speak),
    can_video: bool(raw.can_video),
    server_mute: bool(raw.server_mute),
    server_deaf: bool(raw.server_deaf),
  };
}

export function parseParticipant(raw: unknown): VoiceParticipantSnapshot | null {
  if (!isObject(raw)) return null;
  const id = str(raw.user_id);
  if (!id) return null;
  return {
    user_id: id,
    name: str(raw.name) ?? "",
    avatar_url: str(raw.avatar_url),
    self_mute: bool(raw.self_mute),
    self_deaf: bool(raw.self_deaf),
    server_mute: bool(raw.server_mute),
    server_deaf: bool(raw.server_deaf),
    mic_muted: bool(raw.mic_muted),
    camera: bool(raw.camera),
    streaming: bool(raw.streaming),
  };
}

export function parseChannelSnapshot(raw: unknown): VoiceChannelSnapshot | null {
  if (!isObject(raw)) return null;
  const channel = str(raw.channel_id);
  if (!channel || !Array.isArray(raw.participants)) return null;
  return {
    channel_id: channel,
    participants: raw.participants
      .map(parseParticipant)
      .filter((p): p is VoiceParticipantSnapshot => p !== null),
  };
}

export function parseVoiceStates(raw: unknown): CommunityVoiceStates {
  if (!isObject(raw)) throw new Error("Invalid voice states");
  return {
    available: bool(raw.available),
    can_mute_members: bool(raw.can_mute_members),
    can_deafen_members: bool(raw.can_deafen_members),
    can_move_members: bool(raw.can_move_members),
    user_limits: Object.fromEntries(
      Object.entries(isObject(raw.user_limits) ? raw.user_limits : {}).filter(
        (e): e is [string, number] => typeof e[1] === "number" && Number.isInteger(e[1]) && e[1] > 0 && e[1] < 100,
      ),
    ),
    channels: (Array.isArray(raw.channels) ? raw.channels : [])
      .map(parseChannelSnapshot)
      .filter((c): c is VoiceChannelSnapshot => c !== null),
  };
}

/** Replace one channel's snapshot (full snapshots make event order irrelevant). */
export function applyChannelSnapshot(
  old: CommunityVoiceStates | undefined,
  snapshot: VoiceChannelSnapshot,
): CommunityVoiceStates | undefined {
  if (!old) return old;
  const channels = old.channels.filter((c) => c.channel_id !== snapshot.channel_id);
  if (snapshot.participants.length) channels.push(snapshot);
  return { ...old, channels };
}

export const voiceApi = {
  join: async (api: ApiClient, channelId: string) =>
    parseJoinGrant(await api.post<unknown>(`/voice/channels/${encodeURIComponent(channelId)}/join`)),
  selfState: (api: ApiClient, channelId: string, selfMute: boolean, selfDeaf: boolean) =>
    api.put<unknown>(`/voice/channels/${encodeURIComponent(channelId)}/self-state`, {
      self_mute: selfMute,
      self_deaf: selfDeaf,
    }),
  moderate: (
    api: ApiClient,
    communityId: string,
    userId: string,
    change: { server_mute?: boolean; server_deaf?: boolean; disconnect?: boolean; move_to?: string },
  ) =>
    api.patch<unknown>(
      `/communities/${encodeURIComponent(communityId)}/voice-members/${encodeURIComponent(userId)}`,
      change,
    ),
  setUserLimit: (api: ApiClient, channelId: string, userLimit: number) =>
    api.put<unknown>(`/voice/channels/${encodeURIComponent(channelId)}/settings`, { user_limit: userLimit }),
};

export function parseMoveRequest(raw: unknown): VoiceMoveRequest | null {
  if (!isObject(raw)) return null;
  const community = str(raw.community_id), from = str(raw.from_channel_id), to = str(raw.channel_id);
  if (!community || !from || !to) return null;
  return { community_id: community, from_channel_id: from, channel_id: to, channel_name: str(raw.channel_name) ?? "" };
}

export function useVoiceStates(communityId: string | undefined) {
  const { api, ready } = useAppData();
  return useQuery({
    queryKey: voiceQueryKey(communityId ?? ""),
    queryFn:
      ready && communityId
        ? async () =>
            parseVoiceStates(
              await api.get<unknown>(`/communities/${encodeURIComponent(communityId)}/voice-states`),
            )
        : skipToken,
    staleTime: 60_000,
  });
}
