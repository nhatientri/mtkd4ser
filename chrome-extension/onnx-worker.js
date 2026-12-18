// Static module Web Worker for in-browser ONNX SER inference.
// Runs single-threaded, non-proxied WASM so SpeechRecognition callbacks in offscreen.js are never
// stalled by ~1.2 s emotion model runs (no COOP/COEP headers required).

let ort = null;
let session = null;

function resolveBase(base = "./") {
  const raw = String(base || "./");
  return raw.endsWith("/") ? raw : `${raw}/`;
}

async function handleLoad({base, provider = "wasm", model = "auto"}) {
  const resolvedBase = resolveBase(base);
  let meta;
  try {
    const res = await fetch(`${resolvedBase}model/model_meta.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    meta = await res.json();
  } catch {
    throw new Error("No in-browser model. Run: python export_extension_model.py --onnx --int8");
  }

  if (!ort) {
    ort = await import(`${resolvedBase}vendor/ort.all.min.mjs`).catch(() => {
      throw new Error(
        "onnxruntime-web is missing. In chrome-extension/, run: npm install --no-save "
        + "onnxruntime-web@1.31.1 && npm run vendor",
      );
    });
  }

  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = `${resolvedBase}vendor/`;
    ort.env.wasm.proxy = false;
    ort.env.wasm.numThreads = 1;
  }

  const file = model !== "auto" ? model : (meta.onnx?.file ?? "model.onnx");
  if (file === "model.int8.onnx" && !(meta.int8?.top1_agreement >= 0.98)) {
    throw new Error("The int8 model did not pass its parity check. Use the fp32 model.");
  }

  if (session) {
    await session.release?.().catch(() => {});
    session = null;
  }

  const started = performance.now();
  session = await ort.InferenceSession.create(`${resolvedBase}model/${file}`, {
    executionProviders: [provider],
  });
  const loadMs = performance.now() - started;

  return {
    labels: meta.labels,
    temperature: meta.temperature ?? 1,
    threshold: meta.threshold ?? 0,
    calibrated: Boolean(meta.calibrated),
    model: {checkpoint: meta.checkpoint, backbone: meta.backbone, file},
    backend: `In browser · ${provider === "wasm" ? "WASM ×1" : provider}`,
    loadMs,
  };
}

async function handlePredict({samples}) {
  if (!session || !ort) {
    throw new Error("ONNX session is not loaded.");
  }
  const data = samples instanceof Float32Array ? samples : Float32Array.from(samples);
  const input = new ort.Tensor("float32", data, [1, data.length]);
  const output = await session.run({input_values: input});
  return Array.from(output.logits.data);
}

async function handleDispose() {
  if (session) {
    await session.release?.().catch(() => {});
    session = null;
  }
  return true;
}

self.onmessage = async ({data}) => {
  const {id, type} = data ?? {};
  try {
    if (type === "load") {
      const result = await handleLoad(data);
      self.postMessage({id, ok: true, result});
    } else if (type === "predict") {
      const logits = await handlePredict(data);
      self.postMessage({id, ok: true, logits});
    } else if (type === "dispose") {
      await handleDispose();
      self.postMessage({id, ok: true});
    } else {
      throw new Error(`Unknown worker message type: ${type}`);
    }
  } catch (error) {
    self.postMessage({id, ok: false, error: error?.message || String(error)});
  }
};
