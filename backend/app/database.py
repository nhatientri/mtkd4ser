"""SQLAlchemy engine, session management and one-time schema setup."""

from collections.abc import Generator
from datetime import datetime, timezone

from sqlalchemy import DateTime, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator

from app.config import settings

# Any fixed number: PostgreSQL advisory locks are keyed by an integer chosen by the application.
_INIT_LOCK_KEY = 482_104_221


class UTCDateTime(TypeDecorator):
    """A timezone-aware UTC datetime on every database.

    PostgreSQL returns aware datetimes, but SQLite (used by the tests) drops the time zone. Storing
    and returning UTC everywhere keeps the API's wire format (`...Z`) the same on both.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    @staticmethod
    def _as_utc(value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:  # SQLite: a naive value is UTC
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    def process_bind_param(self, value: datetime | None, dialect) -> datetime | None:
        return self._as_utc(value)

    def process_result_value(self, value: datetime | None, dialect) -> datetime | None:
        return self._as_utc(value)


# SQLite connections are used from FastAPI's worker threads, which its default check forbids.
_connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
# hide_parameters: a logged database error must not carry transcript text or password hashes.
engine = create_engine(
    settings.database_url, pool_pre_ping=True, connect_args=_connect_args, hide_parameters=True,
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    with SessionLocal() as db:  # closed when the request is done
        yield db


def init_db(seed: bool) -> None:
    """Create tables, the default alert rule and the bootstrap admin, plus demo data if `seed`.

    Runs in one transaction. On PostgreSQL a transaction-level advisory lock makes other workers
    starting at the same time wait instead of racing on CREATE TABLE; it is released at commit or
    rollback, so a failure surfaces as its real error. `create_all` only creates missing tables; it
    never alters existing ones (no migration tool yet: reset the database after a schema change).
    """
    from app.seed import disable_demo_accounts, ensure_defaults, seed_demo_data  # seed imports the models, which import Base

    with engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _INIT_LOCK_KEY})
        Base.metadata.create_all(bind=conn)
        with Session(bind=conn) as db:
            if not seed:
                disable_demo_accounts(db)  # before ensure_defaults, which counts active admins
            ensure_defaults(db, admin_email=settings.admin_email, admin_password=settings.admin_password)
            if seed:
                seed_demo_data(db)
            db.flush()

