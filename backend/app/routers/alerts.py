"""Alert listing, acknowledgement, rule configuration, and WebSocket stream."""

import asyncio
from collections import Counter
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, WebSocket, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_admin, require_supervisor
from app.config import settings
from app.database import get_db
from app.models import Alert, AlertRule, User
from app.schemas import PAGE_LIMIT_DEFAULT, PAGE_LIMIT_MAX, AlertOut, AlertRuleOut, AlertRuleUpdate
from app.serializers import alert_out, alert_query
from app.ws import WS_POLICY_VIOLATION, WS_TRY_AGAIN_LATER, alert_ws_manager, close_quietly, supervisor_tokens_valid

router = APIRouter(tags=["alerts"])

WS_AUTH_TIMEOUT_S = 5.0
# Sockets that connected but have not authenticated yet, counted per client address. Capped per
# client, so one machine cannot take every slot and lock supervisors out, and in total, so many
# clients cannot pile up thousands of open sockets (each held for up to WS_AUTH_TIMEOUT_S).
# One event loop runs every WebSocket handler, so a plain Counter is safe.
MAX_PENDING_WS_AUTH = 100
MAX_PENDING_WS_AUTH_PER_CLIENT = 5
_pending_ws_auth: Counter[str] = Counter()


@router.get("/api/alerts", response_model=list[AlertOut])
def list_alerts(
    acknowledged: bool | None = Query(default=None),
    limit: int = Query(default=PAGE_LIMIT_DEFAULT, ge=1, le=PAGE_LIMIT_MAX),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Newest first, one page at a time (`limit`, `offset`); the id breaks ties between equal timestamps."""
    stmt = alert_query().order_by(Alert.created_at.desc(), Alert.window_start_s.desc(), Alert.id.desc())
    if user.role == "agent":
        stmt = stmt.where(Alert.agent_id == user.id)
    if acknowledged is not None:
        stmt = stmt.where(Alert.acknowledged.is_(acknowledged))
    return [alert_out(a) for a in db.scalars(stmt.limit(limit).offset(offset)).all()]


@router.patch("/api/alerts/{alert_id}/ack", response_model=AlertOut)
def acknowledge_alert(
    alert_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_supervisor),
):
    """Idempotent: acknowledging an acknowledged alert keeps who acknowledged it first, and when."""
    alert = db.scalar(
        alert_query()
        .where(Alert.id == alert_id)
        .with_for_update(of=Alert)  # concurrent acks wait, then see the first one's result
    )
    if not alert:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")
    if alert.agent_id == user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot acknowledge your own alert")
    if not alert.acknowledged:
        alert.acknowledged = True
        alert.acknowledger = user  # sets acknowledged_by too, and alert_out can read the name
        alert.acknowledged_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(alert)
        # Other supervisors drop it from their open-alert lists (sent after the response).
        background_tasks.add_task(alert_ws_manager.broadcast, {"type": "ack", "data": {"id": alert.id}})
    out = alert_out(alert)
    db.close()  # as in ingest_events: a slow broadcast must not hold the connection
    return out


@router.get("/api/alert-rules", response_model=list[AlertRuleOut])
def list_alert_rules(
    db: Session = Depends(get_db),
    _: User = Depends(require_supervisor),
):
    rules = db.scalars(select(AlertRule).order_by(AlertRule.name.asc())).all()
    return [AlertRuleOut.model_validate(r) for r in rules]


@router.patch("/api/alert-rules/{rule_id}", response_model=AlertRuleOut)
def update_alert_rule(
    rule_id: str,
    body: AlertRuleUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    rule = db.get(AlertRule, rule_id)
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert rule not found")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(rule, field, value)
    rule.updated_by = admin.id
    db.commit()
    db.refresh(rule)
    return AlertRuleOut.model_validate(rule)


@router.websocket("/ws/alerts")
async def alerts_websocket(websocket: WebSocket):
    """Live alert stream for QA supervisors and admins.

    Protocol: connect, then send `{"type": "auth", "token": "<access token>"}` within 5 s. The server
    answers `{"type": "ready"}` and then pushes `{"type": "alert", "data": <AlertOut>}` for each new
    alert and `{"type": "ack", "data": {"id": ...}}` when one is acknowledged.
    The token goes in a message rather than the URL so it never lands in access logs.
    """
    # CORS does not cover WebSockets: without this, any web page open on a supervisor's machine could
    # hold that address's unauthenticated slots. Clients that are not browsers send no Origin.
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in settings.cors_origin_list:
        await websocket.close(code=WS_POLICY_VIOLATION)
        return
    client = websocket.client.host if websocket.client else "unknown"
    if (_pending_ws_auth[client] >= MAX_PENDING_WS_AUTH_PER_CLIENT
            or _pending_ws_auth.total() >= MAX_PENDING_WS_AUTH):
        await websocket.close(code=WS_TRY_AGAIN_LATER)  # refused before the handshake completes
        return
    _pending_ws_auth[client] += 1
    try:
        await websocket.accept()
        message = await asyncio.wait_for(websocket.receive_json(), timeout=WS_AUTH_TIMEOUT_S)
        token = message.get("token") if isinstance(message, dict) and message.get("type") == "auth" else None
    except Exception:  # timeout, invalid JSON, binary frame or early disconnect
        token = None
    finally:
        _pending_ws_auth[client] -= 1
        if _pending_ws_auth[client] <= 0:
            del _pending_ws_auth[client]  # forget addresses with nothing pending
    valid = isinstance(token, str) and bool(token) and (await run_in_threadpool(supervisor_tokens_valid, [token]))[0]
    if not valid:
        await close_quietly(websocket, WS_POLICY_VIOLATION)
        return

    try:
        await websocket.send_json({"type": "ready"})
        alert_ws_manager.register(websocket, token)  # after "ready", so no alert can arrive before it
        while True:
            # Messages from the client are ignored; we only wait for the socket to close.
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
    except Exception:
        pass
    finally:
        alert_ws_manager.disconnect(websocket)
