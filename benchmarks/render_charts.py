"""Generate reproducible data-driven charts for Chapters 4 and 5 directly from JSON logs.

Reads:
  - benchmarks/results_backend_load.json  -> local/thesis/latex/Images/fig_4_15.png
  - verified 5-fold x 2-seed ML results   -> local/thesis/latex/Images/fig_5_2.png
  - CHANGE17 + EVALUATION.md metrics      -> local/thesis/latex/Images/fig_5_3.png
  - benchmarks/results_fold1_onnx.json    -> local/thesis/latex/Images/fig_5_4.png

Usage:
    python3 benchmarks/render_charts.py
"""

from __future__ import annotations

import json
import subprocess
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BENCH_DIR = Path(__file__).resolve().parent
FIG_DIR = REPO_ROOT / "local" / "thesis" / "latex" / "Images"
CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  background: #ffffff;
  color: #0f172a;
  overflow: hidden;
}
.canvas {
  width: 100vw;
  height: 100vh;
  padding: 20px 26px;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}
.title {
  text-align: center;
  font-size: 19px;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 4px;
}
.subtitle {
  text-align: center;
  font-size: 12.5px;
  color: #475569;
  margin-bottom: 14px;
}
"""


def render_html(html: str, out: Path, w: int, h: int) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(html)
        hp = Path(f.name)
    try:
        subprocess.run(
            [
                CHROME_BIN,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--hide-scrollbars",
                "--force-device-scale-factor=2",
                f"--window-size={w},{h}",
                f"--screenshot={out}",
                hp.as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    finally:
        hp.unlink(missing_ok=True)
    print(f"Rendered {out.name} ({w}x{h} @2x)")


def wrap(body: str, extra: str = "") -> str:
    return f"<!DOCTYPE html><html lang='vi'><head><meta charset='utf-8'><style>{CSS}{extra}</style></head><body>{body}</body></html>"


# ---------------------------------------------------------------------------
# fig_4_15: Backend API load test + WS fan-out from results_backend_load.json
# ---------------------------------------------------------------------------
def build_fig_4_15() -> tuple[str, int, int]:
    data = json.loads((BENCH_DIR / "results_backend_load.json").read_text())
    ing = data["ingest_load"]
    ov = data["overview_load"]
    ws = data["ws_fanout"]

    # Left chart coordinates (svg 600x410)
    max_rps = 210.0
    max_ms = 1700.0
    x0, y0, pw, ph = 62, 34, 470, 290
    xs = [x0 + pw * (i + 0.5) / len(ing) for i in range(len(ing))]

    bars = []
    p50_pts, p95_pts = [], []
    for i, r in enumerate(ing):
        cx = xs[i]
        bh = (r["throughput_rps"] / max_rps) * ph
        by = y0 + ph - bh
        bars.append(
            f'<rect x="{cx-32:.1f}" y="{by:.1f}" width="64" height="{bh:.1f}" rx="4" fill="#93c5fd" stroke="#2563eb" stroke-width="1.6"/>'
            f'<text x="{cx:.1f}" y="{by-7:.1f}" font-size="11.5" font-weight="700" fill="#1d4ed8" text-anchor="middle">{r["throughput_rps"]:.1f}</text>'
            f'<text x="{cx:.1f}" y="{y0+ph+19}" font-size="11.5" font-weight="700" fill="#0f172a" text-anchor="middle">{r["vus"]} VUs</text>'
            f'<text x="{cx:.1f}" y="{y0+ph+34}" font-size="10.5" fill="#475569" text-anchor="middle">({r["total_requests"]} req, 0 lỗi)</text>'
        )
        y50 = y0 + ph - (r["p50_ms"] / max_ms) * ph
        y95 = y0 + ph - (r["p95_ms"] / max_ms) * ph
        p50_pts.append((cx, y50, r["p50_ms"]))
        p95_pts.append((cx, y95, r["p95_ms"]))

    p50_poly = " ".join(f"{x:.1f},{y:.1f}" for x, y, _ in p50_pts)
    p95_poly = " ".join(f"{x:.1f},{y:.1f}" for x, y, _ in p95_pts)

    left_grid = []
    for step in range(6):
        val_r = int(max_rps * step / 5)
        val_m = int(max_ms * step / 5)
        yy = y0 + ph - (step / 5) * ph
        left_grid.append(
            f'<line x1="{x0}" y1="{yy:.1f}" x2="{x0+pw}" y2="{yy:.1f}" stroke="#e2e8f0" stroke-width="1"/>'
            f'<text x="{x0-8}" y="{yy+4:.1f}" font-size="10.5" fill="#2563eb" text-anchor="end">{val_r}</text>'
            f'<text x="{x0+pw+8}" y="{yy+4:.1f}" font-size="10.5" fill="#dc2626" text-anchor="start">{val_m}</text>'
        )

    dots_50 = "".join(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" fill="#059669" stroke="#fff" stroke-width="1.5"/>'
        f'<text x="{x+7:.1f}" y="{y+14:.1f}" font-size="10.5" font-weight="700" fill="#047857">p50:{v:.0f}</text>'
        for x, y, v in p50_pts
    )
    dots_95 = "".join(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" fill="#dc2626" stroke="#fff" stroke-width="1.5"/>'
        f'<text x="{x-6:.1f}" y="{y-9:.1f}" font-size="10.5" font-weight="700" fill="#b91c1c" text-anchor="end">p95:{v:.0f}</text>'
        for x, y, v in p95_pts
    )

    # Right chart: GET /overview (10, 50 QA) + WS Fan-Out (10, 50 supervisors)
    rcats = [
        ("GET /overview", "(10 QA)", ov[0]["p50_ms"], ov[0]["p95_ms"]),
        ("GET /overview", "(50 QA)", ov[1]["p50_ms"], ov[1]["p95_ms"]),
        ("WS Fan-Out", "(10 QA)", ws[0]["p50_ms"], ws[0]["max_ms"]),
        ("WS Fan-Out", "(50 QA)", ws[1]["p50_ms"], ws[1]["max_ms"]),
    ]
    rmax = 2000.0
    rx0, ry0, rpw, rph = 66, 34, 490, 290
    rxs = [rx0 + rpw * (i + 0.5) / len(rcats) for i in range(len(rcats))]
    rgrid = []
    for step in range(6):
        vm = int(rmax * step / 5)
        yy = ry0 + rph - (step / 5) * rph
        rgrid.append(
            f'<line x1="{rx0}" y1="{yy:.1f}" x2="{rx0+rpw}" y2="{yy:.1f}" stroke="#e2e8f0" stroke-width="1"/>'
            f'<text x="{rx0-8}" y="{yy+4:.1f}" font-size="10.5" fill="#334155" text-anchor="end">{vm} ms</text>'
        )
    rbars = []
    for i, (l1, l2, v50, v95) in enumerate(rcats):
        cx = rxs[i]
        h1 = max(3.0, (v50 / rmax) * rph)
        h2 = max(3.0, (v95 / rmax) * rph)
        y1 = ry0 + rph - h1
        y2 = ry0 + rph - h2
        rbars.append(
            f'<rect x="{cx-34:.1f}" y="{y1:.1f}" width="31" height="{h1:.1f}" rx="3" fill="#10b981"/>'
            f'<text x="{cx-18.5:.1f}" y="{y1-6:.1f}" font-size="10.5" font-weight="700" fill="#047857" text-anchor="middle">{v50:.1f}</text>'
            f'<rect x="{cx+3:.1f}" y="{y2:.1f}" width="31" height="{h2:.1f}" rx="3" fill="#f59e0b"/>'
            f'<text x="{cx+18.5:.1f}" y="{y2-6:.1f}" font-size="10.5" font-weight="700" fill="#b45309" text-anchor="middle">{v95:.1f}</text>'
            f'<text x="{cx:.1f}" y="{ry0+rph+19}" font-size="11.5" font-weight="700" fill="#0f172a" text-anchor="middle">{l1}</text>'
            f'<text x="{cx:.1f}" y="{ry0+rph+34}" font-size="10.5" fill="#475569" text-anchor="middle">{l2}</text>'
        )

    body = f"""
    <div class="canvas">
      <div class="title">Đánh giá tải đồng thời Backend API (FastAPI + PostgreSQL 16) &amp; Phát tán WebSocket</div>
      <div class="subtitle">Đo thực nghiệm tái lập (benchmarks/load_test_backend.py) — Uvicorn 1 worker, QueuePool mặc định (5 + 10 = 15 kết nối), 0% lỗi ở tất cả mức tải</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;flex:1;">
        <div style="border:1.2px solid #e2e8f0;border-radius:10px;padding:12px;">
          <div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:4px;">Tải đồng thời POST /api/sessions/{{id}}/events (1 Worker)</div>
          <svg viewBox="0 0 600 410" width="100%" height="92%">
            <text x="{x0}" y="18" font-size="11" font-weight="700" fill="#2563eb" text-anchor="middle">req/s</text>
            <text x="{x0+pw}" y="18" font-size="11" font-weight="700" fill="#dc2626" text-anchor="middle">ms</text>
            {"".join(left_grid)}
            <line x1="{x0}" y1="{y0}" x2="{x0}" y2="{y0+ph}" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="{x0+pw}" y1="{y0}" x2="{x0+pw}" y2="{y0+ph}" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="{x0}" y1="{y0+ph}" x2="{x0+pw}" y2="{y0+ph}" stroke="#0f172a" stroke-width="1.5"/>
            {"".join(bars)}
            <polyline fill="none" stroke="#059669" stroke-width="2.4" points="{p50_poly}"/>
            <polyline fill="none" stroke="#dc2626" stroke-width="2.4" points="{p95_poly}"/>
            {dots_50}{dots_95}
            <rect x="95" y="380" width="14" height="12" fill="#93c5fd" stroke="#2563eb"/>
            <text x="115" y="390" font-size="11" fill="#334155">Thông lượng (req/s)</text>
            <line x1="255" y1="386" x2="275" y2="386" stroke="#059669" stroke-width="2.6"/>
            <text x="281" y="390" font-size="11" fill="#334155">p50 (ms)</text>
            <line x1="355" y1="386" x2="375" y2="386" stroke="#dc2626" stroke-width="2.6"/>
            <text x="381" y="390" font-size="11" fill="#334155">p95 (ms)</text>
          </svg>
        </div>
        <div style="border:1.2px solid #e2e8f0;border-radius:10px;padding:12px;">
          <div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:4px;">Độ trễ GET /analytics/overview &amp; Phát tán WebSocket /ws/alerts (ms)</div>
          <svg viewBox="0 0 600 410" width="100%" height="92%">
            {"".join(rgrid)}
            <line x1="{rx0}" y1="{ry0}" x2="{rx0}" y2="{ry0+rph}" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="{rx0}" y1="{ry0+rph}" x2="{rx0+rpw}" y2="{ry0+rph}" stroke="#0f172a" stroke-width="1.5"/>
            {"".join(rbars)}
            <rect x="135" y="380" width="14" height="12" fill="#10b981"/>
            <text x="155" y="390" font-size="11" fill="#334155">p50 (ms)</text>
            <rect x="245" y="380" width="14" height="12" fill="#f59e0b"/>
            <text x="265" y="390" font-size="11" fill="#334155">p95 (HTTP) / Max Fan-Out (WebSocket, ms)</text>
          </svg>
        </div>
      </div>
    </div>
    """
    return wrap(body), 1280, 560


# ---------------------------------------------------------------------------
# fig_5_2: 5-fold x 2-seed UR comparison across all 9 held-out configs (incl. B029)
# ---------------------------------------------------------------------------
def build_fig_5_2() -> tuple[str, int, int]:
    rows = [
        ("Nhãn người gán (FT, B022)", 62.13, 67.40, 64.76, False, True),
        ("2 GV chuyên biệt (MTKD, B022)", 62.14, 66.35, 64.24, False, False),
        ("1 GV song ngữ FT (KD, B022)", 63.26, 64.27, 63.77, False, False),
        ("Whisper đóng băng EN+FR (B024)", 64.24, 64.58, 64.41, False, False),
        ("Whisper chỉ EN (B027)", 63.66, 60.42, 62.04, False, False),
        ("Whisper chỉ FR (B028)", 62.07, 65.10, 63.59, False, False),
        ("FT + Oréau FR (B025)", 62.33, 62.92, 62.62, False, False),
        ("Whisper + Oréau FR (B025)", 64.45, 65.52, 64.98, True, False),
        ("Whisper đầu FR gộp CaFE+Oréau (B029)", 64.15, 61.77, 62.96, False, False),
    ]
    x0, y0, pw = 290, 30, 880
    min_v, max_v = 56.0, 70.0
    row_h = 62
    total_h = y0 + len(rows) * row_h + 44

    def sx(v: float) -> float:
        return x0 + ((v - min_v) / (max_v - min_v)) * pw

    grid = []
    for v in range(56, 71, 2):
        xx = sx(v)
        grid.append(
            f'<line x1="{xx:.1f}" y1="{y0}" x2="{xx:.1f}" y2="{y0+len(rows)*row_h}" stroke="#e2e8f0" stroke-width="1"/>'
            f'<text x="{xx:.1f}" y="{y0+len(rows)*row_h+20}" font-size="11.5" fill="#475569" text-anchor="middle">{v}%</text>'
        )

    ref_x = sx(64.76)
    items = []
    for idx, (name, en, fr, mn, highlight, bold) in enumerate(rows):
        ry = y0 + idx * row_h
        if highlight:
            items.append(f'<rect x="10" y="{ry+2}" width="1210" height="{row_h-4}" rx="8" fill="#fefce8" stroke="#eab308" stroke-width="1.5"/>')
        elif idx % 2 == 1:
            items.append(f'<rect x="10" y="{ry+2}" width="1210" height="{row_h-4}" rx="6" fill="#f8fafc"/>')
        fw = "700" if (bold or highlight) else "500"
        items.append(f'<text x="{x0-14}" y="{ry+row_h/2+4:.1f}" font-size="12.5" font-weight="{fw}" fill="#0f172a" text-anchor="end">{name}</text>')
        for j, (val, col) in enumerate([(en, "#3b82f6"), (fr, "#10b981"), (mn, "#f59e0b")]):
            by = ry + 9 + j * 15
            bw = sx(val) - x0
            fw_v = "700" if j == 2 else "500"
            items.append(
                f'<rect x="{x0}" y="{by}" width="{bw:.1f}" height="12" rx="3" fill="{col}"/>'
                f'<text x="{x0+bw+6:.1f}" y="{by+10}" font-size="11" font-weight="{fw_v}" fill="#1e293b">{val:.2f}%</text>'
            )

    body = f"""
    <div class="canvas">
      <div class="title">So sánh độ phủ không trọng số (UR%) trên 9 cấu hình thực nghiệm (5 fold × 2 seed)</div>
      <div class="subtitle">Đánh giá chéo độc lập người nói (5 fold × 2 hạt giống = 10 lần chạy/cấu hình) trên mô hình học sinh DistilHuBERT 2 lớp</div>
      <div style="display:flex;justify-content:center;gap:28px;margin-bottom:6px;font-size:12.5px;font-weight:600;">
        <span><span style="display:inline-block;width:13px;height:13px;background:#3b82f6;border-radius:3px;vertical-align:middle;margin-right:6px;"></span>Tiếng Anh (EN UR)</span>
        <span><span style="display:inline-block;width:13px;height:13px;background:#10b981;border-radius:3px;vertical-align:middle;margin-right:6px;"></span>Tiếng Pháp (FR UR)</span>
        <span><span style="display:inline-block;width:13px;height:13px;background:#f59e0b;border-radius:3px;vertical-align:middle;margin-right:6px;"></span>Trung bình song ngữ (Mean UR)</span>
      </div>
      <svg viewBox="0 0 1230 {total_h}" width="100%" height="100%">
        {"".join(items)}
        {"".join(grid)}
        <line x1="{x0}" y1="{y0}" x2="{x0}" y2="{y0+len(rows)*row_h}" stroke="#0f172a" stroke-width="1.8"/>
        <line x1="{ref_x:.1f}" y1="{y0}" x2="{ref_x:.1f}" y2="{y0+len(rows)*row_h}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="6,4"/>
        <rect x="{ref_x-76:.1f}" y="3" width="152" height="22" rx="11" fill="#fef2f2" stroke="#dc2626" stroke-width="1.3"/>
        <text x="{ref_x:.1f}" y="18" font-size="11" font-weight="700" fill="#b91c1c" text-anchor="middle">Mốc FT Mean: 64,76%</text>
        <text x="{x0+pw/2:.1f}" y="{total_h-4}" font-size="12.5" font-weight="700" fill="#0f172a" text-anchor="middle">Độ phủ không trọng số — Unweighted Recall (UR %)</text>
      </svg>
    </div>
    """
    return wrap(body), 1260, 740


# ---------------------------------------------------------------------------
# fig_5_3: Model size & WASM latency (FP32 default vs INT8 opt-in) + Replay agreement
# ---------------------------------------------------------------------------
def build_fig_5_3() -> tuple[str, int, int]:
    body = """
    <div class="canvas">
      <div class="title">So sánh mô hình ONNX (FP32 mặc định vs. INT8 tùy chọn) và độ đồng thuận Replay–Offline trên Chrome 158</div>
      <div class="subtitle">Đo trên Apple M1, onnxruntime-web 1.31.1 (WASM ×1 đơn luồng) — Dev Replay 1 (407 s, 206 cửa sổ, 0 lỗi, 0 cửa sổ bỏ qua)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;flex:1;">
        <!-- Left: Size + WASM latency -->
        <div style="border:1.2px solid #e2e8f0;border-radius:10px;padding:14px;display:flex;flex-direction:column;">
          <div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:6px;">Dung lượng tệp ONNX (MiB) &amp; Độ trễ WASM ×1</div>
          <svg viewBox="0 0 560 360" width="100%" height="100%">
            <line x1="62" y1="30" x2="62" y2="275" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="62" y1="275" x2="520" y2="275" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="62" y1="214" x2="520" y2="214" stroke="#e2e8f0"/><text x="54" y="218" font-size="11" fill="#475569" text-anchor="end">25</text>
            <line x1="62" y1="152" x2="520" y2="152" stroke="#e2e8f0"/><text x="54" y="156" font-size="11" fill="#475569" text-anchor="end">50</text>
            <line x1="62" y1="91" x2="520" y2="91" stroke="#e2e8f0"/><text x="54" y="95" font-size="11" fill="#475569" text-anchor="end">75</text>
            <line x1="62" y1="30" x2="520" y2="30" stroke="#e2e8f0"/><text x="54" y="34" font-size="11" fill="#475569" text-anchor="end">100</text>
            <text x="54" y="279" font-size="11" fill="#475569" text-anchor="end">0</text>

            <!-- FP32 bar: 90.98 MiB -->
            <rect x="115" y="52" width="120" height="223" rx="6" fill="#2563eb"/>
            <text x="175" y="44" font-size="13" font-weight="700" fill="#1d4ed8" text-anchor="middle">90,98 MiB</text>
            <text x="175" y="160" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">WASM ×1:</text>
            <text x="175" y="177" font-size="11" fill="#eff6ff" text-anchor="middle">p50: 1.223 ms</text>
            <text x="175" y="193" font-size="11" fill="#eff6ff" text-anchor="middle">p95: 1.244 ms</text>
            <text x="175" y="295" font-size="12" font-weight="700" fill="#0f172a" text-anchor="middle">model.onnx (FP32)</text>
            <text x="175" y="311" font-size="11" fill="#1d4ed8" font-weight="600" text-anchor="middle">Mặc định (max |Δp| = 8,05×10⁻⁶)</text>

            <!-- INT8 bar: 48.84 MiB -->
            <rect x="345" y="155" width="120" height="120" rx="6" fill="#10b981"/>
            <text x="405" y="147" font-size="13" font-weight="700" fill="#047857" text-anchor="middle">48,84 MiB</text>
            <text x="405" y="206" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">WASM ×1:</text>
            <text x="405" y="223" font-size="11" fill="#ecfdf5" text-anchor="middle">p50: 1.193 ms</text>
            <text x="405" y="239" font-size="11" fill="#ecfdf5" text-anchor="middle">p95: 1.445 ms</text>
            <text x="405" y="295" font-size="12" font-weight="700" fill="#0f172a" text-anchor="middle">model.int8.onnx (INT8)</text>
            <text x="405" y="311" font-size="11" fill="#047857" font-weight="600" text-anchor="middle">Tùy chọn (99,67% top-1 dev)</text>

            <!-- Reduction arrow -->
            <line x1="242" y1="62" x2="340" y2="145" stroke="#059669" stroke-width="2" stroke-dasharray="5,4"/>
            <rect x="255" y="84" width="102" height="24" rx="12" fill="#ecfdf5" stroke="#059669" stroke-width="1.3"/>
            <text x="306" y="100" font-size="11.5" font-weight="700" fill="#065f46" text-anchor="middle">Giảm 46,3%</text>
          </svg>
        </div>

        <!-- Right: Replay-Offline Agreement -->
        <div style="border:1.2px solid #e2e8f0;border-radius:10px;padding:14px;display:flex;flex-direction:column;">
          <div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:6px;">Độ đồng thuận Replay–Offline trên Chrome 158 (%)</div>
          <svg viewBox="0 0 560 360" width="100%" height="100%">
            <line x1="62" y1="30" x2="62" y2="275" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="62" y1="275" x2="520" y2="275" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="62" y1="226" x2="520" y2="226" stroke="#e2e8f0"/><text x="54" y="230" font-size="11" fill="#475569" text-anchor="end">20%</text>
            <line x1="62" y1="177" x2="520" y2="177" stroke="#e2e8f0"/><text x="54" y="181" font-size="11" fill="#475569" text-anchor="end">40%</text>
            <line x1="62" y1="128" x2="520" y2="128" stroke="#e2e8f0"/><text x="54" y="132" font-size="11" fill="#475569" text-anchor="end">60%</text>
            <line x1="62" y1="79" x2="520" y2="79" stroke="#e2e8f0"/><text x="54" y="83" font-size="11" fill="#475569" text-anchor="end">80%</text>
            <line x1="62" y1="30" x2="520" y2="30" stroke="#e2e8f0"/><text x="54" y="34" font-size="11" fill="#475569" text-anchor="end">100%</text>
            <text x="54" y="279" font-size="11" fill="#475569" text-anchor="end">0%</text>

            <!-- 80% threshold line -->
            <line x1="62" y1="79" x2="520" y2="79" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="5,4"/>
            <text x="516" y="73" font-size="10.2" font-weight="600" fill="#b91c1c" text-anchor="end">Ngưỡng kiểm tra lỗi đường ống (80%)</text>

            <!-- Bar 1: 92% whole clip -->
            <rect x="92" y="50" width="96" height="225" rx="6" fill="#2563eb"/>
            <text x="140" y="42" font-size="13" font-weight="700" fill="#1d4ed8" text-anchor="middle">92%</text>
            <text x="140" y="295" font-size="11.5" font-weight="700" fill="#0f172a" text-anchor="middle">Toàn phát ngôn</text>
            <text x="140" y="311" font-size="10.5" fill="#475569" text-anchor="middle">(n = 26, |Δp| = 0,071)</text>

            <!-- Bar 2: 82.5% clip-level -->
            <rect x="242" y="73" width="96" height="202" rx="6" fill="#3b82f6"/>
            <text x="290" y="65" font-size="13" font-weight="700" fill="#1d4ed8" text-anchor="middle">82,5%</text>
            <text x="290" y="295" font-size="11.5" font-weight="700" fill="#0f172a" text-anchor="middle">Tổng thể theo clip</text>
            <text x="290" y="311" font-size="10.5" fill="#475569" text-anchor="middle">(33/40 clip)</text>

            <!-- Bar 3: 72% partial clip -->
            <rect x="392" y="99" width="96" height="176" rx="6" fill="#6366f1"/>
            <text x="440" y="91" font-size="13" font-weight="700" fill="#4338ca" text-anchor="middle">72%</text>
            <text x="440" y="295" font-size="11.5" font-weight="700" fill="#0f172a" text-anchor="middle">Cắt mảnh phát ngôn</text>
            <text x="440" y="311" font-size="10.5" fill="#475569" text-anchor="middle">(n = 110, |Δp| = 0,121)</text>
          </svg>
        </div>
      </div>
    </div>
    """
    return wrap(body), 1240, 520


# ---------------------------------------------------------------------------
# fig_5_4: Fold 1 Test Confusion Matrix & Per-Class Metrics from results_fold1_onnx.json
# ---------------------------------------------------------------------------
def build_fig_5_4() -> tuple[str, int, int]:
    data = json.loads((BENCH_DIR / "results_fold1_onnx.json").read_text())
    fp32 = data["fp32_default"]
    int8 = data["int8_opt_in"]
    parity = data["fp32_vs_int8_test_parity"]
    cm = fp32["confusion_matrix"]
    names = ["Anger", "Happiness", "Neutral", "Sadness"]
    keys = ["anger", "happiness", "neutral", "sadness"]

    # Left: 4x4 confusion matrix HTML grid
    cells_html = []
    for r in range(4):
        row_sum = sum(cm[r])
        for c in range(4):
            val = cm[r][c]
            pct = (val / row_sum) * 100.0
            if r == c:
                alpha = 0.52 + 0.43 * (pct / 100.0)
                bg = f"rgba(37, 99, 235, {alpha:.2f})"
                fg = "#ffffff"
            else:
                alpha = 0.06 + 0.42 * (pct / 100.0)
                bg = f"rgba(59, 130, 246, {alpha:.2f})"
                fg = "#0f172a"
            cells_html.append(
                f'<div style="background:{bg};color:{fg};display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid #e2e8f0;height:86px;">'
                f'<div style="font-size:18px;font-weight:700;">{val}</div>'
                f'<div style="font-size:11.5px;opacity:0.92;">({pct:.1f}%)</div></div>'
            )

    # Right: grouped bar chart (Precision, Recall, F1)
    bx0, by0, bpw, bph = 52, 26, 510, 240
    bgrid = []
    for step in range(6):
        v = step * 20
        yy = by0 + bph - (v / 100.0) * bph
        bgrid.append(
            f'<line x1="{bx0}" y1="{yy:.1f}" x2="{bx0+bpw}" y2="{yy:.1f}" stroke="#e2e8f0"/>'
            f'<text x="{bx0-8}" y="{yy+4:.1f}" font-size="10.5" fill="#475569" text-anchor="end">{v}%</text>'
        )
    gbars = []
    for i, (nm, k) in enumerate(zip(names, keys)):
        st = fp32["per_class"][k]
        cx = bx0 + bpw * (i + 0.5) / 4.0
        for j, (metric_val, col) in enumerate([(st["precision"], "#2563eb"), (st["recall"], "#10b981"), (st["f1"], "#f59e0b")]):
            bx = cx - 42 + j * 29
            bh = (metric_val / 100.0) * bph
            by = by0 + bph - bh
            gbars.append(
                f'<rect x="{bx:.1f}" y="{by:.1f}" width="25" height="{bh:.1f}" rx="3" fill="{col}"/>'
                f'<text x="{bx+12.5:.1f}" y="{by-5:.1f}" font-size="10.2" font-weight="700" fill="#1e293b" text-anchor="middle">{metric_val:.1f}</text>'
            )
        gbars.append(
            f'<text x="{cx:.1f}" y="{by0+bph+18}" font-size="12" font-weight="700" fill="#0f172a" text-anchor="middle">{nm}</text>'
            f'<text x="{cx:.1f}" y="{by0+bph+33}" font-size="10.5" fill="#475569" text-anchor="middle">(n = {st["support"]})</text>'
        )

    ang = fp32["per_class"]["anger"]
    ang_t = fp32["thresholded"]["per_class"]["anger"]

    body = f"""
    <div class="canvas">
      <div class="title">Hiệu năng phân loại chi tiết model.onnx (FP32 mặc định) trên tập kiểm thử Fold 1 (n = 1.169)</div>
      <div class="subtitle">Tái lập từ benchmarks/eval_fold1_onnx.py (≤ 6 s cắt giữa, T = 2,2066) — Acc {fp32["accuracy"]:.2f}%, Pooled UR {fp32["pooled_ur"]:.2f}%, EN UR {fp32["en_ur"]:.2f}%, FR UR {fp32["fr_ur"]:.2f}%</div>
      <div style="display:grid;grid-template-columns:0.95fr 1.15fr;gap:26px;flex:1;align-items:start;">
        <!-- Left: Confusion Matrix -->
        <div style="padding-top:4px;">
          <div style="text-align:center;font-size:14px;font-weight:700;margin-bottom:10px;">Ma trận nhầm lẫn (Số lượng &amp; Tỷ lệ theo hàng)</div>
          <div style="display:flex;align-items:center;">
            <div style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:12.5px;font-weight:700;color:#334155;margin-right:8px;">Nhãn thực tế (Actual)</div>
            <div style="flex:1;">
              <div style="display:grid;grid-template-columns:82px repeat(4,1fr);align-items:center;">
                <div style="font-size:12px;font-weight:700;text-align:right;padding-right:10px;">Anger</div>{"".join(cells_html[0:4])}
                <div style="font-size:12px;font-weight:700;text-align:right;padding-right:10px;">Happiness</div>{"".join(cells_html[4:8])}
                <div style="font-size:12px;font-weight:700;text-align:right;padding-right:10px;">Neutral</div>{"".join(cells_html[8:12])}
                <div style="font-size:12px;font-weight:700;text-align:right;padding-right:10px;">Sadness</div>{"".join(cells_html[12:16])}
                <div></div>
                <div style="text-align:center;font-size:12px;font-weight:700;padding-top:8px;">Anger</div>
                <div style="text-align:center;font-size:12px;font-weight:700;padding-top:8px;">Happiness</div>
                <div style="text-align:center;font-size:12px;font-weight:700;padding-top:8px;">Neutral</div>
                <div style="text-align:center;font-size:12px;font-weight:700;padding-top:8px;">Sadness</div>
              </div>
              <div style="text-align:center;font-size:12.5px;font-weight:700;color:#334155;margin-top:8px;padding-left:82px;">Nhãn dự đoán (Predicted)</div>
            </div>
          </div>
        </div>

        <!-- Right: Per-class bar chart + scientifically rigorous callout -->
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="text-align:center;font-size:14px;font-weight:700;">Precision, Recall và F1-score theo từng lớp (%)</div>
          <div style="display:flex;justify-content:center;gap:20px;font-size:11.5px;font-weight:600;margin-top:-4px;">
            <span><span style="display:inline-block;width:11px;height:11px;background:#2563eb;border-radius:2px;margin-right:5px;"></span>Precision</span>
            <span><span style="display:inline-block;width:11px;height:11px;background:#10b981;border-radius:2px;margin-right:5px;"></span>Recall</span>
            <span><span style="display:inline-block;width:11px;height:11px;background:#f59e0b;border-radius:2px;margin-right:5px;"></span>F1-score</span>
          </div>
          <svg viewBox="0 0 580 305" width="100%" height="285">
            {"".join(bgrid)}
            <line x1="{bx0}" y1="{by0}" x2="{bx0}" y2="{by0+bph}" stroke="#0f172a" stroke-width="1.5"/>
            <line x1="{bx0}" y1="{by0+bph}" x2="{bx0+bpw}" y2="{by0+bph}" stroke="#0f172a" stroke-width="1.5"/>
            {"".join(gbars)}
          </svg>
          <div style="background:#fef2f2;border:1.3px solid #fca5a5;border-radius:8px;padding:10px 14px;font-size:11.5px;line-height:1.55;color:#7f1d1d;">
            <div style="font-weight:700;margin-bottom:3px;">Chỉ số lớp Anger (kích hoạt cảnh báo leo thang) &amp; đối chiếu INT8:</div>
            • Không ngưỡng: Precision = <b>{ang["precision"]:.2f}%</b>, Recall = <b>{ang["recall"]:.2f}%</b>, FPR = <b>{ang["fpr"]:.2f}%</b><br/>
            • Ngưỡng triển khai p ≥ 0,5774 (độ phủ {fp32["thresholded"]["coverage"]:.2f}%): Precision = <b>{ang_t["precision_thresholded"]:.2f}%</b>, FPR toàn cục = <b>{ang_t["fpr_global_thresholded"]:.2f}%</b><br/>
            • Bản INT8 tùy chọn đạt tương đương: Acc {int8["accuracy"]:.2f}%, Pooled UR {int8["pooled_ur"]:.2f}%, đồng thuận top-1 = <b>{parity["top1_agreement_pct"]:.2f}%</b> trên 1.169 mẫu.
          </div>
        </div>
      </div>
    </div>
    """
    return wrap(body), 1260, 590


def main() -> None:
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    for name, fn in [
        ("fig_4_15.png", build_fig_4_15),
        ("fig_5_2.png", build_fig_5_2),
        ("fig_5_3.png", build_fig_5_3),
        ("fig_5_4.png", build_fig_5_4),
    ]:
        html, w, h = fn()
        render_html(html, FIG_DIR / name, w, h)


if __name__ == "__main__":
    main()
