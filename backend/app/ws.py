"""WebSocket connection manager for real-time supervisor alerts."""

import asyncio

from fastapi import HTTPException, WebSocket
from fastapi.concurrency import run_in_threadpool

from app.auth import SUPERVISOR_ROLES, user_from_token
from app.database import SessionLocal

SEND_TIMEOUT_S = 5.0
WS_POLICY_VIOLATION = 1008
WS_INTERNAL_ERROR = 1011
WS_TRY_AGAIN_LATER = 1013


def supervisor_tokens_valid(tokens: list[str]) -> list[bool]:
    """For each token: does it still belong to an active QA or admin user?

    Checked in the database, not trusted from the token, so an expired or revoked token (logout,
    password or role change, deactivation) or a demoted user is refused.
    """
    with SessionLocal() as db:
        valid = []
        for token in tokens:
            try:
                valid.append(user_from_token(db, token).role in SUPERVISOR_ROLES)
            except HTTPException:
                valid.append(False)
        return valid


class AlertConnectionManager:
    """Keeps the open, authenticated supervisor sockets of this process, with the token each one
    signed in with.

    In-memory, so it only reaches sockets on the same worker: run the API with one worker, or
    replace this with PostgreSQL LISTEN/NOTIFY or Redis pub/sub before scaling out.
    """

    def __init__(self) -> None:
        self._connections: dict[WebSocket, str] = {}

    def register(self, websocket: WebSocket, token: str) -> None:
        self._connections[websocket] = token

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.pop(websocket, None)

    async def _send(self, websocket: WebSocket, message: dict) -> bool:
        try:
            await asyncio.wait_for(websocket.send_json(message), timeout=SEND_TIMEOUT_S)
            return True
        except Exception:  # closed, broken or stalled socket: drop it
            return False

    async def broadcast(self, message: dict) -> None:
        targets = list(self._connections.items())
        if not targets:
            return
        # Authorised at connect time is not enough: a socket stays open for hours, so re-check every
        # token before each alert and close the sockets whose user may no longer see alerts.
        allowed = await run_in_threadpool(supervisor_tokens_valid, [token for _, token in targets])
        for (ws, _), ok in zip(targets, allowed):
            if not ok:
                self.disconnect(ws)
                await close_quietly(ws, WS_POLICY_VIOLATION)
        receivers = [ws for (ws, _), ok in zip(targets, allowed) if ok]
        # Send to everyone concurrently, so one slow supervisor cannot delay the others.
        results = await asyncio.gather(*(self._send(ws, message) for ws in receivers))
        for ws, sent in zip(receivers, results):
            if not sent:
                self.disconnect(ws)
                await close_quietly(ws, WS_INTERNAL_ERROR)


async def close_quietly(websocket: WebSocket, code: int) -> None:
    """Close a socket, ignoring a client that already went away. Closing a dropped socket lets its
    client notice (and reconnect, or sign in again after 1008) instead of waiting for nothing."""
    try:
        await asyncio.wait_for(websocket.close(code=code), timeout=1.0)
    except Exception:
        pass


alert_ws_manager = AlertConnectionManager()
