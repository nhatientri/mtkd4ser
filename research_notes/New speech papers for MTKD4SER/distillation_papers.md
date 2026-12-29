# Multi-teacher distillation and compact speech models: six papers judged for MTKD4SER

Conventions
- "Paper" facts were read from the local PDFs; key numbers were checked on page images for 2506.08717 and 2610.21941, and in extracted text for the others. Links go to arXiv.
- `notes:NNN` = line of [autoresearch/notes.md](../../autoresearch/notes.md). UR = unweighted recall.
- **[Inference]** = my reasoning or arithmetic. **[Measured]** = I ran it here (CPU, random weights, free, scratch only).
- [AMRD notes](../AMRD%20relevance%20to%20MTKD4SER/amrd_paper.md) already cover 2607.25289; only the new claims are checked here.

Ranking

| Paper | Verdict | One-line reason |
| --- | --- | --- |
| 2612.00324 Wav2Nano | WORTH TRYING LATER | No weights or code, different task; its large-extra-audio recipe and cost accounting are usable |
| 2610.21941 Multi-attribute distillation | WORTH TRYING LATER | Suggests two untested frozen feature sources; its emotion evidence is weak |
| 2506.08717 Bijoy et al. | CITE ONLY | The project's starting point; its French result is negative, and its released code selects epochs on test |
| 2607.25289 AMRD | CITE ONLY | Already studied; "consistently outperforming" is overstated |
| 2612.01296 Listening notes | CITE ONLY | About 7B/30B chat models, not classifiers |
| 2612.01594 0.1% bridge | NOT RELEVANT | About text-to-speech decoders, not SSL teachers |

No paper earns TEST NOW. One idea that came out of the Wav2Nano reading does (a cheaper convolutional front end, next section). It is mine, not a paper's.

## Which paper gives a concrete, untested recipe that could raise UR or cut browser latency?

### Takeaway
None offers a recipe with evidence that it would raise this student's UR. For latency, the useful lesson is to count operations per layer: about 71% of the student's arithmetic is in its waveform CNN, and a pretrained backbone with a slimmer CNN ran 2.7x faster here in a native single-thread test. Its accuracy is unknown.

### Cited Findings
- In Wav2Nano one early convolution takes 71.3% of the arithmetic, and the author names it as the next thing to cut — [Sec. 3.1, 4](https://arxiv.org/abs/2612.00324)
- Project: DistilHuBERT on one PyTorch thread takes 154 ms per 6 s window, of which the conv front end is 108 ms (70%); the 0.3M MFCC-CNN takes 3.2 ms — [results_asr_in_browser.md:59](../../benchmarks/results_asr_in_browser.md)
- Project: in Chrome, one WASM thread takes 1,223 ms (fp32) and 1,193 ms (int8, MatMuls only) — [CHANGE17.md](../../changes/CHANGE17.md)
- DistilHuBERT uses seven 512-channel conv layers — [config](https://huggingface.co/ntu-spml/distilhubert/blob/main/config.json). SEW-tiny uses 64 to 512 channels plus a 2x time squeeze, 12 transformer layers — [config](https://huggingface.co/asapp/sew-tiny-100k/blob/main/config.json)
- SEW-tiny is Apache-2.0, pretrained on 16 kHz speech (LibriSpeech listed); its authors claim a 1.9x inference speedup over wav2vec 2.0 in one ASR setup — [model card](https://huggingface.co/asapp/sew-tiny-100k)

### Inferences
- **[Inference]** For 6 s of audio the DistilHuBERT front end costs 14.7 of 20.5 GMAC. Its second conv layer alone costs 7.5 GMAC (37%). This explains why int8 on MatMuls gave no speedup.
- **[Measured]** ONNX Runtime 1.32 CPU, one thread, Xeon 2.3 GHz, 6 s input, 20 timed runs, random weights with the published layer shapes:

| Model | Params | GMAC | Front-end share | Median | p95 |
| --- | --- | --- | --- | --- | --- |
| DistilHuBERT, 2 layers | 23.7M | 20.5 | 72% | 353 ms | 365 ms |
| SEW-tiny, 12 layers | 40.8M | 7.8 | 25% | 130 ms | 134 ms |
| SEW-tiny, first 4 layers | 15.6M | 4.0 | 49% | 71 ms | 73 ms |
| SEW-tiny, first 2 layers | 9.3M | 3.1 | 64% | 56 ms | 58 ms |

  This shows speed only. It is not a browser measurement and says nothing about UR. Exported outputs differed from PyTorch by up to 0.03 (random weights), so parity needs checking on the real model. Script: `/tmp/claude-0/s/429788501191/scratchpad/dpbench/lat.py`.
- **[Measured]** `AutoModelForAudioClassification` builds SEW with an attention mask, `freeze_feature_encoder` and a backward pass, so `--BACKBONE asapp/sew-tiny-100k` should need no code change. I did not load real weights or run `main.py`.
- **Hypothesis H1 (mine, TEST NOW as a screen).**
  - Change: student backbone DistilHuBERT → SEW-tiny (12 layers), everything else in `recipe_B_ftbase.args` fixed.
  - Mechanism: the slim front end and 2x squeeze remove most of the arithmetic, while 12 pretrained layers keep capacity.
  - Prediction: browser time falls from ~1.2 s to about 0.4-0.6 s per window (native ratio 2.7x). UR is a guess with no emotion evidence: within 3 points of DistilHuBERT on the language mean.
  - Disproved if: measured WASM time is above 0.8 s, or the 5-fold English UR loss exceeds 3 points.
  - Detectable: speed yes, immediately, before any training. English UR to about 2 points with 5 folds x 2 seeds; French only to about 4.
  - Risk: a truncated wav2vec2 lost 3.6 points to DistilHuBERT (notes:78-79), so small backbones are not interchangeable.
  - Cost: one export plus `selftest.html` first, then one label-only arm on Kaggle.

### Gaps
- No published SER result for SEW was found (one search). WASM speed is unmeasured. The 12-layer file would be larger (~163 MB of fp32 weights against ~95 MB).

## Is Wav2Nano comparable with this project, and is anything released?

### Takeaway
Not comparable. It predicts continuous arousal, dominance and valence and is scored by pairwise AUC on acted speech. The accuracy cost against its teacher is unknown for the shipped model. No weights or code were found.

### Cited Findings
- Three continuous outputs, evaluated by AUC on contrasts such as happy versus angry — [Sec. 2, 3.4](https://arxiv.org/abs/2612.00324)
- The author says the comparison "cannot establish teacher parity for the shipped model" — [Sec. 3.4](https://arxiv.org/abs/2612.00324)
- The paper gives no repository or download link. A Hugging Face model search for "wav2nano" returned nothing on 2026-12-29, and one web search found only [paper mirrors](https://www.opentrain.ai/papers/wav2nano-a-157-kb-distilled-speech-model-for-on-device-vocal-affect-estimation--arxiv-2612.00324/)

### Inferences
- Two related models are downloadable, neither a drop-in replacement:
  - [audeering/wav2small](https://huggingface.co/audeering/wav2small): 17K parameters, arousal/dominance/valence, CC BY-NC-SA.
  - [emotion2vec-web-distill](https://huggingface.co/thomashallock/emotion2vec-web-distill): 2.23M parameters, 9.7 MB ONNX, built for onnxruntime-web, 3 s windows. Its card reports that on free human speech the student agrees with the teacher's non-calm calls only about 14% of the time. That is a useful public warning about tiny students on real speech.

### Gaps
- Phone latency is not measured (the paper lists it as the next step).

## Does any paper show distillation gains for a small student in a low-data second language?

### Takeaway
No. The only French distillation result (Bijoy et al.) is on one 84-clip test split with a full-size student, and the multilingual multi-teacher version loses French.

### Cited Findings
- CaFE UR: FT-Mono 78.1, KD-Mono 82.3, MTKD-Mono 78.1, FT-Multi 77.1, MTKD-Multi 73.4 — [Table 3](https://arxiv.org/abs/2506.08717)
- Teachers and student are all wav2vec2-base, so nothing is compressed — [Sec. 4](https://arxiv.org/abs/2506.08717)
- 2610.21941 shows CaFE and Oréau only as points on a radar plot, for a model started from w2v-BERT 2.0, not a small student — [Fig. 2](https://arxiv.org/abs/2610.21941)
- AMRD and Wav2Nano train and test no French; 2612.01296 and 2612.01594 do not do emotion classification of this kind

### Inferences
- KD-Mono's +4.2 on CaFE is about 3 to 4 clips on one split. It is not evidence of a gain.
- This gap supports the thesis's framing: paired, multi-fold French results appear to be missing from this group of papers.

### Gaps
- Only these six papers were checked for this question.

## Paper 1: 2506.08717, language-aware multi-teacher distillation

**1. Identity.** "Multi-Teacher Language-Aware Knowledge Distillation for Multilingual Speech Emotion Recognition". Bijoy, Porjazovski, Grósz, Kurimo (Aalto University). v1, 10 Jun 2025. Header: "Accepted to Interspeech 2025". [arXiv](https://arxiv.org/abs/2506.08717), [code](https://github.com/aalto-speech/mtkd4ser).

**2. The user's note.**
- *Monolingual wav2vec 2.0 teachers into one EN/FI/FR student*: correct (Sec. 3.1, 4). There is also a monolingual-student variant.
- *Cosine weighting prioritises the most relevant teacher per language*: this is the intent, not the result. Sec. 5.1.2 says that for French "the teacher selected based on the cosine similarity scores is often not the one specialized in French SER".
- *72.9 WR on IEMOCAP*: correct for MTKD-Multi (Table 2). It is support-weighted recall (scikit-learn in the code), which equals plain accuracy; Table 4 nevertheless lists a different "WA" of 74.8 for the same model, unexplained. The matching UR is 71.9, and that is the number to set beside the project's metric. The best UR is 72.5, from the *monolingual* student.

**3. Method.** Loss = 0.75 CE + 0.25 Σ c_k KL_k, T = 5. c = softmax(cos(student logits, teacher logits) / τ), with τ = 0.25 in the code. All models wav2vec2-base, 20 epochs, lr 3e-5. The paper says batch 32; the README and job script use 16.

**4. Evidence.**

| Method | IEMOCAP UR / WR | FESC (Finnish) | CaFE (French) |
| --- | --- | --- | --- |
| FT-Mono | 71.2 / 70.1 | 59.5 / 62.0 | 78.1 / 78.6 |
| KD-Mono | 72.2 / 71.1 | 62.7 / 67.8 | **82.3 / 79.8** |
| MTKD-Mono | **72.5** / 71.2 | 62.9 / 68.1 | 78.1 / 75.0 |
| FT-Multi | 68.2 / 71.0 | 62.7 / 64.3 | 77.1 / 79.8 |
| MTKD-Multi | 71.9 / **72.9** | **63.4** / 66.1 | 73.4 / 72.3 |

(Table 3)

- **Splits.** IEMOCAP: 5 predefined splits. FESC: mean of the *best and worst* of 9 splits only. CaFE: one split, 420 train / 84 test. The paper says splits are "non-overlapping" and does not say "speaker-independent".
- **Dev set.** The paper mentions none (Table 1 lists train and test only). In the [released code](https://github.com/aalto-speech/mtkd4ser/blob/main/data.py), `'dev'` is set to the *test* data for IEMOCAP and CaFE; only FESC has its own dev file.
- **Best epoch.** Not stated in the paper. In [pipeline.py](https://github.com/aalto-speech/mtkd4ser/blob/main/pipeline.py), KD and MTKD keep the epoch with the best UR on that `dev` loader, so on the test set for English and French. FT overwrites its checkpoint every epoch, so it keeps the *last* one. This holds in both committed versions of the file.
- **Seeds.** Not stated in the paper; the code fixes 42.
- **Routing ablation.** None. Uniform (0.33) and fixed (0.1/0.8/0.1) weights appear only as commented-out lines in `utils.py`. There is no language-oracle arm and no KD-Multi arm.
- **Per-batch weighting.** The code averages the cosine over the batch and gives the whole batch one weight per teacher. This is the bug CHANGE5 removed. It also puts the teachers in `.train()` mode, so dropout is active in their targets.
- **Variance.** Per-split intervals are about ±3 to 5 points and the method behind them is not stated. No paired test.

**[Inference]** If the tables came from this code, KD/MTKD beats FT partly because it gets the best of 20 test epochs. The repository is a snapshot (last commit Aug 2024, before publication), so this is a strong concern, not proof. MTKD-Multi versus FT-Multi (+3.7 UR on IEMOCAP) is the comparison most exposed to it.

**5. Use here.** Already the project's base; `distill.py` has a corrected per-clip `cosine` router. No cosine run is recorded since CHANGE5. What is new and usable is the protocol finding, for the thesis's comparison table: the project's 62-64 English UR on held-out test with a separate dev speaker should not be placed beside 71.9 without this caveat. The backbone also differs (23.7M versus ~95M). Effort: a paragraph.

**6. Hypothesis (completeness only).** Per-clip cosine routing versus language routing, 5 folds. Prediction: -1 to 0 points on the mean, because uniform (-0.87) and confidence (-0.96) already trailed the oracle on one fold. Disproved if cosine is ahead with an interval above zero. An effect this small is below the detectable ~1.6 to 4.8 points, so the likely outcome is "unresolved". No frozen-feature shortcut.

**7. Verdict: CITE ONLY.** Essential related work, but its French result is negative and its evaluation is weaker than the project's.

## Paper 2: 2607.25289, AMRD (new claims only)

**1. Identity.** Unchanged from the [existing notes](../AMRD%20relevance%20to%20MTKD4SER/amrd_paper.md): v1, July 2026, no venue stated.

**2. The user's note.**
- *"Updated Dec 21, 2026 on OpenReview"*: **not verified**. Three web searches, one restricted to openreview.net, found only [arXiv](https://arxiv.org/abs/2607.25289) and [Hugging Face](https://huggingface.co/papers/2607.25289) pages. OpenReview's API is blocked from this session, so a page could exist. If the user has the link, a newer version would be worth checking for seeds and a defined validation split.
- *"Consistently outperforming single-teacher baselines"*: **overstated**. The abstract says "in most settings" and the introduction says seven of eight. It loses on CREMA-D with MobileNetV3 (UA 36.09, against 36.48 for the best single teacher and 36.39 with no distillation), ties on IEMOCAP with LightSERNet+ (+0.04 UA), and no gain over the best single-teacher method exceeds fold noise.
- *Four students, IEMOCAP and CREMA-D*: correct.

**3-6.** See the existing notes.

**7. Verdict: CITE ONLY.** Nothing new found.

## Paper 3: 2610.21941, multi-attribute multi-teacher distillation

**1. Identity.** "Learning Speech Attribute Representations via Multi-Teacher Distillation". Bouziane, Mdhaffar, Estève (LIA, Avignon). v1, 15 Oct 2026. No venue stated. [arXiv](https://arxiv.org/abs/2610.21941).

**2. The user's note.**
- *Shared w2v-BERT 2.0 encoder, four branches, cosine embedding distillation*: correct (Sec. III, IV-D).
- *Emotion across 31 SER datasets*: correct for training data (Table I, 92.59 h). Fig. 2 plots only 29; **IEMOCAP and MELD are missing** and the paper does not say why.
- *Shows which depths naturally carry emotion versus semantics*: **weak**. The evidence is learned mixing weights, not layer-by-layer accuracy. They also change with the training setup: in the joint model semantics peaks at layer 13 and emotion at layers 5 and 9-11 (Fig. 3); trained alone, semantics peaks at layer 23 and emotion spreads over layers 9-17 with a second bump at 23-24 (Fig. 4). The authors say joint training "redistributes" information.

**3. Method.** Per attribute: a linear projection of every encoder layer, a softmax-weighted sum over layers, LayerNorm, single-head attention pooling, then a projection to the teacher's size. Loss 1 - cos(student, teacher). Attribute weights are fixed in advance from each single-task student's drop in validation loss. The emotion teacher is emotion2vec-base. Encoder lr 1e-5, batch 14, 17,613 iterations on 32 H100s.

**4. Evidence.**
- Emotion results appear only as a radar plot; there is no table, seed, interval or significance test. I read these values off the plotted points in the embedded image (approximate, ±0.01):

| Dataset | emotion2vec-base | Emotion-only student | Multi-attribute |
| --- | --- | --- | --- |
| CaFE (7 classes) | 0.64 | 0.68 | 0.72 |
| Oréau (7 classes) | 0.83 | 0.84 | 0.82 |
| CREMA-D | 0.69 | 0.74 | 0.76 |
| RAVDESS | 0.72 | 0.66 | 0.70 |

- Each corpus is split 80/10/10; speaker independence is **not stated**. A 10% CaFE test set is about 94 clips, so 4 points is about 4 clips.
- Speaker verification EER 0.899 → 0.915% and language-ID error 6.83 → 7.02% show the joint model costs little against single-task students.
- No code or weights link for this model.

**5. Use here.**
- The deployed student cannot absorb this: w2v-BERT 2.0 has 24 layers and is far over the browser budget.
- The project has never tried emotion2vec or w2v-BERT 2.0 features (no mention in notes or code). Either could be a frozen teacher like Whisper.
- **Leakage warning.** If this model's weights appear, do not use them as a teacher: training used IEMOCAP, CaFE and Oréau, with splits unrelated to the project's folds.
- Learned layer sum was already tried in a *fine-tuned* English teacher (A002, no gain). Layer choice on *frozen* features did matter (block 6 beat 12 by 4.56).

**6. Hypothesis H2.** Frozen w2v-BERT 2.0, best middle block fixed in advance (block 10), mean+std pooling and a linear head, versus Whisper-medium last layer, on CaFE speaker-held-out folds.
- Mechanism: multilingual SSL pretraining without a transcription objective may keep more prosody in the middle blocks.
- Prediction: Whisper stays ahead or ties; w2v-BERT gains less than 3 points. The basis is weak: the radar plot, plus Whisper's 17.5-point lead over WavLM Base+ here.
- Disproved if w2v-BERT leads by 5 or more points with an interval above zero.
- Detectable only for large effects (paired French intervals here run ±5-7). Pooling Oréau and CREMA-D helps. Runs on a CPU with public data.
- A better French teacher has not produced a better French student so far (notes:747-748), so even a win may not reach the extension.

**7. Verdict: WORTH TRYING LATER.** It points to two cheap untested feature sources; the paper's own emotion evidence is too thin to rely on.

## Paper 4: 2612.00324, Wav2Nano

**1. Identity.** "Wav2Nano: A 157 KB Distilled Speech Model for On-Device Vocal Affect Estimation". Sabber Ahamed, independent researcher, sole author. v1, 30 Nov 2026, 5 pages, no venue. [arXiv](https://arxiv.org/abs/2612.00324).

**2. The user's note.**
- *157 KB student from a large SSL affect model*: correct. 31,459 parameters, fp32 ONNX including preprocessing (Sec. 3.3).
- *Real-time edge inference*: supported on a laptop only: 19.52 ms median for 10 s on one M3 thread. Phone latency was not measured.
- *Directly relevant to the extension*: only in spirit. The outputs are not the four emotion classes, and no model is available.

**3. Method.** Log-mel input (26 bands), 2 standard convolutions, 4 depthwise-separable blocks with time reduction, learned frame-weighted pooling, 3 outputs. Stage 1 (to step 130,000): two excerpts are mixed and the student matches the WavLM teacher's three scores on the same mix. Audio is CREMA-D and LibriSpeech speech (10,145 clips, 10.64 h in the "local starter set"), FSD50K sounds and FMA music. Stage 2 (to step 230,000): targets come from emotion2vec+ large class probabilities, mapped to hand-set values per class (e.g. dominance: anger 0.75, fear 0.20), with more emotional clips and heavier valence/dominance loss. Channel widths, loss form, learning rate and mixing ratios are not fully stated.

**4. Evidence.**

| AUC, shipped model | CREMA-D | RAVDESS | EmoDB |
| --- | --- | --- | --- |
| Arousal | 0.826 | 0.722 | 0.847 |
| Dominance | 0.927 | 0.797 | 0.804 |
| Valence (happy vs angry) | 0.707 | 0.792 | 0.678 |

- Early checkpoint against teacher (step 50,000): arousal 0.812 vs 0.831, valence **0.521 vs 0.719**. Valence was nearly lost.
- Happy-vs-angry AUC rose 0.40 → 0.707 after stage 2, but teacher, sampling, loss weights and training length all changed together, so the cause is unknown.
- No student trained on labels alone, no seeds, no intervals. The author says the 14 CREMA-D test voices may have been in training.
- An 8-bit export "weakened arousal and valence discrimination", which matches the project's experience with int8 on convolutions.

**5. Use here.**
- **Accuracy:** the weak spot is telling happiness from anger, which the four-class task needs. The project's 10x larger MFCC-CNN already lost 13.3 points to DistilHuBERT (notes C001). A 31K model would be a step further that way.
- **Speed:** the MFCC-CNN is already at 3.2 ms per window, so Wav2Nano's size solves no open problem.
- **Recipe:** the untested part is training a small student on *much more audio than the labelled set*. C002 distilled only on the ~4,300 labelled clips, where teacher targets repeat the labels. B021 added unlabelled audio, but calm audiobooks to DistilHuBERT (+0.51, unresolved).
- **Music:** distilling on speech mixed with music and noise may help with music passing the energy gate. A teacher that has never seen music gives no reliable target there, so this needs its own check.
- **Leakage warning:** emotion2vec+ is fine-tuned from [EmoBox](https://huggingface.co/emotion2vec/emotion2vec_plus_large) academic corpora, and [EmoBox](https://arxiv.org/abs/2406.07162) covers IEMOCAP, CaFE and Oréau. Using emotion2vec+ as a teacher would contaminate every test fold.

**6. Hypothesis H3.** Pretrain the MFCC-CNN on fold-clean teacher outputs over expressive public audio (CREMA-D, ESD, RAVDESS) plus LibriSpeech, then train on labels as in C001.
- Mechanism: new speakers and non-label-like targets supply what 4,300 clips cannot.
- Prediction: +3 to +6 points on dev language mean over C001 (0.547), still at least 5 below DistilHuBERT. The size is a guess; Wav2Nano reports no label-only control.
- Disproved if the 5-fold gain is below +2 points.
- Detectable: C001 vs C002 had about ±3.7 points on one fold with 3 seeds, so it needs 5 folds.
- The student trains on a CPU slowly or a T4 quickly; teacher labelling of tens of hours is the main cost. A win makes a fallback for slow machines, not a better main model.

**7. Verdict: WORTH TRYING LATER.** Borrow the training idea and the cost accounting; the model itself is neither available nor suited to the task.

## Paper 5: 2612.01296, listening notes for speech language models

**1. Identity.** The PDF title is "What Words Cannot Carry: Paralinguistic Listening Notes for On-Policy Speech Language Model Distillation"; the user's title is shortened. Sun, Yang, Xue, Li, Wu, Luo, Sisman, Schuller. v1, 1 Dec 2026. No venue stated. [arXiv](https://arxiv.org/abs/2612.01296).

**2. The user's note.**
- *Transcript-only distillation degrades paralinguistic use*: correct for 7B, small for 30B. With gold cues supplied, 7B falls 75.30 → 67.77%, 30B only 81.43 → 80.53% (Table 2). What is measured is *using* a supplied cue when choosing a reply, not recall of emotions.
- *Explicit cue supervision preserves emotion sensitivity*: broadly supported. Emotional-context accuracy rises 29.1 → 49.3% after note training and 51.5% with the full method, but sound-lengthening falls 98.8 → 95.5 → 94.3% (Sec. 4.3).
- *"Compact" 7B/30B students*: misleading for this project. 7B parameters is about 300x the deployed student.

**3. Method.** Stage A: the speech model learns to write a short note naming the vocal cue. Stage B: a frozen 14B text teacher reads the transcript and the student's own note, and the student matches it by reverse KL on the answer. The derivation: if the teacher cannot see the audio, the loss equals a matching term plus the mutual information between reply and audio given the text, so it actively punishes use of the voice (Eq. 2).

**4. Evidence.** 600 multiple-choice questions, five seeds, paired bootstrap; the best-controlled statistics of the six. End-to-end 7B: 65.87 → 69.70% from stage B; 30B: 73.87 → 74.13%, where the paired interval at fixed notes includes zero (+0.10 [-0.20, 0.43]). No code link found in the text.

**5. Use here.** No component to borrow: there is no text teacher, no reply and no language model in the pipeline. The principle is citable: a teacher blind to a cue teaches the student to ignore it. **[Inference]** It fits the project's Whisper teachers only loosely, since they do hear the audio.

**6. Hypothesis.** None warranted.

**7. Verdict: CITE ONLY.** Sound work on a different problem.

## Paper 6: 2612.01594, a 0.1%-parameter bridge

**1. Identity.** "Can a Voice Change Its Medium? A 0.1%-Parameter Bridge Between Frozen Speech Giants". Shengjie Chen, Bohan Li. v1, 1 Dec 2026, marked "Preprint. November 2026". [arXiv](https://arxiv.org/abs/2612.01594), [weights link given in the paper](https://www.modelscope.cn/models/OrientLuna/OrTTS-Qwen3-LFM-0.6B) (not opened).

**2. The user's note.**
- *0.1%-parameter adapter between frozen speech models*: correct (0.007% to 0.16%).
- *Bridges frozen SSL teachers (WavLM, Whisper, wav2vec 2.0)*: **wrong**. It connects text-to-speech *generators* (Qwen3-TTS, Audio8-TTS, CosyVoice, ZipVoice, VoxCPM2, Spark-TTS) to audio *decoders* (LiquidCodec, Mimi, Vocos). Whisper and WavLM appear only as scoring tools, for word errors and speaker similarity (Sec. 4.2).

**3. Method.** A small causal ConvNet (65K to 1.48M parameters) maps generator states frame by frame to decoder inputs, trained with a spectral loss and a Huber loss.

**4. Evidence.** Word error stays near native for the main pair (1.18% vs 1.03%), but speaker similarity to the native voice drops to 0.673 (Table 2). CosyVoice, VoxCPM2 and Spark-TTS stay at 21% word error or worse with their best setup (Table 3). No emotion or classification results, and no listening tests.

**5. Use here.** None. "0.1%" is relative to a 951M-parameter pair, so the bridge itself is up to 1.48M parameters. The nearest idea, a linear projection from student to Whisper features, was already tried as B026 and did not help French.

**6. Hypothesis.** None warranted.

**7. Verdict: NOT RELEVANT.** The note describes a different paper from the one that exists.

## What could not be checked
- OpenReview (blocked API), so the AMRD update claim stays open.
- Whether Bijoy et al.'s published tables were produced by exactly the released code.
- Real SEW-tiny weights, accuracy and WASM speed.
- The EmoBox corpus table directly; its coverage of IEMOCAP, CaFE and Oréau comes from a search summary of the paper, and 2610.21941 also cites EmoBox as its source for Oréau.
