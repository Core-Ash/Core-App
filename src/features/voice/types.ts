/** Voice is carried by LiveKit; Core only authorizes joins and reports presence. */
export type VoiceConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnecting"
  | "failed";

export type VoiceQuality = "excellent" | "good" | "poor" | "lost" | "unknown";

/** Authorized join grant returned by the Rust backend. */
export interface VoiceJoinGrant {
  url: string;
  token: string;
  room: string;
  community_id: string;
  channel_id: string;
  can_speak: boolean;
  /** Camera and screen sharing (Video permission). */
  can_video: boolean;
  server_mute: boolean;
  server_deaf: boolean;
}

/** One participant in a backend presence snapshot (LiveKit-reconciled). */
export interface VoiceParticipantSnapshot {
  user_id: string;
  name: string;
  avatar_url: string | null;
  self_mute: boolean;
  self_deaf: boolean;
  server_mute: boolean;
  server_deaf: boolean;
  mic_muted: boolean;
  camera: boolean;
  streaming: boolean;
}

export interface VoiceChannelSnapshot {
  channel_id: string;
  participants: VoiceParticipantSnapshot[];
}

export interface CommunityVoiceStates {
  available: boolean;
  can_mute_members: boolean;
  can_deafen_members: boolean;
  /** Disconnect / move members (Move Members permission). */
  can_move_members: boolean;
  /** channel id -> user limit; channels without a limit are absent. */
  user_limits: Record<string, number>;
  channels: VoiceChannelSnapshot[];
}

/** Sent by Core when a moderator moves this user to another voice channel. */
export interface VoiceMoveRequest {
  community_id: string;
  from_channel_id: string;
  channel_id: string;
  channel_name: string;
}

export const VOICE_MOVE_EVENT = "core:voice-move-requested";

/** Live view of a participant in the room this client is connected to. */
export interface LiveParticipant {
  userId: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  micMuted: boolean;
  selfDeaf: boolean;
  serverMute: boolean;
  serverDeaf: boolean;
  quality: VoiceQuality;
  camera: boolean;
  streaming: boolean;
}

export type VideoSource = "camera" | "screen";

/** A camera or screen share in the current room. Rendering attaches it on demand. */
export interface VideoTile {
  key: string;
  userId: string;
  name: string;
  source: VideoSource;
  isLocal: boolean;
  /** A track is available to attach (subscribed or local). */
  ready: boolean;
}

export interface VoiceTarget {
  communityId: string;
  channelId: string;
  channelName: string;
  communityName: string;
}

export interface VoiceSnapshot {
  state: VoiceConnectionState;
  target: VoiceTarget | null;
  /** Local intent; effective transmission also requires permission. */
  selfMute: boolean;
  selfDeaf: boolean;
  canSpeak: boolean;
  canVideo: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  videos: VideoTile[];
  serverMute: boolean;
  serverDeaf: boolean;
  /** Push-to-talk key currently held. */
  pttActive: boolean;
  quality: VoiceQuality;
  participants: LiveParticipant[];
  /** Browser blocked autoplay; a click on the prompt starts audio. */
  playbackBlocked: boolean;
  /** Safe, user-facing message; never contains tokens or raw errors. */
  error: string | null;
  notice: string | null;
}

export const initialVoiceSnapshot: VoiceSnapshot = {
  state: "disconnected",
  target: null,
  selfMute: false,
  selfDeaf: false,
  canSpeak: false,
  canVideo: false,
  cameraOn: false,
  screenSharing: false,
  videos: [],
  serverMute: false,
  serverDeaf: false,
  pttActive: false,
  quality: "unknown",
  participants: [],
  playbackBlocked: false,
  error: null,
  notice: null,
};
