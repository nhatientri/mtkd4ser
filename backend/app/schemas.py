"""Pydantic schemas for request validation and API responses."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator

# Session and alert lists come in pages: `limit` rows (default 100, at most 500) after `offset`.
PAGE_LIMIT_DEFAULT = 100
PAGE_LIMIT_MAX = 500

EmotionLabel = Literal["anger", "happiness", "neutral", "sadness"]
EventState = Literal["emotion", "uncertain", "no-speech", "skipped"]
UserRole = Literal["agent", "qa", "admin"]
SessionSource = Literal["chrome_extension", "cli"]
SessionStatus = Literal["active", "completed"]
LanguageCode = Literal["en", "fr", "unknown"]
SpeakerRole = Literal["customer", "agent"]
ReviewStatus = Literal["reviewed", "escalated"]

MAX_SESSION_SECONDS = 24 * 3600.0
MAX_TRANSCRIPT_MS = 24 * 3600 * 1000
Probability = Annotated[float, Field(ge=0.0, le=1.0)]
Seconds = Annotated[float, Field(ge=0.0, le=MAX_SESSION_SECONDS)]


class StrictInput(BaseModel):
    """Base for request bodies: reject NaN/Infinity (JSON parsers accept them), unknown fields, and
    NUL characters (PostgreSQL text columns refuse them, which would be a 500 instead of a 422)."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    @field_validator("*")
    @classmethod
    def _no_nul(cls, value: object) -> object:
        if isinstance(value, str) and "\x00" in value:
            raise ValueError("must not contain NUL characters")
        return value


# Trimmed before the length check, so a name of only spaces is refused.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


def _normalise_email(value: str) -> str:
    return value.strip().lower()


# --- Auth & Users ---

class LoginRequest(StrictInput):
    email: EmailStr
    # No length rule here: a short password is simply wrong (401), not a validation error.
    password: str = Field(max_length=256)

    _lower = field_validator("email")(_normalise_email)


class PasswordChange(StrictInput):
    current_password: str = Field(max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class UserCreate(StrictInput):
    email: EmailStr
    full_name: Name
    password: str = Field(min_length=8, max_length=256)
    role: UserRole = "agent"

    _lower = field_validator("email")(_normalise_email)


class UserUpdate(StrictInput):
    full_name: Name | None = None
    role: UserRole | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=8, max_length=256)  # admin reset of a forgotten one


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    full_name: str
    role: UserRole
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Sessions & Emotion Events ---

class EmotionEventIn(StrictInput):
    """One analysed window, as recorded by the Chrome extension's timeline (chrome-extension/timeline.js).

    Mapping from a timeline entry: start_s=start, end_s=end, state=state, emotion=label,
    probs=dict(zip(LABELS, raw)). `confidence` is the probability of `emotion` in this window; when
    omitted it is taken from probs[emotion]. Times are seconds since the session started.

    Per state:
    - "emotion": a speech window with a displayed label; `emotion` and `probs` required.
    - "uncertain": a speech window the extension abstained on; `probs` required, no `emotion`/`confidence`.
    - "no-speech" / "skipped" (model busy or failed): no `emotion`, `confidence` or `probs`.
    """

    start_s: Seconds
    end_s: Seconds
    state: EventState = "emotion"
    emotion: EmotionLabel | None = None
    confidence: Probability | None = None
    probs: dict[EmotionLabel, Probability] | None = None

    @model_validator(mode="after")
    def _check_consistency(self) -> "EmotionEventIn":
        if self.end_s <= self.start_s:
            raise ValueError("end_s must be greater than start_s")
        if self.probs is not None and len(self.probs) != 4:
            raise ValueError("probs must give a probability for each of the 4 emotions")
        if self.state in ("emotion", "uncertain") and self.probs is None:
            raise ValueError(f"state '{self.state}' requires probs")
        if self.state == "emotion":
            if self.emotion is None:
                raise ValueError("state 'emotion' requires an emotion")
            if self.confidence is None:
                self.confidence = self.probs[self.emotion]
        elif self.state == "uncertain":
            if self.emotion is not None or self.confidence is not None:
                raise ValueError("state 'uncertain' must not carry an emotion or confidence")
        elif self.emotion is not None or self.confidence is not None or self.probs is not None:
            raise ValueError(f"state '{self.state}' must not carry an emotion, confidence or probs")
        return self


class EmotionEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    start_s: float
    end_s: float
    state: EventState
    emotion: EmotionLabel | None
    confidence: float | None
    prob_anger: float | None
    prob_happiness: float | None
    prob_neutral: float | None
    prob_sadness: float | None
    created_at: datetime


class SessionCreate(StrictInput):
    source: SessionSource = "chrome_extension"
    title: Name = "Live Call Session"
    language: LanguageCode = "en"
    # Optional, one per call: sending the same key again returns the session it already created.
    client_key: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9:._-]+$")


class EventsBatchIn(StrictInput):
    events: list[EmotionEventIn] = Field(min_length=1, max_length=2000)


class SessionCompleteIn(StrictInput):
    duration_s: Seconds | None = None
    speech_s: Seconds | None = None


class QAReviewCreate(StrictInput):
    score: int = Field(ge=1, le=5)
    status: ReviewStatus = "reviewed"
    notes: str = Field(default="", max_length=4000)


class QAReviewOut(BaseModel):
    id: str
    session_id: str
    reviewer_id: str
    reviewer_name: str | None = None
    score: int
    status: ReviewStatus
    notes: str
    created_at: datetime


class AlertOut(BaseModel):
    id: str
    session_id: str
    rule_id: str | None
    agent_id: str
    agent_name: str | None = None
    session_title: str | None = None
    emotion: EmotionLabel
    confidence: float
    window_start_s: float
    window_end_s: float
    acknowledged: bool
    acknowledged_by: str | None
    acknowledged_by_name: str | None = None
    acknowledged_at: datetime | None
    created_at: datetime


class SessionSummaryOut(BaseModel):
    id: str
    agent_id: str
    agent_name: str | None = None
    source: SessionSource
    title: str
    language: LanguageCode
    status: SessionStatus
    started_at: datetime
    ended_at: datetime | None
    duration_s: float
    speech_s: float
    overall_emotion: EmotionLabel | None
    anger_share: float
    happiness_share: float
    neutral_share: float
    sadness_share: float
    flagged: bool
    event_count: int = 0
    transcript_count: int = 0
    latest_review_score: int | None = None
    latest_review_status: ReviewStatus | None = None


class SessionDetailOut(SessionSummaryOut):
    events: list[EmotionEventOut] = []
    reviews: list[QAReviewOut] = []
    alerts: list[AlertOut] = []


class EventsIngestOut(BaseModel):
    ingested: int
    duplicates_skipped: int = 0
    session: SessionSummaryOut
    triggered_alerts: list[AlertOut] = []


# --- Transcripts ---

class TranscriptTurnIn(StrictInput):
    """One on-device ASR utterance turn (customer tab audio or agent microphone)."""

    client_turn_id: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9:._-]+$")
    speaker: SpeakerRole
    locale: str = Field(min_length=2, max_length=32, pattern=r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")
    text: str = Field(min_length=1, max_length=4000)
    start_ms: int = Field(ge=0, le=MAX_TRANSCRIPT_MS)
    end_ms: int = Field(ge=0, le=MAX_TRANSCRIPT_MS)
    is_final: bool = True

    @field_validator("text")
    @classmethod
    def _non_blank_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("text cannot be blank")
        return stripped

    @model_validator(mode="after")
    def _check_times(self) -> "TranscriptTurnIn":
        if self.end_ms < self.start_ms:
            raise ValueError("end_ms must be greater than or equal to start_ms")
        return self


class TranscriptBatchIn(StrictInput):
    turns: list[TranscriptTurnIn] = Field(min_length=1, max_length=500)


class TranscriptIngestOut(BaseModel):
    ingested: int
    duplicates_skipped: int = 0
    transcript_count: int


class TranscriptTurnOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    client_turn_id: str
    speaker: SpeakerRole
    locale: str
    text: str
    start_ms: int
    end_ms: int
    is_final: bool
    created_at: datetime
    emotion: EmotionLabel | None = None
    emotion_confidence: float | None = None
    emotion_state: Literal["emotion", "uncertain"] | None = None
    emotion_note: Literal["agent_channel", "non_ser_locale", "no_speech_window"] | None = None


class TranscriptListOut(BaseModel):
    session_id: str
    total: int
    limit: int
    offset: int
    turns: list[TranscriptTurnOut]


# --- Alert Rules ---

class AlertRuleUpdate(StrictInput):
    """Partial update: omit a field to keep it. Rule changes apply to windows posted afterwards."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)] | None = None
    emotion: EmotionLabel | None = None
    min_confidence: Probability | None = None
    consecutive_windows: int | None = Field(default=None, ge=1, le=20)
    is_active: bool | None = None

    @model_validator(mode="after")
    def _no_nulls(self) -> "AlertRuleUpdate":
        nulls = [f for f in self.model_fields_set if getattr(self, f) is None]
        if nulls:
            raise ValueError(f"fields cannot be null: {', '.join(sorted(nulls))}")
        return self


class AlertRuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    emotion: EmotionLabel
    min_confidence: float
    consecutive_windows: int
    is_active: bool
    updated_at: datetime


# --- Analytics ---

class DailyTrendPoint(BaseModel):
    date: str
    sessions: int
    flagged: int
    avg_anger_share: float | None
    avg_happiness_share: float | None


class AgentStat(BaseModel):
    agent_id: str
    agent_name: str
    sessions: int
    flagged: int
    avg_anger_share: float | None
    avg_qa_score: float | None


class AnalyticsOverviewOut(BaseModel):
    total_sessions: int
    active_sessions: int
    flagged_sessions: int
    unacknowledged_alerts: int
    avg_qa_score: float | None
    emotion_distribution: dict[EmotionLabel, float]
    by_language: dict[str, int]
    daily_trend: list[DailyTrendPoint]
    agent_stats: list[AgentStat]
    report_timezone: str  # the zone daily_trend's days are counted in (REPORT_TIMEZONE)
