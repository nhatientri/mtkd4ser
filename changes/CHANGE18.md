# Change Summary (CHANGE 18): Drop-in Silero VAD v6.3 (`chrome-extension/`)

This change replaces the extension's energy-only speech gate with a drop-in learned VAD (Silero VAD v6.3) inside the existing `6 s / 2 s` sliding-window pipeline. `pcm.js` (`WINDOW_S = 6`, `HOP_S = 2`), `smoothing.js`, `sync.js::eventKey`, training, `main.py`, and thesis diagrams are untouched.

## Why

In Phase 4 dev replay (`CHANGE17`, `chrome-extension/EVALUATION.md`), the energy gate in `vad.js` passed `100%` of instrumental music windows to the emotion model because music matches speech RMS levels (`benchmarks/results_asr_in_browser.md`: 79/79 music windows sent by energy gate vs 0/79 by Silero VAD). Replacing `vad.js` with Silero VAD inside the existing `6 s / 2 s` window gate eliminates music false positives without changing the `6 s / 2 s` window cadence or downstream event contract.

## What

- **Pinned Silero VAD v6.3 asset & vendor script (`chrome-extension/tools/vendor-silero-vad.mjs`, `chrome-extension/package.json`):**
  - Pinned release: Silero VAD `v6.3` (commit `63d4a2a7bfce8cd9bb39ed8fa0afcb5236d73e01`).
  - Model URL: `https://raw.githubusercontent.com/snakers4/silero-vad/v6.3/src/silero_vad/data/silero_vad.onnx` (`2,204,103` bytes, SHA-256 `f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31`).
  - License & attribution: MIT License (`Copyright (c) 2020-present Silero Team`), saved alongside the model at `chrome-extension/vendor/SILERO_VAD_LICENSE.txt` (gitignored under `chrome-extension/vendor/`).
  - `npm run vendor:vad` verifies an existing model by exact byte length and SHA-256 before skipping download, or fetches both files, verifies size/hash/license text, and writes them atomically into `chrome-extension/vendor/`. `npm run vendor` (`vendor-ort.mjs`) remains separate so offline ORT-only setups still work; run both `npm run vendor` and `npm run vendor:vad` when preparing the extension locally.

- **Drop-in `SileroVadGate` (`chrome-extension/silero-vad.js`):**
  - Implements `vad.js`-compatible `speechGate(samples, rate, options)` returning `{speech, speechS, start, end, reason, mode}` where `mode` is `"silero"` or `"energy-fallback"`.
  - Uses the Silero VAD v6.3 ONNX tensor contract: `input` `[1, 576]` `float32` (`64`-sample context prefix + `512`-sample 32 ms chunk at `16000` Hz, zero-padding a short tail chunk), `state` `[2, 1, 128]` `float32`, and `sr` `[]` `int64` scalar (`16000n`), with `ort.env.wasm.proxy = false` and `numThreads = 1`.
  - **Per-window state reset:** Allocates fresh zeroed `state` and `context` at the start of each `speechGate()` call so overlapping `6 s / 2 s` windows never run the recurrent state backward.
  - Preserves the digital silence fast-path (`< -60 dBFS`) and the `vad.js` span grouping/trimming thresholds (`minSpeechS = 0.25`, `minSilenceS = 0.4`, `padS = 0.25`, `minWindowSpeechS = 1.0`).
  - **Graceful fallback:** If `onnxruntime-web`, `vendor/silero_vad.onnx`, or inference fails, logs a warning once, records `fallbackReason`, and delegates to `vad.js`'s `speechGate()` with `mode: "energy-fallback"`.

- **Pre-`await` concurrency lock & telemetry (`chrome-extension/offscreen.js`, `chrome-extension/sidepanel.js`):**
  - `analyse()` acquires `current.busy = true` synchronously **before** resampling and `await vadGate.speechGate(...)` so overlapping windows arriving during async VAD execution are recorded as `"skipped"` in time order rather than racing.
  - Retains `if (session !== current || current.stopping) return;` after every `await` and guards `record()` at entry so an in-flight window finishing during `stop()` cannot emit stale `"window"` updates.
  - Exposes `vad: {mode, fallbackReason?}` on `view` / `snapshot()`, and displays `VAD: Silero v6` or `VAD: energy fallback` in `#model` in `sidepanel.js`.

- **Replay telemetry (`chrome-extension/tools/replay/replay.mjs`, `score.py`):**
  - `replay.mjs` writes `vad: view.vad ?? null` into `entries.json`.
  - `score.py` surfaces `vad: run.get("vad")` under `report["run"]` while remaining backward-compatible when `vad` is absent.

## Scope & Caveats

- This change keeps the existing `6 s / 2 s` sliding window pipeline (`pcm.js`) rather than switching to utterance-segmented inference, so it does **not** claim the `~3x` speech call reduction reported for utterance mode in `benchmarks/results_asr_in_browser.md`.
- Steady vocal music or noise that Silero classifies as speech-like can still pass; non-speech music suppression applies to instrumental segments.

## Verification

- `cd chrome-extension && npm run vendor:vad`: downloads/verifies `vendor/silero_vad.onnx` (`2204103` bytes, SHA-256 `f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31`) and `vendor/SILERO_VAD_LICENSE.txt`.
- `cd chrome-extension && npm test`: tests `SileroVadGate` (`512 + 64` chunking, per-window state/context reset, digital silence fast-path, span trimming, energy fallback on load/runtime error, `vendor-silero-vad.mjs` size/hash checks), pre-`await` lock skipping, and `current.stopping` guards in `offscreen.js`.
- `python -m pytest -q tests/test_replay_score.py`: verifies backward-compatible replay scoring.
