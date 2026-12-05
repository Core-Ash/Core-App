import { useState, type MouseEvent } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HeadphoneOff, MicOff, Video, Volume2, VolumeX } from "lucide-react";
import { UserAvatar } from "@/components/common/UserAvatar";
import { useAppData } from "@/app/app-data-context";
import { cn } from "@/lib/utils";
import type { Channel } from "@/lib/api/types";
import { useVoice, useVoiceManager } from "../context";
import { useVoiceStates, voiceApi, voiceQueryKey } from "../api";
import type { VoiceParticipantSnapshot } from "../types";

interface RowParticipant {
  userId: string;
  name: string;
  avatarUrl: string | null;
  speaking: boolean;
  muted: boolean;
  deafened: boolean;
  serverMute: boolean;
  serverDeaf: boolean;
  isLocal: boolean;
  camera: boolean;
  streaming: boolean;
}

/** Live LiveKit state for our own room, otherwise the backend's reconciled snapshot. */
function useRowParticipants(communityId: string, channelId: string): RowParticipant[] {
  const voice = useVoice();
  const states = useVoiceStates(communityId);
  const snapshot: VoiceParticipantSnapshot[] =
    states.data?.channels.find((c) => c.channel_id === channelId)?.participants ?? [];
  const connectedHere =
    voice.target?.channelId === channelId && (voice.state === "connected" || voice.state === "reconnecting");
  if (connectedHere) {
    return voice.participants.map((p) => {
      const known = snapshot.find((s) => s.user_id === p.userId);
      return {
        userId: p.userId,
        name: known?.name || p.name || "Member",
        avatarUrl: known?.avatar_url ?? null,
        speaking: p.speaking,
        muted: p.isLocal ? voice.selfMute || !voice.canSpeak : p.micMuted,
        deafened: p.selfDeaf,
        serverMute: p.serverMute,
        serverDeaf: p.serverDeaf,
        isLocal: p.isLocal,
        camera: p.camera,
        streaming: p.streaming,
      };
    });
  }
  return snapshot.map((s) => ({
    userId: s.user_id,
    name: s.name || "Member",
    avatarUrl: s.avatar_url,
    speaking: false,
    muted: s.self_mute || s.mic_muted,
    deafened: s.self_deaf,
    serverMute: s.server_mute,
    serverDeaf: s.server_deaf,
    isLocal: false,
    camera: s.camera,
    streaming: s.streaming,
  }));
}

export function VoiceChannelRow({
  channel,
  communityId,
  communityName,
  onNavigate,
  onContextMenu,
  voiceChannels = [],
}: {
  channel: Channel;
  communityId: string;
  communityName: string;
  onNavigate?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** Destinations for Move Member. */
  voiceChannels?: { id: string; name: string }[];
}) {
  const limit = useVoiceStates(communityId).data?.user_limits[channel.id] ?? 0;
  const manager = useVoiceManager();
  const voice = useVoice();
  const participants = useRowParticipants(communityId, channel.id);
  const active = voice.target?.channelId === channel.id && voice.state !== "disconnected" && voice.state !== "failed";
  const [menu, setMenu] = useState<{ p: RowParticipant; x: number; y: number; trigger: HTMLElement } | null>(null);

  return (
    <div className="voice-channel-block">
      <button
        type="button"
        className={cn("sidebar-link channel-link w-full", active && "is-active", channel.is_muted && "opacity-50")}
        title={channel.name}
        data-channel-id={channel.id}
        aria-label={active ? `${channel.name}, voice connected` : `Join voice channel ${channel.name}`}
        disabled={!manager}
        onClick={() => {
          onNavigate?.();
          void manager?.join({ communityId, channelId: channel.id, channelName: channel.name, communityName });
        }}
        onContextMenu={onContextMenu}
      >
        <Volume2 size={18} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-left">{channel.name}</span>
        {limit > 0 ? (
          <span
            className={cn("voice-limit-badge ml-auto shrink-0", participants.length >= limit && "is-full")}
            aria-label={`${participants.length} of ${limit} connected`}
          >
            {String(participants.length).padStart(2, "0")}/{String(limit).padStart(2, "0")}
          </span>
        ) : participants.length > 0 && (
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground" aria-label={`${participants.length} connected`}>
            {participants.length}
          </span>
        )}
      </button>
      {participants.length > 0 && (
        <ul className="voice-participants" aria-label={`In ${channel.name}`}>
          {participants.map((p) => (
            <li key={p.userId}>
              <button
                type="button"
                className="voice-participant"
                aria-label={`${p.name}${p.speaking ? ", speaking" : ""}${p.serverMute ? ", server muted" : p.muted ? ", muted" : ""}${p.serverDeaf ? ", server deafened" : p.deafened ? ", deafened" : ""}`}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ p, x: e.clientX, y: e.clientY, trigger: e.currentTarget });
                }}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ p, x: r.left + 24, y: r.bottom, trigger: e.currentTarget });
                }}
              >
                <span className={cn("voice-avatar", p.speaking && "is-speaking")}>
                  <UserAvatar user={{ name: p.name, email: "", image: p.avatarUrl }} className="h-6 w-6" />
                </span>
                <span className={cn("min-w-0 flex-1 truncate text-left", p.speaking && "text-foreground")}>{p.name}</span>
                {p.streaming && <span className="voice-live-badge" aria-label="Streaming">LIVE</span>}
                {p.camera && <Video size={14} aria-label="Camera on" className="shrink-0 text-muted-foreground" />}
                {!p.isLocal && manager?.isLocallyMuted(p.userId) && (
                  <VolumeX size={14} aria-label="Muted for you" className="shrink-0 text-muted-foreground" />
                )}
                {(p.serverMute || p.muted) && (
                  <MicOff size={14} aria-hidden="true" className={cn("shrink-0", p.serverMute ? "text-primary" : "text-muted-foreground")} />
                )}
                {(p.serverDeaf || p.deafened) && (
                  <HeadphoneOff size={14} aria-hidden="true" className={cn("shrink-0", p.serverDeaf ? "text-primary" : "text-muted-foreground")} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {menu && (
        <ParticipantMenu
          participant={participants.find((p) => p.userId === menu.p.userId) ?? menu.p}
          communityId={communityId}
          channelId={channel.id}
          voiceChannels={voiceChannels}
          position={menu}
          returnFocus={menu.trigger}
          onDismiss={() => setMenu(null)}
        />
      )}
    </div>
  );
}

const item = "core-context-menu-item";

function ParticipantMenu({
  participant,
  communityId,
  channelId,
  voiceChannels,
  position,
  returnFocus,
  onDismiss,
}: {
  participant: RowParticipant;
  communityId: string;
  channelId: string;
  voiceChannels: { id: string; name: string }[];
  position: { x: number; y: number };
  returnFocus: HTMLElement;
  onDismiss: () => void;
}) {
  const manager = useVoiceManager();
  const { api } = useAppData();
  const queries = useQueryClient();
  const states = useVoiceStates(communityId);
  const [volume, setVolume] = useState(() => manager?.getUserVolume(participant.userId) ?? 100);
  const [localMuted, setLocalMuted] = useState(() => manager?.isLocallyMuted(participant.userId) ?? false);
  const moderate = useMutation({
    mutationFn: (change: { server_mute?: boolean; server_deaf?: boolean; disconnect?: boolean; move_to?: string }) =>
      voiceApi.moderate(api, communityId, participant.userId, change),
    onSettled: () => void queries.invalidateQueries({ queryKey: voiceQueryKey(communityId) }),
  });
  const canMute = Boolean(states.data?.can_mute_members);
  const canDeafen = Boolean(states.data?.can_deafen_members);
  const canMove = Boolean(states.data?.can_move_members) && !participant.isLocal;
  const destinations = voiceChannels.filter((c) => c.id !== channelId);

  return (
    <Menu.Root open onOpenChange={(open) => { if (!open) onDismiss(); }} modal={false}>
      <Menu.Trigger aria-hidden="true" tabIndex={-1} style={{ position: "fixed", left: position.x, top: position.y, width: 0, height: 0 }} />
      <Menu.Portal>
        <Menu.Content
          aria-label={`Voice options for ${participant.name}`}
          align="start"
          collisionPadding={8}
          className="core-context-menu"
          onCloseAutoFocus={(e) => { e.preventDefault(); returnFocus.focus(); }}
        >
          <Menu.Label className="px-2 py-1 text-xs font-semibold text-muted-foreground">{participant.name}</Menu.Label>
          {!participant.isLocal && manager && (
            <div className="px-2 py-1.5" onKeyDown={(e) => e.stopPropagation()}>
              <label className="flex items-center justify-between text-xs text-muted-foreground" htmlFor={`uv-${participant.userId}`}>
                <span>User Volume</span>
                <span>{volume}%</span>
              </label>
              <input
                id={`uv-${participant.userId}`}
                type="range"
                min={0}
                max={200}
                step={5}
                value={volume}
                className="settings-range mt-1 w-44"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  manager.setUserVolume(participant.userId, v);
                }}
              />
            </div>
          )}
          {!participant.isLocal && manager && (
            <>
              <Menu.CheckboxItem
                className={item}
                checked={localMuted}
                onSelect={(e) => {
                  e.preventDefault();
                  manager.setLocalMute(participant.userId, !localMuted);
                  setLocalMuted(!localMuted);
                }}
              >
                Mute Locally
              </Menu.CheckboxItem>
              {volume !== 100 && (
                <Menu.Item
                  className={item}
                  onSelect={(e) => {
                    e.preventDefault();
                    manager.setUserVolume(participant.userId, 100);
                    setVolume(100);
                  }}
                >
                  Reset Volume
                </Menu.Item>
              )}
            </>
          )}
          {(canMute || canDeafen) && <Menu.Separator className="core-context-menu-separator" />}
          {canMute && (
            <Menu.CheckboxItem
              className={item}
              checked={participant.serverMute}
              disabled={moderate.isPending}
              onSelect={(e) => { e.preventDefault(); moderate.mutate({ server_mute: !participant.serverMute }); }}
            >
              Server Mute
            </Menu.CheckboxItem>
          )}
          {canDeafen && (
            <Menu.CheckboxItem
              className={item}
              checked={participant.serverDeaf}
              disabled={moderate.isPending}
              onSelect={(e) => { e.preventDefault(); moderate.mutate({ server_deaf: !participant.serverDeaf }); }}
            >
              Server Deafen
            </Menu.CheckboxItem>
          )}
          {canMove && (
            <>
              <Menu.Separator className="core-context-menu-separator" />
              {destinations.length > 0 && (
                <Menu.Sub>
                  <Menu.SubTrigger className={item}>Move To</Menu.SubTrigger>
                  <Menu.Portal>
                    <Menu.SubContent className="core-context-menu" collisionPadding={8}>
                      {destinations.map((d) => (
                        <Menu.Item
                          key={d.id}
                          className={item}
                          disabled={moderate.isPending}
                          onSelect={() => moderate.mutate({ move_to: d.id })}
                        >
                          <Volume2 size={14} aria-hidden="true" /> {d.name}
                        </Menu.Item>
                      ))}
                    </Menu.SubContent>
                  </Menu.Portal>
                </Menu.Sub>
              )}
              <Menu.Item
                className={cn(item, "text-destructive")}
                disabled={moderate.isPending}
                onSelect={() => moderate.mutate({ disconnect: true })}
              >
                Disconnect
              </Menu.Item>
            </>
          )}
          {moderate.isError && (
            <p role="alert" className="px-2 py-1 text-xs text-destructive">You can't change this member's voice state.</p>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
