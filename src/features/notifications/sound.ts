/**
 * Original lightweight Web Audio API notification sounds for Core.
 * No external or proprietary audio files are bundled or used.
 * Respects browser autoplay restrictions and applies a cooldown to prevent overlapping alerts.
 */

export type SoundKind = "dm" | "mention" | "friend_request" | "message";

const SOUND_COOLDOWN_MS = 1200;

let sharedContext: AudioContext | null = null;
let audioUnlocked = false;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext) {
    try {
      sharedContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedContext;
}

/**
 * Attaches one-time user gesture listeners so the browser unlocks Web Audio playback.
 * Safe to call multiple times.
 */
export function registerAudioUnlock(): () => void {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    audioUnlocked = true;
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true, once: true });
  window.addEventListener("keydown", unlock, { passive: true, once: true });
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

export function resetSoundStateForTests(): void {
  lastPlayedAt = 0;
  audioUnlocked = false;
}

export function markAudioUnlockedForTests(): void {
  audioUnlocked = true;
}

interface ToneStep {
  freq: number;
  startOffset: number;
  duration: number;
  gain: number;
  type: OscillatorType;
}

const SOUND_PATTERNS: Record<SoundKind, ToneStep[]> = {
  dm: [
    { freq: 523.25, startOffset: 0, duration: 0.11, gain: 0.11, type: "sine" },
    { freq: 659.25, startOffset: 0.09, duration: 0.16, gain: 0.12, type: "sine" },
  ],
  mention: [
    { freq: 783.99, startOffset: 0, duration: 0.09, gain: 0.12, type: "triangle" },
    { freq: 1046.5, startOffset: 0.08, duration: 0.18, gain: 0.11, type: "sine" },
  ],
  friend_request: [
    { freq: 440, startOffset: 0, duration: 0.09, gain: 0.1, type: "sine" },
    { freq: 554.37, startOffset: 0.08, duration: 0.09, gain: 0.1, type: "sine" },
    { freq: 659.25, startOffset: 0.16, duration: 0.16, gain: 0.11, type: "sine" },
  ],
  message: [
    { freq: 587.33, startOffset: 0, duration: 0.11, gain: 0.08, type: "sine" },
  ],
};

/**
 * Plays an original synthesized chime for the given notification kind.
 * Returns `true` if audio playback was initiated, `false` if suppressed by cooldown or autoplay policy.
 */
export function playNotificationSound(
  kind: SoundKind,
  options?: { force?: boolean; now?: number },
): boolean {
  const force = Boolean(options?.force);
  const now = options?.now ?? Date.now();

  if (!force && now - lastPlayedAt < SOUND_COOLDOWN_MS) {
    return false;
  }

  if (!force && !audioUnlocked) {
    return false;
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const baseTime = ctx.currentTime;
    const steps = SOUND_PATTERNS[kind] ?? SOUND_PATTERNS.message;

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.type;
      osc.frequency.setValueAtTime(step.freq, baseTime + step.startOffset);

      gain.gain.setValueAtTime(0.0001, baseTime + step.startOffset);
      gain.gain.exponentialRampToValueAtTime(step.gain, baseTime + step.startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        baseTime + step.startOffset + step.duration,
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(baseTime + step.startOffset);
      osc.stop(baseTime + step.startOffset + step.duration + 0.02);
    }

    lastPlayedAt = now;
    return true;
  } catch {
    return false;
  }
}
