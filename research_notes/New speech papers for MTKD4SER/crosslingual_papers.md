# Cross-lingual SER, contrastive alignment and evaluation leakage

Written 2026-12-29. Paper claims come from the PDFs, with key tables checked on the page images. "Repo" means files in `/home/user/mtkd4ser`. Labels used below: **[paper]** stated by the paper, **[code]** read in the authors' released code, **[computed]** calculated here, **[inference]** my judgement, **[snippet]** seen only in a search-result summary because the page was unreachable.

Ranking for this project:

| Rank | Item | Verdict |
|---|---|---|
| 1 | Leakage checks prompted by these papers (Oréau text shortcut, IEMOCAP scripts, CaFE sentences) | TEST NOW |
| 2 | 2612.17185 End-of-turn transfer | CITE ONLY (adopt its evaluation design) |
| 3 | 2606.06200 Zero-shot cross-lingual SER | WORTH TRYING LATER (cheap frozen-feature test, low odds) |
| 4 | 2607.02920 CLeaD depression | CITE ONLY |
| 5 | 2611.17686 Sentence meaning in S3Ms | CITE ONLY |
| 6 | 2611.29040 SER across languages | CITE ONLY |

## Paper A: 2611.29040, Speech Emotion Recognition Across Languages

**1. Identity.** "Speech Emotion Recognition Across Languages: Prosodic Patterns and Self-Supervised Learning". Geng Tianqi, Han Zhichen, Feng Hui, Yuan Jiahong, Richmond Korin, Li Yuanchao. v1, 21 Nov 2026. No venue stated. The [code repo](https://github.com/zhan7721/Crosslingual_SER) describes itself as the code of "Cross-lingual Speech Emotion Recognition: Humans vs. Self-Supervised Models" (2409.16920), so this looks like an extended version of that paper [inference]. — [arXiv 2611.29040](https://arxiv.org/abs/2611.29040)

**2. Check of the user's note.**
- "Monolingual, cross-lingual and transfer-learning SER": correct (§2.3.1).
- Languages: Mandarin (ESD, 10 speakers), German (PAVOQUE, **one** male actor), English (IEMOCAP, plus ZED for diarization). **No French.** English appears only as a transfer target in Table 6; there is no result for the English wav2vec2 model or for transfer from English (§2.1, Table 6).
- "Frame-level Speech Emotion Diarization": partly correct. The model was scored on only **24 ZED utterances** (8 x 3 emotions, neutral excluded) and lost to humans: EDER 38.2 vs 32.1 (CN) and 28.2 (DE) (§2.4.3, Table 9).
- "WavLM-Large and monolingual wav2vec 2.0-Base": correct, but WavLM-Large is used only for diarization. All SER numbers are wav2vec2-base.
- "Mixed-effects modelling over semitone f0, intensity variance and speech rate": wrong for intensity. The authors did not run that model because the ANOVA was not significant ("the mixed-effects model did not proceed", §3.1.2). It was run for f0 mean/min/max and speech rate.

**3. Method.** Frozen wav2vec2-base, one layer at a time, head 768 -> 4, cross-entropy, lr 1e-4, weight decay 1e-5, batch 32, 100 epochs, patience 10. Then LoRA (8, alpha 16, dropout 0.1), bottleneck adapter (reduction 16) and weighted gating, batch 16. 1,600 train, 200 validation, 200 test clips per corpus, 5 folds. Repo examples use layer 6.

**4. Evidence.**
- Best cross-lingual UA: CN->DE 62.8 frozen, 70.7 with LoRA+BA+WG. DE->CN 52.2 frozen, 58.5 with LoRA, 56.0 with all adapters. Transfer to English: 65.5 -> 67.7 (CN model), 62.4 -> 66.0 (DE model). Two-stage fine-tuning: 98.8 -> 98.9 and 87.5 -> 85.8, so no gain (Table 6).
- Layers (read off Figure 6, approximate): in-language accuracy is flat over layers 3-9, then falls sharply at 11-12 (CN about 0.90 to 0.53). Cross-lingual peaks early, at layers 3-4 (CN->DE about 0.63; DE->CN about 0.52, with a second bump at layer 10).
- In English, emotion had **no** significant effect on f0 mean, min, max, intensity SD or speech rate (Tables 1-5).
- No seeds, variance or intervals for model results. "Randomly selected" test clips. The released splits are speaker-disjoint for ESD and IEMOCAP, but **98-100% of ESD test sentences also occur in training** in every fold (e.g. 157 of 160 in fold 0) [computed from `split_id/`, assuming ESD's numbering of 350 parallel sentences per emotion]. PAVOQUE has one speaker, so its 98.9% cannot be speaker-independent.
- The paper says only improvised IEMOCAP utterances were used (§3.2.2). The released IEMOCAP test splits contain 88-118 scripted clips out of 200 [computed].

**5. Use here.** Independent support for reading middle layers of a frozen encoder. Nothing new to build: LoRA-style tuning does not shrink the deployed model, and two-stage tuning did not help.

**6. Hypothesis.** None warranted.

**7. Verdict: CITE ONLY.** No French, no variance, and a layer finding the project already has.

## Paper B: 2606.06200, Emotion-discriminative Representations for Zero-Shot Cross-lingual SER

**1. Identity.** "Learning Emotion-discriminative Representations for Zero-Shot Cross-lingual Speech Emotion Recognition". Jinyi Mi, Ding Ma, Tomoki Toda (Nagoya). v1, 4 Jun 2026. The PDF does not name a venue; "Interspeech 2026" is the user's claim, not verified. — [arXiv 2606.06200](https://arxiv.org/abs/2606.06200)

**2. Check of the user's note.**
- "Emotion-discriminative alignment for zero-shot transfer": correct. The note omits the second half, a speaker-adversarial loss.
- "Applicable to aligning IEMOCAP and CaFE/Oréau": not shown. English is **MELD**, not IEMOCAP. **CaFE is used**; Oréau is not. The setting is zero-shot (no target-language data), whereas this project has labelled French.

**3. Method (exact).**
- Encoder: wav2vec2-base pretrained in the *source* language, tuned with LoRA + bottleneck adapter + weight gating. h = mean pool of the output (768-d). **The contrastive loss acts directly on h with cosine similarity. No projection head is described.**
- Loss (Eq. 8): for anchor i, positives P(i) = same emotion, any language; weight w = 2.5 (lambda) if the languages differ, else 1. L_SupCLR = -(1/|I|) sum_i [ sum_p w_ip log( exp(cos(h_i,h_p)/tau) / sum_{a != i} exp(cos(h_i,h_a)/tau) ) / sum_p w_ip ].
- Total: L = L_CE + 1.0 L_SupCLR + 0.3 L_SpkAdv. Speaker branch: gradient reversal -> linear -> ReLU -> dropout -> linear.
- Batch: 3 languages x 4 emotions x 3 clips = **36**.
- **Not stated:** tau, learning rate, epochs, dropout, speaker-head width, reversal strength, seeds, and whether the CE-only baseline uses the same batch sampler. An exact re-implementation is therefore impossible.

**4. Evidence (Table 2, UAR).**

| Target | CE, all languages (Baseline 2) | + SupCon | + speaker adversarial | Both | Target-trained bound |
|---|---|---|---|---|---|
| EN->FR | 70.83 | 75.00 | 72.92 | 77.08 | 87.50 |
| CN->FR | 79.17 | 83.33 | 79.17 | 85.42 | 89.58 |
| DE->FR | 68.75 | 72.92 | 70.83 | 75.00 | 81.25 |
| Average of 9 | 73.21 | 80.11 | 76.86 | 82.26 | 91.92 |

- **The French test set has 42 clips.** Every French UAR in the table is an exact multiple of 1/48, as expected from 12/12/6/12 clips per class [computed]. A gain of 4.17 points is therefore two clips (or one neutral clip). The unpaired standard error of a 75% UAR on such a set is about 7 points [computed].
- 420/42/42 equals 10/1/1 CaFE actors (42 four-class clips each), so the French test may be a single actor. Speaker independence is not stated.
- "Significantly outperform" is claimed with no test, seeds or intervals.

**5. Use here.** The loss could be added to `distill.py`/`pipeline.py` as an opt-in flag, plus a language x emotion batch sampler; no inference cost. Contrastive training is not yet tested here (only planned as a control in `recognition_hypotheses.txt`, item 9). Fit is doubtful: the method builds a shared space, while the project found per-language Whisper heads beat a shared head by 3.61 points. Effort: about a day for frozen features, more for the student.

**6. Hypothesis (cheap, low prior).** On cached frozen features, CE + language-weighted SupCon beats CE **with the identical sampler and head** on French UR. Predicted effect 0 to +2, basis: the paper's +4.2 to +4.9 French average, discounted for noise, zero-shot setting and possible sampler confound. Disproved if the paired mean over all six CaFE folds and at least 5 seeds is <= 0. Detectability is poor: the project's French intervals are typically +/-5 to 7. CPU-testable on CaFE + CREMA-D/RAVDESS, sweeping tau in {0.07, 0.1, 0.2}, selected on dev.

**7. Verdict: WORTH TRYING LATER.** The only paper here with a recipe tested on CaFE, but its French evidence is two to three clips.

## Paper C: 2607.02920, CLeaD layer-wise depression detection

**1. Identity.** "Layer-wise Cross-Lingual Depression Detection from Speech: Analysis with Contrastive Alignment". Pattanayak, Kang, Chou, Kadiri, Narayanan (USC). v1 3 Jul 2026, v2 24 Nov 2026 (v2 used). No venue stated. Binary depression, not emotion. — [arXiv 2607.02920](https://arxiv.org/abs/2607.02920)

**2. Check of the user's note.**
- "Frozen WavLM + 128-dim head, joint SupCon + CE": correct in the text (§III-D). The released layer-ablation and sweep code uses `proj_dim=256`; the leave-one-speaker-out code uses 128 [code].
- "Balanced bilingual batches": the *pool* is balanced 50/50 by subsampling English. The code then uses a plain shuffled loader, so batches are balanced only on average [code].
- "Base-Plus outperformed Large across all layers in cross-lingual transfer": **overstated.** It holds for CLeaD into Mandarin. Large beats Base-Plus for LR (0.521 vs 0.408) and SVM (0.475 vs 0.420) in ZH->EN, and for LR, SVM and GRU in MIX->EN (Table III). In the paper's own primary metric, CLeaD is better with Large (0.691) than Base-Plus (0.640) (Table V).
- "Peaking at layers 7-8": weak. Only layers 6-9 were tested, F1 peaks at 8 for CLeaD but at 9 for the CE version, and recall is counted over **5 depressed speakers** (Table IV).
- "Segment-level splits inflated F1 from 0.628 to 0.856": correct (Table I; monolingual logistic regression, layer 6, 3 s chunks with 50% overlap). AUC 0.706 -> 0.933. English 0.481 -> 0.747. Scaling leakage < 0.001.

**3. Method (exact).** Mean-pooled frozen layer (768-d) -> Linear 256 -> BatchNorm -> ReLU -> Dropout 0.3 -> Linear 128 -> L2 norm = z. Classifier on z: 128 -> 64 -> ReLU -> Dropout 0.2 -> 2. L = 0.5 SupCon + 0.5 class-weighted CE, tau = 0.1. AdamW lr 1e-3, weight decay 1e-4, one seed (42). 100 epochs at batch 32 (ablation) or 5 epochs at batch 128 (leave-one-speaker-out). The code multiplies SupCon by tau/base_tau = 0.1/0.07 = 1.43, which Eq. 4 omits [code]. — [repo](https://github.com/anishxa/wavLM_crosslingual_depressiondet_clead)

**4. Evidence.**
- Primary result, 52 Mandarin speakers: CLeaD 0.640 vs CE-only 0.622 speaker F1. **Plain linear SVM 0.762 and logistic regression 0.714 beat both** (Table V).
- The repo's own output shows CLeaD with *lower* speaker accuracy than CE-only (65.38% vs 67.31%, i.e. 34 vs 35 of 52) and lower segment AUC (0.654 vs 0.690). — [repo](https://github.com/anishxa/wavLM_crosslingual_depressiondet_clead)
- **That comparison is monolingual.** `run_loso_modma.py` loads only the Mandarin features, so the headline 0.640 vs 0.622 says nothing about cross-lingual alignment [code].
- Where both languages are trained (MIX->ZH), SupCon minus CE in F1 is -0.010, +0.066, +0.086, -0.073 at layers 6, 7, 8, 9. MIX->EN: -0.010 (Tables III, IV). No consistent sign.

**5. Use here.** The head is easy to copy, but the paper is evidence *for* a linear head on frozen features, which the project already uses. The leakage numbers are a good citation for speaker-disjoint splits, which the project already enforces.

**6. Hypothesis.** Covered by Paper B's test; use this head as the second arm.

**7. Verdict: CITE ONLY.** Cite the leakage ablation; the contrastive gain is not established.

## Paper D: 2611.17686, Sentence meaning in multilingual speech encoders

**1. Identity.** "What Do Multilingual Self-Supervised Speech Encoders Know About Sentence Meaning?" Kevin Krahn, Eric Fosler-Lussier (Ohio State). v1 13 Nov 2026, v2 1 Dec 2026 (v2 used). No venue stated. — [arXiv 2611.17686](https://arxiv.org/abs/2611.17686)

**2. Check of the user's note.**
- "Entanglement inflates probing accuracy on small-speaker datasets": the paper says **single-speaker** corpora (Bible, one speaker per language), not small-speaker ones. It is inferred by comparing two corpora that also differ in domain, and FLEURS lacks speaker IDs, "preventing a clean separation of speaker confounds" (Limitations).
- "A validation risk for CaFE and IEMOCAP": **not in the paper.** It studies sentence retrieval, never emotion. Speaker-disjoint splits already block the mechanism it describes. The real risk here is shared *text* (see the leakage question below).

**3. Method.** Linear map from a pooled frozen layer to SONAR text embeddings, contrastive loss with scale 20, AdamW 3e-3, batch 512. Useful detail: single-query attention pooling initialised to zero, so it starts as mean pooling and adds only 3d parameters (Eq. 2).

**4. Evidence.**
- Attention vs mean pooling, FLEURS top-1: MMS-1B 26 -> 44, w2v-BERT-2.0 36 -> 52, WavLM Base+ 13 -> 17; little change for ASR-tuned encoders (Fig. 4).
- ASR training sharply raises sentence content: OmniASR-7B 30% -> 76% (CTC) and 82% (LLM) (§4).
- Bible monolingual scores exceed FLEURS (WavLM 48 vs 13), while multilingual and held-out-language probes collapse. Seed SD 0.09-0.48 points (Table 4).

**5. Use here.** The ASR result matters: Whisper is ASR-trained, so its frozen features probably expose sentence content more than wav2vec2 or WavLM do, making it more able to exploit text shortcuts [inference]. The pooling gain is for sentence meaning and was marginal on ASR-tuned encoders, so it is not a reason to expect gains on Whisper.

**6. Hypothesis.** See H1 and H2 below.

**7. Verdict: CITE ONLY.** Motivates text-overlap checks; no recipe for emotion.

## Paper E: 2612.17185, End-of-turn benchmark gains only partly transfer

**1. Identity.** "Benchmark Gains in End-of-Turn Detection Only Partly Transfer: Seven Training Sources Tested on Independent Calls". Amro Eid (Neuvox Inc.), single author. v1, 10 Dec 2026. No venue stated. — [arXiv 2612.17185](https://arxiv.org/abs/2612.17185)

**2. Check of the user's note.**
- "In-domain gains often fail to transfer across recording conditions": partly correct. The lead over **one** task-call corpus vanished (+388 ms [86, 675] on the benchmark, -48 ms [-192, 13] on independent calls at the 5% budget). Leads over casual and meeting corpora mostly persisted. The independent test changes recording, speakers and interaction partner "at once" (§2), so recording conditions are not isolated.
- "Supports speaker- and corpus-disjoint testing": corpus-disjoint yes. Speaker-disjointness was not tested; the paper notes speakers can recur across its test calls.

**3. Method worth copying.** (a) One architecture, one frozen external test, decision rule written beforehand. (b) A **difference-of-differences** with its own interval: does arm A's lead over B change between the in-domain and external sets? For SpokenWOZ +436 ms [148, 785]. (c) A matched-recipe rerun with three seeds after the main result.

**4. Evidence.** 4,303 turns, 208 conversations, conversation bootstrap. Single runs of the same source differed by up to 171 ms at 5%. On new rows from the *same* benchmark the lead returned (+258 ms [105, 418]), so "a fresh split of the same benchmark is not an independent test" (§8). Synthetic speech was the worst training source.

**5. Use here.** The project picks recipes on IEMOCAP/CaFE dev and tests on the same corpora, while the product hears tab audio. Add a frozen external set (e.g. CREMA-D and RAVDESS for English) scored once per finalist, reported next to the in-domain result. Touches `autoresearch/rigor.py` and `--TRAINING 0` runs. French has no clean external set (Oréau has a text problem, below). Effort: 1-2 days.

**6. Hypothesis (H4).** The +2.12 English gain of Whisper KD over labels shrinks by at least half on CREMA-D + RAVDESS. Basis: analogy only. Disproved if the external gain is >= +2.1 with an interval excluding zero. Detectable for English (thousands of clips). CPU inference only, but needs the saved student checkpoints.

**7. Verdict: CITE ONLY.** Not about emotion; adopt the external-test design.

## Key question 1: Exact contrastive recipes for frozen features

### Takeaway
Paper C is fully specified and code is public. Paper B omits its temperature, so tau must be tuned.

### Cited Findings
- Paper B: cosine SupCon on the 768-d mean-pooled vector, cross-language weight 2.5, loss weights CE 1.0 / SupCon 1.0 / speaker-adversarial 0.3, batch 3 x 4 x 3 = 36; tau not stated — [2606.06200 §2-3.3](https://arxiv.org/abs/2606.06200)
- Paper C: 768 -> 256 -> 128 normalised projection, classifier 128 -> 64 -> 2, 0.5/0.5 weights, tau 0.1, AdamW 1e-3 — [2607.02920 §III-IV](https://arxiv.org/abs/2607.02920)
- Paper C's code uses 256-d projection in some experiments and an extra 1.43 factor on SupCon — [repo](https://github.com/anishxa/wavLM_crosslingual_depressiondet_clead)

### Inferences
- For this project: N_lang = 2, 4 emotions, 4 clips per cell = 32. With 336 French training clips, French repeats about 12 times per pass over English, so French overfitting is the main risk.
- Required controls: same sampler with CE only; same head with CE only; plain logistic regression.

### Gaps
- Paper B has no public code that I found. Tau, learning rate and epochs are unknown.

## Key question 2: Does cross-language SupCon help the low-resource language over CE with the same batches?

### Takeaway
Not demonstrated. No source found gives a controlled, variance-reported comparison with matched batches; the best French evidence is +4.2 to +4.9 points on 42 clips.

### Cited Findings
- SupCon added to CE: French +4.17 average; added on top of the adversarial loss: +4.86 average (computed from Table 2). The sampler used by the CE baseline is not stated — [2606.06200 Table 2](https://arxiv.org/abs/2606.06200)
- CLeaD vs its CE ablation in mixed training: -0.010, +0.066, +0.086, -0.073 F1 at layers 6-9 — [2607.02920 Table IV](https://arxiv.org/abs/2607.02920)
- Two searches for a SupCon-vs-CE comparison on French CaFE/Oréau returned no controlled study.

### Inferences
- Expect about zero for this project. The project's shared head lost 3.61 points to per-language heads, almost all on French (repo `autoresearch/reports/shared_whisper_report.txt`), which argues against forcing one emotion space.

### Gaps
- Search was limited; absence of evidence is not proof that no such study exists.

## Key question 3: Which layers carry affect across languages, and does it match block 6 > block 12?

### Takeaway
Yes for wav2vec2: the last layers are worst and the middle is a broad plateau. For cross-lingual transfer the best layer is even earlier (3-4). WavLM evidence is too thin to name a layer.

### Cited Findings
- wav2vec2-base: flat over layers 3-9 and a steep fall at 11-12 in-language; cross-lingual peak at 3-4 (read from Figure 6) — [2611.29040](https://arxiv.org/abs/2611.29040)
- WavLM Base-Plus: only layers 6-9 tested; best layer changes with the classifier (7 for LR, 8 for CLeaD, 9 for CE-only and GRU) — [2607.02920 Table IV](https://arxiv.org/abs/2607.02920)
- Project: frozen wav2vec2 block 6 beat block 12 by 4.56 on 5/5 folds — repo `autoresearch/reports/a011_block6_report.txt`

### Inferences
- The project result is replicated in direction by an independent group. It applies to **frozen** encoders; it does not say a fine-tuned student should be cut at layer 6.
- The project's French control read WavLM's *last* layer, so part of Whisper's 17.5-point French lead may be a layer effect, as it was in English (14.61 -> 10.05). A middle-layer WavLM probe on CaFE is a cheap missing control.

### Gaps
- No paper here tests layers on French or on Whisper.

## Key question 4: Does any leakage or shortcut apply to this project?

### Takeaway
Speaker leakage: no. Text leakage: yes, in three different degrees. **Oréau is the serious one:** its sentences nearly determine the emotion, and a text-only lookup reaches 90.6% UR on held-out speakers. IEMOCAP scripted dialogues are a documented risk that the repo does not handle or mention. CaFE's text overlap cannot reveal the label but can make French scores optimistic for new sentences.

### Cited Findings
**Oréau (used in B025, A013 and, through the joint head, B029)**
- "Between 10 and 13 utterances were written for each of the 7 emotions" — [Oréau abstract, quoted in the CAMEO card](https://huggingface.co/datasets/amu-cai/CAMEO)
- [computed] From the [CAMEO `oreau` transcripts](https://huggingface.co/datasets/amu-cai/CAMEO) (all 502 rows read): the four project classes have 288 clips and 58 distinct sentences; 48 of the 58 occur with one emotion only. Predicting the majority emotion of the same sentence among *other speakers*, with no audio, gives **UR 90.63%** (5 speaker groups, 20 shuffles: mean 89.74, range 87.89-90.63). Chance is 25%.
- Project: the joint CaFE+Oréau head scored 94.90% on Oréau speaker-out-of-fold, against 48.51% for the CaFE-only head — repo `autoresearch/reports/joint_french_teacher_report.txt`
- Project: adding labelled Oréau clips cost the student 4.48 French points [-8.02, -0.73] — repo `autoresearch/reports/oreau_control_report.txt`
- Project: fitting the French teacher head on CaFE+Oréau instead of CaFE alone cost the student 2.81 French points [-6.15, -0.42], negative on all five folds — repo `autoresearch/reports/whisper_joint_french_report.txt`
- `oreau_control.py` reads only audio, emotion, speaker and licence columns; I found no mention of the sentence-emotion link in the repo.

**IEMOCAP**
- `data_prep/reformat_datasets.py` keeps scripted and improvised clips alike. The only filter is the emotion label; folds are by session. `changes/CHANGE2.md` discusses speaker leakage only and never mentions scripts.
- Subset sizes of the 5,531 clips: 2,943 improvised, 2,588 scripted (47%) — [Neumann & Vu 2017](https://arxiv.org/abs/1706.00612) [snippet]
- Folds by speaker are not sufficient, because scripted dialogues repeat; the standard folds give highly optimistic results for *text-based* systems, while the audio model was reported as largely unaffected — [Pepino et al., ICASSP 2020](https://arxiv.org/abs/2403.18635) [snippet, numbers not seen]
- Scripted sessions have the highest sentence overlap, improvised the least — [arXiv 2103.03700](https://arxiv.org/abs/2103.03700) [snippet]
- Dev shares recorded conversations with train: dev is one speaker (e.g. `Ses02_F`) and the scene partner (`Ses02_M`) stays in train — repo `data_prep/reformat_datasets.py`, `process_iemocap`. Test sessions are fully held out.

**CaFE**
- Six sentences, twelve actors, six emotions at two intensities plus neutral — [Zenodo record](https://zenodo.org/record/1219620) [snippet]. The code expects the same naming (actor-emotion-intensity-sentence), and 12 x 6 x (3 x 2 + 1) = 504 matches the project's count, so the design is fully crossed.

### Inferences
- **Oréau.** A model trained on Oréau labels can learn the sentence instead of the voice. This is a plausible cause of the 95% score and of the two French losses (B025 with labels, B029 with the joint head), but not proven: voice quality, non-professional speakers and accent also differ. The 95% must not be cited as evidence of French emotion skill. When targets from a CaFE-only Whisper head were added to the labels, Oréau did not hurt (+0.94 [-1.88, +3.96]). That is compatible with the explanation, since that head never saw Oréau's sentences, but the interval is wide.
- **IEMOCAP.** Inflation is likely largest for Whisper, whose ASR training exposes words. Part of its 14.6-point English lead could be script recognition. Counter-evidence: it leads by 17.5 on CaFE, where text says nothing about emotion, so text cannot explain everything. Comparisons between recipes on the same student are less affected than absolute scores or cross-backbone comparisons.
- **IEMOCAP dev.** Dev scores can be optimistic through shared scenes and cross-talk; the main frozen-feature results are dev results.
- **CaFE.** Every sentence has the same emotion mix, so sentence identity alone gives chance accuracy. The model has nevertheless heard each test sentence in every emotion from 8 training actors, so results do not show performance on unseen French text.

### Hypotheses, in priority order
- **H1, Oréau text shortcut (TEST NOW, CPU once features are cached).** Refit the Oréau head with folds disjoint in **both speaker and sentence**. Prediction: UR falls from about 95% to below 75%. Disproved if it stays above 88%. Large effect on 286 clips, so detectable.
- **H2, IEMOCAP scripts (TEST NOW, no training).** Rejoin saved `dev_predictions` to `dev.csv` by row order (file names contain `script` or `impro`; assert labels match) and score the two halves separately. Prediction: Whisper's lead over wav2vec2 is at least 5 points larger on scripted clips. Disproved if the gap is equal or larger on improvised clips. Different difficulty of the halves is a confound, so follow a positive result with a speaker-and-script-disjoint refit on cached features. Needs the private IEMOCAP CSVs.
- **H3, CaFE unseen sentences (TEST NOW, public data, CPU).** For each test sentence, compare a head trained without that sentence to heads trained without a different one (equal training size, 280 clips). Prediction: 2-6 points lower on unseen sentences; the size is a guess, not from a source. Disproved if the paired difference over all 504 clips is <= 0. Small effects may not be resolvable.
- H4 (external corpora) is under Paper E.

### Gaps
- H1-H3 were not run: Hugging Face downloads are blocked from this machine's shell, so I read transcripts through the Hugging Face connector but had no audio or features. The Oréau text result is the only new measurement here.
- Pepino et al. was unreachable, so its exact inflation numbers are missing.
- No source found measures how much IEMOCAP scripts inflate Whisper-based audio models.
- My Oréau count (288) differs from the project's 286 because the project drops two conflicting duplicate rows.
