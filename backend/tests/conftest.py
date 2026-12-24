"""Shared test setup: an isolated SQLite database with the demo seed, and cached logins."""

import os
from pathlib import Path
import shutil
import tempfile

# Configure the app before any `app` module is imported (settings are read at import time).
_TMP_DIR = Path(tempfile.mkdtemp(prefix="mtkd4ser_test_"))
# Ignore backend/.env and any MTKD4SER-related variables in the developer's shell.
os.environ["MTKD4SER_ENV_FILE"] = ""
for _name in ("ADMIN_EMAIL", "ADMIN_PASSWORD", "CORS_ORIGINS", "REPORT_TIMEZONE", "JWT_EXPIRE_MINUTES"):
    os.environ.pop(_name, None)
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DIR / 'test.db'}"
os.environ["SEED_DEMO_DATA"] = "true"
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,[::1],testserver"  # TestClient sends Host: testserver
os.environ["JWT_SECRET"] = "test-secret-" + "x" * 40

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.limits import login_throttle  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import DEMO_USERS  # noqa: E402

PASSWORDS = {email: password for email, _, password, _ in DEMO_USERS}


@pytest.fixture(autouse=True)
def _fresh_login_throttle():
    """Each test starts with no recorded login failures (they all come from the same client)."""
    login_throttle.reset()


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c
    shutil.rmtree(_TMP_DIR, ignore_errors=True)


@pytest.fixture(scope="session")
def tokens(client: TestClient) -> dict[str, str]:
    """Access token per demo account, logged in once (PBKDF2 makes each login deliberately slow)."""
    login_throttle.reset()  # this fixture is set up before the per-test reset above
    out = {}
    for email, password in PASSWORDS.items():
        resp = client.post("/api/auth/login", json={"email": email, "password": password})
        assert resp.status_code == 200, resp.text
        out[email] = resp.json()["access_token"]
    return out


@pytest.fixture(scope="session")
def headers(tokens: dict[str, str]) -> dict[str, dict[str, str]]:
    """Bearer headers by short role name: admin, qa, agent, agent2."""
    short = {"admin": "admin@mtkd4ser.com", "qa": "qa@mtkd4ser.com", "agent": "agent@mtkd4ser.com",
             "agent2": "agent2@mtkd4ser.com"}
    return {k: {"Authorization": f"Bearer {tokens[v]}"} for k, v in short.items()}
