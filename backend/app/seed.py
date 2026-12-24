"""Startup defaults and the optional demo seed.

Every startup: the default alert rule, the bootstrap admin, and disabling demo accounts that still
have their public password. Only with SEED_DEMO_DATA=true: the demo accounts and calls (their
passwords are well known, so never on a server others can reach).
"""

from datetime import datetime, timedelta, timezone
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analysis import LABELS, evaluate_alert_rules, recompute_session_metrics
from app.auth import hash_password, verify_password
from app.models import AlertRule, CallSession, EmotionEvent, QAReview, User


logger = logging.getLogger(__name__)

DEFAULT_RULE = dict(name="Sustained Anger Escalation", emotion="anger", min_confidence=0.65, consecutive_windows=2)
# (email, full name, password, role). The passwords are public (README), hence SEED_DEMO_DATA.
DEMO_USERS = [
    ("admin@mtkd4ser.com", "System Admin", "admin123", "admin"),
    ("qa@mtkd4ser.com", "Minh Anh (QA Supervisor)", "qa123456", "qa"),
    ("agent@mtkd4ser.com", "Nguyen Hung (Agent EN/FR)", "agent123", "agent"),
    ("agent2@mtkd4ser.com", "Claire Dupont (Agent FR)", "agent123", "agent"),
]


def has_public_password(user: User) -> bool:
    """Whether this is a demo account that still has the password printed in the README."""
    return any(user.email == email and verify_password(password, user.password_hash)
               for email, _, password, _ in DEMO_USERS)


def disable_demo_accounts(db: Session) -> None:
    """Run at startup when SEED_DEMO_DATA is off: disable demo accounts that still have their public
    password, so a database seeded for a demo never stays open to `admin123`. An admin can re-enable
    one after changing its password (PATCH /api/auth/users/{id} checks that)."""
    emails = [email for email, *_ in DEMO_USERS]
    for user in db.scalars(select(User).where(User.email.in_(emails), User.is_active.is_(True))).all():
        if has_public_password(user):
            user.is_active = False
            user.token_version += 1
            logger.warning("Disabled demo account %s: it still has its public password", user.email)
    db.flush()


def ensure_defaults(db: Session, admin_email: str, admin_password: str) -> None:
    """Always run at startup: the default alert rule, and a first admin from ADMIN_EMAIL /
    ADMIN_PASSWORD when the database has no active admin. Idempotent."""
    if admin_email and admin_password:
        has_admin = db.scalar(select(User).where(User.role == "admin", User.is_active.is_(True)).limit(1))
        exists = db.scalar(select(User).where(User.email == admin_email))
        if not has_admin and not exists:
            db.add(User(email=admin_email, full_name="Administrator",
                        password_hash=hash_password(admin_password), role="admin"))
            db.flush()
        elif not has_admin:
            logger.warning("ADMIN_EMAIL %s ignored: that account exists but is disabled or not an admin, and there "
                           "is no active admin. Set ADMIN_EMAIL to an address no account uses.", admin_email)
        elif not exists:
            logger.warning("ADMIN_EMAIL %s ignored: the database already has an active admin", admin_email)
    if not db.scalar(select(AlertRule).limit(1)):
        db.add(AlertRule(**DEFAULT_RULE, is_active=True))
        db.flush()


def seed_demo_data(db: Session) -> None:
    """Demo accounts and three sample sessions (only with SEED_DEMO_DATA=true). Idempotent."""
    users_by_email: dict[str, User] = {}
    for email, name, pw, role in DEMO_USERS:
        user = db.scalar(select(User).where(User.email == email))
        if not user:
            user = User(email=email, full_name=name, password_hash=hash_password(pw), role=role)
            db.add(user)
            db.flush()
        elif not user.is_active and verify_password(pw, user.password_hash):
            user.is_active = True  # disabled by an earlier start with seeding off (disable_demo_accounts)
            db.flush()
        users_by_email[email] = user

    if db.scalar(select(CallSession).limit(1)):
        return

    now = datetime.now(timezone.utc)
    samples = [
        {
            "agent": users_by_email["agent@mtkd4ser.com"],
            "source": "chrome_extension",
            "title": "Billing Dispute #4821 (EN)",
            "language": "en",
            "offset_hours": 3,
            "windows": [
                (0.0, 6.0, "neutral", (0.08, 0.06, 0.78, 0.08)),
                (2.0, 8.0, "anger", (0.71, 0.04, 0.17, 0.08)),
                (4.0, 10.0, "anger", (0.84, 0.02, 0.09, 0.05)),
                (6.0, 12.0, "neutral", (0.18, 0.05, 0.69, 0.08)),
                (8.0, 14.0, "happiness", (0.04, 0.74, 0.18, 0.04)),
            ],
            "review": (4, "reviewed", "Agent de-escalated anger smoothly after window 3."),
        },
        {
            "agent": users_by_email["agent2@mtkd4ser.com"],
            "source": "chrome_extension",
            "title": "Support Commande #9102 (FR)",
            "language": "fr",
            "offset_hours": 18,
            "windows": [
                (0.0, 6.0, "neutral", (0.05, 0.08, 0.81, 0.06)),
                (2.0, 8.0, "sadness", (0.09, 0.05, 0.19, 0.67)),
                (4.0, 10.0, "neutral", (0.06, 0.09, 0.76, 0.09)),
                (6.0, 12.0, "happiness", (0.03, 0.82, 0.12, 0.03)),
            ],
            "review": (5, "reviewed", "Warm resolution in French call."),
        },
        {
            "agent": users_by_email["agent@mtkd4ser.com"],
            "source": "cli",
            "title": "Offline QA Recording — Refund Escalation (EN)",
            "language": "en",
            "offset_hours": 36,
            "windows": [
                (0.0, 4.0, "anger", (0.79, 0.03, 0.12, 0.06)),
                (4.0, 8.0, "anger", (0.88, 0.02, 0.06, 0.04)),
                (8.0, 12.0, "sadness", (0.18, 0.05, 0.15, 0.62)),
            ],
            "review": (2, "escalated", "Customer remained frustrated; follow-up required."),
        },
    ]

    qa_user = users_by_email["qa@mtkd4ser.com"]
    for item in samples:
        started = now - timedelta(hours=item["offset_hours"])
        sess = CallSession(
            agent_id=item["agent"].id,
            source=item["source"],
            title=item["title"],
            language=item["language"],
            status="active",
            started_at=started,
            created_at=started,
        )
        db.add(sess)
        db.flush()

        events = [
            EmotionEvent(
                session_id=sess.id,
                start_s=start_s,
                end_s=end_s,
                state="emotion",
                emotion=emo,
                confidence=probs[LABELS.index(emo)],
                prob_anger=probs[0],
                prob_happiness=probs[1],
                prob_neutral=probs[2],
                prob_sadness=probs[3],
                created_at=started + timedelta(seconds=end_s),
            )
            for start_s, end_s, emo, probs in item["windows"]
        ]
        db.add_all(events)
        db.flush()

        # Same code path as live ingestion, so seeded numbers match what the API would compute.
        recompute_session_metrics(sess, events)
        for alert in evaluate_alert_rules(db, sess, events, events):
            alert.created_at = started + timedelta(seconds=alert.window_end_s)
        sess.status = "completed"
        sess.ended_at = started + timedelta(seconds=sess.duration_s)

        score, status_str, notes = item["review"]
        if status_str == "escalated":
            sess.flagged = True
        db.add(
            QAReview(
                session_id=sess.id,
                reviewer_id=qa_user.id,
                score=score,
                status=status_str,
                notes=notes,
                created_at=started + timedelta(minutes=15),
            )
        )

    db.flush()
