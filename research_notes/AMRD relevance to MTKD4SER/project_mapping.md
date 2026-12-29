# AMRD (arXiv:2607.25289) mapped onto the MTKD4SER project

Read this first:
- Links are relative to this file: `../../` is the repo root. `notes:NNN` = line NNN of [autoresearch/notes.md](../../autoresearch/notes.md). `paper` = the extracted text at `/tmp/claude-0/s/429788501191/scratchpad/paper/paper.txt` ([arXiv](https://arxiv.org/abs/2607.25289)).
- UR (project) = unweighted recall = UA (paper). `UR_lang_mean` = mean of EN UR and FR UR. S*k*F*k* = IEMOCAP session k + CaFE fold k held out.
- Two evidence families, not interchangeable: **dev** screens (15-min budget, up to B021) and the later **held-out test** matrix (B022, B024–B029; 5 folds × 2 seeds, 10 epochs, matched update counts).
- Raw data, checkpoints, teacher caches and result JSONs are gitignored and absent from this checkout. All project numbers are as recorded in the notes and reports, not recomputed.

## 1. What is the current distillation design?

### Takeaway
Logit-only MTKD: per-clip, per-teacher KL, one EN and one FR teacher, oracle language routing, λ = 0.25, T = 5, batch 8, DistilHuBERT student, teacher logits cached once. AMRD's per-batch teacher weight is the shape of weighting CHANGE5 removed as a bug.

### Cited Findings
- Loss: `(1−λ)·CE + λ·mean_b Σ_k w[b,k]·T²·KL(teacher_k ‖ student)`, computed per (sample, teacher) — [distill.py:4-16](../../mtkd4ser/distill.py), [distill.py:27-31](../../mtkd4ser/distill.py)
- Routers: `language` (oracle on `language_id`), `uniform` (1/K), `cosine` (student–teacher logit cosine, softmax / 0.25), `confidence` (1 − normalised entropy at T = 1, softmax / 0.1) — [distill.py:47-112](../../mtkd4ser/distill.py), [config.py:47-52](../../mtkd4ser/config.py)
- Why CHANGE5 forbids batch-level reduction: the old loss multiplied batch-mean KL by batch-mean weight, so "a French clip in a 7 EN / 1 FR batch got 87.5% of its signal from the EN teacher", and on a 50/50 batch `language` was identical to `uniform` — [CHANGE5.md:7](../../changes/CHANGE5.md). CLAUDE.md makes it a rule: "never reduce KL or weights over the batch before combining them" — [CLAUDE.md](../../CLAUDE.md); repeated as a loop invariant — [program.md:31](../../autoresearch/program.md)
- CHANGE5 also fixed a flat router: confidence with tau = 1 gave "≈ 0.51 / 0.49 – effectively uniform", hence the sharpening tau — [CHANGE5.md:9](../../changes/CHANGE5.md)
- `--KD_TEACHERS` drops a teacher; `--KD_GATE label` drops a (clip, teacher) pair whose top-1 is wrong; a clip with no teacher gets plain CE — [distill.py:125-146](../../mtkd4ser/distill.py), [config.py:63-68](../../mtkd4ser/config.py)
- The cache stores **logits only**, `(N, 4)` per teacher, stacked to `(N, K, C)`, looked up by `idx`; teachers are deleted before student training — [teachers.py:128-160](../../mtkd4ser/teachers.py), [teachers.py:220-237](../../mtkd4ser/teachers.py), [pipeline.py:169-170](../../mtkd4ser/pipeline.py)
- `SERModel.forward` returns only logits; no path exposes features — [models.py:99-102](../../mtkd4ser/models.py)
- OOF teachers: a comma list of K checkpoints labels each clip with the teacher that never saw its speaker. A comma list therefore already means "OOF", not "several teachers for one language" — [teachers.py:35-57](../../mtkd4ser/teachers.py), [teachers.py:174-217](../../mtkd4ser/teachers.py)
- Best recipes: student = `ntu-spml/distilhubert`, LR 5e-5, batch 8, 15 min, language routing, λ 0.25, T 5 — [recipe_B.args](../../autoresearch/recipe_B.args). Teachers: EN wav2vec2-base (30 min), FR WavLM-base-plus (10 min), LR 3e-5, batch 8 — [recipe_A.args](../../autoresearch/recipe_A.args). FT control is the same student without teachers — [recipe_B_ftbase.args](../../autoresearch/recipe_B_ftbase.args)
- Later adopted: the **last-epoch** FR teacher as the default (B019) — notes:673-679. `recipe_B.args` still names the dev-selected `teachers_v1_FR.pth`, so the file lags that decision.
- Other students tried: wav2vec2-base 3 layers (30.8M), DistilHuBERT 1 layer (16.6M), MFCC-CNN (~0.3M, from scratch) — notes:77-79, 692-696, 127-128
- Train split on S1F1: 4,301 clips = 3,965 EN + 336 FR; dev 565 (481 + 84); test 1,169 (1,085 + 84) — [CHANGE2.md:44-46](../../changes/CHANGE2.md)

### Inferences
- With 336/4,301 FR clips and random batches, a batch of 8 holds 0.62 FR clips on average; 52% of batches have none and only 12% have two or more. At batch 16: 1.25, 27% and 36% (my binomial approximation).

### Gaps
- None material.

## 2. What are the headline results, and does MTKD help?

### Takeaway
MTKD does not beat label-only fine-tuning on the bilingual mean in any recorded setup. The one reliable gain is English, from frozen-Whisper teachers (+2.12 [+1.03, +3.30]), and French losses cancel it. Language routing is nominally best, but the router comparison is one fold and one seed.

### Cited Findings
Held-out **test**, five paired folds × seeds 42/43, DistilHuBERT. Intervals are paired fold/seed bootstrap 95%:

| Supervision | EN | FR | Mean | Δ mean vs labels |
| --- | --- | --- | --- | --- |
| Labels only | 62.13 | 67.40 | 64.76 | – |
| Two specialists, language-routed (B022) | 62.14 | 66.35 | 64.24 | −0.52 [−3.13, +1.69] |
| One bilingual teacher (B022) | 63.26 | 64.27 | 63.77 | −0.99 [−3.23, +1.14] |
| Frozen-Whisper heads, EN + FR (B024) | 64.24 | 64.58 | 64.41 | −0.35 [−3.49, +2.79] |
| Whisper + Oréau data (B025) | 64.45 | 65.52 | 64.98 | +0.22 [−3.56, +3.64] |
| EN Whisper logits + FR Whisper **features** (B026) | 64.01 | 60.00 | 62.01 | −2.76 [−5.66, +0.06] |

— [TECHNICAL_REPORT.md:166-177](../../TECHNICAL_REPORT.md); B026 row from [experiment_rankings.txt:26](../../autoresearch/reports/experiment_rankings.txt)

- The project's own conclusion: "No recipe improved the mean over human labels with an interval that excludes zero" — [TECHNICAL_REPORT.md:179](../../TECHNICAL_REPORT.md)
- B024 vs labels: EN +2.12 [+1.03, +3.30], FR −2.81 [−9.17, +2.81], accuracy +1.88 [+0.77, +3.26] — [whisper_distillation_report.txt:15](../../autoresearch/reports/whisper_distillation_report.txt)
- Newest result, not in the report table or the rankings file: B029 (joint CaFE + Oréau FR head) test 64.15 / 61.77 / 62.96; FR vs B024 −2.81 [−6.15, −0.42], "useful gain ruled out" — notes:966-967
- **Dev**, 5 folds × 2 seeds: MTKD vs FT −0.54 [−3.02, +1.93] — notes:548-552; with last-epoch FR teachers +0.28 [−1.96, +2.44] — notes:676
- Older one-seed test cross-fold: FT = MTKD = 62.85, Δ +0.00 [−4.59, +3.54] — [crossfold_report.txt:8-16](../../autoresearch/reports/crossfold_report.txt); superseded by the two-seed matrix — [TECHNICAL_REPORT.md:181](../../TECHNICAL_REPORT.md)
- Routing, **dev, S1F1**: language 0.683 (3 seeds) ≥ uniform 0.674 ≈ confidence 0.673 (1 seed each) — notes:95. Against the same seed: uniform −0.87, confidence −0.96 — [experiment_rankings.txt:107-108](../../autoresearch/reports/experiment_rankings.txt)

### Inferences
- "Language routing is best" is a weak claim: about 1 point, one fold, one seed, inside noise. The project itself says "within noise but consistent" (notes:75).
- No recorded run uses the `cosine` router after the CHANGE5 fix: it appears in neither notes.md nor the rankings. It is the method of Bijoy et al. that the project started from (`# Original paper method`, [CHANGE1.md](../../changes/CHANGE1.md)) and the one AMRD criticises.

### Gaps
- `results.tsv` and per-run JSONs are gitignored, so nothing could be re-derived.

## 3. Has something close to AMRD already been tried?

### Takeaway
The paper is **already cited** in the repo, as prior art, and an uncentred relational-KD control is already planned but not run. Adaptive weighting has been tested in four other forms, all null. Feature-level KD has been tested once, null. Relational or similarity-matrix KD, contrastive losses and an SVM/coherence score have never been run.

### Cited Findings
- Citation: "Adaptive relational KD for SER: https://arxiv.org/abs/2607.25289", and "adaptive multi-teacher relational KD all have precedents" — [recognition_hypotheses.txt:145-155](../../autoresearch/reports/recognition_hypotheses.txt). It is the only mention in the repo (grep for AMRD, 2607, RKD, relational, SVM, CREMA). notes.md does not discuss it.
- Planned experiment 9 (not run): distil teacher similarities between cross-corpus, same-label clips after removing class-by-corpus means, against "uncentered relational KD, ordinary supervised contrastive training" and shuffled similarities — [recognition_hypotheses.txt:99-107](../../autoresearch/reports/recognition_hypotheses.txt)
- Planned experiment 4 (not run): weight KD per clip by agreement between two Whisper heads, with a permuted-weight control — [recognition_hypotheses.txt:50-60](../../autoresearch/reports/recognition_hypotheses.txt)

| AMRD ingredient | Closest past run | Result |
| --- | --- | --- |
| Adaptive weight from the teacher's own output | B006 confidence router (dev, S1F1, 1 seed) | 0.6726, −1.0 vs B002 mean; weights near uniform (EN 0.53 / FR 0.47) because "each teacher is confident even on the other language's clips" — notes:72-74 |
| Drop an unreliable teacher | B014/B015 EN-teacher-only KD (dev, 5 × 2) | −0.60 [−2.55, +1.53] vs FT — notes:548-553 |
| Label-based reliability gate | B015 `--KD_GATE label` (dev, 5 × 2) | vs MTKD −0.07 [−1.58, +1.45] — notes:556 |
| Better teacher checkpoint | B019 last-epoch FR teacher (dev, 5 × 2) | vs MTKD +0.82 [−1.68, +3.59] — notes:674 |
| Feature-level transfer | B026 cosine match of pooled Whisper features, FR only (test, 5 × 2) | vs EN-only KD: FR −0.42 [−2.60, +1.56], mean −0.03 [−0.87, +0.85]; vs B024 logits: FR −4.58 [−7.61, −1.15] — [whisper_french_features_report.txt:10-11](../../autoresearch/reports/whisper_french_features_report.txt) |
| Several models for one language | D007 frozen-probe mixtures (dev, offline, **no student**) | EN +0.52 [−0.63, +1.59]; FR 0.00 / −4.17 — notes:797 |
| Very small from-scratch student | C002 vs C001 MFCC-CNN (dev, S1F1, 3 seeds) | −0.8 [−4.5, +2.8]; EN +2.8 [−0.1, +5.9]; FR −4.5 [−10.7, +1.8] — notes:150-151 |

- CA-MKD (label-aware per-sample multi-teacher weighting, arXiv 2201.00007) was named as the next step if dropping a teacher helped — notes:483-486. It did not.

### Inferences
- B026 is evidence against *point-wise* feature matching for FR, not against relational KD. RSMD needs no projector and transfers pairwise structure.
- Nobody has distilled from **two teachers of the same language** in this project. That is AMRD's actual setting (two teachers competent on the same data).

### Gaps
- `README.md`, `TECHNICAL_REPORT.md` and `changes/` do not mention the paper. The thesis source (`local/`) is not in this checkout, so I can't say whether the thesis cites it.

## 4. What is the bottleneck, and would AMRD address it?

### Takeaway
The recorded evidence points at what the teacher targets *say* on training clips (near-label-perfect, overconfident) plus tiny French data and few speakers. AMRD's weighting does not touch that. Its relational loss could in principle, but only with a teacher whose features are not themselves fitted to the training clips.

### Cited Findings
- Teachers mostly repeat the labels: fold-1 agreement with train labels EN 94.1%, FR 96.4% — notes:214-215; last-epoch FR teachers agree 1.000, confidence 0.998 on every fold — notes:678
- The simple "memorised FR soft labels" account was **rejected**: off-label mass at T = 5 is FR 0.503 vs EN 0.523 — notes:213-216
- Held-out-speaker (OOF) teachers do not fix it: EN 0.680 / FR 0.774 train accuracy with max-prob 0.964 / 0.948, "confident errors"; B013 −1.6 vs in-fold — notes:107-110
- Teacher ceiling: "further KD gains need a stronger EN teacher, not a better distillation trick" — notes:111. Later, a different EN teacher (frozen Whisper heads) did give the EN gain — notes:804-805
- Teacher quality did not pass through: specialists beat the bilingual teacher by 6.67 points on FR test, the student difference was +2.08 [−0.42, +5.52] — notes:747-748. "Teacher dev UR is not a usable proxy for student benefit here" — notes:971
- French data: 336 train clips from 8 speakers, 84 dev clips per fold; one FR dev clip = 1.2 points — notes:195, [CHANGE15.md:7](../../changes/CHANGE15.md)
- Student capacity is not the limit: 1-layer DistilHuBERT loses 4.90 but KD recovers nothing (−0.32 [−2.45, +1.73]) — notes:692-701
- The FR teacher scores 0.399 over the pooled (mostly English) train clips at max-prob 0.939 — notes:199

### Inferences
- **Weighting does not address the bottleneck.** With language routing each clip already goes to the only competent teacher. A coherence score uses no labels and no language information, so a teacher that is confidently wrong on foreign-language clips still looks coherent, the same failure as B006.
- **Relational loss, fine-tuned teachers:** if penultimate features have collapsed into class clusters on train clips, the teacher's similarity matrix is close to a "same label?" matrix and adds little beyond CE. This is untested here but cheap to check (section 6).
- **Relational loss, frozen Whisper:** more plausible, because the features never saw the labels. Whisper is also the only teacher with a reliable EN gain so far.

### Gaps
- Nobody has measured how label-like the teachers' feature geometry is on train clips.

## 5. How feasible is each AMRD idea here?

### Takeaway
SVM weighting is a small change that fits the logit cache but conflicts with the per-sample rule and with language routing, and as written in the paper it appears to be almost uniform. RSMD is a medium change, needs a new feature cache, and gives French almost no signal at batch 8.

### Cited Findings
- Paper, weighting: cosine similarity matrix of batch **logits** → one-class SVM (precomputed kernel, ν = 0.1) → mean decision value q_m → plain softmax over teachers, no temperature; one weight per teacher per batch; B = 16 — paper eq. 1–4
- Paper, RSMD: **penultimate features**, per-sample z-score + L2 → B×B Pearson matrix; MSE(student, teacher), averaged **uniformly** over teachers, α = 0.1; no projector — paper eq. 5–6
- Paper loss: αce = 1, αkd = 1, T = 4, vs the project's 0.75 / 0.25, T = 5 — paper §IV-A; [recipe_B.args](../../autoresearch/recipe_B.args)
- scikit-learn is already a dependency — [requirements.txt:22](../../requirements.txt)
- A working template for a train-only feature term exists: `french_trainer_factory` hooks the encoder output, looks targets up by `idx` and wraps `kd_objective`, with no package change — [whisper_french_features.py:16-106](../../autoresearch/studies/whisper_french_features.py)
- Loop rules: `distill.py`, `models.py`, `config.py` and the loss part of `pipeline.py` are editable; `tests/`, `data.py`, `checkpoints.py` and `rigor.py` are not — [program.md:14-28](../../autoresearch/program.md)

### Inferences

**(1) SVM coherence weighting**
- Files: a new `Router` in `distill.py`, `make_router`, `CHOICES["ROUTING"]`, a unit test. About 30–50 lines (my estimate). `Router.__call__` already receives everything needed, and cached logits suffice.
- Conflict 1: the paper's weight is constant over the batch, against the CHANGE5 rule. A compatible variant keeps the per-sample decision values d_m(i) instead of their mean.
- Conflict 2: `language` routing already assigns weight 1 or 0, so the score would have to *replace* it (back to cross-lingual mixing, about −1 point, 1 seed) or act among several teachers of one language, which the CLI can't express today.
- **Synthetic check I ran** (scratchpad only, scikit-learn, simulated logits, not the project's or the paper's; an independent QP solve matched the solver on small batches):
  - ν = 0.1, 2,000 varied simulated teachers at B = 16: batch weight differs from 0.5 by 0.013 median, 0.046 at the 99th percentile, 0.060 maximum. At B = 8: 0.0045, 0.019, 0.032.
  - In a separate run at B = 16, a confident teacher predicting **random classes** scored the same q as a correct one (+0.001 vs +0.001). One that put 80% of clips in one class scored higher (+0.042).
  - Reading: as specified, the weighting is close to uniform and does not detect wrongness. It would need a sharpening temperature, the CHANGE5 confidence-router problem again. The authors may use a different scaling that the paper doesn't state, so this is a reason to check, not proof that their result is wrong.

**(2) RSMD**
- Files: `models.py` (expose pooled features), `teachers.py` (a separate feature cache; the logit-cache key is pinned by tests and must not change), `distill.py` (loss), `pipeline.py` (lookup, loss, logging), `main.py`, `config.py` (opt-in flag, run-name suffix), tests, a CHANGE file. About 150–250 lines with tests, or about 100 as a study script on the B026 pattern (my estimates).
- Cache cost is trivial: 4,301 clips × 2 teachers × 768 floats ≈ 26 MB. For Whisper teachers the pooled 2048-d vectors are already computed by the A012/A013 kernels; the saved export I found covers French only ([joint_french_teacher.py:74](../../autoresearch/studies/joint_french_teacher.py)).
- Language: the paper's uniform average would make the student copy the FR teacher's geometry on EN clips. The consistent version uses teacher k only for pairs where both clips are in language k. At batch 8 only about 12% of batches then have any FR pair, so this is effectively an **English-only** loss unless batching changes.
- Batch size: RSMs are B×B, so they work at any size, including a short last batch; a batch of 1 must be skipped. Gradient accumulation does not enlarge the matrix.
- Per-sample rule: RSMD is pairwise by nature, so the rule does not apply literally. The language mask preserves its intent.

### Gaps
- Layer names for the pooled feature of Hugging Face classifiers were not verified (transformers is not installed here).
- I found no code link in the extracted paper text.

## 6. What is the smallest falsifiable experiment, and what is detectable?

### Takeaway
Start with an offline check of cached teacher outputs, which needs no training and can kill either idea. If RSMD survives, run one add-on arm with English as the primary metric. AMRD's own component effects on IEMOCAP (+0.2 to +0.7 UA) are below what this project can detect, so the realistic goal is to rule a useful gain in or out, not to confirm the paper.

### Cited Findings
- Paper ablation, IEMOCAP UA, fold sd about 2.2–2.6: SVM alone +0.43 (LSP+) / +0.67 (EB0); RSMD alone +0.16 / +0.33; both +0.28 / +1.04, all vs uniform two-teacher KD — paper Table III
- Protocol: hypothesis in notes.md before the run — [hypothesis-first/SKILL.md](../../.claude/skills/hypothesis-first/SKILL.md). Screen 3 folds × 1 seed on dev, discard if P(gain > 0) < 0.8, confirm on 5 folds — [program.md:97-100](../../autoresearch/program.md)
- `rigor.py` says KEEP if the 95% CI lower bound > 0 or P(gain > 0) ≥ 0.95 — [rigor.py:19-20, 123](../../autoresearch/rigor.py)
- Recorded noise: "about ±3 pt with 3 folds and about ±2.5 pt with 5" on UR_lang_mean — [program.md:100](../../autoresearch/program.md). EN only, 3 folds: ±1.5; FR: ±7.3 — notes:393. Between-fold sd of a gain is about 3× the seed sd — notes:272
- Tightest precedent, an added loss term on an otherwise identical recipe (B026 vs B027, test, 5 × 2): EN [−0.03, +1.16], mean [−0.87, +0.85], FR [−2.60, +1.56] — [whisper_french_features_report.txt:10](../../autoresearch/reports/whisper_french_features_report.txt)
- B024 kept no dev predictions or checkpoints, so `rigor.py` can't use it as a dev baseline — notes:951
- B029 set the precedent for a three-way verdict with a 2-point margin (supported / ruled out / unresolved) — notes:942

### Inferences
Detectable effect at 5 folds × 2 seeds (my estimate: fold differences from the reports, t-interval with 4 df, 80% power; each sd rests on five values, so treat as rough):

| Contrast | sd over folds | 95% half-width | Detectable |
| --- | --- | --- | --- |
| Mean UR, MTKD vs FT (B022) | 2.9 | ±3.6 | ~4.8 |
| EN UR, MTKD vs FT (B022) | 1.2 | ±1.5 | ~2.1 |
| Mean UR, added term (B026 vs B027) | 1.0 | ±1.2 | ~1.6 |
| EN UR, added term (B026 vs B027) | 0.5 | ±0.65 | ~0.9 |
| FR UR, added term (B026 vs B027) | 2.4 | ±3.0 | ~4.0 |

**Stage 0: offline, no student training.** Needs the cached logits (and teacher features) fetched from Kaggle.
- Weighting: compute q_m on real training batches. Drop the idea if weights stay within 0.45–0.55 on ≥ 95% of batches, or if q does not rank a teacher's own-language batches above the other language's.
- Relational: correlate each teacher's within-language similarity matrix on train clips with the same-label matrix, for fine-tuned and Whisper features. Drop a teacher whose matrix is almost fully explained by the labels.

**Stage 1: one arm, only if stage 0 passes.**
- Change: B024 recipe + same-language RSMD against frozen Whisper pooled features. One weight, fixed in advance.
- Screen: folds 1–3, seed 42, dev only. B024 needs re-running with dev predictions saved, so 6 jobs rather than 3.
- Primary: EN UR vs the same recipe without RSMD. Guardrails: FR UR and UR_lang_mean.
- Prediction taken from the paper: +0.2 to +0.7 EN. Label *exploratory/analogous*.
- Falsified if the 5-fold EN interval lies below +1, or the point estimate is ≤ 0. Secondary signal: student–teacher similarity-matrix correlation rises on **dev** clips.
- Control if it gains: teacher similarities shuffled within label, as already planned in experiment 9.

Alternatives considered:
- MFCC-CNN is closest to AMRD's from-scratch students, but its EN interval was about ±3 (3 seeds, 1 fold), so a paper-sized effect is invisible.
- A two-EN-teacher student (wav2vec2 + Whisper) is the only setup where AMRD's weighting has a real job, but it needs new CLI support and a uniform-weight control first.

### Gaps
- GPU cost is not estimated beyond precedent: a 10-run student arm took about 170 wall-min on 2×T4 (notes:831).

## 7. Can the paper's numbers be compared with the project's?

### Takeaway
The IEMOCAP task matches (4 classes, excited merged into happy, leave-one-session-out, UA = UR), so the numbers can sit side by side with caveats. The students, training data and validation split differ, so it is not a head-to-head. CREMA-D has no counterpart here.

### Cited Findings

| | AMRD (paper §IV) | MTKD4SER |
| --- | --- | --- |
| Classes | angry, happy + excited, neutral, sad | the same — [reformat_datasets.py:55-56](../../data_prep/reformat_datasets.py) |
| Folds | 5, leave-one-session-out | the same; 5,531 clips — [CHANGE2.md:22](../../changes/CHANGE2.md) |
| Dev | selection on "validation UA"; the split is not described | one held-out speaker from another session — [reformat_datasets.py:251-261](../../data_prep/reformat_datasets.py) |
| Metric | UA and WA, mean ± sd over folds | UR per language, paired bootstrap intervals |
| Student | 0.78–11.7M, log-Mel CNNs, no distilled SSL backbone | 23.7M pretrained DistilHuBERT, trained on EN + FR |
| Teachers | data2vec Large + WavLM Base+, same data | one per language |
| Seeds | none stated | 2 per fold |

- Paper IEMOCAP UA: teachers WavLM 59.86, data2vec 65.19; AMRD students 47.21–52.65; no-KD students 41.46–50.58 — paper Table I
- Project IEMOCAP **test** UR: label-only student 62.13, Whisper-KD student 64.24, EN wav2vec2-base teacher 69.08, pooled bilingual WavLM Base+ teacher 68.90 — [bilingual_control_report.txt:10-29](../../autoresearch/reports/bilingual_control_report.txt), [whisper_distillation_report.txt:10-12](../../autoresearch/reports/whisper_distillation_report.txt)
- AMRD cites Bijoy et al. (cosine routing, multilingual) and criticises it: it "can reinforce existing predictions", uses same-size students and is logit-only — paper §II-B. The project discusses the same work — notes:741

### Inferences
- The project's label-only student is about 9.5 points above AMRD's best student and near its better teacher. That reflects pretraining and size, not a better distillation method, and should be worded that way.
- The same backbone (WavLM Base+) scores 59.86 there and 68.90 here. The recipes differ (the project's also saw French, with a different head and learning rate), so small cross-paper gaps mean little.
- Thesis use: (a) related work: relational, adaptive MTKD for monolingual SER, which lists cross-language evaluation as future work, the gap this project covers; (b) a contrast case: AMRD reports gains without paired tests, while the project's paired bilingual tests find none on the mean.
- Treat AMRD's gains as suggestive. Component effects are 0.2–0.7 UA on IEMOCAP against fold sds above 2, with no significance test in the text. Also, Table IV's EB0 IEMOCAP entry at α = 0 is 47.58, which equals Table III's **WA** for that setting (its UA is 48.12), so the RSMD gain on EB0 looks like 0.37 rather than 0.91.

### Gaps
- Per-language accuracy (the paper's WA) for the project's test runs is not in the committed reports; the reported accuracy pools EN and FR.
- No committed MFCC-CNN **test** result exists. Its dev EN UR on S1F1 is 0.541 (notes:146), the nearest thing to AMRD's small from-scratch students.
