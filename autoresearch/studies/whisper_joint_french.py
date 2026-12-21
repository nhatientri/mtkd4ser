"""B029: replace B024's French targets on CaFE train clips with one joint CaFE + Oréau Whisper head.

python -m autoresearch.studies.whisper_joint_french {build-targets, preflight, build-students, report}
"""

import argparse
import json
from pathlib import Path

from autoresearch.studies import oreau_control as b025
from autoresearch.studies import whisper_distillation as b024

b022 = b024.b022
ark = b024.ark
TARGETS = "b029-joint-targets"
PREFIX = "b029-joint-fr"
MARGIN = 2.0  # pre-registered practical margin, UR points


def build_joint_targets():
    """Kaggle entrypoint: pre-flight diagnostics and the B029 target files (one per fold)."""
    import argparse
    import hashlib
    import json
    from pathlib import Path

    import numpy as np
    import torch
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler

    from mtkd4ser.data import cafe, iemocap
    from mtkd4ser.utils import compute_metrics
    from whisper_train_cache import frozen_whisper_embedder, load_oreau, split_digest

    parser = argparse.ArgumentParser()
    parser.add_argument("--SAVE_DIR", type=Path, required=True)
    parser.add_argument("--RUN_NAME", required=True)
    parser.add_argument("--SKIP_TEST", type=int, choices=(1,), required=True)
    parser.add_argument("--classifier-c", type=float, required=True)
    cfg = parser.parse_args()

    def fit(x, y, weights=None):
        scaler = StandardScaler().fit(x)
        head = LogisticRegression(C=cfg.classifier_c, max_iter=1000, tol=1e-4)
        head.fit(scaler.transform(x), y, sample_weight=weights)
        assert list(head.classes_) == list(range(4))
        assert np.max(head.n_iter_) < head.max_iter, "head did not converge"
        return lambda matrix: head.decision_function(scaler.transform(matrix))

    def entropy(scores, temperature):
        z = scores / temperature
        z = z - z.max(axis=1, keepdims=True)
        p = np.exp(z)
        p /= p.sum(axis=1, keepdims=True)
        return float(np.mean(-(p * np.log(np.clip(p, 1e-12, None))).sum(axis=1) / np.log(4)))

    def find_one(name):
        paths = list(Path("/kaggle/input").rglob(name))
        assert len(paths) == 1, f"expected one {name}: {paths}"
        return paths[0]

    torch.manual_seed(42)
    embed = frozen_whisper_embedder(torch.device("cuda"))
    oreau = load_oreau()
    x_o, y_o = embed(oreau), np.asarray(oreau["label"])
    assert len(y_o) == 286 and len(set(oreau["speaker_id"])) == 32
    out = cfg.SAVE_DIR / "results"
    out.mkdir(parents=True, exist_ok=True)
    for fold in range(1, 6):
        en, fr = iemocap(fold), cafe(fold)
        train, dev = fr["train"], fr["dev"]
        assert not (set(train["speaker_id"]) & (set(dev["speaker_id"]) | set(fr["test"]["speaker_id"])))
        old_path = find_one(f"whisper_train_F{fold}.npz")
        with np.load(old_path, allow_pickle=False) as source:
            old = {key: source[key] for key in source.files}
        old_diag = json.loads(find_one(f"whisper_diagnostic_F{fold}.json").read_text())
        assert old["fold"].item() == old_diag["fold"] == fold
        assert old["train_digest"].item() == split_digest([en["train"], fr["train"]])
        assert old["test_digest"].item() == split_digest([en["test"], fr["test"]])
        # French train rows are the trailing block, in cafe(fold)["train"] order (the digest above pins it).
        fr_rows = np.flatnonzero(old["languages"] == 2)
        np.testing.assert_array_equal(fr_rows, np.arange(len(old["labels"]) - len(train), len(old["labels"])))
        y_c, y_d = np.asarray(train["label"]), np.asarray(dev["label"])
        np.testing.assert_array_equal(old["labels"][fr_rows], y_c)

        x_c, x_d = embed(train), embed(dev)
        archived = old["logits"][fr_rows, 1].astype(np.float64)
        cafe_head = fit(x_c, y_c)
        refit = cafe_head(x_c)
        refit_agree = float(np.mean(refit.argmax(1) == archived.argmax(1)))
        assert refit_agree >= 0.99, f"CaFE-only head not reproduced on fold {fold}: {refit_agree:.2%}"
        cafe_dev = cafe_head(x_d).argmax(1)
        cafe_dev_ur = compute_metrics(y_d, cafe_dev)["UR"]
        assert abs(cafe_dev_ur - old_diag["dev_ur"]["2"]) < 1e-12, "B024 French dev UR not reproduced"

        # A013 equal-corpus weights: each corpus carries half of the total weight, total = n.
        x = np.concatenate((x_c, x_o))
        y = np.concatenate((y_c, y_o))
        weights = np.repeat(len(y) / (2 * np.array([len(y_c), len(y_o)])), [len(y_c), len(y_o)])
        joint_head = fit(x, y, weights)
        joint = joint_head(x_c).astype(np.float32)
        assert np.isfinite(joint).all()
        joint_dev = joint_head(x_d).argmax(1)

        logits = old["logits"].copy()
        logits[fr_rows, 1] = joint
        keep = np.ones(logits.shape, dtype=bool)
        keep[fr_rows, 1] = False
        assert logits.dtype == old["logits"].dtype and logits[keep].tobytes() == old["logits"][keep].tobytes()
        assert logits[old["languages"] == 0].tobytes() == old["logits"][old["languages"] == 0].tobytes()
        new_path = out / f"whisper_train_F{fold}.npz"
        np.savez_compressed(new_path, **{**old, "logits": logits})
        with np.load(new_path, allow_pickle=False) as check:
            assert sorted(check.files) == sorted(old)
            for key in old:
                if key != "logits":
                    assert check[key].tobytes() == old[key].tobytes(), key
            assert check["logits"].tobytes() == logits.tobytes()

        heads = {"cafe_only_b024": archived, "joint": joint.astype(np.float64)}
        record = {
            "fold": fold, "n_cafe_train": len(y_c), "n_oreau": len(y_o), "n_cafe_dev": len(y_d),
            "weights": [float(weights[0]), float(weights[-1])],
            "refit_train_agreement_with_b024": refit_agree,
            "refit_max_abs_diff": float(np.max(np.abs(refit - archived))),
            "dev_ur": {"cafe_only_b024": cafe_dev_ur, "joint": compute_metrics(y_d, joint_dev)["UR"]},
            "b024_diagnostic_dev_ur_fr": old_diag["dev_ur"]["2"],
            "train_entropy_T5": {k: entropy(v, 5.0) for k, v in heads.items()},
            "train_entropy_T1": {k: entropy(v, 1.0) for k, v in heads.items()},
            "train_label_agreement": {k: float(np.mean(v.argmax(1) == y_c)) for k, v in heads.items()},
            "train_head_agreement": float(np.mean(archived.argmax(1) == joint.argmax(1))),
            "train_score_std": {k: float(v.std()) for k, v in heads.items()},
            "joint_oreau_in_sample_ur": compute_metrics(y_o, joint_head(x_o).argmax(1))["UR"],
            "dev_truth": y_d.tolist(), "dev_speakers": list(dev["speaker_id"]),
            "dev_predictions": {"cafe_only_b024": cafe_dev.tolist(), "joint": joint_dev.tolist()},
            "old_sha256": hashlib.sha256(old_path.read_bytes()).hexdigest(),
            "new_sha256": hashlib.sha256(new_path.read_bytes()).hexdigest(),
            "train_digest": old["train_digest"].item(), "test_digest": old["test_digest"].item(),
            "oreau_digest": split_digest([oreau]), "precision": embed.precision,
        }
        (out / f"b029_preflight_F{fold}.json").write_text(json.dumps(record, indent=2))
        print(f"[B029] F{fold}: dev UR CaFE-only {cafe_dev_ur:.4f} joint {record['dev_ur']['joint']:.4f}; "
              f"refit agreement {refit_agree:.4f}", flush=True)


def run_joint_student():
    """Kaggle entrypoint: B024's student unchanged; also saves best-checkpoint dev predictions."""
    from whisper_train_cache import run_student

    def factory(base, _active):
        class DevRecordingTrainer(base):
            def test(self, extra=None, ckpt_path=None):
                # Evaluation only (no RNG, no weight update), after training and the best-checkpoint reload.
                va = self.evaluate(self.dev_loader, "Dev (best)")
                extra = dict(extra or {})
                extra["dev_best"] = {k: v for k, v in va.items() if not k.startswith("_")}
                extra["dev_predictions"] = {"y_true": va["_y_true"], "y_pred": va["_y_pred"],
                                            "language_id": va["_langs"]}
                return super().test(extra=extra, ckpt_path=ckpt_path)

        return DevRecordingTrainer

    run_student(factory)


def build_targets():
    b024.build_kernel(TARGETS, ["--classifier-c", "0.1"], "b305262", build_joint_targets,
                      attach=[f"mtkd4ser-{b024.TEACHERS}"],
                      extra_helpers=(b025.load_oreau, b025.frozen_whisper_embedder))


def build_students():
    records = preflight_records()
    gap = 100 * sum(r["dev_ur"]["joint"] - r["dev_ur"]["cafe_only_b024"] for r in records) / len(records)
    assert gap >= -MARGIN, f"pre-flight stop rule fired ({gap:+.2f} pp); no student jobs"
    for fold, record in zip(b022.FOLDS, records):
        batch = next(key for key, value in b024.BATCHES.items() if fold in value)
        for seed in b022.SEEDS:
            old = b022.results(f"b024-{batch}", f"b024-{batch}_F{fold}s{seed}")
            assert old["whisper_cache"]["sha256"] == record["old_sha256"], (fold, seed)
    for batch, folds in b024.BATCHES.items():
        spec = json.loads(Path(ark.BUILD, f"b024-{batch}", "ark.json").read_text())
        assert spec["commit"] == "72cb095"
        jobs = []
        for fold in folds:
            for seed in b022.SEEDS:
                (args,) = [args for name, args in spec["jobs"] if name.endswith(f"_F{fold}s{seed}")]
                jobs += [f"@@F{fold}s{seed}", *args]
        b024.build_kernel(f"{PREFIX}-{batch}", jobs, "72cb095", run_joint_student,
                          attach=[f"mtkd4ser-{TARGETS}"], test=True, extra_helpers=(b024.run_student,))


def preflight_records():
    root = Path(ark.RUNS, TARGETS)
    summary = json.loads((root / "ark_summary.json").read_text())
    assert summary["commit"] == "b305262" and summary["returncode"][TARGETS] == 0
    records = [b022.results(TARGETS, f"b029_preflight_F{fold}") for fold in b022.FOLDS]
    for fold, record in zip(b022.FOLDS, records):
        assert record["fold"] == fold and record["precision"] == "fp16" and record["n_oreau"] == 286
    return records


def preflight():
    import numpy as np

    records = preflight_records()
    heads = ("cafe_only_b024", "joint")
    print("B029 pre-flight. Frozen Whisper-medium heads, C = 0.1. B024 = CaFE-only head (its archived")
    print("train-clip logits; dev from a refit that reproduces B024's dev UR). Joint = CaFE train + 286 Oréau.")
    print("Entropy is the mean normalised entropy (/ ln 4) of softmax(scores / T) on CaFE train clips.\n")
    print("Fold  dev UR B024 / joint   H(T=5) B024 / joint   H(T=1) B024 / joint   "
          "label agr. B024 / joint   head agr.   score sd B024 / joint")
    rows = []
    for r in records:
        row = [r["dev_ur"][h] for h in heads] + [r["train_entropy_T5"][h] for h in heads] + \
              [r["train_entropy_T1"][h] for h in heads] + [r["train_label_agreement"][h] for h in heads] + \
              [r["train_head_agreement"]] + [r["train_score_std"][h] for h in heads]
        rows.append(row)
        print(f"F{r['fold']}    {100 * row[0]:6.2f} / {100 * row[1]:6.2f}      {row[2]:.3f} / {row[3]:.3f}"
              f"         {row[4]:.3f} / {row[5]:.3f}         {100 * row[6]:6.2f} / {100 * row[7]:6.2f}"
              f"        {100 * row[8]:6.2f}      {row[9]:.2f} / {row[10]:.2f}")
    mean = np.mean(rows, axis=0)
    print(f"Mean  {100 * mean[0]:6.2f} / {100 * mean[1]:6.2f}      {mean[2]:.3f} / {mean[3]:.3f}"
          f"         {mean[4]:.3f} / {mean[5]:.3f}         {100 * mean[6]:6.2f} / {100 * mean[7]:6.2f}"
          f"        {100 * mean[8]:6.2f}      {mean[9]:.2f} / {mean[10]:.2f}")
    gap = 100 * (mean[1] - mean[0])
    print(f"\nJoint minus CaFE-only, CaFE dev UR fold mean: {gap:+.2f} pp; per fold " +
          ", ".join(f"{100 * (row[1] - row[0]):+.2f}" for row in rows))
    print("Refit train agreement with B024 archive: " +
          ", ".join(f"{r['refit_train_agreement_with_b024']:.4f}" for r in records))
    print("Refit vs archived B024 train scores, max |diff|: " +
          ", ".join(f"{r['refit_max_abs_diff']:.2e}" for r in records))
    print("Joint head Oréau in-sample UR: " + ", ".join(f"{100 * r['joint_oreau_in_sample_ur']:.2f}" for r in records))
    print(f"Stop rule (joint more than {MARGIN:g} pts below CaFE-only): "
          + ("STOP" if gap < -MARGIN else "pass"))


def report():
    import numpy as np

    records = {r["fold"]: r for r in preflight_records()}
    metrics = (*b022.METRICS, "acc")
    names = ("EN UR", "FR UR", "Mean UR", "Accuracy")
    arms = ("Human labels (B022)", "B024 CaFE-only French targets", "B029 joint French targets")
    test, dev, agreement = [], [], []
    print("B029 held-out test: a comparison on the established benchmark folds (they shaped B022–B028),")
    print("not independent confirmation. Best epoch picked on dev. Rows average seeds 42/43.")
    print("EN UR / FR UR / mean UR / accuracy (%), arms: " + " | ".join(arms))
    for fold in b022.FOLDS:
        batch = next(key for key, value in b024.BATCHES.items() if fold in value)
        run = f"{PREFIX}-{batch}"
        summary = json.loads(Path(ark.RUNS, run, "ark_summary.json").read_text())
        assert summary["commit"] == "72cb095"
        _, steps, _, _ = b022.student_row(fold)
        record = records[fold]
        fold_test, fold_dev = [], []
        for seed in b022.SEEDS:
            tag = f"F{fold}s{seed}"
            name = f"{run}_{tag}"
            assert summary["returncode"][name] == 0
            old = b022.results(f"b024-{batch}", f"b024-{batch}_{tag}")
            new = b022.results(run, name)
            ft = b022.results(f"b022-f{fold}", f"b022-f{fold}_FTs{seed}")
            assert {k: v for k, v in new["config"].items() if k != "RUN_NAME"} == {
                k: v for k, v in old["config"].items() if k != "RUN_NAME"}
            assert new["config"]["SEED"] == seed and new["config"]["SESSION"] == new["config"]["CAFE_FOLD"] == fold
            for key in ("train_digest", "test_digest"):
                assert new["whisper_cache"][key] == old["whisper_cache"][key] == record[key]
            assert old["whisper_cache"]["sha256"] == record["old_sha256"]
            assert new["whisper_cache"]["sha256"] == record["new_sha256"] != record["old_sha256"]
            assert new["params_total"] == old["params_total"] == ft["params_total"] == b022.STUDENT_PARAMS
            counts = [epoch["train"]["n_samples"] for epoch in new["history"]]
            assert counts == [epoch["train"]["n_samples"] for epoch in old["history"]]
            assert len(counts) == 10 and sum((n + 7) // 8 for n in counts) == steps
            assert all(new["test"][k] == old["test"][k] == ft["test"][k] for k in ("n_en", "n_fr"))
            fold_test.append([[r["test"][m] * 100 for m in metrics] for r in (ft, old, new)])
            fold_dev.append([[r["history"][r["best_epoch"] - 1]["dev"][m] * 100 for m in metrics]
                             for r in (ft, old, new)])
            assert new["history"][new["best_epoch"] - 1]["dev"]["UR_lang_mean"] == new["best_dev_select"]
            # Re-scored dev at the reloaded best checkpoint; one flipped clip ≈ 1 pt, so only a loose check.
            assert abs(new["dev_best"]["UR_lang_mean"] - new["best_dev_select"]) < 0.02, name
            pred = np.asarray(new["dev_predictions"]["y_pred"])
            lang = np.asarray(new["dev_predictions"]["language_id"])
            truth = np.asarray(new["dev_predictions"]["y_true"])
            np.testing.assert_array_equal(truth[lang == 2], record["dev_truth"])
            agreement.append([np.mean(pred[lang == 2] == np.asarray(record["dev_predictions"][h]))
                              for h in ("cafe_only_b024", "joint")])
        test.append(fold_test)
        dev.append(fold_dev)
        print(f"S{fold}F{fold}  " + "    ".join(" / ".join(f"{v:.2f}" for v in arm)
                                              for arm in np.mean(fold_test, axis=0)))

    values, dev_values = np.asarray(test), np.asarray(dev)
    print("\nMeans over five folds and two seeds, test (dev at the selected epoch)")
    for arm, row, drow in zip(arms, values.mean(axis=(0, 1)), dev_values.mean(axis=(0, 1))):
        print(f"{arm:<31} " + " / ".join(f"{v:.2f}" for v in row) + "   (dev " +
              " / ".join(f"{v:.2f}" for v in drow) + ")")

    rng = np.random.default_rng(0)
    fold_draws = rng.integers(5, size=(20_000, 5, 1))
    seed_draws = rng.integers(2, size=(20_000, 5, 2))

    def verdict(lo, hi):
        if lo >= MARGIN:
            return "useful gain supported"
        if hi < MARGIN:
            return "useful gain ruled out"
        return "unresolved"

    intervals = {}
    for split, data in (("Test", values), ("Dev", dev_values)):
        print(f"\n{split}: B029 minus each control (pp; paired fold/seed 95% bootstrap intervals)")
        for i, control in ((1, "B024"), (0, "B022 labels")):
            diffs = data[:, :, 2] - data[:, :, i]
            lo, hi = np.percentile(diffs[fold_draws, seed_draws].mean(axis=(1, 2)), (2.5, 97.5), axis=0)
            intervals[split, control] = (diffs.mean(axis=(0, 1)), lo, hi)
            print(f"vs {control}: " + " | ".join(
                f"{n} {v:+.2f} [{a:+.2f}, {b:+.2f}]" for n, v, a, b in zip(names, diffs.mean(axis=(0, 1)), lo, hi)))
            print("  French fold differences: " + ", ".join(f"{v:+.2f}" for v in diffs.mean(axis=1)[:, 1]))
            print("  French fold signs: " + "".join("+" if v > 0 else "-" if v < 0 else "0"
                                                   for v in diffs.mean(axis=1)[:, 1]))

    print(f"\nPre-registered verdicts (test, margin {MARGIN:g} UR points)")
    point, lo, hi = intervals["Test", "B024"]
    print(f"Primary, French vs B024: {point[1]:+.2f} [{lo[1]:+.2f}, {hi[1]:+.2f}] -> {verdict(lo[1], hi[1])}; "
          f"any positive gain {'supported' if lo[1] > 0 else 'not supported'} (lo {'>' if lo[1] > 0 else '<='} 0)")
    held = verdict(lo[1], hi[1]) == "useful gain supported" or (1 <= point[1] <= 3 and lo[1] > 0)
    falsified = hi[1] < MARGIN and point[1] <= 0
    print(f"Prediction (+1 to +3): {'held' if held else 'falsified' if falsified else 'not held, not falsified'}")
    print(f"Secondary, EN vs B024 within ±1: {point[0]:+.2f} [{lo[0]:+.2f}, {hi[0]:+.2f}]")
    for control in ("B024", "B022 labels"):
        point, lo, hi = intervals["Test", control]
        print(f"Secondary, equal-language mean vs {control}: {point[2]:+.2f} [{lo[2]:+.2f}, {hi[2]:+.2f}] -> "
              f"{verdict(lo[2], hi[2])}; any positive gain {'supported' if lo[2] > 0 else 'not supported'}")

    agreement = np.asarray(agreement) * 100
    print("\nB029 student top-1 agreement with each French head on CaFE dev (descriptive; B024 students kept "
          "no dev predictions): CaFE-only head {:.2f}%, joint head {:.2f}%".format(*agreement.mean(axis=0)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("build-targets", "preflight", "build-students", "report"))
    {"build-targets": build_targets, "preflight": preflight, "build-students": build_students,
     "report": report}[parser.parse_args().command]()
