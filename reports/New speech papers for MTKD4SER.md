# Test Whisper-base before borrowing new losses

None of the 21 papers we could read gives a ready method that should raise your student's score. **The best lead came from our own tests: a fine-tuned Whisper-base encoder beat a fine-tuned DistilHuBERT by 8.2 points of unweighted recall (UR), 95% interval [+3.7, +12.6]**, averaged over French and acted English. Do not claim that gain yet: DistilHuBERT was less trained after the same five epochs, only one seed was run, and the English was not IEMOCAP ([experiments, X10](../research_notes/New%20speech%20papers%20for%20MTKD4SER/experiments.md)). The next step is a confirming GPU run with your own recipe. The second finding affects the thesis: Oréau's sentences largely give away the emotion, so your 94.90% Oréau score is not evidence of French emotion skill. The third is that much of Whisper's French lead over WavLM disappears when WavLM is read at a middle layer. Of your notes on the 22 papers, six are mostly right, ten are partly right or overstated, five are wrong on a main point, and one (RepMAP) could not be checked because we could not find the paper.

The report keeps three kinds of evidence apart. "The paper claims" means a published result. "The project recorded" means your own notes and reports. "Our test" means the ten experiments, X1 to X10, run for this review.

## What to do next, in priority order

**First: run Whisper-base as the student.** Compare it with the DistilHuBERT label-only baseline in [recipe_B_ftbase.args](../autoresearch/recipe_B_ftbase.args), on your IEMOCAP and CaFE folds with two seeds. Use dev scores first, and add distillation only if the label-only model wins. Three details matter:

- Crop the input to the real clip length. Whisper normally pads to 30 seconds, and that removes the speed advantage.
- Add a new opt-in backbone. `FrozenSpeechProbe` cannot be reused, because it pads and stays frozen.
- Give both models the same number of updates, and report training UR for both. Your DistilHuBERT recipe reaches a training UR of 0.95 to 0.96 ([notes](../autoresearch/notes.md)), so this run answers the undertraining question directly.

Before training, export the cropped encoder and time it in the browser. If it cannot finish well inside the extension's 2-second step, it cannot replace the current model. For the score, your earlier intervals on the two-language mean were about ±3 points ([distillation report](../autoresearch/reports/whisper_distillation_report.txt)). A gain below about 3 points will therefore probably stay unresolved.

**Second: check two statements in the thesis.** This needs no computing. We have not seen the thesis text, so look for both and correct them if they are there. Do not present the Oréau score as emotion recognition, and name the WavLM layer next to the French Whisper gap. Both are explained below.

**Third: split English scores into scripted and improvised IEMOCAP clips.** Scripted dialogues repeat across sessions, and your data preparation keeps both kinds ([cross-lingual notes](../research_notes/New%20speech%20papers%20for%20MTKD4SER/crosslingual_papers.md)). Whisper was trained to recognise words, so it may gain more from repeated scripts than other encoders. We could not test this because IEMOCAP is private. Do it for saved dev predictions, and again for the Whisper-base run.

**Fourth: try a lower speech minimum in the extension.** Your evaluation recorded that 7 of 55 English sadness clips never reach the model. With one clip from another class, eight clips are missed, and all have 0.70 to 0.99 seconds of detected speech, just under the 1.0-second rule ([evaluation](../chrome-extension/EVALUATION.md)). In a small pilot with 800 non-speech clips, lowering the Silero minimum from 1.0 to 0.65 seconds raised false passes only from 1 to 6 ([pilot](../research_notes/New%20speech%20papers%20for%20MTKD4SER/preprocessing_papers.md)). Change it for Silero only, not for the energy fallback. The value 0.65 was chosen after seeing the missed clips, so check it on sad clips from other folds, and check that predictions on such short speech are still good.

**Later, if time allows:** score the current model on dev clips with added music and noise, and test per-speaker normalisation on IEMOCAP under realistic limits (see below). Do not spend GPU time now on contrastive loss, attention pooling, out-of-fold targets or per-language scaling.

## Three predictions were wrong, and one idea lost its support

All scores are UR in percent on speakers not seen in training. Brackets are 95% intervals. "Cropped" means Whisper saw only the clip; "padded" means the 30-second input your project uses. Every number comes from [experiments.md](../research_notes/New%20speech%20papers%20for%20MTKD4SER/experiments.md), with raw outputs in [raw_results](../research_notes/New%20speech%20papers%20for%20MTKD4SER/raw_results/).

| Test | Prediction | Result | Outcome |
|---|---|---|---|
| **X1** Oréau: also hold out sentences | Drop of 15 or more | 94.7 → 75.2, **-19.5 [-24.0, -15.1]** | Held |
| **X2a** WavLM Base+: block 6 instead of 12 | CaFE +5 or more | CaFE 69.1 → 77.8, **+8.7 [+2.4, +15.1]**; also up on RAVDESS (+7.7) and CREMA-D (+3.9) | Held |
| **X2b** Whisper-medium: block 16 instead of 24 | Within ±2 | CaFE cropped +5.6 [+0.9, +9.7]; padded +3.1 [-0.3, +7.3] | **Wrong** on cropped input; unresolved on padded |
| **X3** Frozen Whisper: crop instead of pad, CaFE | Loss under 2 | Base -3.0 [-5.0, -0.9]; small -3.6 [-6.6, -0.2]; medium -7.5 [-11.1, -3.3] | **Wrong** for all three; only medium passed our failure line of 4 |
| **X4** One feature scaler per language | French +1.5 to +3 | French +0.7 [-1.0, +2.8]; English -0.3 [-0.8, +0.2] | Below prediction, unresolved |
| **X5** Add supervised contrastive loss | French 0 to +2 | French +1.7 [+0.6, +3.0] at weight 0.5, +1.0 [+0.1, +1.9] at weight 1.0; English +0.1 and +0.3 | In range, weak evidence |
| **X6** Attention pooling instead of mean + std | Within ±1.5 | CaFE +3.2 [+1.0, +5.5]; CREMA-D +1.6 [0.0, +3.1] | **Wrong** on CaFE |
| **X7** CaFE: also hold out sentences | Drop of 2 to 6 | Padded Whisper **-2.5 [-4.1, -0.8]**; WavLM block 6 -0.5 [-2.8, +1.6] | First result corrected, see below |
| **X8** Teacher targets from unseen speakers | Calibrated version 0 to +2 over labels | French: in-sample +2.0 [+0.3, +3.7]; out-of-fold +1.7 [-0.8, +4.1]; calibrated +2.0 [-0.6, +4.5] | In range, but **the idea is not supported** |
| **X9** Normalise features per speaker | CaFE +3 or more | CaFE cropped +5.4 [+2.6, +8.7]; padded +8.3 [+3.0, +14.2] | Held, with a serious limit |
| **X10** Whisper-base student vs DistilHuBERT | Mean +3 or more | French 69.3 → 77.8, +8.5 [0.0, +16.8]; English 71.2 → 79.0, +7.9 [+4.6, +11.1]; mean **+8.2 [+3.7, +12.6]** | Held, with a serious limit |

### Whisper-base looks better and faster, but the test was not fully fair

In X10 all models trained for five epochs on 10 CaFE speakers and 12 CREMA-D speakers, with labels only. Final training loss was **0.25 to 0.38 for DistilHuBERT and 0.00 to 0.02 for Whisper-base**. Some of the 8.2 points may therefore come from DistilHuBERT needing more epochs. French was also noisy: Whisper-base won five of six folds, with gaps from -12.5 to +27.1 points.

Speed is a second reason to run the confirming test. On one CPU thread with 6 seconds of audio, the cropped Whisper-base encoder took **100 ms, against 384 ms for DistilHuBERT**. Padded to 30 seconds, it took 709 ms. These are native PyTorch timings with random weights, not browser timings. X3 is a warning here, because cropping hurt frozen Whisper. The fine-tuned cropped model (77.8) was not below the frozen padded one (76.0) on CaFE, but we did not fine-tune a padded version, so the cost of cropping after fine-tuning is unknown.

SEW-tiny, an exploratory third model, matched DistilHuBERT (+0.3 [-2.4, +3.2]). It was also faster in a separate ONNX test (130 against 353 ms), so it is a reasonable fallback if Whisper-base fails.

### Out-of-fold targets and pooling are not worth a GPU run yet

X8 tested an idea from earlier in this work: teach the student with predictions the teacher made for speakers it had not seen. In French these targets were no better than ordinary in-sample ones, so the reason for the idea is not supported. In English they were slightly ahead (+1.2 against +0.7), which is too small to justify the extra work. X6 looks positive, but its trained mean + std baseline (72.3) was weaker than plain logistic regression on the same features (74.1). The gain over the probe your project really uses is only about 1.4 points. X5 is positive for French, but it rests on frozen features, three seeds and two tried weights.

### Per-speaker normalisation needs something real use does not have

X9 subtracts each speaker's own average from the features and divides by that speaker's spread. It uses no labels, but it needs **many clips of the test speaker with a balanced mix of emotions**. CaFE has 42 clips per actor in a fixed mix, so the speaker average is close to that person's general voice. In IEMOCAP the mix differs by speaker and conversation. In the browser extension the first window has no history, and an angry caller may stay angry throughout. The "speaker average" would then contain the emotion, and subtracting it would remove what you want to detect. A fair test would estimate the statistics from only a few, unbalanced clips.

## Two recorded project results need a new explanation

**Oréau is partly a sentence test.** The project recorded 94.90% on Oréau for the joint CaFE + Oréau head, with speakers held out ([report](../autoresearch/reports/joint_french_teacher_report.txt)). In X1, a Whisper-medium head trained on Oréau alone lost 19.5 points when the test sentences were also new. The drop also appears with other encoders, from 12.2 to 18.9 points. The most direct evidence uses no audio at all: guessing the emotion from the sentence alone scores **90.2%**. A recheck while writing this report gave 88% to 92%, depending on how the speakers are split. We did not rerun the 94.90% head itself.

This may also explain two French losses the project recorded. Adding labelled Oréau clips changed the student's French UR by -4.48 [-8.02, -0.73] ([report](../autoresearch/reports/oreau_control_report.txt)), and joint-head targets changed it by -2.81 [-6.15, -0.42] ([report](../autoresearch/reports/whisper_joint_french_report.txt)). The link is plausible, not proven, because Oréau also differs in speakers and recording. If you use Oréau again, hold out sentences as well as speakers.

**CaFE does not have the same problem.** Every CaFE sentence is spoken in every emotion, so the text cannot reveal the label. Our first X7 run showed a 9.4-point drop on new sentences, but that was specific to cropped Whisper. With padded Whisper-medium, your setting, the drop is 2.5 points, and with WavLM block 6 it is about zero. Use those numbers, not 9.4.

**Whisper's French lead depends on the WavLM layer.** The project recorded a 17.50-point lead for frozen Whisper-medium over WavLM Base+ on French, reading WavLM's last block ([rankings](../autoresearch/reports/experiment_rankings.txt)). In our setup the lead was 12.5 points [+4.9, +19.8] against block 12, but only **3.8 [-4.9, +10.6] against block 6**. For future frozen WavLM probes, read block 6 and fix that choice in advance. For padded Whisper, blocks 8 to 20 all scored 84 to 87, against 82 for the last block, but the test we planned (block 16 against 24) is unresolved.

## What each of the 22 papers offers

"Cite" means useful for the thesis text but not for the code. "Later" means there is an idea to try after the actions above. The numbers here are the papers' claims unless marked otherwise.

| Paper | Is your note right? | What is usable | Verdict |
|---|---|---|---|
| [2506.08717](https://arxiv.org/abs/2506.08717) Bijoy et al., your starting point | **Mostly.** 72.9 is weighted recall; the matching UR is 71.9. For French, cosine weighting often misses the French teacher | Related work. French UR fell from 77.1 to 73.4 with multilingual multi-teacher training. The [released code](https://github.com/aalto-speech/mtkd4ser) picks the distilled models' best epoch on English and French test data. We cannot confirm the published tables used that code, but do not compare 71.9 directly with your 62 to 64 | Cite |
| [2607.25289](https://arxiv.org/abs/2607.25289) AMRD | **Overstated.** It wins in seven of eight settings, not consistently. We could not verify the December OpenReview update | Contrast: its teachers share one English corpus, while yours differ by language. Do not copy its per-batch teacher weights | Cite |
| [2610.21941](https://arxiv.org/abs/2610.21941) Multi-attribute distillation | **Partly.** The setup is right; the evidence on emotion depth is weak and changes with training | Suggests w2v-BERT 2.0 or emotion2vec as frozen features. Do not use this model as a teacher: it trained on IEMOCAP, CaFE and Oréau | Later |
| [2612.00324](https://arxiv.org/abs/2612.00324) Wav2Nano, 157 KB | **Mostly.** It predicts arousal, dominance and valence, not your four classes; no weights found | Distil on much more audio than the labelled set; count operations per layer | Later |
| [2612.01296](https://arxiv.org/abs/2612.01296) Listening notes | **Mostly.** But the "compact" students have 7B and 30B parameters | One principle: a teacher that cannot hear a cue teaches the student to ignore it | Cite |
| [2612.01594](https://arxiv.org/abs/2612.01594) 0.1% bridge | **Wrong.** It links speech generators to audio decoders, not WavLM or Whisper teachers | Nothing | Not relevant |
| [2611.29040](https://arxiv.org/abs/2611.29040) SER across languages | **Partly.** No French, and no mixed-effects model was run for intensity | Independent support for middle layers. It also prompted X9 | Cite |
| [2606.06200](https://arxiv.org/abs/2606.06200) Zero-shot cross-lingual SER | **Partly.** It uses CaFE, but MELD instead of IEMOCAP, and no Oréau | A contrastive loss. Its French test has only 42 clips. Our X5 found a small French gain | Later |
| [2607.02920](https://arxiv.org/abs/2607.02920) CLeaD, depression | **Partly.** Base-Plus does not beat Large everywhere, and the layer 7–8 peak is weak | A leakage example: segment-level splits raised F1 from 0.628 to 0.856 | Cite |
| [2611.17686](https://arxiv.org/abs/2611.17686) Sentence meaning | **Wrong on the risk.** It covers single-speaker corpora and never mentions CaFE or IEMOCAP | It prompted the text-overlap checks (X1, X7) | Cite |
| [2611.29871](https://arxiv.org/abs/2611.29871) Which layer to trust? | **Mostly.** True under noise for one encoder, not under reverberation. The task is fake singing | Do not choose a layer by dev score; fix it in advance | Cite; method used in X2 |
| [2612.01778](https://arxiv.org/abs/2612.01778) DLF-EEND | **Mostly.** The extra branch is removed at inference; we could not confirm the venue | Little: your student has only two layers to fuse | Cite |
| [2612.05670](https://arxiv.org/abs/2612.05670) Heard but not spoken | **Partly.** The AUC range is right, but decodability is nearly flat across depth | A control: repeat a probe with shuffled labels | Cite |
| [2612.17185](https://arxiv.org/abs/2612.17185) End-of-turn transfer | **Partly.** The lead vanished against one corpus, not all; speaker separation was not tested | Score final models once on an outside corpus, such as CREMA-D | Cite; copy the design |
| [2611.33059](https://arxiv.org/abs/2611.33059) ClusterVAD | **Mostly.** But it has no emotion, pooling or sliding-window test | Nothing now: about 1.1 s per 6 s window by our estimate, against 41 ms recorded for Silero | Cite |
| [2612.03742](https://arxiv.org/abs/2612.03742) Vocalisation augmentation | **Wrong task.** Its classes are sounds such as coughs, not emotions | Nothing direct: inserting a laugh or a cry can change your label | Cite |
| [2606.03359](https://arxiv.org/abs/2606.03359) ResLSTM-SA | **Partly.** It is light, but the residual is around an LSTM, not in the pooling | A small-model reference. No comparison with mean pooling | Cite |
| [2612.01740](https://arxiv.org/abs/2612.01740) PERE | **Wrong.** It contains no attention pooling; it is a 7B speech language model | Nothing. The pooling you wanted is in [2602.06000](https://arxiv.org/abs/2602.06000) | Not relevant |
| [2611.31267](https://arxiv.org/abs/2611.31267) ToneMamba | **Half right.** The resets are real; emotional prosody is not in the paper | Nothing: it classifies Mandarin tones | Not relevant |
| [2611.34256](https://arxiv.org/abs/2611.34256) UMAI | **Partly.** It supports keeping fillers in transcripts, but does not study emotion | Nothing: your model hears fillers already | Cite at most |
| [2612.01053](https://arxiv.org/abs/2612.01053) Filler fingerprints | **Wrong.** It asks which generator made a fake clip, and finds fillers poor training material | Normalising each condition separately. Our X4 found no clear gain | Cite |
| [2612.20486](https://arxiv.org/abs/2612.20486) RepMAP | **Cannot be checked.** We could not find or read it | Unknown. Send the PDF if you have it | No verdict |

One warning goes beyond the table. The emotion2vec+ models appear to be trained on corpora that include IEMOCAP, CaFE and Oréau, so using them as teachers would probably leak your test folds ([distillation notes](../research_notes/New%20speech%20papers%20for%20MTKD4SER/distillation_papers.md)).

## How far these tests can be trusted

**X1 to X9 use frozen encoders** with small classifiers on top. Your student is fine-tuned, so a gain there may not carry over. The project has already seen this: a better French teacher head did not give a better French student ([report](../autoresearch/reports/whisper_joint_french_report.txt)).

**English is acted speech** from CREMA-D and RAVDESS, because IEMOCAP is not public. The results do not predict IEMOCAP scores. The project's 3.61-point loss from sharing one head across languages also did not appear in our data, so X4 had nothing to recover.

**The intervals are too optimistic.** They resample speakers only, not training randomness. We tested about 20 contrasts without correction, so an interval that only just excludes zero is weak evidence. CaFE has only 12 speakers, so its intervals are probably too narrow. The padded-Whisper checks, including the X7 correction, were chosen after seeing the first results.

## Conclusion

The papers were most useful as prompts for checks, not as sources of methods. The checks point to two things that matter more than a new loss: which encoder the student starts from, and whether a test set can be solved without listening to emotion. Changes to the teachers have not improved your two-language mean so far, so the student backbone is the more promising thing to change next.

If Whisper-base wins under your own recipe, it becomes a new student and a new thesis result. If it does not, uneven training, easier English data or a single lucky seed are the likely reasons for the 8.2 points here. The Oréau finding stands in either case, and it is worth its own paragraph in the thesis because it warns others who use that corpus.
