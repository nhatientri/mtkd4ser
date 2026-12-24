"""QA Reviews, Analytics Overview, and CSV Export endpoints."""

from collections import defaultdict
import csv
import io
import re
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analysis import LABELS
from app.auth import get_current_user, require_supervisor
from app.config import settings
from app.database import get_db
from app.models import Alert, CallSession, QAReview, User
from app.schemas import AgentStat, AnalyticsOverviewOut, DailyTrendPoint, QAReviewCreate, QAReviewOut
from app.serializers import latest_review, review_out, session_query

router = APIRouter(tags=["qa-analytics"])


@router.post("/api/sessions/{session_id}/reviews", response_model=QAReviewOut, status_code=status.HTTP_201_CREATED)
def create_qa_review(
    session_id: str,
    body: QAReviewCreate,
    db: Session = Depends(get_db),
    reviewer: User = Depends(require_supervisor),
):
    """Review a completed session. An "escalated" review flags the session; flags are never
    cleared automatically, so a later review does not hide an earlier escalation."""
    sess = db.get(CallSession, session_id)
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    if sess.status != "completed":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only completed sessions can be reviewed")
    if sess.agent_id == reviewer.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot review your own session")

    review = QAReview(
        session_id=sess.id,
        reviewer=reviewer,  # sets reviewer_id, and review_out reads the name
        score=body.score,
        status=body.status,
        notes=body.notes,
    )
    if body.status == "escalated":
        sess.flagged = True
    db.add(review)
    db.commit()
    db.refresh(review)
    return review_out(review)


def _mean(values: list[float], digits: int = 4) -> float | None:
    return round(sum(values) / len(values), digits) if values else None


def _latest_scores(sessions: list[CallSession]) -> list[float]:
    return [float(review.score) for s in sessions if (review := latest_review(s))]


def _with_speech(sessions: list[CallSession]) -> list[CallSession]:
    """Sessions with analysed speech: one without has all-zero shares, which would skew averages."""
    return [s for s in sessions if s.overall_emotion is not None]


@router.get("/api/analytics/overview", response_model=AnalyticsOverviewOut)
def analytics_overview(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Dashboard numbers. Agents see only their own sessions. Emotion averages only use sessions
    with analysed speech (`_with_speech`). Days are calendar days in `settings.report_timezone`."""
    stmt = session_query()
    if user.role == "agent":
        stmt = stmt.where(CallSession.agent_id == user.id)
    sessions = db.scalars(stmt).all()

    alert_stmt = select(func.count()).select_from(Alert).where(Alert.acknowledged.is_(False))
    if user.role == "agent":
        alert_stmt = alert_stmt.where(Alert.agent_id == user.id)
    unack_alerts = int(db.scalar(alert_stmt) or 0)

    with_speech = _with_speech(sessions)
    scores = _latest_scores(sessions)
    emo_dist = {
        label: _mean([getattr(s, f"{label}_share") for s in with_speech]) or 0.0 for label in LABELS
    }

    tz = ZoneInfo(settings.report_timezone)
    by_lang: dict[str, int] = defaultdict(int)
    daily_buckets: dict[str, list[CallSession]] = defaultdict(list)
    agent_buckets: dict[str, list[CallSession]] = defaultdict(list)
    for s in sessions:
        by_lang[s.language] += 1
        daily_buckets[s.started_at.astimezone(tz).strftime("%Y-%m-%d")].append(s)
        agent_buckets[s.agent_id].append(s)

    daily_trend = []
    for day, items in sorted(daily_buckets.items()):
        speech = _with_speech(items)  # both averages are over the same sessions
        daily_trend.append(DailyTrendPoint(
            date=day,
            sessions=len(items),
            flagged=sum(1 for i in items if i.flagged),
            avg_anger_share=_mean([i.anger_share for i in speech]),
            avg_happiness_share=_mean([i.happiness_share for i in speech]),
        ))

    agent_stats = [
        AgentStat(
            agent_id=aid,
            agent_name=items[0].agent.full_name if items[0].agent else aid,
            sessions=len(items),
            flagged=sum(1 for i in items if i.flagged),
            avg_anger_share=_mean([i.anger_share for i in _with_speech(items)]),
            avg_qa_score=_mean(_latest_scores(items), digits=2),
        )
        for aid, items in agent_buckets.items()
    ]
    agent_stats.sort(key=lambda a: a.sessions, reverse=True)

    return AnalyticsOverviewOut(
        total_sessions=len(sessions),
        active_sessions=sum(1 for s in sessions if s.status == "active"),
        flagged_sessions=sum(1 for s in sessions if s.flagged),
        unacknowledged_alerts=unack_alerts,
        avg_qa_score=_mean(scores, digits=2),
        emotion_distribution=emo_dist,
        by_language=dict(by_lang),
        daily_trend=daily_trend,
        agent_stats=agent_stats,
        report_timezone=settings.report_timezone,
    )


# Spaces do not make a formula character harmless, here or after a delimiter below.
_FORMULA_AT_START = re.compile(r"[\t\r]|[^\S\t\r\n]*[=+\-@]")


# A formula character that would start a cell in a reader that splits on ";" (decimal-comma locales
# such as fr/vi), tab or a line break. Quoting does not help there: quotes only protect a field when
# they follow the delimiter that reader uses.
_FORMULA_AFTER_DELIMITER = re.compile(r"""([;\t\r\n](?:"|[^\S\t\r\n])*)(?=[=+\-@])""")


def csv_safe(value: object) -> object:
    """Stop spreadsheet apps from running cell text as a formula (CSV/formula injection).

    Titles and notes are typed by users; a title such as `=HYPERLINK(...)` or `x;=HYPERLINK(...)`
    would otherwise run when a supervisor opens the export in Excel or Sheets. Only strings are
    touched, so numbers keep their sign.
    """
    if not isinstance(value, str):
        return value
    if _FORMULA_AT_START.match(value):
        value = "'" + value
    return _FORMULA_AFTER_DELIMITER.sub(r"\1'", value)


@router.get("/api/analytics/export.csv")
def export_sessions_csv(
    db: Session = Depends(get_db),
    _: User = Depends(require_supervisor),
):
    sessions = db.scalars(session_query().order_by(CallSession.started_at.desc())).all()

    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
    writer.writerow(
        [
            "session_id", "title", "agent", "source", "language", "status", "started_at_utc", "duration_s",
            "speech_s", "overall_emotion", "anger_share", "happiness_share", "neutral_share",
            "sadness_share", "flagged", "qa_score", "qa_status", "qa_notes",
        ]
    )
    for s in sessions:
        rev = latest_review(s)
        analysed = s.overall_emotion is not None  # else the shares are unknown, not 0 (the dashboard shows "—")
        row = [
            s.id,
            s.title,
            s.agent.full_name if s.agent else s.agent_id,
            s.source,
            s.language,
            s.status,
            s.started_at.isoformat(),
            round(s.duration_s, 2),
            round(s.speech_s, 2),
            s.overall_emotion or "",
            round(s.anger_share, 4) if analysed else "",
            round(s.happiness_share, 4) if analysed else "",
            round(s.neutral_share, 4) if analysed else "",
            round(s.sadness_share, 4) if analysed else "",
            s.flagged,
            rev.score if rev else "",
            rev.status if rev else "",
            rev.notes if rev else "",
        ]
        writer.writerow([csv_safe(v) for v in row])

    return Response(
        "\ufeff" + buf.getvalue(),  # BOM: Excel then reads UTF-8 (Vietnamese/French names)
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="mtkd4ser_qa_report.csv"'},
    )
