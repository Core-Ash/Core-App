import { beforeAll, describe, expect, it } from "vitest";

// Runs the real worklet code with a minimal AudioWorkletGlobalScope stand-in.
type Gate = {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
};
let Ctor: new () => Gate;
const posted: unknown[] = [];

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.sampleRate = 48000;
  g.AudioWorkletProcessor = class {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => posted.push(m) };
  };
  g.registerProcessor = (_name: string, cls: new () => Gate) => {
    Ctor = cls;
  };
  await import("./input-gate.worklet.js");
});

const BLOCK = 128;
const tone = (amp: number) => Float32Array.from({ length: BLOCK }, (_, i) => amp * Math.sin((2 * Math.PI * 300 * i) / 48000));
function run(gate: Gate, amp: number, blocks: number) {
  let last = new Float32Array(BLOCK);
  for (let b = 0; b < blocks; b++) {
    last = new Float32Array(BLOCK);
    gate.process([[tone(amp)]], [[last]]);
  }
  return Math.sqrt(last.reduce((s, v) => s + v * v, 0) / BLOCK);
}
const make = (params: Record<string, unknown>) => {
  const gate = new Ctor();
  gate.port.onmessage!({ data: params });
  return gate;
};

describe("voice activity input gate", () => {
  it("passes speech above the manual threshold and silences noise below it", () => {
    const gate = make({ gateEnabled: true, auto: false, threshold: -40, holdMs: 300, gain: 1 });
    expect(run(gate, 0.001, 50)).toBeLessThan(1e-4); // ≈ -63 dBFS: closed
    expect(run(gate, 0.3, 3)).toBeGreaterThan(0.15); // ≈ -13 dBFS: opens within ~8 ms
  });

  it("holds open after speech stops, then closes", () => {
    const gate = make({ gateEnabled: true, auto: false, threshold: -40, holdMs: 300, gain: 1 });
    run(gate, 0.3, 10);
    // 200 ms of quiet: still inside the hold window, so word endings are kept.
    expect(run(gate, 0.001, 75)).toBeGreaterThan(5e-4);
    // Past 300 ms hold plus the fade: closed.
    expect(run(gate, 0.001, 60)).toBeLessThan(1e-4);
  });

  it("is transparent when disabled (push-to-talk mode) and applies input gain", () => {
    const gate = make({ gateEnabled: false, gain: 0.5 });
    const rms = run(gate, 0.2, 20);
    expect(rms).toBeGreaterThan(0.06);
    expect(rms).toBeLessThan(0.08); // 0.2 * 0.5 / √2 ≈ 0.071
  });

  it("automatic mode learns the noise floor: steady fan noise stays gated, speech opens", () => {
    const gate = make({ gateEnabled: true, auto: true, holdMs: 300, gain: 1 });
    // ~-50 dBFS background for 3 s.
    expect(run(gate, 0.0045, 1125)).toBeLessThan(1e-4);
    expect(run(gate, 0.1, 3)).toBeGreaterThan(0.05);
  });

  it("reports levels in dBFS to the main thread", () => {
    posted.length = 0;
    const gate = make({ gateEnabled: true, auto: false, threshold: -40, gain: 1 });
    run(gate, 0.3, 20);
    const msg = posted.at(-1) as { level: number; open: boolean };
    expect(msg.level).toBeGreaterThan(-15);
    expect(msg.level).toBeLessThan(-8);
    expect(msg.open).toBe(true);
  });
});
