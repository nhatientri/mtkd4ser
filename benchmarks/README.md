# Benchmarks & Figure Generators

Reproducible evaluation benchmarks, recorded measurements, and thesis figure/screenshot renderers.

## Evaluation Benchmarks & Recorded Results

- `eval_fold1_onnx.py` → `results_fold1_onnx.json` — Fold-1 test accuracy, UR, and calibration metrics for the exported ONNX student (`conda run -n ser python benchmarks/eval_fold1_onnx.py`).
- `load_test_backend.py` → `results_backend_load.json` — FastAPI backend API & WebSocket fan-out load test (`backend/.venv/bin/python benchmarks/load_test_backend.py`).
- `results_asr_in_browser.md` — In-browser ASR and Silero VAD measurements cited by `changes/CHANGE18.md` and `changes/CHANGE19.md`.

## Thesis Figure Generators

Output to `local/thesis/latex/Images/` (gitignored):

- `render_charts.py` — Data-driven PNG charts from the benchmark JSONs (`python3 benchmarks/render_charts.py`).
- `render_diagrams.py` — Architecture & workflow diagrams rendered via headless Chrome (`python3 benchmarks/render_diagrams.py`).
- `capture_dashboard_screenshots.mjs` — Live QA dashboard screenshots against an isolated temporary SQLite backend + Vite preview server.
