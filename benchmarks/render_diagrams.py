"""Generate crisp, publication-grade PNG diagrams for the audited HUST SoICT thesis.

Renders clean SVG/HTML diagrams via headless Google Chrome at 2x DPI into
`local/thesis/latex/Images/` so every diagram is 100% consistent with the audited
No-CLI codebase (post-review round 20) and mathematically accurate.

Usage:
    python3 benchmarks/render_diagrams.py
"""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FIG_DIR = REPO_ROOT / "local" / "thesis" / "latex" / "Images"
CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

BASE_CSS = """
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
  background-image: radial-gradient(#e2e8f0 1px, transparent 1px);
  background-size: 20px 20px;
}
.title {
  text-align: center;
  font-size: 20px;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 14px;
  letter-spacing: -0.2px;
}
.subtitle {
  text-align: center;
  font-size: 13px;
  color: #475569;
  margin-top: -10px;
  margin-bottom: 14px;
}
"""


def render_html_to_png(html: str, out_path: Path, width: int, height: int) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(html)
        html_path = Path(f.name)
    try:
        subprocess.run(
            [
                CHROME_BIN,
                "--headless=new",
                "--disable-gpu",
                "--no-sandbox",
                "--hide-scrollbars",
                "--force-device-scale-factor=2",
                f"--window-size={width},{height}",
                f"--screenshot={out_path}",
                html_path.as_uri(),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    finally:
        html_path.unlink(missing_ok=True)
    print(f"Rendered {out_path.name} ({width}x{height} @2x)")


def wrap_doc(body: str, extra_css: str = "") -> str:
    return f"""<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><style>{BASE_CSS}{extra_css}</style></head>
<body>{body}</body></html>"""


# ---------------------------------------------------------------------------
# fig_2_1: Overall Use Case (strictly No-CLI)
# ---------------------------------------------------------------------------
def build_fig_2_1() -> tuple[str, int, int]:
    svg = """
    <div class="canvas">
      <svg viewBox="0 0 1160 660" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <style>
            .box { fill: #ffffff; stroke: #0f172a; stroke-width: 2.2; rx: 8; }
            .oval { fill: #f8fafc; stroke: #1e293b; stroke-width: 1.8; }
            .lbl { font-family: -apple-system, Segoe UI, Arial, sans-serif; font-size: 15px; fill: #0f172a; text-anchor: middle; }
            .hdr { font-family: -apple-system, Segoe UI, Arial, sans-serif; font-size: 18px; font-weight: 700; fill: #0f172a; text-anchor: middle; }
            .actor { stroke: #0f172a; stroke-width: 2.2; fill: none; }
            .line { stroke: #334155; stroke-width: 1.6; }
          </style>
        </defs>
        <!-- System boundary -->
        <rect class="box" x="280" y="20" width="600" height="615"/>
        <text class="hdr" x="580" y="54">Hệ thống MTKD4SER Enterprise Platform</text>

        <!-- 5 Use-case ovals (No CLI) -->
        <ellipse class="oval" cx="580" cy="120" rx="225" ry="38"/>
        <text class="lbl" x="580" y="116">Quản lý người dùng &amp;</text>
        <text class="lbl" x="580" y="136">Phân quyền RBAC</text>

        <ellipse class="oval" cx="580" cy="230" rx="225" ry="38"/>
        <text class="lbl" x="580" y="226">Kiểm duyệt &amp; Chấm điểm</text>
        <text class="lbl" x="580" y="246">chất lượng (QA)</text>

        <ellipse class="oval" cx="580" cy="340" rx="225" ry="38"/>
        <text class="lbl" x="580" y="336">Quản lý luật &amp; Cảnh báo</text>
        <text class="lbl" x="580" y="356">cảm xúc thời gian thực</text>

        <ellipse class="oval" cx="580" cy="450" rx="225" ry="38"/>
        <text class="lbl" x="580" y="446">Thống kê tổng quan &amp;</text>
        <text class="lbl" x="580" y="466">Xuất báo cáo CSV</text>

        <ellipse class="oval" cx="580" cy="560" rx="225" ry="38"/>
        <text class="lbl" x="580" y="556">Phân tích cảm xúc trực tuyến</text>
        <text class="lbl" x="580" y="576">trên trình duyệt &amp; Đồng bộ biên</text>

        <!-- Left Actor 1: Admin -->
        <g transform="translate(110, 150)">
          <circle class="actor" cx="0" cy="0" r="18"/>
          <line class="actor" x1="0" y1="18" x2="0" y2="66"/>
          <line class="actor" x1="-26" y1="36" x2="26" y2="36"/>
          <line class="actor" x1="0" y1="66" x2="-22" y2="104"/>
          <line class="actor" x1="0" y1="66" x2="22" y2="104"/>
          <text class="lbl" x="0" y="128" font-weight="600">Quản trị viên</text>
          <text class="lbl" x="0" y="148" fill="#475569">(System Admin)</text>
        </g>

        <!-- Left Actor 2: QA Supervisor -->
        <g transform="translate(110, 405)">
          <circle class="actor" cx="0" cy="0" r="18"/>
          <line class="actor" x1="0" y1="18" x2="0" y2="66"/>
          <line class="actor" x1="-26" y1="36" x2="26" y2="36"/>
          <line class="actor" x1="0" y1="66" x2="-22" y2="104"/>
          <line class="actor" x1="0" y1="66" x2="22" y2="104"/>
          <text class="lbl" x="0" y="128" font-weight="600">Kiểm duyệt viên</text>
          <text class="lbl" x="0" y="148" fill="#475569">(QA Supervisor)</text>
        </g>

        <!-- Right Actor: Agent -->
        <g transform="translate(1050, 440)">
          <circle class="actor" cx="0" cy="0" r="18"/>
          <line class="actor" x1="0" y1="18" x2="0" y2="66"/>
          <line class="actor" x1="-26" y1="36" x2="26" y2="36"/>
          <line class="actor" x1="0" y1="66" x2="-22" y2="104"/>
          <line class="actor" x1="0" y1="66" x2="22" y2="104"/>
          <text class="lbl" x="0" y="128" font-weight="600">Tổng đài viên</text>
          <text class="lbl" x="0" y="148" fill="#475569">(Call Center Agent)</text>
        </g>

        <!-- Connections: Admin -->
        <line class="line" x1="142" y1="185" x2="355" y2="120"/>
        <line class="line" x1="142" y1="195" x2="355" y2="230"/>
        <line class="line" x1="142" y1="205" x2="355" y2="340"/>
        <line class="line" x1="142" y1="215" x2="355" y2="450"/>

        <!-- Connections: QA -->
        <line class="line" x1="142" y1="430" x2="355" y2="230"/>
        <line class="line" x1="142" y1="440" x2="355" y2="340"/>
        <line class="line" x1="142" y1="450" x2="355" y2="450"/>

        <!-- Connections: Agent -->
        <line class="line" x1="1018" y1="472" x2="805" y2="450"/>
        <line class="line" x1="1018" y1="488" x2="805" y2="560"/>
      </svg>
    </div>
    """
    return wrap_doc(svg), 1160, 660


# ---------------------------------------------------------------------------
# fig_4_1: Overall Hybrid Edge-Cloud Architecture (No CLI, accurate FP32 default / INT8 opt-in)
# ---------------------------------------------------------------------------
def build_fig_4_1() -> tuple[str, int, int]:
    css = """
    .grid3 { display: grid; grid-template-columns: 1.05fr 1.15fr 1.0fr; gap: 118px; flex: 1; align-items: stretch; position: relative; }
    .col { border-radius: 12px; border: 2px solid; overflow: hidden; display: flex; flex-direction: column; background: #fff; }
    .col-hdr { padding: 12px 16px; color: #fff; font-weight: 700; font-size: 15px; text-align: center; }
    .col-body { padding: 14px; display: flex; flex-direction: column; gap: 11px; flex: 1; }
    .card { border: 1.5px solid; border-radius: 8px; padding: 11px 13px; background: #fff; }
    .card h4 { font-size: 13.5px; font-weight: 700; margin-bottom: 6px; text-align: center; }
    .card ul { padding-left: 17px; font-size: 12.2px; line-height: 1.52; color: #1e293b; }
    .card p { font-size: 12.2px; line-height: 1.5; text-align: center; color: #1e293b; }
    .dashed { border-style: dashed; background: #ecfdf5; }
    .green { border-color: #059669; } .green .col-hdr { background: #059669; } .green .card { border-color: #10b981; } .green h4 { color: #065f46; }
    .blue { border-color: #2563eb; } .blue .col-hdr { background: #2563eb; } .blue .card { border-color: #3b82f6; } .blue h4 { color: #1e3a8a; }
    .slate { border-color: #334155; } .slate .col-hdr { background: #334155; } .slate .card { border-color: #64748b; } .slate h4 { color: #0f172a; }
    .db { background: #eff6ff; border: 1.8px solid #2563eb; border-radius: 10px; padding: 12px; text-align: center; margin-top: auto; }
    .db h4 { color: #1d4ed8; font-size: 13.5px; margin-bottom: 4px; }
    .db p { font-size: 11.8px; color: #1e293b; }
    .arrows-overlay { position: absolute; inset: 0; pointer-events: none; }
    """
    body = """
    <div class="canvas">
      <div class="title">Kiến trúc tổng quan hệ thống lai Edge–Cloud (MTKD4SER Enterprise Platform)</div>
      <div class="grid3">
        <!-- Col 1: Edge -->
        <div class="col green">
          <div class="col-hdr">1. Tầng thiết bị biên (Edge Browser Client)</div>
          <div class="col-body">
            <div class="card">
              <h4>Chrome Extension (Manifest V3)</h4>
              <ul>
                <li>Thu âm thẻ trình duyệt qua <b>chrome.tabCapture</b> (Offscreen)</li>
                <li>Cửa sổ trượt <b>6 s / bước nhảy 2 s</b>, tái lấy mẫu sinc 16 kHz</li>
                <li>Lọc khoảng lặng bằng bộ <b>VAD năng lượng</b> (≥ 1 s thoại)</li>
                <li>Suy luận DistilHuBERT ONNX trên <b>onnxruntime-web (WASM ×1)</b><br/>
                    (mặc định FP32 90,98 MiB; tùy chọn INT8 48,84 MiB)</li>
                <li>Hiệu chuẩn nhiệt độ T = 2,2066, làm mượt EMA + Hysteresis</li>
                <li>Hiển thị Side Panel, xuất CSV/SRT cục bộ</li>
              </ul>
            </div>
            <div class="card">
              <h4>Bộ đồng bộ biên (sync.js &amp; sidepanel.js)</h4>
              <ul>
                <li><b>Metadata-Only Sync:</b> chỉ gửi JSON xác suất &amp; nhãn</li>
                <li>Khóa bất biến <b>client_key</b> (<code>chrome:&lt;startedAt&gt;</code>)</li>
                <li>Hàng đợi ngoại tuyến bền vững trong <code>chrome.storage.local</code>, tự thử lại mỗi 10 s</li>
              </ul>
            </div>
            <div class="card dashed" style="margin-top:auto;">
              <p style="font-weight:700;color:#065f46;">Nguyên tắc Privacy-by-Design</p>
              <p>100% âm thanh thô 16 kHz ở lại thiết bị người dùng, không truyền qua mạng hay lưu trên máy chủ.</p>
            </div>
          </div>
        </div>

        <!-- Col 2: Backend -->
        <div class="col blue">
          <div class="col-hdr">2. Tầng máy chủ trung tâm (FastAPI Backend)</div>
          <div class="col-body">
            <div class="card"><h4>Bảo mật, Auth &amp; RBAC</h4>
              <p>JWT HS256 (sub, ver, iat, exp) · PBKDF2-SHA256 (600k)<br/>LoginThrottle · TrustedHost · BodySizeLimit (2 MiB)</p>
            </div>
            <div class="card"><h4>Session &amp; Event Ingestion API</h4>
              <p>POST /api/sessions · POST /events (tối đa 2.000/batch)<br/>Khóa dòng FOR UPDATE · chống trùng uq_event_window</p>
            </div>
            <div class="card"><h4>Alert Rule Engine</h4>
              <p>Đánh giá chuỗi liên tiếp (MAX_RUN_GAP_S = 6 s)<br/>Chống trùng uq_alert_run · giới hạn 20 cảnh báo/luật/phiên</p>
            </div>
            <div class="card"><h4>QA Reviews &amp; Analytics API</h4>
              <p>Chấm điểm QA (1–5), thống kê tổng quan, xuất CSV UTF-8 BOM chống chèn công thức</p>
            </div>
            <div class="card"><h4>WebSocket /ws/alerts (AlertConnectionManager)</h4>
              <p>Xác thực khung đầu (timeout 5 s) · kiểm tra lại token trước mọi lần phát tán</p>
            </div>
            <div class="db">
              <h4>PostgreSQL 16 (Docker · 6 bảng)</h4>
              <p>users · sessions · emotion_events · qa_reviews · alert_rules · alerts (SQLAlchemy 2.0 ORM)</p>
            </div>
          </div>
        </div>

        <!-- Col 3: Dashboard -->
        <div class="col slate">
          <div class="col-hdr">3. Tầng giao diện quản trị (React 18 Web UI)</div>
          <div class="col-body">
            <div class="card"><h4>Tổng quan KPI &amp; Biểu đồ (OverviewPage)</h4>
              <p>5 thẻ KPI · phân bố 4 cảm xúc (cột đứng) · cơ cấu ngôn ngữ · xu hướng ngày · hiệu suất tổng đài viên</p>
            </div>
            <div class="card"><h4>Tra cứu &amp; Chi tiết phiên (Sessions / Detail)</h4>
              <p>Lọc theo ngôn ngữ/cảm xúc/cờ · biểu đồ biến thiên xác suất 4 lớp · chấm điểm &amp; leo thang QA</p>
            </div>
            <div class="card"><h4>Cảnh báo thời gian thực (AlertsPage &amp; Toast)</h4>
              <p>Nhận cảnh báo tức thời qua WebSocket /ws/alerts · xác nhận xử lý (Acknowledge)</p>
            </div>
            <div class="card"><h4>Quản trị RBAC, Luật &amp; Tài khoản (Admin / Account)</h4>
              <p>Tạo tài khoản, phân vai trò, đặt lại mật khẩu, cấu hình ngưỡng cảnh báo, đổi mật khẩu cá nhân</p>
            </div>
            <div class="card" style="margin-top:auto;background:#f8fafc;">
              <p style="font-weight:700;">React 18.3 · TypeScript 5.6 · Vite 5.4 · Tailwind CSS · Recharts</p>
            </div>
          </div>
        </div>

        <!-- Connecting labels -->
        <svg class="arrows-overlay" viewBox="0 0 1388 630" width="100%" height="100%" preserveAspectRatio="none">
          <defs>
            <marker id="ag" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
            <marker id="ab" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
            <marker id="abl" markerWidth="8" markerHeight="8" refX="1" refY="4" orient="auto"><path d="M8,0 L0,4 L8,8 Z" fill="#2563eb"/></marker>
            <marker id="ao" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706"/></marker>
          </defs>
          <line x1="382" y1="215" x2="494" y2="215" stroke="#059669" stroke-width="2.6" marker-end="url(#ag)"/>
          <rect x="386" y="166" width="104" height="38" rx="6" fill="#ecfdf5" stroke="#059669" stroke-width="1.3"/>
          <text x="438" y="182" font-size="10.5" font-weight="700" fill="#065f46" text-anchor="middle">REST JSON + JWT</text>
          <text x="438" y="196" font-size="9.5" fill="#047857" text-anchor="middle">(Không gửi audio)</text>

          <line x1="912" y1="215" x2="1024" y2="215" stroke="#2563eb" stroke-width="2.6" marker-start="url(#abl)" marker-end="url(#ab)"/>
          <rect x="920" y="172" width="96" height="30" rx="6" fill="#eff6ff" stroke="#2563eb" stroke-width="1.3"/>
          <text x="968" y="191" font-size="11" font-weight="700" fill="#1d4ed8" text-anchor="middle">HTTP REST</text>

          <line x1="912" y1="435" x2="1024" y2="435" stroke="#d97706" stroke-width="2.6" marker-end="url(#ao)"/>
          <rect x="920" y="447" width="96" height="30" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.3"/>
          <text x="968" y="466" font-size="11" font-weight="700" fill="#b45309" text-anchor="middle">WS Alerts</text>
        </svg>
      </div>
    </div>
    """
    return wrap_doc(body, css), 1440, 700


# ---------------------------------------------------------------------------
# fig_4_2: UML Package Diagram (No CLI, exact routers, PBKDF2 only, AlertContext, AccountPage)
# ---------------------------------------------------------------------------
def build_fig_4_2() -> tuple[str, int, int]:
    css = """
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 78px 150px; flex: 1; position: relative; padding-top: 10px; }
    .pkg { position: relative; border: 2px solid; border-radius: 6px; padding: 14px; background: #fff; display: flex; flex-direction: column; }
    .pkg-tab { position: absolute; top: -26px; left: -2px; padding: 4px 16px; color: #fff; font-weight: 700; font-size: 13.5px; border-radius: 5px 5px 0 0; }
    .pkg-desc { font-size: 12.5px; font-weight: 700; margin-bottom: 10px; color: #0f172a; }
    .subgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; flex: 1; }
    .subpkg { border: 1.5px solid; border-radius: 4px; padding: 8px 10px; background: #fff; position: relative; margin-top: 14px; }
    .subtab { position: absolute; top: -18px; left: -1.5px; padding: 1px 10px; font-size: 11px; font-weight: 700; background: #fff; border: 1.5px solid; border-bottom: none; border-radius: 3px 3px 0 0; }
    .subpkg p { font-size: 11.5px; line-height: 1.45; text-align: center; color: #1e293b; }
    .p-purple { border-color: #6366f1; background: #eef2ff; } .p-purple .pkg-tab { background: #6366f1; } .p-purple .subpkg, .p-purple .subtab { border-color: #6366f1; color: #4338ca; }
    .p-blue { border-color: #2563eb; background: #eff6ff; } .p-blue .pkg-tab { background: #2563eb; } .p-blue .subpkg, .p-blue .subtab { border-color: #2563eb; color: #1d4ed8; }
    .p-green { border-color: #059669; background: #ecfdf5; } .p-green .pkg-tab { background: #059669; } .p-green .subpkg, .p-green .subtab { border-color: #059669; color: #047857; }
    .p-slate { border-color: #475569; background: #f8fafc; } .p-slate .pkg-tab { background: #475569; } .p-slate .subpkg, .p-slate .subtab { border-color: #475569; color: #334155; }
    .ov { position: absolute; inset: 0; pointer-events: none; }
    """
    body = """
    <div class="canvas">
      <div class="title" style="margin-bottom:26px;">Biểu đồ gói hệ thống MTKD4SER (UML Package Diagram)</div>
      <div class="grid2">
        <!-- mtkd4ser -->
        <div class="pkg p-purple">
          <div class="pkg-tab">mtkd4ser/ &amp; export</div>
          <div class="pkg-desc">Lõi học máy, Chưng cất đa giáo viên &amp; Xuất ONNX (Python)</div>
          <div class="subgrid">
            <div class="subpkg"><div class="subtab">models &amp; teachers</div><p>SERModel (DistilHuBERT), FrozenSpeechProbe, lưu đệm logit giáo viên</p></div>
            <div class="subpkg"><div class="subtab">distill</div><p>Hàm mất mát CE + KL theo mẫu &amp; 4 bộ định tuyến (language, uniform, cosine, confidence)</p></div>
            <div class="subpkg"><div class="subtab">pipeline &amp; data</div><p>Trainer hợp nhất (FT/KD/MTKD), chia fold độc lập người nói</p></div>
            <div class="subpkg"><div class="subtab">export_extension_model</div><p>Hiệu chuẩn T/ngưỡng, gộp weight-norm, xuất ONNX FP32 &amp; INT8</p></div>
          </div>
        </div>

        <!-- backend/app -->
        <div class="pkg p-blue">
          <div class="pkg-tab">backend/app/</div>
          <div class="pkg-desc">Máy chủ nghiệp vụ REST API &amp; WebSocket (FastAPI)</div>
          <div class="subgrid">
            <div class="subpkg"><div class="subtab">routers (4 tệp)</div><p>auth.py · sessions.py · qa.py · alerts.py</p></div>
            <div class="subpkg"><div class="subtab">models &amp; database</div><p>6 bảng SQLAlchemy 2.0 ORM, kiểu UTCDateTime, ràng buộc duy nhất</p></div>
            <div class="subpkg"><div class="subtab">auth &amp; limits</div><p>JWT HS256 (sub/ver/iat/exp), PBKDF2-SHA256, LoginThrottle, BodySizeLimit</p></div>
            <div class="subpkg"><div class="subtab">analysis &amp; ws</div><p>Tính shares theo thời lượng, Alert Rule Engine, AlertConnectionManager</p></div>
          </div>
        </div>

        <!-- chrome-extension -->
        <div class="pkg p-green">
          <div class="pkg-tab">chrome-extension/</div>
          <div class="pkg-desc">Tiện ích mở rộng trình duyệt (Manifest V3)</div>
          <div class="subgrid">
            <div class="subpkg"><div class="subtab">offscreen &amp; pcm</div><p>chrome.tabCapture, AudioWorklet 6 s/2 s, bộ lọc sinc 16 kHz</p></div>
            <div class="subpkg"><div class="subtab">vad &amp; predictors</div><p>VAD năng lượng (≥ 1 s), OnnxPredictor (WASM ×1), ServerPredictor</p></div>
            <div class="subpkg"><div class="subtab">smoothing &amp; timeline</div><p>Nhiệt độ T, EMA (α=0,4), Hysteresis 2 cửa sổ, xuất CSV/SRT</p></div>
            <div class="subpkg"><div class="subtab">sync &amp; sidepanel</div><p>EnterpriseSyncClient, hàng đợi ngoại tuyến, xác nhận 2 bước, giao diện Side Panel</p></div>
          </div>
        </div>

        <!-- dashboard/src -->
        <div class="pkg p-slate">
          <div class="pkg-tab">dashboard/src/</div>
          <div class="pkg-desc">Giao diện quản trị QA Web Dashboard (React 18 + Vite)</div>
          <div class="subgrid">
            <div class="subpkg"><div class="subtab">pages (7 trang)</div><p>Login, Overview, Sessions, SessionDetail, Alerts, Admin, Account</p></div>
            <div class="subpkg"><div class="subtab">context</div><p>AuthContext (JWT + RBAC) &amp; AlertContext (WebSocket reconnect)</p></div>
            <div class="subpkg"><div class="subtab">components</div><p>Layout, EmotionBadge, AlertAckButton, ErrorBanner</p></div>
            <div class="subpkg"><div class="subtab">lib &amp; types</div><p>api.ts, format.ts, useLatestRequest.ts, types/api.ts</p></div>
          </div>
        </div>

        <!-- Dashed dependency arrows -->
        <svg class="ov" viewBox="0 0 1348 670" width="100%" height="100%" preserveAspectRatio="none">
          <defs>
            <marker id="mp" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#4f46e5"/></marker>
            <marker id="mg" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
            <marker id="mb" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
          </defs>
          <!-- mtkd4ser -> chrome-extension -->
          <line x1="300" y1="296" x2="300" y2="368" stroke="#4f46e5" stroke-width="2.2" stroke-dasharray="6,4" marker-end="url(#mp)"/>
          <rect x="172" y="314" width="256" height="28" rx="6" fill="#fff" stroke="#4f46e5" stroke-width="1.3"/>
          <text x="300" y="332" font-size="11.5" font-weight="700" fill="#4338ca" text-anchor="middle">&lt;&lt;deploy&gt;&gt; ONNX + model_meta.json</text>

          <!-- chrome-extension -> backend -->
          <path d="M 599 480 L 674 480 L 674 170 L 746 170" fill="none" stroke="#059669" stroke-width="2.2" stroke-dasharray="6,4" marker-end="url(#mg)"/>
          <rect x="606" y="308" width="136" height="38" rx="6" fill="#fff" stroke="#059669" stroke-width="1.3"/>
          <text x="674" y="324" font-size="11" font-weight="700" fill="#047857" text-anchor="middle">&lt;&lt;REST JSON&gt;&gt;</text>
          <text x="674" y="339" font-size="10.2" fill="#047857" text-anchor="middle">/api/sessions &amp; events</text>

          <!-- dashboard -> backend -->
          <line x1="1048" y1="370" x2="1048" y2="298" stroke="#2563eb" stroke-width="2.2" stroke-dasharray="6,4" marker-end="url(#mb)"/>
          <rect x="940" y="314" width="216" height="28" rx="6" fill="#fff" stroke="#2563eb" stroke-width="1.3"/>
          <text x="1048" y="332" font-size="11.5" font-weight="700" fill="#1d4ed8" text-anchor="middle">&lt;&lt;HTTP REST &amp; WebSocket&gt;&gt;</text>
        </svg>
      </div>
    </div>
    """
    return wrap_doc(body, css), 1400, 760


# ---------------------------------------------------------------------------
# fig_4_5: UML Class Diagram (6 accurate ORM entities + 3 orchestrator classes)
# ---------------------------------------------------------------------------
def build_fig_4_5() -> tuple[str, int, int]:
    css = """
    .grid3 { display: grid; grid-template-columns: 1fr 1.15fr 1fr; gap: 16px 24px; flex: 1; }
    .cls { border: 1.8px solid; border-radius: 6px; background: #fff; display: flex; flex-direction: column; overflow: hidden; }
    .cls-hdr { padding: 6px 10px; color: #fff; font-weight: 700; font-size: 13px; text-align: center; }
    .cls-stereo { font-size: 10px; font-weight: 400; opacity: 0.9; display: block; }
    .cls-sec { padding: 7px 10px; font-size: 11px; line-height: 1.45; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; border-top: 1px solid #cbd5e1; color: #0f172a; }
    .c-dark { border-color: #1e293b; } .c-dark .cls-hdr { background: #1e293b; }
    .c-blue { border-color: #2563eb; } .c-blue .cls-hdr { background: #2563eb; }
    .c-green { border-color: #059669; } .c-green .cls-hdr { background: #059669; }
    .c-purple { border-color: #7c3aed; } .c-purple .cls-hdr { background: #7c3aed; }
    .c-amber { border-color: #d97706; } .c-amber .cls-hdr { background: #d97706; }
    .c-red { border-color: #dc2626; } .c-red .cls-hdr { background: #dc2626; }
    .c-teal { border-color: #0d9488; } .c-teal .cls-hdr { background: #0d9488; }
    .legend { margin-top: 8px; text-align: center; font-size: 11.5px; color: #334155; }
    """
    body = """
    <div class="canvas">
      <div class="title">Biểu đồ lớp (UML Class Diagram) — 6 thực thể ORM và 3 lớp điều phối cốt lõi</div>
      <div class="grid3">
        <!-- Row 1: User, CallSession, EmotionEvent -->
        <div class="cls c-dark">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · users&gt;&gt;</span>User</div>
          <div class="cls-sec">
            + id: str (UUID, PK)<br/>
            + email: str (UQ, IDX)<br/>
            + full_name: str<br/>
            + password_hash: str<br/>
            + role: str (agent|qa|admin)<br/>
            + is_active: bool<br/>
            + token_version: int<br/>
            + created_at: datetime (UTC)
          </div>
          <div class="cls-sec" style="color:#475569;font-family:inherit;font-size:10.8px;">Quan hệ: 1 → 0..* CallSession (agent_id)</div>
        </div>

        <div class="cls c-blue">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · sessions&gt;&gt;</span>CallSession</div>
          <div class="cls-sec">
            + id: str (UUID, PK)<br/>
            + agent_id: str (FK → users.id)<br/>
            + client_key: str? (UQ w/ agent_id)<br/>
            + source: str (chrome_extension)<br/>
            + title: str · language: str (en|fr|unknown)<br/>
            + status: str (active|completed)<br/>
            + started_at / ended_at: datetime<br/>
            + duration_s / speech_s: float<br/>
            + overall_emotion: str? · flagged: bool<br/>
            + anger/happiness/neutral/sadness_share: float<br/>
            + created_at: datetime (UTC)
          </div>
          <div class="cls-sec" style="color:#475569;font-family:inherit;font-size:10.8px;">Cascade delete-orphan → events, reviews, alerts</div>
        </div>

        <div class="cls c-green">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · emotion_events&gt;&gt;</span>EmotionEvent</div>
          <div class="cls-sec">
            + id: int (PK, auto)<br/>
            + session_id: str (FK, CASCADE)<br/>
            + start_s: float · end_s: float<br/>
            + state: str (emotion|uncertain|no-speech|skipped)<br/>
            + emotion: str? · confidence: float?<br/>
            + prob_anger / prob_happiness: float?<br/>
            + prob_neutral / prob_sadness: float?<br/>
            + created_at: datetime (UTC)
          </div>
          <div class="cls-sec" style="color:#475569;font-family:inherit;font-size:10.8px;">UQ(session_id, start_s, end_s) · uq_event_window</div>
        </div>

        <!-- Row 2: QAReview, AlertRule, Alert -->
        <div class="cls c-purple">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · qa_reviews&gt;&gt;</span>QAReview</div>
          <div class="cls-sec">
            + id: str (UUID, PK)<br/>
            + session_id: str (FK, CASCADE)<br/>
            + reviewer_id: str (FK → users.id)<br/>
            + score: int (1..5)<br/>
            + status: str (reviewed|escalated)<br/>
            + notes: str (≤ 4.000 ký tự)<br/>
            + created_at: datetime (UTC)
          </div>
        </div>

        <div class="cls c-amber">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · alert_rules&gt;&gt;</span>AlertRule</div>
          <div class="cls-sec">
            + id: str (UUID, PK)<br/>
            + name: str (1..128)<br/>
            + emotion: str<br/>
            + min_confidence: float (0..1)<br/>
            + consecutive_windows: int (1..20)<br/>
            + is_active: bool<br/>
            + updated_by: str? (FK → users.id)<br/>
            + updated_at: datetime (UTC)
          </div>
        </div>

        <div class="cls c-red">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;ORM Entity · alerts&gt;&gt;</span>Alert</div>
          <div class="cls-sec">
            + id: str (UUID, PK)<br/>
            + session_id: str (FK, CASCADE)<br/>
            + rule_id: str? (FK → alert_rules.id)<br/>
            + agent_id: str (FK → users.id)<br/>
            + emotion: str · confidence: float<br/>
            + window_start_s / window_end_s: float<br/>
            + acknowledged: bool · acknowledged_by: str?<br/>
            + acknowledged_at / created_at: datetime
          </div>
          <div class="cls-sec" style="color:#475569;font-family:inherit;font-size:10.8px;">UQ(session_id, rule_id, window_start_s)</div>
        </div>

        <!-- Row 3: 3 Orchestrator / Service classes -->
        <div class="cls c-teal">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;Edge JS · timeline.js&gt;&gt;</span>Timeline</div>
          <div class="cls-sec">
            + entries: list&lt;WindowEntry&gt;<br/>
            + startedAt: number
          </div>
          <div class="cls-sec">
            + add(entry): void (insertByEnd)<br/>
            + speechShare(): dict<br/>
            + toCSV(): str · toSRT(): str
          </div>
        </div>

        <div class="cls c-teal">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;Edge JS · sync.js&gt;&gt;</span>EnterpriseSyncClient</div>
          <div class="cls-sec">
            + baseUrl: str · token: str?<br/>
            + MAX_EVENTS_PER_BATCH = 2000
          </div>
          <div class="cls-sec">
            + login(email, password): dict<br/>
            + startSession(title, lang, clientKey): dict<br/>
            + sendEvents(sessionId, events): dict<br/>
            + completeSession(sessionId, dur, speech): dict<br/>
            + logout(): void
          </div>
        </div>

        <div class="cls c-blue">
          <div class="cls-hdr"><span class="cls-stereo">&lt;&lt;Backend · ws.py&gt;&gt;</span>AlertConnectionManager</div>
          <div class="cls-sec">
            - _active: dict[WebSocket, str]<br/>
            + SEND_TIMEOUT_S = 5.0
          </div>
          <div class="cls-sec">
            + connect(ws, token): void<br/>
            + disconnect(ws): void<br/>
            + broadcast(message): async void<br/>
            <span style="color:#475569;">(kiểm tra lại token qua DB trước mỗi lần phát)</span>
          </div>
        </div>
      </div>
      <div class="legend">Ghi chú: Nghiệp vụ xác thực (PBKDF2/JWT), tính chỉ số theo thời lượng và đánh giá luật cảnh báo được hiện thực dạng hàm thuần trong các mô-đun <code>auth.py</code> và <code>analysis.py</code>.</div>
    </div>
    """
    return wrap_doc(body, css), 1300, 820


# ---------------------------------------------------------------------------
# fig_4_9: PostgreSQL 16 ERD (adds sessions.client_key + removes qa_reviews.updated_at)
# ---------------------------------------------------------------------------
def build_fig_4_9() -> tuple[str, int, int]:
    css = """
    .erd-wrap { position: relative; flex: 1; }
    .tbl { position: absolute; border: 1.8px solid #1e293b; border-radius: 6px; background: #fff; width: 350px; overflow: hidden; box-shadow: 0 2px 6px rgba(15,23,42,0.06); }
    .thdr { padding: 7px 10px; color: #fff; font-weight: 700; font-size: 13.5px; text-align: center; }
    .tbody { padding: 6px 10px; font-size: 11.2px; line-height: 1.5; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .row { display: flex; gap: 6px; align-items: baseline; }
    .badge { display: inline-block; width: 26px; text-align: center; font-size: 9.5px; font-weight: 700; border-radius: 3px; padding: 0 3px; }
    .pk { background: #fef08a; color: #854d0e; border: 1px solid #eab308; }
    .fk { background: #dbeafe; color: #1e40af; border: 1px solid #60a5fa; }
    .uq { background: #e0e7ff; color: #3730a3; border: 1px solid #818cf8; }
    .sp { display: inline-block; width: 26px; }
    .tfoot { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 4px 10px; font-size: 10.2px; color: #475569; }
    """
    body = """
    <div class="canvas">
      <div class="title">Biểu đồ thực thể liên kết (ERD) cơ sở dữ liệu PostgreSQL 16 (6 bảng)</div>
      <div class="erd-wrap">
        <!-- SVG relationship connectors -->
        <svg viewBox="0 0 1260 720" width="1260" height="720" style="position:absolute;inset:0;pointer-events:none;">
          <defs>
            <marker id="arrB" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
            <marker id="arrG" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
            <marker id="arrP" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#7c3aed"/></marker>
            <marker id="arrR" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#dc2626"/></marker>
            <marker id="arrO" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706"/></marker>
            <marker id="arrS" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#475569"/></marker>
          </defs>
          <!-- users -> sessions (agent_id) -->
          <line x1="365" y1="68" x2="452" y2="68" stroke="#2563eb" stroke-width="2" marker-end="url(#arrB)"/>
          <text x="408" y="60" font-size="11" fill="#1d4ed8" text-anchor="middle" font-weight="600">agent_id (1:N)</text>

          <!-- sessions -> emotion_events -->
          <line x1="805" y1="68" x2="892" y2="68" stroke="#059669" stroke-width="2" marker-end="url(#arrG)"/>
          <text x="848" y="60" font-size="11" fill="#047857" text-anchor="middle" font-weight="600">session_id (1:N)</text>

          <!-- users -> qa_reviews (reviewer_id) -->
          <line x1="175" y1="218" x2="175" y2="438" stroke="#7c3aed" stroke-width="1.8" marker-end="url(#arrP)"/>
          <text x="182" y="340" font-size="11" fill="#6d28d9" font-weight="600">reviewer_id (1:N)</text>

          <!-- sessions -> qa_reviews -->
          <path d="M 480 398 L 480 416 L 260 416 L 260 438" fill="none" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arrB)"/>
          <text x="370" y="411" font-size="11" fill="#1d4ed8" text-anchor="middle" font-weight="600">session_id (1:N, CASCADE)</text>

          <!-- users -> alert_rules (updated_by) -->
          <path d="M 365 180 L 408 180 L 408 505 L 452 505" fill="none" stroke="#475569" stroke-width="1.6" marker-end="url(#arrS)"/>
          <text x="404" y="370" font-size="10.5" fill="#475569" text-anchor="end">updated_by</text>

          <!-- alert_rules -> alerts -->
          <line x1="805" y1="530" x2="892" y2="530" stroke="#d97706" stroke-width="2" marker-end="url(#arrO)"/>
          <text x="848" y="522" font-size="11" fill="#b45309" text-anchor="middle" font-weight="600">rule_id (0..1:N)</text>

          <!-- sessions -> alerts -->
          <path d="M 780 398 L 780 416 L 960 416 L 960 438" fill="none" stroke="#dc2626" stroke-width="1.8" marker-end="url(#arrR)"/>
          <text x="870" y="411" font-size="11" fill="#b91c1c" text-anchor="middle" font-weight="600">session_id (1:N, CASCADE)</text>

          <!-- users -> alerts (agent_id / acknowledged_by) -->
          <path d="M 40 218 L 40 698 L 1060 698 L 1060 676" fill="none" stroke="#475569" stroke-width="1.5" marker-end="url(#arrS)"/>
          <text x="550" y="692" font-size="11" fill="#334155" text-anchor="middle">users.id → alerts.agent_id &amp; alerts.acknowledged_by (1:N)</text>
        </svg>

        <!-- users -->
        <div class="tbl" style="left:15px;top:15px;">
          <div class="thdr" style="background:#1e293b;">users</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : VARCHAR(36)</div>
            <div class="row"><span class="badge uq">UQ</span>email : VARCHAR(255)</div>
            <div class="row"><span class="sp"></span>full_name : VARCHAR(255)</div>
            <div class="row"><span class="sp"></span>password_hash : VARCHAR(255)</div>
            <div class="row"><span class="sp"></span>role : VARCHAR(32) [IDX]</div>
            <div class="row"><span class="sp"></span>is_active : BOOLEAN</div>
            <div class="row"><span class="sp"></span>token_version : INTEGER</div>
            <div class="row"><span class="sp"></span>created_at : TIMESTAMPTZ</div>
          </div>
        </div>

        <!-- sessions -->
        <div class="tbl" style="left:455px;top:15px;">
          <div class="thdr" style="background:#2563eb;">sessions</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : VARCHAR(36)</div>
            <div class="row"><span class="badge fk">FK</span>agent_id : VARCHAR(36) [IDX]</div>
            <div class="row"><span class="badge uq">UQ</span>client_key : VARCHAR(64)?</div>
            <div class="row"><span class="sp"></span>source : VARCHAR(32)</div>
            <div class="row"><span class="sp"></span>title : VARCHAR(255)</div>
            <div class="row"><span class="sp"></span>language : VARCHAR(16) [IDX]</div>
            <div class="row"><span class="sp"></span>status : VARCHAR(32) [IDX]</div>
            <div class="row"><span class="sp"></span>started_at / ended_at? : TIMESTAMPTZ</div>
            <div class="row"><span class="sp"></span>duration_s / speech_s : FLOAT</div>
            <div class="row"><span class="sp"></span>overall_emotion : VARCHAR(32)? [IDX]</div>
            <div class="row"><span class="sp"></span>anger_share / happiness_share : FLOAT</div>
            <div class="row"><span class="sp"></span>neutral_share / sadness_share : FLOAT</div>
            <div class="row"><span class="sp"></span>flagged : BOOLEAN [IDX]</div>
            <div class="row"><span class="sp"></span>created_at : TIMESTAMPTZ</div>
          </div>
          <div class="tfoot">UQ: uq_session_client_key(agent_id, client_key)</div>
        </div>

        <!-- emotion_events -->
        <div class="tbl" style="left:895px;top:15px;">
          <div class="thdr" style="background:#059669;">emotion_events</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : SERIAL INTEGER</div>
            <div class="row"><span class="badge fk">FK</span>session_id : VARCHAR(36) [IDX]</div>
            <div class="row"><span class="badge uq">UQ</span>start_s : FLOAT</div>
            <div class="row"><span class="badge uq">UQ</span>end_s : FLOAT</div>
            <div class="row"><span class="sp"></span>state : VARCHAR(32)</div>
            <div class="row"><span class="sp"></span>emotion : VARCHAR(32)? [IDX]</div>
            <div class="row"><span class="sp"></span>confidence : FLOAT?</div>
            <div class="row"><span class="sp"></span>prob_anger / prob_happiness : FLOAT?</div>
            <div class="row"><span class="sp"></span>prob_neutral / prob_sadness : FLOAT?</div>
            <div class="row"><span class="sp"></span>created_at : TIMESTAMPTZ</div>
          </div>
          <div class="tfoot">UQ: uq_event_window(session_id, start_s, end_s)</div>
        </div>

        <!-- qa_reviews -->
        <div class="tbl" style="left:15px;top:440px;">
          <div class="thdr" style="background:#7c3aed;">qa_reviews</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : VARCHAR(36)</div>
            <div class="row"><span class="badge fk">FK</span>session_id : VARCHAR(36) [IDX]</div>
            <div class="row"><span class="badge fk">FK</span>reviewer_id : VARCHAR(36)</div>
            <div class="row"><span class="sp"></span>score : INTEGER (1..5)</div>
            <div class="row"><span class="sp"></span>status : VARCHAR(32) (reviewed|escalated)</div>
            <div class="row"><span class="sp"></span>notes : TEXT (≤ 4.000 ký tự)</div>
            <div class="row"><span class="sp"></span>created_at : TIMESTAMPTZ</div>
          </div>
          <div class="tfoot">Không có cột updated_at (bất biến theo lịch sử kiểm toán)</div>
        </div>

        <!-- alert_rules -->
        <div class="tbl" style="left:455px;top:440px;">
          <div class="thdr" style="background:#d97706;">alert_rules</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : VARCHAR(36)</div>
            <div class="row"><span class="sp"></span>name : VARCHAR(128)</div>
            <div class="row"><span class="sp"></span>emotion : VARCHAR(32)</div>
            <div class="row"><span class="sp"></span>min_confidence : FLOAT (0..1)</div>
            <div class="row"><span class="sp"></span>consecutive_windows : INTEGER (1..20)</div>
            <div class="row"><span class="sp"></span>is_active : BOOLEAN</div>
            <div class="row"><span class="badge fk">FK</span>updated_by : VARCHAR(36)?</div>
            <div class="row"><span class="sp"></span>updated_at : TIMESTAMPTZ</div>
          </div>
        </div>

        <!-- alerts -->
        <div class="tbl" style="left:895px;top:440px;">
          <div class="thdr" style="background:#dc2626;">alerts</div>
          <div class="tbody">
            <div class="row"><span class="badge pk">PK</span>id : VARCHAR(36)</div>
            <div class="row"><span class="badge fk">FK</span>session_id : VARCHAR(36) [IDX]</div>
            <div class="row"><span class="badge fk">FK</span>rule_id : VARCHAR(36)?</div>
            <div class="row"><span class="badge fk">FK</span>agent_id : VARCHAR(36) [IDX]</div>
            <div class="row"><span class="sp"></span>emotion : VARCHAR(32) · confidence : FLOAT</div>
            <div class="row"><span class="badge uq">UQ</span>window_start_s / window_end_s : FLOAT</div>
            <div class="row"><span class="sp"></span>acknowledged : BOOLEAN [IDX]</div>
            <div class="row"><span class="badge fk">FK</span>acknowledged_by : VARCHAR(36)?</div>
            <div class="row"><span class="sp"></span>acknowledged_at? / created_at : TIMESTAMPTZ</div>
          </div>
          <div class="tfoot">UQ: uq_alert_run(session_id, rule_id, window_start_s)</div>
        </div>
      </div>
    </div>
    """
    return wrap_doc(body, css), 1310, 790


# ---------------------------------------------------------------------------
# fig_4_14: Accurate Deployment Diagram (Docker only for Postgres 16 on 127.0.0.1:5433, No CLI)
# ---------------------------------------------------------------------------
def build_fig_4_14() -> tuple[str, int, int]:
    css = """
    .dep { display: grid; grid-template-columns: 1fr 1.15fr 0.95fr; gap: 132px; flex: 1; position: relative; align-items: stretch; }
    .colstack { display: flex; flex-direction: column; gap: 22px; }
    .node { border: 2px solid; border-radius: 10px; padding: 14px; background: #fff; flex: 1; display: flex; flex-direction: column; gap: 10px; }
    .stereo { font-size: 11px; text-align: center; color: #475569; }
    .ntitle { font-size: 14.5px; font-weight: 700; text-align: center; margin-top: -6px; }
    .art { border: 1.5px solid; border-radius: 8px; padding: 11px 12px; background: #fff; font-size: 12px; line-height: 1.5; }
    .art h5 { font-size: 12.5px; font-weight: 700; text-align: center; margin-bottom: 4px; }
    .n-green { border-color: #059669; background: #ecfdf5; } .n-green .ntitle { color: #065f46; } .n-green .art { border-color: #10b981; }
    .n-slate { border-color: #475569; background: #f8fafc; } .n-slate .ntitle { color: #0f172a; } .n-slate .art { border-color: #64748b; }
    .n-blue { border-color: #2563eb; background: #eff6ff; } .n-blue .ntitle { color: #1d4ed8; } .n-blue .art { border-color: #3b82f6; }
    .n-amber { border-color: #d97706; background: #fffbeb; } .n-amber .ntitle { color: #b45309; } .n-amber .art { border-color: #f59e0b; }
    .ov { position: absolute; inset: 0; pointer-events: none; }
    """
    body = """
    <div class="canvas">
      <div class="title">Sơ đồ triển khai hệ thống MTKD4SER (UML Deployment Diagram)</div>
      <div class="dep">
        <!-- Left column: Agent workstation + QA workstation -->
        <div class="colstack">
          <div class="node n-green">
            <div class="stereo">&lt;&lt;device&gt;&gt;</div>
            <div class="ntitle">Máy trạm Tổng đài viên (Agent)</div>
            <div class="art">
              <h5>&lt;&lt;artifact&gt;&gt; Chrome Extension MV3</h5>
              <div style="text-align:center;">
                Web Audio API (tabCapture) · VAD 16 kHz<br/>
                onnxruntime-web (WASM ×1) · DistilHuBERT ONNX<br/>
                EnterpriseSyncClient (Metadata-Only JSON)
              </div>
            </div>
            <div class="art" style="background:#f0fdf4;border-style:dashed;text-align:center;font-size:11.3px;color:#065f46;">
              100% suy luận tại biên — không cần GPU máy chủ
            </div>
          </div>

          <div class="node n-slate">
            <div class="stereo">&lt;&lt;device&gt;&gt;</div>
            <div class="ntitle">Máy trạm Giám sát viên (QA / Admin)</div>
            <div class="art">
              <h5>&lt;&lt;browser&gt;&gt; Trình duyệt QA Dashboard</h5>
              <div style="text-align:center;">
                React 18 SPA + Recharts<br/>
                WebSocket Client (/ws/alerts)
              </div>
            </div>
          </div>
        </div>

        <!-- Middle column: Application host (native processes) -->
        <div class="node n-blue">
          <div class="stereo">&lt;&lt;executionEnvironment&gt;&gt;</div>
          <div class="ntitle">Máy chủ Ứng dụng (Host Python / Node)</div>
          <div class="art" style="flex:1;">
            <h5>&lt;&lt;process&gt;&gt; Backend API — Uvicorn ASGI (:8000)</h5>
            <ul style="padding-left:18px;margin-top:6px;">
              <li>FastAPI (1 worker: <code>--ws-max-size 65536 --no-proxy-headers</code>)</li>
              <li>Auth JWT HS256 (<code>token_version</code>) + RBAC + <code>LoginThrottle</code></li>
              <li><code>TrustedHostMiddleware</code> + <code>BodySizeLimit</code> (2 MiB)</li>
              <li>Ingestion bất biến + Alert Rule Engine</li>
              <li>WebSocket <code>/ws/alerts</code> (AlertConnectionManager)</li>
              <li>SQLAlchemy 2.0 ORM + psycopg 3</li>
            </ul>
          </div>
          <div class="art">
            <h5>&lt;&lt;artifact&gt;&gt; Frontend Web — React 18 SPA (:5173 / Static)</h5>
            <div style="text-align:center;">
              Vite 5.4 Dev Server (<code>localhost:5173</code>) hoặc gói tĩnh <code>dist/</code><br/>
              Kết nối trực tiếp REST API &amp; WebSocket tới cổng 8000 (CORS whitelist)
            </div>
          </div>
        </div>

        <!-- Right column: Docker Postgres + Volume -->
        <div class="colstack">
          <div class="node n-blue" style="flex:1.4;">
            <div class="stereo">&lt;&lt;Docker Container · docker-compose.yml&gt;&gt;</div>
            <div class="ntitle">mtkd4ser_postgres (postgres:16-alpine)</div>
            <div class="art" style="flex:1;">
              <h5>&lt;&lt;database&gt;&gt; mtkd4ser</h5>
              <div style="text-align:center;margin-top:6px;">
                6 bảng quan hệ chuẩn hóa:<br/>
                <code>users</code> · <code>sessions</code> · <code>emotion_events</code><br/>
                <code>qa_reviews</code> · <code>alert_rules</code> · <code>alerts</code><br/><br/>
                Ánh xạ loopback an toàn:<br/>
                <b>127.0.0.1:5433 → 5432/tcp</b><br/>
                Healthcheck: <code>pg_isready</code> (5 s)
              </div>
            </div>
          </div>

          <div class="node n-amber" style="flex:0.65;">
            <div class="stereo">&lt;&lt;Docker Volume&gt;&gt;</div>
            <div class="ntitle">mtkd4ser_pgdata</div>
            <div class="art" style="text-align:center;">
              Lưu trữ bền vững<br/><code>/var/lib/postgresql/data</code>
            </div>
          </div>
        </div>

        <!-- Connectors -->
        <svg class="ov" viewBox="0 0 1398 610" width="100%" height="100%" preserveAspectRatio="none">
          <defs>
            <marker id="dg" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
            <marker id="db" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
            <marker id="do" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706"/></marker>
          </defs>
          <!-- Agent -> Backend -->
          <line x1="366" y1="168" x2="494" y2="168" stroke="#059669" stroke-width="2.5" marker-end="url(#dg)"/>
          <rect x="372" y="120" width="116" height="36" rx="5" fill="#ecfdf5" stroke="#059669" stroke-width="1.2"/>
          <text x="430" y="135" font-size="10.2" font-weight="700" fill="#065f46" text-anchor="middle">HTTP/HTTPS REST</text>
          <text x="430" y="149" font-size="9.5" fill="#047857" text-anchor="middle">(JSON + JWT Bearer)</text>

          <!-- QA -> Backend WS & REST -->
          <path d="M 366 420 L 430 420 L 430 315 L 494 315" fill="none" stroke="#d97706" stroke-width="2.4" marker-end="url(#do)"/>
          <rect x="372" y="346" width="116" height="36" rx="5" fill="#fffbeb" stroke="#d97706" stroke-width="1.2"/>
          <text x="430" y="361" font-size="10" font-weight="700" fill="#b45309" text-anchor="middle">REST &amp; /ws/alerts</text>
          <text x="430" y="374" font-size="9.5" fill="#b45309" text-anchor="middle">(:8000)</text>

          <!-- QA -> Frontend SPA -->
          <line x1="366" y1="515" x2="494" y2="515" stroke="#475569" stroke-width="2.2" marker-end="url(#db)"/>
          <rect x="386" y="526" width="88" height="24" rx="5" fill="#f8fafc" stroke="#64748b" stroke-width="1.1"/>
          <text x="430" y="542" font-size="10.2" font-weight="700" fill="#334155" text-anchor="middle">SPA (:5173)</text>

          <!-- Backend -> Postgres -->
          <line x1="918" y1="190" x2="1046" y2="190" stroke="#2563eb" stroke-width="2.5" marker-end="url(#db)"/>
          <rect x="932" y="142" width="100" height="36" rx="5" fill="#eff6ff" stroke="#2563eb" stroke-width="1.2"/>
          <text x="982" y="158" font-size="10.5" font-weight="700" fill="#1d4ed8" text-anchor="middle">TCP :5433</text>
          <text x="982" y="171" font-size="9.5" fill="#1d4ed8" text-anchor="middle">(Loopback SQL)</text>

          <!-- Postgres -> Volume -->
          <line x1="1224" y1="395" x2="1224" y2="416" stroke="#d97706" stroke-width="2.5" marker-end="url(#do)"/>
        </svg>
      </div>
    </div>
    """
    return wrap_doc(body, css), 1450, 680


# ---------------------------------------------------------------------------
# fig_5_1: MTKD Architecture (FIXES Whisper-large-v3 -> Whisper-medium AND exact per-teacher KL formula!)
# ---------------------------------------------------------------------------
def build_fig_5_1() -> tuple[str, int, int]:
    svg = """
    <div class="canvas">
      <div class="title">Kiến trúc chưng cất tri thức đa giáo viên (MTKD) kết hợp lưu đệm và định tuyến theo mẫu</div>
      <svg viewBox="0 0 1240 600" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="arB" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
          <marker id="arG" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
          <marker id="arO" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706"/></marker>
          <marker id="arR" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#dc2626"/></marker>
          <marker id="arS" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#334155"/></marker>
        </defs>

        <!-- Dashed Teacher Cache box -->
        <rect x="275" y="14" width="605" height="206" rx="10" fill="#f8fafc" stroke="#2563eb" stroke-width="2" stroke-dasharray="8,5"/>
        <text x="577" y="40" font-size="14" font-weight="700" fill="#1e3a8a" text-anchor="middle">Bộ nhớ đệm Logits Giáo viên (Teacher Cache — Tính trước 1 lần, giải phóng GPU)</text>

        <rect x="300" y="56" width="265" height="62" rx="8" fill="#ffffff" stroke="#3b82f6" stroke-width="1.6"/>
        <text x="432" y="81" font-size="13" font-weight="700" fill="#0f172a" text-anchor="middle">Giáo viên Anh (Đóng băng)</text>
        <text x="432" y="101" font-size="12" fill="#334155" text-anchor="middle">wav2vec 2.0 Base / Whisper-medium</text>

        <rect x="590" y="56" width="265" height="62" rx="8" fill="#ffffff" stroke="#3b82f6" stroke-width="1.6"/>
        <text x="722" y="81" font-size="13" font-weight="700" fill="#0f172a" text-anchor="middle">Giáo viên Pháp (Đóng băng)</text>
        <text x="722" y="101" font-size="12" fill="#334155" text-anchor="middle">WavLM Base Plus / Whisper-medium</text>

        <line x1="432" y1="118" x2="432" y2="146" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arB)"/>
        <line x1="722" y1="118" x2="722" y2="146" stroke="#2563eb" stroke-width="1.8" marker-end="url(#arB)"/>

        <rect x="345" y="148" width="465" height="54" rx="8" fill="#eff6ff" stroke="#2563eb" stroke-width="1.6"/>
        <text x="577" y="172" font-size="12.5" font-weight="700" fill="#1e3a8a" text-anchor="middle">Kho lưu đệm Logits t_logits [N, K, 4] (khóa SHA-1: ckpt + fingerprint + N)</text>
        <text x="577" y="191" font-size="11.5" fill="#334155" text-anchor="middle">Truy xuất theo chỉ số mẫu idx của batch → z_t [B, K, 4]</text>

        <!-- Input batch -->
        <rect x="18" y="305" width="205" height="84" rx="10" fill="#f8fafc" stroke="#334155" stroke-width="1.8"/>
        <text x="120" y="334" font-size="13" font-weight="700" fill="#0f172a" text-anchor="middle">Lô sóng âm đầu vào</text>
        <text x="120" y="354" font-size="12" fill="#334155" text-anchor="middle">Waveforms [B, L] + mask</text>
        <text x="120" y="373" font-size="11.5" fill="#475569" text-anchor="middle">Nhãn y, lang_id, idx</text>

        <!-- Student model -->
        <rect x="275" y="300" width="265" height="94" rx="10" fill="#ecfdf5" stroke="#059669" stroke-width="2"/>
        <text x="407" y="328" font-size="13.5" font-weight="700" fill="#065f46" text-anchor="middle">Học sinh DistilHuBERT</text>
        <text x="407" y="349" font-size="12" fill="#047857" text-anchor="middle">(2 lớp Transformer · 23,69M tham số)</text>
        <text x="407" y="370" font-size="12" font-weight="600" fill="#065f46" text-anchor="middle">Xuất logits học sinh z_s [B, 4]</text>

        <!-- Router -->
        <rect x="605" y="290" width="275" height="114" rx="10" fill="#fffbeb" stroke="#d97706" stroke-width="2"/>
        <text x="742" y="316" font-size="13.5" font-weight="700" fill="#92400e" text-anchor="middle">Bộ định tuyến theo mẫu (Router)</text>
        <text x="742" y="338" font-size="11.8" fill="#78350f" text-anchor="middle">Sinh trọng số tách gradient w[b, k] (Σ_k = 1):</text>
        <text x="742" y="358" font-size="11.8" fill="#78350f" text-anchor="middle">• Language (EN/FR) • Uniform</text>
        <text x="742" y="378" font-size="11.8" fill="#78350f" text-anchor="middle">• Cosine similarity • Confidence (1 − H_norm)</text>

        <!-- Per-sample Per-teacher KL Box (MATHEMATICALLY CORRECT!) -->
        <rect x="935" y="130" width="285" height="120" rx="10" fill="#eef2ff" stroke="#4f46e5" stroke-width="2"/>
        <text x="1077" y="158" font-size="13" font-weight="700" fill="#3730a3" text-anchor="middle">Phân kỳ KL theo từng (mẫu, giáo viên)</text>
        <text x="1077" y="183" font-size="12.2" font-family="ui-monospace, monospace" fill="#1e1b4b" text-anchor="middle">KL[b, k] = T² · KL(p_t(b,k) ‖ p_s(b))</text>
        <text x="1077" y="206" font-size="11.5" fill="#334155" text-anchor="middle">với p_t = softmax(z_t / T), p_s = softmax(z_s / T)</text>
        <text x="1077" y="230" font-size="12.2" font-weight="700" fill="#3730a3" text-anchor="middle">L_KD = mean_b Σ_k w[b, k] · KL[b, k]</text>

        <!-- Combined Loss Box -->
        <rect x="605" y="458" width="615" height="118" rx="10" fill="#fef2f2" stroke="#dc2626" stroke-width="2"/>
        <text x="912" y="486" font-size="14" font-weight="700" fill="#991b1b" text-anchor="middle">Hàm mất mát kết hợp (mtkd4ser/distill.py)</text>
        <text x="912" y="516" font-size="11.6" font-weight="700" font-family="ui-monospace, monospace" fill="#7f1d1d" text-anchor="middle">L_MTKD = (1 − λ)·CE(y, z_s) + λ·mean_b Σ_k w[b,k]·T²·KL(p_t(b,k) ‖ p_s(b))</text>
        <text x="912" y="544" font-size="11.6" fill="#7f1d1d" text-anchor="middle">Mặc định λ = 0,25, T = 5,0 · Khi mẫu bị lọc hết giáo viên (Σ_k w = 0), thu gọn về CE thuần túy</text>

        <!-- Arrows -->
        <!-- Input -> Student -->
        <line x1="223" y1="347" x2="273" y2="347" stroke="#334155" stroke-width="2" marker-end="url(#arS)"/>
        <!-- Input lang_id -> Router -->
        <path d="M 120 305 L 120 258 L 690 258 L 690 288" fill="none" stroke="#64748b" stroke-width="1.8" stroke-dasharray="6,4" marker-end="url(#arS)"/>
        <text x="235" y="250" font-size="11.5" fill="#475569">lang_id (EN / FR)</text>
        <!-- Input y -> Combined Loss -->
        <path d="M 120 389 L 120 532 L 603 532" fill="none" stroke="#334155" stroke-width="1.8" marker-end="url(#arS)"/>
        <text x="260" y="523" font-size="11.5" font-weight="600" fill="#334155">Nhãn thật y (Ground Truth)</text>

        <!-- Cache z_t -> Router -->
        <line x1="742" y1="202" x2="742" y2="288" stroke="#2563eb" stroke-width="2" marker-end="url(#arB)"/>
        <text x="752" y="276" font-size="11.2" font-weight="600" fill="#1d4ed8" stroke="#ffffff" stroke-width="3.8" paint-order="stroke">Logits z_t [B, K, 4]</text>
        <!-- Cache z_t -> KL Box -->
        <line x1="810" y1="175" x2="933" y2="175" stroke="#2563eb" stroke-width="2" marker-end="url(#arB)"/>
        <text x="872" y="166" font-size="11.5" font-weight="600" fill="#1d4ed8" text-anchor="middle" stroke="#ffffff" stroke-width="3.5" paint-order="stroke">z_t [B, K, 4]</text>

        <!-- Student z_s -> Router -->
        <line x1="540" y1="347" x2="603" y2="347" stroke="#059669" stroke-width="2" marker-end="url(#arG)"/>
        <text x="571" y="338" font-size="11.5" font-weight="700" fill="#047857" text-anchor="middle">z_s</text>

        <!-- Student z_s -> KL Box -->
        <path d="M 540 318 L 570 318 L 570 238 L 933 238" fill="none" stroke="#059669" stroke-width="1.8" marker-end="url(#arG)"/>
        <text x="890" y="254" font-size="11.2" font-weight="700" fill="#047857" text-anchor="middle" stroke="#ffffff" stroke-width="3.8" paint-order="stroke">z_s [B, 4]</text>

        <!-- Student z_s -> Combined Loss -->
        <path d="M 407 394 L 407 500 L 603 500" fill="none" stroke="#059669" stroke-width="2" marker-end="url(#arG)"/>
        <text x="505" y="492" font-size="11.5" font-weight="600" fill="#047857" text-anchor="middle">Logits học sinh z_s [B, 4]</text>

        <!-- Router w -> KL Box -->
        <path d="M 880 347 L 995 347 L 995 252" fill="none" stroke="#d97706" stroke-width="2" marker-end="url(#arO)"/>
        <text x="936" y="338" font-size="11.5" font-weight="700" fill="#b45309" text-anchor="middle">Trọng số w[b, k]</text>

        <!-- KL Box -> Combined Loss -->
        <line x1="1095" y1="250" x2="1095" y2="456" stroke="#4f46e5" stroke-width="2.2" marker-end="url(#arB)"/>
        <text x="1152" y="360" font-size="12" font-weight="700" fill="#3730a3" text-anchor="middle">L_KD (vô hướng)</text>

        <!-- Gradient backprop -> Student -->
        <path d="M 605 474 L 352 474 L 352 396" fill="none" stroke="#dc2626" stroke-width="2" stroke-dasharray="6,4" marker-end="url(#arR)"/>
        <rect x="380" y="432" width="165" height="24" rx="5" fill="#fff" stroke="#dc2626" stroke-width="1.2"/>
        <text x="462" y="448" font-size="11" font-weight="700" fill="#b91c1c" text-anchor="middle">Cập nhật gradient Học sinh</text>
      </svg>
    </div>
    """
    return wrap_doc(svg), 1260, 640


# ---------------------------------------------------------------------------
# fig_5_5: Edge-Cloud Privacy Boundary & Secure WS Handshake (FIXES 4001->1008, PBKDF2 only, Tab Audio only, WS->QA Dashboard!)
# ---------------------------------------------------------------------------
def build_fig_5_5() -> tuple[str, int, int]:
    css = """
    .wrap { display: grid; grid-template-columns: 1fr 158px 1.18fr 118px 0.96fr; gap: 0; flex: 1; position: relative; }
    .spacer { pointer-events: none; }
    .zone { border: 2px solid; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 12px; background: #fff; }
    .zhdr { text-align: center; font-weight: 700; font-size: 13px; letter-spacing: 0.2px; }
    .box { border: 1.5px solid; border-radius: 8px; padding: 10px 12px; background: #fff; font-size: 11.7px; line-height: 1.5; text-align: center; }
    .box b { color: #0f172a; }
    .z-green { border-color: #059669; background: #f0fdf4; } .z-green .zhdr { color: #065f46; } .z-green .box { border-color: #10b981; }
    .z-blue { border-color: #2563eb; background: #eff6ff; } .z-blue .zhdr { color: #1d4ed8; } .z-blue .box { border-color: #3b82f6; }
    .z-slate { border-color: #475569; background: #f8fafc; } .z-slate .zhdr { color: #0f172a; } .z-slate .box { border-color: #64748b; }
    .box-ws { border-color: #d97706 !important; background: #fffbeb !important; }
    .ov { position: absolute; inset: 0; pointer-events: none; }
    """
    body = """
    <div class="canvas">
      <div class="title">Ranh giới bảo mật Edge–Cloud (Metadata-Only Sync) và bắt tay xác thực WebSocket an toàn</div>
      <div class="wrap">
        <!-- Zone 1: Edge Local -->
        <div class="zone z-green">
          <div class="zhdr">VÙNG TIN CẬY THIẾT BỊ BIÊN (CHROME EXTENSION)</div>
          <div class="box">
            <b>Luồng âm thanh thô 16 kHz PCM</b><br/>
            Thu trực tiếp từ thẻ trình duyệt (<code>chrome.tabCapture</code>)<br/>
            Cửa sổ trượt 6 s / bước nhảy 2 s
          </div>
          <div class="box">
            <b>Xử lý cục bộ tại biên (WASM ×1)</b><br/>
            Resample sinc → VAD năng lượng → DistilHuBERT ONNX<br/>
            Hiệu chuẩn nhiệt độ T → EMA &amp; Hysteresis
          </div>
          <div class="box">
            <b>Đóng gói siêu dữ liệu JSON (<code>sync.js</code>)</b><br/>
            <code>start_s, end_s, state, emotion, confidence, probs[4]</code><br/>
            Khóa bất biến <code>client_key</code> · hàng đợi ngoại tuyến cục bộ
          </div>
          <div class="box" style="margin-top:auto;border-style:dashed;background:#dcfce7;color:#065f46;font-weight:600;">
            100% âm thanh thô 16 kHz ở lại thiết bị người dùng.<br/>
            Token lưu trong <code>chrome.storage.session</code> (xóa khi đóng trình duyệt).
          </div>
        </div>

        <div class="spacer"></div>

        <!-- Zone 2: Enterprise Backend -->
        <div class="zone z-blue">
          <div class="zhdr">VÙNG MÁY CHỦ TRUNG TÂM (FASTAPI + POSTGRESQL)</div>
          <div class="box">
            <b>Cổng REST API &amp; Phòng thủ nhiều lớp</b><br/>
            • JWT HS256 (<code>sub, ver, iat, exp</code>; không lưu <code>role</code> trong token)<br/>
            • Kiểm tra RBAC trực tiếp từ DB + <code>token_version</code><br/>
            • <code>LoginThrottle</code> (429) · <code>TrustedHost</code> (400) · <code>BodySizeLimit</code> 2 MiB (413)
          </div>
          <div class="box box-ws">
            <b>Kênh WebSocket an toàn (<code>/ws/alerts</code>)</b><br/>
            1. Mở kết nối WS (không gắn JWT lên URL) · giới hạn hàng đợi (1013)<br/>
            2. Khung đầu trong 5 s: <code>{"type":"auth","token":"&lt;JWT&gt;"}</code><br/>
            3. Hợp lệ (<code>qa/admin</code>) → <code>{"type":"ready"}</code> | Sai → Đóng <b>1008</b><br/>
            4. Kiểm tra lại <code>token_version</code> trước mọi lần phát tán
          </div>
          <div class="box" style="margin-top:auto;">
            <b>PostgreSQL 16 (Chỉ lưu siêu dữ liệu)</b><br/>
            • Mật khẩu băm <b>PBKDF2-HMAC-SHA256</b> (600.000 vòng + dummy hash)<br/>
            • Chống trùng lặp: <code>uq_session_client_key</code>, <code>uq_event_window</code>, <code>uq_alert_run</code><br/>
            • Tuyệt đối không lưu BLOB / tệp âm thanh
          </div>
        </div>

        <div class="spacer"></div>

        <!-- Zone 3: QA Dashboard -->
        <div class="zone z-slate">
          <div class="zhdr">GIAO DIỆN GIÁM SÁT (REACT QA DASHBOARD)</div>
          <div class="box">
            <b>Truy vấn phân tích &amp; Kiểm duyệt QA</b><br/>
            REST API kèm <code>Authorization: Bearer &lt;JWT&gt;</code><br/>
            Chặn tự đánh giá &amp; tự xác nhận cảnh báo (403)
          </div>
          <div class="box box-ws">
            <b>Nhận cảnh báo tức thời (<code>AlertContext</code>)</b><br/>
            Bắt tay xác thực khung đầu JSON<br/>
            Nhận khung <code>{"type":"alert"}</code> &amp; <code>{"type":"ack"}</code><br/>
            Tự kết nối lại theo backoff lũy tiến (tối đa 15 s)
          </div>
          <div class="box" style="margin-top:auto;">
            <b>Xuất báo cáo CSV an toàn</b><br/>
            UTF-8 BOM + <code>QUOTE_ALL</code> + vô hiệu hóa<br/>
            chèn công thức (<code>= + - @ \t \r</code>)
          </div>
        </div>

        <!-- Trust boundary & arrows -->
        <svg class="ov" viewBox="0 0 1408 610" width="100%" height="100%" preserveAspectRatio="none">
          <defs>
            <marker id="sg" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#059669"/></marker>
            <marker id="so" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706"/></marker>
            <marker id="sol" markerWidth="8" markerHeight="8" refX="1" refY="4" orient="auto"><path d="M8,0 L0,4 L8,8 Z" fill="#d97706"/></marker>
            <marker id="sb" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#2563eb"/></marker>
          </defs>
          <!-- Red vertical trust boundary centered in the 158px spacer (x=361..519, center=440) -->
          <line x1="440" y1="8" x2="440" y2="602" stroke="#dc2626" stroke-width="2.5" stroke-dasharray="8,6"/>
          <rect x="370" y="14" width="140" height="36" rx="6" fill="#fef2f2" stroke="#dc2626" stroke-width="1.4"/>
          <text x="440" y="30" font-size="10.5" font-weight="700" fill="#991b1b" text-anchor="middle">RANH GIỚI TIN CẬY</text>
          <text x="440" y="43" font-size="9.5" font-weight="600" fill="#b91c1c" text-anchor="middle">(TRUST BOUNDARY)</text>

          <!-- Blocked audio line -->
          <line x1="362" y1="115" x2="432" y2="115" stroke="#dc2626" stroke-width="2.3" stroke-dasharray="5,4"/>
          <text x="440" y="122" font-size="20" font-weight="900" fill="#dc2626" text-anchor="middle">✕</text>
          <rect x="374" y="68" width="132" height="32" rx="5" fill="#fff" stroke="#dc2626" stroke-width="1.2"/>
          <text x="440" y="82" font-size="9.8" font-weight="700" fill="#b91c1c" text-anchor="middle">CẤM gửi âm thanh thô</text>
          <text x="440" y="94" font-size="9.2" fill="#b91c1c" text-anchor="middle">ra khỏi trình duyệt</text>

          <!-- Allowed Metadata JSON line (Edge -> Backend) -->
          <path d="M 362 340 L 440 340 L 440 165 L 516 165" fill="none" stroke="#059669" stroke-width="2.5" marker-end="url(#sg)"/>
          <rect x="374" y="232" width="132" height="36" rx="5" fill="#ecfdf5" stroke="#059669" stroke-width="1.3"/>
          <text x="440" y="248" font-size="10.2" font-weight="700" fill="#065f46" text-anchor="middle">Chỉ JSON + JWT</text>
          <text x="440" y="261" font-size="9.5" fill="#047857" text-anchor="middle">(HTTPS / loopback)</text>

          <!-- Backend <-> Dashboard REST (centered in 118px spacer x=944..1062, center=1003) -->
          <line x1="946" y1="138" x2="1060" y2="138" stroke="#2563eb" stroke-width="2.4" marker-end="url(#sb)"/>
          <rect x="965" y="106" width="76" height="24" rx="5" fill="#eff6ff" stroke="#2563eb" stroke-width="1.2"/>
          <text x="1003" y="122" font-size="10.5" font-weight="700" fill="#1d4ed8" text-anchor="middle">REST API</text>

          <!-- Backend <-> Dashboard WebSocket -->
          <line x1="948" y1="286" x2="1058" y2="286" stroke="#d97706" stroke-width="2.5" marker-start="url(#sol)" marker-end="url(#so)"/>
          <rect x="952" y="298" width="102" height="34" rx="5" fill="#fffbeb" stroke="#d97706" stroke-width="1.3"/>
          <text x="1003" y="313" font-size="9.8" font-weight="700" fill="#b45309" text-anchor="middle">WS Auth + Push</text>
          <text x="1003" y="325" font-size="9.2" fill="#b45309" text-anchor="middle">(/ws/alerts)</text>
        </svg>
      </div>
    </div>
    """
    return wrap_doc(body, css), 1460, 670


def main() -> None:
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    builders = {
        "fig_2_1.png": build_fig_2_1,
        "fig_4_1.png": build_fig_4_1,
        "fig_4_2.png": build_fig_4_2,
        "fig_4_5.png": build_fig_4_5,
        "fig_4_9.png": build_fig_4_9,
        "fig_4_14.png": build_fig_4_14,
        "fig_5_1.png": build_fig_5_1,
        "fig_5_5.png": build_fig_5_5,
    }
    for name, fn in builders.items():
        html, w, h = fn()
        render_html_to_png(html, FIG_DIR / name, w, h)


if __name__ == "__main__":
    main()
