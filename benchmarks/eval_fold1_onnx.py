"""Reproducible Fold 1 held-out test evaluation & native CPU benchmark for ONNX models.

Evaluates both the default FP32 model (`chrome-extension/model/model.onnx`) and the
opt-in dynamically quantized INT8 model (`chrome-extension/model/model.int8.onnx`)
on the speaker-independent Fold 1 test set (`data/combined/test.csv`, n = 1,169:
1,085 IEMOCAP Session 1 EN + 84 CaFE Fold 1 FR), using the exact 6.0 s centre-crop
and temperature/threshold calibration from `chrome-extension/model/model_meta.json`.

Also measures single-threaded CPU ONNX Runtime latency and process RSS memory delta
on a 6 s window in isolated subprocesses for both FP32 and INT8.

Usage:
    conda run -n ser python benchmarks/eval_fold1_onnx.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import onnxruntime as ort
import pandas as pd
import soundfile as sf

REPO_ROOT = Path(__file__).resolve().parent.parent
MODEL_DIR = REPO_ROOT / "chrome-extension" / "model"
DATA_DIR = REPO_ROOT / "data"
TEST_CSV = DATA_DIR / "combined" / "test.csv"
OUT_JSON = Path(__file__).resolve().parent / "results_fold1_onnx.json"

LABELS = ["anger", "happiness", "neutral", "sadness"]
SAMPLING_RATE = 16_000


def to_window(clip: np.ndarray, seconds: float = 6.0) -> np.ndarray:
    n = int(round(seconds * SAMPLING_RATE))
    clip = np.asarray(clip, dtype=np.float32)
    if len(clip) <= n:
        return clip.copy()
    start = (len(clip) - n) // 2
    return clip[start : start + n].copy()


def softmax(logits: np.ndarray, temperature: float) -> np.ndarray:
    z = logits / temperature
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)


def compute_metrics(probs: np.ndarray, labels: np.ndarray, langs: np.ndarray, threshold: float) -> dict:
    n = len(labels)
    preds = probs.argmax(axis=1)
    cm = np.zeros((4, 4), dtype=int)
    for y, p in zip(labels, preds):
        cm[int(y), int(p)] += 1

    per_class = {}
    recalls = []
    f1s = []
    for c, name in enumerate(LABELS):
        tp = int(cm[c, c])
        fn = int(cm[c, :].sum() - tp)
        fp = int(cm[:, c].sum() - tp)
        tn = int(n - tp - fn - fp)
        support = tp + fn
        prec = tp / (tp + fp) if (tp + fp) else 0.0
        rec = tp / support if support else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
        fpr = fp / (fp + tn) if (fp + tn) else 0.0
        recalls.append(rec)
        f1s.append(f1)
        per_class[name] = {
            "support": support,
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "tn": tn,
            "precision": round(prec * 100, 2),
            "recall": round(rec * 100, 2),
            "f1": round(f1 * 100, 2),
            "fpr": round(fpr * 100, 2),
        }

    en_mask = langs == 0
    fr_mask = langs == 2
    en_ur = float(np.mean([(preds[en_mask][labels[en_mask] == c] == c).mean() for c in range(4)]))
    fr_ur = float(np.mean([(preds[fr_mask][labels[fr_mask] == c] == c).mean() for c in range(4)]))

    # Thresholded metrics (p_max >= threshold)
    keep = probs.max(axis=1) >= threshold
    kept_n = int(keep.sum())
    kept_acc = float((preds[keep] == labels[keep]).mean()) if kept_n else 0.0
    kept_ur = float(np.mean([(preds[keep][labels[keep] == c] == c).mean() for c in range(4)])) if kept_n else 0.0

    # Global per-class FPR and Precision when requiring predicted class AND max prob >= threshold
    per_class_thresh = {}
    for c, name in enumerate(LABELS):
        pred_c = (preds == c) & keep
        actual_c = labels == c
        tp = int((pred_c & actual_c).sum())
        fp = int((pred_c & ~actual_c).sum())
        neg_total = int((~actual_c).sum())
        prec_t = tp / (tp + fp) if (tp + fp) else 0.0
        fpr_global = fp / neg_total if neg_total else 0.0
        per_class_thresh[name] = {
            "precision_thresholded": round(prec_t * 100, 2),
            "fpr_global_thresholded": round(fpr_global * 100, 2),
            "predicted_count": int(pred_c.sum()),
        }

    return {
        "n": n,
        "n_en": int(en_mask.sum()),
        "n_fr": int(fr_mask.sum()),
        "accuracy": round(float((preds == labels).mean()) * 100, 2),
        "pooled_ur": round(float(np.mean(recalls)) * 100, 2),
        "equal_lang_ur": round(((en_ur + fr_ur) / 2.0) * 100, 2),
        "en_ur": round(en_ur * 100, 2),
        "fr_ur": round(fr_ur * 100, 2),
        "macro_f1": round(float(np.mean(f1s)) * 100, 2),
        "confusion_matrix": cm.tolist(),
        "per_class": per_class,
        "threshold": threshold,
        "thresholded": {
            "kept_n": kept_n,
            "coverage": round((kept_n / n) * 100, 2),
            "accuracy": round(kept_acc * 100, 2),
            "pooled_ur": round(kept_ur * 100, 2),
            "per_class": per_class_thresh,
        },
    }


def eval_onnx_model(model_path: Path, windows: list[np.ndarray], labels: np.ndarray, langs: np.ndarray,
                    temperature: float, threshold: float) -> tuple[dict, np.ndarray]:
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    sess = ort.InferenceSession(str(model_path), sess_options=opts, providers=["CPUExecutionProvider"])
    t0 = time.perf_counter()
    logits_list = [sess.run(["logits"], {"input_values": w[None, :]})[0] for w in windows]
    elapsed = time.perf_counter() - t0
    logits = np.concatenate(logits_list, axis=0)
    probs = softmax(logits, temperature)
    metrics = compute_metrics(probs, labels, langs, threshold)
    metrics["file"] = model_path.name
    metrics["file_bytes"] = model_path.stat().st_size
    metrics["file_mib"] = round(model_path.stat().st_size / (1024 * 1024), 2)
    metrics["file_mb"] = round(model_path.stat().st_size / 1_000_000, 2)
    metrics["eval_wall_s"] = round(elapsed, 2)
    return metrics, probs


def bench_single_thread_cpu(model_path: Path, n_runs: int = 10) -> dict:
    """Measure single-threaded ONNX Runtime CPU latency & process RSS delta in a clean subprocess."""
    code = f"""
import json, os, subprocess, time
import numpy as np
import onnxruntime as ort

def rss_mb():
    out = subprocess.check_output(["ps", "-o", "rss=", "-p", str(os.getpid())]).decode().strip()
    return int(out) / 1024.0

rss_before = rss_mb()
opts = ort.SessionOptions()
opts.intra_op_num_threads = 1
opts.inter_op_num_threads = 1
t_load0 = time.perf_counter()
sess = ort.InferenceSession({str(model_path)!r}, sess_options=opts, providers=["CPUExecutionProvider"])
load_ms = (time.perf_counter() - t_load0) * 1000.0

rng = np.random.default_rng(42)
x = (0.1 * rng.standard_normal((1, 96000))).astype(np.float32)
# Warmup
sess.run(["logits"], {{"input_values": x}})
times = []
for _ in range({n_runs}):
    t0 = time.perf_counter()
    sess.run(["logits"], {{"input_values": x}})
    times.append((time.perf_counter() - t0) * 1000.0)
rss_after = rss_mb()
times_arr = np.array(times)
print(json.dumps({{
    "model": {model_path.name!r},
    "threads": 1,
    "window_s": 6.0,
    "n_runs": {n_runs},
    "load_ms": round(load_ms, 1),
    "median_ms": round(float(np.median(times_arr)), 1),
    "mean_ms": round(float(np.mean(times_arr)), 1),
    "p95_ms": round(float(np.percentile(times_arr, 95)), 1),
    "rss_before_mb": round(rss_before, 1),
    "rss_after_mb": round(rss_after, 1),
    "rss_delta_mb": round(rss_after - rss_before, 1),
}}))
"""
    raw = subprocess.check_output([sys.executable, "-c", code], text=True)
    return json.loads(raw.strip())


def main() -> None:
    meta = json.loads((MODEL_DIR / "model_meta.json").read_text())
    temperature = float(meta["temperature"])
    threshold = float(meta["threshold"])
    window_s = float(meta["window_seconds"])

    df = pd.read_csv(TEST_CSV)
    windows: list[np.ndarray] = []
    for rel in df["path"]:
        wav, sr = sf.read(DATA_DIR / rel, dtype="float32")
        assert sr == SAMPLING_RATE, f"Unexpected sample rate {sr} for {rel}"
        if wav.ndim > 1:
            wav = wav.mean(axis=1)
        windows.append(to_window(wav, window_s))

    labels = df["label"].to_numpy(dtype=int)
    langs = df["language_id"].to_numpy(dtype=int)

    print(f"Loaded {len(windows)} Fold 1 test clips (EN={(langs==0).sum()}, FR={(langs==2).sum()})")

    fp32_path = MODEL_DIR / "model.onnx"
    int8_path = MODEL_DIR / "model.int8.onnx"

    fp32_metrics, fp32_probs = eval_onnx_model(fp32_path, windows, labels, langs, temperature, threshold)
    print(f"[FP32] Acc={fp32_metrics['accuracy']}% PooledUR={fp32_metrics['pooled_ur']}% "
          f"EN={fp32_metrics['en_ur']}% FR={fp32_metrics['fr_ur']}% MacroF1={fp32_metrics['macro_f1']}%")

    int8_metrics, int8_probs = eval_onnx_model(int8_path, windows, labels, langs, temperature, threshold)
    print(f"[INT8] Acc={int8_metrics['accuracy']}% PooledUR={int8_metrics['pooled_ur']}% "
          f"EN={int8_metrics['en_ur']}% FR={int8_metrics['fr_ur']}% MacroF1={int8_metrics['macro_f1']}%")

    parity_test_top1 = round(float((fp32_probs.argmax(1) == int8_probs.argmax(1)).mean()) * 100, 2)
    parity_test_max_diff = round(float(np.abs(fp32_probs - int8_probs).max()), 4)
    print(f"[FP32 vs INT8 on Fold 1 test] top-1 agreement={parity_test_top1}%, max|Δp|={parity_test_max_diff}")

    cpu_fp32 = bench_single_thread_cpu(fp32_path, n_runs=10)
    cpu_int8 = bench_single_thread_cpu(int8_path, n_runs=10)
    print(f"[CPU 1-thread FP32] {cpu_fp32}")
    print(f"[CPU 1-thread INT8] {cpu_int8}")

    out = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "onnxruntime_version": ort.__version__,
        "checkpoint": meta["checkpoint"],
        "backbone": meta["backbone"],
        "temperature": temperature,
        "threshold": threshold,
        "window_seconds": window_s,
        "test_csv": str(TEST_CSV.relative_to(REPO_ROOT)),
        "fp32_default": fp32_metrics,
        "int8_opt_in": int8_metrics,
        "fp32_vs_int8_test_parity": {
            "top1_agreement_pct": parity_test_top1,
            "max_abs_prob_diff": parity_test_max_diff,
        },
        "cpu_single_thread_bench": {
            "fp32": cpu_fp32,
            "int8": cpu_int8,
        },
    }
    OUT_JSON.write_text(json.dumps(out, indent=2))
    print(f"Wrote {OUT_JSON}")


if __name__ == "__main__":
    main()
