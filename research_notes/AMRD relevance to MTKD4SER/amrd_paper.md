# AMRD paper (arXiv:2607.25289v1, 28 Jul 2026): technical account and critical assessment

Source conventions. Unless another link is given, every fact comes from the paper, [AMRD v1 PDF](https://arxiv.org/pdf/2607.25289) (7 pages, read in full; tables and equations checked against page images); the section/table is named each time. "Cited Findings" = what the paper says. "Inferences" = the researcher's own arithmetic, reasoning or simulation, not claims of the paper.

Authors: Yuqi Li, Yi-Cheng Lin (equal contribution), Xianglong Wang, Kuo Yang, Xiaoqin Feng, Yixuan Wang, Huiran Duan, Yingli Tian; City College of New York, National Taiwan University, Wyze Inc., University of Minnesota (title page).

## What exactly is the method?

### Takeaway
Two frozen SSL teachers (data2vec Large, WavLM Base+) distil into a small log-Mel CNN using CE + KL to a weighted average of teacher softmaxes + an MSE between Pearson-correlation matrices of features. The teacher weight is one scalar per teacher **per batch**, from a one-class SVM fitted on the 16x16 cosine matrix of that teacher's logits. Labels and the student play no part in the weight.

### Cited Findings
- **Teachers**: M=2, data2vec Large and WavLM Base+, each with a single linear classifier appended, "fully fine-tuned per fold", best checkpoint by validation UA, then frozen — [Sec. III, IV-A, Fig. 1](https://arxiv.org/pdf/2607.25289)
- **Outputs used**: teachers take raw waveforms and give a logit vector z_m (final layer, C classes) and a feature vector h_m ("the layer before the classifier"). The student takes log-Mel and gives logits s and features h_s — [Sec. III](https://arxiv.org/pdf/2607.25289)
- **SVM weighting** — [Sec. III-A, Eq. 1-4](https://arxiv.org/pdf/2607.25289)
  - l2-normalise batch logits, then G_m = Z̄_m Z̄_mᵀ, a BxB cosine matrix (Eq. 1).
  - Fit a one-class SVM with G_m as a *precomputed kernel*, nu = 0.1, separately per teacher and per batch.
  - Teacher score q_m = mean over the batch of the SVM decision values d_m^(i) (Eq. 2).
  - Weights w_m = softmax over teachers of q_m, with no temperature on this softmax (Eq. 3).
  - Soft target p_T = sum_m w_m · softmax(z_m / T) (Eq. 4): teachers are mixed in probability space, then one KL is taken.
  - Weights are constants in backprop (Sec. III-C). Stated rationale: entropy/softmax margin are per-sample and "do not capture the joint structure across the batch".
- **Relational loss, RSMD** — [Sec. III-B, Eq. 5-7](https://arxiv.org/pdf/2607.25289)
  - Uses pre-classifier **features**, not logits.
  - Each sample's feature vector is z-scored across its own dimensions, then l2-normalised, so R = Ĥ Ĥᵀ is a BxB matrix of Pearson correlations. No projection layer is needed when dimensions differ.
  - L_RSMD = (alpha_geom / M) · sum_m MSE(R_s, R_tm). Teachers are averaged **uniformly**, not with the SVM weights; the paper says logit coherence "does not necessarily reflect" feature-relation quality and that uniform averaging was empirically stable (no numbers given).
- **Full objective** (Eq. 8): L = alpha_ce·CE(s, y) + alpha_kd·T²·KL(student at T, p_T) + L_RSMD — [Sec. III-C](https://arxiv.org/pdf/2607.25289)
- **Hyperparameters**: T=4, alpha_ce=1, alpha_kd=1, alpha_geom=0.1, nu=0.1, batch size 16, AdamW, lr 1e-4, weight decay 1e-4, cosine annealing, 50 epochs, mixed precision, gradient clipping at norm 1.0, model selection on validation UA — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- **Cost claim**: SVM fitting "adds negligible overhead" because B=16; nothing is added at inference — [Sec. III-A](https://arxiv.org/pdf/2607.25289)

### Inferences
- The weight is per batch, so every clip in a batch gets the same teacher mix. In a mixed EN/FR batch it cannot route English clips to one teacher and French clips to another.
- No labels enter the score, so coherence is not correctness (see the simulation under Weaknesses).
- RSMD is close to similarity-preserving KD (SPKD, the paper's ref. [19]) with Pearson normalisation. The paper describes SPKD but does not benchmark it.
- The SVM weights can be computed from cached logits; RSMD needs cached teacher *features* as well.

### Gaps
- Not stated in the paper: SVM library, whether the decision value is divided by ||w||, solver tolerance; whether teachers see augmented audio or logits are cached; feature pooling; teacher learning rate/epochs; audio length; augmentation; student initialisation (ImageNet or random).

## What is the experimental setup?

### Takeaway
Two English in-corpus benchmarks, 5 folds, mean ± SD over folds. No seed information, no significance test, and the validation split is mentioned but never defined.

### Cited Findings
- **IEMOCAP**: 4 classes (angry, happy, neutral, sad), *excited* merged into *happy*; leave-one-session-out 5-fold, "each session serves as the test set in turn"; 10 speakers, 5 sessions, about 12 h — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- **CREMA-D**: 7,442 clips, 91 actors, all 6 classes, "5-fold cross-validation" — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- **Metrics**: WA (overall accuracy) and UA (mean per-class accuracy), averaged over folds; no F1 — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- **Variance**: "standard deviations across 5 folds" in the tables — [Tables I-IV](https://arxiv.org/pdf/2607.25289)
- **Students** (64-dim log-Mel input): LightSERNet+ "LSP+" 0.78 M; MobileNetV3 "MNv3" 1.52 M; EfficientNet-B0 "EB0" 4.01 M; ResNet18 "R18" 11.7 M — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- **Baselines**: No KD (cross-entropy only), vanilla KD, DKD, CKD (KL averaged over several temperatures), RKD (distance and angle); same training configuration; method-specific hyperparameters left at the original papers' defaults — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)

### Inferences
- IEMOCAP leave-one-session-out is speaker-independent by construction for the test set.
- Baselines at defaults versus an AMRD whose alpha_geom, T and nu were swept is a tuning asymmetry in AMRD's favour.

### Gaps
- Not stated: IEMOCAP utterance count; whether CREMA-D folds are speaker-independent; how the validation set is built and whether it shares speakers with train; number of seeds; what the "+" in LightSERNet+ changes; any significance test.

## What are the results, transcribed?

### Takeaway
AMRD is numerically best in 7 of 8 student-dataset settings, by +0.04 to +2.94 UA points over the best single-teacher method. It loses on CREMA-D/MobileNetV3, where it is also below the no-KD student.

### Cited Findings
**Table I, IEMOCAP** (%, mean ± SD over 5 folds) — [Table I](https://arxiv.org/pdf/2607.25289)

Teachers: WavLM WA 58.93±3.2, UA 59.86±1.9; data2vec (D2V) WA 64.76±4.6, UA 65.19±5.4.

| Teacher | Method | LSP+ WA | LSP+ UA | MNv3 WA | MNv3 UA | R18 WA | R18 UA | EB0 WA | EB0 UA |
|---|---|---|---|---|---|---|---|---|---|
| – | No KD | 48.60±4.1 | 49.53±2.8 | 41.13±3.2 | 41.46±2.8 | 47.40±3.5 | 50.58±2.8 | 46.56±2.6 | 45.67±4.8 |
| WavLM | KD | 49.55±2.2 | 50.54±4.3 | 44.21±2.8 | 43.86±3.1 | 46.94±3.6 | 50.01±3.5 | 47.29±2.2 | 46.85±2.7 |
| WavLM | DKD | 50.14±3.3 | 50.08±4.2 | 45.06±1.8 | 44.27±2.1 | 49.09±3.3 | 50.82±3.6 | 46.95±2.1 | 46.54±3.4 |
| WavLM | CKD | 49.25±2.3 | 50.28±3.4 | 44.05±1.7 | 43.65±2.3 | 51.13±2.8 | 51.45±2.0 | 47.52±2.2 | 47.21±3.8 |
| WavLM | RKD | 50.30±3.6 | 51.00±2.9 | 44.11±1.7 | 43.52±2.2 | 48.67±3.5 | 49.57±3.6 | 45.89±1.8 | 46.49±3.4 |
| D2V | KD | 48.69±2.5 | 50.01±4.3 | 43.02±1.2 | 42.62±2.3 | 50.12±1.2 | 50.91±2.4 | 45.85±1.6 | 46.54±4.1 |
| D2V | DKD | 48.59±3.8 | 50.52±3.6 | 43.20±2.2 | 43.07±2.2 | 49.93±1.5 | 51.22±3.5 | 46.00±2.1 | 46.34±4.7 |
| D2V | CKD | 49.23±2.7 | 51.44±3.8 | 42.77±2.2 | 42.47±2.9 | 50.38±1.6 | 50.56±3.1 | 46.35±1.8 | 47.37±2.2 |
| D2V | RKD | 48.31±0.9 | 52.26±0.7 | 43.15±1.7 | 42.75±2.3 | 47.46±2.0 | 49.70±3.3 | 45.18±3.0 | 46.81±3.8 |
| Both | **AMRD** | **51.41±1.1** | **52.30±2.3** | **46.27±2.1** | **47.21±3.4** | **51.31±0.4** | **52.65±1.6** | **47.97±1.7** | **48.49±2.6** |

**Table II, CREMA-D** (%, mean ± SD over 5 folds) — [Table II](https://arxiv.org/pdf/2607.25289)

Teachers: WavLM WA 71.76±2.2, UA 72.02±2.1; D2V WA 72.43±0.5, UA 72.84±0.5.

| Teacher | Method | LSP+ WA | LSP+ UA | MNv3 WA | MNv3 UA | R18 WA | R18 UA | EB0 WA | EB0 UA |
|---|---|---|---|---|---|---|---|---|---|
| – | No KD | 52.81±1.4 | 52.96±1.5 | 36.42±3.0 | 36.39±3.0 | 52.73±2.2 | 52.87±2.3 | 40.38±1.7 | 40.47±1.6 |
| WavLM | KD | 53.37±1.6 | 53.50±1.6 | 36.19±2.4 | 36.14±2.4 | 55.26±2.5 | 55.25±2.6 | 41.35±3.4 | 41.46±3.3 |
| WavLM | DKD | 53.15±1.4 | 53.39±1.2 | 35.46±2.2 | 35.30±2.2 | 54.87±2.5 | 54.97±2.7 | 40.76±1.6 | 40.73±1.5 |
| WavLM | CKD | 54.36±1.4 | 54.60±1.3 | 36.07±2.7 | 36.02±2.7 | 54.37±2.8 | 54.34±2.7 | 40.16±3.6 | 40.24±3.4 |
| WavLM | RKD | 53.52±1.3 | 53.53±1.3 | 36.46±2.1 | 36.32±2.2 | 54.02±2.9 | 54.15±2.9 | 39.45±2.0 | 39.53±1.9 |
| D2V | KD | 54.79±2.1 | 54.65±2.2 | 35.32±1.8 | 35.20±1.7 | 55.60±1.9 | 55.73±1.9 | 41.91±1.9 | 42.11±1.7 |
| D2V | DKD | 53.48±2.2 | 53.55±2.2 | **36.56±1.3** | **36.48±1.2** | 55.15±1.5 | 55.34±1.5 | 41.74±1.7 | 41.79±1.7 |
| D2V | CKD | 52.92±1.9 | 52.92±1.9 | 35.47±1.9 | 35.30±1.8 | 55.33±1.3 | 55.51±1.4 | 41.07±1.7 | 41.18±1.8 |
| D2V | RKD | 52.67±1.4 | 52.82±1.3 | 34.93±1.8 | 34.82±1.8 | 52.76±2.0 | 52.78±2.0 | 39.79±1.2 | 39.76±1.2 |
| Both | **AMRD** | **56.27±1.5** | **56.37±1.4** | 36.14±1.2 | 36.09±1.1 | **56.01±2.7** | **56.16±2.6** | **42.07±2.7** | **42.27±2.6** |

**Table III, ablation** (both teachers) — [Table III](https://arxiv.org/pdf/2607.25289)

| Weight | RSMD | IEMOCAP LSP+ WA | UA | IEMOCAP EB0 WA | UA | CREMA-D LSP+ WA | UA | CREMA-D EB0 WA | UA |
|---|---|---|---|---|---|---|---|---|---|
| Uniform | no | 51.12±1.0 | 52.02±2.2 | 46.92±1.6 | 47.45±2.5 | 54.40±1.0 | 54.50±1.1 | 39.58±2.4 | 39.75±2.4 |
| SVM | no | **51.56±1.1** | **52.45±2.2** | 47.58±1.7 | 48.12±2.6 | 55.60±1.3 | 55.70±1.4 | 41.32±2.6 | 41.51±2.6 |
| Uniform | yes | 51.28±1.0 | 52.18±2.2 | 47.24±1.7 | 47.78±2.5 | 55.00±1.1 | 55.10±1.2 | 40.25±2.5 | 40.42±2.5 |
| SVM | yes | 51.41±1.1 | 52.30±2.3 | **47.97±1.7** | **48.49±2.6** | **56.27±1.5** | **56.37±1.4** | **42.07±2.7** | **42.27±2.6** |

**Table IV, alpha_geom sensitivity** (UA %) — [Table IV](https://arxiv.org/pdf/2607.25289)

| alpha_geom | IEMOCAP LSP+ | IEMOCAP EB0 | CREMA-D LSP+ | CREMA-D EB0 |
|---|---|---|---|---|
| 0.00 | 52.45±2.2 | 47.58±1.7 (see inconsistencies) | 55.70±1.4 | 41.51±2.6 |
| 0.05 | **52.62±2.0** | 48.06±2.1 | 56.08±1.6 | 41.94±2.4 |
| 0.10 | 52.30±2.3 | **48.49±2.6** | **56.37±1.4** | **42.27±2.6** |
| 0.20 | 51.98±2.5 | 48.21±2.2 | 56.11±1.7 | 42.06±2.8 |
| 0.50 | 51.36±2.7 | 47.74±2.5 | 55.58±1.9 | 41.62±3.0 |

T in {2,4,6,8} and nu in {0.05,0.1,0.2} were also varied; the paper says only that results "remained stable", with no numbers (Sec. IV-D).

### Inferences
**Gains of AMRD, computed from Tables I-II** (percentage points; the best single-teacher method is picked separately per column)

| Setting | vs no KD: WA / UA | vs best single teacher: WA / UA | Best single (WA; UA) | vs best vanilla KD: UA |
|---|---|---|---|---|
| IEMOCAP LSP+ | +2.81 / +2.77 | +1.11 / +0.04 | WavLM-RKD; D2V-RKD | +1.76 |
| IEMOCAP MNv3 | +5.14 / +5.75 | +1.21 / +2.94 | WavLM-DKD; WavLM-DKD | +3.35 |
| IEMOCAP R18 | +3.91 / +2.07 | +0.18 / +1.20 | WavLM-CKD; WavLM-CKD | +1.74 |
| IEMOCAP EB0 | +1.41 / +2.82 | +0.45 / +1.12 | WavLM-CKD; D2V-CKD | +1.64 |
| CREMA-D LSP+ | +3.46 / +3.41 | +1.48 / +1.72 | D2V-KD; D2V-KD | +1.72 |
| CREMA-D MNv3 | **−0.28 / −0.30** | **−0.42 / −0.39** | D2V-DKD; D2V-DKD | −0.05 |
| CREMA-D R18 | +3.28 / +3.29 | +0.41 / +0.43 | D2V-KD; D2V-KD | +0.43 |
| CREMA-D EB0 | +1.69 / +1.80 | +0.16 / +0.16 | D2V-KD; D2V-KD | +0.16 |

- Mean UA gain over no KD: +3.35 (IEMOCAP), +2.05 (CREMA-D). Mean UA gain over best single teacher: +1.32 and +0.48.
- **Where AMRD does not win**: CREMA-D MNv3 (below no KD, D2V-DKD, WavLM-KD and WavLM-RKD in UA); IEMOCAP LSP+ UA is a tie (+0.04); within the ablation, SVM-only beats full AMRD on IEMOCAP LSP+ (52.45 vs 52.30), and alpha_geom=0.05 beats the default there (52.62).

**Gains over uniform averaging, computed from Table III** (UA points)

| Setting | Uniform vs no KD | Full AMRD vs uniform | SVM only vs uniform | RSMD only vs uniform | RSMD added to SVM |
|---|---|---|---|---|---|
| IEMOCAP LSP+ | +2.49 | +0.28 | +0.43 | +0.16 | −0.15 |
| IEMOCAP EB0 | +1.78 | +1.04 | +0.67 | +0.33 | +0.37 |
| CREMA-D LSP+ | +1.54 | +1.87 | +1.20 | +0.60 | +0.67 |
| CREMA-D EB0 | **−0.72** | +2.52 | +1.76 | +0.67 | +0.76 |

- On IEMOCAP, plain uniform two-teacher KD already gives most of the gain over no KD (2.49 of 2.77 for LSP+; 1.78 of 2.82 for EB0).
- On CREMA-D EB0, uniform averaging (39.75) is worse than no KD (40.47) and worse than vanilla KD from either teacher (41.46, 42.11). The paper does not comment on this. AMRD's largest ablation gain is therefore against an unusually weak uniform baseline.
- Uniform averaging beats the best single-teacher UA in only 1 of 4 settings (IEMOCAP EB0, 47.45 vs 47.37).

### Gaps
- No per-fold results, per-class results or confusion matrices, so no paired test can be done.

## Which baselines and comparisons are present or missing?

### Takeaway
A plain-CE baseline exists for all 8 settings. Uniform multi-teacher averaging exists only in the ablation, for 2 of 4 students. No other adaptive weighting method is compared at all.

### Cited Findings
- No-KD baseline is trained with cross-entropy only — [Sec. IV-A; Tables I-II](https://arxiv.org/pdf/2607.25289)
- Uniform two-teacher KD appears only in Table III, for LSP+ and EB0 — [Table III](https://arxiv.org/pdf/2607.25289)
- AMRD is the only multi-teacher row in Tables I-II — [Tables I-II](https://arxiv.org/pdf/2607.25289)
- Entropy and softmax margin are argued against in prose — [Sec. III-A](https://arxiv.org/pdf/2607.25289)
- Cosine routing (Bijoy et al., Interspeech 2025, multilingual SER) is criticised in prose: it "selects the teacher the student already agrees with", "can reinforce existing predictions rather than prioritizing the most reliable source", its teacher and student have the same architecture (~95 M, no compression), and transfer is logit-only — [Sec. II-B](https://arxiv.org/pdf/2607.25289)

### Inferences
- There is no experimental evidence that SVM weighting beats entropy/confidence, cosine or CA-MKD weighting. CA-MKD is neither compared nor cited (absent from the 38 references). The criticisms of entropy and cosine are arguments, not results.
- Tables I-II compare two teachers against one, so they mix "more teachers" with "AMRD". Only Table III separates them.
- DKD/CKD/RKD were not run with two teachers, and SPKD/CKA (closest to RSMD) were not run.

### Gaps
- Uniform results for MNv3 and R18 are not reported, so the ablation is missing for the largest claimed gain (MNv3 IEMOCAP, +2.94).

## Do teachers share label space, language and data with the student? Is multilingual or cross-corpus covered?

### Takeaway
Yes, they share everything. Each experiment uses one English corpus for both teachers and the student. Nothing multilingual or cross-corpus is tested; the paper lists it as future work.

### Cited Findings
- Both teachers are fine-tuned per fold on the same dataset and classes as the student — [Sec. IV-A](https://arxiv.org/pdf/2607.25289)
- "All experiments use an in-corpus setting where training and test data come from the same dataset. Cross-corpus and cross-language evaluations ... would require careful handling of label-set and recording-condition mismatches, which we leave for future work." (lightly condensed) — [Sec. VI](https://arxiv.org/pdf/2607.25289)
- Only two teachers are tested; larger and more diverse pools are left for future work — [Sec. VI](https://arxiv.org/pdf/2607.25289)

### Inferences
- AMRD's teachers differ in *architecture and pre-training* and are each competent on every clip. In MTKD4SER they differ in *language/corpus expertise*, so on a given clip one teacher is usually out of domain. The paper gives no evidence for that case.
- A per-batch scalar cannot express per-clip language expertise, and a teacher that collapses to one class on foreign speech is maximally "coherent", so coherence would not flag it.
- RSMD is the more portable part: it is label-free and handles different feature sizes. Its measured effect is −0.15 to +0.76 UA. With uniform teacher averaging, though, it would also copy the out-of-domain teacher's similarity structure, so it would need per-language masking.

### Gaps
- None in the paper beyond the stated limitation; transfer to EN+FR is untested.

## How strong is the evidence, and what are the weaknesses?

### Takeaway
KD over no KD is reasonably supported in some settings. AMRD over the best single teacher is within fold noise everywhere, and AMRD over uniform averaging is small on IEMOCAP. By simulation, the SVM score as written gives nearly 50/50 weights whatever the teacher quality, so the claimed mechanism is doubtful.

### Cited Findings
- UA standard deviations over folds range from 0.7 to 4.8 points for IEMOCAP students, and are 1.9 and 5.4 for the IEMOCAP teachers — [Table I](https://arxiv.org/pdf/2607.25289)
- The headline claim is "matches or exceeds the best single-teacher baseline in seven of eight student-dataset settings ... with gains of up to 2.9% accuracy" — [Sec. I](https://arxiv.org/pdf/2607.25289)
- The authors attribute the RSMD drop on IEMOCAP LSP+ to that student's limited capacity — [Sec. IV-C](https://arxiv.org/pdf/2607.25289)

### Inferences
**Noise.** Rough Welch t = difference / sqrt((SD1² + SD2²)/5), treating folds as independent and unpaired. This is only indicative: a paired test on the same folds could be tighter, but per-fold data is not given.
- AMRD vs best single teacher: t is at most 1.6 in all 16 columns, so none is distinguishable from noise this way. IEMOCAP MNv3 UA (+2.94) has t≈1.6; CREMA-D EB0 (+0.16) t≈0.1.
- AMRD vs no KD: clearest on CREMA-D LSP+ (t≈3.7) and IEMOCAP MNv3 (t≈2.9); weak on IEMOCAP EB0 and R18 UA (t≈1.2-1.4).
- AMRD vs uniform (UA): t≈0.2 and 0.6 on IEMOCAP; ≈2.3 (LSP+) and ≈1.6 (EB0) on CREMA-D.
- In the paper's favour: the direction is consistent (7 of 8 settings; SVM beats uniform in 4 of 4), and "best of 8 single-teacher methods" is a demanding comparator. But the settings share folds, teachers and data, so they are not independent.
- No seeds are reported, so training randomness is not separated from fold variation.

**The SVM score barely discriminates (researcher's simulation, synthetic logits, not the paper's code).** scikit-learn `OneClassSVM(kernel="precomputed", nu=0.1)`, B=16, following Eq. 1-3; C = 4 and 6; synthetic teachers with accuracy 0.95, 0.65 and chance; with and without a common logit offset.
- The weight of a 95%-accurate teacher against a 65%-accurate one averaged 0.499-0.501, and stayed within 0.485-0.516 over all batches. A chance-level but confident teacher scored the same as a good one.
- Dividing decision values by ||w|| (true signed distance) widened the range only to about 0.45-0.55, still averaging 0.50. An RBF kernel gave 0.497-0.502. (60 paired batches per configuration; both teachers had the same logit offset. Teachers with different offsets or noise could differ somewhat more: the largest gap between mean scores in any configuration implies a weight of about 0.53-0.55, and it tracked logit geometry, not accuracy.)
- Likely reasons: (1) a one-class SVM with a linear/cosine kernel separates data from the *origin*. Zero-centred logits from several classes surround the origin, so the solution is close to degenerate and all decision values are near 0. (2) Decision values are small, and Eq. 3 applies a softmax with no temperature. (3) Correctness never enters the score.
- Also contrary to the paper's intuition that tight clusters give "a high q_m": a teacher putting every clip in one class gave q≈0.00-0.01, because the boundary sits at the cluster.
- If the authors' implementation matches the text, SVM weighting ≈ uniform weighting, and the 0.4-1.8 point "SVM" gains would be mostly run-to-run variation or an undocumented implementation detail. The paper reports no weight values, so this cannot be checked from the paper. **Treat as a strong suspicion, not a proven flaw.** Real teacher logits may behave differently; it is cheap to test on cached logits.

**Selection risk.** Checkpoints are chosen on "validation UA", but the split is undefined, so test-set selection can be neither confirmed nor excluded. In Table IV the alpha_geom=0.10 row equals the main-table results, so the sweep was apparently scored on the same reported folds as the main tables; the default was best in 3 of 4 columns. That suggests hyperparameter choice on the evaluation folds.

**Teacher logits on training data.** Teachers are fine-tuned per fold and apparently distil on the same training clips, with no out-of-fold step mentioned. Overfitted teachers would give near-one-hot, uniformly coherent logits there, leaving little reliability signal.

**Low absolute scores.** AMRD students reach 47-53% UA on IEMOCAP against teachers at 60-65%; the CREMA-D gap is about 16-37 points. MNv3 at ~36% on 6-class CREMA-D and MNv3 and EB0 doing worse than the smaller 0.78 M model suggest under-trained or poorly suited students. Gains measured on weak students may not carry over to stronger pretrained ones.

**SVM cost.** About 0.3 ms per 16x16 fit on CPU in the simulation, so the "negligible" claim is plausible. The paper gives no timing.

**Inconsistencies in the text**
- Table IV, IEMOCAP EB0 at alpha_geom=0 reads 47.58±1.7. Table III gives that configuration (SVM, no RSMD) UA 48.12±2.6 and **WA** 47.58±1.7, so a WA value seems to have been pasted into a UA table. With 48.12, alpha_geom=0.05 (48.06) and 0.50 (47.74) would be *below* no relational loss, and RSMD's benefit at the default falls from +0.91 to +0.37.
- Sec. IV-B gives the CREMA-D MNv3 "UA range (34.82-36.56%)", but 36.56 is a WA; the UA maximum is 36.48.
- Fig. 1 labels the similarity matrix G = z1 z2ᵀ (cross-teacher); Eq. 1 defines it per teacher (Z̄_m Z̄_mᵀ).
- Table IV's caption calls alpha_geom "geometric-mean weights", a term used nowhere else; Sec. IV-D's heading is still in red. Both look like leftovers from an earlier draft.
- "2.9% accuracy" in the contributions is 2.94 *UA percentage points* in a single setting.
- Ref. [18], cited for FitNets, is actually "Training very deep networks" (Srivastava et al.).

### Gaps
- Learned weight distributions, per-fold numbers, seeds, validation split and T/nu sweeps are all unreported.

## Is code or are weights released? Is there a published venue?

### Takeaway
None found. The paper has no code or weights link, and searches found neither a repository nor a venue version.

### Cited Findings
- The PDF contains no code, repository or project URL — [full text](https://arxiv.org/pdf/2607.25289)
- The Hugging Face paper record (checked 2026-12-29) lists 0 linked models, 0 datasets and 0 Spaces and has no GitHub field — [HF paper page](https://huggingface.co/papers/2607.25289)

### Inferences
- GitHub repository searches for the arXiv id, "AMRD distillation" and the title phrase returned 0 results, and two web searches found only the arXiv and HF pages. The method would have to be re-implemented; the SVM details above are the main ambiguity.

### Gaps
- arXiv's listing page (comments, later versions) and Semantic Scholar were not reachable from this session, so a v2, an "accepted at" comment or citing papers could have been missed.
