"""Request builders shared by the tests."""

from fastapi.testclient import TestClient

from app.analysis import LABELS


def win(start: float, state: str = "emotion", emotion: str | None = None, conf: float | None = None,
        probs: tuple[float, float, float, float] | None = None, length: float = 6.0) -> dict:
    """One extension window (6 s long by default) as the ingest API expects it."""
    event: dict = {"start_s": start, "end_s": start + length, "state": state}
    if emotion is not None:
        event["emotion"] = emotion
    if conf is not None:
        event["confidence"] = conf
    if probs is None and state == "emotion" and emotion is not None:
        top = conf if conf is not None else 0.9
        probs = tuple(top if label == emotion else (1 - top) / 3 for label in LABELS)
    if probs is not None:
        event["probs"] = dict(zip(LABELS, probs))
    return event


def anger(start: float, conf: float = 0.9) -> dict:
    return win(start, "emotion", "anger", conf)


def neutral(start: float, conf: float = 0.9) -> dict:
    return win(start, "emotion", "neutral", conf)


def new_session(client: TestClient, hdrs: dict[str, str], title: str = "Test session") -> str:
    resp = client.post("/api/sessions", headers=hdrs, json={"title": title, "language": "en"})
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def post_events(client: TestClient, hdrs: dict[str, str], sid: str, events: list[dict]):
    return client.post(f"/api/sessions/{sid}/events", headers=hdrs, json={"events": events})
