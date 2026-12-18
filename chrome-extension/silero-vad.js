// Drop-in learned speech gate using Silero VAD v6.3 (ONNX, MIT License).
// Silero VAD: Copyright (c) 2020-present Silero Team (vendor/SILERO_VAD_LICENSE.txt).
// Keeps the same window contract as vad.js ({speech, speechS, start, end, reason}) with an
// additive `mode` field ("silero" | "energy-fallback"), and resets recurrent (state, context) per
// window so overlapping 6 s / 2 s windows never run the RNN backward. Falls back seamlessly to
// vad.js's energy gate if ORT or the model fails to load or run.

import {speechGate as energySpeechGate} from "./vad.js";

export const SILERO_MODEL_PATH = "vendor/silero_vad.onnx";
export const SILERO_SHA256 = "f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31";

export const SILERO_VAD_DEFAULTS = {
  chunkSamples: 512,
  contextSamples: 64,
  rate: 16000,
  speechThreshold: 0.5,
  minSpeechS: 0.25,
  minSilenceS: 0.4,
  padS: 0.25,
  minWindowSpeechS: 1.0,
  silenceDbfs: -60,
};

export class SileroVadGate {
  constructor(options = {}) {
    this.options = {...SILERO_VAD_DEFAULTS, ...options};
    this.ready = false;
    this.session = null;
    this.ort = null;
    this.fallbackReason = null;
    this._warned = false;
  }

  _warnOnce(message) {
    if (this._warned) return;
    this._warned = true;
    console.warn(message);
  }

  status() {
    if (this.ready) return {mode: "silero"};
    return this.fallbackReason
      ? {mode: "energy-fallback", fallbackReason: this.fallbackReason}
      : {mode: "energy-fallback"};
  }

  async load({base = globalThis.chrome?.runtime?.getURL?.("") ?? "./", ort, sessionFactory} = {}) {
    try {
      const resolvedBase = new URL(base, import.meta.url).href;
      const runtime = ort ?? await import(resolvedBase + "vendor/ort.all.min.mjs");
      if (runtime?.env?.wasm) {
        runtime.env.wasm.wasmPaths = resolvedBase + "vendor/";
        runtime.env.wasm.proxy = false;
        runtime.env.wasm.numThreads = 1;
      }
      const modelUrl = resolvedBase + SILERO_MODEL_PATH;
      const session = sessionFactory
        ? await sessionFactory(modelUrl, runtime)
        : await runtime.InferenceSession.create(modelUrl, {executionProviders: ["wasm"]});
      this.ort = runtime;
      this.session = session;
      this.ready = true;
      this.fallbackReason = null;
      this._warned = false;
      return {ready: true, mode: "silero"};
    } catch (error) {
      const reason = error?.message || String(error);
      this.ready = false;
      this.session = null;
      this.fallbackReason = reason;
      this._warnOnce(`Silero VAD unavailable (${reason}); falling back to energy gate.`);
      return {ready: false, mode: "energy-fallback", fallbackReason: reason};
    }
  }

  async speechGate(samples, rate = this.options.rate, options = {}) {
    const o = {...this.options, ...options};
    if (!this.ready || !this.session || !this.ort || rate !== o.rate) {
      return {...energySpeechGate(samples, rate, options), mode: "energy-fallback"};
    }
    if (!samples || samples.length === 0) {
      return {speech: false, speechS: 0, start: 0, end: 0, reason: "silence", mode: "silero"};
    }

    const n = Math.ceil(samples.length / o.chunkSamples);
    let maxDb = -Infinity;
    for (let f = 0; f < n; f++) {
      const a = f * o.chunkSamples;
      const b = Math.min(samples.length, a + o.chunkSamples);
      const len = b - a;
      let sum = 0;
      for (let i = a; i < b; i++) sum += samples[i] * samples[i];
      const db = 20 * Math.log10(Math.sqrt(sum / len) + 1e-8);
      if (db > maxDb) maxDb = db;
    }
    if (maxDb < o.silenceDbfs) {
      return {speech: false, speechS: 0, start: 0, end: 0, reason: "silence", mode: "silero"};
    }

    const frameSeconds = o.chunkSamples / rate;
    // Reset recurrent state and context per window so overlapping 6 s / 2 s windows stay independent.
    let state = new Float32Array(2 * 1 * 128);
    const context = new Float32Array(o.contextSamples);
    const srData = BigInt64Array.from([BigInt(o.rate)]);
    const srTensor = new this.ort.Tensor("int64", srData, []);
    const inputBuf = new Float32Array(o.contextSamples + o.chunkSamples);

    try {
      const runs = [];
      let runStart = -1;
      for (let f = 0; f <= n; f++) {
        let active = false;
        if (f < n) {
          const chunkStart = f * o.chunkSamples;
          const chunkEnd = Math.min(samples.length, chunkStart + o.chunkSamples);
          inputBuf.set(context, 0);
          inputBuf.fill(0, o.contextSamples);
          inputBuf.set(samples.subarray(chunkStart, chunkEnd), o.contextSamples);

          const inputTensor = new this.ort.Tensor(
            "float32",
            Float32Array.from(inputBuf),
            [1, o.contextSamples + o.chunkSamples],
          );
          const stateTensor = new this.ort.Tensor("float32", state, [2, 1, 128]);
          const out = await this.session.run({input: inputTensor, state: stateTensor, sr: srTensor});
          const prob = out.output.data[0];
          state = Float32Array.from(out.stateN.data);
          context.set(inputBuf.subarray(o.chunkSamples, o.chunkSamples + o.contextSamples));
          active = prob >= o.speechThreshold;
        }
        if (active && runStart < 0) runStart = f;
        if (!active && runStart >= 0) {
          const last = runs[runs.length - 1];
          const activeFrames = f - runStart;
          if (last && (runStart - last.end) * frameSeconds < o.minSilenceS) {
            last.end = f;
            last.activeFrames += activeFrames;
          } else {
            runs.push({start: runStart, end: f, activeFrames});
          }
          runStart = -1;
        }
      }

      const kept = runs.filter(run => run.activeFrames * frameSeconds >= o.minSpeechS);
      const speechS = kept.reduce((sum, run) => sum + run.activeFrames, 0) * frameSeconds;
      if (speechS < o.minWindowSpeechS) {
        return {speech: false, speechS, start: 0, end: 0, reason: "too little speech", mode: "silero"};
      }
      const pad = Math.round(o.padS * rate);
      const start = Math.max(0, kept[0].start * o.chunkSamples - pad);
      const end = Math.min(samples.length, kept[kept.length - 1].end * o.chunkSamples + pad);
      return {speech: true, speechS, start, end, reason: "speech", mode: "silero"};
    } catch (error) {
      const reason = error?.message || String(error);
      this.ready = false;
      this.session = null;
      this.fallbackReason = reason;
      this._warnOnce(`Silero VAD inference failed (${reason}); falling back to energy gate.`);
      return {...energySpeechGate(samples, rate, options), mode: "energy-fallback"};
    }
  }
}
