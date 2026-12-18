"""Build API response objects from ORM rows (one place, so every endpoint returns the same shape)."""

from collections.abc import Sequence

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, selectinload

from app.models import Alert, CallSession, EmotionEvent, QAReview, TranscriptTurn
from app.schemas import AlertOut, QAReviewOut, SessionSummaryOut


def session_query() -> Select[tuple[CallSession]]:
    """SELECT sessions with what `session_summary` reads (agent and reviews) loaded up front."""
    return select(CallSession).options(selectinload(CallSession.agent), selectinload(CallSession.reviews))


def alert_query() -> Select[tuple[Alert]]:
    """SELECT alerts with what `alert_out` reads (session, its agent, who acknowledged) loaded up front."""
    return select(Alert).options(
        selectinload(Alert.session).selectinload(CallSession.agent),
        selectinload(Alert.acknowledger),
    )


def latest_review(sess: CallSession) -> QAReview | None:
    """The newest review, or None. `CallSession.reviews` is ordered newest first (models.py)."""
    return sess.reviews[0] if sess.reviews else None


def event_counts(db: Session, session_ids: Sequence[str]) -> dict[str, int]:
    """Number of stored windows per session, in one query (without loading the windows)."""
    if not session_ids:
        return {}
    rows = db.execute(
        select(EmotionEvent.session_id, func.count())
        .where(EmotionEvent.session_id.in_(session_ids))
        .group_by(EmotionEvent.session_id)
    ).all()
    return {sid: int(n) for sid, n in rows}


def transcript_counts(db: Session, session_ids: Sequence[str]) -> dict[str, int]:
    """Number of stored transcript turns per session, in one query (without loading the turns)."""
    if not session_ids:
        return {}
    rows = db.execute(
        select(TranscriptTurn.session_id, func.count())
        .where(TranscriptTurn.session_id.in_(session_ids))
        .group_by(TranscriptTurn.session_id)
    ).all()
    return {sid: int(n) for sid, n in rows}


def session_summary(sess: CallSession, event_count: int, transcript_count: int = 0) -> SessionSummaryOut:
    """`sess.agent` and `sess.reviews` should be eager-loaded; reviews are newest first."""
    review = latest_review(sess)
    return SessionSummaryOut(
        id=sess.id,
        agent_id=sess.agent_id,
        agent_name=sess.agent.full_name if sess.agent else None,
        source=sess.source,
        title=sess.title,
        language=sess.language,
        status=sess.status,
        started_at=sess.started_at,
        ended_at=sess.ended_at,
        duration_s=sess.duration_s,
        speech_s=sess.speech_s,
        overall_emotion=sess.overall_emotion,
        anger_share=sess.anger_share,
        happiness_share=sess.happiness_share,
        neutral_share=sess.neutral_share,
        sadness_share=sess.sadness_share,
        flagged=sess.flagged,
        event_count=event_count,
        transcript_count=transcript_count,
        latest_review_score=review.score if review else None,
        latest_review_status=review.status if review else None,
    )


def alert_out(alert: Alert) -> AlertOut:
    """Reads `alert.session` (and its agent) and `alert.acknowledger`; queries should eager-load them."""
    sess = alert.session
    return AlertOut(
        id=alert.id,
        session_id=alert.session_id,
        rule_id=alert.rule_id,
        agent_id=alert.agent_id,
        agent_name=sess.agent.full_name if sess and sess.agent else None,
        session_title=sess.title if sess else None,
        emotion=alert.emotion,
        confidence=alert.confidence,
        window_start_s=alert.window_start_s,
        window_end_s=alert.window_end_s,
        acknowledged=alert.acknowledged,
        acknowledged_by=alert.acknowledged_by,
        acknowledged_by_name=alert.acknowledger.full_name if alert.acknowledger else None,
        acknowledged_at=alert.acknowledged_at,
        created_at=alert.created_at,
    )


def review_out(review: QAReview) -> QAReviewOut:
    """Reads `review.reviewer`; queries should eager-load it."""
    return QAReviewOut(
        id=review.id,
        session_id=review.session_id,
        reviewer_id=review.reviewer_id,
        reviewer_name=review.reviewer.full_name if review.reviewer else None,
        score=review.score,
        status=review.status,
        notes=review.notes,
        created_at=review.created_at,
    )
