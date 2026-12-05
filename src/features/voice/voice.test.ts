import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { ApiError } from "@/lib/api/errors";
import type { ApiClient } from "@/lib/api/client";
import { applyChannelSnapshot, parseJoinGrant, parseVoiceStates } from "./api";

// A minimal stand-in for livekit-client's Room: enough to drive VoiceManager.
const rooms: FakeRoom[] = [];
class FakeRoom extends EventEmitter {
  state = "disconnected";
  canPlaybackAudio = true;
  remoteParticipants = new Map();
  micEnabled = false;
  connect = vi.fn(async () => { this.state = "connected"; });
  disconnect = vi.fn(async () => { this.state = "disconnected"; });
  switchActiveDevice = vi.fn(async () => true);
  getActiveDevice = vi.fn(() => "default");
  startAudio = vi.fn(async () => {});
  localParticipant = {
    identity: "me",
    name: "Me",
    isLocal: true,
    isSpeaking: false,
    attributes: {},
    connectionQuality: "excellent",
    setMicrophoneEnabled: vi.fn(async (on: boolean) => { this.micEnabled = on; }),
    isCameraEnabled: false,
    isScreenShareEnabled: false,
    getTrackPublication: vi.fn((source: string) => (source === "microphone" && this.micEnabled ? { isMuted: false, track: undefined } : undefined)),
  };
  constructor() { super(); rooms.push(this); }
  static getLocalDevices = vi.fn(async () => []);
}

vi.mock("livekit-client", () => ({
  Room: FakeRoom,
  RoomEvent: new Proxy({}, { get: (_t, k) => String(k) }),
  Track: { Kind: { Audio: "audio", Video: "video" }, Source: { Microphone: "microphone", Camera: "camera", ScreenShare: "screen_share" } },
  VideoPresets: { h360: { resolution: {}, encoding: {} }, h720: { resolution: {}, encoding: {} } },
  ScreenSharePresets: { h720fps30: { encoding: { maxBitrate: 2000000 } }, h1080fps30: { encoding: { maxBitrate: 3000000 } } },
  AudioPresets: { speech: { maxBitrate: 24000 }, music: { maxBitrate: 48000 }, musicHighQuality: { maxBitrate: 96000 } },
  ConnectionQuality: { Excellent: "excellent", Good: "good", Poor: "poor", Lost: "lost" },
  DisconnectReason: { CLIENT_INITIATED: 1, DUPLICATE_IDENTITY: 2, PARTICIPANT_REMOVED: 4, ROOM_DELETED: 5 },
}));

const { VoiceManager } = await import("./voice-manager");

const grant = {
  url: "wss://media.example.test",
  token: "jwt",
  room: "core:dev:voice:c1",
  community_id: "s1",
  channel_id: "c1",
  can_speak: true,
  server_mute: false,
  server_deaf: false,
};
const settings = { inputDeviceId: "default", outputDeviceId: "default", inputVolume: 100, outputVolume: 100, inputMode: "voice-activity" as const, pushToTalkKey: "Backquote",
  pushToTalkReleaseMs: 0, vadAuto: true, vadThresholdDb: -50, echoCancellation: true, noiseSuppression: true,
  autoGainControl: true, voiceIsolation: false, audioQuality: "standard" as const,
  cameraDeviceId: "default", cameraQuality: "720p" as const, streamQuality: "720p30" as const };
const target = (channelId = "c1") => ({ communityId: "s1", channelId, channelName: "General", communityName: "Dragons" });

function apiWith(post: (path: string) => Promise<unknown>) {
  return { post: vi.fn(post), put: vi.fn(async () => undefined), get: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ApiClient & { post: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> };
}

beforeEach(() => { rooms.length = 0; });

describe("voice API contracts", () => {
  it("rejects grants without a websocket URL or token", () => {
    expect(parseJoinGrant(grant).room).toBe("core:dev:voice:c1");
    expect(() => parseJoinGrant({ ...grant, url: "https://x" })).toThrow();
    expect(() => parseJoinGrant({ ...grant, token: "" })).toThrow();
  });

  it("applies full channel snapshots idempotently and drops empty channels", () => {
    const states = parseVoiceStates({ available: true, can_mute_members: true, channels: [{ channel_id: "c1", participants: [{ user_id: "u1", name: "Ash" }] }] });
    expect(states.can_deafen_members).toBe(false);
    const once = applyChannelSnapshot(states, { channel_id: "c2", participants: [{ user_id: "u2", name: "Josef", avatar_url: null, self_mute: true, self_deaf: false, server_mute: false, server_deaf: false, mic_muted: true, camera: false, streaming: false }] });
    const twice = applyChannelSnapshot(once, once!.channels[1]!);
    expect(twice!.channels.map((c) => c.channel_id)).toEqual(["c1", "c2"]);
    expect(applyChannelSnapshot(twice, { channel_id: "c1", participants: [] })!.channels.map((c) => c.channel_id)).toEqual(["c2"]);
  });
});

describe("VoiceManager", () => {
  it("authorizes through Core, connects once and publishes the microphone", async () => {
    const api = apiWith(async () => grant);
    const m = new VoiceManager(api, settings);
    await Promise.all([m.join(target()), m.join(target())]);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/voice/channels/c1/join");
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.connect).toHaveBeenCalledWith("wss://media.example.test", "jwt", { autoSubscribe: false });
    expect(m.getSnapshot().state).toBe("connected");
    expect(rooms[0]!.micEnabled).toBe(true);
  });

  it("joins as a listener without Speak and never enables the microphone", async () => {
    const m = new VoiceManager(apiWith(async () => ({ ...grant, can_speak: false })), settings);
    await m.join(target());
    expect(m.getSnapshot().canSpeak).toBe(false);
    expect(rooms[0]!.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalledWith(true);
  });

  it("stops on authorization failure without contacting LiveKit", async () => {
    const m = new VoiceManager(apiWith(async () => { throw new ApiError("forbidden", 403); }), settings);
    await m.join(target());
    expect(rooms).toHaveLength(0);
    expect(m.getSnapshot()).toMatchObject({ state: "failed", error: expect.stringContaining("permission") });
  });

  it("keeps the current call when switching to a channel that is denied", async () => {
    let allow = true;
    const m = new VoiceManager(apiWith(async () => { if (!allow) throw new ApiError("forbidden", 403); return grant; }), settings);
    await m.join(target());
    allow = false;
    await m.join(target("c2"));
    expect(m.getSnapshot()).toMatchObject({ state: "connected", target: { channelId: "c1" } });
    expect(rooms[0]!.disconnect).not.toHaveBeenCalled();
  });

  it("deafen mutes, undeafen restores the previous mute, and state is reported", async () => {
    vi.useFakeTimers();
    const api = apiWith(async () => grant);
    const m = new VoiceManager(api, settings);
    await m.join(target());
    await m.toggleDeafen();
    expect(m.getSnapshot()).toMatchObject({ selfDeaf: true, selfMute: true });
    expect(rooms[0]!.micEnabled).toBe(false);
    await m.toggleDeafen();
    expect(m.getSnapshot()).toMatchObject({ selfDeaf: false, selfMute: false });
    expect(rooms[0]!.micEnabled).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(api.put).toHaveBeenCalledWith("/voice/channels/c1/self-state", { self_mute: false, self_deaf: false });
    vi.useRealTimers();
  });

  it("push to talk transmits only while the key is held", async () => {
    const m = new VoiceManager(apiWith(async () => grant), { ...settings, inputMode: "push-to-talk" });
    await m.join(target());
    expect(rooms[0]!.micEnabled).toBe(false);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote" }));
    await vi.waitFor(() => expect(rooms[0]!.micEnabled).toBe(true));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Backquote" }));
    await vi.waitFor(() => expect(rooms[0]!.micEnabled).toBe(false));
  });

  it("push to talk keeps transmitting for the release delay, and blur releases at once", async () => {
    vi.useFakeTimers();
    const m = new VoiceManager(apiWith(async () => grant), { ...settings, inputMode: "push-to-talk", pushToTalkReleaseMs: 250 });
    await m.join(target());
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote" }));
    await vi.advanceTimersByTimeAsync(0);
    expect(rooms[0]!.micEnabled).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Backquote" }));
    await vi.advanceTimersByTimeAsync(200);
    expect(rooms[0]!.micEnabled).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(rooms[0]!.micEnabled).toBe(false);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote" }));
    await vi.advanceTimersByTimeAsync(0);
    window.dispatchEvent(new Event("blur"));
    await vi.advanceTimersByTimeAsync(0);
    expect(rooms[0]!.micEnabled).toBe(false);
    vi.useRealTimers();
  });

  it("muting releases a held push-to-talk key", async () => {
    const m = new VoiceManager(apiWith(async () => grant), { ...settings, inputMode: "push-to-talk" });
    await m.join(target());
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote" }));
    await vi.waitFor(() => expect(rooms[0]!.micEnabled).toBe(true));
    await m.toggleMute();
    expect(m.getSnapshot().pttActive).toBe(false);
    expect(rooms[0]!.micEnabled).toBe(false);
  });

  it("local mute silences one participant and persists", async () => {
    const m = new VoiceManager(apiWith(async () => grant), settings);
    m.setLocalMute("u2", true);
    expect(m.isLocallyMuted("u2")).toBe(true);
    expect(JSON.parse(window.localStorage.getItem("core.voice.local-mutes.v1")!)).toEqual(["u2"]);
    m.setLocalMute("u2", false);
    expect(m.isLocallyMuted("u2")).toBe(false);
  });

  it("removal by the server is terminal: no automatic rejoin", async () => {
    const api = apiWith(async () => grant);
    const m = new VoiceManager(api, settings);
    await m.join(target());
    rooms[0]!.emit("Disconnected", 4);
    await vi.waitFor(() => expect(m.getSnapshot().state).toBe("disconnected"));
    expect(m.getSnapshot().notice).toMatch(/disconnected/i);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("a moderator move rejoins the destination through Core, even after the removal arrived first", async () => {
    const api = apiWith(async (path) => ({ ...grant, channel_id: path.includes("c2") ? "c2" : "c1", room: path.includes("c2") ? "core:dev:voice:c2" : grant.room }));
    const m = new VoiceManager(api, settings);
    await m.join(target());
    rooms[0]!.emit("Disconnected", 4);
    await vi.waitFor(() => expect(m.getSnapshot().state).toBe("disconnected"));
    await m.handleMoveRequest({ community_id: "s1", from_channel_id: "c1", channel_id: "c2", channel_name: "Gaming" });
    expect(api.post).toHaveBeenLastCalledWith("/voice/channels/c2/join");
    expect(m.getSnapshot()).toMatchObject({ state: "connected", target: { channelId: "c2", channelName: "Gaming" } });
  });

  it("ignores a move for a call this tab is not in", async () => {
    const api = apiWith(async () => grant);
    const m = new VoiceManager(api, settings);
    await m.handleMoveRequest({ community_id: "s1", from_channel_id: "c1", channel_id: "c2", channel_name: "Gaming" });
    expect(api.post).not.toHaveBeenCalled();
  });

  it("reports a full channel without retrying", async () => {
    const m = new VoiceManager(apiWith(async () => { throw new ApiError("conflict", 409, null, "voice_channel_full"); }), settings);
    await m.join(target());
    expect(m.getSnapshot()).toMatchObject({ state: "failed", error: "This voice channel is full." });
  });

  it("leave disconnects and releases the room", async () => {
    const m = new VoiceManager(apiWith(async () => grant), settings);
    await m.join(target());
    await m.leave();
    expect(rooms[0]!.disconnect).toHaveBeenCalledWith(true);
    expect(m.getSnapshot()).toMatchObject({ state: "disconnected", target: null, participants: [] });
  });
});
