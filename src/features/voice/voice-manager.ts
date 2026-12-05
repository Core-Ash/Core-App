import {
  ConnectionQuality,
  DisconnectReason,
  type LocalAudioTrack,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
  AudioPresets,
  type AudioCaptureOptions,
  type AudioPreset,
  type RemoteAudioTrack,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type AudioProcessorOptions,
} from "livekit-client";
import { ApiError } from "@/lib/api/errors";
import type { ApiClient } from "@/lib/api/client";
import { voiceApi } from "./api";
import gateWorkletUrl from "./input-gate.worklet.js?url&no-inline";
import {
  initialVoiceSnapshot,
  type LiveParticipant,
  type VideoSource,
  type VideoTile,
  type VoiceQuality,
  type VoiceSnapshot,
  type VoiceTarget,
} from "./types";

export interface VoiceAudioSettings {
  inputDeviceId: string;
  outputDeviceId: string;
  /** 0-100, applied as microphone gain. */
  inputVolume: number;
  /** 0-100, applied to all received audio. */
  outputVolume: number;
  inputMode: "voice-activity" | "push-to-talk";
  pushToTalkKey: string;
  /** Milliseconds the microphone stays open after the push-to-talk key is released. */
  pushToTalkReleaseMs: number;
  /** Voice Activity: automatic threshold, or the manual threshold in dBFS. */
  vadAuto: boolean;
  vadThresholdDb: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  /** Only honoured where the browser reports support. */
  voiceIsolation: boolean;
  audioQuality: VoiceAudioQuality;
  cameraDeviceId: string;
  cameraQuality: CameraQuality;
  streamQuality: StreamQuality;
}

export type CameraQuality = "360p" | "720p";
export type StreamQuality = "480p15" | "720p30" | "1080p30";

/** Camera publish targets; simulcast adds lower layers for small tiles and weak links. */
export const CAMERA_PRESET = { "360p": VideoPresets.h360, "720p": VideoPresets.h720 } as const;
/** Screen share targets. These are targets: the browser and network decide what is delivered. */
export const STREAM_PRESET: Record<StreamQuality, { width: number; height: number; fps: number; bitrate: number }> = {
  "480p15": { width: 854, height: 480, fps: 15, bitrate: 700_000 },
  "720p30": { width: 1280, height: 720, fps: 30, bitrate: ScreenSharePresets.h720fps30.encoding.maxBitrate },
  "1080p30": { width: 1920, height: 1080, fps: 30, bitrate: ScreenSharePresets.h1080fps30.encoding.maxBitrate },
};

export type VoiceAudioQuality = "low" | "standard" | "high";

/** Opus targets per quality (mono): 24 / 48 / 96 kbps. DTX + RED stay on for all. */
export const AUDIO_QUALITY_PRESET: Record<VoiceAudioQuality, AudioPreset> = {
  low: AudioPresets.speech,
  standard: AudioPresets.music,
  high: AudioPresets.musicHighQuality,
};

export function supportsVoiceIsolation(): boolean {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getSupportedConstraints) return false;
  return Boolean((navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>).voiceIsolation);
}

export function captureOptions(s: VoiceAudioSettings): AudioCaptureOptions {
  return {
    echoCancellation: s.echoCancellation,
    noiseSuppression: s.noiseSuppression,
    autoGainControl: s.autoGainControl,
    ...(supportsVoiceIsolation() ? { voiceIsolation: s.voiceIsolation } : {}),
    channelCount: 1,
    deviceId: s.inputDeviceId !== "default" ? s.inputDeviceId : undefined,
  };
}

export interface VoiceDiagnostics {
  at: number;
  codec: string | null;
  rttMs: number | null;
  jitterMs: number | null;
  /** Upstream loss as reported by the server, percent. */
  sendLossPct: number | null;
  sendKbps: number | null;
  /** Downstream loss across subscribed audio, percent. */
  receiveLossPct: number | null;
  receiveKbps: number | null;
  inputLevelDb: number | null;
  gateOpen: boolean | null;
}

const USER_VOLUME_KEY = "core.voice.user-volumes.v1";
const LOCAL_MUTE_KEY = "core.voice.local-mutes.v1";
const MAX_RECONNECTS = 3;
const ATTR = {
  serverMute: "core.server_mute",
  serverDeaf: "core.server_deaf",
  selfDeaf: "core.self_deaf",
} as const;

function quality(q: ConnectionQuality | undefined): VoiceQuality {
  switch (q) {
    case ConnectionQuality.Excellent: return "excellent";
    case ConnectionQuality.Good: return "good";
    case ConnectionQuality.Poor: return "poor";
    case ConnectionQuality.Lost: return "lost";
    default: return "unknown";
  }
}

/** Errors are mapped to safe user-facing text; raw messages may contain URLs or tokens. */
function joinErrorMessage(error: unknown): { message: string; retry: boolean } {
  if (error instanceof ApiError) {
    if (error.code === "voice_unavailable") return { message: "Voice is not available on this server yet.", retry: false };
    if (error.status === 403) return { message: "You don't have permission to connect to this voice channel.", retry: false };
    if (error.status === 404) return { message: "This voice channel is no longer available.", retry: false };
    if (error.status === 401) return { message: "Your session has ended. Sign in again to use voice.", retry: false };
    if (error.code === "voice_channel_full") return { message: "This voice channel is full.", retry: false };
    if (error.status === 429) return { message: "Too many voice connection attempts. Try again shortly.", retry: false };
    return { message: "Couldn't reach Core to authorize voice.", retry: true };
  }
  return { message: "Couldn't connect to the voice server. Check your network and try again.", retry: true };
}

function loadUserVolumes(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(USER_VOLUME_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.max(0, Math.min(200, Math.round(v)));
    }
    return out;
  } catch {
    return {};
  }
}

function loadLocalMutes(): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LOCAL_MUTE_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string").slice(0, 500) : []);
  } catch {
    return new Set();
  }
}

interface InputStageParams {
  gain: number;
  gateEnabled: boolean;
  auto: boolean;
  threshold: number;
  holdMs: number;
}

/**
 * Input stage between the microphone and LiveKit: gain plus the voice-activity gate
 * (an AudioWorklet, so it keeps running in background tabs with no added latency).
 * Falls back to a plain GainNode where AudioWorklet is unavailable.
 */
function inputStage(getParams: () => InputStageParams, onLevel: (db: number, open: boolean) => void) {
  let source: MediaStreamAudioSourceNode | undefined;
  let node: AudioWorkletNode | GainNode | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined;
  const loaded = new WeakSet<BaseAudioContext>();
  const processor = {
    name: "core-input-stage",
    processedTrack: undefined as MediaStreamTrack | undefined,
    async init(opts: AudioProcessorOptions) {
      const ctx = opts.audioContext;
      source = ctx.createMediaStreamSource(new MediaStream([opts.track]));
      destination = ctx.createMediaStreamDestination();
      let worklet: AudioWorkletNode | undefined;
      if (ctx.audioWorklet) {
        try {
          if (!loaded.has(ctx)) {
            await ctx.audioWorklet.addModule(gateWorkletUrl);
            loaded.add(ctx);
          }
          worklet = new AudioWorkletNode(ctx, "core-input-gate", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
          worklet.port.onmessage = (e: MessageEvent<{ level: number; open: boolean }>) => onLevel(e.data.level, e.data.open);
        } catch {
          worklet = undefined;
        }
      }
      node = worklet ?? ctx.createGain();
      source.connect(node).connect(destination);
      processor.processedTrack = destination.stream.getAudioTracks()[0];
      processor.update();
    },
    async restart(opts: AudioProcessorOptions) {
      await processor.destroy();
      await processor.init(opts);
    },
    async destroy() {
      source?.disconnect();
      node?.disconnect();
      if (node && "port" in node) node.port.onmessage = null;
      processor.processedTrack?.stop();
      source = node = destination = undefined;
      processor.processedTrack = undefined;
    },
    update() {
      const p = getParams();
      if (!node) return;
      if ("port" in node) node.port.postMessage(p);
      else node.gain.value = p.gain;
    },
  };
  return processor;
}

/**
 * Owns the single active LiveKit room for this client. It lives outside React so
 * switching views, servers or settings never tears down a call, and StrictMode
 * double-mounting cannot create duplicate connections.
 */
export class VoiceManager {
  private room: Room | null = null;
  private snapshot: VoiceSnapshot = initialVoiceSnapshot;
  private listeners = new Set<() => void>();
  private audioHost: HTMLElement | null = null;
  private audioElements = new Map<string, HTMLMediaElement>();
  private userVolumes = loadUserVolumes();
  private localMutes = loadLocalMutes();
  private inputLevel: { db: number; open: boolean } | null = null;
  private lastStats: { at: number; sent: number; recv: number; recvLost: number; recvPackets: number } | null = null;
  private pttReleaseTimer: ReturnType<typeof setTimeout> | undefined;
  /** Remote video track sid -> elements showing it. Only watched video is subscribed. */
  private videoViewers = new Map<string, Set<HTMLVideoElement>>();
  /** The call we were just removed from, so a move that arrives after the removal still works. */
  private removedFrom: { target: VoiceTarget; at: number } | null = null;
  private settings: VoiceAudioSettings;
  private stage: ReturnType<typeof inputStage> | null = null;
  /** Client-side speaking detection: LiveKit's server-side active speakers lag ~0.5–1 s. */
  private levelCtx: AudioContext | null = null;
  private analysers = new Map<string, { track: MediaStreamTrack; node: AnalyserNode; source: MediaStreamAudioSourceNode }>();
  private loudAt = new Map<string, number>();
  private speakingTimer: ReturnType<typeof setInterval> | undefined;
  private speakingKey = "";
  /** Mute state remembered across deafen, Discord-style. */
  private muteBeforeDeafen = false;
  private generation = 0;
  private reconnects = 0;
  private selfStateTimer: ReturnType<typeof setTimeout> | undefined;
  private onKeyDown = (e: KeyboardEvent) => this.handlePtt(e, true);
  private onKeyUp = (e: KeyboardEvent) => this.handlePtt(e, false);
  // Losing focus releases push-to-talk immediately: never leave an open microphone.
  private onBlur = () => {
    clearTimeout(this.pttReleaseTimer);
    this.setPtt(false);
  };

  constructor(private api: ApiClient, settings: VoiceAudioSettings) {
    this.settings = settings;
  }

  // ---------------------------------------------------------------- store API
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.snapshot;
  private set(patch: Partial<VoiceSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  setApi(api: ApiClient) {
    this.api = api;
  }

  /** Latest measured microphone level (dBFS, before the gate) during a call. */
  getInputLevel() {
    return this.inputLevel;
  }

  isLocallyMuted(userId: string) {
    return this.localMutes.has(userId);
  }

  setLocalMute(userId: string, muted: boolean) {
    if (muted) this.localMutes.add(userId);
    else this.localMutes.delete(userId);
    try { window.localStorage.setItem(LOCAL_MUTE_KEY, JSON.stringify([...this.localMutes])); } catch { /* storage blocked */ }
    this.applyVolumes();
    this.set({});
  }

  /** Real WebRTC statistics for the current call; null when not connected. */
  async getDiagnostics(): Promise<VoiceDiagnostics | null> {
    const room = this.room;
    if (!room || room.state !== "connected") return null;
    const now = Date.now();
    const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    const send = mic ? await mic.getSenderStats().catch(() => undefined) : undefined;
    let codec: string | null = null;
    if (mic) {
      const report = await mic.getRTCStatsReport().catch(() => undefined);
      report?.forEach((r: { type?: string; mimeType?: string }) => {
        if (r.type === "codec" && r.mimeType?.startsWith("audio/")) codec = r.mimeType.slice(6);
      });
    }
    let recv = 0;
    let recvLost = 0;
    let recvPackets = 0;
    let jitter: number | null = null;
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.audioTrackPublications.values()) {
        const t = pub.audioTrack as RemoteAudioTrack | undefined;
        const st = t ? await t.getReceiverStats().catch(() => undefined) : undefined;
        if (!st) continue;
        recv += st.bytesReceived ?? 0;
        recvLost += st.packetsLost ?? 0;
        recvPackets += st.packetsReceived ?? 0;
        if (st.jitter !== undefined) jitter = Math.max(jitter ?? 0, st.jitter);
      }
    }
    const prev = this.lastStats;
    const dt = prev ? (now - prev.at) / 1000 : 0;
    const sent = send?.bytesSent ?? 0;
    const kbps = (bytes: number, before: number) => (prev && dt > 0 ? Math.max(0, Math.round(((bytes - before) * 8) / dt / 1000)) : null);
    const dLost = prev ? recvLost - prev.recvLost : recvLost;
    const dPackets = prev ? recvPackets - prev.recvPackets : recvPackets;
    this.lastStats = { at: now, sent, recv, recvLost, recvPackets };
    const sendLoss = send?.packetsLost !== undefined && send.packetsSent ? (send.packetsLost / (send.packetsSent + send.packetsLost)) * 100 : null;
    return {
      at: now,
      codec,
      rttMs: send?.roundTripTime !== undefined ? Math.round(send.roundTripTime * 1000) : null,
      jitterMs: jitter !== null ? Math.round(jitter * 1000) : send?.jitter !== undefined ? Math.round(send.jitter * 1000) : null,
      sendLossPct: sendLoss !== null ? Math.round(sendLoss * 10) / 10 : null,
      sendKbps: mic ? kbps(sent, prev?.sent ?? 0) : null,
      receiveLossPct: dPackets + dLost > 0 ? Math.round((Math.max(0, dLost) / (dPackets + Math.max(0, dLost))) * 1000) / 10 : null,
      receiveKbps: room.remoteParticipants.size ? kbps(recv, prev?.recv ?? 0) : null,
      inputLevelDb: this.inputLevel ? Math.round(this.inputLevel.db) : null,
      gateOpen: this.inputLevel?.open ?? null,
    };
  }

  getUserVolume(userId: string) {
    return this.userVolumes[userId] ?? 100;
  }

  setUserVolume(userId: string, percent: number) {
    this.userVolumes[userId] = Math.max(0, Math.min(200, Math.round(percent)));
    try { window.localStorage.setItem(USER_VOLUME_KEY, JSON.stringify(this.userVolumes)); } catch { /* storage full or blocked */ }
    this.applyVolumes();
    this.set({});
  }

  // -------------------------------------------------------------- lifecycle
  async join(target: VoiceTarget, auto = false) {
    const current = this.snapshot;
    if (!auto && current.target?.channelId === target.channelId && ["connecting", "connected", "reconnecting"].includes(current.state)) return;
    const generation = ++this.generation;
    if (!auto) this.reconnects = 0;
    // Keep the existing call until the destination is authorized.
    if (!this.room && !auto) this.set({ state: "connecting", target, error: null, notice: null });
    let grant;
    try {
      grant = await voiceApi.join(this.api, target.channelId);
    } catch (error) {
      if (generation !== this.generation) return;
      const { message, retry } = joinErrorMessage(error);
      // Revoked access or an ended session stops automatic recovery immediately.
      if (auto && retry) return this.handleDisconnect(undefined, target);
      if (this.room) this.set({ error: message });
      else this.set({ ...initialVoiceSnapshot, state: "failed", target, error: message });
      return;
    }
    if (generation !== this.generation) return;
    await this.teardown(false);
    this.set({
      ...initialVoiceSnapshot,
      state: "connecting",
      target,
      selfMute: this.snapshot.selfMute,
      selfDeaf: this.snapshot.selfDeaf,
      canSpeak: grant.can_speak,
      canVideo: grant.can_video,
      serverMute: grant.server_mute,
      serverDeaf: grant.server_deaf,
    });
    const room = new Room({
      // Video is delivered only to elements that show it (and at their size), and
      // publishers stop sending layers nobody watches: protects the media server.
      adaptiveStream: true,
      dynacast: true,
      // Required for per-user gain above 100% and output device selection.
      webAudioMix: true,
      disconnectOnPageLeave: true,
      audioCaptureDefaults: captureOptions(this.settings),
      publishDefaults: {
        audioPreset: AUDIO_QUALITY_PRESET[this.settings.audioQuality],
        // DTX: no packets during silence. RED: redundant frames against packet loss.
        dtx: true,
        red: true,
        forceStereo: false,
        stopMicTrackOnMute: false,
      },
    });
    this.room = room;
    this.bind(room, generation, target);
    try {
      // Audio is subscribed explicitly (below); video only while something shows it.
      await room.connect(grant.url, grant.token, { autoSubscribe: false });
    } catch {
      if (generation !== this.generation) return;
      await this.teardown(false);
      if (auto) return this.handleDisconnect(undefined, target);
      this.set({ ...initialVoiceSnapshot, state: "failed", target, error: "Couldn't connect to the voice server. Check your network and try again." });
      return;
    }
    if (generation !== this.generation) return;
    this.reconnects = 0;
    this.applyDeafen();
    this.set({ state: "connected" });
    this.attachPtt();
    await this.applyOutputDevice();
    await this.syncMicrophone();
    this.refreshParticipants();
    this.startSpeakingDetector();
    this.set({ playbackBlocked: !room.canPlaybackAudio });
    this.queueSelfState();
  }

  async leave() {
    this.generation += 1;
    if (!this.room && this.snapshot.state === "disconnected") return;
    this.set({ state: "disconnecting" });
    await this.teardown(true);
    this.set({ ...initialVoiceSnapshot, selfMute: this.snapshot.selfMute, selfDeaf: this.snapshot.selfDeaf });
  }

  /** A moderator moved us: rejoin the destination through Core's normal authorization. */
  async handleMoveRequest(move: { community_id: string; from_channel_id: string; channel_id: string; channel_name: string }) {
    const recent = this.removedFrom && Date.now() - this.removedFrom.at < 10_000 ? this.removedFrom.target : null;
    const current = this.snapshot.target ?? recent;
    this.removedFrom = null;
    if (!current || current.channelId !== move.from_channel_id || current.communityId !== move.community_id) return;
    await this.join({ ...current, channelId: move.channel_id, channelName: move.channel_name || "Voice" });
    if (this.snapshot.target?.channelId === move.channel_id && this.snapshot.state === "connected") {
      this.set({ notice: `You were moved to ${move.channel_name || "another channel"}.` });
    }
  }

  dismissError() {
    if (this.snapshot.state === "failed") this.set({ ...initialVoiceSnapshot, selfMute: this.snapshot.selfMute, selfDeaf: this.snapshot.selfDeaf });
    else this.set({ error: null, notice: null });
  }

  async destroy() {
    this.generation += 1;
    await this.teardown(true);
    this.snapshot = initialVoiceSnapshot;
    this.listeners.clear();
  }

  private async teardown(clientInitiated: boolean) {
    const room = this.room;
    this.room = null;
    this.detachPtt();
    clearTimeout(this.selfStateTimer);
    clearTimeout(this.pttReleaseTimer);
    this.lastStats = null;
    this.inputLevel = null;
    this.stopSpeakingDetector();
    this.videoViewers.clear();
    for (const el of this.audioElements.values()) el.remove();
    this.audioElements.clear();
    if (room) {
      room.removeAllListeners();
      // disconnect() stops and releases local tracks (the microphone light goes off).
      await room.disconnect(clientInitiated).catch(() => {});
    }
    this.stage = null;
  }

  // -------------------------------------------------------------- controls
  async toggleMute() {
    const next = !this.snapshot.selfMute;
    if (!next && this.snapshot.selfDeaf) {
      // Unmuting while deafened also undeafens, as in Discord.
      this.set({ selfDeaf: false });
      this.applyDeafen();
    }
    if (next) {
      // Muting always releases a held push-to-talk key.
      clearTimeout(this.pttReleaseTimer);
      this.set({ pttActive: false });
    }
    this.set({ selfMute: next });
    await this.syncMicrophone();
    this.queueSelfState();
  }

  async toggleDeafen() {
    const deaf = !this.snapshot.selfDeaf;
    if (deaf) {
      this.muteBeforeDeafen = this.snapshot.selfMute;
      this.set({ selfDeaf: true, selfMute: true });
    } else {
      this.set({ selfDeaf: false, selfMute: this.muteBeforeDeafen });
    }
    this.applyDeafen();
    await this.syncMicrophone();
    this.queueSelfState();
  }

  async toggleCamera() {
    const room = this.room;
    if (!room || room.state !== "connected" || !this.snapshot.canVideo) return;
    const on = !room.localParticipant.isCameraEnabled;
    const preset = CAMERA_PRESET[this.settings.cameraQuality];
    try {
      await room.localParticipant.setCameraEnabled(
        on,
        on ? { resolution: preset.resolution, deviceId: this.settings.cameraDeviceId !== "default" ? this.settings.cameraDeviceId : undefined } : undefined,
        on ? { videoEncoding: preset.encoding, simulcast: true } : undefined,
      );
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      this.set({
        notice:
          name === "NotAllowedError" || name === "PermissionDeniedError"
            ? "Camera access is blocked. Allow the camera in your browser to turn it on."
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "No usable camera was found."
              : "Couldn't start your camera.",
      });
    }
    this.refreshParticipants();
  }

  async toggleScreenShare() {
    const room = this.room;
    if (!room || room.state !== "connected" || !this.snapshot.canVideo) return;
    const on = !room.localParticipant.isScreenShareEnabled;
    const q = STREAM_PRESET[this.settings.streamQuality];
    try {
      await room.localParticipant.setScreenShareEnabled(
        on,
        on
          ? {
              // The browser's picker decides what can be shared and whether audio is available.
              audio: true,
              systemAudio: "include",
              selfBrowserSurface: "exclude",
              surfaceSwitching: "include",
              resolution: { width: q.width, height: q.height, frameRate: q.fps },
              contentHint: "motion",
            }
          : undefined,
        on ? { screenShareEncoding: { maxBitrate: q.bitrate, maxFramerate: q.fps } } : undefined,
      );
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      // Closing the picker is not an error.
      if (name !== "NotAllowedError" && name !== "AbortError") this.set({ notice: "Couldn't start screen sharing." });
    }
    this.refreshParticipants();
  }

  /**
   * Shows a camera or screen share in `el`. Only shown videos are delivered
   * (adaptive stream), so watching a stream is opt-in. Returns a cleanup.
   */
  attachVideo(userId: string, source: VideoSource, el: HTMLVideoElement): () => void {
    const room = this.room;
    if (!room) return () => {};
    const kind = source === "camera" ? Track.Source.Camera : Track.Source.ScreenShare;
    if (room.localParticipant.identity === userId) {
      const track = room.localParticipant.getTrackPublication(kind)?.track;
      track?.attach(el);
      return () => void track?.detach(el);
    }
    const pub = room.remoteParticipants.get(userId)?.getTrackPublication(kind) as RemoteTrackPublication | undefined;
    if (!pub) return () => {};
    const sid = pub.trackSid;
    const viewers = this.videoViewers.get(sid) ?? new Set<HTMLVideoElement>();
    viewers.add(el);
    this.videoViewers.set(sid, viewers);
    // Subscribing starts delivery; TrackSubscribed attaches the element.
    if (pub.track) pub.track.attach(el);
    else pub.setSubscribed(true);
    return () => {
      pub.track?.detach(el);
      viewers.delete(el);
      if (viewers.size === 0) {
        this.videoViewers.delete(sid);
        if (this.room === room) pub.setSubscribed(false);
      }
    };
  }

  async startAudio() {
    await this.room?.startAudio().catch(() => {});
    this.set({ playbackBlocked: !(this.room?.canPlaybackAudio ?? true) });
  }

  async updateSettings(next: VoiceAudioSettings) {
    const prev = this.settings;
    this.settings = next;
    const room = this.room;
    if (!room) return;
    if (next.inputMode !== prev.inputMode || next.pushToTalkKey !== prev.pushToTalkKey) {
      this.setPtt(false);
      await this.syncMicrophone();
    }
    if (next.inputDeviceId !== prev.inputDeviceId) {
      await room.switchActiveDevice("audioinput", next.inputDeviceId).catch(() => {
        this.set({ notice: "The selected microphone is unavailable; using the default device." });
      });
    }
    if (next.outputDeviceId !== prev.outputDeviceId) await this.applyOutputDevice();
    const processingChanged =
      next.echoCancellation !== prev.echoCancellation ||
      next.noiseSuppression !== prev.noiseSuppression ||
      next.autoGainControl !== prev.autoGainControl ||
      next.voiceIsolation !== prev.voiceIsolation;
    room.options.audioCaptureDefaults = captureOptions(next);
    const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    if (processingChanged && mic) {
      // Re-acquire the microphone with the new constraints; mute state is untouched.
      await mic.restartTrack(captureOptions(next)).catch(() => {
        this.set({ notice: "Couldn't apply the new microphone processing settings." });
      });
    }
    if (next.audioQuality !== prev.audioQuality) {
      room.options.publishDefaults = { ...room.options.publishDefaults, audioPreset: AUDIO_QUALITY_PRESET[next.audioQuality] };
      // The bitrate is fixed at publish time: republish the microphone once.
      if (mic) {
        await room.localParticipant.unpublishTrack(mic, true).catch(() => {});
        this.stage = null;
        await this.syncMicrophone();
      }
    }
    if (
      next.inputVolume !== prev.inputVolume ||
      next.vadAuto !== prev.vadAuto ||
      next.vadThresholdDb !== prev.vadThresholdDb ||
      next.inputMode !== prev.inputMode
    ) await this.applyInputGain();
    if (next.outputVolume !== prev.outputVolume) this.applyVolumes();
  }

  // -------------------------------------------------------------- internals
  private bind(room: Room, generation: number, target: VoiceTarget) {
    const live = () => generation === this.generation && this.room === room;
    room
      .on(RoomEvent.Reconnecting, () => live() && this.set({ state: "reconnecting" }))
      .on(RoomEvent.SignalReconnecting, () => live() && this.set({ state: "reconnecting" }))
      .on(RoomEvent.Reconnected, () => {
        if (!live()) return;
        this.set({ state: "connected" });
        void this.syncMicrophone();
      })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (!live()) return;
        void this.handleDisconnect(reason, target);
      })
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, participant) => {
        if (!live()) return;
        if (track.kind !== Track.Kind.Audio) {
          const viewers = this.videoViewers.get(pub.trackSid);
          if (viewers?.size) for (const el of viewers) track.attach(el);
          else pub.setSubscribed(false);
          this.refreshParticipants();
          return;
        }
        const el = track.attach();
        el.dataset.voiceUser = participant.identity;
        this.audioHost ??= Object.assign(document.createElement("div"), { hidden: true });
        if (!this.audioHost.isConnected) document.body.append(this.audioHost);
        this.audioHost.append(el);
        this.audioElements.set(pub.trackSid, el);
        this.applyVolumes();
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, pub: RemoteTrackPublication) => {
        track.detach().forEach((el) => el.remove());
        this.audioElements.get(pub.trackSid)?.remove();
        this.audioElements.delete(pub.trackSid);
      })
      .on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication) => {
        if (!live()) return;
        // Audio follows deafen; video waits until someone watches it.
        if (pub.kind === Track.Kind.Audio) pub.setSubscribed(!this.snapshot.selfDeaf);
        else if (this.videoViewers.get(pub.trackSid)?.size) pub.setSubscribed(true);
        this.refreshParticipants();
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => live() && this.set({ playbackBlocked: !room.canPlaybackAudio }))
      .on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant: Participant) => {
        if (!live() || !participant.isLocal) return;
        const canPublish = Boolean(participant.permissions?.canPublish);
        // Losing publish rights (server mute or Speak revoked) leaves the user muted;
        // regaining them never turns the microphone on by itself.
        const sources = participant.permissions?.canPublishSources ?? [];
        // An empty list with canPublish means every source is allowed.
        const allows = (s: number) => canPublish && (sources.length === 0 || sources.includes(s));
        const canSpeak = allows(2);
        const canVideo = allows(1);
        if (!canSpeak) this.set({ selfMute: true });
        if (!canVideo) {
          void room.localParticipant.setCameraEnabled(false).catch(() => {});
          void room.localParticipant.setScreenShareEnabled(false).catch(() => {});
        }
        this.set({ canSpeak, canVideo });
        void this.syncMicrophone();
      })
      .on(RoomEvent.ParticipantAttributesChanged, (_changed, participant: Participant) => {
        if (!live()) return;
        if (participant.isLocal) {
          this.set({
            serverMute: participant.attributes[ATTR.serverMute] === "1",
            serverDeaf: participant.attributes[ATTR.serverDeaf] === "1",
          });
        }
        this.refreshParticipants();
      })
      .on(RoomEvent.ConnectionQualityChanged, (q: ConnectionQuality, participant: Participant) => {
        if (!live()) return;
        if (participant.isLocal) this.set({ quality: quality(q) });
        this.refreshParticipants();
      })
      .on(RoomEvent.MediaDevicesChanged, () => {
        if (!live()) return;
        void this.recoverInputDevice(room);
      })
      .on(RoomEvent.MediaDevicesError, (error: Error) => {
        if (!live()) return;
        const denied = error.name === "NotAllowedError" || error.name === "PermissionDeniedError";
        this.set({
          selfMute: true,
          notice: denied
            ? "Microphone access is blocked. You can still listen; allow the microphone in your browser to speak."
            : "No usable microphone was found. You can still listen.",
        });
      });
    const refresh = () => live() && this.refreshParticipants();
    for (const ev of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.TrackUnpublished,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
    ] as const) {
      room.on(ev, refresh);
    }
  }

  private async handleDisconnect(reason: DisconnectReason | undefined, target: VoiceTarget) {
    const keep = { selfMute: this.snapshot.selfMute, selfDeaf: this.snapshot.selfDeaf };
    await this.teardown(false);
    const terminal: Partial<Record<DisconnectReason, string>> = {
      [DisconnectReason.PARTICIPANT_REMOVED]: "You were disconnected from voice.",
      [DisconnectReason.ROOM_DELETED]: "The voice channel was closed.",
      [DisconnectReason.DUPLICATE_IDENTITY]: "Voice connected from another tab or device.",
      [DisconnectReason.CLIENT_INITIATED]: "",
    };
    if (reason === DisconnectReason.PARTICIPANT_REMOVED) this.removedFrom = { target, at: Date.now() };
    if (reason !== undefined && reason in terminal) {
      const message = terminal[reason] || null;
      this.set({ ...initialVoiceSnapshot, ...keep, notice: message });
      return;
    }
    // Unexpected loss (network, server restart): re-authorize through Core, bounded.
    if (this.reconnects < MAX_RECONNECTS) {
      this.reconnects += 1;
      const attempt = this.reconnects;
      this.set({ ...initialVoiceSnapshot, ...keep, state: "reconnecting", target });
      const generation = this.generation;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      if (generation !== this.generation) return;
      await this.join(target, true);
      return;
    }
    this.set({ ...initialVoiceSnapshot, ...keep, state: "failed", target, error: "Lost connection to voice." });
  }

  /** Effective microphone state = intent ∧ permission ∧ (VAD | PTT held). */
  private async syncMicrophone() {
    const room = this.room;
    if (!room || room.state !== "connected") return;
    const s = this.snapshot;
    const ptt = this.settings.inputMode === "push-to-talk";
    const want = s.canSpeak && !s.serverMute && !s.selfMute && !s.selfDeaf && (!ptt || s.pttActive);
    const local = room.localParticipant;
    try {
      if (want) {
        await local.setMicrophoneEnabled(true);
        await this.applyInputGain();
      } else if (local.getTrackPublication(Track.Source.Microphone)) {
        await local.setMicrophoneEnabled(false);
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const denied = name === "NotAllowedError" || name === "PermissionDeniedError";
      this.set({
        selfMute: true,
        notice: denied
          ? "Microphone access is blocked. You can still listen; allow the microphone in your browser to speak."
          : "Couldn't start your microphone. You can still listen.",
      });
    }
    this.refreshParticipants();
  }

  private stageParams(): InputStageParams {
    const s = this.settings;
    return {
      gain: s.inputVolume / 100,
      // Push-to-talk is its own gate; the level gate applies to Voice Activity only.
      gateEnabled: s.inputMode === "voice-activity",
      auto: s.vadAuto,
      threshold: s.vadThresholdDb,
      holdMs: 300,
    };
  }

  private async applyInputGain() {
    const track = this.room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    if (!track) return;
    if (this.stage && track.getProcessor() === this.stage) {
      this.stage.update();
      return;
    }
    this.stage = inputStage(() => this.stageParams(), (db, open) => { this.inputLevel = { db, open }; });
    await track.setProcessor(this.stage).catch(() => {
      this.stage = null;
    });
  }

  private applyDeafen() {
    const room = this.room;
    if (!room) return;
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.audioTrackPublications.values()) pub.setSubscribed(!this.snapshot.selfDeaf);
    }
  }

  private applyVolumes() {
    const room = this.room;
    if (!room) return;
    const master = this.settings.outputVolume / 100;
    for (const p of room.remoteParticipants.values()) {
      const v = this.localMutes.has(p.identity) ? 0 : master * (this.getUserVolume(p.identity) / 100);
      for (const pub of p.audioTrackPublications.values()) {
        const track = pub.audioTrack;
        if (track && "setVolume" in track) (track as { setVolume(v: number): void }).setVolume(v);
      }
    }
  }

  private async applyOutputDevice() {
    const room = this.room;
    if (!room) return;
    await room.switchActiveDevice("audiooutput", this.settings.outputDeviceId).catch(() => {
      if (this.settings.outputDeviceId !== "default") {
        this.set({ notice: "This browser can't switch audio output; using the system default." });
      }
    });
  }

  private async recoverInputDevice(room: Room) {
    const devices = await Room.getLocalDevices("audioinput", false).catch(() => []);
    const active = room.getActiveDevice("audioinput");
    if (active && active !== "default" && !devices.some((d) => d.deviceId === active)) {
      await room.switchActiveDevice("audioinput", "default").catch(() => {});
      this.set({ notice: "Your microphone was disconnected; switched to the default device." });
    }
  }

  private startSpeakingDetector() {
    this.stopSpeakingDetector();
    if (typeof window === "undefined" || typeof AudioContext === "undefined") return;
    this.speakingTimer = setInterval(() => this.pollSpeaking(), 50);
  }

  private stopSpeakingDetector() {
    clearInterval(this.speakingTimer);
    this.speakingTimer = undefined;
    for (const a of this.analysers.values()) a.source.disconnect();
    this.analysers.clear();
    this.loudAt.clear();
    this.speakingKey = "";
    void this.levelCtx?.close().catch(() => {});
    this.levelCtx = null;
  }

  private remoteLevelDb(identity: string, track: MediaStreamTrack): number | null {
    try {
      this.levelCtx ??= new AudioContext();
      if (this.levelCtx.state === "suspended") void this.levelCtx.resume().catch(() => {});
      let a = this.analysers.get(identity);
      if (!a || a.track !== track) {
        a?.source.disconnect();
        const source = this.levelCtx.createMediaStreamSource(new MediaStream([track]));
        const node = this.levelCtx.createAnalyser();
        node.fftSize = 512;
        source.connect(node);
        a = { track, node, source };
        this.analysers.set(identity, a);
      }
      const buf = new Float32Array(a.node.fftSize);
      a.node.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      return 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-10);
    } catch {
      return null;
    }
  }

  /** Marks speakers within ~50 ms of sound; holds 250 ms so the outline doesn't flicker. */
  private pollSpeaking() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const seen = new Set<string>();
    const local = room.localParticipant;
    const localMic = local.getTrackPublication(Track.Source.Microphone);
    if (localMic && !localMic.isMuted && this.inputLevel && this.inputLevel.open && this.inputLevel.db > -55) this.loudAt.set(local.identity, now);
    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.Microphone);
      const track = pub?.track?.mediaStreamTrack;
      if (!pub || pub.isMuted || !track) continue;
      seen.add(p.identity);
      const db = this.remoteLevelDb(p.identity, track);
      if (db !== null && db > -50) this.loudAt.set(p.identity, now);
    }
    for (const [id, a] of this.analysers) {
      if (!seen.has(id)) {
        a.source.disconnect();
        this.analysers.delete(id);
      }
    }
    const key = [...this.loudAt].filter(([, t]) => now - t < 250).map(([id]) => id).sort().join(",");
    if (key !== this.speakingKey) {
      this.speakingKey = key;
      this.refreshParticipants();
    }
  }

  private isSpeakingNow(p: Participant): boolean {
    const t = this.loudAt.get(p.identity);
    if (t !== undefined && Date.now() - t < 250) return true;
    // Fall back to the server's view where we can't measure (deafened, or no Web Audio).
    const measurable = p.isLocal ? this.inputLevel !== null : this.analysers.has(p.identity);
    return !measurable && p.isSpeaking;
  }

  private refreshParticipants() {
    const room = this.room;
    if (!room) return;
    const describe = (p: Participant): LiveParticipant => {
      const mic = p.getTrackPublication(Track.Source.Microphone);
      return {
        userId: p.identity,
        name: p.name || "",
        isLocal: p.isLocal,
        speaking: this.isSpeakingNow(p) && Boolean(mic && !mic.isMuted),
        micMuted: !mic || mic.isMuted,
        selfDeaf: p.isLocal ? this.snapshot.selfDeaf : p.attributes[ATTR.selfDeaf] === "1",
        serverMute: p.attributes[ATTR.serverMute] === "1",
        serverDeaf: p.attributes[ATTR.serverDeaf] === "1",
        quality: quality(p.connectionQuality),
        camera: Boolean(p.getTrackPublication(Track.Source.Camera) && !p.getTrackPublication(Track.Source.Camera)!.isMuted),
        streaming: Boolean(p.getTrackPublication(Track.Source.ScreenShare) && !p.getTrackPublication(Track.Source.ScreenShare)!.isMuted),
      };
    };
    const all = [room.localParticipant, ...room.remoteParticipants.values()];
    const videos: VideoTile[] = [];
    for (const p of all) {
      for (const [source, kind] of [["camera", Track.Source.Camera], ["screen", Track.Source.ScreenShare]] as const) {
        const pub = p.getTrackPublication(kind);
        if (!pub || pub.isMuted) continue;
        // Remote video is subscribed on demand, so a publication is enough to watch it.
        videos.push({ key: `${p.identity}:${source}`, userId: p.identity, name: p.name || "", source, isLocal: p.isLocal, ready: p.isLocal ? Boolean(pub.track) : true });
      }
    }
    this.set({
      participants: all.map(describe),
      videos,
      cameraOn: room.localParticipant.isCameraEnabled,
      screenSharing: room.localParticipant.isScreenShareEnabled,
    });
  }

  /** Tells Core (and through it, other members) about self mute/deafen. Debounced. */
  private queueSelfState() {
    clearTimeout(this.selfStateTimer);
    const target = this.snapshot.target;
    if (!target || this.snapshot.state !== "connected") return;
    this.selfStateTimer = setTimeout(() => {
      const s = this.snapshot;
      void voiceApi.selfState(this.api, target.channelId, s.selfMute, s.selfDeaf).catch(() => {});
    }, 300);
  }

  // -------------------------------------------------------------- push to talk
  private attachPtt() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }
  private detachPtt() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }
  private handlePtt(e: KeyboardEvent, down: boolean) {
    if (this.settings.inputMode !== "push-to-talk" || e.code !== this.settings.pushToTalkKey) return;
    const el = e.target as HTMLElement | null;
    // Never hijack typing: PTT is focused-app only and ignores editable fields.
    if (down && el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
    if (e.repeat) return;
    clearTimeout(this.pttReleaseTimer);
    if (down) this.setPtt(true);
    else if (this.settings.pushToTalkReleaseMs > 0) {
      this.pttReleaseTimer = setTimeout(() => this.setPtt(false), this.settings.pushToTalkReleaseMs);
    } else this.setPtt(false);
  }
  private setPtt(active: boolean) {
    if (this.snapshot.pttActive === active) return;
    this.set({ pttActive: active });
    void this.syncMicrophone();
  }
}
