// Drop-in learned speech gate using Silero VAD v6.3 (ONNX, MIT License).
// Silero VAD: Copyright (c) 2020-present Silero Team (vendor/SILERO_VAD_LICENSE.txt).
// Keeps the same window contract as vad.js ({speech, speechS, start, end, reason}) with an
// additive `mode` field ("silero" | "energy-fallback"), and resets recurrent (state, context) per
// window so overlapping 6 s / 2 s windows never run the RNN backward. Falls back seamlessly to
// vad.js's energy gate if ORT or the model fails to load or run.

import {VAD_DEFAULTS, spanFromFrames, speechGate as energySpeechGate} from "./vad.js";

const SILERO_MODEL_PATH = "vendor/silero_vad.onnx";

export const SILERO_VAD_DEFAULTS = {
  ...VAD_DEFAULTS,  // the same span rules as the energy gate it falls back to
  chunkSamples: 512,
  contextSamples: 64,
  rate: 16000,
  speechThreshold: 0.5,
};

export class SileroVadGate {
  constructor() {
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

  /** Use the energy gate from now on, until a load succeeds. */
  _fallBack(what, error) {
    this.ready = false;
    this.session = null;
    this.fallbackReason = error?.message || String(error);
    this._warnOnce(`Silero VAD ${what} (${this.fallbackReason}); falling back to energy gate.`);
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
      this._fallBack("unavailable", error);
      return {ready: false, ...this.status()};
    }
  }

  async speechGate(samples, rate) {
    const o = SILERO_VAD_DEFAULTS;
    if (!this.ready || rate !== o.rate) {
      return {...energySpeechGate(samples, rate), mode: "energy-fallback"};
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

    // Reset recurrent state and context per window so overlapping 6 s / 2 s windows stay independent.
    let state = new Float32Array(2 * 1 * 128);
    const context = new Float32Array(o.contextSamples);
    const srData = BigInt64Array.from([BigInt(o.rate)]);
    const srTensor = new this.ort.Tensor("int64", srData, []);
    const inputBuf = new Float32Array(o.contextSamples + o.chunkSamples);

    try {
      const active = [];
      for (let f = 0; f < n; f++) {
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
        state = Float32Array.from(out.stateN.data);
        context.set(inputBuf.subarray(o.chunkSamples, o.chunkSamples + o.contextSamples));
        active.push(out.output.data[0] >= o.speechThreshold);
      }
      return {...spanFromFrames(n, f => active[f], o.chunkSamples, samples.length, rate, o), mode: "silero"};
    } catch (error) {
      this._fallBack("inference failed", error);
      return {...energySpeechGate(samples, rate), mode: "energy-fallback"};
    }
  }
}
