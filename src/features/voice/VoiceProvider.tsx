import { useEffect, useState, type ReactNode } from "react";
import { useOptionalAppData } from "@/app/app-data-context";
import type { ApiClient } from "@/lib/api/client";
import { usePreferences } from "@/features/settings/settings-context";
import { VoiceContext } from "./context";
import { VOICE_MOVE_EVENT, type VoiceMoveRequest } from "./types";
import { VoiceManager, type VoiceAudioSettings } from "./voice-manager";

/**
 * Mounted once inside the session-scoped app shell: a sign-out or account switch
 * remounts this scope, which disconnects voice and releases the microphone.
 */
export function VoiceProvider({ children }: { children: ReactNode }) {
  const data = useOptionalAppData();
  // Voice needs Core's backend; without it the controls stay disabled.
  if (!data?.configured) return <>{children}</>;
  return <ConfiguredVoiceProvider api={data.api}>{children}</ConfiguredVoiceProvider>;
}

function ConfiguredVoiceProvider({ api, children }: { api: ApiClient; children: ReactNode }) {
  const { preferences } = usePreferences();
  const settings: VoiceAudioSettings = {
    inputDeviceId: preferences.inputDeviceId,
    outputDeviceId: preferences.outputDeviceId,
    inputVolume: preferences.inputVolume,
    outputVolume: preferences.outputVolume,
    inputMode: preferences.inputMode,
    pushToTalkKey: preferences.pushToTalkKey,
    pushToTalkReleaseMs: preferences.pushToTalkReleaseMs,
    vadAuto: preferences.vadAuto,
    vadThresholdDb: preferences.vadThresholdDb,
    echoCancellation: preferences.echoCancellation,
    noiseSuppression: preferences.noiseSuppression,
    autoGainControl: preferences.autoGainControl,
    voiceIsolation: preferences.voiceIsolation,
    audioQuality: preferences.audioQuality,
    cameraDeviceId: preferences.cameraDeviceId,
    cameraQuality: preferences.cameraQuality,
    streamQuality: preferences.streamQuality,
  };
  const [manager] = useState(() => new VoiceManager(api, settings));

  useEffect(() => manager.setApi(api), [manager, api]);
  // Settings are primitives; compare by value.
  const settingsKey = JSON.stringify(settings);
  useEffect(() => {
    void manager.updateSettings(JSON.parse(settingsKey) as VoiceAudioSettings);
  }, [manager, settingsKey]);
  useEffect(() => {
    const onMove = (e: Event) => void manager.handleMoveRequest((e as CustomEvent<VoiceMoveRequest>).detail);
    window.addEventListener(VOICE_MOVE_EVENT, onMove);
    return () => window.removeEventListener(VOICE_MOVE_EVENT, onMove);
  }, [manager]);
  // Leave (not destroy) on unmount: StrictMode replays effects, and the manager
  // must stay usable afterwards. leave() is a no-op when not connected.
  useEffect(() => () => void manager.leave(), [manager]);

  return <VoiceContext.Provider value={manager}>{children}</VoiceContext.Provider>;
}
