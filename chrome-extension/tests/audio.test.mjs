import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {resample, toInt16, MODEL_RATE} from "../resample.js";
import {speechGate} from "../vad.js";
import {SileroVadGate, SILERO_VAD_DEFAULTS, SILERO_SHA256} from "../silero-vad.js";
import {
  SILERO_VAD_BYTES,
  SILERO_VAD_SHA256,
  verifyModelBuffer,
  ensureSileroVad,
} from "../tools/vendor-silero-vad.mjs";

function tone(seconds, rate, freq, amp = 0.4, modulate = false) {
  const x = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    x[i] = amp * Math.sin(2 * Math.PI * freq * t) * (modulate ? 1 + 0.5 * Math.sin(2 * Math.PI * 3 * t) : 1);
  }
  return x;
}

function dominantFrequency(x, rate) {
  // Zero-crossing estimate, away from the edges.
  let crossings = 0;
  const a = Math.floor(x.length * 0.1), b = Math.floor(x.length * 0.9);
  for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) crossings++;
  return crossings / 2 / ((b - a) / rate);
}

test("resample keeps a tone's frequency and length", () => {
  for (const rate of [44_100, 48_000]) {
    const y = resample(tone(1, rate, 440), rate);
    assert.equal(y.length, MODEL_RATE);
    assert.ok(Math.abs(dominantFrequency(y, MODEL_RATE) - 440) < 3);
  }
});

test("resample removes content above the new Nyquist frequency", () => {
  const y = resample(tone(1, 48_000, 12_000), 48_000);
  const rms = Math.sqrt(y.slice(1000, -1000).reduce((s, v) => s + v * v, 0) / (y.length - 2000));
  assert.ok(rms < 0.01, `aliased rms ${rms}`);
});

test("toInt16 clips and scales", () => {
  assert.deepEqual([...toInt16(Float32Array.from([0, 1, -1, 2]))], [0, 32767, -32768, 32767]);
});

test("speech gate: silence and a short click fail, modulated tone passes", () => {
  assert.equal(speechGate(new Float32Array(4 * MODEL_RATE), MODEL_RATE).speech, false);
  const click = new Float32Array(4 * MODEL_RATE);
  click.set(tone(0.1, MODEL_RATE, 300, 0.5), MODEL_RATE);
  assert.equal(speechGate(click, MODEL_RATE).speech, false);
  const speechy = speechGate(tone(4, MODEL_RATE, 220, 0.4, true), MODEL_RATE);
  assert.equal(speechy.speech, true);
  assert.ok(speechy.speechS > 3);
});

test("speech gate needs at least a second of activity", () => {
  const x = new Float32Array(4 * MODEL_RATE);
  x.set(tone(0.6, MODEL_RATE, 220, 0.4, true), MODEL_RATE);
  const gate = speechGate(x, MODEL_RATE);
  assert.equal(gate.speech, false);
  assert.equal(gate.reason, "too little speech");
});

test("speech gate bridges short gaps without counting them as speech", () => {
  const x = new Float32Array(6 * MODEL_RATE);
  for (const time of [1, 1.3, 1.6, 1.9, 2.2]) x[Math.round(time * MODEL_RATE) + 200] = 1;
  assert.equal(speechGate(x, MODEL_RATE).speech, false);

  x.fill(0);
  x.set(tone(0.6, MODEL_RATE, 220), 0.99 * MODEL_RATE);
  x.set(tone(0.6, MODEL_RATE, 220), 1.8 * MODEL_RATE);
  const gate = speechGate(x, MODEL_RATE, {minSpeechS: 0.9});
  assert.equal(gate.speech, true);
  assert.ok(Math.abs(gate.speechS - 1.2) < 0.01);
  assert.equal(gate.start / MODEL_RATE, 0.74);
  assert.equal(gate.end / MODEL_RATE, 2.65);
});

test("speech gate returns padded bounds around the speech, so silence is trimmed", () => {
  const x = new Float32Array(6 * MODEL_RATE);
  x.set(tone(2, MODEL_RATE, 220, 0.4, true), 3 * MODEL_RATE);  // speech from 3 s to 5 s
  const gate = speechGate(x, MODEL_RATE);
  assert.equal(gate.speech, true);
  assert.ok(Math.abs(gate.start / MODEL_RATE - 2.75) < 0.1, `start ${gate.start / MODEL_RATE}`);
  assert.ok(Math.abs(gate.end / MODEL_RATE - 5.25) < 0.1, `end ${gate.end / MODEL_RATE}`);
});

function mockOrt() {
  class FakeTensor {
    constructor(type, data, dims) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  }
  return {
    Tensor: FakeTensor,
    env: {wasm: {wasmPaths: "", proxy: true, numThreads: 4}},
  };
}

test("SileroVadGate loads with single-threaded non-proxied WASM and resets state/context per window", async () => {
  const ort = mockOrt();
  const calls = [];
  const gate = new SileroVadGate();
  const loaded = await gate.load({
    base: "ext://test/",
    ort,
    sessionFactory: async (modelPath, runtime) => {
      assert.equal(modelPath, "ext://test/vendor/silero_vad.onnx");
      assert.equal(runtime.env.wasm.wasmPaths, "ext://test/vendor/");
      assert.equal(runtime.env.wasm.proxy, false);
      assert.equal(runtime.env.wasm.numThreads, 1);
      return {
        async run({input, state, sr}) {
          calls.push({
            inputDims: input.dims,
            input: Float32Array.from(input.data),
            stateDims: state.dims,
            state: Float32Array.from(state.data),
            srDims: sr.dims,
            sr: sr.data[0],
          });
          const nextState = new Float32Array(2 * 1 * 128).fill(calls.length);
          return {
            output: {data: Float32Array.from([0.9])},
            stateN: {data: nextState},
          };
        },
      };
    },
  });
  assert.deepEqual(loaded, {ready: true, mode: "silero"});

  // Window 1: 1280 samples (2 full 512-sample chunks + 256 partial tail zero-padded).
  const w1 = new Float32Array(1280);
  for (let i = 0; i < w1.length; i++) w1[i] = 0.25 + i * 1e-4;
  await gate.speechGate(w1, MODEL_RATE);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].inputDims, [1, 576]);
  assert.deepEqual(calls[0].stateDims, [2, 1, 128]);
  assert.deepEqual(calls[0].srDims, []);
  assert.equal(calls[0].sr, 16000n);
  // Frame 0 context is zeroed; frame 1 context equals last 64 samples of frame 0; frame 2 tail is zero-padded.
  assert.ok(calls[0].input.subarray(0, 64).every(v => v === 0));
  assert.ok(calls[0].state.every(v => v === 0));
  assert.deepEqual([...calls[1].input.subarray(0, 64)], [...w1.subarray(512 - 64, 512)]);
  assert.ok(calls[1].state.every(v => v === 1));
  assert.ok(calls[2].input.subarray(64 + 256).every(v => v === 0));

  // Window 2: state and context must reset to zeros at frame 0 (never carry over from Window 1).
  const w2 = tone(0.1, MODEL_RATE, 220, 0.3);
  await gate.speechGate(w2, MODEL_RATE);
  assert.ok(calls[3].input.subarray(0, 64).every(v => v === 0));
  assert.ok(calls[3].state.every(v => v === 0));
});

test("SileroVadGate digital silence fast-path skips ORT inference", async () => {
  const ort = mockOrt();
  let runCalls = 0;
  const gate = new SileroVadGate();
  await gate.load({
    ort,
    sessionFactory: async () => ({
      async run() { runCalls += 1; return {output: {data: [0.9]}, stateN: {data: new Float32Array(256)}}; },
    }),
  });
  const empty = await gate.speechGate(new Float32Array(0), MODEL_RATE);
  assert.deepEqual(empty, {speech: false, speechS: 0, start: 0, end: 0, reason: "silence", mode: "silero"});
  const quiet = new Float32Array(2 * MODEL_RATE).fill(1e-5);  // < -60 dBFS
  const silent = await gate.speechGate(quiet, MODEL_RATE);
  assert.deepEqual(silent, {speech: false, speechS: 0, start: 0, end: 0, reason: "silence", mode: "silero"});
  assert.equal(runCalls, 0);
});

test("SileroVadGate applies minSpeechS, minSilenceS, minWindowSpeechS, and padS trimming", async () => {
  const ort = mockOrt();
  // Each frame is 32 ms (512 / 16000).
  // Use 190 frames (~6.08 s):
  // - Frames 10..12 (3 frames = 0.096 s < minSpeechS 0.25 s): click -> rejected
  // - Frames 50..74 (25 frames = 0.8 s) + 5 frames gap (0.16 s < 0.4 s bridged) + Frames 80..94 (15 frames = 0.48 s)
  //   Total active = 40 frames * 0.032 = 1.28 s >= 1.0 s
  let frameIdx = 0;
  const gate = new SileroVadGate();
  await gate.load({
    ort,
    sessionFactory: async () => ({
      async run() {
        const f = frameIdx++;
        const active = (f >= 10 && f <= 12) || (f >= 50 && f <= 74) || (f >= 80 && f <= 94);
        return {
          output: {data: Float32Array.from([active ? 0.85 : 0.05])},
          stateN: {data: new Float32Array(256)},
        };
      },
    }),
  });
  const x = tone(6, MODEL_RATE, 220, 0.3);  // 188 frames (96000 / 512 = 187.5 -> 188 frames)
  const res = await gate.speechGate(x, MODEL_RATE);
  assert.equal(res.mode, "silero");
  assert.equal(res.speech, true);
  assert.ok(Math.abs(res.speechS - 40 * (512 / MODEL_RATE)) < 1e-6);
  const pad = Math.round(SILERO_VAD_DEFAULTS.padS * MODEL_RATE);
  assert.equal(res.start, 50 * 512 - pad);
  assert.equal(res.end, 95 * 512 + pad);

  // Too little speech (< 1.0 s): 20 frames = 0.64 s
  frameIdx = 0;
  const gateShort = new SileroVadGate();
  await gateShort.load({
    ort,
    sessionFactory: async () => ({
      async run() {
        const f = frameIdx++;
        return {
          output: {data: Float32Array.from([f >= 20 && f < 40 ? 0.9 : 0.1])},
          stateN: {data: new Float32Array(256)},
        };
      },
    }),
  });
  const shortRes = await gateShort.speechGate(tone(3, MODEL_RATE, 220, 0.3), MODEL_RATE);
  assert.equal(shortRes.speech, false);
  assert.equal(shortRes.reason, "too little speech");
  assert.equal(shortRes.mode, "silero");
});

test("SileroVadGate falls back to energy gate when load or inference fails", async () => {
  const gateLoadFail = new SileroVadGate();
  const status = await gateLoadFail.load({
    ort: mockOrt(),
    sessionFactory: async () => { throw new Error("missing model"); },
  });
  assert.equal(status.ready, false);
  assert.equal(status.mode, "energy-fallback");
  assert.match(status.fallbackReason, /missing model/);

  const speech = tone(4, MODEL_RATE, 220, 0.4, true);
  const fallbackRes = await gateLoadFail.speechGate(speech, MODEL_RATE);
  assert.equal(fallbackRes.mode, "energy-fallback");
  assert.equal(fallbackRes.speech, true);

  // Runtime inference failure also falls back seamlessly.
  const gateRunFail = new SileroVadGate();
  await gateRunFail.load({
    ort: mockOrt(),
    sessionFactory: async () => ({
      async run() { throw new Error("wasm trap"); },
    }),
  });
  const runtimeRes = await gateRunFail.speechGate(speech, MODEL_RATE);
  assert.equal(runtimeRes.mode, "energy-fallback");
  assert.equal(runtimeRes.speech, true);
  assert.equal(gateRunFail.status().mode, "energy-fallback");
  assert.match(gateRunFail.status().fallbackReason, /wasm trap/);
});

test("vendor-silero-vad verifies SHA-256 and size, and validates vendored asset if present", async t => {
  assert.equal(SILERO_SHA256, SILERO_VAD_SHA256);
  assert.throws(() => verifyModelBuffer(Buffer.from("wrong-size")), /size mismatch/);
  assert.throws(() => verifyModelBuffer(Buffer.alloc(SILERO_VAD_BYTES, 0)), /SHA-256 mismatch/);

  const tmp = mkdtempSync(join(tmpdir(), "silero-vendor-test-"));
  t.after(() => rmSync(tmp, {recursive: true, force: true}));
  await assert.rejects(
    ensureSileroVad({
      vendorDir: pathToFileURL(tmp + "/"),
      fetchImpl: async () => new Response(Buffer.from("corrupt"), {status: 200}),
    }),
    /size mismatch/,
  );

  const vendoredOnnx = new URL("../vendor/silero_vad.onnx", import.meta.url);
  if (existsSync(vendoredOnnx)) {
    const info = verifyModelBuffer(readFileSync(vendoredOnnx));
    assert.equal(info.bytes, SILERO_VAD_BYTES);
    assert.equal(info.sha256, SILERO_VAD_SHA256);
  }
});
