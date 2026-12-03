export type NotificationType =
  | "direct_message"
  | "group_direct_message"
  | "channel_message"
  | "user_mention"
  | "role_mention"
  | "everyone_mention"
  | "here_mention"
  | "message_reply"
  | "thread_reply"
  | "friend_request"
  | "friend_request_accepted"
  | "server_invite";

export type NotificationMode = "default" | "all" | "mentions" | "nothing";
export type ScopedNotificationMode = "all" | "mentions" | "nothing";

export interface GlobalNotificationPreferences {
  desktop_enabled: boolean;
  sounds_enabled: boolean;
  dm_sounds_enabled: boolean;
  mention_sounds_enabled: boolean;
  friend_request_enabled: boolean;
  message_previews_enabled: boolean;
  hide_message_contents: boolean;
  suppress_in_dnd: boolean;
  suppress_active_conversation: boolean;
  suppress_when_focused: boolean;
  default_server_notification_mode: ScopedNotificationMode;
}

export const DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES: GlobalNotificationPreferences = {
  desktop_enabled: true,
  sounds_enabled: true,
  dm_sounds_enabled: true,
  mention_sounds_enabled: true,
  friend_request_enabled: true,
  message_previews_enabled: true,
  hide_message_contents: false,
  suppress_in_dnd: true,
  suppress_active_conversation: true,
  suppress_when_focused: false,
  default_server_notification_mode: "mentions",
};

export interface ServerNotificationSettings {
  community_id: string;
  notification_mode: NotificationMode;
  is_muted: boolean;
  muted_until: string | null;
  suppress_everyone: boolean;
  suppress_roles: boolean;
  hide_muted_channels: boolean;
}

export interface ConversationNotificationSettings {
  conversation_id: string;
  notification_mode: ScopedNotificationMode;
  is_muted: boolean;
  muted_until: string | null;
}

export interface ThreadNotificationSettings {
  thread_id: string;
  notification_mode: ScopedNotificationMode;
  is_muted: boolean;
  muted_until: string | null;
}

export interface ChannelReadState {
  channel_id: string;
  community_id: string;
  has_unread: boolean;
  mention_count: number;
  last_message_id: string | null;
  last_message_at: string | null;
  last_read_message_id: string | null;
  last_read_at: string | null;
  is_muted: boolean;
  is_channel_muted?: boolean;
  muted_until?: string | null;
}

export interface ConversationReadState {
  conversation_id: string;
  type: "direct" | "group" | string;
  display_name?: string;
  avatar_url?: string | null;
  other_user_id?: string | null;
  has_unread: boolean;
  mention_count: number;
  last_message_at: string | null;
  last_read_message_id: string | null;
  last_read_at: string | null;
  is_muted: boolean;
  muted_until: string | null;
  notification_mode: ScopedNotificationMode;
}

export interface ReadStatesSnapshot {
  channels: ChannelReadState[];
  conversations: ConversationReadState[];
  muted_communities: string[];
  pending_friend_requests: number;
}

export interface RealtimeNotificationEvent {
  id: string;
  type: NotificationType;
  title: string;
  author_id?: string;
  author_name?: string;
  body_preview?: string | null;
  community_id?: string;
  community_name?: string;
  channel_id?: string;
  channel_name?: string;
  thread_id?: string | null;
  conversation_id?: string;
  conversation_type?: string;
  message_id?: string;
  created_at?: string;
}

export interface UnreadUpdatedEvent {
  scope_type: "channel" | "community" | "conversation" | "thread" | "friends";
  scope_id?: string;
  community_id?: string;
  channel_id?: string;
  channel_ids?: string[];
  conversation_type?: string;
  display_name?: string;
  avatar_url?: string | null;
  other_user_id?: string | null;
  has_unread?: boolean;
  mention_count?: number;
  mention_delta?: number;
  last_message_id?: string | null;
  last_message_at?: string | null;
  last_read_message_id?: string | null;
  last_read_at?: string | null;
  pending_friend_requests?: number;
}

export const MUTE_DURATION_OPTIONS: ReadonlyArray<{ minutes: number | undefined; label: string }> = [
  { minutes: 15, label: "For 15 Minutes" },
  { minutes: 60, label: "For 1 Hour" },
  { minutes: 180, label: "For 3 Hours" },
  { minutes: 480, label: "For 8 Hours" },
  { minutes: 1440, label: "For 24 Hours" },
  { minutes: undefined, label: "Until I Turn It Back On" },
];
