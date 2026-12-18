// Inference backends behind one interface:
//   await predictor.load()              → {labels, temperature, threshold, calibrated, model}
//   await predictor.predict(x16k, sig)  → array of 4 scores whose softmax is the class probabilities
//                                         (logits or log-probabilities; temperature applies to either)

import {MODEL_RATE, toInt16} from "./resample.js";

export const SERVER_URL = "http://127.0.0.1:8765";

export class BusyError extends Error {}

function abortErrorFrom(signal) {
  return signal?.reason instanceof Error
    ? signal.reason
    : new DOMException("Aborted", "AbortError");
}

export class ServerPredictor {
  constructor(url = SERVER_URL, fetchImpl = (...args) => fetch(...args)) {
    this.url = url;
    this.fetch = fetchImpl;
  }

  async load() {
    let response;
    try {
      response = await this.fetch(this.url + "/health", {signal: AbortSignal.timeout(2000)});
    } catch {
      throw new Error("Start the local model server, then try again.");
    }
    if (!response.ok) throw new Error("The local model server did not answer correctly.");
    const health = await response.json();
    return {
      labels: health.labels,
      temperature: health.temperature ?? 1,
      threshold: health.threshold ?? 0,
      calibrated: Boolean(health.calibrated),
      model: health.model ?? {},
      backend: "Local server",
    };
  }

  async predict(samples16k, signal) {
    let response;
    try {
      response = await this.fetch(this.url + "/predict", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-MTKD4SER-Extension": "1",
          "X-Sample-Rate": String(MODEL_RATE),
        },
        body: toInt16(samples16k).buffer,
        signal,
      });
    } catch (error) {
      if (error instanceof TypeError) throw new Error("Local server disconnected. Restart it to resume.");
      throw error;
    }
    const result = await response.json();
    if (response.status === 503) throw new BusyError(result.error);
    if (!response.ok) throw new Error(result.error || "The local model could not analyze this window.");
    // The server's own energy check can still reject a window the extension's gate passed.
    return result.log_probs ?? null;
  }
}

// In-browser inference with onnxruntime-web (vendored by `npm run vendor`) on the model written by
// `python export_extension_model.py --onnx --int8`. No network access at all.
// By default runs inside a static `'self'` module Web Worker (`onnx-worker.js`, proxy = false,
// numThreads = 1) so SpeechRecognition callbacks in offscreen.js are never stalled by ~1.2 s
// inference runs without requiring COOP/COEP headers.
export class OnnxPredictor {
  constructor({
    base = globalThis.chrome?.runtime?.getURL?.("") ?? "./",
    provider = "wasm",
    threads = 1,
    model = "auto",
    useWorker = typeof Worker !== "undefined",
    workerFactory = null,
  } = {}) {
    Object.assign(this, {base, provider, threads, model, useWorker, workerFactory});
    this.worker = null;
    this._nextId = 0;
    this._pending = new Map();
    this._loadPromise = null;
    this._loadedResult = null;
    this._hasLoadedOnce = false;
  }

  _createWorker() {
    if (this.workerFactory) return this.workerFactory();
    const url = globalThis.chrome?.runtime?.getURL?.("onnx-worker.js")
      ?? new URL("onnx-worker.js", import.meta.url).href;
    return new Worker(url, {type: "module"});
  }

  _terminateWorker(reason = new Error("ONNX worker terminated.")) {
    const worker = this.worker;
    this.worker = null;
    this._loadPromise = null;
    this._loadedResult = null;
    for (const entry of this._pending.values()) {
      entry.reject(reason);
    }
    this._pending.clear();
    worker?.terminate?.();
  }

  _postToWorker(payload, transfer = [], signal = null) {
    if (signal?.aborted) {
      return Promise.reject(abortErrorFrom(signal));
    }
    if (!this.worker) {
      return Promise.reject(new Error("ONNX worker is not running."));
    }
    const id = ++this._nextId;
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        this._pending.delete(id);
        cleanup();
        const err = abortErrorFrom(signal);
        this._terminateWorker(err);
        reject(err);
      };
      this._pending.set(id, {
        resolve: value => {
          cleanup();
          resolve(value);
        },
        reject: err => {
          cleanup();
          reject(err);
        },
      });
      signal?.addEventListener("abort", onAbort, {once: true});
      try {
        this.worker.postMessage({id, ...payload}, transfer);
      } catch (error) {
        this._pending.delete(id);
        cleanup();
        reject(error);
      }
    });
  }

  async _spawnAndLoad() {
    const worker = this._createWorker();
    this.worker = worker;
    worker.onmessage = ({data}) => {
      const entry = this._pending.get(data?.id);
      if (!entry) return;
      this._pending.delete(data.id);
      if (data.ok) entry.resolve(data);
      else entry.reject(new Error(data.error || "ONNX worker error."));
    };
    worker.onerror = event => {
      const msg = event?.message || "ONNX worker crashed.";
      this._terminateWorker(new Error(msg));
    };
    try {
      const data = await this._postToWorker({
        type: "load",
        base: this.base,
        provider: this.provider,
        model: this.model,
      });
      this.loadMs = data.result.loadMs;
      this._loadedResult = data.result;
      this._hasLoadedOnce = true;
      return data.result;
    } catch (error) {
      this._terminateWorker(error);
      throw error;
    }
  }

  async _ensureWorkerLoaded(signal) {
    if (signal?.aborted) throw abortErrorFrom(signal);
    if (this.worker && this._loadedResult) return this._loadedResult;
    if (!this._hasLoadedOnce && !this._loadPromise) {
      throw new Error("OnnxPredictor.load() must be called before predict().");
    }
    if (!this.worker || !this._loadPromise) {
      this._loadPromise = this._spawnAndLoad();
    }
    if (!signal) return this._loadPromise;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const err = abortErrorFrom(signal);
        this._terminateWorker(err);
        reject(err);
      };
      signal.addEventListener("abort", onAbort, {once: true});
      this._loadPromise.then(
        res => {
          signal.removeEventListener("abort", onAbort);
          resolve(res);
        },
        err => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
      );
    });
  }

  async load() {
    if (this.useWorker) {
      this._terminateWorker(new Error("Reloading ONNX worker."));
      this._loadPromise = this._spawnAndLoad();
      return this._loadPromise;
    }

    let meta;
    try {
      meta = await (await fetch(this.base + "model/model_meta.json")).json();
    } catch {
      throw new Error("No in-browser model. Run: python export_extension_model.py --onnx --int8");
    }
    const ort = await import(this.base + "vendor/ort.all.min.mjs").catch(() => {
      throw new Error("onnxruntime-web is missing. In chrome-extension/, run: npm install --no-save "
        + "onnxruntime-web@1.31.1 && npm run vendor");
    });
    ort.env.wasm.wasmPaths = this.base + "vendor/";
    const isolated = globalThis.crossOriginIsolated === true;
    ort.env.wasm.numThreads = this.threads || (isolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1);

    const file = this.model !== "auto" ? this.model : (meta.onnx?.file ?? "model.onnx");
    if (file === "model.int8.onnx" && !(meta.int8?.top1_agreement >= 0.98)) {
      throw new Error("The int8 model did not pass its parity check. Use the fp32 model.");
    }
    const started = performance.now();
    this.session = await ort.InferenceSession.create(this.base + "model/" + file,
      {executionProviders: [this.provider]});
    this.ort = ort;
    this.loadMs = performance.now() - started;
    const used = this.provider;
    return {
      labels: meta.labels,
      temperature: meta.temperature ?? 1,
      threshold: meta.threshold ?? 0,
      calibrated: Boolean(meta.calibrated),
      model: {checkpoint: meta.checkpoint, backbone: meta.backbone, file},
      backend: `In browser · ${used === "wasm" ? `WASM ×${ort.env.wasm.numThreads}` : used}`,
      loadMs: this.loadMs,
    };
  }

  async predict(samples16k, signal) {
    if (signal?.aborted) throw abortErrorFrom(signal);
    if (this.useWorker) {
      if (!this.worker || !this._loadedResult) {
        await this._ensureWorkerLoaded(signal);
      }
      const copy = Float32Array.from(samples16k);
      const data = await this._postToWorker({type: "predict", samples: copy}, [copy.buffer], signal);
      return data.logits;
    }
    const input = new this.ort.Tensor("float32", Float32Array.from(samples16k), [1, samples16k.length]);
    const output = await this.session.run({input_values: input});
    return Array.from(output.logits.data);
  }

  async dispose() {
    if (this.useWorker) {
      if (this.worker) {
        try {
          await this._postToWorker({type: "dispose"});
        } catch {
          // ignore dispose failures
        }
        this._terminateWorker();
      }
      return;
    }
    await this.session?.release?.().catch(() => {});
    this.session = null;
  }
}

export const BACKENDS = {browser: "In this browser", server: "Local Python server"};
export const DEFAULT_BACKEND = "browser";
