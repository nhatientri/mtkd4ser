"""Session lifecycle, emotion event ingestion, and optional transcript endpoints."""

from collections.abc import Sequence
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.analysis import align_transcript_turns, evaluate_alert_rules, recompute_session_metrics
from app.auth import get_current_user, require_roles
from app.database import get_db
from app.models import Alert, CallSession, EmotionEvent, QAReview, TranscriptTurn, User
from app.schemas import (
    EmotionEventIn,
    EmotionEventOut,
    EmotionLabel,
    EventsBatchIn,
    EventsIngestOut,
    PAGE_LIMIT_DEFAULT,
    PAGE_LIMIT_MAX,
    LanguageCode,
    SessionCompleteIn,
    SessionCreate,
    SessionDetailOut,
    SessionSource,
    SessionSummaryOut,
    SpeakerRole,
    TranscriptBatchIn,
    TranscriptIngestOut,
    TranscriptListOut,
    TranscriptTurnIn,
    TranscriptTurnOut,
)
from app.serializers import (
    alert_out,
    alert_query,
    event_counts,
    review_out,
    session_query,
    session_summary,
    transcript_counts,
)
from app.ws import alert_ws_manager

router = APIRouter(prefix="/api/sessions", tags=["sessions"])

# 24 h at the extension's 2 s stride. Each batch re-reads every window of its session, so an
# unbounded session would make every later batch (and the detail page) slower and larger.
MAX_WINDOWS_PER_SESSION = 43_200
MAX_TRANSCRIPTS_PER_SESSION = 5_000
SPEECH_ROUNDING_S = 0.015  # one 0.01 s rounding step, plus float noise


def _summary(db: Session, session_id: str) -> SessionSummaryOut:
    """Reload a session after a commit and summarise it with its stored window and transcript counts."""
    sess = db.scalar(session_query().where(CallSession.id == session_id))
    assert sess is not None
    return session_summary(
        sess,
        event_counts(db, [sess.id]).get(sess.id, 0),
        transcript_counts(db, [sess.id]).get(sess.id, 0),
    )


def _session_id_by_key(db: Session, user: User, client_key: str | None) -> str | None:
    if not client_key:
        return None
    return db.scalar(select(CallSession.id).where(CallSession.agent_id == user.id, CallSession.client_key == client_key))


def _ensure_session_access(sess: CallSession | None, user: User) -> CallSession:
    """Who may read a session: agents their own, QA and admins all. Each write rule is stated in
    its endpoint (ingest_events, complete_session)."""
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    if user.role == "agent" and sess.agent_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Agents can only view their own sessions")
    return sess


def _lock_session(db: Session, session_id: str) -> CallSession | None:
    """Load a session with a row lock (PostgreSQL), so concurrent batches for one session run one
    after another instead of overwriting each other's recomputed metrics. SQLite ignores the lock;
    it is only used by the (sequential) tests."""
    return db.scalar(select(CallSession).where(CallSession.id == session_id).with_for_update())


@router.post("", response_model=SessionSummaryOut, status_code=status.HTTP_201_CREATED)
def create_session(
    body: SessionCreate,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("agent")),
):
    """Agents record their own calls; QA and admins review them but do not create them.

    Safe to retry with a `client_key`: if this agent already has a session with that key (the
    answer to the first request was lost, or a second side panel asks for the same call), that
    session is returned with 200 instead of creating a duplicate.
    """
    existing = _session_id_by_key(db, user, body.client_key)
    if existing is None:
        sess = CallSession(agent_id=user.id, source=body.source, title=body.title,
                           language=body.language, status="active", client_key=body.client_key)
        db.add(sess)
        try:
            db.commit()
            return _summary(db, sess.id)
        except IntegrityError:  # a concurrent request with the same key committed first
            db.rollback()
            existing = _session_id_by_key(db, user, body.client_key)
            if existing is None:
                raise
    response.status_code = status.HTTP_200_OK
    return _summary(db, existing)


@router.get("", response_model=list[SessionSummaryOut])
def list_sessions(
    language: LanguageCode | None = Query(default=None),
    emotion: EmotionLabel | None = Query(default=None),
    source: SessionSource | None = Query(default=None),
    flagged: bool | None = Query(default=None),
    limit: int = Query(default=PAGE_LIMIT_DEFAULT, ge=1, le=PAGE_LIMIT_MAX),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Newest first, one page at a time (`limit`, `offset`); the id breaks ties between equal timestamps."""
    stmt = session_query().order_by(CallSession.started_at.desc(), CallSession.id.desc())
    if user.role == "agent":
        stmt = stmt.where(CallSession.agent_id == user.id)

    if language:
        stmt = stmt.where(CallSession.language == language)
    if emotion:
        stmt = stmt.where(CallSession.overall_emotion == emotion)
    if source:
        stmt = stmt.where(CallSession.source == source)
    if flagged is not None:
        stmt = stmt.where(CallSession.flagged.is_(flagged))

    sessions = db.scalars(stmt.limit(limit).offset(offset)).all()
    session_ids = [s.id for s in sessions]
    counts = event_counts(db, session_ids)
    t_counts = transcript_counts(db, session_ids)
    return [session_summary(s, counts.get(s.id, 0), t_counts.get(s.id, 0)) for s in sessions]


@router.get("/{session_id}", response_model=SessionDetailOut)
def get_session(
    session_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    sess = db.scalar(
        session_query()  # with its agent, like every session read
        .options(
            selectinload(CallSession.events),
            selectinload(CallSession.reviews).selectinload(QAReview.reviewer),
            selectinload(CallSession.alerts).selectinload(Alert.acknowledger),
        )
        .where(CallSession.id == session_id)
    )
    sess = _ensure_session_access(sess, user)

    t_count = transcript_counts(db, [sess.id]).get(sess.id, 0)
    summary = session_summary(sess, event_count=len(sess.events), transcript_count=t_count)
    return SessionDetailOut(
        **summary.model_dump(),
        events=[EmotionEventOut.model_validate(e) for e in sess.events],
        reviews=[review_out(r) for r in sess.reviews],
        alerts=[alert_out(a) for a in sess.alerts],
    )


def _build_new_events(
    session_id: str,
    existing: Sequence[EmotionEvent],
    items: Sequence[EmotionEventIn],
) -> tuple[list[EmotionEvent], int]:
    """Build ORM rows for windows not already stored on this session, counting duplicates."""
    seen = {(e.start_s, e.end_s) for e in existing}
    new_events: list[EmotionEvent] = []
    duplicates = 0
    for item in items:
        key = (item.start_s, item.end_s)
        if key in seen:
            duplicates += 1
            continue
        seen.add(key)
        probs = item.probs or {}
        new_events.append(
            EmotionEvent(
                session_id=session_id,
                start_s=item.start_s,
                end_s=item.end_s,
                state=item.state,
                emotion=item.emotion,
                confidence=item.confidence,
                prob_anger=probs.get("anger"),
                prob_happiness=probs.get("happiness"),
                prob_neutral=probs.get("neutral"),
                prob_sadness=probs.get("sadness"),
            )
        )
    return new_events, duplicates


def _earlier_alerts_for_batch(
    db: Session,
    session_id: str,
    items: Sequence[EmotionEventIn],
    triggered: Sequence[Alert],
) -> list[Alert]:
    """For a retried batch, find alerts raised earlier by windows in `items` (named by window_end_s)."""
    new_ids = {a.id for a in triggered}
    posted_ends = {item.end_s for item in items}
    return [
        a
        for a in db.scalars(
            alert_query().where(Alert.session_id == session_id, Alert.window_end_s.in_(posted_ends))
        )
        if a.id not in new_ids
    ]


@router.post("/{session_id}/events", response_model=EventsIngestOut)
def ingest_events(
    session_id: str,
    body: EventsBatchIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Store a batch of analysed windows, recompute the session's metrics and evaluate alert rules.

    Plain `def` on purpose: FastAPI runs it in a worker thread, so its (synchronous) database work
    never blocks the event loop that serves the WebSocket alerts. Windows already stored (same
    start_s and end_s) are skipped, so a client can safely retry a batch.
    """
    sess = _ensure_session_access(_lock_session(db, session_id), user)
    if user.role != "agent" or sess.agent_id != user.id:
        # Only the recording agent, not even an admin: windows and alerts would look like the
        # agent's own recording (and an agent later promoted no longer records calls).
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Only the agent who recorded this call can add windows to it")
    if sess.status != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Session is already completed")

    existing = list(db.scalars(select(EmotionEvent).where(EmotionEvent.session_id == sess.id)).all())
    new_events, duplicates = _build_new_events(sess.id, existing, body.events)
    if len(existing) + len(new_events) > MAX_WINDOWS_PER_SESSION:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A session holds at most {MAX_WINDOWS_PER_SESSION} windows",
        )
    db.add_all(new_events)
    db.flush()

    all_events = [*existing, *new_events]
    recompute_session_metrics(sess, all_events)
    triggered = evaluate_alert_rules(db, sess, all_events, new_events)
    db.commit()

    summary = _summary(db, session_id)
    alert_outs = [alert_out(a) for a in triggered]
    # A retried batch whose first answer was lost: also return the alerts its windows raised then,
    # so the client still shows them (they were broadcast to supervisors the first time). An alert
    # is raised by the window that completes its run, the one its window_end_s names; the run's
    # first window was usually in an earlier batch.
    earlier = _earlier_alerts_for_batch(db, session_id, body.events, triggered) if duplicates else []
    response = EventsIngestOut(
        ingested=len(new_events),
        duplicates_skipped=duplicates,
        session=summary,
        triggered_alerts=[*alert_outs, *(alert_out(a) for a in earlier)],
    )
    # Give the connection back to the pool now: background tasks run before the dependency's
    # cleanup, so a slow WebSocket broadcast would otherwise hold it.
    db.close()
    for out in alert_outs:
        # Sent after the response, on the event loop.
        background_tasks.add_task(alert_ws_manager.broadcast, {"type": "alert", "data": out.model_dump(mode="json")})
    return response


@router.post("/{session_id}/complete", response_model=SessionSummaryOut)
def complete_session(
    session_id: str,
    body: SessionCompleteIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """End a session. Idempotent: completing a completed session returns it unchanged.

    `duration_s` can only extend the duration (never below the last window's end); `speech_s`, if
    given, replaces the computed speech time and must not exceed the duration (beyond 0.01 s rounding).
    """
    sess = _ensure_session_access(_lock_session(db, session_id), user)
    # The recording agent ends their call; an admin may end any (e.g. one whose client died). QA
    # never writes, not even to a session they recorded before a promotion.
    if not (user.role == "admin" or (user.role == "agent" and sess.agent_id == user.id)):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify this session")
    if sess.status == "active":
        if body and body.duration_s is not None:
            sess.duration_s = max(sess.duration_s, body.duration_s)
        if body and body.speech_s is not None:
            # Clients round both times to 0.01 s, so an all-speech file may send speech_s one rounding
            # step above duration_s: accept that and clamp it; refuse anything larger.
            if body.speech_s > sess.duration_s + SPEECH_ROUNDING_S:
                # Same shape as every other 422 (a list of {loc, msg, type}).
                raise HTTPException(
                    status_code=422,
                    detail=[{"loc": ["body", "speech_s"], "msg": "speech_s cannot exceed the session duration",
                             "type": "value_error"}],
                )
            sess.speech_s = min(body.speech_s, sess.duration_s)
        sess.status = "completed"
        sess.ended_at = datetime.now(timezone.utc)
        db.commit()

    return _summary(db, session_id)


def _build_new_turns(
    session_id: str,
    existing_ids: set[str],
    items: Sequence[TranscriptTurnIn],
) -> tuple[list[TranscriptTurn], int]:
    """Build ORM rows for turns not already stored on this session, counting duplicates."""
    seen = set(existing_ids)
    new_turns: list[TranscriptTurn] = []
    duplicates = 0
    for item in items:
        if item.client_turn_id in seen:
            duplicates += 1
            continue
        seen.add(item.client_turn_id)
        new_turns.append(
            TranscriptTurn(
                session_id=session_id,
                client_turn_id=item.client_turn_id,
                speaker=item.speaker,
                locale=item.locale,
                text=item.text,
                start_ms=item.start_ms,
                end_ms=item.end_ms,
                is_final=item.is_final,
            )
        )
    return new_turns, duplicates


@router.post("/{session_id}/transcripts", response_model=TranscriptIngestOut)
def ingest_transcripts(
    session_id: str,
    body: TranscriptBatchIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Store a batch of on-device transcript turns for an active session.

    Idempotent on `client_turn_id` within the session. Does not alter emotion events,
    session metrics, or alert state.
    """
    sess = _ensure_session_access(_lock_session(db, session_id), user)
    if user.role != "agent" or sess.agent_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the agent who recorded this call can add transcripts to it",
        )
    if sess.status != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Session is already completed")

    existing_ids = set(
        db.scalars(select(TranscriptTurn.client_turn_id).where(TranscriptTurn.session_id == sess.id)).all()
    )
    new_turns, duplicates = _build_new_turns(sess.id, existing_ids, body.turns)
    total_after = len(existing_ids) + len(new_turns)
    if total_after > MAX_TRANSCRIPTS_PER_SESSION:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A session holds at most {MAX_TRANSCRIPTS_PER_SESSION} transcript turns",
        )
    if new_turns:
        db.add_all(new_turns)
        db.commit()
    return TranscriptIngestOut(
        ingested=len(new_turns),
        duplicates_skipped=duplicates,
        transcript_count=total_after,
    )


@router.get("/{session_id}/transcripts", response_model=TranscriptListOut)
def list_session_transcripts(
    session_id: str,
    speaker: SpeakerRole | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=PAGE_LIMIT_DEFAULT, ge=1, le=PAGE_LIMIT_MAX),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Return a session's transcript turns aligned at read time with speech emotion windows."""
    sess = _ensure_session_access(db.get(CallSession, session_id), user)
    turns = list(
        db.scalars(
            select(TranscriptTurn)
            .where(TranscriptTurn.session_id == sess.id)
            .order_by(TranscriptTurn.start_ms.asc(), TranscriptTurn.end_ms.asc(), TranscriptTurn.id.asc())
        ).all()
    )
    events = (
        list(
            db.scalars(
                select(EmotionEvent)
                .where(EmotionEvent.session_id == sess.id)
                .order_by(EmotionEvent.start_s.asc(), EmotionEvent.end_s.asc())
            ).all()
        )
        if turns
        else []
    )
    alignments = align_transcript_turns(turns, events)

    needle = q.strip().lower() if q is not None else ""
    paired = []
    for turn, aligned in zip(turns, alignments):
        if speaker is not None and turn.speaker != speaker:
            continue
        if needle and needle not in turn.text.lower():
            continue
        paired.append((turn, aligned))

    total = len(paired)
    page = paired[offset : offset + limit]
    out_turns = [
        TranscriptTurnOut(
            id=turn.id,
            client_turn_id=turn.client_turn_id,
            speaker=turn.speaker,
            locale=turn.locale,
            text=turn.text,
            start_ms=turn.start_ms,
            end_ms=turn.end_ms,
            is_final=turn.is_final,
            created_at=turn.created_at,
            **aligned,
        )
        for turn, aligned in page
    ]
    return TranscriptListOut(
        session_id=sess.id,
        total=total,
        limit=limit,
        offset=offset,
        turns=out_turns,
    )
