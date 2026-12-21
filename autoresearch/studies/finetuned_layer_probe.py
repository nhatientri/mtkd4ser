"""A014: linear probes on every hidden state of the locked fine-tuned teachers.

From the repo root:
    python -m autoresearch.studies.finetuned_layer_probe build     # then ark.py submit/fetch A014_ftLayerProbe
    python -m autoresearch.studies.finetuned_layer_probe report

For each fold k (IEMOCAP session k, CaFE fold k) and language, the kernel loads the locked teacher
(`teachers_v1` for k = 1, `teachers_f{k}` otherwise) and runs every clip on its own (batch 1, so
padding never changes the features). Hidden states 0-12 are pooled with mean + std over frames, and
a StandardScaler + logistic regression (C = 0.1) per layer is fit on the fold's train clips and
scored on dev. Arms: the `_last.pth` checkpoint (primary, all layers), the best-dev `.pth`
(layers 6 and 12 only: it was selected through the last-layer head) and the pretrained backbone
without fine-tuning (control, all layers). The teacher's own head is recorded as a reference.
The hypothesis and prediction are in notes.md (A014_ftLayerProbe).
"""

import argparse
import inspect
import json
from pathlib import Path

from autoresearch.kaggle import ark

RUN = "A014_ftLayerProbe"
SLUG = "mtkd4ser-a014-ft-layer-probe"
ARCHIVE = "42c119a"
TEACHER_KERNELS = ["mtkd4ser-teachers"] + [f"mtkd4ser-teachers-f{k}" for k in range(2, 6)]
BEST_LAYERS = (6, 12)


def run_layer_probe():
    import argparse
    import glob
    import io
    import json
    import time
    from pathlib import Path

    import numpy as np
    import soundfile
    import torch
    from datasets import Audio
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler

    from mtkd4ser.checkpoints import load_checkpoint
    from mtkd4ser.constants import SAMPLING_RATE
    from mtkd4ser.data import cafe, iemocap
    from mtkd4ser.models import build_model
    from mtkd4ser.utils import compute_metrics

    parser = argparse.ArgumentParser()
    parser.add_argument("--SAVE_DIR", type=Path, required=True)
    parser.add_argument("--RUN_NAME", required=True)
    parser.add_argument("--classifier-c", type=float, required=True)
    parser.add_argument("--folds", type=int, nargs="+", default=[1, 2, 3, 4, 5])
    parser.add_argument("--input-root", default="/kaggle/input")
    parser.add_argument("--max-seconds", type=float, default=20.0)
    options, _ = parser.parse_known_args()
    torch.manual_seed(42)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    destination = options.SAVE_DIR / "results"
    destination.mkdir(parents=True, exist_ok=True)

    def find(name):
        hits = glob.glob(f"{options.input_root}/**/{name}", recursive=True)
        if len(hits) != 1:
            raise FileNotFoundError(f"{name}: {hits}")
        return hits[0]

    def load(path, fold, language):
        ckpt = load_checkpoint(path, "cpu")
        cfg = ckpt["config"]
        model_cfg = ckpt.get("model_config") or {"backbone": cfg["BACKBONE"],
                                                 "num_layers": cfg.get("NUM_LAYERS")}
        assert cfg["PARADIGM"] == "FT" and cfg["LANGUAGE"] == language
        assert int(cfg["SESSION" if language == "EN" else "CAFE_FOLD"]) == fold
        assert not model_cfg.get("num_layers"), model_cfg
        model = build_model(model_cfg["backbone"], None, device)
        model.model.load_state_dict(ckpt["model_state_dict"])
        info = {"path": path, "backbone": model_cfg["backbone"], "epoch": ckpt.get("epoch"),
                "val_ur": ckpt.get("val_ur"), "max_duration": cfg.get("MAX_DURATION"),
                "patience": cfg.get("PATIENCE"), "n_epochs": cfg.get("N_EPOCHS"),
                "time_budget_min": cfg.get("TIME_BUDGET_MIN"), "train_sec": ckpt.get("train_sec"),
                "epochs_no_improve": ckpt.get("epochs_no_improve"),
                "history_epochs": len(ckpt.get("history") or [])}
        # Teachers saw clips cut at MAX_DURATION; probing other lengths would change their features.
        assert float(info["max_duration"]) == options.max_seconds, info
        return model.eval().requires_grad_(False), info

    def clips(split):
        audio = split.cast_column("audio", Audio(decode=False))
        for row in audio:
            blob = row["audio"]["bytes"]
            if blob is None:
                raise ValueError("Packaged audio bytes are required")
            values, rate = soundfile.read(io.BytesIO(blob), dtype="float32")
            assert rate == SAMPLING_RATE and values.ndim == 1 and row["label"] in range(4)
            yield values[:int(options.max_seconds * SAMPLING_RATE)], row["label"]

    @torch.no_grad()
    def features(model, split):
        layers = model.model.config.num_hidden_layers + 1
        pooled, logits, labels = [], [], []
        for values, label in clips(split):
            x = torch.from_numpy(values).unsqueeze(0).to(device)
            mask = torch.ones_like(x, dtype=torch.long)
            inputs = model._normalize(x, mask) if model.do_normalize else x
            out = model.model(inputs, attention_mask=mask, output_hidden_states=True)
            if not logits:                     # same path as SERModel.forward, which trained the head
                torch.testing.assert_close(out.logits, model(x, mask))
            states = torch.stack(out.hidden_states).float()[:, 0]          # (layers, frames, dim)
            assert states.shape[0] == layers == 13
            pooled.append(torch.cat([states.mean(1), states.std(1, unbiased=False)], -1).cpu().numpy())
            logits.append(out.logits.float().cpu().numpy()[0])
            labels.append(label)
        x = np.stack(pooled)
        assert np.isfinite(x).all()
        return x, np.stack(logits), np.asarray(labels)

    def probe(train, y, dev, class_weight=None):
        scaler = StandardScaler().fit(train)
        classifier = LogisticRegression(C=options.classifier_c, max_iter=3000, tol=1e-4,
                                        class_weight=class_weight)
        classifier.fit(scaler.transform(train), y)
        converged = bool(np.max(classifier.n_iter_) < classifier.max_iter)
        return classifier.predict(scaler.transform(dev)), converged

    def score(truth, pred):
        return compute_metrics(truth, pred)["UR"]

    for fold in options.folds:
        teacher = "teachers_v1" if fold == 1 else f"teachers_f{fold}"
        for language, corpus in (("EN", iemocap(fold)), ("FR", cafe(fold))):
            start = time.time()
            assert not (set(corpus["train"]["speaker_id"]) & set(corpus["dev"]["speaker_id"]))
            report = {"fold": fold, "language": language, "classifier_c": options.classifier_c,
                      "arms": {}}
            truth = None
            for arm, filename, layers in (("finetuned_last", f"{teacher}_{language}_last.pth", None),
                                          ("finetuned_best", f"{teacher}_{language}.pth", BEST_LAYERS),
                                          ("pretrained", None, None)):
                if filename:
                    model, info = load(find(filename), fold, language)
                    report.setdefault("backbone", info["backbone"])
                    assert report["backbone"] == info["backbone"]
                else:
                    model = build_model(report["backbone"], None, device).eval().requires_grad_(False)
                    info = {"backbone": report["backbone"], "pretrained": True}
                x, _, y = features(model, corpus["train"])
                dev, dev_logits, dev_y = features(model, corpus["dev"])
                del model
                torch.cuda.empty_cache()
                if truth is None:
                    truth = dev_y
                    report["train_clips"], report["dev_clips"] = len(y), len(dev_y)
                    report["dev_truth"] = truth.tolist()
                assert (truth == dev_y).all()
                result = {"checkpoint": info, "layers": {}}
                if filename:
                    head = dev_logits.argmax(1)
                    result["head"] = {"UR": score(truth, head), "predictions": head.tolist()}
                for layer in (layers or range(x.shape[1])):
                    pred, converged = probe(x[:, layer], y, dev[:, layer])
                    result["layers"][str(layer)] = {"UR": score(truth, pred), "converged": converged,
                                                    "predictions": pred.tolist()}
                # Sensitivity: an unweighted fit on a less separable layer leans on the majority
                # class, which lowers UR without that layer carrying less emotion.
                result["balanced"] = {}
                for layer in BEST_LAYERS:
                    pred, converged = probe(x[:, layer], y, dev[:, layer], "balanced")
                    result["balanced"][str(layer)] = {"UR": score(truth, pred), "converged": converged,
                                                      "predictions": pred.tolist()}
                report["arms"][arm] = result
                print(f"[A014] F{fold} {language} {arm}: " + " ".join(
                    f"L{k}={v['UR']:.3f}" for k, v in result["layers"].items()) +
                    (f" head={result['head']['UR']:.3f}" if "head" in result else ""), flush=True)
            report["seconds"] = round(time.time() - start, 1)
            (destination / f"{options.RUN_NAME}_F{fold}_{language}.json").write_text(json.dumps(report))


def build():
    # budget only raises the kernel's hard timeout: 3 forward passes per fold and language at batch 1
    # plus 33 logistic fits each can exceed the 60-minute default (the script ignores the flag).
    args = argparse.Namespace(run=RUN, main_args=["--classifier-c", "0.1"], budget=150, lock=False,
                              lane=1, slug=SLUG, phase="A", attach=TEACHER_KERNELS)
    ark.build(args, ref=ARCHIVE)
    path = Path(ark.BUILD, RUN, "run.py")
    script = path.read_text()
    wrapper = inspect.getsource(run_layer_probe) + "\nrun_layer_probe()\n"
    marker = 'if not os.environ.get("ARK_SKIP_PIP"):'
    assert script.count(marker) == 1 and script.count('"main.py"') == 1
    script = script.replace(marker, f'with open(f"{{CODE}}/layer_probe.py", "w") as f:\n'
                            f'    f.write({wrapper!r})\n' + marker)
    script = script.replace('"main.py"', '"layer_probe.py"')
    compile(script, str(path), "exec")
    path.write_text(script)


def _load(root, fold, language):
    return json.loads((root / f"{RUN}_F{fold}_{language}.json").read_text())


def report(root=None):
    from statistics import mean
    from tempfile import TemporaryDirectory

    import numpy as np

    from autoresearch.rigor import compare

    if root is None:
        run_root = Path(ark.RUNS, RUN)
        summary = json.loads((run_root / "ark_summary.json").read_text())
        assert summary["commit"] == ARCHIVE and summary["returncode"][RUN] == 0
        root = run_root / "ckpt" / "results"
    root = Path(root)
    lang_id = {"EN": 0, "FR": 2}
    print("A014: linear probes per hidden state, dev UR (%), five speaker-held-out folds, one teacher per fold.")
    for language in ("EN", "FR"):
        data = [_load(root, fold, language) for fold in range(1, 6)]
        backbones = {d["backbone"] for d in data}
        print(f"\n{language} ({', '.join(sorted(backbones))}), dev clips per fold "
              f"{[d['dev_clips'] for d in data]}")
        not_converged = [(d["fold"], arm, layer) for d in data for arm, res in d["arms"].items()
                         for layer, r in res["layers"].items() if not r["converged"]]
        if not_converged:
            print(f"  probes that hit max_iter: {not_converged}")
        print("Layer   fine-tuned(last)   pretrained   difference")
        for layer in range(13):
            ft = mean(100 * d["arms"]["finetuned_last"]["layers"][str(layer)]["UR"] for d in data)
            pre = mean(100 * d["arms"]["pretrained"]["layers"][str(layer)]["UR"] for d in data)
            print(f"{layer:>5}   {ft:>16.2f}   {pre:>10.2f}   {ft - pre:>+10.2f}")
        for arm in ("finetuned_last", "finetuned_best"):
            head = mean(100 * d["arms"][arm]["head"]["UR"] for d in data)
            print(f"Teacher's own head ({arm}): {head:.2f}")
        best = mean(100 * d["arms"]["finetuned_best"]["layers"]["12"]["UR"] for d in data)
        best6 = mean(100 * d["arms"]["finetuned_best"]["layers"]["6"]["UR"] for d in data)
        print(f"Best-dev checkpoint probes: L6 {best6:.2f}, L12 {best:.2f}")
        for d in data:
            c = d["arms"]["finetuned_last"]["checkpoint"]
            print(f"  F{d['fold']} _last: epoch {c['epoch']}, history {c['history_epochs']} epochs, "
                  f"train {c['train_sec']}s of {c['time_budget_min']} min budget, "
                  f"patience {c['patience']}, epochs without improvement {c['epochs_no_improve']}")

        ft = {d["fold"]: d["arms"]["finetuned_last"]["layers"] for d in data}
        print("Falsification rule (fine-tuned _last): layer minus L12 per fold, folds with >= +2")
        for layer in range(4, 9):
            diffs = [100 * (ft[f][str(layer)]["UR"] - ft[f]["12"]["UR"]) for f in sorted(ft)]
            print(f"  L{layer}: {' '.join(f'{v:+6.2f}' for v in diffs)}   {sum(v >= 2 for v in diffs)}/5")
        best_layer = {f: max(range(13), key=lambda k: ft[f][str(k)]["UR"]) for f in sorted(ft)}
        print(f"  best layer per fold: {best_layer}")

        print("Class-balanced probe sensitivity (fold mean UR, L6 / L12) and predicted-class shares")
        for arm in ("finetuned_last", "finetuned_best", "pretrained"):
            bal = [mean(100 * d["arms"][arm]["balanced"][str(k)]["UR"] for d in data) for k in (6, 12)]
            shares = []
            for k in (6, 12):
                preds = np.concatenate([d["arms"][arm]["layers"][str(k)]["predictions"] for d in data])
                shares.append("/".join(f"{v:.2f}" for v in np.bincount(preds, minlength=4) / len(preds)))
            print(f"  {arm:<15} balanced L6 {bal[0]:.2f}, L12 {bal[1]:.2f}, L12-L6 {bal[1] - bal[0]:+.2f};"
                  f" unweighted predicted shares L6 {shares[0]}, L12 {shares[1]}")

        with TemporaryDirectory(prefix="a014-") as folder:
            def paths(arm, layer):
                out = []
                for d in data:
                    path = Path(folder) / f"{arm}-{layer}-{d['fold']}.json"
                    path.write_text(json.dumps({
                        "config": {"LINGUALITY": "Monolingual", "LANGUAGE": language,
                                   "SESSION": d["fold"], "CAFE_FOLD": d["fold"]},
                        "dev_predictions": {
                            "y_true": d["dev_truth"], "language_id": [lang_id[language]] * d["dev_clips"],
                            "y_pred": d["arms"][arm]["layers"][str(layer)]["predictions"]},
                    }))
                    out.append(path)
                return out

            for label, arm, base, cand in (("primary: fine-tuned L12 - L6", "finetuned_last", 6, 12),
                                           ("control: pretrained L6 - L12", "pretrained", 12, 6)):
                folds = [100 * (d["arms"][arm]["layers"][str(cand)]["UR"]
                                - d["arms"][arm]["layers"][str(base)]["UR"]) for d in data]
                r = compare(paths(arm, base), paths(arm, cand), seed_resample=False)
                print(f"{label}: {100 * r['gain']:+.2f} pp [{100 * r['lo']:+.2f}, {100 * r['hi']:+.2f}], "
                      f"folds {' '.join(f'{v:+.2f}' for v in folds)}, "
                      f"{sum(v > 0 for v in folds)}/5 positive")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("build", "report"))
    {"build": build, "report": report}[parser.parse_args().command]()
