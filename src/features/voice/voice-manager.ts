import {
  ConnectionQuality,
  DisconnectReason,
  type LocalAudioTrack,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
  type AudioProcessorOptions,
  type TrackProcessor,
} from "livekit-client";
import { ApiError } from "@/lib/api/errors";
import type { ApiClient } from "@/lib/api/client";
import { voiceApi } from "./api";
import {
  initialVoiceSnapshot,
  type LiveParticipant,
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
}

const USER_VOLUME_KEY = "core.voice.user-volumes.v1";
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

/** Microphone gain via Web Audio; LiveKit swaps the processed track in place. */
function gainProcessor(getGain: () => number): TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> & { update(): void } {
  let source: MediaStreamAudioSourceNode | undefined;
  let gain: GainNode | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined;
  const processor = {
    name: "core-input-gain",
    processedTrack: undefined as MediaStreamTrack | undefined,
    async init(opts: AudioProcessorOptions) {
      source = opts.audioContext.createMediaStreamSource(new MediaStream([opts.track]));
      gain = opts.audioContext.createGain();
      destination = opts.audioContext.createMediaStreamDestination();
      gain.gain.value = getGain();
      source.connect(gain).connect(destination);
      processor.processedTrack = destination.stream.getAudioTracks()[0];
    },
    async restart(opts: AudioProcessorOptions) {
      await processor.destroy();
      await processor.init(opts);
    },
    async destroy() {
      source?.disconnect();
      gain?.disconnect();
      processor.processedTrack?.stop();
      source = gain = destination = undefined;
      processor.processedTrack = undefined;
    },
    update() {
      if (gain) gain.gain.value = getGain();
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
  private settings: VoiceAudioSettings;
  private gain: ReturnType<typeof gainProcessor> | null = null;
  /** Mute state remembered across deafen, Discord-style. */
  private muteBeforeDeafen = false;
  private generation = 0;
  private reconnects = 0;
  private selfStateTimer: ReturnType<typeof setTimeout> | undefined;
  private onKeyDown = (e: KeyboardEvent) => this.handlePtt(e, true);
  private onKeyUp = (e: KeyboardEvent) => this.handlePtt(e, false);
  private onBlur = () => this.setPtt(false);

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
      serverMute: grant.server_mute,
      serverDeaf: grant.server_deaf,
    });
    const room = new Room({
      adaptiveStream: false,
      dynacast: false,
      // Required for per-user gain above 100% and output device selection.
      webAudioMix: true,
      disconnectOnPageLeave: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        deviceId: this.settings.inputDeviceId !== "default" ? this.settings.inputDeviceId : undefined,
      },
      publishDefaults: { dtx: true, red: true, stopMicTrackOnMute: false },
    });
    this.room = room;
    this.bind(room, generation, target);
    try {
      await room.connect(grant.url, grant.token, { autoSubscribe: true });
    } catch {
      if (generation !== this.generation) return;
      await this.teardown(false);
      if (auto) return this.handleDisconnect(undefined, target);
      this.set({ ...initialVoiceSnapshot, state: "failed", target, error: "Couldn't connect to the voice server. Check your network and try again." });
      return;
    }
    if (generation !== this.generation) return;
    this.reconnects = 0;
    this.set({ state: "connected" });
    this.attachPtt();
    await this.applyOutputDevice();
    await this.syncMicrophone();
    this.refreshParticipants();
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
    for (const el of this.audioElements.values()) el.remove();
    this.audioElements.clear();
    if (room) {
      room.removeAllListeners();
      // disconnect() stops and releases local tracks (the microphone light goes off).
      await room.disconnect(clientInitiated).catch(() => {});
    }
    this.gain = null;
  }

  // -------------------------------------------------------------- controls
  async toggleMute() {
    const next = !this.snapshot.selfMute;
    if (!next && this.snapshot.selfDeaf) {
      // Unmuting while deafened also undeafens, as in Discord.
      this.set({ selfDeaf: false });
      this.applyDeafen();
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
    if (next.inputVolume !== prev.inputVolume) await this.applyInputGain();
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
        if (!live() || track.kind !== Track.Kind.Audio) return;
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
        // Never subscribe to new audio while deafened.
        if (live() && this.snapshot.selfDeaf && pub.kind === Track.Kind.Audio) pub.setSubscribed(false);
        this.refreshParticipants();
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => live() && this.set({ playbackBlocked: !room.canPlaybackAudio }))
      .on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant: Participant) => {
        if (!live() || !participant.isLocal) return;
        const canPublish = Boolean(participant.permissions?.canPublish);
        // Losing publish rights (server mute or Speak revoked) leaves the user muted;
        // regaining them never turns the microphone on by itself.
        if (!canPublish) this.set({ selfMute: true });
        this.set({ canSpeak: canPublish });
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

  private async applyInputGain() {
    const track = this.room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    if (!track) return;
    const value = this.settings.inputVolume / 100;
    if (value === 1 && !this.gain) return;
    if (!this.gain) {
      this.gain = gainProcessor(() => this.settings.inputVolume / 100);
      await track.setProcessor(this.gain).catch(() => { this.gain = null; });
    } else {
      this.gain.update();
    }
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
      const v = master * (this.getUserVolume(p.identity) / 100);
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

  private refreshParticipants() {
    const room = this.room;
    if (!room) return;
    const describe = (p: Participant): LiveParticipant => {
      const mic = p.getTrackPublication(Track.Source.Microphone);
      return {
        userId: p.identity,
        name: p.name || "",
        isLocal: p.isLocal,
        speaking: p.isSpeaking && Boolean(mic && !mic.isMuted),
        micMuted: !mic || mic.isMuted,
        selfDeaf: p.isLocal ? this.snapshot.selfDeaf : p.attributes[ATTR.selfDeaf] === "1",
        serverMute: p.attributes[ATTR.serverMute] === "1",
        serverDeaf: p.attributes[ATTR.serverDeaf] === "1",
        quality: quality(p.connectionQuality),
      };
    };
    this.set({
      participants: [room.localParticipant, ...room.remoteParticipants.values()].map(describe),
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
    this.setPtt(down);
  }
  private setPtt(active: boolean) {
    if (this.snapshot.pttActive === active) return;
    this.set({ pttActive: active });
    void this.syncMicrophone();
  }
}
