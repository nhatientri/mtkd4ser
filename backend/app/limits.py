"""Request body size limit (plain ASGI middleware, so it also covers chunked bodies) and the
login throttle."""

from collections import deque
import math
import threading
import time
from typing import Callable

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# A full 2000-window batch is well under 1 MB of JSON.
MAX_BODY_BYTES = 2 * 1024 * 1024


class _TooLarge(HTTPException):
    """An HTTPException, because FastAPI's body parser turns any other error into a 400; this one
    passes through and is rendered as a 413."""

    def __init__(self) -> None:
        super().__init__(status_code=413, detail="Request body too large")


class BodySizeLimitMiddleware:
    """Answer 413 before a large body is read into memory and parsed.

    FastAPI parses the JSON body before running auth dependencies, so without this an anonymous
    client could make the server buffer and parse arbitrarily large bodies.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        declared = dict(scope.get("headers") or []).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            await self._reject(send)
            return

        received = 0
        response_started = False

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > MAX_BODY_BYTES:
                    raise _TooLarge
            return message

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except _TooLarge:
            if not response_started:
                await self._reject(send)

    @staticmethod
    async def _reject(send: Send) -> None:
        body = b'{"detail":"Request body too large"}'
        await send({"type": "http.response.start", "status": 413,
                    "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
        await send({"type": "http.response.body", "body": body})


class LoginThrottle:
    """Refuse password checks after too many recent failures.

    Without it, anyone who can reach the API can guess passwords without limit, and every guess
    costs ~0.1 s of PBKDF2 CPU in the shared worker pool. Two limits, each over a sliding window:
    - per (account, client address): stops guessing from one machine without letting a stranger
      lock a real user out from another one;
    - per client address: stops one machine from trying many accounts.
    There is deliberately no per-account limit from anywhere: it would let anyone lock any user
    (including the only admin) out by sending wrong passwords from a few addresses.

    `begin()` counts the attempt as a failure before the password is hashed, under a lock, so
    parallel requests cannot all slip in before the first failure is recorded; `succeeded()` takes
    it back. In-memory and per process, like the WebSocket manager (app/ws.py): run one worker, or
    move this to Redis before scaling out.
    """

    def __init__(self, max_per_pair: int = 5, max_per_client: int = 20,
                 window_s: float = 15 * 60, clock: Callable[[], float] = time.monotonic) -> None:
        self.max_per_pair = max_per_pair
        self.max_per_client = max_per_client
        self.window_s = window_s
        self.clock = clock
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()  # login runs in FastAPI's thread pool

    def _keys(self, account: str, client: str) -> list[tuple[str, int]]:
        return [(f"pair:{account}|{client}", self.max_per_pair), (f"client:{client}", self.max_per_client)]

    def _recent(self, key: str) -> deque[float]:
        """The failure times of `key` inside the window (older ones are dropped)."""
        times = self._failures.get(key, deque())
        cutoff = self.clock() - self.window_s
        while times and times[0] <= cutoff:
            times.popleft()
        if not times:
            self._failures.pop(key, None)
        return times

    def begin(self, account: str, client: str) -> int:
        """Seconds to wait before trying again (the attempt is refused), or 0: go ahead, and the
        attempt is counted as a failure until `succeeded()` is called."""
        with self._lock:
            now = self.clock()
            waits = []
            for key, limit in self._keys(account, client):
                times = self._recent(key)
                if len(times) >= limit:
                    waits.append(times[-limit] + self.window_s - now)
            if waits:
                return max(1, math.ceil(max(waits)))
            if len(self._failures) > 10_000:  # bound memory when many accounts/addresses are tried
                for key in list(self._failures):
                    self._recent(key)
            for key, _ in self._keys(account, client):
                self._failures.setdefault(key, deque()).append(now)
            return 0

    def succeeded(self, account: str, client: str) -> None:
        """The password was right: forget this pair's failures and take back the attempt's count."""
        with self._lock:
            self._failures.pop(f"pair:{account}|{client}", None)
            times = self._failures.get(f"client:{client}")
            if times:
                times.pop()

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()


login_throttle = LoginThrottle()
