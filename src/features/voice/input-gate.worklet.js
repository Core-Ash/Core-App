/* global AudioWorkletProcessor, sampleRate, registerProcessor -- AudioWorkletGlobalScope */
// Core voice input stage (AudioWorklet, runs on the audio thread).
// 1. Applies input gain (Input Volume).
// 2. Voice-activity gate: passes audio only while the level is above a threshold,
//    with instant attack, a hold time and a short fade so syllables are not clipped.
//    "auto" tracks the background noise floor and opens ~14 dB above it.
// 3. Reports the measured level (dBFS, pre-gate) to the main thread ~20x/s.
// Silence produced by the gate lets Opus DTX stop sending packets.

const MIN_DB = -100;

class CoreInputGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.gain = 1;
    this.gateEnabled = false;
    this.auto = true;
    this.threshold = -50;
    this.holdSamples = 0.3 * sampleRate;
    this.floor = -70;
    this.open = false;
    this.heldFor = 0;
    this.current = 0;
    this.reportEvery = Math.round(sampleRate / 20);
    this.sinceReport = 0;
    this.peakDb = MIN_DB;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (typeof d.gain === "number") this.gain = d.gain;
      if (typeof d.gateEnabled === "boolean") this.gateEnabled = d.gateEnabled;
      if (typeof d.auto === "boolean") this.auto = d.auto;
      if (typeof d.threshold === "number") this.threshold = d.threshold;
      if (typeof d.holdMs === "number") this.holdSamples = (d.holdMs / 1000) * sampleRate;
    };
  }

  effectiveThreshold() {
    // Auto: a little above the tracked noise floor, kept in a sane speech range.
    return this.auto ? Math.min(-30, Math.max(-65, this.floor + 14)) : this.threshold;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output) return true;
    const n = input[0].length;

    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = input[0][i] * this.gain;
      sum += v * v;
    }
    const db = Math.max(MIN_DB, 20 * Math.log10(Math.sqrt(sum / n) + 1e-10));
    if (db > this.peakDb) this.peakDb = db;

    // Noise floor: drops quickly to quiet passages, rises slowly (~2 s) to steady
    // background noise, so intermittent speech barely moves it.
    this.floor += (db - this.floor) * (db < this.floor ? 0.05 : 0.0015);
    const threshold = this.effectiveThreshold();
    if (db >= threshold) {
      this.open = true;
      this.heldFor = 0;
    } else {
      if (this.open) {
        this.heldFor += n;
        if (this.heldFor >= this.holdSamples) this.open = false;
      }
    }

    const target = !this.gateEnabled || this.open ? 1 : 0;
    // ~3 ms attack, ~40 ms release per 128-sample block at 48 kHz.
    const step = target > this.current ? 0.5 : 0.07;
    for (let ch = 0; ch < output.length; ch++) {
      const src = input[ch] || input[0];
      const dst = output[ch];
      let g = this.current;
      for (let i = 0; i < n; i++) {
        g += (target - g) * (step / 16);
        dst[i] = src[i] * this.gain * g;
      }
      if (ch === output.length - 1) this.current = g;
    }

    this.sinceReport += n;
    if (this.sinceReport >= this.reportEvery) {
      this.port.postMessage({ level: this.peakDb, open: this.open || !this.gateEnabled, threshold });
      this.sinceReport = 0;
      this.peakDb = MIN_DB;
    }
    return true;
  }
}

registerProcessor("core-input-gate", CoreInputGate);
