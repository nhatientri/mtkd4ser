# In-browser speech-to-text and VAD checks: Whisper, Zipformer, Web Speech, Silero VAD (2026-12-18)

Measured 2026-12-18 on an Apple M1 (8 cores, 8 GB) in Chromium 156 (the Claude desktop app's built-in browser), on a plain
`http://127.0.0.1` test page with **no cross-origin isolation**, the same limit the extension has (WASM = 1 thread).
Whisper ran through transformers.js 3.8.1 (`onnx-community/whisper-*` ONNX exports) in a **Web Worker**; the extension's own
emotion model (`chrome-extension/model/model.onnx`, fp32, onnxruntime-web WASM x1) ran on the page's main thread every 2 s on
a 6 s window, as in the offscreen document. Audio: 30 s of IEMOCAP improvised English, 30 s of CaFE French.
This is a stand-in page, not the extension itself, and not Google Chrome 159; treat the numbers as indicative.

## Whisper alone (worker, warm, median)

| Model | Backend | Weights (encoder / decoder) | Download | 6 s clip | 30 s EN | 30 s FR |
|---|---|---|---|---|---|---|
| tiny  | WASM x1 | q8 / q8     | ~39 MB  | 1.29 s | 2.46 s | 1.39 s |
| tiny  | WASM x1 | fp32 / q8   | ~60 MB  | 1.30 s | 2.08 s | 1.85 s |
| base  | WASM x1 | q8 / q8     | ~73 MB  | 2.99 s | 4.19 s | 4.17 s |
| base  | WASM x1 | fp32 / q8   | ~130 MB | 2.88 s | 4.17 s | 4.36 s |
| small | WASM x1 | q8 / q8     | ~237 MB | 11.2 s | 14.4 s | 14.0 s |
| tiny  | WebGPU  | fp32 / q4   | ~114 MB | 0.39 s | 1.02 s | 0.80 s |
| base  | WebGPU  | fp32 / q4   | ~197 MB | 0.59 s | 1.42 s | 1.25 s |
| small | WebGPU  | fp32 / q4   | ~558 MB | 1.57 s | 4.08 s | 3.04 s |

Whisper pads every input to 30 s, so a 6 s clip costs most of what a 30 s clip costs. Transcribe longer speech chunks,
not the emotion model's overlapping 6 s windows.

Quality (by eye, no WER measured): English is usable from tiny up; tiny once looped on one phrase until the token cap.
French (acted CaFE sentences) is garbled with tiny and base and close to correct only with small.

## Whisper running at the same time as the emotion model

| Whisper setup | Pace | Whisper time per chunk (median) | Emotion latency alone → with ASR (median / max) | Emotion windows over 2 s | Extra memory |
|---|---|---|---|---|---|
| base, WASM, q8   | non-stop, 30 s chunks   | 4.37 s per 30 s | 1.14 → 1.27 s / 1.43 s | 0 / 20 | — |
| base, WASM, q8   | 10 s chunk every 10 s   | 3.40 s per 10 s | 1.13 → 1.22 s / 1.42 s | 0 / 30 | ~+0.37 GB page, GPU none |
| base, WebGPU     | non-stop, 30 s chunks   | 2.15 s per 30 s | 1.13 → 1.51 s / 1.81 s | 0 / 20 | — |
| base, WASM, q8   | 10 s every 10 s, **5 min** | 3.24 s per 10 s | 1.16 → 1.18 s / 1.39 s | 0 / 150 | page ~1.0 GB total, steady |
| small, WebGPU    | non-stop, 30 s chunks   | 4.35 s per 30 s | 1.15 → 1.66 s / 3.74 s | 5 / 19 | — |
| small, WebGPU    | 10 s chunk every 10 s   | 2.10 s per 10 s | 1.17 → 1.22 s / 2.11 s | 2 / 30 | ~+1.5 GB page, ~+2 GB GPU process |

Whisper in its own worker runs on a different core from the emotion model, which is why the emotion latency barely moves
with base on WASM. Runs lasted 40–60 s on an 8-core M1; long calls (thermal throttling) and 2–4 core office PCs are untested.

Memory is the macOS `footprint` of the page's renderer and of the GPU process; approximate.

Chrome's on-device Web Speech recognition (`SpeechRecognition.available({processLocally: true})`) reported
`unavailable` for en-US, fr-FR and vi-VN in this Chromium build. In Google Chrome 159 it works: see the last section.

## Zipformer (sherpa-onnx 2.0.4), native, 1 CPU thread, Apple M1

Native, not in the browser. In-browser WASM was about 2.1x slower than native for the emotion model
(586 ms native ORT vs 1,223 ms WASM), so expect roughly 2–3x these times inside the extension, and more on an office i5.

| Model | Files (int8) | Audio | Time (median) | RTF | Output |
|---|---|---|---|---|---|
| `sherpa-onnx-zipformer-vi-30M-int8-2026-02-09` (offline) | ~33 MB | 1.6–3.7 s (model's test wavs) | 23–54 ms | ~0.015 | readable Vietnamese, upper case, no punctuation |
| `sherpa-onnx-streaming-zipformer-fr-2023-04-14` (streaming) | encoder 127 MB + 1.5 MB | 5 s / 30 s CaFE | 233 ms / 1,390 ms | ~0.047 | garbled (CommonVoice-trained, 2023), upper case, no punctuation |
| `sherpa-onnx-streaming-zipformer-en-20M-2023-02-17` (streaming) | encoder 43 MB + 0.8 MB | 5 s / 30 s IEMOCAP | 107 ms / 630 ms | ~0.021 | good, upper case, no punctuation |

Reference points from the same machine: DistilHuBERT, PyTorch 1 thread, 6 s window = 154 ms, of which the conv front end is
108 ms (70%); the 0.3M-parameter MFCC-CNN (`--BACKBONE mfcc-cnn`) = 3.2 ms.

ViSEC check (emotional Vietnamese film clips, 8 clips across the 4 classes, 1.5–3.6 s): VI-30M took 24–61 ms each,
native, 1 thread, and every transcript read as fluent Vietnamese by eye (no reference text, so no WER).

## On-device Web Speech recognition (in-app browser, Chromium 156)

`SpeechRecognition.available({processLocally: true})` = `unavailable` for en-US, en-GB, fr-FR, vi-VN, de-DE, es-ES, ja-JP;
`processLocally: false` (cloud) = `available` for all. `start(track)` with a MediaStreamTrack: on-device → error
`language-not-supported`; cloud → started (audio goes to Google's service, which the on-device rule forbids).
Google Chrome 159 behaves differently: see the last section.

## Silero VAD vs the extension's energy gate (in-app browser, onnxruntime-web 1.31.1 from `chrome-extension/vendor`, WASM x1)

Track: 473 s, 16 kHz, -60 dBFS noise floor: 40 speech clips (20 IEMOCAP, 20 CaFE; 167 s) with 0.5–2.5 s gaps,
8 real instrumental music pieces (macOS ringtones, 16 s max, level-matched) + 3 synthetic music segments (the replay
harness recipe) = 157 s, and 8 speech clips mixed with music at -12 dB (30 s). No music with vocals.

| Check | Result |
|---|---|
| `silero_vad.onnx` (master, v6) size | 2.20 MB |
| Time per 32 ms frame (512 samples + 64 context) | median 0.2 ms, p95 0.3 ms, p99 0.5 ms, max 18 ms; whole track 3.3 s (RTF 0.007) |
| Frames flagged as speech: real music / synthetic music / silence | 0.3% / 0.1% / 0.1% |
| 6 s / 2 s windows lying only in music that were sent to the model | energy gate 79 / 79; Silero (>= 1 s speech frames) 0 / 79 |
| Model calls over the track | energy gate 231 windows (1,117 s of audio sent); Silero 50 utterances of 1–8 s (122 s) |
| Model calls on speech only (music windows removed) | energy 152 windows vs Silero 50 utterances, about 3x fewer |
| Speech clips reached | 39 / 40 clean, 7 / 8 over music; the misses are clips under 2.5 s with < 1 s of detected speech |

Agreement with the full-clip prediction (the extension's `model.onnx` on each clean clip, centre-cropped to <= 6 s),
40 clean speech clips on the same track:

| Input to the emotion model | Agreement |
|---|---|
| Energy-gated 6 s / 2 s windows mostly inside the clip (current extension) | 53 / 83 windows = 64% |
| Largest Silero utterance, pauses >= 300 ms split, 100 ms padding | 19 / 39 = 49% |
| Largest Silero utterance, pauses >= 700 ms split, 250 ms padding | 27 / 39 = 69% |

Small n (39–83): the 64% vs 69% difference is within noise. The segmentation settings matter more than the VAD:
with short pause bridging, Silero cuts acted sentences into fragments and agreement drops.

## Chrome's on-device Web Speech recognition in Google Chrome 159 (2026-12-18)

Real Chrome 159.0.8154.112 on the M1, launched by puppeteer-core with a throwaway profile (not the user's own profile),
on a normal `http://127.0.0.1` page, **not** the extension's offscreen document. Audio was fed as a MediaStreamTrack
(`recognition.start(track)`, `processLocally = true`, `continuous`, `interimResults`) from 16 kHz files, like a tabCapture track.

| Check | Result |
|---|---|
| `available({processLocally: true})` before install | `downloadable` for en-US, en-GB, fr-FR **and vi-VN** |
| `install()` (needs a user click) | en-US 10 s, fr-FR 12 s, vi-VN 6 s; then `available` |
| English, 30 s IEMOCAP improvised | near-perfect; first text after ~2.8 s; sentence-level finals with capitals, no full stops |
| French, 32 s CaFE (acted, 7 sentences) | only 3 of 7 sentences came back, with errors ("dans mon jardin", "5 pumafière et passionné", "un cheval fou dans mon jardin") |
| Vietnamese, 33 s ViSEC (acted film clips) | mostly readable, close to Zipformer-vi; some utterances dropped; one word misheard as a vulgar word |
| Two recognizers at once, one per track (EN + EN, EN + FR) | both worked, each transcript separate and unchanged from the single runs |
| 2.3 min English with a 15 s silence in the middle | kept running to the end; no restart needed |
| CPU, whole Chrome | single: ~22–26% of one core median (max 27–71%); two at once: ~30% median (max 42%) |
| Memory of the speech service process | 140–230 MB single, ~330 MB with two recognizers |

No word timestamps: each final arrives about 1–3 s after the words, so align with emotion labels by arrival time.
(The long test's two halves shared 4 clips, so the repeated lines in its output come from the track, not from Chrome.)

## Inside the extension (scratch copy, Chrome 159, real tab capture, audio played aloud)

A copy of `chrome-extension/` in the scratchpad, with `offscreen.js` patched to start `SpeechRecognition`
(`processLocally`, en-US) on the captured tab track next to the normal emotion pipeline. Driven by puppeteer-core with a
fresh profile, the same way `tools/replay/replay.mjs` does. The repo's extension was not changed.

| Check | Result |
|---|---|
| Side panel: `available()` → click → `install()` → `available()` | `downloadable` → installed in 9.6 s → `available` |
| Offscreen document: `available()` | `available` (the pack installed from the panel is visible there) |
| Recognition on the real tabCapture track (30 s IEMOCAP played in the tab) | worked; 7 sentence results from 3.7 s to 29.8 s, near-perfect, no errors |
| Emotion model running at the same time (in-browser, WASM x1) | 16 windows, 0 skipped |
| CPU during playback | Chrome total median 88% of one core (emotion model + playback + recognition); speech service median 3%, max 15%; speech service memory up to 199 MB |
| Mic permission granted to the extension origin (set through DevTools, standing in for the user's "Allow" in the panel) | the offscreen document sees `granted` |
| Agent microphone + customer tab, both inside the extension | **works** (Chrome for Testing 159, hands-off run, laptop speakers, no headset). Without a stored grant, a mic request from the side panel is refused in 70-106 ms with no prompt; from an extension page in a normal tab Chrome shows the prompt. With the Allow stored for the extension origin (what a click on Allow saves), the offscreen document opened the built-in mic next to tab capture, both on-device recognizers ran, the customer clip was transcribed as before, the agent clip (played by another app through the speakers) was transcribed accurately, and no customer audio leaked into the agent transcript during the 31 s customer clip (echo cancellation on). One spurious agent line ("I love it") came in the 10 s after the clip ended. Emotion: 37 windows, 0 skipped. Real click, rerun: the user clicked Allow on the prompt from an extension page in a tab; after a browser restart the grant was still there (side panel reported `granted`), and the full two-channel run gave the same result with no spurious line (agent 6 accurate lines, customer 7, no echo, 37 windows, 0 skipped). Notes: under puppeteer, branded Chrome refuses the extension origin's mic even with a stored grant; Chrome for Testing with `--load-extension` behaves normally. `SpeechRecognition.install()` never finished in Chrome for Testing, so the packs were copied from a branded-Chrome profile. The default input was a headset, so the test picked the built-in mic by label |
