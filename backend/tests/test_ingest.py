"""Ingestion semantics: validation, idempotent retries, metrics and alert runs.

The demo rule is "Sustained Anger Escalation": 2 consecutive anger windows with confidence >= 0.65.
"""

import pytest
from fastapi.testclient import TestClient

from helpers import anger, neutral, new_session, post_events, win


def _alerts(client: TestClient, headers, sid: str) -> list[dict]:
    return client.get(f"/api/sessions/{sid}", headers=headers["qa"]).json()["alerts"]


# --- Alert runs ----------------------------------------------------------------------------------


def test_run_inside_a_batch_alerts(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [anger(0), anger(2), anger(4), neutral(6)]).json()
    assert len(resp["triggered_alerts"]) == 1
    assert resp["session"]["flagged"] is True


@pytest.mark.parametrize("batch_size", [1, 3, 10])
def test_one_alert_per_run_whatever_the_batching(client: TestClient, headers, batch_size: int):
    sid = new_session(client, headers["agent"])
    windows = [anger(2.0 * i) for i in range(10)]  # 24 s of sustained anger
    for i in range(0, len(windows), batch_size):
        assert post_events(client, headers["agent"], sid, windows[i:i + batch_size]).status_code == 200
    alerts = _alerts(client, headers, sid)
    assert len(alerts) == 1
    assert (alerts[0]["window_start_s"], alerts[0]["window_end_s"]) == (0.0, 8.0)


def test_separate_runs_alert_separately(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    post_events(client, headers["agent"], sid, [anger(0), anger(2), neutral(4), anger(6), anger(8)])
    assert [a["window_start_s"] for a in sorted(_alerts(client, headers, sid), key=lambda a: a["window_start_s"])] == [0.0, 6.0]


@pytest.mark.parametrize("breaker", [
    win(2.0, "uncertain", probs=(0.6, 0.1, 0.2, 0.1)),
    win(2.0, "no-speech"),
    win(2.0, "emotion", "anger", 0.5),  # below the rule's 0.65
])
def test_non_matching_window_breaks_the_run(client: TestClient, headers, breaker: dict):
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [anger(0), breaker, anger(4)]).json()
    assert resp["triggered_alerts"] == []
    assert resp["session"]["flagged"] is False


def test_long_silence_between_windows_breaks_the_run(client: TestClient, headers):
    """CLI sessions send only speech segments: utterances minutes apart are not consecutive."""
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid,
                       [win(10, "emotion", "anger", 0.9, length=4), win(310, "emotion", "anger", 0.9, length=4)]).json()
    assert resp["triggered_alerts"] == []
    short_pause = post_events(client, headers["agent"], new_session(client, headers["agent"]),
                              [win(10, "emotion", "anger", 0.9, length=4), win(16, "emotion", "anger", 0.9, length=4)]).json()
    assert len(short_pause["triggered_alerts"]) == 1  # a 2 s pause keeps the run


def test_many_skipped_windows_do_not_break_the_run(client: TestClient, headers):
    """A model busy for 10 s leaves skipped windows, not a gap: the run continues."""
    sid = new_session(client, headers["agent"])
    skipped = [win(2.0 * i, "skipped") for i in range(1, 6)]
    resp = post_events(client, headers["agent"], sid, [anger(0), *skipped, anger(12)]).json()
    assert len(resp["triggered_alerts"]) == 1


def test_skipped_window_does_not_break_the_run(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [anger(0), win(2.0, "skipped"), anger(4)]).json()
    assert len(resp["triggered_alerts"]) == 1


def test_confidence_defaults_to_the_emotions_probability(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    p = (0.8, 0.05, 0.1, 0.05)
    resp = post_events(client, headers["agent"], sid, [win(0, "emotion", "anger", probs=p), win(2, "emotion", "anger", probs=p)]).json()
    assert len(resp["triggered_alerts"]) == 1
    assert resp["triggered_alerts"][0]["confidence"] == 0.8


# --- Retries -------------------------------------------------------------------------------------


def test_retried_batch_is_not_stored_twice(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    batch = [anger(0)]
    first = post_events(client, headers["agent"], sid, batch).json()
    retry = post_events(client, headers["agent"], sid, batch).json()
    assert (first["ingested"], retry["ingested"], retry["duplicates_skipped"]) == (1, 0, 1)
    assert retry["session"]["event_count"] == 1
    assert retry["triggered_alerts"] == []  # a duplicate is not a second consecutive window


# --- Metrics -------------------------------------------------------------------------------------


def test_speech_time_is_the_union_of_overlapping_windows(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    post_events(client, headers["agent"], sid, [neutral(0), neutral(2), neutral(4)])
    resp = post_events(client, headers["agent"], sid, [neutral(6), win(8.0, "no-speech"), neutral(20)]).json()
    # Speech windows cover 0-12 and 20-26 s; the no-speech window adds nothing.
    assert resp["session"]["speech_s"] == 18.0
    assert resp["session"]["duration_s"] == 26.0


def test_shares_count_each_speech_window_by_its_raw_top_class(client: TestClient, headers):
    # Matches the extension's Timeline.summary(): uncertain windows count by their raw probabilities.
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [
        win(0, "emotion", "neutral", 0.8, (0.1, 0.05, 0.8, 0.05)),
        win(2, "uncertain", probs=(0.6, 0.1, 0.2, 0.1)),
        win(4, "uncertain", probs=(0.6, 0.1, 0.2, 0.1)),
        win(6, "no-speech"),
    ]).json()["session"]
    assert resp["anger_share"] == pytest.approx(2 / 3)
    assert resp["neutral_share"] == pytest.approx(1 / 3)
    assert resp["overall_emotion"] == "anger"


def test_overall_emotion_tie_goes_to_the_more_probable_label(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [
        win(0, "emotion", "neutral", 0.8, (0.1, 0.05, 0.8, 0.05)),
        win(2, "emotion", "anger", 0.5, (0.5, 0.1, 0.3, 0.1)),
    ]).json()["session"]
    assert resp["overall_emotion"] == "neutral"


# --- Validation ----------------------------------------------------------------------------------


@pytest.mark.parametrize("event", [
    {"start_s": 10.0, "end_s": 2.0, "state": "no-speech"},                                  # ends before it starts
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion"},                                     # no emotion
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger"},                 # no confidence/probs
    {"start_s": 0.0, "end_s": 6.0, "state": "no-speech", "emotion": "anger", "confidence": 0.9},
    {"start_s": 0.0, "end_s": 6.0, "state": "uncertain", "emotion": "anger"},
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "angry", "confidence": 0.9},
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger", "confidence": 1.5},
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger",
     "probs": {"angry": 0.5, "happiness": 0.1, "neutral": 0.3, "sadness": 0.1}},              # unknown label
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger",
     "probs": {"anger": -3.0, "happiness": 0.1, "neutral": 0.3, "sadness": 0.1}},             # out of range
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger", "probs": {"anger": 0.9}},  # incomplete
    {"start_s": 0.0, "end_s": 6.0, "state": "emotion", "emotion": "anger", "confidence": 0.9, "extra": 1},
])
def test_invalid_events_are_rejected(client: TestClient, headers, event: dict):
    sid = new_session(client, headers["agent"])
    resp = post_events(client, headers["agent"], sid, [event])
    assert resp.status_code == 422, resp.text
    assert client.get(f"/api/sessions/{sid}", headers=headers["agent"]).json()["event_count"] == 0


def test_a_422_names_the_position_of_each_refused_event(client: TestClient, headers):
    """The extension drops only these positions and resends the rest of its batch (sidepanel.js)."""
    sid = new_session(client, headers["agent"])
    good = {"start_s": 0.0, "end_s": 6.0, "state": "no-speech"}
    bad = {"start_s": 10.0, "end_s": 2.0, "state": "no-speech"}
    resp = post_events(client, headers["agent"], sid, [good, bad, good])
    assert resp.status_code == 422
    assert {tuple(item["loc"][:3]) for item in resp.json()["detail"]} == {("body", "events", 1)}


@pytest.mark.parametrize("raw", ["NaN", "Infinity", "-Infinity"])
def test_non_finite_numbers_get_422_not_500(client: TestClient, headers, raw: str):
    sid = new_session(client, headers["agent"])
    body = '{"events": [{"start_s": 0, "end_s": %s, "state": "no-speech"}]}' % raw
    resp = client.post(f"/api/sessions/{sid}/events", headers={**headers["agent"], "Content-Type": "application/json"},
                       content=body)
    assert resp.status_code == 422, resp.text


# --- Late and out-of-order windows (round-2 review) --------------------------------------------


@pytest.mark.parametrize("batches", [
    [[4, 6], [0, 2]],      # a failed earlier batch retried after a later one succeeded
    [[2, 4], [0]],         # one late window extends an alerted run backwards
    [[6], [0, 2], [4]],    # fully shuffled
])
def test_late_windows_never_realert_a_run(client: TestClient, headers, batches):
    sid = new_session(client, headers["agent"])
    for batch in batches:
        assert post_events(client, headers["agent"], sid, [anger(float(s)) for s in batch]).status_code == 200
    assert len(_alerts(client, headers, sid)) == 1


def test_late_window_can_complete_a_run(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    post_events(client, headers["agent"], sid, [anger(2.0)])
    resp = post_events(client, headers["agent"], sid, [anger(0.0)]).json()
    assert [(a["window_start_s"], a["window_end_s"]) for a in resp["triggered_alerts"]] == [(0.0, 8.0)]


def test_rule_changes_apply_to_new_windows_only(client: TestClient, headers):
    admin = headers["admin"]
    rule = client.get("/api/alert-rules", headers=admin).json()[0]
    sid = new_session(client, headers["agent"])
    try:
        client.patch(f"/api/alert-rules/{rule['id']}", headers=admin, json={"is_active": False})
        post_events(client, headers["agent"], sid, [anger(0), anger(2)])
        client.patch(f"/api/alert-rules/{rule['id']}", headers=admin, json={"is_active": True})
        # Re-activating the rule does not alert windows processed while it was off...
        assert post_events(client, headers["agent"], sid, [neutral(10)]).json()["triggered_alerts"] == []
        # ...but new windows are evaluated as usual.
        assert len(post_events(client, headers["agent"], sid, [anger(12), anger(14)]).json()["triggered_alerts"]) == 1
    finally:
        client.patch(f"/api/alert-rules/{rule['id']}", headers=admin, json={"is_active": True})


# --- Limits ----------------------------------------------------------------------------------------


def test_batch_size_limits(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    assert post_events(client, headers["agent"], sid, []).status_code == 422
    too_many = [win(float(i), "no-speech", length=1.0) for i in range(2001)]
    assert post_events(client, headers["agent"], sid, too_many).status_code == 422


def test_windows_per_session_are_capped(client: TestClient, headers, monkeypatch):
    from app.routers import sessions as sessions_router

    monkeypatch.setattr(sessions_router, "MAX_WINDOWS_PER_SESSION", 3)
    sid = new_session(client, headers["agent"])
    assert post_events(client, headers["agent"], sid, [neutral(0), neutral(2)]).status_code == 200
    assert post_events(client, headers["agent"], sid, [neutral(0), neutral(4)]).status_code == 200  # 1 new
    assert post_events(client, headers["agent"], sid, [neutral(6)]).status_code == 409
    assert post_events(client, headers["agent"], sid, [neutral(0)]).status_code == 200  # retry still fine


def test_late_breaking_window_does_not_split_an_alerted_run(client: TestClient, headers):
    sid = new_session(client, headers["agent"])
    post_events(client, headers["agent"], sid, [anger(0), anger(2), anger(6), anger(8)])
    post_events(client, headers["agent"], sid, [win(4.0, "emotion", "neutral", 0.9, length=5.0)])
    assert len(_alerts(client, headers, sid)) == 1


def test_rule_length_edits_apply(client: TestClient, headers):
    admin = headers["admin"]
    rule = client.get("/api/alert-rules", headers=admin).json()[0]
    try:
        client.patch(f"/api/alert-rules/{rule['id']}", headers=admin, json={"consecutive_windows": 3})
        sid = new_session(client, headers["agent"])
        assert post_events(client, headers["agent"], sid, [anger(0), anger(2)]).json()["triggered_alerts"] == []
        alerts = post_events(client, headers["agent"], sid, [anger(4)]).json()["triggered_alerts"]
        assert [(a["window_start_s"], a["window_end_s"]) for a in alerts] == [(0.0, 10.0)]
    finally:
        client.patch(f"/api/alert-rules/{rule['id']}", headers=admin, json={"consecutive_windows": rule["consecutive_windows"]})


def test_a_repeated_client_key_returns_the_same_session(client: TestClient, headers):
    """A retry after a lost answer (or a second side panel) must not open a duplicate session."""
    body = {"title": "Retry me", "language": "en", "client_key": "chrome:1765500000000"}
    first = client.post("/api/sessions", headers=headers["agent"], json=body)
    assert first.status_code == 201
    sid = first.json()["id"]
    post_events(client, headers["agent"], sid, [{"start_s": 0.0, "end_s": 6.0, "state": "no-speech"}])

    again = client.post("/api/sessions", headers=headers["agent"], json=body)
    assert again.status_code == 200
    assert again.json()["id"] == sid and again.json()["event_count"] == 1
    # Keys belong to one agent: another agent's identical key is a different call.
    other = client.post("/api/sessions", headers=headers["agent2"], json=body)
    assert other.status_code == 201 and other.json()["id"] != sid
    # Without a key every request is a new session, as before.
    no_key = {"title": "No key", "language": "en"}
    a = client.post("/api/sessions", headers=headers["agent"], json=no_key).json()["id"]
    b = client.post("/api/sessions", headers=headers["agent"], json=no_key).json()["id"]
    assert a != b
    bad = client.post("/api/sessions", headers=headers["agent"], json={**body, "client_key": "has spaces"})
    assert bad.status_code == 422


def test_alerts_per_rule_and_session_are_capped(client: TestClient, headers):
    """A flood of anger-anger-neutral patterns raises at most MAX_ALERTS_PER_RULE_PER_SESSION alerts."""
    from app.analysis import MAX_ALERTS_PER_RULE_PER_SESSION

    sid = new_session(client, headers["agent"])
    events = []
    for i in range(MAX_ALERTS_PER_RULE_PER_SESSION + 10):
        t = i * 6.0
        events += [anger(t), anger(t + 2), neutral(t + 4)]
    resp = post_events(client, headers["agent"], sid, events)
    assert resp.status_code == 200, resp.text
    assert len(resp.json()["triggered_alerts"]) == MAX_ALERTS_PER_RULE_PER_SESSION
    # Later batches add none either.
    t = len(events) * 2.0 + 100
    later = post_events(client, headers["agent"], sid, [anger(t), anger(t + 2)]).json()
    assert later["triggered_alerts"] == []
    assert client.get(f"/api/sessions/{sid}", headers=headers["agent"]).json()["flagged"] is True


def test_a_retried_batch_returns_the_alerts_it_raised_the_first_time(client: TestClient, headers):
    """The first answer was lost: the retry stores nothing new but still reports the batch's alert."""
    sid = new_session(client, headers["agent"])
    batch = [anger(0), anger(2)]
    first = post_events(client, headers["agent"], sid, batch).json()
    assert len(first["triggered_alerts"]) == 1
    retry = post_events(client, headers["agent"], sid, batch).json()
    assert retry["ingested"] == 0
    assert [a["id"] for a in retry["triggered_alerts"]] == [first["triggered_alerts"][0]["id"]]
    # A batch that did not raise it does not report it.
    later = post_events(client, headers["agent"], sid, [neutral(20)]).json()
    assert later["triggered_alerts"] == []


def test_a_retried_one_window_batch_returns_the_alert_its_window_completed(client: TestClient, headers):
    """The extension posts about one window per batch, so a run starts in an earlier batch."""
    sid = new_session(client, headers["agent"])
    post_events(client, headers["agent"], sid, [anger(0)])
    first = post_events(client, headers["agent"], sid, [anger(2)]).json()
    assert len(first["triggered_alerts"]) == 1
    retry = post_events(client, headers["agent"], sid, [anger(2)]).json()
    assert [a["id"] for a in retry["triggered_alerts"]] == [first["triggered_alerts"][0]["id"]]


def test_shares_weigh_each_window_by_its_length(client: TestClient, headers):
    # CLI segments differ in length: one 8 s anger segment outweighs two 0.75 s neutral ones,
    # as in predict_video.py's own summary. (Extension windows are all 6 s, so nothing changes there.)
    agent = headers["agent"]
    sid = new_session(client, agent)
    events = [win(0.0, "emotion", "anger", 0.9, length=8.0),
              win(9.0, "emotion", "neutral", 0.9, length=0.75),
              win(10.0, "emotion", "neutral", 0.9, length=0.75)]
    session = post_events(client, agent, sid, events).json()["session"]
    assert session["overall_emotion"] == "anger"
    assert session["anger_share"] == pytest.approx(8.0 / 9.5)
