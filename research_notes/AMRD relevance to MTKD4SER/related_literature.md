# Related literature: adaptive multi-teacher weighting and relational distillation for SER (context for AMRD, arXiv:2607.25289)

**Reading key.** [READ] = I opened the full text (arXiv PDF from the public bucket, or the repository code) and checked the numbers cited. [SNIPPET] = seen only in search results or an abstract. [OWN CALC] = my arithmetic or simulation, not a published result. arxiv.org, Semantic Scholar, ACL Anthology and the NeurIPS proceedings site were blocked in this session. Links go to the canonical pages, but the text was read from the bucket copies. Notes compiled 2026-12-29.

## 1. How novel is AMRD, and what exactly does it show?

### Takeaway
The combination is new, but each part has close precedents. One-class-SVM teacher weighting dates from AEKD (NeurIPS 2020), RSMD is a normalised form of similarity-preserving KD (2019), and inter-sample distillation for small SER students was already done by Cubic KD (ICASSP 2024), with the same four student architectures and a WavLM Base+ teacher. The reported gains over uniform weighting are small on IEMOCAP (+0.28 and +1.04 UA), and the SVM formula as written appears to give nearly uniform weights.

### Cited Findings
**What AMRD reports [READ, v1]**
- Two teachers (data2vec Large, WavLM Base+), both trained on the *same* English corpus. Students are 0.78–11.7 M-parameter log-Mel CNNs. IEMOCAP is 4-class leave-one-session-out; CREMA-D is 6-class 5-fold. Batch 16, T=4, ν=0.1, relational weight 0.1 — [AMRD](https://arxiv.org/abs/2607.25289)
- Ablation, UA %, in the order uniform / SVM only / relational only / both. IEMOCAP LSP+: 52.02 / 52.45 / 52.18 / 52.30. IEMOCAP EB0: 47.45 / 48.12 / 47.78 / 48.49. CREMA-D LSP+: 54.50 / 55.70 / 55.10 / 56.37. CREMA-D EB0: 39.75 / 41.51 / 40.42 / 42.27. Fold SDs are 1.1–2.7 — [AMRD, Table III](https://arxiv.org/abs/2607.25289)
- The authors do not apply the SVM weights to the relational loss. They average it uniformly over teachers, because logit coherence "does not necessarily reflect" feature-structure quality — [AMRD, Sec. III-B](https://arxiv.org/abs/2607.25289)
- They list cross-corpus and cross-language evaluation as untested future work — [AMRD, Limitations](https://arxiv.org/abs/2607.25289)
- No adaptive multi-teacher baseline (AEKD, CA-MKD, Bijoy) is run. The baselines are No-KD and single-teacher KD, DKD, CKD and RKD; uniform two-teacher averaging appears only in the ablation, for two of four students — [AMRD, Tables I–III](https://arxiv.org/abs/2607.25289)

**Precedent for one-class SVM weighting**
- AEKD's official code computes teacher weights with `sklearn.svm.OneClassSVM(kernel="precomputed", nu=nu)`, fitted on the K×K Gram matrix of the per-teacher *gradients* with respect to the student logits. The SVM dual coefficients become the teacher weights [READ, code: `helper/optimization.py`, `find_optimal_svm`] — [AE-KD repo](https://github.com/AnTuo1998/AE-KD). Paper [SNIPPET]: [Du et al., NeurIPS 2020](https://papers.nips.cc/paper/2020/hash/91c77393975889bd08f301c9e13a44b7-Abstract.html)
- ATSEN (NER) uses the same idea and says so: "a typical One-class SVM problem", solved with LIBSVM on two teachers' gradients. Its ablation gives F1 85.59 adaptive vs 85.19 averaged [READ] — [Qu et al. 2022](https://arxiv.org/abs/2212.06522)
- AMRD's first author earlier published AMMKD, which weights teachers with an AEKD-style minimum-norm gradient objective for lightweight CLIP models [READ] — [AMMKD](https://arxiv.org/abs/2509.00039)
- AMRD does not cite AEKD, CA-MKD or MMKD in its reference list [READ] — [AMRD](https://arxiv.org/abs/2607.25289)

**Precedent for relational KD in SER**
- Cubic KD (ICASSP 2024) distils self-correlations of a batch × class × temperature cube of logits, to capture knowledge "within instances and among instances". Students: Light-SERNet+, MobileNetV3, EfficientNet-B0, ResNet18. Teacher: WavLM Base+. Data: Emo-DB and IEMOCAP. The repo also ships KD, RKD and DKD baselines [READ: README and code; paper itself SNIPPET] — [repo](https://github.com/Fly1toMoon/Cubic-Knowledge-Distillation), [IEEE](https://ieeexplore.ieee.org/document/10447713/)
- AMRD describes Cubic KD as "averages KL divergence over multiple temperatures" and says it does not capture inter-sample structure — [AMRD, Secs. II-A, IV-A](https://arxiv.org/abs/2607.25289). This conflicts with [the Cubic KD README](https://github.com/Fly1toMoon/Cubic-Knowledge-Distillation) and its loss code, which multiplies elements across the batch.
- PL-Distill (Jan 2026) uses a centred-kernel-alignment loss for SER (8.4B → 1.1B audio-language models). Adding plain CKA moved IEMOCAP UA from 80.70 to 81.22, and attention-weighted CKA to 83.91. Its kernel is over audio *tokens*, so this is related but not batch-relational [READ] — [PL-Distill](https://arxiv.org/abs/2602.01547)

### Inferences
- **Novelty is incremental.** What is new is *what* the SVM scores (a B×B logit-similarity matrix, by mean decision value, rather than teacher gradients) and pairing it with an SPKD-like loss in SER. The claim to be first with inter-sample structure in lightweight SER is weakened by Cubic KD.
- **The SVM weights may be close to uniform [OWN CALC].** I implemented AMRD Eqs. 1–3 with scikit-learn (B=16, C=4, ν=0.1). Over 3,000 random pairs of synthetic teachers with widely varying quality, 90% of weights fell in 0.467–0.533 (extremes 0.445–0.566). Decision values are small and the softmax has no temperature.
- **Coherence is not correctness [OWN CALC].** In the same simulation a confident teacher with *random* predictions got mean weight 0.499 against a 90%-accurate one, and a teacher that always predicts one class got 0.507. The score never uses labels. Caveats: synthetic logits, and AMRD's code was not found, so its actual scaling may differ.
- Taken together, the +0.4 to +1.8 UA "SVM vs uniform" gains are hard to attribute to the weighting itself unless the implementation rescales the scores. This is a question for the authors, not proof of error.
- **Table inconsistency.** For EB0 on IEMOCAP, Table IV gives UA 47.58 at α_geom=0, but Table III gives UA 48.12 for that same configuration; 47.58 ±1.7 is its *WA*. With 48.12, the relational gain at α=0.1 falls from +0.91 to +0.37 UA, and α=0.05 (48.06) is no better than no relational loss. The claim that removing the term hurts in three of four settings still holds at α=0.1.
- With the SVM on, the relational loss adds −0.15, +0.37, +0.67 and +0.76 UA. All are below one fold SD, and no paired test or seed count is reported.
- On CREMA-D EB0, uniform two-teacher KD (39.75) is below both no-KD (40.47) and single-teacher D2V KD (42.11). Part of the headline ablation gain there is recovery from an unusually weak uniform baseline.

### Gaps
- I could not read the AEKD paper text (host blocked); the SVM link is confirmed from its code and from ATSEN's paper.
- I could not see the Cubic KD results table (an image, and the paper is paywalled).

## 2. Relational KD: reported gains, independent benchmarks, speech use

### Takeaway
Original papers report solid gains, mainly in metric learning and *in addition to* logit KD. The main independent benchmark (CRD) found RKD below plain KD in 13/13 pairs and SP below in 11/13. A second study is kinder to SP but finds relational losses hurt the smallest students. AMRD's own tables agree with the sceptical view of RKD.

### Cited Findings
- RKD (CVPR 2019): large retrieval gains, e.g. Cars196 Recall@1 for ResNet18-128 from 68.79 (triplet) to 82.50. In classification it was weaker than logit KD alone: CIFAR-100 72.97 vs 74.26 for Hinton KD, and 74.66 combined [READ] — [Park et al.](https://arxiv.org/abs/1904.05068)
- SPKD (ICCV 2019) matches row-normalised B×B activation similarity matrices. In a transfer setting (ImageNet teacher, small texture dataset, disjoint classes) it cut student error by 1.0–1.3 points against fine-tuning without distillation. Logit KD was not applicable there because the classes differed [READ] — [Tung & Mori](https://arxiv.org/abs/1907.09682)
- CRD benchmark (ICLR 2020), CIFAR-100, 13 teacher–student pairs: "CRD is the only method to always outperform KD" [READ] — [Tian et al., Tables 1–2](https://arxiv.org/abs/1910.10699). Mean difference from KD computed from those tables [OWN CALC]: SP −0.50 (wins 2/13), RKD −1.79 (0/13), CC −2.05 (0/13). These compare each loss *replacing* KD, not added to it.
- Sarfraz et al. (2020), 5 seeds: SP was the best or near-best offline method for ResNet students on CIFAR-100 (ResNet-20 79.76 vs 79.58 for KD). The smallest students lost: CIFAR-10 ResNet-8 got 86.62 with SP and 87.14–87.48 with RKD, against 87.64 with no KD and 88.80 with KD [READ] — [Sarfraz et al.](https://arxiv.org/abs/2007.01922)
- In AMRD's single-teacher results, RKD beats plain KD on UA in 6 of 16 settings, mean −0.60 points (IEMOCAP roughly even, CREMA-D mostly worse) [OWN CALC from Tables I–II] — [AMRD](https://arxiv.org/abs/2607.25289)
- Audio: relational teacher–student learning with label embeddings improved *device* adaptation in acoustic scene classification (DCASE 2018). It relates classes, not batch samples [READ: abstract] — [Hu et al. 2020](https://arxiv.org/abs/2008.00110)
- Speaker verification: a 2026 method reports beating recent logit- and embedding-based KD by refining *logit* transfer, not by a batch-similarity loss [READ: abstract/intro] — [Triage KD](https://arxiv.org/abs/2601.14699)

### Inferences
- A relational loss is defensible only as a small add-on to logit KD, and expected gains are well under 1 point. For a small SER project that is likely below the noise floor.
- AMRD's own finding that its smallest student is hurt on IEMOCAP fits the Sarfraz et al. pattern for very small students.

### Gaps
- Apart from Cubic KD and AMRD, I found no SER paper using an RKD/SPKD-style batch-similarity loss. Search was not exhaustive.

## 3. Adaptive teacher weighting: does it reliably beat uniform averaging?

### Takeaway
Not reliably. Label-free schemes (entropy, gradient agreement) are about level with uniform averaging when re-implemented by others. Schemes that use labels and feature losses (CA-MKD, MMKD, MTKD-RL) do better, but mostly in evaluations by overlapping or competing method authors. AMRD's score is label-free, so it belongs to the weaker family.

### Cited Findings
- CA-MKD (ICASSP 2022) weights each teacher per sample by its cross-entropy against the *true label*, and adds an intermediate-feature loss. Its ablation: 69.41 full, 67.74 averaged weights, 68.11 without the feature loss (VGG13 → MobileNetV2) [READ] — [Zhang et al.](https://arxiv.org/abs/2201.00007)
- In that paper's re-implementations over 10 teacher–student settings (CIFAR-100, Dogs, Tiny-ImageNet), against uniform averaging [OWN CALC from Tables 1, 3, 5]: entropy weighting (EBKD) mean +0.06, wins 6/10; AEKD mean −0.12, wins 4/10; CA-MKD mean +1.18, wins 10/10 — [Zhang et al.](https://arxiv.org/abs/2201.00007)
- MMKD (2023, overlapping authors) again shows AEKD and EBKD close to averaging. It states that multi-teacher KD is "not always better than" single-teacher KD [READ] — [MMKD](https://arxiv.org/abs/2306.06634)
- MTKD-RL (different group), ImageNet ResNet-18: averaging 71.52, AEKD 71.67, CA-MKD 72.38, MMKD 72.33, MTKD-RL 72.82. On DeiT-Tiny, AEKD (73.72) is *below* averaging (73.87) [READ] — [MTKD-RL](https://arxiv.org/abs/2502.18510)
- In NLP, always picking the teacher with the lowest label loss did not always give the best student, so teacher quality alone does not settle the weighting [READ] — [Yuan et al.](https://arxiv.org/abs/2012.06048)

### Inferences
- The useful signal is *whether the teacher is right on this clip* (labels) or *whether it is competent in this domain* (metadata). Confidence and coherence are poor proxies when a teacher is confidently wrong out of domain.
- These vision results use teachers trained on the same data, so they understate how much routing matters when teachers have different domains.

### Gaps
- No neutral benchmark dedicated to multi-teacher weighting was found, and none for SER.

## 4. Multi-teacher KD for SER, especially multilingual

### Takeaway
Bijoy et al. (Interspeech 2025) is by far the closest paper to this project, and matters more than AMRD. It uses IEMOCAP and CaFE with monolingual teachers and one multilingual student. Its cosine routing *lost* on French, and it compared neither uniform nor oracle language routing.

### Cited Findings
All from [Bijoy et al.](https://arxiv.org/abs/2506.08717) [READ]:
- Data: IEMOCAP (5 splits, ≈4508 train / 1241 test), FESC Finnish (9 splits), CaFE (**one split, 420 train / 84 test**), 4 classes. Teachers and student are all wav2vec2-base, so there is no compression. Loss is 0.75 CE + 0.25 KL with T=5.
- "Language-aware" weights are a softmax over cosine similarity between student and teacher logits. No language label is used.

| UR / WR (%) | IEMOCAP | FESC | CaFE |
|---|---|---|---|
| FT-Mono | 71.2 / 70.1 | 59.5 / 62.0 | 78.1 / 78.6 |
| KD-Mono | 72.2 / 71.1 | 62.7 / 67.8 | **82.3 / 79.8** |
| MTKD-Mono | **72.5** / 71.2 | 62.9 / **68.1** | 78.1 / 75.0 |
| FT-Multi | 68.2 / 71.0 | 62.7 / 64.3 | 77.1 / 79.8 |
| MTKD-Multi | 71.9 / **72.9** | **63.4** / 66.1 | 73.4 / 72.3 |

- FESC figures average only the best and worst splits.
- The authors explain the French drop: French is a minority in each batch, so the teacher chosen by cosine similarity "is often not the one specialized in French SER".
- The text has no uniform-weight baseline, no oracle-language baseline and no routing ablation, and does not mention seeds.

Later work, to December 2026:
- AMRD criticises cosine routing because it favours the teacher the student already agrees with [READ] — [AMRD](https://arxiv.org/abs/2607.25289)
- A multi-attribute speech encoder (Oct 2026) distils four frozen teachers (semantic, speaker, language, emotion2vec) into separate branches of one encoder. Its loss weights are fixed once from single-task learning curves, not per batch. It covers 31 emotion corpora but does not use per-language emotion teachers [READ, partly] — [arXiv:2610.21941](https://arxiv.org/abs/2610.21941)
- Speech + music distillation from domain-specific teachers found equal loss weights suboptimal and used *fixed* tuned weights (music 0.3, speech 1) plus data–domain separation [READ, partly] — [Wei et al., ASRU 2025](https://arxiv.org/abs/2506.07237)
- An ACL-Anthology paper on adaptive multi-teacher distillation for accent-robust ASR exists [SNIPPET, not read] — [ICNLSP 2026](https://aclanthology.org/2026.icnlsp-1.33/)

### Inferences
- On 84 CaFE test clips, one clip is about 1.2 points, so the 3.7-point French UR drop (77.1 → 73.4) is about 3 clips on a single split. It is suggestive, not established.
- A controlled language vs uniform vs cosine vs confidence comparison with speaker-independent folds appears to be a gap in the published SER literature, which this project could fill.

### Gaps
- No follow-up by the same authors, and no other multi-teacher multilingual SER paper, was found. Citation indexes were blocked.

## 5. Very small data and teachers competent in one domain or language

### Takeaway
KD itself helps most when student data is scarce, and matching each sample to its competent teacher has good support. I found no evidence that batch-level coherence identifies the right teacher across domains, and one direct warning that relational KD specialises to the training domain.

### Cited Findings
- KD gains over label training are "amplified in low-data regimes" across vision and language. In transfer tests, KD beat labels on small sets (Flowers, 1,020 images: 41.4 vs 35.8) and lost on the largest (Food, 75,750: 75.1 vs 81.8). The strong effect is for students with *less data than the teacher had*. Relational losses were not tested [READ, partly] — [Hidden Role of Dataset Size, 2025](https://arxiv.org/abs/2510.15516)
- RKD "strongly adapts models on the training domain at the cost of sacrificing generalization to other domains": a student distilled on Cars196 scored much lower on other datasets than its teacher [READ] — [Park et al., Sec. 4.1.4](https://arxiv.org/abs/1904.05068). Counter-evidence: SPKD helped a small target dataset — [Tung & Mori](https://arxiv.org/abs/1907.09682)
- Closest speech analogue, MUST (low-resource multilingual ASR), average CER: no KD 43.16, uniform teachers **44.20 (worse than no KD)**, confidence-weighted 42.93, single closest-language teacher **41.44 (best)** [READ] — [MUST](https://arxiv.org/abs/2310.18865)
- Multilingual translation (ICLR 2019): each language learns from its own teacher, and KD is switched off for a language once the student passes that teacher. This beat always-on KD in 13 of the 16 languages that differed by > 0.5 BLEU [READ, partly] — [Tan et al.](https://arxiv.org/abs/1902.10461)
- Multilingual sequence labelling (ACL 2020): monolingual teachers into one student. Plain token-level KD was about level with no KD; richer structure helped by a few tenths of F1. "Structure" here means label sequences, not batch similarity [READ, partly] — [Wang et al.](https://arxiv.org/abs/2004.03846)
- 2026 LLM work disputes pure domain routing. One paper finds the domain-matched teacher is not always right and selects teachers by verified correctness per sample — [MT-SDPO](https://arxiv.org/abs/2609.02548). Another reports token-level routing beating domain-label routing by 3.95 points — [MOPD-Router](https://arxiv.org/abs/2609.30837) [both READ: abstract only; LLM settings, weak analogy]

### Inferences
- For two disjoint-language teachers, language routing plus a label-correctness check is better supported than coherence weighting.
- In a mixed EN/FR batch, a similarity matrix contains EN–EN, FR–FR and EN–FR pairs. Each teacher is out of domain for the cross pairs and for the other language's block, so AMRD's uniform averaging of relational targets would import unreliable structure. If tried, the loss should be limited to same-language pairs from that language's teacher.
- With batch 16 and a small French share, few FR–FR pairs exist per batch, so the French relational signal would be thin without language-balanced batches.

### Gaps
- No paper was found that tests batch-relational KD with teachers from different languages, or in SER with a few hundred clips. The points above are reasoning, not evidence.

## 6. Citations, replication, criticism or peer review of AMRD

### Takeaway
None found. Treat AMRD as a five-month-old, unreplicated preprint.

### Cited Findings
- Only v1 (28 July 2026) was retrievable from the arXiv bucket; the PDF names no venue and gives no code link [READ] — [AMRD](https://arxiv.org/abs/2607.25289)
- Hugging Face lists no linked models, datasets or Spaces, and 2 upvotes; it was submitted there by a co-author — [HF paper page](https://huggingface.co/papers/2607.25289)
- Four differently worded web searches returned only the paper and its mirrors — e.g. [alphaXiv/bytez mirror](https://bytez.com/docs/arxiv/2607.25289/paper)

### Gaps
- arXiv's listing page (comments, later versions) and Semantic Scholar were blocked, and the bucket can lag. "None found" is not "none exist". Worth one manual check.

## 7. Context: IEMOCAP 4-class results for small or distilled students

### Takeaway
AMRD's students score low in absolute terms (47–53% UA) because they are log-Mel CNNs trained from scratch. Distilled *self-supervised* students of about 23 M parameters reach 63–65% accuracy even with a frozen backbone. Protocol differences make cross-paper ranking unsafe.

### Cited Findings
| System | Size | IEMOCAP 4-class | Protocol | Source |
|---|---|---|---|---|
| AMRD LSP+ | 0.78 M | 52.30 UA / 51.41 WA | leave-one-session-out | [AMRD](https://arxiv.org/abs/2607.25289) |
| AMRD ResNet18 | 11.7 M | 52.65 UA / 51.31 WA | same | same |
| AMRD teachers (WavLM B+ / data2vec L) | ~94 M / – | 59.86 / 65.19 UA | same, fine-tuned | same |
| DistilHuBERT | 23.5 M | 63.02 Acc | SUPERB 5-fold, frozen | [DistilHuBERT](https://arxiv.org/abs/2110.01900) |
| DPHuBERT / DPWavLM | 23.6 M | 63.16 / 65.24 Acc | same | [DPHuBERT](https://arxiv.org/abs/2305.17651) |
| HuBERT Base / WavLM Base+ | ~95 M | 64.92 / 68.65 Acc | same | same |
| wav2vec2-base MTKD-Multi | ~95 M | 71.9 UR / 72.9 WR | 5 splits, fine-tuned | [Bijoy et al.](https://arxiv.org/abs/2506.08717) |
| LightSERNet | 0.88 MB | 70.76 UA | **10-fold CV; speaker independence not stated** | [LightSERNet](https://arxiv.org/abs/2110.03435) |

All rows [READ].
- Partitions that leak speech from test speakers give about 4% better results, a figure EMO-SUPERB takes from Antoniou et al. 2023 (not read) — [EMO-SUPERB](https://arxiv.org/abs/2402.13018) [READ, partly]
- Cubic KD's public IEMOCAP script evaluates on the held-out session every epoch and reports the best one, i.e. it selects on test [READ, code] — [repo, `iemocap/train_light.py`](https://github.com/Fly1toMoon/Cubic-Knowledge-Distillation)

### Inferences
- The LightSERNet family scoring ~70% under 10-fold CV and ~50% under leave-one-session-out shows how much protocol matters, although inputs and training also differ.
- AMRD's WavLM Base+ teacher, fine-tuned (59.86 UA), is weaker than the same model's frozen SUPERB score (68.65 Acc). Metrics differ, but it suggests the teachers were not well tuned.
- For a project whose student is a distilled self-supervised model, AMRD's absolute numbers are not a useful target, and its gains may not transfer to a pretrained student.

### Gaps
- No published small-student result on CaFE with speaker-independent *cross-validation* was found; Bijoy et al. use one split.

## 8. Which papers matter most for this project

### Takeaway
Bijoy et al. and MUST matter more than AMRD. CA-MKD is the better-supported adaptive-weighting reference, and Cubic KD is the better-matched relational one.

### Cited Findings
| Rank | Paper | Why |
|---|---|---|
| 1 | [Bijoy et al. 2025](https://arxiv.org/abs/2506.08717) | Same corpora and task; shows the French failure of similarity-based routing |
| 2 | [MUST 2023](https://arxiv.org/abs/2310.18865) | Low-resource speech: one matched teacher beat adaptive weights, which beat uniform |
| 3 | [CA-MKD 2022](https://arxiv.org/abs/2201.00007) | Label-aware per-sample weights; also shows label-free schemes ≈ uniform |
| 4 | [Tan et al. 2019](https://arxiv.org/abs/1902.10461) | Per-language teachers; turn KD off where the student passes the teacher |
| 5 | [Dataset-size study 2025](https://arxiv.org/abs/2510.15516) | KD helps most with scarce data |
| 6 | [AMRD 2026](https://arxiv.org/abs/2607.25289) with [Cubic KD 2024](https://github.com/Fly1toMoon/Cubic-Knowledge-Distillation) | Relational KD in SER; monolingual, small gains |

### Inferences
- If one idea from AMRD is tested, the relational loss (same-language pairs only, small weight) is a cleaner experiment than SVM weighting. Prior evidence suggests a gain under 1 point.

### Gaps
- This ranking is my judgement from the evidence above.
