"""Authentication, RBAC on users, and the WebSocket alert stream."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import settings
from helpers import anger, new_session, post_events


def _login(client: TestClient, email: str, password: str):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_login_failures(client: TestClient):
    assert _login(client, "agent@mtkd4ser.com", "wrong-password").status_code == 401
    assert _login(client, "nobody@mtkd4ser.com", "agent123").status_code == 401
    assert _login(client, "agent@mtkd4ser.com", "x").status_code == 401  # short is just wrong, not 422
    assert _login(client, "Agent@MTKD4SER.com", "agent123").status_code == 200  # emails are case-insensitive


def test_login_is_throttled_after_repeated_failures(client: TestClient):
    for _ in range(5):
        assert _login(client, "qa@mtkd4ser.com", "wrong-password").status_code == 401
    blocked = _login(client, "qa@mtkd4ser.com", "qa123456")  # even the right password waits
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) > 0
    assert _login(client, "agent@mtkd4ser.com", "agent123").status_code == 200  # other accounts unaffected


def test_login_throttle_window_and_limits():
    from app.limits import LoginThrottle

    now = [0.0]
    throttle = LoginThrottle(max_per_pair=2, max_per_client=3, window_s=60, clock=lambda: now[0])
    assert throttle.begin("a@x.com", "1.2.3.4") == 0  # each allowed attempt counts as a failure...
    assert throttle.begin("a@x.com", "1.2.3.4") == 0
    assert throttle.begin("a@x.com", "1.2.3.4") == 60  # ...so the 3rd from this pair waits
    assert throttle.begin("a@x.com", "5.6.7.8") == 0  # another machine is not locked out
    assert throttle.begin("b@x.com", "1.2.3.4") == 0  # 3rd failure from this client:
    assert throttle.begin("c@x.com", "1.2.3.4") > 0  # any account is blocked from it
    for address in ("9.9.9.9", "8.8.8.8", "7.7.7.7"):  # no account-wide cap: failures from other
        assert throttle.begin("a@x.com", address) == 0  # addresses never lock the real user out
    now[0] = 61.0  # the window has passed
    assert throttle.begin("a@x.com", "1.2.3.4") == 0
    throttle.succeeded("a@x.com", "1.2.3.4")  # right password: the pair's failures are forgotten
    assert throttle.begin("a@x.com", "1.2.3.4") == 0
    assert throttle.begin("a@x.com", "1.2.3.4") == 0


def test_parallel_wrong_passwords_cannot_outrun_the_throttle(client: TestClient):
    with ThreadPoolExecutor(max_workers=10) as pool:
        codes = list(pool.map(lambda _: _login(client, "agent2@mtkd4ser.com", "wrong").status_code, range(10)))
    assert codes.count(401) == 5 and codes.count(429) == 5


def test_disabled_account_gets_the_wrong_password_answer(client: TestClient, headers):
    created = client.post("/api/auth/users", headers=headers["admin"],
                          json={"email": "gone@mtkd4ser.com", "full_name": "Gone", "password": "gone-pass-1"}).json()
    client.patch(f"/api/auth/users/{created['id']}", headers=headers["admin"], json={"is_active": False})
    resp = _login(client, "gone@mtkd4ser.com", "gone-pass-1")
    assert resp.status_code == 401 and resp.json()["detail"] == "Invalid email or password"


def test_admin_resets_a_forgotten_password(client: TestClient, headers):
    created = client.post("/api/auth/users", headers=headers["admin"],
                          json={"email": "forgot@mtkd4ser.com", "full_name": "Forgot", "password": "old-pass-1"}).json()
    old_token = _login(client, "forgot@mtkd4ser.com", "old-pass-1").json()["access_token"]
    reset = client.patch(f"/api/auth/users/{created['id']}", headers=headers["admin"], json={"password": "new-pass-1"})
    assert reset.status_code == 200 and "password" not in reset.json()
    assert _login(client, "forgot@mtkd4ser.com", "old-pass-1").status_code == 401
    assert _login(client, "forgot@mtkd4ser.com", "new-pass-1").status_code == 200
    # Signed out everywhere, as after changing one's own password.
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401
    # Only admins may reset, and the new password follows the same rule as any other.
    assert client.patch(f"/api/auth/users/{created['id']}", headers=headers["qa"],
                        json={"password": "qa-sets-it-1"}).status_code == 403
    # Not their own: that needs the current password, so a stolen admin token cannot keep the account.
    me = client.get("/api/auth/me", headers=headers["admin"]).json()
    assert client.patch(f"/api/auth/users/{me['id']}", headers=headers["admin"],
                        json={"password": "taken-over-1"}).status_code == 403
    assert client.patch(f"/api/auth/users/{created['id']}", headers=headers["admin"],
                        json={"password": "short"}).status_code == 422


def test_missing_or_bad_token_is_401(client: TestClient):
    resp = client.get("/api/auth/me")
    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer nonsense"}).status_code == 401
    forged = jwt.encode({"sub": "x", "iat": 0, "exp": 9_999_999_999}, "another-secret-" + "y" * 40, algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401
    no_exp = jwt.encode({"sub": "x", "iat": 0, "ver": 0}, settings.jwt_secret, algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {no_exp}"}).status_code == 401


def test_user_management_rbac(client: TestClient, headers):
    new_user = {"email": "New.Agent@mtkd4ser.com", "full_name": "New Agent", "password": "secret-123", "role": "agent"}
    assert client.get("/api/auth/users", headers=headers["agent"]).status_code == 403
    assert client.post("/api/auth/users", headers=headers["agent"], json=new_user).status_code == 403
    assert client.post("/api/auth/users", headers=headers["qa"], json=new_user).status_code == 403
    assert client.post("/api/auth/users", headers=headers["admin"], json={**new_user, "password": "short"}).status_code == 422

    created = client.post("/api/auth/users", headers=headers["admin"], json=new_user)
    assert created.status_code == 201
    assert created.json()["email"] == "new.agent@mtkd4ser.com"
    dup = client.post("/api/auth/users", headers=headers["admin"], json={**new_user, "email": "new.agent@MTKD4SER.com"})
    assert dup.status_code == 409
    assert len(client.get("/api/auth/users", headers=headers["admin"]).json()) >= 5
    assert client.get("/api/auth/users", headers=headers["qa"]).status_code == 403  # admins only

    # A deactivated user cannot log in, and their existing token stops working at once.
    uid = created.json()["id"]
    token = _login(client, "new.agent@mtkd4ser.com", "secret-123").json()["access_token"]
    assert client.patch(f"/api/auth/users/{uid}", headers=headers["admin"], json={"is_active": False}).status_code == 200
    assert _login(client, "new.agent@mtkd4ser.com", "secret-123").status_code == 401  # same as a wrong password
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_last_admin_cannot_be_removed(client: TestClient, headers):
    admin_id = client.get("/api/auth/me", headers=headers["admin"]).json()["id"]
    assert client.patch(f"/api/auth/users/{admin_id}", headers=headers["admin"], json={"role": "agent"}).status_code == 409
    assert client.patch(f"/api/auth/users/{admin_id}", headers=headers["admin"], json={"is_active": False}).status_code == 409

    # With a second admin, one of them can step down.
    second = client.post("/api/auth/users", headers=headers["admin"],
                         json={"email": "admin2@mtkd4ser.com", "full_name": "Admin Two", "password": "secret-123",
                               "role": "admin"}).json()
    assert client.patch(f"/api/auth/users/{second['id']}", headers=headers["admin"], json={"role": "qa"}).status_code == 200


def test_change_password(client: TestClient, headers):
    created = client.post("/api/auth/users", headers=headers["admin"],
                          json={"email": "pw@mtkd4ser.com", "full_name": "Pw", "password": "first-pass-1"}).json()
    assert created["role"] == "agent"
    hdrs = {"Authorization": f"Bearer {_login(client, 'pw@mtkd4ser.com', 'first-pass-1').json()['access_token']}"}
    assert client.post("/api/auth/me/password", headers=hdrs,
                       json={"current_password": "wrong", "new_password": "second-pass-2"}).status_code == 403
    assert client.post("/api/auth/me/password", headers=hdrs,
                       json={"current_password": "first-pass-1", "new_password": "second-pass-2"}).status_code == 204
    assert _login(client, "pw@mtkd4ser.com", "first-pass-1").status_code == 401
    assert _login(client, "pw@mtkd4ser.com", "second-pass-2").status_code == 200


# --- WebSocket ---------------------------------------------------------------------------------


def _ws_closed(client: TestClient, first_message) -> bool:
    with client.websocket_connect("/ws/alerts") as ws:
        if first_message is not None:
            ws.send_json(first_message)
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        return exc.value.code == 1008


def test_ws_refuses_non_supervisors(client: TestClient, tokens):
    assert _ws_closed(client, {"type": "auth", "token": tokens["agent@mtkd4ser.com"]})
    assert _ws_closed(client, {"type": "auth", "token": "nonsense"})
    assert _ws_closed(client, {"hello": "world"})
    # A token for a user that does not exist, even with a "qa" role claim, is refused.
    now = datetime.now(timezone.utc)
    ghost = jwt.encode({"sub": "nobody", "role": "qa", "ver": 0, "iat": int(now.timestamp()),
                        "exp": int((now + timedelta(minutes=5)).timestamp())}, settings.jwt_secret, algorithm="HS256")
    assert _ws_closed(client, {"type": "auth", "token": ghost})


def test_ws_refuses_other_web_origins(client: TestClient, tokens):
    with pytest.raises(WebSocketDisconnect) as exc:
        with client.websocket_connect("/ws/alerts", headers={"Origin": "https://evil.example"}):
            pass
    assert exc.value.code == 1008
    with client.websocket_connect("/ws/alerts", headers={"Origin": "http://localhost:5173"}) as ws:
        ws.send_json({"type": "auth", "token": tokens["qa@mtkd4ser.com"]})
        assert ws.receive_json() == {"type": "ready"}


def test_ws_refuses_new_sockets_while_too_many_are_unauthenticated(client: TestClient, tokens, monkeypatch):
    from app.routers import alerts

    # TestClient connects from the address "testclient".
    full_for_this_client = Counter({"testclient": alerts.MAX_PENDING_WS_AUTH_PER_CLIENT})
    full_overall = Counter({f"10.0.0.{i}": 1 for i in range(alerts.MAX_PENDING_WS_AUTH)})
    for pending in (full_for_this_client, full_overall):
        monkeypatch.setattr(alerts, "_pending_ws_auth", pending)
        with pytest.raises(WebSocketDisconnect) as exc:
            with client.websocket_connect("/ws/alerts"):
                pass
        assert exc.value.code == 1013

    # Another machine holding its maximum does not lock this one out.
    monkeypatch.setattr(alerts, "_pending_ws_auth", Counter({"10.0.0.9": alerts.MAX_PENDING_WS_AUTH_PER_CLIENT}))
    with client.websocket_connect("/ws/alerts") as ws:
        ws.send_json({"type": "auth", "token": tokens["qa@mtkd4ser.com"]})
        assert ws.receive_json() == {"type": "ready"}
    assert alerts._pending_ws_auth == Counter({"10.0.0.9": alerts.MAX_PENDING_WS_AUTH_PER_CLIENT})


def test_ws_pushes_new_alerts_to_supervisors(client: TestClient, headers, tokens):
    with client.websocket_connect("/ws/alerts") as ws:
        ws.send_json({"type": "auth", "token": tokens["qa@mtkd4ser.com"]})
        assert ws.receive_json() == {"type": "ready"}
        sid = new_session(client, headers["agent"], "WS test")
        resp = post_events(client, headers["agent"], sid, [anger(0), anger(2)]).json()
        assert resp["triggered_alerts"]
        # Receive in a worker thread with a timeout, so a broadcast regression fails instead of hanging.
        with ThreadPoolExecutor(max_workers=1) as pool:
            message = pool.submit(ws.receive_json).result(timeout=5)
        assert message["type"] == "alert"
        assert message["data"]["id"] == resp["triggered_alerts"][0]["id"]
        assert message["data"]["session_title"] == "WS test"
        # An acknowledgement is pushed too, so other supervisors' open-alert lists stay current.
        client.patch(f"/api/alerts/{message['data']['id']}/ack", headers=headers["admin"])
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(ws.receive_json).result(timeout=5) == {"type": "ack", "data": {"id": message["data"]["id"]}}


def test_ws_drops_a_supervisor_who_was_demoted(client: TestClient, headers):
    client.post("/api/auth/users", headers=headers["admin"],
                json={"email": "demoted@mtkd4ser.com", "full_name": "Demoted", "password": "demoted-pass", "role": "qa"})
    login = _login(client, "demoted@mtkd4ser.com", "demoted-pass").json()
    with client.websocket_connect("/ws/alerts") as ws:
        ws.send_json({"type": "auth", "token": login["access_token"]})
        assert ws.receive_json() == {"type": "ready"}
        client.patch(f"/api/auth/users/{login['user']['id']}", headers=headers["admin"], json={"role": "agent"})
        sid = new_session(client, headers["agent"], "After demotion")
        assert post_events(client, headers["agent"], sid, [anger(0), anger(2)]).json()["triggered_alerts"]
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()  # closed instead of receiving the alert
        assert exc.value.code == 1008


def test_logout_revokes_the_token(client: TestClient, headers):
    client.post("/api/auth/users", headers=headers["admin"],
                json={"email": "logout@mtkd4ser.com", "full_name": "Logout", "password": "logout-pass"})
    hdrs = {"Authorization": f"Bearer {_login(client, 'logout@mtkd4ser.com', 'logout-pass').json()['access_token']}"}
    assert client.post("/api/auth/logout", headers=hdrs).status_code == 204
    assert client.get("/api/auth/me", headers=hdrs).status_code == 401


def test_password_change_and_access_changes_revoke_tokens(client: TestClient, headers):
    client.post("/api/auth/users", headers=headers["admin"],
                json={"email": "revoke@mtkd4ser.com", "full_name": "Revoke", "password": "first-pass-1"})
    old = {"Authorization": f"Bearer {_login(client, 'revoke@mtkd4ser.com', 'first-pass-1').json()['access_token']}"}
    assert client.post("/api/auth/me/password", headers=old,
                       json={"current_password": "first-pass-1", "new_password": "second-pass-2"}).status_code == 204
    assert client.get("/api/auth/me", headers=old).status_code == 401

    new = {"Authorization": f"Bearer {_login(client, 'revoke@mtkd4ser.com', 'second-pass-2').json()['access_token']}"}
    uid = client.get("/api/auth/me", headers=new).json()["id"]
    client.patch(f"/api/auth/users/{uid}", headers=headers["admin"], json={"role": "qa"})
    assert client.get("/api/auth/me", headers=new).status_code == 401
    # A name change does not log anyone out.
    fresh = {"Authorization": f"Bearer {_login(client, 'revoke@mtkd4ser.com', 'second-pass-2').json()['access_token']}"}
    client.patch(f"/api/auth/users/{uid}", headers=headers["admin"], json={"full_name": "Renamed"})
    assert client.get("/api/auth/me", headers=fresh).status_code == 200


def test_bootstrap_admin_and_default_rule(tmp_path, caplog):
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session

    from app.database import Base
    from app.models import AlertRule, User
    from app.seed import ensure_defaults

    engine = create_engine(f"sqlite:///{tmp_path / 'boot.db'}")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        ensure_defaults(db, admin_email="", admin_password="")  # no admin configured: only the rule
        assert db.scalar(select(User)) is None
        ensure_defaults(db, admin_email="boss@example.com", admin_password="boss-pass-1")  # Settings lower-cases it
        ensure_defaults(db, admin_email="other@example.com", admin_password="other-pass-1")  # admin exists: no-op
        admins = db.scalars(select(User).where(User.role == "admin")).all()
        assert [a.email for a in admins] == ["boss@example.com"]
        assert len(db.scalars(select(AlertRule)).all()) == 1
        # The only admin is disabled: the same address cannot bootstrap again, and the log says why.
        admins[0].is_active = False
        db.flush()
        with caplog.at_level("WARNING"):
            ensure_defaults(db, admin_email="boss@example.com", admin_password="boss-pass-1")
        assert "no active admin" in caplog.text


def test_demo_accounts_are_disabled_when_seeding_is_off(tmp_path):
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session

    from app.auth import hash_password
    from app.database import Base
    from app.models import User
    from app.seed import disable_demo_accounts, ensure_defaults, seed_demo_data

    engine = create_engine(f"sqlite:///{tmp_path / 'demo.db'}")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        seed_demo_data(db)
        qa = db.scalar(select(User).where(User.email == "qa@mtkd4ser.com"))
        qa.password_hash = hash_password("a-private-password")  # changed: stays usable
        disable_demo_accounts(db)
        active = {u.email for u in db.scalars(select(User).where(User.is_active.is_(True)))}
        assert active == {"qa@mtkd4ser.com"}
        # With the demo admin disabled, the configured admin is created.
        ensure_defaults(db, admin_email="boss@example.com", admin_password="boss-pass-1")
        assert db.scalar(select(User).where(User.email == "boss@example.com")).role == "admin"
        # Seeding switched back on: the demo accounts work again (still with their public passwords).
        seed_demo_data(db)
        active = {u.email for u in db.scalars(select(User).where(User.is_active.is_(True)))}
        assert {"admin@mtkd4ser.com", "agent@mtkd4ser.com", "agent2@mtkd4ser.com"} <= active


def test_settings_validation():
    from pydantic import ValidationError

    from app.config import Settings

    with pytest.raises(ValidationError):
        Settings(jwt_secret="too-short")
    with pytest.raises(ValidationError):
        Settings(report_timezone="Asia/Hanoi_typo")
    with pytest.raises(ValidationError):
        Settings(admin_email="admin@example.com", admin_password="short")
    with pytest.raises(ValidationError):  # the login form takes at most 256 characters
        Settings(admin_email="admin@example.com", admin_password="x" * 257)
    for unusable in ("admin@localhost", "admin@corp.local", "not-an-email"):
        with pytest.raises(ValidationError):  # login would reject it: fail at startup instead
            Settings(admin_email=unusable, admin_password="long-enough-1")
    with pytest.raises(ValidationError):
        Settings(admin_email="admin@example.com")  # password missing
    with pytest.raises(ValidationError) as exc:
        Settings(admin_password="dummy-secret-1")  # email missing
    assert "dummy-secret-1" not in str(exc.value)  # it would end up in the startup log
    assert Settings(admin_email=" Admin@Example.com ", admin_password="long-enough-1").admin_email == "admin@example.com"
    assert len(Settings(jwt_secret="").jwt_secret) >= 32


def test_a_request_for_another_host_name_is_refused(client):
    # DNS rebinding: a page on attacker.example re-points its name at 127.0.0.1, so its requests
    # reach this server as same-origin. Its Host header still names attacker.example.
    resp = client.post("/api/auth/login", headers={"Host": "attacker.example:8000"},
                       json={"email": "admin@mtkd4ser.com", "password": "admin123"})
    assert resp.status_code == 400
    for host in ("localhost:8000", "127.0.0.1:8000", "[::1]:8000"):
        assert client.get("/health", headers={"Host": host}).status_code == 200


def test_a_value_the_database_cannot_store_is_a_422_not_a_500(client, tokens, monkeypatch):
    """PostgreSQL raises DataError for a NUL in a path id or an offset past bigint; SQLite does not."""
    from sqlalchemy.exc import DataError
    from sqlalchemy.orm import Session

    def refuse(*_args, **_kwargs):
        raise DataError("SELECT secret_column", {"id": "secret-value"}, Exception("out of range"))

    headers = {"Authorization": f"Bearer {tokens['admin@mtkd4ser.com']}"}
    monkeypatch.setattr(Session, "scalars", refuse)
    monkeypatch.setattr(Session, "scalar", refuse)
    monkeypatch.setattr(Session, "execute", refuse)
    res = client.get("/api/sessions?offset=99999999999999999999", headers=headers)
    assert res.status_code == 422
    assert res.json()["detail"][0]["type"] == "data_error"
    assert "secret" not in res.text


def test_a_disabled_demo_account_needs_a_new_password_before_it_is_enabled(client, headers, monkeypatch):
    from app import seed
    from app.config import settings

    email, admin = "public@mtkd4ser.com", headers["admin"]
    created = client.post("/api/auth/users", headers=admin, json={
        "email": email, "full_name": "Demo", "password": "public-pass", "role": "agent"}).json()
    url = f"/api/auth/users/{created['id']}"
    monkeypatch.setattr(seed, "DEMO_USERS", [(email, "Demo", "public-pass", "agent")])
    monkeypatch.setattr(settings, "seed_demo_data", False)
    assert client.patch(url, headers=admin, json={"is_active": False}).status_code == 200
    refused = client.patch(url, headers=admin, json={"is_active": True})
    assert refused.status_code == 409 and "Reset its password" in refused.json()["detail"]
    assert client.patch(url, headers=admin, json={"password": "a-private-password"}).status_code == 200
    assert client.patch(url, headers=admin, json={"is_active": True}).status_code == 200
