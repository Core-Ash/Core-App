import { useState, type MouseEvent } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HeadphoneOff, MicOff, Volume2 } from "lucide-react";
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
  }));
}

export function VoiceChannelRow({
  channel,
  communityId,
  communityName,
  onNavigate,
  onContextMenu,
}: {
  channel: Channel;
  communityId: string;
  communityName: string;
  onNavigate?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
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
        {participants.length > 0 && (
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
  position,
  returnFocus,
  onDismiss,
}: {
  participant: RowParticipant;
  communityId: string;
  position: { x: number; y: number };
  returnFocus: HTMLElement;
  onDismiss: () => void;
}) {
  const manager = useVoiceManager();
  const { api } = useAppData();
  const queries = useQueryClient();
  const states = useVoiceStates(communityId);
  const [volume, setVolume] = useState(() => manager?.getUserVolume(participant.userId) ?? 100);
  const moderate = useMutation({
    mutationFn: (change: { server_mute?: boolean; server_deaf?: boolean }) =>
      voiceApi.moderate(api, communityId, participant.userId, change),
    onSettled: () => void queries.invalidateQueries({ queryKey: voiceQueryKey(communityId) }),
  });
  const canMute = Boolean(states.data?.can_mute_members);
  const canDeafen = Boolean(states.data?.can_deafen_members);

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
          {moderate.isError && (
            <p role="alert" className="px-2 py-1 text-xs text-destructive">You can't change this member's voice state.</p>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
