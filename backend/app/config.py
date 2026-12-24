"""Application settings loaded from environment variables (or backend/.env)."""

import logging
import os
import secrets
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import EmailStr, TypeAdapter, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    # MTKD4SER_ENV_FILE="" disables the .env file (the tests do this, so a developer's .env never
    # changes test results).
    model_config = SettingsConfigDict(
        env_file=os.environ.get("MTKD4SER_ENV_FILE", ".env") or None, env_file_encoding="utf-8", extra="ignore",
        hide_input_in_errors=True,  # a rejected setting must not print secrets into the startup log
    )

    # Port 5433 on the host, so it never collides with a native PostgreSQL on 5432 (see docker-compose.yml).
    database_url: str = "postgresql+psycopg://mtkd4ser:mtkd4ser_dev@localhost:5433/mtkd4ser"
    # Empty means "generate a random secret at startup": safe by default, but tokens stop working
    # after a restart. Set JWT_SECRET to keep logins across restarts.
    jwt_secret: str = ""
    jwt_expire_minutes: int = 60 * 8
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Host names this API answers to. Any other Host header gets 400, so a web page that re-points
    # its own domain at 127.0.0.1 (DNS rebinding) cannot reach the API as if it were same-origin.
    allowed_hosts: str = "localhost,127.0.0.1,[::1]"
    # Off by default: demo accounts have well-known passwords. Turn on for local demos only.
    seed_demo_data: bool = False
    # Off by default: /docs, /redoc and /openapi.json list every endpoint to anyone who can reach
    # the port. Turn on in development.
    api_docs: bool = False
    # Time zone used to group sessions into days in the analytics overview.
    report_timezone: str = "Asia/Ho_Chi_Minh"
    # First admin, created at startup if the database has no active admin yet (so a deployment without the
    # demo seed is usable). Change the password after the first login.
    admin_email: str = ""
    admin_password: str = ""

    @field_validator("report_timezone")
    @classmethod
    def _known_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)  # fail at startup, instead of a 500 on every analytics request
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"unknown REPORT_TIMEZONE {value!r}") from exc
        return value

    @field_validator("admin_email")
    @classmethod
    def _valid_admin_email(cls, value: str) -> str:
        # Same rules as the login form: an address login would reject would lock the admin out.
        value = value.strip().lower()
        if value:
            TypeAdapter(EmailStr).validate_python(value)
        return value

    @model_validator(mode="after")
    def _admin_pair(self) -> "Settings":
        if bool(self.admin_email) != bool(self.admin_password):
            raise ValueError("set both ADMIN_EMAIL and ADMIN_PASSWORD, or neither")
        return self

    @field_validator("admin_password")
    @classmethod
    def _admin_password_length(cls, value: str) -> str:
        if value and not 8 <= len(value) <= 256:  # the login form takes at most 256
            raise ValueError("ADMIN_PASSWORD must be 8 to 256 characters")
        return value

    @field_validator("jwt_secret")
    @classmethod
    def _secret_or_random(cls, value: str) -> str:
        if value:
            if len(value) < 32:
                raise ValueError("JWT_SECRET must be at least 32 characters")
            return value
        logger.warning("JWT_SECRET is not set; using a random secret (tokens reset on restart)")
        return secrets.token_urlsafe(48)

    @property
    def allowed_host_list(self) -> list[str]:
        return _split_csv(self.allowed_hosts)

    @property
    def cors_origin_list(self) -> list[str]:
        return _split_csv(self.cors_origins)


def _split_csv(value: str) -> list[str]:
    """ "a, b," -> ["a", "b"] (for the comma-separated settings)."""
    return [item.strip() for item in value.split(",") if item.strip()]


settings = Settings()
