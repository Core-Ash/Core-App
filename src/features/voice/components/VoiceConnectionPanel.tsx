import { useState } from "react";
import { LayoutGrid, PhoneOff, Signal, SignalLow, SignalMedium, Volume2, X } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useVoice, useVoiceManager } from "../context";
import type { VoiceConnectionState, VoiceQuality } from "../types";
import { VideoButtons, VoiceCallView } from "./VoiceCallView";

const STATE_LABEL: Record<VoiceConnectionState, string> = {
  disconnected: "Voice Disconnected",
  connecting: "Connecting…",
  connected: "Voice Connected",
  reconnecting: "Reconnecting…",
  disconnecting: "Disconnecting…",
  failed: "Voice Unavailable",
};

const QUALITY_LABEL: Record<VoiceQuality, string> = {
  excellent: "Excellent connection",
  good: "Good connection",
  poor: "Poor connection",
  lost: "Connection lost",
  unknown: "Measuring connection…",
};

function QualityIcon({ quality, state }: { quality: VoiceQuality; state: VoiceConnectionState }) {
  if (state !== "connected") return <SignalLow size={18} aria-hidden="true" />;
  if (quality === "excellent") return <Signal size={18} aria-hidden="true" />;
  if (quality === "good" || quality === "unknown") return <SignalMedium size={18} aria-hidden="true" />;
  return <SignalLow size={18} aria-hidden="true" />;
}

/** Discord-style "Voice Connected" strip shown above the account panel. */
export function VoiceConnectionPanel() {
  const manager = useVoiceManager();
  const voice = useVoice();
  const [callOpen, setCallOpen] = useState(false);
  if (!manager) return null;
  const message = voice.error ?? voice.notice;
  if (voice.state === "disconnected" && !message) return null;

  const live = voice.state === "connected" || voice.state === "reconnecting" || voice.state === "connecting";
  const tone =
    voice.state === "connected"
      ? voice.quality === "poor" || voice.quality === "lost" ? "text-amber-400" : "text-emerald-400"
      : voice.state === "failed" ? "text-primary" : "text-amber-400";

  return (
    <section className="voice-panel" aria-label="Voice connection" aria-live="polite">
      {live && voice.target && (
        <div className="voice-panel-row">
          <Tooltip content={voice.state === "connected" ? QUALITY_LABEL[voice.quality] : STATE_LABEL[voice.state]}>
            <span className={cn("voice-panel-quality", tone)} role="img" aria-label={voice.state === "connected" ? QUALITY_LABEL[voice.quality] : STATE_LABEL[voice.state]}>
              <QualityIcon quality={voice.quality} state={voice.state} />
            </span>
          </Tooltip>
          <div className="min-w-0 flex-1">
            <p className={cn("text-[13px] font-semibold leading-4", tone)}>{STATE_LABEL[voice.state]}</p>
            <p className="truncate text-xs text-muted-foreground" title={`${voice.target.channelName} / ${voice.target.communityName}`}>
              {voice.target.channelName} / {voice.target.communityName}
            </p>
          </div>
          <Tooltip content="Disconnect">
            <button
              type="button"
              className="icon-button voice-disconnect"
              aria-label="Disconnect from voice"
              onClick={() => void manager.leave()}
            >
              <PhoneOff size={18} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      )}
      {live && voice.target && (
        <div className="voice-panel-actions">
          <VideoButtons />
          <Tooltip content="Open Call View">
            <button type="button" className="icon-button" aria-label="Open call view" onClick={() => setCallOpen(true)}>
              <LayoutGrid size={20} aria-hidden="true" />
              {voice.videos.some((v) => !v.isLocal) && <span className="voice-video-dot" aria-label="Video available" />}
            </button>
          </Tooltip>
        </div>
      )}
      <VoiceCallView open={callOpen} onOpenChange={setCallOpen} />
      {voice.playbackBlocked && live && (
        <button type="button" className="voice-panel-prompt" onClick={() => void manager.startAudio()}>
          <Volume2 size={14} aria-hidden="true" /> Click to enable voice audio
        </button>
      )}
      {voice.state === "connected" && !voice.canSpeak && (
        <p className="px-2 pb-1 text-xs text-muted-foreground">
          {voice.serverMute ? "You are server muted." : "Listening only — you don't have permission to speak here."}
        </p>
      )}
      {message && (
        <div className={cn("voice-panel-message", voice.error && "text-primary")} role={voice.error ? "alert" : "status"}>
          <span className="min-w-0 flex-1">{message}</span>
          <button type="button" className="icon-button h-5 w-5" aria-label="Dismiss voice message" onClick={() => manager.dismissError()}>
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}
