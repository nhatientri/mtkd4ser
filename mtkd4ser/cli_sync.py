"""Metadata-only sync of a predict_video.py result to the QA backend (backend/), pure stdlib.

Only the timeline (per-segment emotions and probabilities) is sent, never audio. predict_video.py
checks the settings and signs in before the (slow) analysis, so a wrong URL or password fails at
once; a failed upload afterwards only prints a warning, and never loses the local outputs.
"""

from __future__ import annotations

import getpass
import http.client
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from typing import Any, Mapping

# The backend refuses larger batches (backend/app/schemas.py EventsBatchIn).
MAX_EVENTS_PER_BATCH = 2000
TIMEOUT_S = 15.0
ATTEMPTS = 3  # a request is sent again after a timeout or 5xx; every retried request is safe to repeat
RETRY_DELAY_S = 2.0
MAX_SYNC_SECONDS = 86_400  # the server's limit on window times and durations (backend Seconds)
LOOPBACK_HOSTS = ("localhost", "127.0.0.1", "::1")


class _RefuseRedirects(urllib.request.HTTPRedirectHandler):
    """Treat any 3xx answer as an error. urllib would otherwise follow it and resend the bearer token
    to wherever it points, even a plain-http or foreign host, bypassing the https check."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D102 - urllib hook
        return None


def _build_opener() -> urllib.request.OpenerDirector:
    """An opener that never sends plain http through a proxy: http is only allowed to this machine,
    but urllib would still hand it (password and token in clear text) to $http_proxy. An https proxy
    only tunnels encrypted traffic, so it stays."""
    proxies = {scheme: url for scheme, url in urllib.request.getproxies().items() if scheme == "https"}
    return urllib.request.build_opener(urllib.request.ProxyHandler(proxies), _RefuseRedirects())


_urlopen = _build_opener().open


@dataclass(frozen=True)
class SyncConfig:
    sync_url: str
    email: str
    password: str = field(repr=False)  # kept out of repr() (logs, debug prints)
    language: str
    title: str


class SyncFailed(Exception):
    """A sync step failed; the message says which step and what to do about it."""

    def __init__(self, message: str, retryable: bool = False, status: int = 0) -> None:
        super().__init__(message)
        self.retryable = retryable  # the server was unreachable or failed (5xx): worth sending again
        self.status = status  # the HTTP status, 0 when no answer arrived


def check_sync_url(url: str) -> str:
    """The URL without trailing slashes, if it is https://, or plain http:// to this machine.

    The password and token must never cross a network in clear text; other schemes (file://, ...)
    are refused outright.
    """
    url = url.strip().rstrip("/")
    try:
        parsed = urllib.parse.urlsplit(url)
        _ = parsed.port  # validate non-numeric and out-of-range ports
    except ValueError as exc:
        raise SyncFailed("Invalid sync URL. Check the server address and port.") from exc
    if not parsed.hostname:
        raise SyncFailed(f"sync URL {url!r} is not a valid http(s) URL")
    if parsed.scheme == "https" or (parsed.scheme == "http" and parsed.hostname in LOOPBACK_HOSTS):
        return url
    raise SyncFailed(f"sync URL {url!r} must use https:// (plain http:// is only allowed for localhost)")


def resolve_sync_config(
    sync_url: str | None,
    email: str | None,
    language: str | None,
    title: str | None,
    input_path: str,
    env: Mapping[str, str] | None = None,
    prompt_password: bool | None = None,
) -> SyncConfig | None:
    """Build a SyncConfig from the CLI flags, with $MTKD_API_URL / $MTKD_API_EMAIL /
    $MTKD_API_PASSWORD as fallbacks. None when no sync URL is set (with a warning if other sync
    flags were given). Raises SyncFailed when a URL is set but the rest is missing or invalid.

    The password is never a command-line flag (it would show in `ps` and the shell history): it
    comes from $MTKD_API_PASSWORD, or is asked for when running in a terminal.
    """
    env = os.environ if env is None else env
    url = (sync_url if sync_url is not None else env.get("MTKD_API_URL", "")).strip()
    account = (email if email is not None else env.get("MTKD_API_EMAIL", "")).strip()

    if not url:
        given = [flag for flag, value in (("--email", email), ("--language", language), ("--title", title))
                 if value is not None]
        if given:
            print(f"[sync] warning: {', '.join(given)} given without --sync-url (or $MTKD_API_URL); not syncing")
        return None
    url = check_sync_url(url)
    if not account:
        raise SyncFailed("no account email (--email or $MTKD_API_EMAIL)")

    password = env.get("MTKD_API_PASSWORD", "")
    if prompt_password is None:
        prompt_password = sys.stdin.isatty()
    if not password and prompt_password:
        try:
            password = getpass.getpass(f"[sync] password for {account}: ")
        except (KeyboardInterrupt, EOFError):  # Ctrl-C / Ctrl-D at the prompt
            print()
            raise SyncFailed("password prompt cancelled") from None
    if not password:
        raise SyncFailed("no password ($MTKD_API_PASSWORD, or run in a terminal to be asked)")

    raw_title = (title if title is not None else input_name(input_path)).strip()
    return SyncConfig(sync_url=url, email=account, password=password, language=language or "unknown",
                      title=(raw_title or "CLI Session")[:255])


def input_name(path: str) -> str:
    """The file name of a path or URL, without a URL's host, query and fragment: they can hold credentials."""
    return os.path.basename(urllib.parse.urlsplit(path).path if "://" in path else path)


def segments_to_events(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Map predict_video.py timeline segments to the backend's EmotionEventIn payloads. A segment
    with a NaN/infinite probability is left out: the server refuses it, and with it its whole batch."""
    return [
        {
            "start_s": seg["start"],
            "end_s": seg["end"],
            "state": "emotion",
            "emotion": seg["emotion"],  # the server takes the confidence from probs[emotion]
            "probs": seg["probs"],
        }
        for seg in segments
        if all(math.isfinite(p) for p in seg["probs"].values())
    ]


# What to do after each kind of failure, by HTTP status.
_HINTS = {
    401: "check the email and password ($MTKD_API_EMAIL / $MTKD_API_PASSWORD)",
    403: "only an active agent account can record sessions",
    429: "too many failed sign-ins; wait and try again",
}


def _field_prefix(loc: Any) -> str:
    """ "speech_s: " for a 422 about one field (its loc ends with the field name), else ""."""
    field = loc[-1] if isinstance(loc, list) and loc else None
    return f"{field}: " if isinstance(field, str) and field != "body" else ""


def _post_with_retry(step: str, url: str, payload: dict[str, Any], token: str) -> dict[str, Any]:
    """_post_json, tried up to ATTEMPTS times while the server is unreachable or failing (5xx).
    Only for requests the server makes safe to repeat: it skips windows it already has, a repeated
    client_key returns the session it already created, and completing twice changes nothing."""
    attempt = 1
    while True:
        try:
            return _post_json(step, url, payload, token)
        except SyncFailed as exc:
            if not exc.retryable or attempt >= ATTEMPTS:
                raise
            delay = RETRY_DELAY_S * attempt  # 2 s, then 4 s
            print(f"[sync] {exc}; retrying in {delay:.0f} s (attempt {attempt + 1} of {ATTEMPTS})")
            time.sleep(delay)
            attempt += 1


def _post_json(step: str, url: str, payload: dict[str, Any], token: str | None = None) -> dict[str, Any]:
    """POST JSON and return the JSON object answered. Raises SyncFailed naming `step` on any failure."""
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=json.dumps(payload, allow_nan=False).encode("utf-8"), headers=headers, method="POST")
    try:
        with _urlopen(req, timeout=TIMEOUT_S) as resp:
            raw = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            body = json.loads(exc.read().decode("utf-8", errors="replace") or "{}")
            detail = body.get("detail", "") if isinstance(body, dict) else ""
            if isinstance(detail, list):  # a 422: one {"loc": [...], "msg": ...} per problem
                detail = "; ".join(_field_prefix(item.get("loc")) + str(item.get("msg", item))
                                   for item in detail if isinstance(item, dict))
        except (ValueError, OSError):
            pass
        hint = _HINTS.get(exc.code)
        if exc.code == 401 and step != "sign-in":  # the sign-in worked, so the token died since
            hint = "the sign-in expired or was revoked during the analysis (e.g. Sign out everywhere); run again to sync"
        if 300 <= exc.code < 400:
            hint = f"the server redirected to {exc.headers.get('Location')}; use that address as --sync-url if you trust it"
        raise SyncFailed(f"{step} failed: HTTP {exc.code}"
                         + (f" ({detail})" if detail else "") + (f"; {hint}" if hint else ""),
                         retryable=exc.code >= 500, status=exc.code) from exc
    except (urllib.error.URLError, http.client.HTTPException, OSError) as exc:  # incl. timeouts
        reason = getattr(exc, "reason", exc)
        raise SyncFailed(f"{step} failed: cannot reach {url} ({reason}); is the backend running?",
                         retryable=True) from exc
    try:
        parsed = json.loads(raw) if raw.strip() else {}
    except ValueError as exc:
        raise SyncFailed(f"{step} failed: the server did not answer JSON") from exc
    if not isinstance(parsed, dict):
        raise SyncFailed(f"{step} failed: unexpected answer from the server")
    return parsed


def _format_alert(alert: dict[str, Any]) -> str:
    """One printed line per alert, e.g. "[alert] anger (87%) at 0:12-0:18"."""
    def clock(seconds: Any) -> str:
        if not isinstance(seconds, (int, float)):
            return str(seconds)
        minutes, secs = divmod(round(seconds), 60)
        return f"{minutes}:{secs:02d}"

    confidence = alert.get("confidence")
    conf_str = f"{confidence:.0%}" if isinstance(confidence, (int, float)) else str(confidence)
    return (f"[alert] {alert.get('emotion', 'unknown')} ({conf_str}) at "
            f"{clock(alert.get('window_start_s'))}-{clock(alert.get('window_end_s'))}")


def sign_in(config: SyncConfig) -> str:
    """The access token for this account. Raises SyncFailed (wrong password, server down, not an
    agent account, ...)."""
    answer = _post_json("sign-in", f"{config.sync_url}/api/auth/login",
                        {"email": config.email, "password": config.password})
    token = answer.get("access_token")
    if not token:
        raise SyncFailed("sign-in failed: the server sent no access token")
    role = (answer.get("user") or {}).get("role")
    if role != "agent":  # the server lets only agents create sessions
        raise SyncFailed(f"{config.email} is a {role or 'non-agent'} account; only agent accounts can record sessions")
    return token


def sync_result_to_api(result: dict[str, Any], config: SyncConfig, token: str) -> bool:
    """Create a session, upload the timeline in batches, and complete the session.

    Failures warn and return False. KeyboardInterrupt propagates so predict_video.py can
    still write local outputs. With a known session ID, completion is best effort even after
    upload failure or interruption. The recording agent or an admin can end a stranded call.
    """
    base = config.sync_url
    if (result.get("duration_s") or 0) > MAX_SYNC_SECONDS:
        print(f"[sync] warning: not synced: the server takes files up to {MAX_SYNC_SECONDS // 3600} h")
        return False

    def post(step: str, url: str, payload: dict[str, Any]) -> dict[str, Any]:
        """_post_with_retry; after a 401 (the token died during the analysis, e.g. the server
        restarted), sign in again once with the password still in memory and resend."""
        nonlocal token
        try:
            return _post_with_retry(step, url, payload, token)
        except SyncFailed as exc:
            if exc.status != 401:
                raise
            token = sign_in(config)
            return _post_with_retry(step, url, payload, token)

    def complete_after_ctrl_c(session_id: str) -> None:
        """Ctrl-C: one quick attempt (no retries) to end the session, so it does not stay "active"
        and unreviewable on the server. The caller then re-raises the KeyboardInterrupt."""
        try:
            _post_json("complete session", f"{base}/api/sessions/{session_id}/complete", {}, token)
            print(f"[sync] interrupted: session {session_id} was completed with the windows sent so far")
        except Exception:
            print(f"[sync] interrupted: session {session_id} may stay active until you or an admin end it")

    print(f"[sync] sending the timeline to {base} ...")
    try:
        session_id = post("create session", f"{base}/api/sessions",
                          {"source": "cli", "title": config.title, "language": config.language,
                           "client_key": f"cli:{uuid.uuid4()}"}).get("id")  # one key per run: retries reuse it
        if not session_id:
            raise SyncFailed("create session failed: the server sent no session id")
    except Exception as exc:  # SyncFailed, or anything unexpected: never fail a finished analysis
        print(f"[sync] warning: {exc}")
        if not (isinstance(exc, SyncFailed) and 400 <= exc.status < 500):  # a 4xx: nothing was created
            print("[sync] Session creation could not be confirmed. "
                  "Check Call Sessions before retrying to avoid a duplicate.")
        return False
    except KeyboardInterrupt:
        # Ctrl-C while creating: the server may already have made the session, but this run never
        # learnt its id (a rare case: creating takes milliseconds). Say so and stop.
        print("[sync] interrupted: a session may stay active on the server until you or an admin end it")
        raise

    segments = result.get("segments", [])
    events = segments_to_events(segments)
    if len(events) < len(segments):
        print(f"[sync] warning: {len(segments) - len(events)} segment(s) with an invalid (NaN) probability "
              "are not sent")
    triggered_alerts: list[dict[str, Any]] = []
    upload_error: Exception | None = None
    try:
        for start in range(0, len(events), MAX_EVENTS_PER_BATCH):
            batch = {"events": events[start:start + MAX_EVENTS_PER_BATCH]}
            answer = post("upload windows", f"{base}/api/sessions/{session_id}/events", batch)
            triggered_alerts.extend(a for a in answer.get("triggered_alerts") or [] if isinstance(a, dict))
    except Exception as exc:
        upload_error = exc
    except KeyboardInterrupt:
        complete_after_ctrl_c(session_id)
        raise

    try:
        post("complete session", f"{base}/api/sessions/{session_id}/complete",  # idempotent on the server
             {"duration_s": result.get("duration_s"), "speech_s": result.get("speech_s")})
    except Exception as exc:
        print(f"[sync] warning: {exc} (session {session_id} may stay active until you or an admin end it)")
        return False
    except KeyboardInterrupt:  # e.g. during a retry wait: still one quick attempt to end it
        complete_after_ctrl_c(session_id)
        raise
    if upload_error is not None:
        print(f"[sync] warning: {upload_error} (session {session_id} was completed with the windows sent so far; "
              "running the command again would add a second session for this file)")
        return False

    print(f"[sync] session {session_id} synced ({len(events)} segments); "
          "open Call Sessions in the dashboard to see it")
    for alert in triggered_alerts:
        print(_format_alert(alert))
    return True
