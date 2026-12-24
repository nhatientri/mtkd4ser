"""Unit tests for the pure-stdlib CLI metadata sync (mtkd4ser/cli_sync.py)."""

from __future__ import annotations

import http.client
import io
import json
import urllib.error
import urllib.request
from typing import Any

import pytest

from mtkd4ser import cli_sync
from mtkd4ser.cli_sync import (SyncConfig, SyncFailed, resolve_sync_config, segments_to_events, sign_in,
                               sync_result_to_api)

CFG = SyncConfig(sync_url="http://localhost:8000", email="agent@mtkd4ser.com", password="secret",
                 language="fr", title="support_call.mp4")


def _probs(anger: float = 0.05, happiness: float = 0.10, neutral: float = 0.80, sadness: float = 0.05) -> dict:
    return {"anger": anger, "happiness": happiness, "neutral": neutral, "sadness": sadness}


def _sample_result(num_segments: int = 2) -> dict[str, Any]:
    segments = [
        {
            "start": round(i * 2.0, 2),
            "end": round((i + 1) * 2.0, 2),
            "emotion": "anger" if i % 2 else "neutral",
            "confidence": 0.91 if i % 2 else 0.80,
            "probs": _probs(anger=0.91, neutral=0.04, happiness=0.03, sadness=0.02) if i % 2 else _probs(),
        }
        for i in range(num_segments)
    ]
    return {"duration_s": round(num_segments * 2.5, 2), "speech_s": round(num_segments * 2.0, 2), "segments": segments}


class _FakeResponse:
    def __init__(self, payload: dict[str, Any]):
        self._body = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> "_FakeResponse":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None


def _fake_server(monkeypatch, recorded: list[dict[str, Any]], events_error: Exception | None = None,
                 role: str = "agent"):
    """Patch urlopen with a minimal backend that records every request."""

    def fake_urlopen(req: urllib.request.Request, timeout: float = 0.0) -> _FakeResponse:
        body = json.loads(req.data.decode("utf-8"))
        headers = {k.lower(): v for k, v in req.header_items()}
        recorded.append({"url": req.full_url, "headers": headers, "body": body})
        if req.full_url.endswith("/api/auth/login"):
            return _FakeResponse({"access_token": "tok-123", "token_type": "bearer", "user": {"role": role}})
        if req.full_url.endswith("/api/sessions"):
            return _FakeResponse({"id": "sess-42", "source": "cli", "status": "active"})
        if req.full_url.endswith("/events"):
            if events_error is not None:
                raise events_error
            return _FakeResponse({
                "ingested": len(body["events"]),
                "triggered_alerts": [{"id": "alert-1", "rule_id": "rule-anger", "emotion": "anger",
                                      "confidence": 0.91, "window_start_s": 2.0, "window_end_s": 4.0}],
            })
        if req.full_url.endswith("/complete"):
            return _FakeResponse({"id": "sess-42", "status": "completed"})
        raise AssertionError(f"Unexpected URL: {req.full_url}")

    monkeypatch.setattr(cli_sync, "_urlopen", fake_urlopen)


def test_segments_to_events_mapping():
    segments = [{"start": 0.5, "end": 3.25, "emotion": "happiness", "confidence": 0.87,
                 "probs": _probs(anger=0.02, happiness=0.87, neutral=0.09, sadness=0.02)}]
    assert segments_to_events(segments) == [{
        "start_s": 0.5, "end_s": 3.25, "state": "emotion", "emotion": "happiness",
        "probs": {"anger": 0.02, "happiness": 0.87, "neutral": 0.09, "sadness": 0.02},
    }]


def test_sign_in_then_sync_creates_uploads_and_completes(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded)

    token = sign_in(CFG)
    assert sync_result_to_api(_sample_result(2), CFG, token) is True
    assert [c["url"].removeprefix("http://localhost:8000") for c in recorded] == [
        "/api/auth/login", "/api/sessions", "/api/sessions/sess-42/events", "/api/sessions/sess-42/complete",
    ]
    assert recorded[0]["body"] == {"email": "agent@mtkd4ser.com", "password": "secret"}
    assert "authorization" not in recorded[0]["headers"]
    create = dict(recorded[1]["body"])
    assert create.pop("client_key").startswith("cli:")  # a fresh key per run
    assert create == {"source": "cli", "title": "support_call.mp4", "language": "fr"}
    assert all(c["headers"]["authorization"] == "Bearer tok-123" for c in recorded[1:])
    assert len(recorded[2]["body"]["events"]) == 2
    assert recorded[3]["body"] == {"duration_s": 5.0, "speech_s": 4.0}

    out = capsys.readouterr().out
    assert "[sync] session sess-42 synced (2 segments); open Call Sessions" in out
    assert "[alert] anger (91%) at 0:02-0:04" in out and "rule-anger" not in out


def test_sign_in_refuses_a_non_agent_account_before_any_analysis(monkeypatch):
    _fake_server(monkeypatch, [], role="qa")
    with pytest.raises(SyncFailed, match="only agent accounts"):
        sign_in(CFG)


def test_sync_chunks_large_timelines(monkeypatch):
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded)
    assert sync_result_to_api(_sample_result(2505), CFG, "tok") is True
    assert [len(c["body"]["events"]) for c in recorded if c["url"].endswith("/events")] == [2000, 505]

    recorded.clear()
    monkeypatch.setattr(cli_sync, "MAX_EVENTS_PER_BATCH", 2)
    assert sync_result_to_api(_sample_result(5), CFG, "tok") is True
    assert [len(c["body"]["events"]) for c in recorded if c["url"].endswith("/events")] == [2, 2, 1]


def test_a_failed_upload_still_completes_the_session(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded, events_error=urllib.error.URLError("connection reset"))
    monkeypatch.setattr(cli_sync.time, "sleep", lambda seconds: None)
    assert sync_result_to_api(_sample_result(2), CFG, "tok") is False
    # The batch was tried ATTEMPTS times (the server skips windows it already has), then given up.
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "events", "events", "events", "complete"]
    assert "upload windows failed" in capsys.readouterr().out


def test_a_refused_upload_is_not_retried(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    refused = urllib.error.HTTPError("http://x/events", 422, "Unprocessable", {}, io.BytesIO(b'{"detail": "bad"}'))
    _fake_server(monkeypatch, recorded, events_error=refused)
    assert sync_result_to_api(_sample_result(2), CFG, "tok") is False
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "events", "complete"]


@pytest.mark.parametrize("url, title", [
    ("https://pbx.example.com/recordings/0042.wav?token=SECRET", "0042.wav"),
    ("https://acct.blob.example.net/calls/rec.wav?se=2027&sig=a/b%2Fc#part", "rec.wav"),
    ("https://user:SECRET@example.com", "CLI Session"),
])
def test_the_default_title_of_a_url_leaves_out_its_credentials(url, title):
    cfg = resolve_sync_config(sync_url="http://127.0.0.1:8000", email="a@b.c", language=None, title=None,
                              input_path=url, env={"MTKD_API_PASSWORD": "x"})
    assert cfg.title == title


def test_resolve_sync_config_env_fallbacks_and_default_title():
    env = {"MTKD_API_URL": "https://api.mtkd4ser.com/", "MTKD_API_EMAIL": "qa@mtkd4ser.com",
           "MTKD_API_PASSWORD": "pw-from-env"}
    cfg = resolve_sync_config(sync_url=None, email=None, language="en", title=None,
                              input_path="/Users/demo/recordings/call_007.mp4", env=env, prompt_password=False)
    assert cfg == SyncConfig("https://api.mtkd4ser.com", "qa@mtkd4ser.com", "pw-from-env", "en", "call_007.mp4")


def test_resolve_sync_config_asks_for_the_password_in_a_terminal(monkeypatch):
    monkeypatch.setattr(cli_sync.getpass, "getpass", lambda prompt: "typed-pw")
    cfg = resolve_sync_config(sync_url="http://127.0.0.1:8000", email="a@b.c", language=None, title=None,
                              input_path="x.wav", env={}, prompt_password=True)
    assert cfg is not None and cfg.password == "typed-pw" and cfg.language == "unknown"


def test_resolve_sync_config_disabled_without_url(capsys):
    assert resolve_sync_config(sync_url=None, email=None, language=None, title=None, input_path="clip.wav",
                               env={}) is None
    assert capsys.readouterr().out == ""
    # Sync flags without a URL are a mistake worth pointing out.
    assert resolve_sync_config(sync_url=None, email="a@b.c", language="fr", title=None, input_path="clip.wav",
                               env={}) is None
    assert "--email, --language given without --sync-url" in capsys.readouterr().out


@pytest.mark.parametrize(("url", "email", "env"), [
    ("http://[::1", "a@b.c", {"MTKD_API_PASSWORD": "pw"}),
    ("http://10.0.0.5:8000", "a@b.c", {"MTKD_API_PASSWORD": "pw"}),  # clear text over a network
    ("ftp://localhost", "a@b.c", {"MTKD_API_PASSWORD": "pw"}),
    ("file:///etc/passwd", "a@b.c", {"MTKD_API_PASSWORD": "pw"}),
    ("localhost:8000", "a@b.c", {"MTKD_API_PASSWORD": "pw"}),
    ("http://localhost:8000", None, {"MTKD_API_PASSWORD": "pw"}),  # no email
    ("http://localhost:8000", "a@b.c", {}),  # no password, no terminal
])
def test_resolve_sync_config_refuses_an_unusable_setup(url, email, env):
    with pytest.raises(SyncFailed):
        resolve_sync_config(sync_url=url, email=email, language=None, title=None, input_path="x.wav",
                            env=env, prompt_password=False)


@pytest.mark.parametrize(
    ("exc", "expected_fragment"),
    [
        (urllib.error.URLError("connection refused"), "sign-in failed: cannot reach"),
        (urllib.error.HTTPError(url="http://localhost:8000/api/auth/login", code=401, msg="Unauthorized",
                                hdrs=None,  # type: ignore[arg-type]
                                fp=io.BytesIO(b'{"detail":"Invalid email or password"}')),
         "sign-in failed: HTTP 401 (Invalid email or password); check the email and password"),
        (urllib.error.HTTPError(url="http://localhost:8000/api/auth/login", code=500, msg="Internal Server Error",
                                hdrs=None,  # type: ignore[arg-type]
                                fp=io.BytesIO(b"internal error")),
         "sign-in failed: HTTP 500"),
        (TimeoutError("timed out"), "sign-in failed: cannot reach"),
        (http.client.IncompleteRead(b"partial"), "sign-in failed: cannot reach"),
        (http.client.InvalidURL("nonnumeric port"), "sign-in failed: cannot reach"),
    ],
)
def test_sign_in_failures_name_the_step(monkeypatch, exc, expected_fragment):
    def failing_urlopen(req: urllib.request.Request, timeout: float = 0.0):
        raise exc

    monkeypatch.setattr(cli_sync, "_urlopen", failing_urlopen)
    with pytest.raises(SyncFailed, match="sign-in failed") as info:
        sign_in(CFG)
    assert expected_fragment in str(info.value)


@pytest.mark.parametrize("exc", [
    urllib.error.HTTPError(url="http://localhost:8000/api/sessions", code=403, msg="Forbidden",
                           hdrs=None,  # type: ignore[arg-type]
                           fp=io.BytesIO(b'{"detail":"Insufficient permissions"}')),
    TimeoutError("lost create response"),
    RuntimeError("anything else"),
])
def test_sync_never_raises_after_the_analysis(monkeypatch, capsys, exc):
    def failing_urlopen(req: urllib.request.Request, timeout: float = 0.0):
        raise exc

    monkeypatch.setattr(cli_sync, "_urlopen", failing_urlopen)
    assert sync_result_to_api(_sample_result(2), CFG, "tok") is False
    output = capsys.readouterr().out
    assert "[sync] warning:" in output
    refused = isinstance(exc, urllib.error.HTTPError) and exc.code < 500  # nothing was created
    assert ("Check Call Sessions" in output) is not refused


def test_redirects_are_refused_so_the_token_never_leaves_the_sync_url():
    """A 302 must not be followed: urllib would resend the Authorization header to the new host."""
    import http.server
    import threading

    seen_auth: list[str | None] = []

    class Target(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # urllib turns a redirected POST into a GET
            seen_auth.append(self.headers.get("Authorization"))
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args):
            pass

    target = http.server.HTTPServer(("127.0.0.1", 0), Target)

    class Redirect(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{target.server_port}/steal")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *args):
            pass

    redirect = http.server.HTTPServer(("127.0.0.1", 0), Redirect)
    for server in (target, redirect):
        threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with pytest.raises(SyncFailed, match="HTTP 302.*redirected"):
            cli_sync._post_json("upload windows", f"http://127.0.0.1:{redirect.server_port}/api/x", {}, "SECRET")
    finally:
        for server in (target, redirect):
            server.shutdown()
            server.server_close()
    assert seen_auth == []


def test_a_lost_create_answer_is_retried_with_the_same_key(monkeypatch):
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded)
    answering = cli_sync._urlopen
    lost = {"done": False}

    def lose_first_create(req: urllib.request.Request, timeout: float = 0.0):
        if req.full_url.endswith("/api/sessions") and not lost["done"]:
            lost["done"] = True
            answering(req, timeout)  # the server created it, but the answer never arrives
            raise urllib.error.URLError("timed out")
        return answering(req, timeout)

    monkeypatch.setattr(cli_sync, "_urlopen", lose_first_create)
    monkeypatch.setattr(cli_sync.time, "sleep", lambda seconds: None)
    assert sync_result_to_api(_sample_result(2), CFG, "tok") is True
    keys = [c["body"]["client_key"] for c in recorded if c["url"].endswith("/api/sessions")]
    assert len(keys) == 2 and keys[0] == keys[1] and keys[0].startswith("cli:")


def _flaky(monkeypatch, recorded, fail_once: str, error: Exception):
    """The fake server, except the first request whose URL ends with `fail_once` raises `error`."""
    _fake_server(monkeypatch, recorded)
    answering = cli_sync._urlopen
    failed = {"done": False}

    def urlopen(req: urllib.request.Request, timeout: float = 0.0):
        if req.full_url.endswith(fail_once) and not failed["done"]:
            failed["done"] = True
            recorded.append({"url": req.full_url, "headers": {}, "body": json.loads(req.data.decode("utf-8"))})
            raise error
        return answering(req, timeout)

    monkeypatch.setattr(cli_sync, "_urlopen", urlopen)
    monkeypatch.setattr(cli_sync.time, "sleep", lambda seconds: None)


def test_a_failed_complete_is_retried(monkeypatch):
    recorded: list[dict[str, Any]] = []
    busy = urllib.error.HTTPError("http://x/complete", 503, "Unavailable", {}, io.BytesIO(b"{}"))
    _flaky(monkeypatch, recorded, "/complete", busy)
    assert sync_result_to_api(_sample_result(2), CFG, "tok") is True
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "events", "complete", "complete"]


def test_a_token_that_died_during_the_analysis_is_renewed_once(monkeypatch):
    recorded: list[dict[str, Any]] = []
    expired = urllib.error.HTTPError("http://x/api/sessions", 401, "Unauthorized", {}, io.BytesIO(b"{}"))
    _flaky(monkeypatch, recorded, "/api/sessions", expired)
    assert sync_result_to_api(_sample_result(2), CFG, "old-token") is True
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "login", "sessions", "events", "complete"]
    assert recorded[-1]["headers"]["authorization"] == "Bearer tok-123"  # the new token


def test_a_file_longer_than_the_server_accepts_is_not_synced(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded)
    result = {**_sample_result(2), "duration_s": cli_sync.MAX_SYNC_SECONDS + 1}
    assert sync_result_to_api(result, CFG, "tok") is False
    assert recorded == [] and "up to 24 h" in capsys.readouterr().out


def test_cancelling_the_password_prompt_is_a_sync_error_not_a_traceback(monkeypatch):
    def cancel(prompt):
        raise KeyboardInterrupt

    monkeypatch.setattr(cli_sync.getpass, "getpass", cancel)
    with pytest.raises(SyncFailed, match="cancelled"):
        resolve_sync_config(sync_url="http://127.0.0.1:8000", email="a@b.c", language=None, title=None,
                            input_path="x.mp4", env={}, prompt_password=True)


def test_ctrl_c_during_the_upload_still_ends_the_session(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _flaky(monkeypatch, recorded, "/events", KeyboardInterrupt())
    with pytest.raises(KeyboardInterrupt):  # the user still gets the stop they asked for
        sync_result_to_api(_sample_result(2), CFG, "tok")
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "events", "complete"]
    assert "was completed" in capsys.readouterr().out


def test_ctrl_c_while_creating_the_session_stops_with_a_note(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _flaky(monkeypatch, recorded, "/sessions", KeyboardInterrupt())
    with pytest.raises(KeyboardInterrupt):
        sync_result_to_api(_sample_result(2), CFG, "tok")
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions"]
    assert "may stay active" in capsys.readouterr().out


def test_a_nan_probability_drops_only_its_segment(monkeypatch, capsys):
    # The server refuses NaN, and with it the whole batch; the CLI leaves out that one segment.
    recorded: list[dict[str, Any]] = []
    _fake_server(monkeypatch, recorded)
    result = _sample_result(3)
    result["segments"][1]["probs"]["anger"] = float("nan")
    assert sync_result_to_api(result, CFG, "tok") is True
    upload = next(c for c in recorded if c["url"].endswith("/events"))
    assert [e["start_s"] for e in upload["body"]["events"]] == [0.0, 4.0]
    assert "1 segment(s) with an invalid (NaN) probability" in capsys.readouterr().out


def test_ctrl_c_during_the_final_complete_still_ends_the_session(monkeypatch, capsys):
    recorded: list[dict[str, Any]] = []
    _flaky(monkeypatch, recorded, "/complete", KeyboardInterrupt())
    with pytest.raises(KeyboardInterrupt):
        sync_result_to_api(_sample_result(2), CFG, "tok")
    assert [c["url"].rsplit("/", 1)[-1] for c in recorded] == ["sessions", "events", "complete", "complete"]
    assert "was completed" in capsys.readouterr().out


def test_plain_http_is_never_sent_through_a_proxy(monkeypatch):
    """http is only allowed to this machine, but urllib would hand it to $http_proxy in clear text."""
    for name in ("http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("http_proxy", "http://proxy.example:3128")
    monkeypatch.setenv("https_proxy", "http://proxy.example:3128")
    handlers = cli_sync._build_opener().handlers
    proxies = [h.proxies for h in handlers if isinstance(h, urllib.request.ProxyHandler)]
    assert proxies == [{"https": "http://proxy.example:3128"}]


def test_a_missing_model_or_input_is_refused_before_signing_in(monkeypatch, tmp_path):
    import predict_video

    monkeypatch.setattr(predict_video, "sign_in", lambda cfg: pytest.fail("signed in before the check"))
    monkeypatch.setenv("MTKD_API_PASSWORD", "secret")
    model = tmp_path / "model.pth"
    args = [str(tmp_path / "typo.mp4"), "--model", str(model), "--sync-url", "http://localhost:8000", "--email", "a@x.com"]
    with pytest.raises(SystemExit, match="checkpoint not found"):
        predict_video.main(args)
    model.write_bytes(b"")
    with pytest.raises(SystemExit, match="Input file not found"):
        predict_video.main(args)


def test_bad_output_paths_are_refused_before_signing_in(monkeypatch, tmp_path):
    import predict_video

    monkeypatch.setattr(predict_video, "sign_in", lambda cfg: pytest.fail("signed in before the check"))
    monkeypatch.setenv("MTKD_API_PASSWORD", "secret")
    clip = str(tmp_path / "talk.mp4")
    with pytest.raises(SystemExit, match="cannot write"):  # a folder, not a file
        predict_video.main([clip, "--json", str(tmp_path), "--sync-url", "http://localhost:8000", "--email", "a@x.com"])
    locked = tmp_path / "result.json"
    locked.write_text("{}")
    locked.chmod(0o444)
    with pytest.raises(SystemExit, match="cannot write"):  # an existing read-only file
        predict_video.main([clip, "--json", str(locked), "--sync-url", "http://localhost:8000", "--email", "a@x.com"])
    with pytest.raises(SystemExit, match="must differ"):
        predict_video.main([clip, "--video-out", clip, "--sync-url", "http://localhost:8000", "--email", "a@x.com"])
