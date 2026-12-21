"""Reproducible Backend API & WebSocket load/latency benchmark on PostgreSQL 16.

Creates a dedicated temporary database `mtkd4ser_bench` inside the local Docker
PostgreSQL 16 instance (127.0.0.1:5433) without touching the main `mtkd4ser` DB,
starts a 1-worker Uvicorn process (`--ws-max-size 65536 --no-proxy-headers`) on
port 18765, measures:
  1. Single-client sequential baseline (50 requests each):
     - POST /api/sessions/{id}/events
     - GET  /api/analytics/overview
  2. Concurrent multi-agent load (10, 25, 50, 100 VUs × 5 req each) on
     POST /api/sessions/{id}/events (one distinct session per VU)
  3. Concurrent QA load (10, 50 VUs × 5 req each) on GET /api/analytics/overview
  4. Concurrent WebSocket /ws/alerts fan-out latency to 10 and 50 authenticated
     supervisors (end-to-end from triggering POST /events to all sockets receiving
     the alert frame)
  5. Uvicorn process RSS memory at each stage

Saves raw metrics to `benchmarks/results_backend_load.json` and always cleans up
the temporary server and database.

Usage:
    backend/.venv/bin/python benchmarks/load_test_backend.py
"""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
import psycopg
import websockets

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
OUT_JSON = Path(__file__).resolve().parent / "results_backend_load.json"

PG_HOST = "127.0.0.1"
PG_PORT = 5433
PG_USER = os.environ.get("POSTGRES_USER", "mtkd4ser")
PG_PASS = os.environ.get("POSTGRES_PASSWORD", "mtkd4ser_dev")
BENCH_DB = "mtkd4ser_bench"
SERVER_PORT = 18765
BASE_URL = f"http://127.0.0.1:{SERVER_PORT}"
WS_URL = f"ws://127.0.0.1:{SERVER_PORT}/ws/alerts"


def pct(vals: list[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = (len(s) - 1) * (p / 100.0)
    lo = int(idx)
    hi = min(lo + 1, len(s) - 1)
    frac = idx - lo
    return s[lo] * (1.0 - frac) + s[hi] * frac


def rss_mb(pid: int) -> float:
    out = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)]).decode().strip()
    return round(int(out) / 1024.0, 1)


def create_bench_db() -> None:
    conn = psycopg.connect(
        host=PG_HOST, port=PG_PORT, user=PG_USER, password=PG_PASS, dbname="postgres", autocommit=True
    )
    try:
        conn.execute(
            f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{BENCH_DB}' AND pid <> pg_backend_pid()"
        )
        conn.execute(f"DROP DATABASE IF EXISTS {BENCH_DB}")
        conn.execute(f"CREATE DATABASE {BENCH_DB}")
    finally:
        conn.close()


def drop_bench_db() -> None:
    conn = psycopg.connect(
        host=PG_HOST, port=PG_PORT, user=PG_USER, password=PG_PASS, dbname="postgres", autocommit=True
    )
    try:
        conn.execute(
            f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{BENCH_DB}' AND pid <> pg_backend_pid()"
        )
        conn.execute(f"DROP DATABASE IF EXISTS {BENCH_DB}")
    finally:
        conn.close()


def start_uvicorn() -> subprocess.Popen:
    env = os.environ.copy()
    env["DATABASE_URL"] = f"postgresql+psycopg://{PG_USER}:{PG_PASS}@{PG_HOST}:{PG_PORT}/{BENCH_DB}"
    env["JWT_SECRET"] = secrets.token_urlsafe(48)
    env["SEED_DEMO_DATA"] = "true"
    env["ALLOWED_HOSTS"] = "localhost,127.0.0.1,[::1]"
    env["API_DOCS"] = "false"
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(SERVER_PORT),
            "--ws-max-size",
            "65536",
            "--no-proxy-headers",
            "--log-level",
            "warning",
        ],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    for _ in range(60):
        try:
            r = httpx.get(f"{BASE_URL}/health", timeout=1.0)
            if r.status_code == 200:
                return proc
        except Exception:
            pass
        time.sleep(0.25)
    proc.terminate()
    raise RuntimeError("Uvicorn benchmark server failed to start")


def event_payload(step: int, emotion: str = "neutral", conf: float = 0.72) -> dict:
    start_s = float(step * 2)
    end_s = start_s + 6.0
    other = round((1.0 - conf) / 3.0, 4)
    probs = {e: other for e in ("anger", "happiness", "neutral", "sadness")}
    probs[emotion] = conf
    return {
        "events": [
            {
                "start_s": start_s,
                "end_s": end_s,
                "state": "emotion",
                "emotion": emotion,
                "confidence": conf,
                "probs": probs,
            }
        ]
    }


async def login(client: httpx.AsyncClient, email: str, password: str) -> str:
    r = await client.post("/api/auth/login", json={"email": email, "password": password})
    r.raise_for_status()
    return r.json()["access_token"]


async def run_benchmarks(pid: int) -> dict:
    limits = httpx.Limits(max_connections=200, max_keepalive_connections=120)
    async with httpx.AsyncClient(base_url=BASE_URL, timeout=10.0, limits=limits) as client:
        agent_token = await login(client, "agent@mtkd4ser.com", "agent123")
        qa_token = await login(client, "qa@mtkd4ser.com", "qa123456")
        agent_hdr = {"Authorization": f"Bearer {agent_token}"}
        qa_hdr = {"Authorization": f"Bearer {qa_token}"}

        # Create baseline session & warmup
        r = await client.post(
            "/api/sessions",
            headers=agent_hdr,
            json={"title": "Baseline Bench Call", "language": "en", "source": "chrome_extension"},
        )
        r.raise_for_status()
        base_sid = r.json()["id"]
        for i in range(5):
            (await client.post(f"/api/sessions/{base_sid}/events", headers=agent_hdr, json=event_payload(i))).raise_for_status()
            (await client.get("/api/analytics/overview", headers=qa_hdr)).raise_for_status()

        # 1. Sequential single-client baseline (50 req each)
        seq_ingest_ms: list[float] = []
        for i in range(5, 55):
            t0 = time.perf_counter()
            resp = await client.post(f"/api/sessions/{base_sid}/events", headers=agent_hdr, json=event_payload(i))
            resp.raise_for_status()
            seq_ingest_ms.append((time.perf_counter() - t0) * 1000.0)

        seq_overview_ms: list[float] = []
        for _ in range(50):
            t0 = time.perf_counter()
            resp = await client.get("/api/analytics/overview", headers=qa_hdr)
            resp.raise_for_status()
            seq_overview_ms.append((time.perf_counter() - t0) * 1000.0)

        baseline = {
            "ingest_50_seq": {
                "n": 50,
                "median_ms": round(statistics.median(seq_ingest_ms), 2),
                "p95_ms": round(pct(seq_ingest_ms, 95), 2),
                "p99_ms": round(pct(seq_ingest_ms, 99), 2),
                "mean_ms": round(statistics.mean(seq_ingest_ms), 2),
            },
            "overview_50_seq": {
                "n": 50,
                "median_ms": round(statistics.median(seq_overview_ms), 2),
                "p95_ms": round(pct(seq_overview_ms, 95), 2),
                "p99_ms": round(pct(seq_overview_ms, 99), 2),
                "mean_ms": round(statistics.mean(seq_overview_ms), 2),
            },
            "rss_mb": rss_mb(pid),
        }
        print("[Baseline]", baseline)

        # 2. Concurrent POST /events (10, 25, 50, 100 VUs × 5 req)
        ingest_load = []
        for vus in (10, 25, 50, 100):
            sids = []
            for u in range(vus):
                cr = await client.post(
                    "/api/sessions",
                    headers=agent_hdr,
                    json={"title": f"Load {vus}u #{u}", "language": "en", "source": "chrome_extension"},
                )
                cr.raise_for_status()
                sids.append(cr.json()["id"])

            latencies: list[float] = []
            errors = 0

            async def vu_worker(sid: str):
                nonlocal errors
                for step in range(5):
                    t0 = time.perf_counter()
                    try:
                        resp = await client.post(
                            f"/api/sessions/{sid}/events", headers=agent_hdr, json=event_payload(step)
                        )
                        if resp.status_code == 200:
                            latencies.append((time.perf_counter() - t0) * 1000.0)
                        else:
                            errors += 1
                    except Exception:
                        errors += 1

            t_wall0 = time.perf_counter()
            await asyncio.gather(*(vu_worker(s) for s in sids))
            wall_s = time.perf_counter() - t_wall0
            ok = len(latencies)
            row = {
                "vus": vus,
                "total_requests": vus * 5,
                "ok": ok,
                "errors": errors,
                "wall_s": round(wall_s, 3),
                "throughput_rps": round(ok / wall_s, 1) if wall_s else 0.0,
                "p50_ms": round(pct(latencies, 50), 1),
                "p95_ms": round(pct(latencies, 95), 1),
                "p99_ms": round(pct(latencies, 99), 1),
                "rss_mb": rss_mb(pid),
            }
            ingest_load.append(row)
            print(f"[POST /events {vus} VUs]", row)

        # 3. Concurrent GET /api/analytics/overview (10, 50 VUs × 5 req)
        overview_load = []
        for vus in (10, 50):
            latencies = []
            errors = 0

            async def qa_worker():
                nonlocal errors
                for _ in range(5):
                    t0 = time.perf_counter()
                    try:
                        resp = await client.get("/api/analytics/overview", headers=qa_hdr)
                        if resp.status_code == 200:
                            latencies.append((time.perf_counter() - t0) * 1000.0)
                        else:
                            errors += 1
                    except Exception:
                        errors += 1

            t_wall0 = time.perf_counter()
            await asyncio.gather(*(qa_worker() for _ in range(vus)))
            wall_s = time.perf_counter() - t_wall0
            ok = len(latencies)
            row = {
                "vus": vus,
                "total_requests": vus * 5,
                "ok": ok,
                "errors": errors,
                "wall_s": round(wall_s, 3),
                "throughput_rps": round(ok / wall_s, 1) if wall_s else 0.0,
                "p50_ms": round(pct(latencies, 50), 1),
                "p95_ms": round(pct(latencies, 95), 1),
                "p99_ms": round(pct(latencies, 99), 1),
                "rss_mb": rss_mb(pid),
            }
            overview_load.append(row)
            print(f"[GET /overview {vus} VUs]", row)

        # 4. WebSocket /ws/alerts fan-out (10 and 50 authenticated supervisors)
        ws_fanout = []
        for n_sockets in (10, 50):
            sockets = []
            for _ in range(n_sockets):
                ws = await websockets.connect(WS_URL, open_timeout=10)
                await ws.send(json.dumps({"type": "auth", "token": qa_token}))
                ready = json.loads(await asyncio.wait_for(ws.recv(), timeout=5.0))
                assert ready.get("type") == "ready", f"Unexpected WS handshake: {ready}"
                sockets.append(ws)

            # Create a fresh session and trigger a 2-window anger escalation alert
            cr = await client.post(
                "/api/sessions",
                headers=agent_hdr,
                json={"title": f"WS Fanout {n_sockets}", "language": "en", "source": "chrome_extension"},
            )
            cr.raise_for_status()
            ws_sid = cr.json()["id"]

            # Window 0: anger 0.90 (no alert yet)
            (await client.post(f"/api/sessions/{ws_sid}/events", headers=agent_hdr, json=event_payload(0, "anger", 0.90))).raise_for_status()

            recv_ms: list[float] = []
            t_trigger = 0.0

            async def waiter(ws):
                raw = await asyncio.wait_for(ws.recv(), timeout=5.0)
                t_recv = time.perf_counter()
                msg = json.loads(raw)
                assert msg.get("type") == "alert"
                recv_ms.append((t_recv - t_trigger) * 1000.0)

            t_trigger = time.perf_counter()
            wait_tasks = [asyncio.create_task(waiter(ws)) for ws in sockets]
            # Window 1: anger 0.92 -> triggers alert & WS fan-out
            resp = await client.post(
                f"/api/sessions/{ws_sid}/events", headers=agent_hdr, json=event_payload(1, "anger", 0.92)
            )
            resp.raise_for_status()
            assert len(resp.json()["triggered_alerts"]) == 1
            await asyncio.gather(*wait_tasks)

            for ws in sockets:
                await ws.close()

            row = {
                "supervisors": n_sockets,
                "delivered": len(recv_ms),
                "delivery_rate_pct": round((len(recv_ms) / n_sockets) * 100.0, 1),
                "p50_ms": round(pct(recv_ms, 50), 1),
                "p95_ms": round(pct(recv_ms, 95), 1),
                "max_ms": round(max(recv_ms), 1),
                "rss_mb": rss_mb(pid),
            }
            ws_fanout.append(row)
            print(f"[WS Fan-Out {n_sockets}]", row)

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "server": "uvicorn 1-worker (FastAPI + PostgreSQL 16 Docker, default SQLAlchemy QueuePool 5+10=15)",
        "baseline": baseline,
        "ingest_load": ingest_load,
        "overview_load": overview_load,
        "ws_fanout": ws_fanout,
    }


def main() -> None:
    create_bench_db()
    proc = None
    try:
        proc = start_uvicorn()
        results = asyncio.run(run_benchmarks(proc.pid))
        OUT_JSON.write_text(json.dumps(results, indent=2))
        print(f"Wrote {OUT_JSON}")
    finally:
        if proc is not None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        drop_bench_db()


if __name__ == "__main__":
    main()
