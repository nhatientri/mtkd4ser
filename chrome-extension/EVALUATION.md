# Extension evaluation protocol (Phase 4)

Written 2026-12-02, before any Phase 4 run. Tuning (gate, smoothing, window, threshold) happens only on dev replays. The test replay runs once, after those choices are frozen.

## 1. Acceptance check: a real toolbar click (manual, comes first)

Automated runs can't do this step. A DevTools-triggered action doesn't grant `activeTab`, so the harness uses a Chrome testing switch instead. Use a **clean Chrome profile** (or Incognito with the extension allowed), with the extension loaded unpacked.

| # | Step | Pass if |
|---|---|---|
| 1 | Open a tab playing English or French speech (any video site). Click the **Speech Emotion** toolbar button. | The side panel opens beside the page. |
| 2 | Click **Start analysis**. | The status says "Listening to tab". The video keeps playing with sound. A label appears after about 6 s. The badge shows the emotion. |
| 3 | Switch to another tab, then come back. | Capture stayed on the original tab, and the timeline kept filling. |
| 4 | Click **Stop analysis**, then **CSV** and **SRT**. | Both files download and contain the session's windows and cues. |
| 5 | Start again, then close the captured tab. | The panel says the tab stopped sharing audio. The timeline from that run can still be exported. |
| 6 | Set **Model runs** to Local Python server without the server running, then Start. | A clear "Start the local model server" message. |

Record the Chrome version and the result of each step in `changes/CHANGE17.md`.

**Automated with a real gesture** (macOS): `node tools/replay/acceptance.mjs --track <dir>`.
- It sends the extension's shortcut (Option+Shift+E) as an OS-level keystroke through System Events. Chrome treats that exactly like the user pressing it, and it grants activeTab the same way a toolbar click does.
- No Chrome testing switches are used.
- It needs Accessibility permission for the app running it, and it refuses to type unless the test Chrome is frontmost.
- What it doesn't cover: a mouse click on the toolbar icon itself, which goes through the same `action.onClicked` path.

**Result, 2026-12-02 (Chrome 158, M1): 8/8 checks passed** after one fix.
- The first run found that a real gesture **opened the panel but didn't grant activeTab**, so Start failed with "Click the toolbar button…", which just sends the user round in a loop.
- Cause: `sidePanel.setPanelBehavior({openPanelOnActionClick: true})`. When Chrome opens the panel itself, the click doesn't grant activeTab.
- Fix: handle `chrome.action.onClicked`, which carries the grant, and call `chrome.sidePanel.open` there.
- The earlier automated runs had hidden this, because they used `--allowlisted-extension-id`.

## 2. Replay harness

```bash
# 1. Build a labelled track and the offline predictions for the same clips (repo root)
python chrome-extension/tools/replay/build_track.py --split dev --per-class 5 --out /tmp/replay_dev
#    or your own labelled clips:  --clips my_clips.csv   (path,label,language[,start,end])
# 2. Play it through real tab capture. AUDIO PLAYS OUT LOUD: muted or headless Chrome captures silence.
cd chrome-extension && npm install --no-save puppeteer-core && node tools/replay/replay.mjs --track /tmp/replay_dev
# 3. Score
python chrome-extension/tools/replay/score.py --track /tmp/replay_dev
```

**Track layout:** each clip is its own segment with 4 s of silence after it. Synthetic music-like segments (chords plus a beat) are spread through the track. Every dev or test track uses the same checkpoint (`--model`, default `cv_f1_MTKD.pth`) and the same calibration file.

## 3. Metrics and scoring rules (`score.py`)

- **Window assignment:** each window belongs to the segment it overlaps most, in track time (session time − offset).
- **Clip prediction:**
  - Replay: argmax of the mean calibrated probabilities of that clip's windows.
  - Offline: argmax of the same checkpoint on the same clip, cropped to ≤ 6 s (`build_track.py`).
- **Parity:**
  - `replay_offline_agreement`: share of clips where replay and offline predict the same class. **This is the primary parity metric.**
  - `UR_gap_pp`: offline UR minus replay UR, over the same clips. The design target is |gap| ≤ 2 pp.
- **Coverage**, always reported with accuracy:
  - share of speech windows the panel labelled (the rest are "Uncertain", a pending switch, or skipped);
  - `displayed_accuracy`, measured on the labelled windows.
- **False speech:** share of windows lying entirely inside music or silence that were sent to the model.
- **Label delay:** time from a clip's start until the panel first shows its true label (median and p90), plus clips where it never does.
- **Skipped windows:** windows dropped because the model was still busy.

**Statistical power.** UR over n clips has a standard error of roughly √(0.25/n): about ±8 pp at n = 40 and ±4.5 pp at n = 120. So **a 2 pp UR gap can't be resolved with these tracks**.
- That's why parity is judged mainly on paired agreement, where every disagreement is a real pipeline difference.
- A UR gap is only treated as real when it exceeds about 2 SE.
- The final test run should use `--per-class 15` (120 clips, about 20 minutes of audio).

## 4. Predictions (written before the first dev replay)

| Metric | Prediction | Why |
|---|---|---|
| Replay–offline agreement | ≥ 85% | The ONNX model matches PyTorch to ~1e-7, but replay windows differ from offline crops. They are cut at different points, and a 6 s window with a 2 s hop can span a clip, the 4 s gap and the start of the next clip. The gate trims to the first-to-last speech run, so such a window includes both clips. |
| UR gap | within ±2 SE of 0 (≈ ±16 pp at n = 40) | Follows from the agreement prediction. |
| Coverage | 60–80% | 80% per window by calibration, minus pending switches, which show "Uncertain". |
| False speech, silence | ≈ 0% | The energy gate needs ≥ 1 s of speech-level sound. |
| False speech, synthetic music | ≥ 50% | The gate is energy-only and passes steady music. A high value supports adding a learned VAD (Phase 5). |
| Label delay | median 4–8 s | 6 s window, 2-window hysteresis, ~1.2 s inference. |
| Skipped windows | ≈ 0 on an M1 | 1.2 s per window against a 2 s hop. |

**Decisions this informs:**
- **Learned VAD:** add it if false speech on music is above 30%.
- **Smoothing:** revisit it if the median label delay is above 8 s or coverage is below 60%.
- **Faster inference or a longer hop:** needed if skipped windows are above 5% on target machines.
- **Pipeline bug:** investigate if agreement is below 80%.

## 5. Real web clips

- A hand-labelled CSV (`path,label,language,start,end`) of short EN/FR segments from real videos, run through the same harness with `--clips`.
- Report the same metrics, plus the abstain rate.
- These labels are subjective. Record who labelled them, and use two labellers if possible.

## 6. Results

### Dev replay 1 (2026-12-02)

**Setup:**
- Chrome 158, Apple M1, in-browser backend (WASM ×1), `cv_f1_MTKD.pth` calibrated.
- 40 dev clips (5 per class per language), 4 × 8 s synthetic music segments, 4 s gaps.
- 407 s of audio, 206 windows, 0 panel errors.

| Metric | Predicted | Measured | Verdict |
|---|---|---|---|
| Replay–offline agreement | ≥ 85% | 82.5% (33/40) | Missed; above the 80% bug threshold |
| UR offline → replay (same 40 clips) | gap within ±16 pp | 77.5 → 62.5 (gap 15.0 pp; EN 75.0, FR 50.0) | Inside the noise band, at its edge |
| Coverage / displayed accuracy | 60–80% / – | 49% / 79% | Coverage missed |
| False speech on music | ≥ 50% | 100% (4/4 windows) | As predicted (small n) |
| False speech on silence | ≈ 0% | not measurable | Harness flaw: a 4 s gap can't contain a 6 s window |
| Label delay | median 4–8 s | median 4.8 s, p90 6.8 s; 18/40 clips never showed their true label | Median OK; too many clips never shown |
| Skipped windows | ≈ 0 | 0 | As predicted |

**Diagnosis of the agreement miss** (window-level, against the offline prediction for the same clip):

| Window content | n | Top-1 agreement | Median max \|Δp\| |
|---|---|---|---|
| The **whole** clip and nothing else | 26 | 92% | 0.071 |
| **Part** of one clip | 110 | 72% | 0.121 |
| Spanning two segments (clip-level) | 26 clips | 8/26 | – |

- **The capture → resample → gate → ONNX path is sound.** The residual on whole-clip windows comes from Chrome's playback and resampling and the ±0.25 s trim padding.
- **The loss is the sliding window itself.** Most windows see a fragment of an utterance, or two utterances, while the model was trained and evaluated on whole utterances.

**Decisions under §4:**
- **False speech on music above 30%:** a learned VAD is warranted.
- **Coverage below 60%:** revisit smoothing and abstain for short utterances.
- **Agreement above 80%:** no pipeline bug.

**Most promising next change**, not yet tested: segment the stream into **utterances** using the speech gate (speech runs split at pauses), and run the model once per utterance instead of on fixed overlapping windows. This matches the training condition. The 92% vs 72% split above is the evidence for it.

**Harness fixes after this run:** music segments are now 16 s, each followed by 10 s of silence, so false speech can be measured for both.

### Dev replay 2 (2026-12-18): Silero VAD vs energy fallback (CHANGE18)

**Setup:**
- Chrome 159, Apple M1, in-browser backend (WASM ×1), `cv_f1_MTKD.pth` calibrated.
- A new dev track (`--per-class 5`, seed 0): 40 clips, 4 × 16 s music segments each followed by 10 s of silence, 463 s in all. Offline UR on these clips is 77.5% (31/40), the same as dev replay 1.
- Two runs on the same track, back to back, 234 windows each, 0 panel errors, 0 skipped windows.
  - **Silero:** the extension as it is (`vad.mode = "silero"`).
  - **Energy fallback:** the same extension without `vendor/silero_vad.onnx`, so the gate falls back to `vad.js` (`vad.mode = "energy-fallback"`).

| Metric | Silero | Energy fallback |
|---|---|---|
| False speech, music (windows fully inside music) | **0% (0/20)** | 100% (20/20) |
| False speech, silence | 0% (0/8) | 0% (0/8) |
| Clips with no window sent to the model | 2 | 0 |
| Replay–offline agreement | 78.9% (30/38) | 85.0% (34/40) |
| UR replay (offline on the same clips) | 65.0% (76.3%); EN 76.7, FR 55.0 | 70.0% (77.5%); EN 80.0, FR 60.0 |
| Coverage / displayed accuracy | 64% / 70% | 58% / 74% |
| Label delay median / p90; clips never shown | 4.6 s / 6.5 s; 15 | 4.6 s / 6.9 s; 17 |

**Reading:**
- **Music rejection holds in real tab capture.** This confirms the offline benchmark (`benchmarks/results_asr_in_browser.md`, 0/79).
- **The speech differences are within noise.** On the 38 clips both runs labelled, energy agrees with offline on 34 and Silero on 30. The discordant clips split 3 against Silero and 1 against energy (exact McNemar p ≈ 0.63). The UR gap (5 pp) is under 1 SE at n = 40. Most of these differences come from Silero trimming a different speech span, which changes what the model sees.
- **Possible risk, too few clips to tell: quiet sad speech.** Both clips that Silero passed no window from are soft English sadness clips (ids 3 and 38, 3.8 s and 2.8 s). On those windows, Silero finds 0.70 s and 0.96 s of speech, under `minWindowSpeechS = 1.0`; the energy gate finds 3.8 s and 2.9 s. Lowering `speechThreshold` from 0.5 to 0.35 does not change this (0.74 s and 0.96 s). A lower `minWindowSpeechS` would let both through, and music would still be rejected (Silero finds 0 s of speech in it). Not changed: check on more sad clips first (`--per-class 15`).
- **Silero cost**, timed in an extension page of Chrome 159 on the same ORT WASM build (39 windows of 6 s): model load 317 ms; per window median 41 ms, p90 53 ms, max 138 ms. The energy gate takes under 2 ms. Silero runs on the offscreen main thread, but at about 2% of the 2 s hop it caused no skipped windows.

### Silero VAD feasibility check on every dev clip (2026-12-18, gate only, no playback)

A check of how Silero performs as it is, not a tuning run. Both gates ran in an extension page of Chrome 159 on the same ORT WASM build, over a track of all 345 dev clips (2.5–8 s, 261 EN, 84 FR) plus 4 music segments. They used the extension's own 6 s window / 2 s hop grid, 1,521 windows in all. A clip **reaches the model** if any window overlapping it by ≥ 1 s passes the gate (`score.py`'s rule).

| | Silero | Energy gate |
|---|---|---|
| Music windows passed | **0/20** | 20/20 |
| Clips that never reach the model | 8/345 (2.3%) | 0/345 |
| … English sadness | **7/55 (12.7%)** | 0/55 |
| … every other EN class | 1/206 (happiness) | 0/206 |
| … French (all classes) | 0/84 | 0/84 |
| Speech windows passed | 85% | 97% |
| Time per 6 s window | median 40 ms, p90 43 ms, max 90 ms | < 2 ms |

**Reading:**
- **Silero is practical here.** It removes music false positives completely, costs about 2% of the hop, and loses no French clip.
- **It has one measurable cost: short, quiet English sad speech.** 7 of 55 English sadness clips never reach the model, against 1 of 206 in the other English classes (Fisher exact p < 0.001), so the dev-replay misses were not chance. All 8 missed clips are short (2.6–3.8 s). Silero finds 0.70–0.99 s of speech in their best window, just under `minWindowSpeechS = 1.0`; the energy gate finds the whole clip.
- **What would change this, not tried:** a lower Silero-only `minWindowSpeechS` (about 0.7 s) would let all 8 through, while music stays at 0 s of detected speech. Its effect on noise and silence is untested, so this is left as an option, not a change.
