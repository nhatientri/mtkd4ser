# Cite AMRD, don't adopt its method

AMRD ([arXiv:2607.25289](https://arxiv.org/pdf/2607.25289v1)) is relevant to MTKD4SER as related work and as a thesis contrast, but it is a weak source of methods to borrow. It shares your task family (multi-teacher distillation for speech emotion recognition) and your IEMOCAP protocol. It does not share your problem: both of its teachers and its student use the same English corpus, and it leaves cross-language evaluation to future work. That gap is the one your project covers, so cite it there. Do not port its SVM teacher weighting: it gives one weight per teacher per batch, the kind of batch-level weighting CHANGE5 removed as a bug, and it uses neither labels nor language. Its relational loss is the more portable half, but its reported IEMOCAP effect is smaller than your folds can detect. If you want evidence beyond a citation, run the offline check on cached logits described below before spending any GPU time. Your repository already lists the paper as prior art in [recognition_hypotheses.txt](../autoresearch/reports/recognition_hypotheses.txt), but the technical report does not mention it.

## The task matches, but the teachers' roles do not

AMRD distils data2vec Large and WavLM Base+ into log-Mel CNNs of 0.78–11.7 M parameters. For each batch, it fits a one-class SVM to each teacher's 16×16 logit-similarity matrix and turns the mean decision value into that teacher's weight. A second loss, RSMD (relational similarity matrix distillation), makes the student's matrix of feature correlations between clips match each teacher's ([Sec. III–IV](https://arxiv.org/pdf/2607.25289v1)).

| | AMRD (paper) | MTKD4SER (recorded) |
| --- | --- | --- |
| Teachers differ by | Architecture and pre-training | Language: one English, one French |
| Teacher weighting | One value per batch, no labels | Per clip, by known language |
| What is transferred | Logits and feature similarities | Logits only |
| Student | Small log-Mel CNN | Pretrained DistilHuBERT, 23.7 M |
| IEMOCAP | 4 classes, leave-one-session-out | Same |
| Uncertainty | SD over folds; no seeds or significance test reported | Paired bootstrap over 5 folds × 2 seeds |

In AMRD, both teachers were trained on the corpus being scored, so choosing between them is a question of degree. In your project, one teacher is usually out of its language on any given clip. **Nothing in the paper tests that case** ([Sec. VI](https://arxiv.org/pdf/2607.25289v1)).

The IEMOCAP numbers can sit side by side with caveats, because the paper's UA is your UR. AMRD's best student reaches 52.65% ([Table I](https://arxiv.org/pdf/2607.25289v1)), while your label-only student reaches 62.13% on English test ([report](../autoresearch/reports/whisper_distillation_report.txt)). Our reading is that the gap reflects pretraining and model size, not a better distillation method. Your student also trains on French.

## The SVM weighting solves a problem you don't have

Language routing already sends each clip to its competent teacher. Replacing it with a batch-level score would bring back the failure described in [CHANGE5](../changes/CHANGE5.md), where a French clip in a batch of 7 English and 1 French took 87.5% of its signal from the English teacher.

You have also tested the nearest alternatives. The confidence router (B006) ended up near uniform, at 0.53 / 0.47, because each teacher is confident even on the other language's clips. It scored about 1 point below language routing, on one fold and one seed. Dropping teacher answers that contradict the label (B015) changed the dev mean by −0.07 [−1.58, +1.45] over five folds and two seeds ([notes.md, B006 and B015](../autoresearch/notes.md)).

There is also a concern about the score itself, and it is **ours, not the paper's**. We implemented Eqs. 1–3 in scikit-learn on synthetic logits. In several separate simulations at batch 16, two-teacher weights stayed between about 0.44 and 0.57. A confident teacher making random predictions scored the same as one that was 90–95% accurate ([simulation notes](<../research_notes/AMRD relevance to MTKD4SER/amrd_paper.md>)). If real logits behave this way, "SVM weighting" is close to uniform averaging. This used neither the authors' code, which we could not find, nor your logits. The paper reports no weight values and may scale the score in a way it does not state. Treat it as something to test, not as a flaw you can assert in the thesis.

## The relational loss is portable but too small to measure

RSMD needs no labels and no projection layer, and you have never run a loss of this kind. The nearest result is B026, which matched Whisper's pooled features clip by clip for French. It changed French test UR by −0.42 [−2.60, +1.56] against English-only distillation ([report](../autoresearch/reports/whisper_french_features_report.txt)). That counts against point-wise feature matching, not against relational transfer.

The expected gain is the obstacle. On IEMOCAP, the paper's ablation gives RSMD **+0.16 and +0.33 UA over uniform weighting, and −0.15 and +0.37 when added to the SVM** ([Table III](https://arxiv.org/pdf/2607.25289v1)). From the fold differences in your B026 report, we estimate that an added loss term becomes detectable at about 0.9 points on English UR and 1.6 on the two-language mean (five folds, two seeds, 80% power). Those thresholds rest on only five fold values each, so they are rough.

French would gain almost nothing. AMRD averages the relational loss over both teachers, which here would make the student copy the French teacher's structure on English clips. Restricting it to same-language pairs avoids that, but on S1F1 only 336 of 4,301 training clips are French ([CHANGE2](../changes/CHANGE2.md)). By our calculation, about 12% of random batches of 8 would contain even one French pair. RSMD would also need a new feature cache, since the current one stores logits only.

Your main bottleneck looks different anyway. The fine-tuned teachers mostly repeat the training labels: 94.1% agreement for English and 96.4% for French on fold 1 ([notes.md, D001 outcome](../autoresearch/notes.md)). Changing how teachers are weighted does not change what they say. The one reliable gain came from different teachers, the frozen Whisper heads (B024), at **+2.12 [+1.03, +3.30] on English**. The two-language mean did not improve: −0.35 [−3.49, +2.79] ([report](../autoresearch/reports/whisper_distillation_report.txt)).

## The paper's gains are suggestive, not established

AMRD reports the best UA in seven of eight student–dataset settings, by 0.04 to 2.94 points over the best single-teacher method. The exception is MobileNetV3 on CREMA-D, where it also falls below the no-distillation student ([Tables I–II](https://arxiv.org/pdf/2607.25289v1)). From the published fold SDs, our rough unpaired t-values against the best single-teacher method never exceed about 1.6. A paired test could be sharper, but the paper gives no per-fold results.

Three gaps matter if you cite the results. Uniform two-teacher averaging appears only in the ablation, for two of four students, and no other adaptive weighting method is run. The validation split used for model selection is not described. Table IV also appears to contain an error: its IEMOCAP EfficientNet-B0 entry without RSMD is 47.58, but Table III gives 47.58 as the **WA** for that configuration and 48.12 as its UA. We checked both tables in the paper text. With 48.12, the RSMD gain there is 0.37 points, not 0.91.

The novelty is incremental too. [AE-KD's code](https://github.com/AnTuo1998/AE-KD) already derives teacher weights from a one-class SVM, applied to gradients, and AMRD does not cite it. [Cubic KD](https://github.com/Fly1toMoon/Cubic-Knowledge-Distillation) already targeted knowledge "among instances" for small emotion-recognition students. AMRD cites it but describes it only as averaging KL over temperatures.

## Cite it now, and test offline only if needed

In related work, a sentence like this is safe: "AMRD combines batch-level adaptive teacher weighting with relational distillation for monolingual SER and leaves cross-language evaluation to future work; we study teachers that specialise in different languages, with paired tests across held-out speakers." Pair it with your own null result on the two-language mean, which makes the contrast honest. The thesis source is not in this checkout, so check whether it already cites the paper.

Three other papers deserve more space. [Bijoy et al.](https://arxiv.org/abs/2506.08717), the cosine-routing work you started from, uses IEMOCAP and CaFE. Its French UR fell from 77.1 to 73.4 against multilingual fine-tuning, on a single 84-clip split, and the authors attribute this to routing that often misses the French teacher. [MUST](https://arxiv.org/abs/2310.18865), on low-resource multilingual speech recognition, found one matched teacher best (41.44% character error), ahead of adaptive weights (42.93) and uniform weights (44.20). [CA-MKD](https://arxiv.org/abs/2201.00007) weights teachers by their error against the true label, and is the better-supported adaptive method.

If you want evidence on the weighting, compute AMRD's weights on real training batches from cached logits. The English teachers (wav2vec2-base, the pooled WavLM and the Whisper head) give the closest match to AMRD's setting, where every teacher knows the data. Drop the idea if at least 95% of batches give weights within 0.45–0.55. This needs no training, but the caches must be fetched from Kaggle because they are not in the repository. For RSMD, first check whether teacher feature similarities on training clips carry anything beyond "same label or not". That requires extracting features. Run a student arm only if they do, using frozen Whisper features, same-language pairs and English UR as the primary metric.

A better use of GPU time is the comparison AMRD argues about but never runs. It says cosine routing reinforces what the student already believes, without testing it. Your notes and rankings record **no cosine-routing run since the CHANGE5 fix**, and your language, uniform and confidence comparison covers one fold and one seed per alternative. Running all four routers across five folds would address a question neither paper answers, although differences near 1 point may stay unresolved.

## Limits of this review

We read only v1 (28 July 2026), from arXiv's Google Cloud mirror. The arXiv listing page and Semantic Scholar were unreachable, so later versions, acceptance notes and citing papers are unchecked. We found no code release, venue or replication, which does not prove none exists. Check the listing page once before submitting. Project numbers are as recorded in the notes and reports, because the raw results are not in this checkout.

## Conclusion

AMRD sharpens how to describe your contribution more than it changes what to build. It assumes teachers that all know the data and asks which one is more coherent. Your experiments ask what happens when teachers know different languages, and they suggest that what the teachers say matters more than how they are weighted. Framed that way, a careful null result on the two-language mean answers a question AMRD leaves open.
