import { createContext, useContext, useSyncExternalStore } from "react";
import type { VoiceManager } from "./voice-manager";
import { initialVoiceSnapshot, type VoiceSnapshot } from "./types";

export const VoiceContext = createContext<VoiceManager | null>(null);

const noop = () => () => {};
const initial = () => initialVoiceSnapshot;

export function useVoiceManager() {
  return useContext(VoiceContext);
}

/** Current voice state; a disconnected snapshot when no provider is mounted. */
export function useVoice(): VoiceSnapshot {
  const manager = useContext(VoiceContext);
  return useSyncExternalStore(
    manager?.subscribe ?? noop,
    manager?.getSnapshot ?? initial,
    manager?.getSnapshot ?? initial,
  );
}
