"""Relational data models for MTKD4SER Enterprise Platform."""

from datetime import datetime, timezone
import uuid

from sqlalchemy import Boolean, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base, UTCDateTime


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), index=True)  # agent | qa | admin
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Copied into every token; bumping it (password change, deactivation, role change) revokes them all.
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)


class CallSession(Base):
    __tablename__ = "sessions"
    # One session per client key and agent (NULL keys never clash): see create_session.
    __table_args__ = (UniqueConstraint("agent_id", "client_key", name="uq_session_client_key"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), index=True, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)  # chrome_extension | cli
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    language: Mapped[str] = mapped_column(String(16), index=True, nullable=False)  # en | fr | unknown
    status: Mapped[str] = mapped_column(String(32), index=True, nullable=False)  # active | completed

    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    duration_s: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    speech_s: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    overall_emotion: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    anger_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    happiness_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    neutral_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sadness_share: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    flagged: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    client_key: Mapped[str | None] = mapped_column(String(64), nullable=True)  # set by the client, per call

    agent: Mapped["User"] = relationship("User")
    events: Mapped[list["EmotionEvent"]] = relationship(
        "EmotionEvent",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="(EmotionEvent.end_s, EmotionEvent.start_s)",
    )
    reviews: Mapped[list["QAReview"]] = relationship(
        "QAReview", back_populates="session", cascade="all, delete-orphan", order_by="QAReview.created_at.desc()"
    )
    alerts: Mapped[list["Alert"]] = relationship(
        "Alert", back_populates="session", cascade="all, delete-orphan", order_by="(Alert.created_at.desc(), Alert.window_start_s.desc())"
    )
    transcript_turns: Mapped[list["TranscriptTurn"]] = relationship(
        "TranscriptTurn",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="(TranscriptTurn.start_ms, TranscriptTurn.end_ms, TranscriptTurn.id)",
    )


class EmotionEvent(Base):
    __tablename__ = "emotion_events"
    # One row per analysed window: a retried batch must not store the same window twice.
    __table_args__ = (UniqueConstraint("session_id", "start_s", "end_s", name="uq_event_window"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), index=True)
    start_s: Mapped[float] = mapped_column(Float, nullable=False)
    end_s: Mapped[float] = mapped_column(Float, nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False)  # emotion | uncertain | no-speech | skipped (model busy or failed)
    emotion: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    # Model probability of `emotion` for this window (see schemas.EmotionEventIn).
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Raw per-window probabilities (null for no-speech / skipped windows).
    prob_anger: Mapped[float | None] = mapped_column(Float, nullable=True)
    prob_happiness: Mapped[float | None] = mapped_column(Float, nullable=True)
    prob_neutral: Mapped[float | None] = mapped_column(Float, nullable=True)
    prob_sadness: Mapped[float | None] = mapped_column(Float, nullable=True)

    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    session: Mapped["CallSession"] = relationship("CallSession", back_populates="events")


class QAReview(Base):
    __tablename__ = "qa_reviews"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), index=True)
    reviewer_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..5
    status: Mapped[str] = mapped_column(String(32), nullable=False)  # reviewed | escalated
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    session: Mapped["CallSession"] = relationship("CallSession", back_populates="reviews")
    reviewer: Mapped["User"] = relationship("User")


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    emotion: Mapped[str] = mapped_column(String(32), nullable=False)
    min_confidence: Mapped[float] = mapped_column(Float, nullable=False)
    consecutive_windows: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow, nullable=False)


class Alert(Base):
    __tablename__ = "alerts"
    # One alert per rule per run of matching windows; a run is identified by its first window.
    __table_args__ = (UniqueConstraint("session_id", "rule_id", "window_start_s", name="uq_alert_run"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), index=True)
    rule_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("alert_rules.id"), nullable=True)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), index=True, nullable=False)
    emotion: Mapped[str] = mapped_column(String(32), nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    window_start_s: Mapped[float] = mapped_column(Float, nullable=False)
    window_end_s: Mapped[float] = mapped_column(Float, nullable=False)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    acknowledged_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id"), nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    session: Mapped["CallSession"] = relationship("CallSession", back_populates="alerts")
    acknowledger: Mapped["User | None"] = relationship("User", foreign_keys=[acknowledged_by])


class TranscriptTurn(Base):
    __tablename__ = "transcript_turns"
    # One row per client turn id in a session: retried batches never duplicate turns.
    __table_args__ = (UniqueConstraint("session_id", "client_turn_id", name="uq_transcript_client_turn"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), index=True, nullable=False)
    client_turn_id: Mapped[str] = mapped_column(String(64), nullable=False)
    speaker: Mapped[str] = mapped_column(String(16), nullable=False)  # customer | agent
    locale: Mapped[str] = mapped_column(String(32), nullable=False)  # BCP-47 e.g. en-US, fr-FR, vi-VN
    text: Mapped[str] = mapped_column(Text, nullable=False)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    is_final: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    session: Mapped["CallSession"] = relationship("CallSession", back_populates="transcript_turns")
