import { HeadphoneOff, Headphones, Mic, MicOff } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useVoice, useVoiceManager } from "../context";

/** Microphone and deafen toggles in the account panel. Usable before joining, too. */
export function VoiceControls() {
  const manager = useVoiceManager();
  const voice = useVoice();
  const serverMuted = voice.serverMute;
  const serverDeafened = voice.serverDeaf;
  const muted = voice.selfMute || voice.selfDeaf || serverMuted;
  const deafened = voice.selfDeaf || serverDeafened;
  const micLabel = serverMuted ? "Server muted" : muted ? "Unmute" : "Mute";
  const deafLabel = serverDeafened ? "Server deafened" : deafened ? "Undeafen" : "Deafen";
  return (
    <>
      <Tooltip content={micLabel}>
        <button
          type="button"
          className={cn("icon-button", muted && "text-primary")}
          aria-label={micLabel}
          aria-pressed={muted}
          disabled={!manager || serverMuted}
          onClick={() => void manager?.toggleMute()}
        >
          {muted ? <MicOff size={21} aria-hidden="true" /> : <Mic size={21} aria-hidden="true" />}
        </button>
      </Tooltip>
      <Tooltip content={deafLabel}>
        <button
          type="button"
          className={cn("icon-button", deafened && "text-primary")}
          aria-label={deafLabel}
          aria-pressed={deafened}
          disabled={!manager || serverDeafened}
          onClick={() => void manager?.toggleDeafen()}
        >
          {deafened ? <HeadphoneOff size={22} aria-hidden="true" /> : <Headphones size={22} aria-hidden="true" />}
        </button>
      </Tooltip>
    </>
  );
}
