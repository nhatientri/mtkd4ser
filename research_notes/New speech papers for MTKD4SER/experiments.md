# CPU experiments on public speech data

Written 2026-12-29, before any result was seen. Outcomes are added below the plan.

## Setting
- Public CAMEO parquet: CaFE (504 clips, 12 speakers, 6 sentences), Oreau (286 clips after the project's audit, 32 speakers, 58 sentences), RAVDESS (672 clips, 24 speakers), CREMA-D (40 of 91 speakers, picked with seed 0). Four classes: anger, happiness, neutral, sadness. Audio peak-normalised to 0.95, 16 kHz.
- **IEMOCAP is not public, so English here is acted CREMA-D/RAVDESS.** English results are a stand-in, not a prediction of IEMOCAP scores.
- Frozen encoders, one clip per forward pass. Probe = StandardScaler + logistic regression, C = 0.1 (the A012 head), pooled mean + std of valid frames unless stated.
- Splits always hold out speakers: CaFE 6 folds of 2 speakers, others 5 speaker-group folds (GroupKFold, or StratifiedGroupKFold for Oreau).
- Score = UR over the pooled out-of-fold predictions. Intervals = 95% paired bootstrap over speakers (5,000 draws). They cover speaker sampling only, not training randomness.
- Settings are fixed in advance. Anything chosen after seeing a result is marked exploratory.

## Predictions
| Id | Question (source) | Contrast | Prediction | Wrong if |
|---|---|---|---|---|
| X1 | Is Oreau's 95% a sentence shortcut? (own check, prompted by 2611.17686) | Oreau, Whisper-medium: speaker-disjoint vs speaker- and sentence-disjoint, equal training size | drop of >= 15 points | drop < 7 |
| X2 | Which layer? (2611.29871, 2607.02920) | WavLM Base+ block 6 vs 12; Whisper-medium block 16 vs 24; CaFE primary | WavLM +5 or more; Whisper within +-2 | WavLM <= 0; Whisper >= +4 |
| X3 | Can Whisper skip its 30 s padding? (needed for a small Whisper student) | cropped vs padded, Whisper-base, small and medium, CaFE | loss < 2 points | loss >= 4 |
| X4 | Per-language standardisation for a shared head (2612.01053) | pooled EN+FR head, one scaler vs one per language, Whisper-medium | French +1.5 to +3 | French <= 0 |
| X5 | Cross-lingual SupCon (2606.06200, 2607.02920) | CE + SupCon vs CE, same balanced batches, same projection head, 3 seeds, Whisper-medium | French 0 to +2, not resolvable | French <= -2 (harm) or >= +4 (better than expected) |
| X6 | Attention pooling (2602.06000, 2606.03359) | attentive statistics vs mean + std, same training, 3 seeds, Whisper-medium | within +-1.5 | >= +3 |
| X7 | Does CaFE reuse of sentences inflate scores? | unseen speaker vs unseen speaker and sentence, equal training size, Whisper-medium | drop of 2 to 6 | drop >= 10 (serious leak) or <= 0 |
| X8 | Out-of-speaker teacher targets (my earlier suggestion; B013 failed with weaker teachers) | student head on Whisper-base features taught by Whisper-medium heads: labels only, in-sample targets, out-of-fold targets, out-of-fold calibrated | out-of-fold calibrated beats labels by 0 to +2 | <= -1 |
| X9 | Per-speaker feature normalisation (idea from speaker-normalised f0 in 2611.29040) | z-score features per speaker (no labels) vs global scaler, Whisper-medium | CaFE +3 or more | <= 0 |
| X10 | Small Whisper as fine-tuned student | fine-tuned Whisper-base encoder (cropped) vs fine-tuned DistilHuBERT, same clips and epochs, bilingual CaFE + CREMA-D | Whisper-base higher by >= 3 on the mean | <= 0 |

Added before any result, after the distillation reading track finished: X10 also gets a third arm, SEW-tiny (`asapp/sew-tiny-100k`), as exploratory. No prediction beyond that track's guess (within 3 points of DistilHuBERT).

X10 settings, fixed before any run: 6 folds; train = 10 CaFE speakers (420 clips) + 12 CREMA-D speakers (about 650 clips); test = 2 CaFE speakers + 6-7 other CREMA-D speakers; 5 epochs, batch 8, AdamW 5e-5, 10% warm-up, last epoch scored, seed 0, convolutional front ends frozen, same mean-pooled head for all arms. DistilHuBERT keeps its built-in time masking; Whisper has none.

## Outcomes (X1 to X9)
UR in percent, before -> after, change [95% speaker bootstrap]. Whisper features here are **cropped** unless a row says padded; the project pads to 30 s.

| Id | Result | Against the prediction |
|---|---|---|
| X1 | Oreau, equal training size: 94.7 -> 75.2, **-19.5 [-24.0, -15.1]** | Held |
| X2 WavLM, block 12 -> 6 | CaFE 69.1 -> 77.8, **+8.7 [+2.4, +15.1]**; RAVDESS +7.7 [+4.4, +11.2]; CREMA-D +3.9 [+2.0, +5.7] | Held |
| X2 Whisper-medium, block 24 -> 16 | CaFE 74.1 -> 79.7, +5.6 [+0.9, +9.7]; RAVDESS +2.2 [-0.4, +4.8]; CREMA-D +2.4 [+1.0, +3.8] | **Wrong** (predicted within +-2; >= +4 was the falsifier). Measured on cropped input, see follow-up |
| X3 CaFE, padded -> cropped, last block | base 76.0 -> 73.1, -3.0 [-5.0, -0.9]; small -3.6 [-6.6, -0.2]; medium 81.6 -> 74.1, **-7.5 [-11.1, -3.3]** | **Wrong** (predicted < 2). Medium passes the falsifier; base and small fall between |
| X4 | French 75.2 -> 75.9, +0.7 [-1.0, +2.8]; English -0.3 [-0.8, +0.2]. Separate heads did not beat the shared head either (French -1.0 [-5.2, +3.0]), so the project's 3.61-point gap was not reproduced and there was nothing to recover | Below the predicted range, not resolved |
| X5 | French, weight 0.5: 75.2 -> 77.0, +1.7 [+0.6, +3.0]; weight 1.0: +1.0 [+0.1, +1.9]. English +0.1 and +0.3 | In the predicted range. The interval excludes 0, but only speakers were resampled: 3 seeds, two weights tried, frozen features |
| X6 | CaFE 72.3 -> 75.5, +3.2 [+1.0, +5.5]; CREMA-D (1 seed) +1.6 [0.0, +3.1] | **Wrong** on CaFE (>= +3 was the falsifier). The trained mean+std baseline (72.3) is below plain logistic regression on the same features (74.1), so the gain over the project's actual probe is only about +1.4 |
| X7 | CaFE, equal training size: 73.4 -> 64.0, **-9.4 [-11.9, -7.1]** | Larger than the predicted 2 to 6, just short of the "serious" line at 10. Sentences seen in training inflate CaFE scores |
| X8 | French, labels 69.0: in-sample targets +2.0 [+0.3, +3.7]; out-of-fold +1.7 [-0.8, +4.1]; out-of-fold calibrated +2.0 [-0.6, +4.5]. English +0.7, +1.2, +0.9 | Not falsified, but out-of-fold targets were **no better than in-sample ones** in French, so the reason for the idea is not supported |
| X9 per-speaker z-score | Whisper: CaFE +5.4 [+2.6, +8.7], RAVDESS +6.1 [+2.4, +9.9], CREMA-D +4.1 [+2.6, +5.6], Oreau -0.7 [-2.6, +1.2]. WavLM: +8.3, +5.6, +5.7, +1.0 | Held on CaFE. No labels used, but it sees all of a test speaker's clips, and these corpora are balanced by emotion, which real use is not |

Cross-corpus, cropped Whisper-medium: CaFE -> Oreau 44.8, Oreau -> CaFE 41.8, CREMA-D -> CaFE 49.7, RAVDESS -> CaFE 51.2, CaFE -> CREMA-D 51.7.

Limits: about 20 contrasts were tested without correction, so a single interval that barely excludes 0 is weak evidence. CaFE has only 12 speakers, which makes its bootstrap intervals too narrow if anything. English is acted speech, not IEMOCAP. All of this is on frozen features.

## Follow-ups, chosen after seeing X1 to X9 (exploratory)
X3 showed cropping hurts frozen Whisper, so the CaFE tests were repeated on **padded** features, the project's setting.

| Check on CaFE | Result |
|---|---|
| **Corrects X7.** New speaker -> new speaker + new sentence | padded Whisper-medium 80.8 -> 78.3, **-2.5 [-4.1, -0.8]**; WavLM block 6 77.0 -> 76.5, -0.5 [-2.8, +1.6]. The 9.4-point drop is specific to cropped Whisper and should not be quoted as CaFE's general sentence effect |
| Whisper-medium padded, block 24 -> 16 | 81.6 -> 84.7, +3.1 [-0.3, +7.3]: same direction as X2, not resolved. Blocks 8 to 20 all score 84 to 87 |
| Cropping cost at a middle block | medium b16 -5.0 [-9.0, -1.4]; small b8 +1.6 [-0.3, +3.6]; base b4 -2.8 [-5.6, 0.0] |
| Whisper lead over WavLM Base+ | padded Whisper last block vs WavLM block 12: +12.5 [+4.9, +19.8]; vs WavLM block 6: **+3.8 [-4.9, +10.6]**. Most of the French lead goes away once WavLM is read at a middle block |
| Per-speaker z-score | padded Whisper last block 81.6 -> 89.9, +8.3 [+3.0, +14.2]; padded block 16 84.7 -> 94.1, +9.4 [+4.7, +14.4]; WavLM block 6 77.8 -> 88.0, +10.2 [+6.4, +14.6] |

Oreau, new speaker -> new speaker + new sentence, other encoders: WavLM block 6 83.4 -> 70.7, -12.7 [-16.5, -8.5]; WavLM block 12 -18.9 [-23.2, -14.7]; cropped Whisper-small block 8 -12.2 [-15.1, -9.1]. X1 therefore holds across encoders. Holding out sentences also changes how much of each emotion's wording is seen, and the 90.2% text-only score is the direct evidence of the shortcut. The joint teacher itself was not rerun.

## Outcome of X10 (fine-tuned students, 18 runs, all finished)
CaFE (French) and CREMA-D (acted English), UR pooled over 6 folds, seed 0, last epoch, labels only (no distillation), Whisper input **cropped** (no 30 s padding).

| Contrast | French | English | Language mean |
|---|---|---|---|
| DistilHuBERT -> Whisper-base | 69.3 -> 77.8, +8.5 [0.0, +16.8] | 71.2 -> 79.0, +7.9 [+4.6, +11.1] | **+8.2 [+3.7, +12.6]** |
| DistilHuBERT -> SEW-tiny (exploratory) | 69.3 -> 68.4, -0.9 [-5.6, +4.2] | 71.2 -> 72.6, +1.4 [-1.1, +4.1] | +0.3 [-2.4, +3.2] |

- Prediction (Whisper-base higher by >= 3 on the mean): **held**. English gaps by fold +2.4, +13.2, +9.8, +9.8, +5.7, +5.8. French gaps by fold +1.0, -12.5, +8.3, +27.1, +15.6, +11.5 (5 of 6 positive, very noisy at 84 clips).
- **Main caveat: equal epochs, not equal convergence.** Final training loss was 0.25 to 0.38 for DistilHuBERT, 0.45 to 0.53 for SEW-tiny and 0.00 to 0.02 for Whisper-base. Some of the gap may be DistilHuBERT being undertrained at 5 epochs. The project's own recipe and epoch budget were not used.
- Other caveats: one seed; acted English, not IEMOCAP; learning rate not tuned for any arm; no distillation.
- Speed, measured separately and natively, one CPU thread, 6 s input (not browser WASM): Whisper-base encoder cropped 100 ms vs DistilHuBERT 384 ms (PyTorch, random weights); SEW-tiny 130 ms vs DistilHuBERT 353 ms (ONNX Runtime, random weights). Whisper-base padded to 30 s: 709 ms. Trainable parameters in X10: Whisper-base 19.0M, DistilHuBERT 19.5M, SEW-tiny 39.0M.
- Links to X3: cropping cost frozen Whisper-base 3.0 points on CaFE, but the fine-tuned cropped model (77.8) is not below the frozen padded one (76.0). There is no fine-tuned padded arm, so what cropping costs after fine-tuning is unknown.

**Suggested confirming test in the project (not run):** Whisper-base as the student, cropped input, with the project's own folds, IEMOCAP + CaFE, seeds and epoch budget, against the DistilHuBERT FT baseline (`recipe_B_ftbase.args`) on dev first, then distillation. Needs a Kaggle GPU and an opt-in backbone branch with cropped positional embeddings; `FrozenSpeechProbe` pads to 30 s and is frozen.

Scripts are in `scripts/` and raw outputs in `raw_results/`. The scripts use absolute scratch paths from the cloud machine (variable `S`) and must be edited to run elsewhere. `a_nn.py` needs `scripts/common.py` beside it.
