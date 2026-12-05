import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Maximize2, MicOff, MonitorUp, PhoneOff, Video, VideoOff, X } from "lucide-react";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useVoice, useVoiceManager } from "../context";
import type { LiveParticipant, VideoTile } from "../types";
import { VoiceControls } from "./VoiceControls";

/** Attaches one LiveKit video track to a <video> while mounted. */
function VideoSurface({ tile, contain }: { tile: VideoTile; contain?: boolean }) {
  const manager = useVoiceManager();
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!manager || !el || !tile.ready) return;
    return manager.attachVideo(tile.userId, tile.source, el);
  }, [manager, tile.userId, tile.source, tile.ready]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={cn("voice-video", contain || tile.source === "screen" ? "object-contain" : "object-cover", tile.isLocal && tile.source === "camera" && "is-mirrored")}
    />
  );
}

function fullscreen(el: HTMLElement | null) {
  if (!el) return;
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void el.requestFullscreen?.().catch(() => {});
}

function ParticipantTile({ p, camera, focused, onFocus }: { p: LiveParticipant; camera?: VideoTile; focused: boolean; onFocus: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className={cn("voice-tile", p.speaking && "is-speaking", focused && "is-focused")}>
      <button type="button" className="voice-tile-hit" aria-label={`Focus ${p.name || "member"}`} onClick={onFocus} />
      {camera ? (
        <VideoSurface tile={camera} />
      ) : (
        <span className={cn("voice-avatar voice-tile-avatar", p.speaking && "is-speaking")}>
          <UserAvatar user={{ name: p.name, email: "", image: null }} className="h-20 w-20" />
        </span>
      )}
      <span className="voice-tile-name">
        {(p.micMuted || p.serverMute) && <MicOff size={13} aria-label="Muted" />}
        {p.name || "Member"}
        {p.isLocal && " (you)"}
      </span>
      {camera && (
        <button type="button" className="icon-button voice-tile-fullscreen" aria-label="Fullscreen" onClick={() => fullscreen(ref.current)}>
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Screen shares are opt-in: nothing is delivered until you choose to watch. */
function StreamTile({ tile, watching, onWatch, focused, onFocus }: { tile: VideoTile; watching: boolean; onWatch: (w: boolean) => void; focused: boolean; onFocus: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const label = tile.isLocal ? "Your screen" : `${tile.name || "Member"}'s screen`;
  return (
    <div ref={ref} className={cn("voice-tile is-stream", focused && "is-focused")}>
      {watching ? (
        <>
          <button type="button" className="voice-tile-hit" aria-label={`Focus ${label}`} onClick={onFocus} />
          <VideoSurface tile={tile} contain />
          <span className="voice-tile-name"><span className="voice-live-badge">LIVE</span>{label}</span>
          <div className="voice-tile-actions">
            <button type="button" className="icon-button" aria-label="Stop watching" onClick={() => onWatch(false)}>
              <X size={16} aria-hidden="true" />
            </button>
            <button type="button" className="icon-button" aria-label="Fullscreen" onClick={() => fullscreen(ref.current)}>
              <Maximize2 size={16} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="voice-live-badge">LIVE</span>
          <p className="text-sm font-semibold">{label}</p>
          <button type="button" className="voice-watch-button" onClick={() => onWatch(true)}>
            {tile.isLocal ? "Preview" : "Watch Stream"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Discord-style call view: participant tiles, cameras, and opt-in screen shares. */
export function VoiceCallView({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const manager = useVoiceManager();
  const voice = useVoice();
  const [watching, setWatching] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const cameras = new Map(voice.videos.filter((v) => v.source === "camera").map((v) => [v.userId, v]));
  const streams = voice.videos.filter((v) => v.source === "screen");
  const live = voice.state === "connected" || voice.state === "reconnecting";

  useEffect(() => {
    if (open && !live) onOpenChange(false);
  }, [open, live, onOpenChange]);

  const tiles = [
    ...streams.map((s) => ({ key: s.key, el: (
      <StreamTile
        key={s.key}
        tile={s}
        watching={watching.has(s.key)}
        onWatch={(w) => setWatching((prev) => { const next = new Set(prev); if (w) next.add(s.key); else next.delete(s.key); return next; })}
        focused={focus === s.key}
        onFocus={() => setFocus(focus === s.key ? null : s.key)}
      />
    ) })),
    ...voice.participants.map((p) => ({ key: `p:${p.userId}`, el: (
      <ParticipantTile
        key={`p:${p.userId}`}
        p={p}
        camera={cameras.get(p.userId)}
        focused={focus === `p:${p.userId}`}
        onFocus={() => setFocus(focus === `p:${p.userId}` ? null : `p:${p.userId}`)}
      />
    ) })),
  ];
  const focused = tiles.find((t) => t.key === focus);

  return (
    <Dialog.Root open={open && live} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="voice-call-overlay" />
        <Dialog.Content className="voice-call-view" aria-describedby={undefined}>
          <header className="voice-call-header">
            <Dialog.Title className="truncate text-sm font-semibold">
              {voice.target?.channelName} <span className="font-normal text-muted-foreground">/ {voice.target?.communityName}</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-button" aria-label="Close call view">
                <X size={18} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>
          {focused ? (
            <div className="voice-call-focus">
              {focused.el}
              <div className="voice-call-strip">{tiles.filter((t) => t.key !== focus).map((t) => t.el)}</div>
            </div>
          ) : (
            <div className="voice-call-grid" data-count={Math.min(tiles.length, 9)}>
              {tiles.map((t) => t.el)}
            </div>
          )}
          <footer className="voice-call-controls">
            <VoiceControls />
            <VideoButtons />
            <Tooltip content="Disconnect">
              <button type="button" className="icon-button voice-disconnect" aria-label="Disconnect from voice" onClick={() => void manager?.leave()}>
                <PhoneOff size={20} aria-hidden="true" />
              </button>
            </Tooltip>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Camera and screen-share toggles; disabled without the Video permission. */
export function VideoButtons() {
  const manager = useVoiceManager();
  const voice = useVoice();
  const connected = voice.state === "connected";
  const camLabel = !voice.canVideo ? "You don't have permission to use video here" : voice.cameraOn ? "Turn Off Camera" : "Turn On Camera";
  const shareLabel = !voice.canVideo ? "You don't have permission to share your screen here" : voice.screenSharing ? "Stop Streaming" : "Share Your Screen";
  return (
    <>
      <Tooltip content={camLabel}>
        <button
          type="button"
          className={cn("icon-button", voice.cameraOn && "is-on")}
          aria-label={camLabel}
          aria-pressed={voice.cameraOn}
          disabled={!manager || !connected || !voice.canVideo}
          onClick={() => void manager?.toggleCamera()}
        >
          {voice.cameraOn ? <Video size={20} aria-hidden="true" /> : <VideoOff size={20} aria-hidden="true" />}
        </button>
      </Tooltip>
      <Tooltip content={shareLabel}>
        <button
          type="button"
          className={cn("icon-button", voice.screenSharing && "is-on")}
          aria-label={shareLabel}
          aria-pressed={voice.screenSharing}
          disabled={!manager || !connected || !voice.canVideo || typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia}
          onClick={() => void manager?.toggleScreenShare()}
        >
          <MonitorUp size={20} aria-hidden="true" />
        </button>
      </Tooltip>
    </>
  );
}
