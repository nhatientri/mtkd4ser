import test from "node:test";
import assert from "node:assert/strict";
import {ServerPredictor, OnnxPredictor, BusyError} from "../predictors.js";

const reply = (status, body) => Promise.resolve({ok: status < 400, status, json: async () => body});

test("load reads calibration and model info from /health", async () => {
  const p = new ServerPredictor("http://x", async url => {
    assert.equal(url, "http://x/health");
    return reply(200, {ready: true, labels: ["a"], temperature: 1.5, threshold: 0.4, calibrated: true, model: {checkpoint: "m.pth"}});
  });
  assert.deepEqual(await p.load(), {labels: ["a"], temperature: 1.5, threshold: 0.4, calibrated: true,
    model: {checkpoint: "m.pth"}, backend: "Local server"});
});

test("load explains a missing server", async () => {
  const p = new ServerPredictor("http://x", async () => { throw new TypeError("fetch failed"); });
  await assert.rejects(p.load(), /Start the local model server/);
});

test("predict sends 16 kHz int16 with the client header and returns log-probs", async () => {
  let sent;
  const p = new ServerPredictor("http://x", async (url, init) => {
    sent = {url, init};
    return reply(200, {emotion: "neutral", probs: {}, log_probs: [-2, -2, -0.1, -3]});
  });
  const out = await p.predict(new Float32Array(16000).fill(0.5));
  assert.deepEqual(out, [-2, -2, -0.1, -3]);
  assert.equal(sent.url, "http://x/predict");
  assert.equal(sent.init.headers["X-Sample-Rate"], "16000");
  assert.equal(sent.init.headers["X-MTKD4SER-Extension"], "1");
  assert.equal(sent.init.body.byteLength, 32000);
});

test("predict maps busy, server-side no-speech and disconnects", async () => {
  await assert.rejects(new ServerPredictor("x", () => reply(503, {error: "busy"})).predict(new Float32Array(4)), BusyError);
  assert.equal(await new ServerPredictor("x", () => reply(200, {log_probs: null})).predict(new Float32Array(4)), null);
  await assert.rejects(new ServerPredictor("x", async () => { throw new TypeError("x"); }).predict(new Float32Array(4)),
    /disconnected/);
});

test("OnnxPredictor worker path loads, transfers samples, and matches direct logits", async () => {
  const workers = [];
  class FakeWorker {
    constructor() {
      this.terminated = false;
      this.messages = [];
      workers.push(this);
    }
    postMessage(msg, transfer) {
      this.messages.push({msg, transfer});
      queueMicrotask(() => {
        if (this.terminated) return;
        if (msg.type === "load") {
          this.onmessage?.({
            data: {
              id: msg.id,
              ok: true,
              result: {
                labels: ["anger", "happiness", "neutral", "sadness"],
                temperature: 2.21,
                threshold: 0.577,
                calibrated: true,
                model: {file: "model.onnx"},
                backend: "In browser · WASM ×1",
                loadMs: 312.5,
              },
            },
          });
        } else if (msg.type === "predict") {
          const sum = msg.samples.reduce((a, b) => a + b, 0);
          this.onmessage?.({data: {id: msg.id, ok: true, logits: [sum, 1, 2, 3]}});
        }
      });
    }
    terminate() {
      this.terminated = true;
    }
  }

  const predictor = new OnnxPredictor({
    base: "chrome-extension://ext/",
    useWorker: true,
    workerFactory: () => new FakeWorker(),
  });
  const info = await predictor.load();
  assert.equal(info.backend, "In browser · WASM ×1");
  assert.equal(predictor.loadMs, 312.5);
  assert.equal(workers.length, 1);

  const samples = Float32Array.from([0.25, 0.5, 0.25]);
  const logits = await predictor.predict(samples);
  assert.deepEqual(logits, [1, 1, 2, 3]);
  // Original caller buffer stays intact because predictor sends a transferred copy.
  assert.equal(samples.length, 3);
  const predictPost = workers[0].messages[1];
  assert.equal(predictPost.msg.type, "predict");
  assert.equal(predictPost.transfer.length, 1);
  assert.equal(predictPost.transfer[0], predictPost.msg.samples.buffer);
});

test("OnnxPredictor preserves signal.reason Error on abort and lazily respawns worker on next predict", async () => {
  const workers = [];
  class FakeWorker {
    constructor() {
      this.terminated = false;
      this.loadCount = 0;
      workers.push(this);
    }
    postMessage(msg) {
      queueMicrotask(() => {
        if (this.terminated) return;
        if (msg.type === "load") {
          this.loadCount += 1;
          this.onmessage?.({
            data: {
              id: msg.id,
              ok: true,
              result: {
                labels: ["anger", "happiness", "neutral", "sadness"],
                temperature: 1,
                threshold: 0,
                calibrated: false,
                model: {file: "model.onnx"},
                backend: "In browser · WASM ×1",
                loadMs: 50,
              },
            },
          });
        } else if (msg.type === "predict") {
          if (this === workers[0]) {
            return; // simulate wedged inference on first worker
          }
          this.onmessage?.({data: {id: msg.id, ok: true, logits: [0.1, 0.2, 0.9, 0.0]}});
        }
      });
    }
    terminate() {
      this.terminated = true;
    }
  }

  const predictor = new OnnxPredictor({
    useWorker: true,
    workerFactory: () => new FakeWorker(),
  });
  await predictor.load();
  assert.equal(workers.length, 1);

  const controller = new AbortController();
  const pending = predictor.predict(new Float32Array(16), controller.signal);
  await Promise.resolve();
  const timeoutError = new Error("The model took too long. Retrying on the next window.");
  controller.abort(timeoutError);

  await assert.rejects(pending, err => err === timeoutError);
  assert.equal(workers[0].terminated, true);
  assert.equal(predictor.worker, null);

  // Subsequent predict() on the same cached predictor lazily respawns & reloads a fresh worker.
  const logits = await predictor.predict(new Float32Array(16));
  assert.deepEqual(logits, [0.1, 0.2, 0.9, 0.0]);
  assert.equal(workers.length, 2);
  assert.equal(workers[1].loadCount, 1);
  assert.equal(workers[1].terminated, false);
});
