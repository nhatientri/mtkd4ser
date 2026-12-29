# Encoder layer selection, layer fusion and pooling: five papers judged for MTKD4SER

Read 2026-12-29. Sources: full PDFs of all five papers plus arXiv 2602.06000 and 2509.08454. Key tables of 2611.29871, 2612.01778, 2612.05670, 2606.03359 and 2602.06000 were checked against page images. I also read the public code and saved outputs behind arXiv 2602.06000 and 2612.10494. "pp" = percentage points. "Inference" marks my reasoning, not a paper's claim. I ran no experiments.

**Ranking for this project**

| Paper | Verdict | One-line reason |
|---|---|---|
| 2611.29871 Which Layer to Trust? | WORTH TRYING LATER (its method lesson applies now) | Not about emotion, but shows a dev set can pick the wrong layer. Supports a pre-registered layer check instead of a dev-picked one |
| 2612.05670 Heard but Not Spoken | CITE ONLY | Probes an LLM's layers on synthetic speech. Decodability is nearly flat with depth, so it says nothing about which encoder layer to read |
| 2612.01778 DLF-EEND | CITE ONLY | Speaker diarization, single run, tuned on test. A 2-layer student leaves almost nothing to fuse |
| 2606.03359 ResLSTM-SA | CITE ONLY | The residual is around an LSTM, not in the pooling. No mean-pooling baseline exists in the paper |
| 2612.01740 PERE | NOT RELEVANT | Contains no attention pooling. It is a 7B speech LLM that writes text for a second LLM |

**The most useful evidence came from outside the five papers**: a public WavLM Base+ layer sweep for 4-class emotion (code of arXiv 2612.10494) and the per-layer Whisper-small tables in arXiv 2602.06000. Both are in the first question below.

---

## Which encoder layer should a frozen Whisper-medium or WavLM Base+ probe read?

### Takeaway
For WavLM Base+, read a middle layer (about block 5-8), not the last: published 4-class sweeps favour the middle by about 5 pp on average, and by more on small acted corpora. For Whisper, the last layer is a defensible default: middle layers match it but do not clearly beat it. No other Whisper layer was ever tested in this repo.

### Cited Findings

**This project**
- `FrozenSpeechProbe` reads `last_hidden_state` for every encoder, Whisper included, and pools masked mean + std over real frames only — [mtkd4ser/models.py](../../mtkd4ser/models.py)
- The only frozen layer comparison ever run is wav2vec2-base block 6 vs 12 on English: 63.50 vs 58.94, +4.56 pp, 5/5 folds. Whisper (last layer) was 73.55 — [a011_block6_report.txt](../../autoresearch/reports/a011_block6_report.txt)
- A014 (probe of all 13 hidden states of the fine-tuned teachers, with pretrained controls, WavLM Base+ on French included) was written and then cancelled before running — [notes.md:914-932](../../autoresearch/notes.md)
- I searched the notes, reports and study scripts for any Whisper intermediate layer. There is none — [notes.md](../../autoresearch/notes.md)

**WavLM Base+ (emotion, 4 classes, speaker-grouped folds, frozen, mean pooling, StandardScaler + logistic regression C = 0.1, class-balanced)**
- Saved notebook output, UAR (%) by layer — [cross-lingual-ser-benchmark, SER_cross_lingual.ipynb cell 9](https://github.com/hmarslan234-collab/cross-lingual-ser-benchmark):

| Corpus (clips, speakers) | L5 | L6 | L7 | L8 | L12 (last) | L6 − L12 |
|---|---|---|---|---|---|---|
| CREMA-D (4900, 91) | 85.0 | 85.2 | 85.2 | 84.9 | 83.8 | +1.4 |
| EMOVO, Italian (336, 6) | 68.5 | 68.5 | 69.9 | 70.5 | 57.1 | +11.4 |
| EmoDB, German (339, 10) | 96.6 | 97.1 | 94.0 | 94.8 | 90.0 | +7.1 |
| RAVDESS (672, 24) | 83.5 | 80.3 | 80.9 | 78.3 | 75.8 | +4.5 |
| SAVEE (300, 4) | 76.9 | 84.0 | 87.5 | 87.3 | 88.1 | −4.1 |
| ShEMO, Persian (2735, 87) | 80.9 | 82.6 | 82.6 | 80.5 | 74.4 | +8.2 |
| TESS (1600, 2) | 63.8 | 56.2 | 57.5 | 63.8 | 60.4 | −4.2 |
| Urdu (400, 29) | 57.2 | 51.8 | 48.2 | 46.8 | 37.8 | +14.0 |
| Mean of 8 | **76.5** | 75.7 | 75.7 | 75.8 | 70.9 | +4.8 |

- Caveats: single split, no intervals, layers compared on the test folds, French absent. The L6 − L12 column is my subtraction — [same notebook](https://github.com/hmarslan234-collab/cross-lingual-ser-benchmark)
- With silence trimmed, EMOVO rises to 78.0 at L6 vs 62.8 at L12, but the 8-corpus mean at L5 does not move (76.5 vs 76.4) — [same notebook, cell 14](https://github.com/hmarslan234-collab/cross-lingual-ser-benchmark)

**Whisper**
- Whisper-small, mean pooling, UA (%), mean ± std over folds — [arXiv 2602.06000, Table 4](https://arxiv.org/abs/2602.06000):

| Layer | IEMOCAP (5 folds) | ShEMO (10 folds) |
|---|---|---|
| 6 | 67.42 ± 2.52 | 77.30 ± 3.32 |
| 8 | 70.24 ± 1.84 | **82.41 ± 4.02** |
| 10 | 70.61 ± 2.39 | 77.92 ± 7.15 |
| 12 (last) | **70.78 ± 2.37** | 81.65 ± 5.71 |

- The authors conclude the last layer is best for IEMOCAP "in most cases" and middle layers are better for Persian — [arXiv 2602.06000, Sec. 4.6](https://arxiv.org/abs/2602.06000)
- Undisclosed confound: the released code loads the English-only checkpoint (`whisper_small_en`) for IEMOCAP and the multilingual one for ShEMO, so "English vs Persian" is also "different model" — [representation_loading.py](https://github.com/alishendabadi/AttentivePoolingWhisperSER)
- D'Asaro et al. (nine datasets, eight languages, Canadian French included) report that Whisper works best with a linear classifier on the **last** layer, while wav2vec 2.0 prefers middle and early layers — [CLiC-it 2024 abstract](https://aclanthology.org/2024.clicit-1.31/) (abstract level only; the site was blocked, so no numbers)
- A learned softmax mix over Whisper-small layers puts most weight on L4-L7, but the weights stay close to uniform (about 0.063-0.102 vs 0.077 uniform). It was trained for cross-corpus transfer, and no single-layer Whisper sweep is reported in the notebooks — [fig3_whisper_layer_weights.png](https://github.com/hmarslan234-collab/cross-lingual-ser-benchmark)
- A frozen-Whisper logit-lens on large-v2 (32 layers) is closest to the final prediction near layer 27, then rebounds. It uses 100 clips and measures agreement with the last layer, not accuracy — [arXiv 2509.08454, Sec. 3.3](https://arxiv.org/abs/2509.08454)

**General warning on picking layers**
- Choosing the layer by dev error cost 2.3 pp EER (XEUS) and 4.1 pp (XLS-R) against the best test layer, and dev/test layer rankings correlated weakly (ρ = 0.29, p = 0.24 for XEUS) — [arXiv 2611.29871, Sec. 3.2](https://arxiv.org/abs/2611.29871)

### Inferences
- Whisper differs from wav2vec2/WavLM here because its encoder output feeds a decoder and stays general, whereas the top blocks of masked-prediction models specialise to their pretext targets. This is a plausible mechanism, not something these papers test.
- **A011's French gap is probably overstated.** The +17.50 pp compares Whisper with WavLM Base+ at its *last* layer. If CaFE behaves like the similar small acted corpora EMOVO, EmoDB and RAVDESS (+4.5 to +11.4 pp for L6), the gap shrinks to roughly 6-13 pp. Whisper would still lead. The thesis should state the layer choice next to that number, as it already can for English (gap 14.61 → 10.05 with block 6).
- Whisper-medium has 24 encoder blocks. Relative depth 0.67 (Whisper-small L8) maps to block 16. Reading there would skip a third of the encoder blocks at teacher time. That has no value for the deployed student.
- A better teacher layer does not touch the known bottleneck. B029 found that better teacher dev UR did not reach the student, because the heads already reproduce the labels on the student's training clips ([notes.md:971](../../autoresearch/notes.md)).

### Gaps
- No published per-layer sweep of Whisper-**medium** on emotion was found, and none for WavLM Base+ on French CaFE.
- arXiv 2612.10494 itself was not readable (arxiv.org blocked). I used its repository, whose README carries a different title from the arXiv listing.
- ISCA, ACL Anthology and BUT hosts were blocked, so claims from those papers rest on abstracts or search extracts.

---

## How large are attention-pooling gains over mean or mean + std pooling, and do they hold with a few hundred clips?

### Takeaway
On frozen Whisper-small the average same-layer gain is about +1 pp UA with fold standard deviations of 2-5 pp and no significance test. Even that is inflated by a baseline that averages over padding. No source compares it with masked mean + std, the project's actual pooling, and none tests about 300 clips.

### Cited Findings
- Headline table, Whisper-small UA: IEMOCAP mean 70.61 ± 2.39, attentive 72.64 ± 2.22, QKV 72.96 ± 2.22. ShEMO mean 82.41 ± 4.02, attentive 82.86 ± 4.88, QKV 83.07 ± 4.99 — [arXiv 2602.06000, Table 1](https://arxiv.org/abs/2602.06000)
- Whisper-tiny UA: IEMOCAP 68.53 / 68.67 / 69.38, ShEMO 73.66 / 74.71 / 75.14 (mean / attentive / QKV) — [arXiv 2602.06000, Table 1](https://arxiv.org/abs/2602.06000)
- Same-layer differences that I computed from Table 4 (Whisper-small, UA, pp) — [arXiv 2602.06000, Table 4](https://arxiv.org/abs/2602.06000):

| Contrast | IEMOCAP, 12-layer avg | IEMOCAP, L12 | ShEMO, 12-layer avg | ShEMO, L8 | ShEMO, L12 |
|---|---|---|---|---|---|
| Attentive − mean | +1.26 (L7-12: +0.22) | +1.86 | +1.53 | +0.45 | −1.90 |
| QKV − mean | +1.10 (L7-12: +1.10) | +0.73 | +0.81 | +0.66 | −0.21 |

- Per-layer signs flip: attentive pooling is 0.9 to 1.5 pp *worse* than mean at IEMOCAP L8, L9 and L10 — [arXiv 2602.06000, Table 4](https://arxiv.org/abs/2602.06000)
- Table 1 mixes layers. The IEMOCAP mean row is layer 10 although layer 12 is higher (70.78), and the QKV row is layer 11. "71.82 ± 0.22" WA appears as 71.79 ± 2.20 in Table 4 — [arXiv 2602.06000, Tables 1 and 4](https://arxiv.org/abs/2602.06000)
- **The mean baseline averages all 1,500 encoder frames, padding included** (Eq. 8b: μ(H) = (1/1500) Σ h_i). The code confirms there is no mask in either the mean or the attention heads — [Eq. 8b](https://arxiv.org/abs/2602.06000), [utils/models.py](https://github.com/alishendabadi/AttentivePoolingWhisperSER)
- The training code uses the test fold as its validation loader and can save the best epoch on it — [utils/training_utils.py](https://github.com/alishendabadi/AttentivePoolingWhisperSER). Which saving rule produced the tables is not verifiable.
- The LoRA paper uses `WhisperForAudioClassification`, whose head is a projector followed by an unmasked `hidden_states.mean(dim=1)` — [arXiv 2509.08454, Sec. 3](https://arxiv.org/abs/2509.08454), [transformers source](https://github.com/huggingface/transformers/blob/main/src/transformers/models/whisper/modeling_whisper.py). Frozen Whisper-medium gets 0.638 ± 0.037 UAR on IEMOCAP that way, vs 0.758 ± 0.030 with LoRA — [arXiv 2509.08454, Table 1](https://arxiv.org/abs/2509.08454)
- Multi-query multi-head attentive statistics pooling is reported at +3.5 pp macro-F1 over **average** pooling, on a W2V-BERT 2.0 system for the Interspeech 2025 naturalistic challenge — [Leygue et al., arXiv 2506.15754](https://arxiv.org/abs/2506.15754) (abstract and search extract; training setup not verified)
- Kakouros et al. report gains from attentive correlation pooling with frozen encoders on IEMOCAP: WavLM 70.62 (SUPERB's figure) to 75.60. That comparison also changes dropout, layer pooling and label smoothing — [arXiv 2211.01756](https://arxiv.org/abs/2211.01756) (search extract)
- In this project, adding std to the mean is not a proven gain either: in the shared bilingual Whisper head, mean-only beat mean + std by 2.06 pp [−1.09, +5.04]. By language, French 73.33 vs 68.54 and English 68.81 vs 69.48 — [shared_whisper_report.txt](../../autoresearch/reports/shared_whisper_report.txt)

### Inferences
- A typical 4-5 s emotion clip fills about 15% of Whisper's 30 s input, so an unmasked mean is mostly padding frames. Attention can learn to ignore them. Part of the published gain is therefore likely repair of a problem this project already solved with its mask.
- The project's masked mean + std Whisper probe scores 69.62 (logistic regression) to 73.55 (trained head) on English dev, against 63.8 for the unmasked frozen baseline. Folds, split role and head differ, so this is suggestive only.
- With 5 folds and a fold std near 2 pp, an unpaired difference has a standard error near 1.4 pp, so +1 pp is not resolved. No paper gives paired differences.
- With 336 French clips, a fresh 1024→256 projector (262k weights) plus attention is far more flexible than the regularised logistic regression in use. The smallest corpus tested with attention pooling had 2,793 utterances. I expect no reliable French gain.
- The French mean-only result (+4.79 pp for the shared head) hints that halving the feature size matters more for French than adding attention. It was one arm of an exploratory run and was never tested on the French-only head.

### Gaps
- No source compares attention pooling with *masked mean + std* on Whisper with paired folds.
- No learning-curve evidence at 300-400 clips.

---

## Does the DLF-EEND fusion branch transfer to a 2-layer DistilHuBERT or small Whisper student, and is it free at inference?

### Takeaway
It is free at inference by construction, because the branch is deleted, but the paper reports no timing and is silent on the extra training cost. Transfer to a 2-layer student is unlikely to help, and the paper's own table shows a badly chosen fusion branch makes the main model worse.

### Cited Findings
- "During inference, only the main branch is retained"; the auxiliary branch "is discarded" — [arXiv 2612.01778, Sec. 3.2](https://arxiv.org/abs/2612.01778)
- Main-branch DER after dropping the branch, by fusion type (baseline 4.90 simulated / 13.46 CALLHOME): concatenation 6.29 / 14.10, weighted sum 7.69 / 13.66, simple average 4.45 / 12.28, dynamic routing 2.00 / 11.54 — [arXiv 2612.01778, Table 4](https://arxiv.org/abs/2612.01778)
- Encoder: 4 blocks, D = 256, trained from scratch on 100,000 simulated mixtures — [arXiv 2612.01778, Sec. 4](https://arxiv.org/abs/2612.01778)
- This project's learned layer sum in a fine-tuned English teacher gained +0.12 pp vs the same seed. French lost 2.8 — [notes.md:33-35, 917](../../autoresearch/notes.md)

### Inferences
- The benefit comes from an extra loss reaching lower layers (deep supervision). In a 4-block network trained from scratch that can matter. DistilHuBERT is pretrained and has two blocks, so the loss is already one block away from the first.
- Routing assigns weights *per frame* because diarization has a label per frame. Emotion has one label per clip, so the per-frame adaptivity has no direct supervision.
- "Zero overhead" would also hold for reading a weighted sum of layers at inference: both layers are computed anyway. Free inference is not a distinguishing advantage for a 2-layer model.
- For a small Whisper student (4-12 blocks) the same branch is possible but adds nothing specific. The harder problem there is Whisper's fixed 30 s input for a 6 s window.

### Gaps
- No timing, parameter count, seeds or variance in the paper. No emotion or classification experiment.

---

## Exact formulas for the useful heads

### Takeaway
Two heads are worth keeping on file: masked attentive statistics pooling initialised to equal mean + std, and the QKV head with a padding mask added. A single fixed middle layer is simpler than any fusion head and is what the evidence supports.

### Cited Findings
Notation: h_t ∈ R^d is the frame vector, m_t ∈ {0,1} marks real frames, T is the frame count.

- **Current project pooling**: μ = Σ m_t h_t / Σ m_t, σ = sqrt(Σ m_t (h_t − μ)² / Σ m_t), logits = W[μ; σ] + b — [mtkd4ser/models.py](../../mtkd4ser/models.py)
- **Soft attention, one vector**: e_t = uᵀh_t, α = softmax_t(e), c = Σ α_t h_t. Costs d parameters — [arXiv 2606.03359, Eqs. 3-4](https://arxiv.org/abs/2606.03359)
- **Multi-head attentive average pooling**: e_t = tanh(h_t W1 + b) w2 + k (dropout on the tanh), V = H W^V, head_i = softmax(e_i)ᵀ V_i, a = concat(heads) W^out. H is first projected to 256-d and normalised. Head size 4, with 12 heads (IEMOCAP) or 6 (ShEMO) — [arXiv 2602.06000, Eqs. 2-7, Sec. 4.2](https://arxiv.org/abs/2602.06000)
- **QKV pooling (query = the clip's own mean)**: q = mean_t(h_t), head_i = softmax((q W_i^Q)(H W_i^K)ᵀ / sqrt(d_k)) · H W_i^V, concatenated and projected — [arXiv 2602.06000, Eq. 8](https://arxiv.org/abs/2602.06000)
- **Learned layer mix**: h_t = Σ_l softmax(w)_l h_t^l, with w initialised uniform — [arXiv 2611.29871, Sec. 2](https://arxiv.org/abs/2611.29871)
- **DLF dynamic routing**, per frame t: v_j^l = h^l W^l reshaped to N capsules of size D′. Start b_j^l = 0 and repeat R times: r_j^l = softmax over layers l of b_j^l; s_j = Σ_l r_j^l v_j^l; C_j = (‖s_j‖² / (1 + ‖s_j‖²)) · s_j/‖s_j‖; b_j^l ← b_j^l + ⟨v_j^l, C_j⟩. Then h^aux = Linear(concat_j C_j) and L = L_main + λ L_aux with λ = 1. Settings: N = 4, D′ = 256, R = 3 in training and 2 in adaptation — [arXiv 2612.01778, Eqs. 6-12, Alg. 1](https://arxiv.org/abs/2612.01778)

### Inferences
- **Masked attentive statistics pooling (my recommended form, combining the above)**: e_t = vᵀ tanh(W h_t + b); α_t = m_t exp(e_t) / Σ_s m_s exp(e_s); μ = Σ α_t h_t; σ = sqrt(max(Σ α_t h_t² − μ², ε)); logits = W_c[μ; σ]. Initialise v = 0, so α is uniform and the head starts *exactly* as the current mean + std. Weight decay on v then shrinks towards the baseline, which is the right prior for 336 clips. The weighted std follows Okabe et al. 2018, the source cited by 2602.06000. I did not re-read that paper.
- **QKV with a mask**: replace q with the masked mean and set attention scores to −∞ where m_t = 0. The published version has neither.
- Size of a DLF branch at D = 768 with the paper's N and D′: about 0.79M weights per layer plus 0.79M for the output projection, all training-only.
- For Hugging Face Whisper, intermediate `hidden_states` are taken before the encoder's final layer norm while `last_hidden_state` is after it. Standardise features per layer before a linear head, or scale differences will be mistaken for layer quality.

### Gaps
- The multi-head factorised attentive pooling (MHFA) equations used in 2611.29871 are only cited there. The original (arXiv 2210.01273) was not accessible, so no formula is given here.

---

## Paper note: 2611.29871, Which Layer to Trust?

### Takeaway
Careful small study with a useful warning about dev-set layer selection. The task is fake-singing detection, so its depth numbers do not transfer to emotion.

### Cited Findings
All from [arXiv 2611.29871](https://arxiv.org/abs/2611.29871).

1. **Identity.** "Which Layer to Trust? Layer Selection in Frozen Speech Encoders for Singing-Voice Deepfake Detection under Signal Corruption". Benjamin Hurt, Yefei Yang (UC Santa Barbara). v1, 23 Nov 2026. No venue stated in the PDF.
2. **User's note.**
   - "Intermediate layers beat final layers under noise": **mostly correct for XEUS**. Last minus L10 is +1.99 pp EER clean and +4.2 to +7.3 pp under noise. **Wrong under reverberation**: −0.18 ± 1.44 pp, the upper layers catch up (Sec. 3.3). XLS-R's last layer is 4.4-5.5 pp worse than its best in all four conditions tested (Sec. 3.5).
   - "...than naive learned layer mixtures": **correct against the best layer in hindsight** (XEUS clean 8.84 vs 7.50, 3 of 4 seeds). **Not against the layer a practitioner would pick**: the mix beats the dev-selected L8 by 0.99 pp on clean main EER.
   - "Richer acoustic/paralinguistic structure": **not in the paper**. It measures spoof detection error only.
   - "Domain shift": only an exploratory, post-hoc analysis of one unseen commercial synthesiser (A14).
3. **Method.** Frozen encoder. One head per layer (linear + LayerNorm + MHFA with K = 64, H = 8 + LayerNorm + linear), plus one head on a softmax layer mix. All heads of a seed see the same batches, so layer differences are paired within a seed. AdamW 1e-4, at most 20 epochs, early stopping on dev EER.
4. **Evidence.** CtrSVDD: 84,404 train, 43,625 dev, 92,769 test clips. XEUS 3-4 seeds, XLS-R 2 seeds. Test attacks are unseen in training. Class-stratified bootstrap over singers. Dev EER spans only 1.23-1.65% across L3-L12 while test EER spans 7.50-15.10%. The clean XEUS last-minus-L10 gap does **not** survive singer resampling (spoofs come from 11 singers).

### Inferences
5. **Use here.** Two habits rather than a component. (a) Do not pick a Whisper or WavLM layer by dev UR: with 84 French dev clips the ranking would be noise. Fix one middle layer in advance. (b) Fit all layer heads on the same cached features and folds so contrasts are paired, which `finetuned_layer_probe.py` already does. Not tried for Whisper. The noise result matters little for the extension, since the student has two blocks.
6. **Hypothesis H1** (below) borrows this design.
7. **Verdict: WORTH TRYING LATER.** The selection warning is directly applicable, but the task and encoders differ.

### Gaps
- Whether the dev failure comes from low dev error, different attacks or both is left open by the authors.

---

## Paper note: 2612.01778, DLF-EEND

### Takeaway
A training-only auxiliary branch for speaker diarization. Large relative gains, but from single runs with the key setting chosen on the test sets.

### Cited Findings
All from [arXiv 2612.01778](https://arxiv.org/abs/2612.01778).

1. **Identity.** "DLF-EEND: Dynamic Layer Fusion for End-to-End Speaker Diarization". Bongsu Jung, Wooil Kim (Incheon National University). v1, 1 Dec 2026. The user's "IEEE SLT 2026" is **not stated in the PDF**.
2. **User's note.**
   - "Zero-inference-overhead": **correct by design** (Sec. 3.2). No timing is given.
   - "Dynamic layer-fusion branch during training": **correct**.
   - "Adaptively weights low-level acoustic cues and high-level layers": **partly**. Figure 2 shows Layer 4 dominating the average, Layer 1 active in one capsule, and Layers 2-3 near zero. This is one simulated and one real recording, with weights min-max normalised.
3. **Method.** Formulas above.
4. **Evidence.** Test: 500 simulated mixtures and 148 CALLHOME recordings, two speakers. DER 4.90 → 2.00 (simulated) and 13.46 → 11.54 (CALLHOME), i.e. 1.92 points on real data (the "14.26%" is relative). Against the closest rival RX-EEND (per-block loss) the real-data gain is 0.80 points (12.34 → 11.54). Capsule count changes CALLHOME DER between 11.54 and 12.60, and the reported 4 is the best on both test sets. No dev set for this choice is mentioned. No seeds or variance.

### Inferences
5. **Use here.** Would touch `models.py` (expose both hidden states and add the branch) and `pipeline.py` (extra loss). About a day with tests. The nearest thing tried is A002's layer sum in a teacher (no gain). It adds no French information.
6. **Hypothesis.** Not warranted. If someone insists, the honest control is a plain CE head on DistilHuBERT block 1 with λ fixed. I would predict |change| < 1 pp in mean UR, which this project cannot resolve.
7. **Verdict: CITE ONLY.** Example of deep supervision that disappears at inference.

### Gaps
- Training overhead not stated. No significance test.

---

## Paper note: 2612.05670, Heard but Not Spoken

### Takeaway
About why a speech-to-speech LLM *responds* badly to tone, not about emotion recognition. Its own numbers contradict the idea that middle-to-late layers are special for decoding.

### Cited Findings
All from [arXiv 2612.05670](https://arxiv.org/abs/2612.05670).

1. **Identity.** "Heard but Not Spoken: Locating and Mitigating the Paralinguistic Bottleneck in Spoken Language Models with Warning-Elicited Preference Training" (the user's title omits the ending). Hsiao-Ying Huang, Abdelrahman Mohamed, Hung-yi Lee. v1, 3 Dec 2026. No venue stated.
2. **User's note.**
   - "Macro AUC 0.798-0.991 at layer 24": **correct**, but the range spans five attributes. Sarcasm is 0.798 and gender 0.991. **Emotion is 0.949**, accuracy 71.7% over 8 classes (Table 1).
   - "Decodable in intermediate-to-late layers": **misleading**. Mean accuracy selectivity is 0.439 at layer 1, 0.473 at layer 12, 0.484 at layer 16 and 0.464 at layer 24. The authors say decodability rises early and then is "relatively stable" (App. B).
   - "Drop off without explicit supervision": **wrong as worded**. What drops is a different quantity, the cosine separation between contrasting inputs in the speech channel, from 7.8 to 0.3 (×10⁻⁴) between layers 20 and 28 (Sec. 4.3). After their preference training the drop persists (15.0 to 0.8). No comparison of training with and without emotion labels is made.
3. **Method (reusable part).** Multinomial logistic probe, 5-fold, 5 seeds, features standardised on the training fold, plus the same probe on permuted labels. Selectivity = real score minus permuted score.
4. **Evidence.** Probes are on the hidden states of Step-Audio2-mini (an LLM, layers up to 28) at response-token positions, not on a speech encoder. Speech is synthesised by an instruction-following TTS. 800 emotion items, 3,584 features against 640 training items per fold. Speaker- or text-disjoint folds are not mentioned. The main result is a judged win-rate, 37.0% → 58.1% on SpeechParaling-Bench.

### Inferences
5. **Use here.** The permuted-label control is a cheap sanity check for French probes, where features (2,048) also far outnumber clips (336). It would add a few lines to a study script. The training method needs a generative model and does not apply.
6. **Hypothesis.** None.
7. **Verdict: CITE ONLY.** Supports "information can be decodable yet unused", an apt analogy for B029, where a better teacher head did not help the student.

### Gaps
- Probe results on natural, speaker-disjoint speech are not given.

---

## Paper note: 2606.03359, ResLSTM-SA

### Takeaway
A tiny MFCC + LSTM model on RAVDESS. The gain comes from an extra residual LSTM layer. Attention pooling is in every variant, so its effect is never measured.

### Cited Findings
All from [arXiv 2606.03359](https://arxiv.org/abs/2606.03359).

1. **Identity.** "Speech Emotion Recognition using Attention-based LSTM-Network with Residual Connection". Daniil Krasnoproshin, Maxim Vashkevich (BSUIR, Minsk). v1, 2 Jun 2026. "DSPA 2026" is **not stated in the PDF**.
2. **User's note.**
   - "Lightweight attention": **correct** (28.0k-108.9k parameters).
   - "Residual pooling": **wrong**. The residual adds the first LSTM's output to its input features, before the second LSTM. Pooling is plain soft attention from a 2017 paper (Sec. III).
   - "Alternative to uniform mean/std pooling": **not tested**. There is no mean or mean + std baseline.
3. **Method.** 34 MFCC + 12 chroma per frame (d = 46) → LSTM1 (hidden 46) + skip → BatchNorm → LSTM2 (hidden 32/64/128) → soft attention → linear.
4. **Evidence.** RAVDESS, 1,440 clips, 24 actors, **8 classes**, two sentences, speaker-independent 5-fold, 10 seeds. UAR: LSTM-SA h32/h64/h128 0.5352 / 0.5751 / 0.5895, ResLSTM-SA 0.6130 / 0.6232 / 0.6107, std about 0.01 across seeds. At equal size (28.3k vs 28.0k) the gain is 3.8 pp. The abstract and Table II use the **best of 10 seeds (0.6517)** against others' single numbers. Fine-tuned wav2vec 2.0 models reach 0.82. No separate test fold is described, so tuning and scoring appear to share folds. There is no ablation of a second LSTM without the skip.

### Inferences
5. **Use here.** At most a rival to the existing `mfcc-cnn` student (about 0.3M parameters), which already fills that role. A 47k model would be far faster in the browser, but 0.62 on 8-class acted speech with two fixed sentences is no evidence for IEMOCAP or CaFE.
6. **Hypothesis.** None warranted.
7. **Verdict: CITE ONLY.** Small-model reference point.

### Gaps
- Latency is claimed as an advantage but not measured.

---

## Paper note: 2612.01740, PERE

### Takeaway
The user's description does not match this paper. It has no pooling layer of any kind.

### Cited Findings
All from [arXiv 2612.01740](https://arxiv.org/abs/2612.01740).

1. **Identity.** "Query-Oriented and Reasoning-Aware Perception for Versatile Speech Understanding". Weidong Chen, Yayue Deng, Rongjie Huang, Jiankun Zhao, Yuanyuan Wang, Helen M. Meng, Xixin Wu (CUHK). v1, 1 Dec 2026. No venue stated.
2. **User's note.** "Query-conditioned attention pooling as an alternative to mean/std pooling": **not in the paper**. The words "pool" and "attention" do not occur in its extracted text. "Query-oriented" means a user's *text question* decides which of six aspects (emotion and prosody are two) a speech LLM should describe in words.
3. **Method.** Qwen2.5-Omni-7B, fine-tuned and then trained with GRPO-style reinforcement learning, writes a description. A frozen text LLM answers from it. Reward = 0.1 format + 0.2 aspect F1 + 0.7 answer correctness.
4. **Evidence.** Question-answering benchmarks, e.g. MMAU test-mini 74.47 vs 70.57 for the base model and MMSU 63.16 vs 60.57. No emotion-recognition result, no seeds or intervals. Trained on 16 H100s. Latency on an H100 is 1.28 s + 0.29 s per query, vs 0.17 s for the direct model.

### Inferences
5. **Use here.** None. The idea the user wanted exists in **arXiv 2602.06000**: QKV pooling, where the query is the clip's own mean (formula above).
6. **Hypothesis.** None.
7. **Verdict: NOT RELEVANT.** Wrong model class, task and compute scale.

### Gaps
- None that matter here.

---

## What should the project test?

### Takeaway
One cheap, analysis-only check is worth doing: a pre-registered middle-vs-last layer contrast for both frozen encoders. Attention pooling can ride along on the same cached features. Neither is likely to improve the deployed student.

### Cited Findings
- Paired French intervals here have typically been ±5-7 pp, and one French clip is about 1.2 UR points — [notes.md:924](../../autoresearch/notes.md)
- wav2vec2 block-6 fold differences ranged +2.4 to +6.6 pp on English — [a011_block6_report.txt](../../autoresearch/reports/a011_block6_report.txt)
- A 3-block wav2vec2-base student (30.8M) scored about 3.6 pp below DistilHuBERT, so naive truncation has already failed once — [notes.md:77-79](../../autoresearch/notes.md)

### Inferences
**H1 (TEST NOW): layer contrast on frozen features**
- *Change*: cache per-layer masked mean + std for frozen WavLM Base+ and Whisper-medium. Use the A012 classifier (StandardScaler + logistic regression, C = 0.1). Two primary contrasts, fixed in advance: WavLM block 6 vs 12, and Whisper block 16 vs 24. Other layers are descriptive only.
- *Mechanism*: the top blocks of masked-prediction encoders specialise to the pretext task. Whisper's encoder output does not to the same degree.
- *Prediction*: WavLM block 6 beats 12 by **+5 pp or more** on CaFE (basis: +4.5 to +11.4 on RAVDESS, EmoDB, EMOVO). Whisper block 16 is **within ±2 pp** of block 24 (basis: Whisper-small L8 vs L12, −0.5 on IEMOCAP and +0.8 on ShEMO).
- *Disproved if*: WavLM block 6 ≤ block 12 in the fold mean, or Whisper block 16 differs from 24 by more than 3 pp with the same sign on at least 4 of 5 folds.
- *Detectable?*: WavLM French is borderline at +5 and visible at +10. Adding public CREMA-D and RAVDESS gives enough speakers to check that the pipeline reproduces the published sweep. The Whisper prediction is a near-null, so CaFE alone cannot confirm it.
- *Cost*: frozen features and linear heads only, public data, CPU possible. CPU time for Whisper-medium was not measured. `finetuned_layer_probe.py` already contains most of the code.
- *Decision it changes*: how A011's French gap is reported, and which layer any later frozen probe or feature-matching target reads. It does not by itself improve the student.

**H2 (WORTH TRYING LATER): zero-initialised masked attentive statistics pooling vs masked mean + std on Whisper-medium**
- *Prediction*: +0 to +1.5 pp on English, no resolvable change on French.
- *Disproved if*: English gains 3 pp or more on at least 4 of 5 folds.
- *Note*: include a mean-only arm on the **French-only** head. It is free, it was never run, and the shared head favoured mean-only on French by 4.79 pp.
- Needs frame-level features (up to 1,500 × 1,024 per clip), so it costs more storage than H1.

**Not recommended**: DLF routing in the student, PERE, ResLSTM-SA, or learned layer mixes (no gain in A002, and below the best single layer in 2611.29871).

### Gaps
- Whether the first 6 blocks of WavLM Base+ would make a better *student* than DistilHuBERT is open. The layer sweep suggests little emotion signal is lost by stopping there, but the wav2vec2 truncation result argues against it, and four extra blocks may break the 2 s browser hop. Latency would have to be measured first.
