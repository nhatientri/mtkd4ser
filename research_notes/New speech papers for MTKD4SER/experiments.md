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
