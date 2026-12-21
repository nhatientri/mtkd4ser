# Change Summary (CHANGE 19): Static ORT Worker + Local 2-Way On-Device Transcription (`chrome-extension/`)

This change moves in-browser ONNX emotion inference into a static `'self'` module Web Worker and adds local, privacy-preserving 2-way on-device speech transcription (`processLocally = true`) with a shared capture-relative clock, one-time mic permissions setup, bounded stop drain, post-call transcript viewer, and local TXT/JSON export. `manifest.json` (no COOP/COEP headers), `pcm.js` `6 s / 2 s` SER windows, `sync.js`, `sync-panel.js`, `DESIGN.md`, training, and thesis diagrams are untouched.

## Why

In `benchmarks/results_asr_in_browser.md`, running the ~1.22 s single-threaded WASM SER model on the offscreen document's main thread blocks `SpeechRecognition` callbacks, while MV3 forbids `blob:` workers and COOP/COEP headers break `tabCapture` in offscreen documents (`CHANGE17`). Offloading `OnnxPredictor` to a static `'self'` module Web Worker (`ort.env.wasm.proxy = false`, `numThreads = 1`) keeps the offscreen thread free for Web Speech callbacks, and enforcing `processLocally = true` fail-closed guarantees raw audio never leaves the browser.

## What

- **Static `'self'` module Web Worker (`chrome-extension/onnx-worker.js`, `chrome-extension/predictors.js`):**
  - `onnx-worker.js` is loaded via `chrome.runtime.getURL("onnx-worker.js")` (`type: "module"`, CSP-compliant without `blob:` URLs), sets `ort.env.wasm.proxy = false` and `numThreads = 1`, and handles `load` and zero-copy transferable `predict` messages.
  - `OnnxPredictor` always runs in the worker (the main-thread path and `dispose` were removed after review), sets `this.loadMs = result.loadMs` (preserving `selftest.js`), preserves `signal.reason` when `signal.reason instanceof Error`, terminates the worker on abort/error so wedged inference cannot stall subsequent calls, and lazily respawns and reloads via `_ensureWorkerLoaded()` on the next `predict()` so cached `browserModel` remains recoverable across sessions.

- **One-time microphone permission & device picker (`chrome-extension/permissions.html`, `chrome-extension/permissions.js`):**
  - Opened from the side panel in a normal extension tab (`chrome.tabs.create`), since MV3 offscreen documents cannot show mic permission prompts.
  - Auto-populates `<select id="mic-device">` on load when `microphone` permission is already `"granted"` (with saved `micDeviceId` preselected), stops the probe stream immediately after granting, persists `{ micDeviceId, micLabel }` directly to `chrome.storage.local`, and offers on-device language pack availability checks and user-gesture `SpeechRecognition.install(...)`.

- **Shared capture-relative clock (`chrome-extension/pcm.js`, `chrome-extension/offscreen.js`):**
  - `pcm.js` posts `{ type: "clock", total, rate }` once on its first `process()` call.
  - `offscreen.js` initializes `current.originPerfMs = performance.now()` synchronously before worklet/ASR startup and refines it once when `{ type: "clock" }` arrives (`performance.now() - (total / rate) * 1000`), avoiding clock skew between audio sample 0 and model load time.

- **Fail-closed on-device transcription (`chrome-extension/transcriber.js`):**
  - `checkLocalAsr(locale)` checks `SpeechRecognition.available({ langs: [locale], processLocally: true })` and returns `"available"` only when on-device recognition is ready (failing closed to `"unavailable"` for `"downloadable"`, `"downloading"`, `"unavailable"`, or missing APIs; never falls back to cloud).
  - `ChannelTranscriber` enforces `processLocally = true`, `continuous = true`, `interimResults = true`, maintains a per-result-index `Map` so batched `onresult` updates stay isolated, skips blank `isFinal` text, reports non-fatal `onerror` statuses, and implements bounded `stopAndDrain(1800)` using `recognition.stop()` (never `abort()`) with provisional interim commit (`isFinal: false, provisional: true`) on timeout.

- **Capture startup ordering, 3 operating modes & bounded teardown (`chrome-extension/background.js`, `chrome-extension/offscreen.js`):**
  - `sidepanel.js` → `background.js::changeCapture()` → `offscreen.js::start()` forwards `{ micDeviceId, transcriptionEnabled, micEnabled, customerLocale, agentLocale }`.
  - `offscreen.js::start()` strictly redeems the single-use `tabCapture` `streamId` and connects `source -> context.destination` + `await context.resume()` **before** loading models, checking ASR, or calling microphone `getUserMedia` (and never calls `SpeechRecognition.install()`).
  - Runs customer `tabTrack.clone()` ASR and agent `micStream` (`{ deviceId: { ideal: micDeviceId }, autoGainControl: false, echoCancellation: true, noiseSuppression: true }`) ASR inside separate isolated `try/catch` blocks, supporting `"two-way"`, `"customer-only"` (including mid-call `micTrack.onended` downgrade), and `"ser-only"` modes (plus `"agent-only"`, reached only mid-call when the customer channel ends first; see the follow-up fixes) without interrupting tab capture or SER.
  - `offscreen.js::stop()` keeps `view.status = "active"` with `finalizing: true` during the bounded `1800 ms` drain, checks `current.stopping` in `analyse()` and `record()`, stops all tracks (`stream`, `asrCloneTrack`, `micStream`), computes finite `durationS`, and transitions to `status: "idle"` with `finalizing: false`.

- **Side panel UI & local export (`chrome-extension/sidepanel.html`, `chrome-extension/sidepanel.js`, `chrome-extension/sidepanel.css`):**
  - Adds transcription toggles, customer/agent locale selectors (`en-US`, `en-GB`, `fr-FR`, `vi-VN`), `"Mic setup & permissions"` and `"Download on-device pack"` buttons, and a live mode badge.
  - Keeps `#transcript-card` hidden while `view.status === "active"`, reveals post-call turns (`Customer · Tab audio` vs `Agent · Microphone`, `~mm:ss`, `[provisional]` badge when `!isFinal`) when `idle`, and adds local TXT and JSON transcript export buttons (never exporting audio).

## Follow-up fixes (review, 2026-12-18)

- **A recognition that Chrome ends on its own is no longer shown as live.** Before, `onend` outside a Stop only updated `current.transcription` without telling the panel, so the badge kept saying `2-way` after a channel had stopped (for example after a `no-speech` or `network` error). Now `channelStatusHandler()` marks that channel `enabled: false` / `status: "ended"` (keeping the error that ended it), recomputes the mode (`two-way` / `customer-only` / `agent-only` / `ser-only`) and broadcasts the status. `ChannelTranscriber` also commits its interim words as a provisional turn on such an `onend`, where they used to be dropped. There is no automatic restart, and the live check below found none needed.
- **Stop's drain no longer stretches the call.** `stop()` records `stopPerfMs` when Stop is pressed. `durationS` and the ASR clock (`getElapsedMs`) are capped at it, so the `<= 1800 ms` drain no longer adds to the reported duration or to the end of a provisional turn.

- **Panel timestamps no longer read "0:60".** The side panel's `clock()` rounded the seconds after splitting off the minutes, so 59.6 s showed as "0:60" (old code, but window times fall on whole 2 s steps, so it rarely showed). Transcript turns start at arbitrary milliseconds, which made it common in the transcript list and its TXT export. `clock()` now lives in `timeline.js`, rounds the whole time first, and is tested in `display.test.mjs`.

- **Live check (2026-12-18): the recognizer survives silence and music.** Setup: Chrome 159 on an M1, real tab capture, customer channel only, en-US on-device pack (installed with one click on the panel's button), and a 392 s track of six 15 s blocks of English dev speech. Before each block came 10, 30 or 60 s of digital silence, 60 s of synthetic music, or a final 120 s of silence. Result: the channel stayed `active` with no error the whole time. Every block was transcribed (3–4 final turns, 26–62 words each), and no turn was produced during silence or music. A turn's `startMs` is when its first interim result arrives, 0.8–2.2 s after the speech starts, which is the "~" in the transcript timestamps. Not covered: line noise instead of digital silence, the microphone channel, and calls much longer than 6.5 min.

## Verification

- `cd chrome-extension && npm test`: covers `transcriber.test.mjs` (fail-closed `processLocally = true`, `installLocalAsr`, per-index `onresult` isolation, blank `isFinal` skip, `stopAndDrain` timeout + provisional commit), `predictors.test.mjs` (`OnnxPredictor` worker path, `loadMs`, `signal.reason` Error preservation, lazy worker respawn/reload), `capture.test.mjs` (strict `streamId`/playback ordering before mic/ASR, clock refinement, `two-way` / `customer-only` / `ser-only` modes, `micTrack.onended` downgrade, `finalizing: true` drain, full track teardown), plus all existing audio, display, sync, and sidepanel tests.
