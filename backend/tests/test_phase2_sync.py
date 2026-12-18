"""Phase 2 contract & end-to-end verification tests for metadata-only sync."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
import jwt
import pytest

from app.config import settings


def _timeline_entry_to_event(entry: dict) -> dict:
    """A timeline entry shaped as the extension sends it (the real mapping, timelineEntryToEvent in
    chrome-extension/sync.js, is tested in chrome-extension/tests/sync.test.mjs)."""
    labels = ("anger", "happiness", "neutral", "sadness")
    raw = entry.get("raw")
    probs = dict(zip(labels, raw)) if raw is not None else None
    label = entry.get("label")
    confidence = probs[label] if (entry["state"] == "emotion" and probs is not None and label is not None) else None
    return {
        "start_s": entry["start"],
        "end_s": entry["end"],
        "state": entry["state"],
        "emotion": label,
        "confidence": confidence,
        "probs": probs,
    }


def _cli_segment_to_event(segment: dict) -> dict:
    """A predict_video.py segment shaped as the CLI sends it, without `confidence` (the real mapping,
    segments_to_events in mtkd4ser/cli_sync.py, is tested in tests/test_cli_sync.py)."""
    return {
        "start_s": segment["start"],
        "end_s": segment["end"],
        "state": "emotion",
        "emotion": segment["emotion"],
        "probs": segment["probs"],
    }


def test_chrome_extension_payload_mapping_and_alert_triggering(
    client: TestClient, headers: dict[str, dict[str, str]]
):
    agent = headers["agent"]

    create_resp = client.post(
        "/api/sessions",
        headers=agent,
        json={"source": "chrome_extension", "language": "fr", "title": "Extension Live FR Call"},
    )
    assert create_resp.status_code == 201, create_resp.text
    sess = create_resp.json()
    sid = sess["id"]
    assert sess["source"] == "chrome_extension"
    assert sess["language"] == "fr"
    assert sess["title"] == "Extension Live FR Call"
    assert sess["status"] == "active"

    # Batch containing all 4 Timeline states: emotion, uncertain, no-speech, skipped.
    timeline_entries = [
        {"start": 0.0, "end": 6.0, "state": "emotion", "label": "neutral", "raw": [0.08, 0.08, 0.76, 0.08]},
        {"start": 2.0, "end": 8.0, "state": "uncertain", "label": None, "raw": [0.25, 0.25, 0.26, 0.24]},
        {"start": 4.0, "end": 10.0, "state": "no-speech", "label": None, "raw": None},
        {"start": 6.0, "end": 12.0, "state": "skipped", "label": None, "raw": None},
    ]
    batch_1 = [_timeline_entry_to_event(e) for e in timeline_entries]
    assert batch_1[2] == {"start_s": 4.0, "end_s": 10.0, "state": "no-speech", "emotion": None, "confidence": None, "probs": None}
    assert batch_1[3] == {"start_s": 6.0, "end_s": 12.0, "state": "skipped", "emotion": None, "confidence": None, "probs": None}

    ingest_1 = client.post(f"/api/sessions/{sid}/events", headers=agent, json={"events": batch_1})
    assert ingest_1.status_code == 200, ingest_1.text
    data_1 = ingest_1.json()
    assert data_1["ingested"] == 4
    assert data_1["duplicates_skipped"] == 0
    assert data_1["triggered_alerts"] == []
    assert data_1["session"]["flagged"] is False
    assert data_1["session"]["event_count"] == 4

    # Consecutive high-confidence anger windows (>= 2 consecutive windows with confidence >= 0.65).
    anger_entries = [
        {"start": 8.0, "end": 14.0, "state": "emotion", "label": "anger", "raw": [0.72, 0.05, 0.15, 0.08]},
        {"start": 10.0, "end": 16.0, "state": "emotion", "label": "anger", "raw": [0.84, 0.03, 0.08, 0.05]},
    ]
    ingest_2 = client.post(
        f"/api/sessions/{sid}/events",
        headers=agent,
        json={"events": [_timeline_entry_to_event(e) for e in anger_entries]},
    )
    assert ingest_2.status_code == 200, ingest_2.text
    data_2 = ingest_2.json()
    assert data_2["ingested"] == 2
    assert len(data_2["triggered_alerts"]) >= 1
    alert = data_2["triggered_alerts"][0]
    assert alert["emotion"] == "anger"
    assert alert["confidence"] == pytest.approx(0.84)
    assert (alert["window_start_s"], alert["window_end_s"]) == (8.0, 16.0)
    assert data_2["session"]["flagged"] is True

    # GET /api/sessions/{id} returns all events in order along with the triggered alert.
    detail_resp = client.get(f"/api/sessions/{sid}", headers=agent)
    assert detail_resp.status_code == 200, detail_resp.text
    detail = detail_resp.json()
    assert detail["flagged"] is True
    assert [(e["start_s"], e["end_s"], e["state"]) for e in detail["events"]] == [
        (0.0, 6.0, "emotion"),
        (2.0, 8.0, "uncertain"),
        (4.0, 10.0, "no-speech"),
        (6.0, 12.0, "skipped"),
        (8.0, 14.0, "emotion"),
        (10.0, 16.0, "emotion"),
    ]
    uncertain_ev, no_speech_ev, skipped_ev = detail["events"][1], detail["events"][2], detail["events"][3]
    assert uncertain_ev["emotion"] is None and uncertain_ev["confidence"] is None
    assert uncertain_ev["prob_neutral"] == pytest.approx(0.26)
    for empty_ev in (no_speech_ev, skipped_ev):
        assert empty_ev["emotion"] is None
        assert empty_ev["confidence"] is None
        assert empty_ev["prob_anger"] is None
        assert empty_ev["prob_happiness"] is None
        assert empty_ev["prob_neutral"] is None
        assert empty_ev["prob_sadness"] is None
    assert len(detail["alerts"]) == len(data_2["triggered_alerts"])
    assert detail["alerts"][0]["id"] == alert["id"]

    # Complete session with duration_s and speech_s.
    complete_resp = client.post(
        f"/api/sessions/{sid}/complete",
        headers=agent,
        json={"duration_s": 18.0, "speech_s": 12.0},
    )
    assert complete_resp.status_code == 200, complete_resp.text
    completed = complete_resp.json()
    assert completed["status"] == "completed"
    assert completed["duration_s"] == 18.0
    assert completed["speech_s"] == 12.0
    assert completed["flagged"] is True


def test_cli_payload_mapping_and_analytics_overview(
    client: TestClient, headers: dict[str, dict[str, str]]
):
    qa = headers["qa"]
    before = client.get("/api/analytics/overview", headers=qa)
    assert before.status_code == 200, before.text
    before_data = before.json()

    # Sync an extension FR session that triggers one unacknowledged alert.
    ext_resp = client.post(
        "/api/sessions",
        headers=headers["agent"],
        json={"source": "chrome_extension", "language": "fr", "title": "Extension FR Analytics Check"},
    )
    assert ext_resp.status_code == 201, ext_resp.text
    ext_sid = ext_resp.json()["id"]
    ext_events = [
        _timeline_entry_to_event({"start": 0.0, "end": 6.0, "state": "emotion", "label": "anger", "raw": [0.75, 0.05, 0.12, 0.08]}),
        _timeline_entry_to_event({"start": 2.0, "end": 8.0, "state": "emotion", "label": "anger", "raw": [0.82, 0.04, 0.09, 0.05]}),
    ]
    ext_ingest = client.post(f"/api/sessions/{ext_sid}/events", headers=headers["agent"], json={"events": ext_events})
    assert ext_ingest.status_code == 200, ext_ingest.text
    assert len(ext_ingest.json()["triggered_alerts"]) == 1
    assert client.post(
        f"/api/sessions/{ext_sid}/complete",
        headers=headers["agent"],
        json={"duration_s": 10.0, "speech_s": 8.0},
    ).status_code == 200

    # Login as agent2 and sync a predict_video.py CLI EN session.
    agent2 = headers["agent2"]
    cli_create = client.post(
        "/api/sessions",
        headers=agent2,
        json={"source": "cli", "language": "en", "title": "cli_recording.mp4"},
    )
    assert cli_create.status_code == 201, cli_create.text
    cli_sess = cli_create.json()
    cli_sid = cli_sess["id"]
    assert cli_sess["source"] == "cli"
    assert cli_sess["language"] == "en"
    assert cli_sess["title"] == "cli_recording.mp4"

    cli_result = {
        "duration_s": 15.0,
        "speech_s": 11.5,
        "segments": [
            {
                "start": 0.5,
                "end": 4.5,
                "emotion": "neutral",
                "confidence": 0.80,
                "probs": {"anger": 0.05, "happiness": 0.08, "neutral": 0.80, "sadness": 0.07},
            },
            {
                "start": 5.0,
                "end": 9.0,
                "emotion": "happiness",
                "confidence": 0.77,
                "probs": {"anger": 0.04, "happiness": 0.77, "neutral": 0.14, "sadness": 0.05},
            },
            {
                "start": 9.5,
                "end": 13.0,
                "emotion": "happiness",
                "confidence": 0.88,
                "probs": {"anger": 0.02, "happiness": 0.88, "neutral": 0.07, "sadness": 0.03},
            },
        ],
    }
    cli_events = [_cli_segment_to_event(seg) for seg in cli_result["segments"]]
    cli_ingest = client.post(f"/api/sessions/{cli_sid}/events", headers=agent2, json={"events": cli_events})
    assert cli_ingest.status_code == 200, cli_ingest.text
    cli_ingest_data = cli_ingest.json()
    assert cli_ingest_data["ingested"] == 3
    assert cli_ingest_data["triggered_alerts"] == []
    assert cli_ingest_data["session"]["overall_emotion"] == "happiness"

    cli_complete = client.post(
        f"/api/sessions/{cli_sid}/complete",
        headers=agent2,
        json={"duration_s": cli_result["duration_s"], "speech_s": cli_result["speech_s"]},
    )
    assert cli_complete.status_code == 200, cli_complete.text
    cli_done = cli_complete.json()
    assert cli_done["status"] == "completed"
    assert cli_done["duration_s"] == 15.0
    assert cli_done["speech_s"] == 11.5

    # Verify QA analytics overview reflects both newly synced CLI & extension sessions.
    after = client.get("/api/analytics/overview", headers=qa)
    assert after.status_code == 200, after.text
    after_data = after.json()
    assert after_data["total_sessions"] == before_data["total_sessions"] + 2
    assert after_data["flagged_sessions"] == before_data["flagged_sessions"] + 1
    assert after_data["unacknowledged_alerts"] == before_data["unacknowledged_alerts"] + 1
    assert after_data["by_language"]["fr"] == before_data["by_language"].get("fr", 0) + 1
    assert after_data["by_language"]["en"] == before_data["by_language"].get("en", 0) + 1
    assert abs(sum(after_data["emotion_distribution"].values()) - 1.0) < 1e-3

    qa_sessions = client.get("/api/sessions", headers=qa).json()
    synced_ids = {s["id"]: s for s in qa_sessions}
    assert ext_sid in synced_ids and synced_ids[ext_sid]["source"] == "chrome_extension"
    assert cli_sid in synced_ids and synced_ids[cli_sid]["source"] == "cli"


def test_rbac_and_auth_security_checks(
    client: TestClient, headers: dict[str, dict[str, str]]
):
    agent1 = headers["agent"]
    agent2 = headers["agent2"]

    # Agent 2 creates a session; Agent 1 must receive 403 on events and complete.
    create_resp = client.post(
        "/api/sessions",
        headers=agent2,
        json={"source": "chrome_extension", "language": "fr", "title": "Agent 2 Private Session"},
    )
    assert create_resp.status_code == 201, create_resp.text
    agent2_sid = create_resp.json()["id"]

    sample_batch = {
        "events": [
            {
                "start_s": 0.0,
                "end_s": 6.0,
                "state": "emotion",
                "emotion": "neutral",
                "confidence": 0.85,
                "probs": {"anger": 0.05, "happiness": 0.05, "neutral": 0.85, "sadness": 0.05},
            }
        ]
    }
    assert client.post(f"/api/sessions/{agent2_sid}/events", headers=agent1, json=sample_batch).status_code == 403
    assert client.post(f"/api/sessions/{agent2_sid}/complete", headers=agent1, json={"duration_s": 6.0}).status_code == 403

    # Missing, malformed, forged, and expired JWTs must return 401 on /api/sessions and /api/sessions/{id}/events.
    now = datetime.now(timezone.utc)
    expired_token = jwt.encode(
        {
            "sub": "00000000-0000-0000-0000-000000000000",
            "role": "agent",
            "ver": 0,
            "iat": int((now - timedelta(hours=2)).timestamp()),
            "exp": int((now - timedelta(minutes=5)).timestamp()),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    forged_token = jwt.encode(
        {
            "sub": "00000000-0000-0000-0000-000000000000",
            "role": "agent",
            "ver": 0,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=30)).timestamp()),
        },
        "wrong-secret-" + "z" * 40,
        algorithm="HS256",
    )

    bad_header_variants = [
        {},
        {"Authorization": "Bearer not-a-jwt"},
        {"Authorization": "Bearer invalid.jwt.token"},
        {"Authorization": f"Bearer {forged_token}"},
        {"Authorization": f"Bearer {expired_token}"},
    ]

    for bad_headers in bad_header_variants:
        assert client.get("/api/sessions", headers=bad_headers).status_code == 401
        assert client.post("/api/sessions", headers=bad_headers, json={}).status_code == 401
        assert (
            client.post(f"/api/sessions/{agent2_sid}/events", headers=bad_headers, json=sample_batch).status_code == 401
        )
