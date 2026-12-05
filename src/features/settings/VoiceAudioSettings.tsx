import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Headphones, Mic, MicOff, RotateCcw, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  defaultPreferences,
  usePreferences,
  VOICE_PREFERENCE_KEYS,
  type AppPreferences,
  type AudioQuality,
} from "@/features/settings/settings-context";
import { supportsAudioOutputSelection } from "livekit-client";
import { useVoice, useVoiceManager } from "@/features/voice/context";
import { VideoSettings } from "@/features/settings/VideoSettings";
import { supportsVoiceIsolation, type VoiceDiagnostics } from "@/features/voice/voice-manager";

const voiceIsolationSupported = typeof window !== "undefined" && supportsVoiceIsolation();

const QUALITY_OPTIONS: { value: AudioQuality; label: string; detail: string }[] = [
  { value: "low", label: "Data Saver", detail: "Opus ~24 kbps. For weak or metered connections." },
  { value: "standard", label: "Standard", detail: "Opus ~48 kbps. Clear speech; recommended." },
  { value: "high", label: "High Quality", detail: "Opus ~96 kbps. For good mics and stable connections." },
];

/** Live microphone level (dBFS) from the active call's input stage. */
function useCallInputLevel(active: boolean) {
  const manager = useVoiceManager();
  const [db, setDb] = useState<number | null>(null);
  useEffect(() => {
    if (!active || !manager) return;
    const t = window.setInterval(() => setDb(manager.getInputLevel()?.db ?? null), 100);
    return () => {
      window.clearInterval(t);
      setDb(null);
    };
  }, [active, manager]);
  return db;
}

function useDiagnostics(active: boolean) {
  const manager = useVoiceManager();
  const [stats, setStats] = useState<VoiceDiagnostics | null>(null);
  useEffect(() => {
    if (!active || !manager) return;
    let alive = true;
    const poll = () => void manager.getDiagnostics().then((d) => alive && setStats(d));
    poll();
    // WebRTC stats every 2 s: enough for diagnostics without load.
    const t = window.setInterval(poll, 2000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [active, manager]);
  return active ? stats : null;
}

function ToggleRow({ label, description, checked, onChange, disabled }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className="settings-label">{label}</p>
        <p className="settings-description">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </div>
  );
}

const outputSelectable = typeof window !== "undefined" && supportsAudioOutputSelection();

function keyLabel(code: string) {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code === "Backquote") return "`";
  return code.replace(/(Left|Right)$/, " $1");
}

interface DeviceItem {
  value: string;
  label: string;
}

export function VoiceAudioSettings() {
  const { preferences, updatePreferences } = usePreferences();
  const id = useId();
  const [inputs, setInputs] = useState<DeviceItem[]>([{ value: "default", label: "Default Microphone" }]);
  const [outputs, setOutputs] = useState<DeviceItem[]>([{ value: "default", label: "Default Output Device" }]);
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [testDb, setTestDb] = useState<number | null>(null);
  const voice = useVoice();
  const inCall = voice.state === "connected";
  const callDb = useCallInputLevel(inCall && !testing && preferences.inputMode === "voice-activity");
  const diagnostics = useDiagnostics(inCall);
  const liveDb = testing ? testDb : callDb;
  const [micError, setMicError] = useState<string | null>(null);
  const [recordingKey, setRecordingKey] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const frameRef = useRef<number | null>(null);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const audioInputs: DeviceItem[] = [{ value: "default", label: "Default Microphone" }];
      const audioOutputs: DeviceItem[] = [{ value: "default", label: "Default Output Device" }];
      let inCount = 0;
      let outCount = 0;
      for (const device of list) {
        if (device.kind === "audioinput") {
          inCount += 1;
          const value = device.deviceId || `input-${inCount}`;
          if (value === "default") continue;
          audioInputs.push({
            value,
            label: device.label.trim() || `Microphone ${inCount}`,
          });
        } else if (device.kind === "audiooutput") {
          outCount += 1;
          const value = device.deviceId || `output-${outCount}`;
          if (value === "default") continue;
          audioOutputs.push({
            value,
            label: device.label.trim() || `Speaker / Headphones ${outCount}`,
          });
        }
      }
      setInputs(audioInputs);
      setOutputs(audioOutputs);
    } catch {
      // Device enumeration may be blocked until permission is granted.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshDevices();
    }, 0);
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media?.addEventListener) {
      return () => window.clearTimeout(timer);
    }
    const handleChange = () => {
      void refreshDevices();
    };
    media.addEventListener("devicechange", handleChange);
    return () => {
      window.clearTimeout(timer);
      media.removeEventListener("devicechange", handleChange);
    };
  }, [refreshDevices]);

  const gainRef = useRef<GainNode | null>(null);
  const playbackRef = useRef<HTMLAudioElement | null>(null);

  function stopMicTest() {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (playbackRef.current) {
      playbackRef.current.pause();
      playbackRef.current.srcObject = null;
      playbackRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    gainRef.current = null;
    setTestDb(null);
    setTesting(false);
    setLevel(0);
  }

  useEffect(() => {
    return () => {
      stopMicTest();
    };
  }, []);

  // Volume sliders apply live while testing.
  useEffect(() => {
    if (gainRef.current) gainRef.current.gain.value = preferences.inputVolume / 100;
  }, [preferences.inputVolume]);
  useEffect(() => {
    if (playbackRef.current) playbackRef.current.volume = preferences.outputVolume / 100;
  }, [preferences.outputVolume]);
  useEffect(() => {
    const el = playbackRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el?.setSinkId && outputSelectable) void el.setSinkId(preferences.outputDeviceId === "default" ? "" : preferences.outputDeviceId).catch(() => {});
  }, [preferences.outputDeviceId]);

  async function startMicTest() {
    stopMicTest();
    setMicError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicError("Microphone testing is not supported in this browser environment.");
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    try {
      // Same capture settings as a voice call, so you hear what others will hear.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(preferences.inputDeviceId && preferences.inputDeviceId !== "default"
            ? { deviceId: { exact: preferences.inputDeviceId } }
            : {}),
          echoCancellation: preferences.echoCancellation,
          noiseSuppression: preferences.noiseSuppression,
          autoGainControl: preferences.autoGainControl,
          ...(voiceIsolationSupported ? { voiceIsolation: preferences.voiceIsolation } : {}),
        } as MediaTrackConstraints,
        video: false,
      });
      streamRef.current = stream;
      void refreshDevices();
      if (!AudioCtx) {
        // No Web Audio: the device is opened, but there is no meter or playback.
        setTesting(true);
        return;
      }

      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      gain.gain.value = preferences.inputVolume / 100;
      gainRef.current = gain;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      const loopback = ctx.createMediaStreamDestination();
      source.connect(gain);
      gain.connect(analyser);
      gain.connect(loopback);

      // Play back through the chosen output device, like Discord's mic test.
      const el = new Audio() as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      el.srcObject = loopback.stream;
      el.volume = preferences.outputVolume / 100;
      if (el.setSinkId && outputSelectable && preferences.outputDeviceId !== "default") {
        await el.setSinkId(preferences.outputDeviceId).catch(() => {});
      }
      playbackRef.current = el;
      await el.play().catch(() => {});

      const buffer = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i += 1) sum += (buffer[i] ?? 0) ** 2;
        const rms = Math.sqrt(sum / buffer.length);
        // Map roughly -60 dBFS..0 dBFS to 0..100.
        const db = 20 * Math.log10(Math.max(rms, 1e-6));
        setTestDb(Math.max(-100, Math.round(db)));
        setLevel(Math.max(0, Math.min(100, Math.round(((db + 60) / 60) * 100))));
        frameRef.current = requestAnimationFrame(tick);
      };
      frameRef.current = requestAnimationFrame(tick);
      setTesting(true);
    } catch (err) {
      stopMicTest();
      if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
        setMicError("Microphone permission was denied. Allow microphone access in your browser to test your input.");
      } else if (err instanceof DOMException && (err.name === "NotFoundError" || err.name === "OverconstrainedError")) {
        setMicError("The selected microphone was not found. Choose another input device.");
      } else {
        setMicError("Could not access microphone for local testing.");
      }
    }
  }

  const activeInput = inputs.some((item) => item.value === preferences.inputDeviceId)
    ? preferences.inputDeviceId
    : "default";
  const activeOutput = outputs.some((item) => item.value === preferences.outputDeviceId)
    ? preferences.outputDeviceId
    : "default";

  return (
    <div className="settings-section-stack">
      {!outputSelectable && (
        <div className="settings-callout">
          <Headphones size={18} aria-hidden="true" />
          <div>
            <strong>Output device selection isn’t supported in this browser</strong>
            <p>Voice audio plays through your system’s default output. Chromium-based browsers support choosing a device.</p>
          </div>
        </div>
      )}

      <section className="settings-group" aria-labelledby={`${id}-devices`}>
        <h3 id={`${id}-devices`} className="settings-group-title">Voice Settings</h3>
        <div className="settings-device-grid">
          <div className="settings-field">
            <label htmlFor={`${id}-input-device`} className="settings-label">Input Device</label>
            <select
              id={`${id}-input-device`}
              className="settings-select"
              value={activeInput}
              onChange={(event) => {
                updatePreferences({ inputDeviceId: event.target.value });
                // Stop a running test; the next one uses the new device.
                if (testing) stopMicTest();
              }}
            >
              {inputs.map((device) => (
                <option key={device.value} value={device.value}>
                  {device.label}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-field">
            <label htmlFor={`${id}-output-device`} className="settings-label">Output Device</label>
            <select
              id={`${id}-output-device`}
              className="settings-select"
              disabled={!outputSelectable}
              value={activeOutput}
              onChange={(event) => updatePreferences({ outputDeviceId: event.target.value })}
            >
              {outputs.map((device) => (
                <option key={device.value} value={device.value}>
                  {device.label}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-field">
            <div className="settings-slider-header">
              <label htmlFor={`${id}-input-volume`} className="settings-label">Input Volume</label>
              <span className="settings-slider-value">{preferences.inputVolume}%</span>
            </div>
            <input
              id={`${id}-input-volume`}
              type="range"
              min={0}
              max={100}
              value={preferences.inputVolume}
              onChange={(event) => updatePreferences({ inputVolume: Number(event.target.value) })}
              className="settings-range"
            />
          </div>

          <div className="settings-field">
            <div className="settings-slider-header">
              <label htmlFor={`${id}-output-volume`} className="settings-label">Output Volume</label>
              <span className="settings-slider-value">{preferences.outputVolume}%</span>
            </div>
            <input
              id={`${id}-output-volume`}
              type="range"
              min={0}
              max={100}
              value={preferences.outputVolume}
              onChange={(event) => updatePreferences({ outputVolume: Number(event.target.value) })}
              className="settings-range"
            />
          </div>
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-mic-test`}>
        <h3 id={`${id}-mic-test`} className="settings-group-title">Mic Test</h3>
        <p className="settings-description">
          Having mic issues? Start a test and say something — we’ll play your voice back to you through your output device. Use headphones to avoid echo. Audio stays on this device and is never sent to a server.
        </p>
        <div className="settings-mic-test-row">
          <Button
            type="button"
            variant={testing ? "outline" : "default"}
            size="sm"
            onClick={() => {
              if (testing) stopMicTest();
              else void startMicTest();
            }}
          >
            {testing ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
            {testing ? "Stop Testing" : "Test Microphone"}
          </Button>
          <div
            className="settings-mic-meter"
            role="meter"
            aria-label="Microphone input level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={level}
          >
            {Array.from({ length: 24 }).map((_, idx) => {
              const threshold = Math.round(((idx + 1) / 24) * 100);
              const active = testing && level >= threshold;
              return (
                <span
                  key={idx}
                  className={`settings-mic-bar${active ? " is-active" : ""}`}
                  aria-hidden="true"
                />
              );
            })}
          </div>
        </div>
        {micError && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {micError}
          </p>
        )}
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-input-mode`}>
        <h3 id={`${id}-input-mode`} className="settings-group-title">Input Mode</h3>
        <p className="settings-description">
          Applies immediately, including during a call. Saved locally for this browser.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-input-mode`}>
          <button
            type="button"
            role="radio"
            aria-checked={preferences.inputMode === "voice-activity"}
            className={`settings-choice-card${preferences.inputMode === "voice-activity" ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ inputMode: "voice-activity" })}
          >
            <Mic size={18} aria-hidden="true" />
            <div>
              <strong>Voice Activity</strong>
              <span>Automatically transmit when you speak</span>
            </div>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={preferences.inputMode === "push-to-talk"}
            className={`settings-choice-card${preferences.inputMode === "push-to-talk" ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ inputMode: "push-to-talk" })}
          >
            <Volume2 size={18} aria-hidden="true" />
            <div>
              <strong>Push to Talk</strong>
              <span>Only transmit while holding your keybind</span>
            </div>
          </button>
        </div>
        {preferences.inputMode === "voice-activity" && (
          <div className="settings-field mt-3">
            <ToggleRow
              label="Automatically determine input sensitivity"
              description="Learns your background noise level and only transmits when you're louder than it."
              checked={preferences.vadAuto}
              onChange={(v) => updatePreferences({ vadAuto: v })}
            />
            <div className="settings-slider-header">
              <label htmlFor={`${id}-vad`} className="settings-label">Input Sensitivity</label>
              <span className="settings-slider-value">
                {preferences.vadAuto ? "Automatic" : `${preferences.vadThresholdDb} dBFS`}
              </span>
            </div>
            <div className="relative">
              <div
                className="voice-sensitivity-level"
                aria-hidden="true"
                style={{ width: `${liveDb === null ? 0 : Math.max(0, Math.min(100, liveDb + 100))}%` }}
              />
              <input
                id={`${id}-vad`}
                type="range"
                min={-100}
                max={0}
                step={1}
                disabled={preferences.vadAuto}
                value={preferences.vadThresholdDb}
                aria-valuetext={`${preferences.vadThresholdDb} dBFS`}
                onChange={(event) => updatePreferences({ vadThresholdDb: Number(event.target.value) })}
                className="settings-range relative"
              />
            </div>
            <p className="settings-description">
              {liveDb === null
                ? "Start the Mic Test (or join a call) to see your live level against the threshold."
                : `Live level: ${liveDb} dBFS. Audio below the threshold is not transmitted.`}
            </p>
          </div>
        )}
        {preferences.inputMode === "push-to-talk" && (
          <div className="settings-field mt-3">
            <span className="settings-label" id={`${id}-ptt-label`}>Push to Talk Keybind</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-describedby={`${id}-ptt-help`}
                aria-labelledby={`${id}-ptt-label`}
                onClick={() => setRecordingKey(true)}
                onKeyDown={(event) => {
                  if (!recordingKey) return;
                  event.preventDefault();
                  if (event.code !== "Escape" && /^[A-Za-z0-9]{1,24}$/.test(event.code)) {
                    updatePreferences({ pushToTalkKey: event.code });
                  }
                  setRecordingKey(false);
                }}
                onBlur={() => setRecordingKey(false)}
              >
                {recordingKey ? "Press a key…" : keyLabel(preferences.pushToTalkKey)}
              </Button>
            </div>
            <div className="settings-slider-header mt-3">
              <label htmlFor={`${id}-ptt-delay`} className="settings-label">Push to Talk Release Delay</label>
              <span className="settings-slider-value">{preferences.pushToTalkReleaseMs} ms</span>
            </div>
            <input
              id={`${id}-ptt-delay`}
              type="range"
              min={0}
              max={1000}
              step={20}
              value={preferences.pushToTalkReleaseMs}
              onChange={(event) => updatePreferences({ pushToTalkReleaseMs: Number(event.target.value) })}
              className="settings-range"
            />
            <p id={`${id}-ptt-help`} className="settings-description">
              Works while Core is the focused tab and you aren’t typing in a text field. System-wide push to talk would require a desktop app.
            </p>
          </div>
        )}
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-processing`}>
        <h3 id={`${id}-processing`} className="settings-group-title">Voice Processing</h3>
        <p className="settings-description">
          Processing runs in your browser on this device. Changes apply immediately, including during a call.
        </p>
        <ToggleRow
          label="Echo Cancellation"
          description="Stops other people's voices from your speakers being picked up by your microphone."
          checked={preferences.echoCancellation}
          onChange={(v) => updatePreferences({ echoCancellation: v })}
        />
        <ToggleRow
          label="Noise Suppression"
          description="Your browser's standard noise suppression: reduces fans, hum and steady background noise. It is not Krisp."
          checked={preferences.noiseSuppression}
          onChange={(v) => updatePreferences({ noiseSuppression: v })}
        />
        <ToggleRow
          label="Automatic Gain Control"
          description="Evens out your volume. Turn off for studio microphones or audio interfaces."
          checked={preferences.autoGainControl}
          onChange={(v) => updatePreferences({ autoGainControl: v })}
        />
        {voiceIsolationSupported ? (
          <ToggleRow
            label="Voice Isolation"
            description="Uses your system's voice isolation where available, for stronger background removal."
            checked={preferences.voiceIsolation}
            onChange={(v) => updatePreferences({ voiceIsolation: v })}
          />
        ) : (
          <p className="settings-description py-2">Voice Isolation isn't available in this browser.</p>
        )}
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-quality`}>
        <h3 id={`${id}-quality`} className="settings-group-title">Audio Quality</h3>
        <p className="settings-description">
          Target bitrate for your microphone. Silence is not transmitted, and redundant packets protect against packet loss.
          A higher bitrate only helps with a good microphone and a stable connection.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-quality`}>
          {QUALITY_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={preferences.audioQuality === o.value}
              className={`settings-choice-card${preferences.audioQuality === o.value ? " is-selected" : ""}`}
              onClick={() => updatePreferences({ audioQuality: o.value })}
            >
              <div>
                <strong>{o.label}</strong>
                <span>{o.detail}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <hr className="settings-divider" />

      <VideoSettings />

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-diag`}>
        <h3 id={`${id}-diag`} className="settings-group-title">Voice Connection</h3>
        {!inCall ? (
          <p className="settings-description">Join a voice channel to see live connection statistics.</p>
        ) : (
          <dl className="voice-diagnostics">
            <dt>Status</dt><dd>Connected</dd>
            <dt>Quality</dt><dd className="capitalize">{voice.quality}</dd>
            <dt>Round-trip time</dt><dd>{fmt(diagnostics?.rttMs, " ms")}</dd>
            <dt>Jitter</dt><dd>{fmt(diagnostics?.jitterMs, " ms")}</dd>
            <dt>Upload packet loss</dt><dd>{fmt(diagnostics?.sendLossPct, "%")}</dd>
            <dt>Download packet loss</dt><dd>{fmt(diagnostics?.receiveLossPct, "%")}</dd>
            <dt>Outgoing audio</dt><dd>{fmt(diagnostics?.sendKbps, " kbps")}</dd>
            <dt>Incoming audio</dt><dd>{fmt(diagnostics?.receiveKbps, " kbps")}</dd>
            <dt>Codec</dt><dd>{diagnostics?.codec ?? "—"}</dd>
            <dt>Microphone</dt><dd>{diagnostics?.gateOpen === null || diagnostics === null ? "—" : diagnostics.gateOpen ? "Transmitting" : "Below threshold"}</dd>
          </dl>
        )}
      </section>

      <hr className="settings-divider" />

      <section className="settings-group">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            stopMicTest();
            const patch: Partial<AppPreferences> = {};
            for (const key of VOICE_PREFERENCE_KEYS) (patch as Record<string, unknown>)[key] = defaultPreferences[key];
            updatePreferences(patch);
          }}
        >
          <RotateCcw size={15} aria-hidden="true" /> Reset Voice Settings
        </Button>
      </section>
    </div>
  );
}

function fmt(v: number | null | undefined, unit: string) {
  return v === null || v === undefined ? "—" : `${v}${unit}`;
}
