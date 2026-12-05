import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Video, VideoOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePreferences, type CameraQuality, type StreamQuality } from "@/features/settings/settings-context";

const CAMERA_OPTIONS: { value: CameraQuality; label: string; detail: string }[] = [
  { value: "360p", label: "360p", detail: "Lower bandwidth and CPU." },
  { value: "720p", label: "720p", detail: "Sharper video; recommended." },
];

const STREAM_OPTIONS: { value: StreamQuality; label: string; detail: string }[] = [
  { value: "480p15", label: "480p · 15 FPS", detail: "Light. Good for documents and slow content." },
  { value: "720p30", label: "720p · 30 FPS", detail: "Balanced; recommended." },
  { value: "1080p30", label: "1080p · 30 FPS", detail: "Needs a fast upload and a capable device." },
];

/** Camera selection with a local-only preview, and video/stream quality targets. */
export function VideoSettings() {
  const { preferences, updatePreferences } = usePreferences();
  const id = useId();
  const [cameras, setCameras] = useState<{ value: string; label: string }[]>([{ value: "default", label: "Default Camera" }]);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const refresh = useCallback(async () => {
    const list = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? [];
    let n = 0;
    const items = [{ value: "default", label: "Default Camera" }];
    for (const d of list) {
      if (d.kind !== "videoinput") continue;
      n += 1;
      if (d.deviceId && d.deviceId !== "default") items.push({ value: d.deviceId, label: d.label.trim() || `Camera ${n}` });
    }
    setCameras(items);
  }, []);

  const stop = useCallback(() => {
    for (const t of streamRef.current?.getTracks() ?? []) t.stop();
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPreviewing(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void refresh(), 0);
    return () => {
      window.clearTimeout(t);
      stop();
    };
  }, [refresh, stop]);

  async function start(deviceId = preferences.cameraDeviceId) {
    stop();
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId !== "default" ? { deviceId: { exact: deviceId } } : true,
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setPreviewing(true);
      void refresh();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      setError(
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "The selected camera was not found."
            : "Couldn't start the camera preview.",
      );
    }
  }

  const active = cameras.some((c) => c.value === preferences.cameraDeviceId) ? preferences.cameraDeviceId : "default";

  return (
    <section className="settings-group" aria-labelledby={`${id}-video`}>
      <h3 id={`${id}-video`} className="settings-group-title">Video Settings</h3>
      <div className="settings-field">
        <label htmlFor={`${id}-camera`} className="settings-label">Camera</label>
        <select
          id={`${id}-camera`}
          className="settings-select"
          value={active}
          onChange={(e) => {
            updatePreferences({ cameraDeviceId: e.target.value });
            if (previewing) void start(e.target.value);
          }}
        >
          {cameras.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </div>
      <div className="voice-camera-preview">
        <video ref={videoRef} autoPlay playsInline muted className={previewing ? "is-mirrored" : "hidden"} aria-label="Camera preview" />
        {!previewing && <VideoOff size={28} aria-hidden="true" className="text-muted-foreground" />}
      </div>
      <Button type="button" size="sm" variant={previewing ? "outline" : "default"} onClick={() => (previewing ? stop() : void start())}>
        {previewing ? <VideoOff size={15} aria-hidden="true" /> : <Video size={15} aria-hidden="true" />}
        {previewing ? "Stop Preview" : "Test Video"}
      </Button>
      <p className="settings-description">The preview stays on this device and is not sent to anyone.</p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

      <p className="settings-label mt-4" id={`${id}-camq`}>Camera Quality</p>
      <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-camq`}>
        {CAMERA_OPTIONS.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={preferences.cameraQuality === o.value}
            className={`settings-choice-card${preferences.cameraQuality === o.value ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ cameraQuality: o.value })}>
            <div><strong>{o.label}</strong><span>{o.detail}</span></div>
          </button>
        ))}
      </div>

      <p className="settings-label mt-4" id={`${id}-streamq`}>Screen Share Quality</p>
      <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-streamq`}>
        {STREAM_OPTIONS.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={preferences.streamQuality === o.value}
            className={`settings-choice-card${preferences.streamQuality === o.value ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ streamQuality: o.value })}>
            <div><strong>{o.label}</strong><span>{o.detail}</span></div>
          </button>
        ))}
      </div>
      <p className="settings-description">
        Targets, not guarantees: your browser and network decide what is actually delivered. Applies the next time you turn on your camera or start sharing.
        Which windows can be shared, and whether audio can be included, depends on your browser and operating system.
      </p>
    </section>
  );
}
