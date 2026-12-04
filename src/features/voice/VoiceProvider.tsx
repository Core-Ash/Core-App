import { useEffect, useState, type ReactNode } from "react";
import { useOptionalAppData } from "@/app/app-data-context";
import type { ApiClient } from "@/lib/api/client";
import { usePreferences } from "@/features/settings/settings-context";
import { VoiceContext } from "./context";
import { VoiceManager } from "./voice-manager";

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
  const settings = {
    inputDeviceId: preferences.inputDeviceId,
    outputDeviceId: preferences.outputDeviceId,
    inputVolume: preferences.inputVolume,
    outputVolume: preferences.outputVolume,
    inputMode: preferences.inputMode,
    pushToTalkKey: preferences.pushToTalkKey,
  };
  const [manager] = useState(() => new VoiceManager(api, settings));

  useEffect(() => manager.setApi(api), [manager, api]);
  useEffect(() => {
    void manager.updateSettings(settings);
    // Settings are primitives; compare by value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    manager,
    settings.inputDeviceId,
    settings.outputDeviceId,
    settings.inputVolume,
    settings.outputVolume,
    settings.inputMode,
    settings.pushToTalkKey,
  ]);
  // Leave (not destroy) on unmount: StrictMode replays effects, and the manager
  // must stay usable afterwards. leave() is a no-op when not connected.
  useEffect(() => () => void manager.leave(), [manager]);

  return <VoiceContext.Provider value={manager}>{children}</VoiceContext.Provider>;
}
