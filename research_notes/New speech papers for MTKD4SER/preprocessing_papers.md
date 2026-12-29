# Preprocessing, augmentation, pitch, fillers and enhancement papers: what they offer MTKD4SER

Read 2026-12-29. Five of the six papers were read in full from the local PDFs; key tables were checked against page images. RepMAP could not be read. "Inference" marks my own reasoning. "Not stated" means the paper is silent. Numbered items follow the shared brief (1 identity, 2 check of the user's note, 3 method, 4 evidence, 5 use here, 6 hypothesis, 7 verdict).

**Ranking for this project**

| Rank | Item | Verdict |
|---|---|---|
| 1 | Lower the Silero-only `minWindowSpeechS` (not from a paper; prompted by the ClusterVAD question) | TEST NOW: small pilot done here, needs the project's dev audio to finish |
| 2 | Per-condition feature normalisation (side finding of 2612.01053) | TEST NOW: CPU-cheap on cached Whisper features |
| 3 | Mild environmental-noise augmentation (evidence from other papers, not from the six) | WORTH TRYING LATER, after measuring the degradation first |
| 4 | 2612.03742 NVV augmentation | CITE ONLY |
| 5 | 2611.33059 ClusterVAD | CITE ONLY |
| 6 | 2611.34256 UMAI | CITE ONLY / not relevant |
| 7 | 2611.31267 ToneMamba | NOT RELEVANT |
| – | 2612.20486 RepMAP | NOT READ, no verdict on content |

## ClusterVAD (2611.33059): can it replace or fix the extension's speech gate?

### Takeaway
No. It beats Silero on most of the paper's meeting, interview, dysarthric and noisy benchmarks, but its cheapest version needs about 1.1 s of one CPU thread per 6 s window, against a measured 41 ms for Silero. The paper tests neither music nor quiet emotional speech. The project's failure comes from a minimum-speech rule, and a one-constant change addresses it.

### Cited Findings
**1. Identity.** "ClusterVAD: Threshold-Free Unsupervised Voice Activity Detection with Pre-Trained Neural Representations", Karl El Hajal and Mathew Magimai.-Doss (Idiap / EPFL), v1, 24 Nov 2026. Venue not stated. "Code will be released upon publication" (§1) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)

**2. Check of the user's note**
- *"Domain-agnostic"*: mostly supported. One configuration was applied unchanged to meetings, far-field, noisy, Mandarin and dysarthric speech (§5). The limits: only English and Mandarin were tested, and "its performance on other languages remains to be evaluated" (Limitations). French is untested — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- *"Threshold-free"*: true with a caveat. A two-state HMM is fitted to each recording. The authors say this "is less reliable on short inputs, where little audio is available for the fit", and falls behind the tuned threshold for some encoders (Limitations, §4.2). To match turn-level references, one duration parameter τ′ is still tuned (§3.3) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- *"Clustering SSL embeddings"*: correct (§2.1).
- *"Useful for stripping non-speech frames before pooling in a 6 s sliding window"*: **not in the paper**. It has no emotion experiment, no pooling experiment and no streaming experiment — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)

**3. Method**
- Fit once on 1,000 LJSpeech utterances (1.8 h, one English reader): take frames from one frozen SSL layer, PCA-whiten to d = 128, k-means with K = 100.
- Label clusters speech/non-speech by mean "sonority" (gammatone envelopes driving 5 Hz oscillators), split by 1-D 2-means.
- At inference: softmax over cosine similarities at T = 0.1, then sum the posteriors of the speech clusters. For OLIVE-J this gave 92 speech and 8 non-speech clusters.
- Decision: a tuned threshold, or a per-recording Gaussian HMM (10 Baum–Welch iterations + Viterbi). Audio is processed in 5 s windows with a 2.5 s hop (§2, §3.1, Fig. 2) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- Encoders and layers: OLIVE-J Base layer 4, data2vec 2.0 Base layer 0 (convolutional front end only), HuBERT Large layer 10 (§3.1, Table 3). HuBERT Base's best layer gives 12.1 DetER on AMI dev, against 8.3 for OLIVE-J — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)

**4. Evidence**

DetER in %, lower is better, ± is the paper's 95% bootstrap CI over files (Table 2, checked on the page image) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059):

| Benchmark | Silero | OLIVE-J tuned | data2vec 2.0 threshold-free | HuBERT-L threshold-free |
|---|---|---|---|---|
| AMI pause-level | 10.8±1.1 | 8.1±0.8 | 8.7±1.0 | 9.5±1.2 |
| AMI turn-level | 7.9±1.9 | 7.5±1.8 | 8.5±2.2 | 8.4±2.3 |
| Buckeye | 11.2±1.5 | 7.4±1.3 | 7.6±1.6 | 8.7±1.5 |
| Torgo (dysarthric) | 17.3±1.8 | 14.2±1.4 | 22.3±1.8 | 15.7±2.5 |
| DIHARD III | 11.7±1.3 | 8.6±0.8 | 10.2±1.0 | 10.5±2.0 |
| VoxConverse (web video) | 5.7±0.5 | 5.3±0.5 | 6.2±0.6 | 5.3±0.5 |
| AMI + MUSAN noise | 16.6±1.7 | 15.1±1.7 | 17.7±1.8 | 15.8±1.7 |
| LibriVAD | 10.9±0.2 | 8.8±0.3 | 10.5±0.2 | 7.3±0.1 |

- On VoxConverse, the benchmark closest to tab audio, the differences from Silero lie within the intervals. The cheapest variant (data2vec layer 0) is worse than Silero on Torgo, whose utterances are short — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- Cost on **one CPU thread** (Table 12): RTF 0.19 for data2vec layer 0 (8.1M parameters), 0.27 for OLIVE-J (36.5M), 0.56 for HuBERT-L (139.1M). Peak RAM was 3.5–4.4 GB on 30 minutes of audio. The CPU model is not stated — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- A 2 s inference window is slightly worse than 5 s: 9.1 vs 8.3 for OLIVE-J, 10.4 vs 9.3 for HuBERT-L (Table 5) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- **Music:** there is no music-only test. MUSAN is described only as "noise" added to speech, and the word "music" does not appear in the running text. **Quiet speech:** no loudness-stratified result — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)
- Codebook seeds were checked (3 subsets × 3 seeds: 8.5 ± 0.4). Encoder and layer were chosen on AMI dev, so AMI is slightly favoured (Table 8, A.1) — [arXiv:2611.33059](https://arxiv.org/abs/2611.33059)

**Project facts for the comparison**
- Silero costs a median of 41 ms per 6 s window in the browser and passed 0/20 music windows; the energy gate passed 20/20 — [EVALUATION.md](../../chrome-extension/EVALUATION.md)
- 7/55 English sadness clips, 1/206 other English clips and 0/84 French clips never reach the model. All 8 misses have 0.70–0.99 s of detected speech in their best window, just under `minWindowSpeechS = 1.0` — [EVALUATION.md](../../chrome-extension/EVALUATION.md)
- Lowering `speechThreshold` to 0.35 did not help on the two clips where it was tried — [EVALUATION.md](../../chrome-extension/EVALUATION.md)
- The project had recorded the effect of a lower minimum on noise as untested — [EVALUATION.md](../../chrome-extension/EVALUATION.md)

**Pilot run for this note (CPU, no project file changed)**
- *Setup:* the pinned Silero v6.3 ONNX (SHA-256 matches CHANGE18) with the repo's own `spanFromFrames` from [vad.js](../../chrome-extension/vad.js), on 800 five-second clips (folds 1–2, all 50 classes) of [ESC-50](https://github.com/karolpiczak/ESC-50). ESC-50 has environmental and human non-speech sounds and no music class.

| `minWindowSpeechS` | Non-speech clips passed | of which human sounds (laugh, cough, sneeze, cry, breath, snore; n = 96) |
|---|---|---|
| 1.0 (today) | 1/800 (0.1%) | 1 |
| 0.8 | 3/800 | 2 |
| 0.7 | 5/800 (0.6%) | 3 |
| 0.65 | 6/800 (0.75%, Wilson 95% CI 0.3–1.6%) | 4 |
| 0.5 | 13/800 (1.6%) | 6 |
| Energy gate, today's settings | 685/800 | – |

### Inferences
**5. Use here**
- *Compute:* RTF 0.19 × 6 s ≈ 1.1 s per window for the cheapest variant, about 28 times Silero. The two were timed on different machines and runtimes, so treat this as an order of magnitude. Added to the ~1.2 s emotion model, it would exceed the 2 s hop.
- *Sharing the student's own features* would remove most of that cost, but only after the encoder has run, so it could mask frames and not save the model call. The paper leaves distilled encoders to future work.
- *Music:* the codebook is fitted on read speech only, so where music frames land is unknown. It would have to be measured before trusting it over a gate that already passes 0/20.
- *Stripping pauses may hurt.* The gate currently trims only the ends and keeps inner pauses. One study found that adding the proportion of silence as a feature raised arousal CCC on IEMOCAP from 0.476 to 0.561 ([arXiv:2003.01277](https://arxiv.org/abs/2003.01277), Table 2; an LSTM on hand-crafted features, one configuration). Pauses can carry affect, so removing them before pooling is not a free win.

**6. Hypothesis (simple alternative, not ClusterVAD)**
- *Change:* set `minWindowSpeechS: 0.65` in `SILERO_VAD_DEFAULTS` only. The energy fallback keeps 1.0, because it passes most noise already.
- *Mechanism:* the misses are clips with 0.70–0.99 s of detected speech, blocked by the duration rule and not by the detector.
- *Prediction:* missed English sadness clips fall from 7/55 to 0/55, music stays 0/20, and non-speech passes stay under 2%. The first part is close to certain by construction, because the 8 misses are known to exceed 0.70 s.
- *The real risk:* more windows holding only a fragment of a clip. Replay agreement was already 72% on partial windows against 92% on whole-clip windows ([EVALUATION.md](../../chrome-extension/EVALUATION.md)). With a 2 s hop, about 15% of clip edges would add one extra window holding 0.7–1.0 s of speech (0.3 s / 2 s).
- *Disproved if:* top-1 agreement with the offline label on the newly admitted windows is below about 50%, or most of them end up "Uncertain".
- *Detectability:* the coverage part, yes (Fisher p < 0.001 already for the current gap). The accuracy part is only descriptive, with few new windows.
- *Effort:* one constant, one Node test, one gate-only pass over the 345 dev clips, one replay. No GPU.

**7. Verdict: CITE ONLY** for ClusterVAD: too slow for the browser, no code yet, and silent on music and quiet speech. The threshold change is **TEST NOW**.

### Gaps
- The pilot covers noise only. The dev clips are not in this environment, so the speech side relies on the project's recorded numbers.
- 0.65 s was chosen after seeing the 8 missed clips. Check it on other folds' sad clips.
- Vocal music is untested in both the project and the paper.

## Targeted augmentation for nonverbal vocalizations (2612.03742): does it help minority classes or 336 French clips?

### Takeaway
It is a challenge system for tagging 16 sound events in transcripts, not emotion recognition. Its large augmentation gain (+15.5 points) comes from adding thousands of synthetic or inserted event clips per class. Its last step was tuned on the official test set, and nothing isolates the individual augmentations.

### Cited Findings
**1. Identity.** "Targeted Data Augmentation and Class-Aware Training for Bilingual Nonverbal Vocalization Recognition", Yun Chen, Taihui Wang, Ziyu Zhang, Jinzheng Zhao, Arshdeep Singh, Rilin Chen, Philip J. B. Jackson, Mark D. Plumbley (Tencent, King's College London, Surrey), v1, 2 Dec 2026. The PDF describes Track 1 of the ISCSLP 2026 NVVSpeech Challenge and never mentions IEEE SLT — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)

**2. Check of the user's note**
- *"IEEE SLT 2026"*: not supported by the PDF — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- *"Minority emotion classes"*: **wrong task**. The classes are events such as cough, burp, yawn and snore. Emotion is not evaluated — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- *"Class imbalance across bilingual datasets"*: correct for Chinese and English event tags. The training stream has 208,704 utterances, 67.26% Chinese (§3.1) — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)

**3. Method** — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- Base: Qwen3-ASR-1.7B with LoRA (rank 8, α 16), 2 epochs, learning rate 1e-4, eight H20 GPUs.
- Generative branch: ElevenLabs and MiniMax speech from tagged transcripts, then Chatterbox voice conversion for speaker variety.
- Insertion branch: find a gap that two forced aligners agree on, match duration and loudness of an isolated event, insert it with fades, and insert the tag in the transcript.
- Sampling: cap frequent classes, oversample rare ones with **at most ten repeats per recording**, and add clean negatives.
- Loss: token cross-entropy with weights per language and class on tag tokens. The weight values are not stated.
- Decoding: add a bias per language and class to tag logits.

**4. Evidence**

Bilingual official score (Table 3, checked on the page image) — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742):

| System | Score | Evaluated on |
|---|---|---|
| Official baseline | 33.32 | full test |
| Vanilla fine-tuning | 40.37 | **half of the validation set** |
| Class-aware training | 46.93 | full test |
| + augmentation | 62.43 | full test |
| + decoding calibration | 65.16 | full test |

- The calibration biases and tag weights were "selected … using official test-set evaluation feedback" (§2.4, §3.1). The +2.73 from calibration is therefore test-set tuning — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- The gain of class-aware training over plain fine-tuning cannot be read from the table, because the two rows use different data — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- Table 4: 839–7,616 utterances were added per class and language. F1 rose in 15 of 16 language–class pairs, from +10.10 to +60.74 points; English "hiss" fell by 4.98 — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- The authors leave "controlled evaluation of individual augmentation components" to future work (§4) — [arXiv:2612.03742](https://arxiv.org/abs/2612.03742)
- Seeds, variance and speaker independence: not stated.

**What the project already tried** — [notes.md](../../autoresearch/notes.md)

| Idea in the paper | Status here |
|---|---|
| Oversample the scarce language | Tried (B004/B005, one seed): FR dropped to 0.615; −2.1 points on the mean for MTKD |
| Logit bias from the class prior | Tried: half prior −0.19, full prior −0.69. Discarded |
| Cap on repeats per clip | Not tried on its own |
| Per-class loss weights | Not tried; the class mix is only mildly uneven (18–32%) |
| Synthetic speech, voice conversion, event insertion | Not tried |

### Inferences
**5. Use here**
- *Class weighting* targets a problem the project barely has. The scarcity is in French speakers (8 in training), not in classes.
- *Event insertion* does not transfer. It works because the inserted sound **is** the label. Adding a laugh or cry to an emotion clip changes the perceived emotion (see the Jaiswal study below), so the label would become unreliable.
- *Voice conversion of CaFE clips* is the only part aimed at the French bottleneck. The paper gives no separate gain for it, and conversion may flatten the emotion. The project's prior is poor: real labelled French Oréau clips lowered French by 4.48 points (brief), so synthetic ones are unlikely to do better.
- *Emotional TTS* would need outside paid services.

**6. Hypothesis:** none proposed. A voice-conversion test would need a GPU, a listening check of label preservation, and an effect larger than the roughly ±7-point French intervals the project reports for 3 folds.

**7. Verdict: CITE ONLY.** Different task, a 1.7B model, hundreds of thousands of clips, and a test-tuned final step.

### Gaps
- Tag weights and biases are not published in the paper.

## ToneMamba (2611.31267): does it separate lexical pitch from emotional prosody?

### Takeaway
No. The paper classifies Mandarin lexical tones and never mentions emotion. English and French have no lexical tone, so the problem it solves does not arise in this project.

### Cited Findings
**1. Identity.** "ToneMamba: Learning Contextualized Tonal Contours with Boundary-Reset State Space Models", Po-Yu Chiu and Yi-Fen Liu (Feng Chia University), v2, 27 Nov 2026. Venue not stated. Code: github.com/fcu-slp/ToneMamba (link given in the paper, not opened) — [arXiv:2611.31267](https://arxiv.org/abs/2611.31267)

**2. Check of the user's note**
- *"Models F0 trajectories with explicit state resets at syllable/word/IPU boundaries"*: correct (§2.2) — [arXiv:2611.31267](https://arxiv.org/abs/2611.31267)
- *"To prevent lexical pitch contours from masking emotional prosody"*: **not in the paper**. The stated goal is tone recognition when context and duration reshape F0; the output is five tone classes (§1, §3.1) — [arXiv:2611.31267](https://arxiv.org/abs/2611.31267)

**3. Method.** Normalised log-F0 frames with a voiced/unvoiced embedding go through bidirectional Mamba-2 layers whose hidden state is zeroed at each boundary. Three levels are fused with fixed weights: 0.090 IPU, 0.245 word, 0.665 syllable. Hard Gumbel-softmax picks the frames for each syllable, and a sigmoid gate adds syllable, final and vowel durations (§2) — [arXiv:2611.31267](https://arxiv.org/abs/2611.31267)

**4. Evidence** (Table 1, checked on the page image) — [arXiv:2611.31267](https://arxiv.org/abs/2611.31267)
- Read speech: 97.9% vs 97.0% for ToneNet. Conversational speech: 74.8% vs 58.9%. Parameters: 5.4M vs 6.9M.
- Resets without the duration gate reach 67.0% on conversational speech; the gate adds 7.8 points.
- Seeds, variance, speaker independence and test-set size: not stated.

### Inferences
**5. Use here.** It needs syllable and word alignments, which means a recogniser and an aligner in the browser. The project also has direct evidence that better pretrained representations matter more: Whisper-medium features beat a wav2vec2 last layer by 14.6 points in English (brief).

**6. Hypothesis:** none. A plain test of whether F0 and duration statistics add anything to frozen Whisper features would be a separate idea that this paper does not support.

**7. Verdict: NOT RELEVANT.** It addresses lexical tone, which neither project language has.

### Gaps
- None that matter for the project.

## Filler papers (2611.34256 UMAI and 2612.01053): do filled pauses help emotion recognition?

### Takeaway
Neither paper measures hesitation, cognitive load or emotion. The project's model reads audio, so it already "keeps" fillers. The deepfake paper does contain one transferable idea: normalising each recording condition with its own statistics.

### Cited Findings
**1. Identity**
- "UMAI: UM Aware Inference with a Frozen Qwen3-ASR", Gyeongmin Kim (Hanyang University), v2, 27 Nov 2026. Venue not stated — [arXiv:2611.34256](https://arxiv.org/abs/2611.34256)
- "Do Fillers Reveal Generator Fingerprints? Shared Traces, Condition Shift and Transfer in Speech Deepfake Attribution", Tarini Sai Padmanabhuni, Sanjith Kumar, Ayush Sahu (DetectifAi), v1, 1 Dec 2026. Venue not stated — [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)

**2. Check of the user's note**
- *"Highlight the value of preserving filled pauses"*: partly right for UMAI, which cites clinical assessment, text-to-speech data and disfluency analysis as uses of verbatim transcripts (§1) — [arXiv:2611.34256](https://arxiv.org/abs/2611.34256)
- *"That carry hesitation, cognitive load and affective cues"*: **in neither paper**. A text search for emotion, affect, hesitation and cognitive terms found no use of them in this sense in either — [arXiv:2611.34256](https://arxiv.org/abs/2611.34256), [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)
- The second paper asks which speech generator made a clip. It concludes that fillers are "poor material from which to learn" a fingerprint for ordinary speech (§IX), which is close to the opposite of the note's spirit — [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)

**3. Method**
- *UMAI:* read all 28 decoder layers at each gap between output words, fit a linear discriminant classifier per layer with closed-form shrinkage, stack them with audio features in a second one using out-of-fold scores, calibrate with isotonic regression, and insert [uh]/[um] when P > 0.75 (§3) — [arXiv:2611.34256](https://arxiv.org/abs/2611.34256)
- *Fillers paper:* ridge probes on frozen features, trained on fillers, words or sentence crops and tested on sentences, with 5 speaker-disjoint folds. The fix, "real-reference normalisation", centres and scales each condition with the statistics of genuine clips of that condition from training speakers (§VI-B) — [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)

**4. Evidence**
- *UMAI:* filler F1 on AMI eval rises from 12.2 to 82.6. On Nyra it rises from 37.2 to 96.5, but the threshold was chosen on Nyra. Processing time +14% on a GPU. AMI eval speakers are disjoint from the fitting data (Table 2, §4.2, §5.3) — [arXiv:2611.34256](https://arxiv.org/abs/2611.34256)
- *Fillers paper:* training on fillers instead of words costs 13–27 and 16–27 accuracy points on sentences in the two text-to-speech families. For vocoders, normalisation makes four of five features equivalent within ±5 points, for example WavLM-L −5.1 → 0.0. For text-to-speech it only partly helps, and in one cell it hurts (−11.6 → −13.0) (§V-B, §VI-B) — [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)
- The statistics are careful: matched training sets, 20 repetitions, and intervals that include training variance (§IV) — [arXiv:2612.01053](https://arxiv.org/abs/2612.01053)

**Outside evidence on fillers and emotion.** Search results for Tian et al. (2015) say that disfluency and nonverbal features are weaker alone than acoustic or lexical ones on IEMOCAP but improve results when added, and that about 47% of utterances contain one — [Tian et al. 2015](https://www.cstr.ed.ac.uk/downloads/publications/2015/tian_recognizing_emotions_in_dialogues_with_disfluencies_and_non_verbal_vocalisations.pdf) (**search summary only; the host is blocked here**).

### Inferences
**5. Use here**
- Fillers reach the student in the waveform. Nothing in the pipeline removes them, unless Silero trims one at the very edge of a clip. CaFE is acted from fixed sentences, so French should have almost none.
- A 1.7B recogniser cannot run beside the student in the browser.
- UMAI's closed-form shrinkage classifier is a reasonable small-data head for 336 French clips, but the current head is already a strongly regularised logistic regression, so I expect little.

**6. Hypothesis (from the normalisation finding)**
- *Observation:* one shared Whisper head trails per-language heads by 3.61 points [−6.64, −0.75], almost all in French (75.62 → 68.54) — [shared_whisper_report.txt](../../autoresearch/reports/shared_whisper_report.txt). The shared head fits one `StandardScaler` over both languages — [shared_whisper.py](../../autoresearch/studies/shared_whisper.py).
- *Change:* standardise the frozen features **per language** with training-speaker statistics, then fit the same single head.
- *Mechanism:* English supplies about 92% of training clips, so the pooled mean and scale are English. French clips arrive shifted, and the shared weights read that shift as emotion.
- *Prediction:* recovers 1.5–3 of the 3.61 points, nearly all in French. The basis is analogous only: a different task, where the correction worked for one family of three.
- *Disproved if:* the gain over the pooled head is ≤ 0.5 points on the mean, or the French gain is ≤ 0.
- *Detectable?* Borderline. Equal-loss weighting gave +1.12 [−0.44, +2.85] in the same setup, so a 1.5-point gain may not exclude zero and a 3-point gain should.
- *Limits:* it needs the language at inference, like the per-language heads do. It matters mainly if the student is to be shared across languages, or as a cheaper alternative to two heads.
- *Effort:* a few lines in a copy of `shared_whisper.py`, CPU only, if the cached features are available. It can be rehearsed on public CaFE + CREMA-D.

**7. Verdicts.** UMAI: **CITE ONLY** (at most), because it recovers transcript tokens and the project classifies audio. Fillers paper: **CITE ONLY** for its topic; its per-condition normalisation is **TEST NOW** as the cheap study above.

### Gaps
- I did not find a controlled study of filler removal with a modern SSL emotion model.
- I found no per-language standardisation in the project's notes or study scripts by text search. Confirm before running.

## RepMAP (2612.20486): does representation-space enhancement help noisy emotion recognition?

### Takeaway
The paper could not be read, so nothing about its method or results is confirmed. Separate evidence suggests that putting a speech enhancer in front of an emotion model is not a safe way to gain robustness.

### Cited Findings
- **1. Identity.** Only the title and number supplied by the user are known: "RepMAP: Representation-Space MAP Training for ASR-Oriented Speech Enhancement" — [arXiv:2612.20486](https://arxiv.org/abs/2612.20486) (**not accessed**). Two web searches returned no page for it.
- **2. The user's claim** ("training in representation space improves robustness under noisy audio"): **unverified**. The title says the target is ASR, not emotion.
- **Possible predecessor.** Search results list "Speech Enhancement with MAP-based Training for Robust ASR" (Li, Chao, Su, Tsao, ICASSP 2025) — [researchr](https://researchr.org/publication/LiCS025/bibtex). A later paper is summarised as describing that method as adding an L1/L2 term between the enhanced speech and a noise-reduced mixture, which avoids over-suppression — [arXiv:2609.11092](https://arxiv.org/abs/2609.11092) (search summary only). Whether RepMAP builds on it is a guess from the title.
- **Enhancement before emotion recognition, study 1.** On IEMOCAP at 0 dB with human noise, two denoisers scored 52.21% and 51.61% UAR, below the 53.22% of the noisy mel-spectrogram they were meant to improve. Under traffic noise they were slightly above it (55.62% and 55.12% vs 54.00%) (Table III) — [arXiv:2311.07093](https://arxiv.org/abs/2311.07093)
- **Study 2.** On MSP-Podcast with wav2vec2-large-robust, the enhancement baseline was worse than the unadapted model on clean speech (arousal CCC 0.53 vs 0.63) and at 5 dB (0.50 vs 0.60). With WavLM Base+ it helped at 0 dB (0.53 vs 0.40), as much as simple retraining on noisy speech did (0.53) (Tables 2–3) — [arXiv:2407.17716](https://arxiv.org/abs/2407.17716)

### Inferences
- Items 3–6 of the template cannot be filled without the text.
- An enhancer would be a second network on the browser's single thread. Training on noisy speech costs nothing at inference and did better than enhancement at 5 dB for both backbones in study 2. Enhancement was better only in some low-SNR cells, such as WavLM Base+ at −5 dB (arousal 0.28 vs 0.18).
- **7. Verdict: none on content.** As a direction (an enhancement front end), low priority.

### Gaps
- Method, data, numbers, authors and date are all unknown. The coordinator would need another copy of the PDF.

## Noise, channel and codec augmentation: what evidence matters for tab audio?

### Takeaway
Noise augmentation reliably helps on noisy speech and changes clean accuracy by a few points at most, in either direction. Codec loss is large at 6 kbps and small at 24 kbps and above, so codec augmentation is a low priority for ordinary web video. The project has no measurement of its own on degraded audio, and that should come first.

### Cited Findings
**Noise: which noises keep the label valid**
- A listening study on IEMOCAP (Jaiswal and Mower Provost) found that environmental noise "even when loud, rarely affects annotator perception". Laughter, crying, whole-utterance speed changes and pitch shifts do. Crying changed perceived activation in 22% of clips and valence in 20% (§8.1, Table 2) — [arXiv:2104.08806](https://arxiv.org/abs/2104.08806)
- Slowing the utterance to 0.75× changed perceived valence in 28% of clips; lowering pitch changed it in 29% (§8.1) — [arXiv:2104.08806](https://arxiv.org/abs/2104.08806)
- Their wav2vec2 model fell from 0.70/0.63 UAR (activation/valence, 3 classes) on clean speech to 0.53/0.45 on label-preserving noise. Training on noise raised that to 0.60/0.50 for unseen noise types and 0.62/0.54 for matched ones (Table 3). The text quotes slightly different clean figures, 0.73/0.64 — [arXiv:2104.08806](https://arxiv.org/abs/2104.08806)
- Reverberation stayed hard even after augmenting with other noises (§8.3) — [arXiv:2104.08806](https://arxiv.org/abs/2104.08806)

**Noise: effect on clean and noisy accuracy**
- *CopyPaste paper:* a speaker-pretrained ResNet, MUSAN noise + music at 10, 5 and 0 dB, weighted F1, three runs; IEMOCAP uses 5-fold cross-validation (Tables 3, 5, 6) — [arXiv:2010.14602](https://arxiv.org/abs/2010.14602)

| Test set | Trained on clean | Trained on clean + noise |
|---|---|---|
| IEMOCAP, clean | 61.18 | 62.57 |
| IEMOCAP, 10 dB | 58.82 | 61.47 |
| IEMOCAP, 0 dB | 52.05 | 58.55 |
| CREMA-D, clean | 77.86 | 79.60 |
| CREMA-D, 0 dB | 64.95 | 76.44 |

- Without speaker pretraining, noise augmentation slightly lowered CREMA-D (71.46 → 70.59), so the clean gain is not general (Table 2) — [arXiv:2010.14602](https://arxiv.org/abs/2010.14602)
- *WavLM Base+ on MSP-Podcast* (the project's French teacher backbone): retraining on noisy speech changed clean CCC from 0.60/0.49/0.46 to 0.59/0.49/0.43 (arousal/dominance/valence). It raised arousal at 5 dB from 0.54 to 0.58 and at 0 dB from 0.40 to 0.53 (Table 3) — [arXiv:2407.17716](https://arxiv.org/abs/2407.17716)
- *Fine-tuned HuBERT* on IEMOCAP: 66.91% UAR clean, 61.08–62.66% at 0 dB depending on the noise. Best layers of frozen Whisper with an adapter: 76.50% clean, 68.79–74.39% at 0 dB (Table III, 5-fold; whether folds are speaker-disjoint was not confirmed) — [arXiv:2311.07093](https://arxiv.org/abs/2311.07093)

**Codecs (EMO-Codec, SSL emotion models tested on re-encoded speech)**
- Relative F1 change on IEMOCAP (Table 4, checked on the page image) — [arXiv:2407.15458](https://arxiv.org/abs/2407.15458):

| Codec | Anger | Sadness | Neutral | Happiness |
|---|---|---|---|---|
| Opus 6 kbps | −14.65% | −19.91% | −7.63% | −21.71% |
| Opus 24 kbps | −1.18% | −4.34% | −1.46% | −7.00% |
| MP3 6 kbps | −20.97% | −23.86% | −14.26% | −28.78% |
| MP3 192 kbps | −0.10% | −3.99% | −0.63% | −5.41% |
| AAC 192 kbps | −3.92% | −10.34% | −2.71% | −9.60% |

- Sadness loses more than anger or neutral at every one of these settings, and happiness loses the most in four of the five — [arXiv:2407.15458](https://arxiv.org/abs/2407.15458)
- The paper tests robustness only. It does not train with codec augmentation. Variance is not reported — [arXiv:2407.15458](https://arxiv.org/abs/2407.15458)
- Oates et al. (Interspeech 2019) tested MP3, AAC and Opus and found MP3 at 32 kbit/s or higher satisfactory, and also examined training on encoded audio — [Oates et al. 2019](https://opus.bibliothek.uni-augsburg.de/opus4/files/71710/oates19_interspeech.pdf) (**search summary only; the host is blocked here**)

**Project status**
- No waveform noise, channel or codec augmentation has been tried. Heavier SpecAugment lost 3.0 points against the same seed (English teacher, one seed), and mixup for the student gave −1.14 [−3.54, +1.22] — [notes.md](../../autoresearch/notes.md)
- "Consistency under mild channel perturbations" is already listed as idea 11 in [recognition_hypotheses.txt](../../autoresearch/reports/recognition_hypotheses.txt), with sensible controls.

### Inferences
- Ordinary web video normally uses bitrates well above 24 kbps, so codec loss should be a few points at most. Voice calls at low bitrates in a tab are the exception.
- Background music under speech is the more likely problem for tab audio. Silero passes speech over music (7/8 clips at −12 dB, [results_asr_in_browser.md](../../benchmarks/results_asr_in_browser.md)), so the emotion model does see mixed audio.
- Safe transforms: environmental noise and instrumental music at 5–20 dB SNR, plus mild filtering. Avoid pitch shifts, whole-clip speed changes, and human sounds such as laughter or crying.
- **Step 1, no training, TEST NOW:** score the existing checkpoint on the same dev clips, clean and with instrumental music or noise at 20, 10 and 5 dB, plus a 24 kbps Opus round trip. The comparison is paired on the same clips, so it is far more sensitive than a comparison between training runs.
- **Step 2, only if step 1 shows a drop of about 5 points or more at 10 dB:** train the labels-only student with noise on half the clips.
  - *Prediction:* +3 to +6 points on noisy dev, and clean UR within ±1.5. Basis: the CopyPaste and WavLM tables above.
  - *Disproved if:* the noisy-dev gain is ≤ 1 point, or clean UR falls by more than 2 points.
  - *Detectable?* The noisy gain probably is. The clean change is not: five folds × two seeds give about ±2.3 points.
  - *Fit with 336 French clips:* it adds acoustic variety but no new speakers, so do not expect it to fix French.
  - *Constraint:* cached teacher logits come from clean audio. A labels-only run avoids that issue.
  - *Effort:* one opt-in flag in the training batch path, noise files bundled for Kaggle, and about 10 student runs.
- **Verdict: WORTH TRYING LATER**, with step 1 first.

### Gaps
- No study found tests DistilHuBERT, French emotion, or tab-capture audio under noise or codecs.
- No controlled study of **codec augmentation in training** could be read in full. Oates et al. appears to cover it for older models.
- arXiv PDFs came from arXiv's public bucket. The Augsburg, Edinburgh, ISCA and Hugging Face hosts are blocked in this session, so emotion audio could not be fetched and the VAD pilot covers non-speech only.
