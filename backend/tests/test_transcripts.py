"""Tests for TranscriptTurn model, transcript ingestion/query APIs, RBAC, and alignment."""

from types import SimpleNamespace

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError

from app.analysis import align_transcript_turns
from app.database import SessionLocal
from app.models import CallSession, EmotionEvent, TranscriptTurn
from app.routers.sessions import MAX_TRANSCRIPTS_PER_SESSION
from helpers import anger, neutral, new_session, post_events, win


def _turn(
    cid: str,
    *,
    speaker: str = "customer",
    locale: str = "en-US",
    text: str = "Hello there",
    start_ms: int = 0,
    end_ms: int = 2000,
    is_final: bool = True,
) -> dict:
    return {
        "client_turn_id": cid,
        "speaker": speaker,
        "locale": locale,
        "text": text,
        "start_ms": start_ms,
        "end_ms": end_ms,
        "is_final": is_final,
    }


def _post_turns(client: TestClient, hdrs: dict[str, str], sid: str, turns: list[dict]):
    return client.post(f"/api/sessions/{sid}/transcripts", headers=hdrs, json={"turns": turns})


# --- Model & Schema invariants -------------------------------------------------------------------


def test_model_unique_constraint_and_cascade_delete(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Cascade test")
    resp = _post_turns(client, headers["agent"], sid, [_turn("t-1", text="First")])
    assert resp.status_code == 200

    # UniqueConstraint("session_id", "client_turn_id", name="uq_transcript_client_turn") at DB level.
    with SessionLocal() as db:
        fk = next(iter(TranscriptTurn.__table__.c.session_id.foreign_keys))
        assert fk.ondelete == "CASCADE"

        dup = TranscriptTurn(
            session_id=sid,
            client_turn_id="t-1",
            speaker="customer",
            locale="en-US",
            text="Duplicate",
            start_ms=0,
            end_ms=1000,
            is_final=True,
        )
        db.add(dup)
        with pytest.raises(IntegrityError):
            db.flush()
        db.rollback()

    # Raw SQL DELETE with SQLite foreign_keys=ON verifies ON DELETE CASCADE at the schema level.
    with SessionLocal() as db:
        conn = db.connection()
        conn.execute(text("PRAGMA foreign_keys = ON"))
        conn.execute(delete(CallSession).where(CallSession.id == sid))
        db.commit()
        remaining = db.scalars(select(TranscriptTurn).where(TranscriptTurn.session_id == sid)).all()
        assert remaining == []


def test_transcript_validation_and_ser_language_untouched(client: TestClient, headers):
    # SER LanguageCode remains strictly ["en", "fr", "unknown"] even though transcripts take BCP-47 locales.
    assert client.post(
        "/api/sessions",
        headers=headers["agent"],
        json={"title": "Bad lang", "language": "vi"},
    ).status_code == 422

    sid = new_session(client, headers["agent"], "Validation test")
    bad_batches = [
        [],  # min_length=1
        [_turn("t1", start_ms=2000, end_ms=1000)],  # end_ms < start_ms
        [_turn("t1", start_ms=-1, end_ms=1000)],  # negative start_ms
        [_turn("t1", start_ms=0, end_ms=86_400_001)],  # > 24 h
        [_turn("t1", text="   \t\n ")],  # blank text
        [_turn("t1", locale="invalid locale")],  # bad BCP-47
        [_turn("t1", locale="1")],  # too short / digits
        [_turn("bad id!", text="hi")],  # invalid client_turn_id
        [_turn("t1", speaker="supervisor")],  # invalid speaker
        [{**_turn("t1"), "extra_field": 123}],  # StrictInput extra="forbid"
    ]
    for payload in bad_batches:
        r = _post_turns(client, headers["agent"], sid, payload)
        assert r.status_code == 422, f"Expected 422 for {payload}, got {r.status_code}: {r.text}"

    # > 500 turns in one batch rejected with 422.
    too_many = [_turn(f"t-{i}", start_ms=i * 10, end_ms=i * 10 + 5) for i in range(501)]
    assert _post_turns(client, headers["agent"], sid, too_many).status_code == 422


# --- POST /api/sessions/{id}/transcripts ---------------------------------------------------------


def test_ingest_transcripts_rbac_idempotency_and_completion(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Ingest RBAC test")
    t1 = _turn("c-1", speaker="customer", locale="en-US", text="  Need help now  ", start_ms=0, end_ms=2500)
    t2 = _turn("a-1", speaker="agent", locale="en-GB", text="Sure, checking.", start_ms=2600, end_ms=4200, is_final=False)

    # Other agent, QA, and admin cannot write transcripts.
    assert _post_turns(client, headers["agent2"], sid, [t1]).status_code == 403
    assert _post_turns(client, headers["qa"], sid, [t1]).status_code == 403
    assert _post_turns(client, headers["admin"], sid, [t1]).status_code == 403

    # Duplicate client_turn_id inside the same batch + across retries is deduplicated cleanly.
    r1 = _post_turns(client, headers["agent"], sid, [t1, t1, t2])
    assert r1.status_code == 200, r1.text
    assert r1.json() == {"ingested": 2, "duplicates_skipped": 1, "transcript_count": 2}

    r2 = _post_turns(client, headers["agent"], sid, [t1, t2])
    assert r2.status_code == 200
    assert r2.json() == {"ingested": 0, "duplicates_skipped": 2, "transcript_count": 2}

    # Stored text is stripped.
    listed = client.get(f"/api/sessions/{sid}/transcripts", headers=headers["agent"]).json()
    assert listed["turns"][0]["text"] == "Need help now"
    assert listed["turns"][1]["is_final"] is False

    # Completing the session blocks further transcript uploads (409).
    assert client.post(f"/api/sessions/{sid}/complete", headers=headers["agent"]).status_code == 200
    assert _post_turns(client, headers["agent"], sid, [_turn("c-2", start_ms=5000, end_ms=6000)]).status_code == 409


def test_ingest_transcripts_5000_cap_and_zero_metric_mutation(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Metrics & cap test")
    # Seed 2 emotion windows that trigger 1 alert and establish session metrics.
    ev_resp = post_events(
        client,
        headers["agent"],
        sid,
        [anger(0.0, conf=0.8), anger(2.0, conf=0.9)],
    ).json()
    before_detail = client.get(f"/api/sessions/{sid}", headers=headers["qa"]).json()
    assert before_detail["event_count"] == 2
    assert before_detail["transcript_count"] == 0
    assert len(before_detail["alerts"]) == 1

    # Ingest exactly MAX_TRANSCRIPTS_PER_SESSION (5,000) turns in batches of 500.
    for batch_idx in range(MAX_TRANSCRIPTS_PER_SESSION // 500):
        base = batch_idx * 500
        batch = [
            _turn(f"cap-{base + i}", start_ms=(base + i) * 10, end_ms=(base + i) * 10 + 5)
            for i in range(500)
        ]
        res = _post_turns(client, headers["agent"], sid, batch)
        assert res.status_code == 200
        assert res.json()["transcript_count"] == base + 500

    # Retrying an already-stored turn at 5,000 succeeds idempotently.
    retry = _post_turns(client, headers["agent"], sid, [_turn("cap-0", start_ms=0, end_ms=5)])
    assert retry.status_code == 200
    assert retry.json() == {"ingested": 0, "duplicates_skipped": 1, "transcript_count": 5000}

    # Any new turn past 5,000 fails with 409.
    overflow = _post_turns(client, headers["agent"], sid, [_turn("cap-5000", start_ms=60000, end_ms=61000)])
    assert overflow.status_code == 409

    # Session metrics, events, and alerts remain completely untouched.
    after_detail = client.get(f"/api/sessions/{sid}", headers=headers["qa"]).json()
    for field in (
        "duration_s",
        "speech_s",
        "overall_emotion",
        "anger_share",
        "happiness_share",
        "neutral_share",
        "sadness_share",
        "flagged",
        "event_count",
        "events",
        "alerts",
    ):
        assert after_detail[field] == before_detail[field]
    assert after_detail["transcript_count"] == 5000
    assert "transcripts" not in after_detail
    assert ev_resp["session"]["overall_emotion"] == after_detail["overall_emotion"]


# --- GET /api/sessions/{id}/transcripts & Alignment ----------------------------------------------


def test_get_transcripts_rbac_filters_pagination_and_counts(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Paged transcripts")
    turns = [
        _turn("t2", speaker="agent", locale="en-US", text="Checking billing now.", start_ms=3000, end_ms=5000),
        _turn("t1", speaker="customer", locale="en-US", text="My BILLING invoice is wrong.", start_ms=500, end_ms=2500),
        _turn("t3", speaker="customer", locale="fr-FR", text="Merci beaucoup.", start_ms=6000, end_ms=7500),
        _turn("t4", speaker="customer", locale="vi-VN", text="Xin chao.", start_ms=8000, end_ms=9000),
    ]
    assert _post_turns(client, headers["agent"], sid, turns).status_code == 200

    # Other agent receives 403; owner, QA, and admin receive 200.
    assert client.get(f"/api/sessions/{sid}/transcripts", headers=headers["agent2"]).status_code == 403
    for role in ("agent", "qa", "admin"):
        r = client.get(f"/api/sessions/{sid}/transcripts", headers=headers[role])
        assert r.status_code == 200
        assert r.json()["total"] == 4

    # Ordered by (start_ms, end_ms, id).
    all_turns = client.get(f"/api/sessions/{sid}/transcripts", headers=headers["qa"]).json()["turns"]
    assert [t["client_turn_id"] for t in all_turns] == ["t1", "t2", "t3", "t4"]

    # Speaker filter updates filtered total.
    cust_only = client.get(f"/api/sessions/{sid}/transcripts?speaker=customer", headers=headers["qa"]).json()
    assert cust_only["total"] == 3
    assert [t["client_turn_id"] for t in cust_only["turns"]] == ["t1", "t3", "t4"]

    # Case-insensitive q filter + pagination with accurate filtered total.
    q_resp = client.get(f"/api/sessions/{sid}/transcripts?q=billing&limit=1&offset=1", headers=headers["qa"]).json()
    assert q_resp["total"] == 2
    assert q_resp["limit"] == 1
    assert q_resp["offset"] == 1
    assert [t["client_turn_id"] for t in q_resp["turns"]] == ["t2"]

    # Whitespace-only q is treated as no search filter.
    blank_q = client.get(f"/api/sessions/{sid}/transcripts?q=%20%20%20", headers=headers["qa"]).json()
    assert blank_q["total"] == 4

    # transcript_count appears on both SessionSummaryOut and SessionDetailOut.
    summaries = client.get("/api/sessions?limit=500", headers=headers["qa"]).json()
    mine = next(s for s in summaries if s["id"] == sid)
    assert mine["transcript_count"] == 4
    detail = client.get(f"/api/sessions/{sid}", headers=headers["qa"]).json()
    assert detail["transcript_count"] == 4
    assert "transcripts" not in detail


def test_read_time_alignment_overlap_cli_long_segments_uncertain_and_notes(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Alignment precision")
    # Overlapping 6 s / 2 s windows + uncertain + no-speech + skipped + long CLI segment.
    # [0, 6]: anger 0.8 (weight on turn [1, 5] = 4s)
    # [2, 8]: neutral 0.7 (weight on turn [1, 5] = 3s)
    # [10, 16]: uncertain (anger 0.2, happiness 0.5, neutral 0.2, sadness 0.1)
    # [16, 22]: no-speech (ignored)
    # [18, 24]: skipped (ignored)
    # [30, 60]: long CLI segment (happiness 0.9)
    # [32, 34]: overlapping short segment (sadness 0.8)
    post_events(
        client,
        headers["agent"],
        sid,
        [
            win(0.0, "emotion", "anger", 0.8, (0.8, 0.1, 0.05, 0.05), length=6.0),
            win(2.0, "emotion", "neutral", 0.7, (0.1, 0.1, 0.7, 0.1), length=6.0),
            win(10.0, "uncertain", probs=(0.2, 0.5, 0.2, 0.1), length=6.0),
            win(16.0, "no-speech", length=6.0),
            win(18.0, "skipped", length=6.0),
            win(30.0, "emotion", "happiness", 0.9, (0.02, 0.9, 0.04, 0.04), length=30.0),
            win(32.0, "emotion", "sadness", 0.8, (0.05, 0.05, 0.1, 0.8), length=2.0),
        ],
    )

    turns = [
        # Overlap weighted: (4 * 0.8 + 3 * 0.1)/7 = 3.5/7 = 0.5 anger; (4*0.05 + 3*0.7)/7 = 2.3/7 neutral.
        _turn("overlap", speaker="customer", locale="en-US", text="Why was I billed twice?", start_ms=1000, end_ms=5000),
        # Agent turn: never attributed.
        _turn("agent-1", speaker="agent", locale="en-US", text="Let me check.", start_ms=1000, end_ms=5000),
        # Non-EN/FR customer locale: suppressed.
        _turn("vi-1", speaker="customer", locale="vi-VN", text="Cam on.", start_ms=1000, end_ms=5000),
        # Uncertain-only overlap: emotion=None, emotion_state="uncertain".
        _turn("unc-1", speaker="customer", locale="fr-FR", text="Peut-etre.", start_ms=11000, end_ms=14000),
        # Only no-speech/skipped overlap: no_speech_window.
        _turn("none-1", speaker="customer", locale="en-GB", text="...", start_ms=17000, end_ms=21000),
        # Point turn inside long CLI segment [30, 60] and short [32, 34]: equal unit weight (1.0 each).
        _turn("point-1", speaker="customer", locale="en", text="Okay", start_ms=33000, end_ms=33000),
        # Turn AFTER short [32, 34] still inside long [30, 60] (active-window sweep must keep [30, 60]).
        _turn("cli-tail", speaker="customer", locale="en-US", text="That works now.", start_ms=40000, end_ms=45000),
    ]
    assert _post_turns(client, headers["agent"], sid, turns).status_code == 200

    res = client.get(f"/api/sessions/{sid}/transcripts", headers=headers["qa"]).json()
    by_id = {t["client_turn_id"]: t for t in res["turns"]}

    assert by_id["overlap"]["emotion"] == "anger"
    assert by_id["overlap"]["emotion_state"] == "emotion"
    assert by_id["overlap"]["emotion_note"] is None
    assert by_id["overlap"]["emotion_confidence"] == pytest.approx(0.5, abs=1e-6)

    assert by_id["agent-1"]["emotion"] is None
    assert by_id["agent-1"]["emotion_confidence"] is None
    assert by_id["agent-1"]["emotion_state"] is None
    assert by_id["agent-1"]["emotion_note"] == "agent_channel"

    assert by_id["vi-1"]["emotion"] is None
    assert by_id["vi-1"]["emotion_confidence"] is None
    assert by_id["vi-1"]["emotion_state"] is None
    assert by_id["vi-1"]["emotion_note"] == "non_ser_locale"

    assert by_id["unc-1"]["emotion"] is None
    assert by_id["unc-1"]["emotion_state"] == "uncertain"
    assert by_id["unc-1"]["emotion_confidence"] == pytest.approx(0.5, abs=1e-6)
    assert by_id["unc-1"]["emotion_note"] is None

    assert by_id["none-1"]["emotion"] is None
    assert by_id["none-1"]["emotion_confidence"] is None
    assert by_id["none-1"]["emotion_state"] is None
    assert by_id["none-1"]["emotion_note"] == "no_speech_window"

    # Point turn at 33s averages [30,60] (happiness 0.9, sadness 0.04) and [32,34] (happiness 0.05, sadness 0.8) -> happiness 0.475 vs sadness 0.42
    assert by_id["point-1"]["emotion"] == "happiness"
    assert by_id["point-1"]["emotion_state"] == "emotion"
    assert by_id["point-1"]["emotion_confidence"] == pytest.approx(0.475, abs=1e-6)

    # Tail turn at 40-45s still aligns with [30, 60] long segment.
    assert by_id["cli-tail"]["emotion"] == "happiness"
    assert by_id["cli-tail"]["emotion_state"] == "emotion"
    assert by_id["cli-tail"]["emotion_confidence"] == pytest.approx(0.9, abs=1e-6)


def test_align_transcript_turns_zero_prob_guard_and_unsorted_input():
    zero_event = EmotionEvent(
        session_id="s1",
        start_s=0.0,
        end_s=6.0,
        state="emotion",
        emotion="neutral",
        confidence=0.0,
        prob_anger=0.0,
        prob_happiness=0.0,
        prob_neutral=0.0,
        prob_sadness=0.0,
    )
    valid_event = EmotionEvent(
        session_id="s1",
        start_s=10.0,
        end_s=16.0,
        state="emotion",
        emotion="sadness",
        confidence=0.85,
        prob_anger=0.05,
        prob_happiness=0.05,
        prob_neutral=0.05,
        prob_sadness=0.85,
    )
    t_later = TranscriptTurn(
        id=2,
        session_id="s1",
        client_turn_id="t2",
        speaker="customer",
        locale="en-US",
        text="Later",
        start_ms=11000,
        end_ms=12000,
        is_final=True,
    )
    t_zero = TranscriptTurn(
        id=1,
        session_id="s1",
        client_turn_id="t1",
        speaker="customer",
        locale="en-US",
        text="Zero probs",
        start_ms=1000,
        end_ms=3000,
        is_final=True,
    )

    # Passing turns unsorted still returns results aligned with input order without ZeroDivisionError.
    res = align_transcript_turns([t_later, t_zero], [zero_event, valid_event])
    assert res[0]["emotion"] == "sadness"
    assert res[0]["emotion_state"] == "emotion"
    assert res[1] == {
        "emotion": None,
        "emotion_confidence": None,
        "emotion_state": None,
        "emotion_note": "no_speech_window",
    }


def test_ingest_transcripts_exact_4999_boundary_with_duplicates(client: TestClient, headers):
    sid = new_session(client, headers["agent"], "Boundary 4999")
    for start in range(0, 4999, 500):
        count = min(500, 4999 - start)
        batch = [
            _turn(f"b-{start + i}", start_ms=(start + i) * 10, end_ms=(start + i) * 10 + 5)
            for i in range(count)
        ]
        assert _post_turns(client, headers["agent"], sid, batch).status_code == 200

    # 4,999 + 2 new -> 409
    assert _post_turns(
        client,
        headers["agent"],
        sid,
        [_turn("new-1", start_ms=60000, end_ms=60005), _turn("new-2", start_ms=60010, end_ms=60015)],
    ).status_code == 409

    # 4,999 + [1 existing duplicate, 1 new] -> 200, transcript_count == 5000
    ok_resp = _post_turns(
        client,
        headers["agent"],
        sid,
        [_turn("b-0", start_ms=0, end_ms=5), _turn("new-1", start_ms=60000, end_ms=60005)],
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json() == {"ingested": 1, "duplicates_skipped": 1, "transcript_count": 5000}


def test_align_transcript_turns_5000_by_1000_differential_oracle():
    from app.analysis import LABELS, SPEECH_STATES

    events = [
        EmotionEvent(
            session_id="s",
            start_s=float(i * 2),
            end_s=float(i * 2 + 6),
            state="no-speech" if i % 17 == 0 else ("uncertain" if i % 19 == 0 else "emotion"),
            emotion=None if i % 17 == 0 or i % 19 == 0 else LABELS[i % 4],
            confidence=None if i % 17 == 0 or i % 19 == 0 else 0.7,
            prob_anger=None if i % 17 == 0 else (0.25 if i % 19 == 0 else (0.7 if i % 4 == 0 else 0.1)),
            prob_happiness=None if i % 17 == 0 else (0.25 if i % 19 == 0 else (0.7 if i % 4 == 1 else 0.1)),
            prob_neutral=None if i % 17 == 0 else (0.25 if i % 19 == 0 else (0.7 if i % 4 == 2 else 0.1)),
            prob_sadness=None if i % 17 == 0 else (0.25 if i % 19 == 0 else (0.7 if i % 4 == 3 else 0.1)),
        )
        for i in range(1000)
    ]
    # Add out-of-order long [0, 30] and short [2, 4] segments
    events.insert(20, EmotionEvent(
        session_id="s", start_s=0.0, end_s=30.0, state="emotion", emotion="happiness", confidence=0.9,
        prob_anger=0.03, prob_happiness=0.9, prob_neutral=0.04, prob_sadness=0.03,
    ))
    events.insert(5, EmotionEvent(
        session_id="s", start_s=2.0, end_s=4.0, state="emotion", emotion="sadness", confidence=0.85,
        prob_anger=0.05, prob_happiness=0.05, prob_neutral=0.05, prob_sadness=0.85,
    ))

    locales = ["en-US", "fr-FR", "vi-VN"]
    turns = [
        TranscriptTurn(
            id=idx + 1,
            session_id="s",
            client_turn_id=f"turn-{idx}",
            speaker="agent" if idx % 3 == 0 else "customer",
            locale=locales[idx % 3],
            text=f"Turn {idx}",
            start_ms=idx * 400,
            end_ms=idx * 400 if idx % 13 == 0 else idx * 400 + 700,
            is_final=True,
        )
        for idx in ((i * 7919) % 5000 for i in range(5000))
    ]

    got = align_transcript_turns(turns, events)
    speech = [e for e in events if e.state in SPEECH_STATES and e.prob_anger is not None]
    for i, turn in enumerate(turns):
        if turn.speaker == "agent":
            assert got[i]["emotion_note"] == "agent_channel"
            continue
        if turn.locale.split("-", 1)[0].lower() not in ("en", "fr"):
            assert got[i]["emotion_note"] == "non_ser_locale"
            continue
        ts, te = turn.start_ms / 1000.0, turn.end_ms / 1000.0
        mass = {lb: 0.0 for lb in LABELS}
        total_w = 0.0
        has_em = False
        for ev in speech:
            if ts == te:
                if not (ev.start_s <= ts <= ev.end_s):
                    continue
                w = 1.0
            else:
                w = min(te, ev.end_s) - max(ts, ev.start_s)
                if w <= 0:
                    continue
            total_w += w
            has_em = has_em or ev.state == "emotion"
            for lb in LABELS:
                mass[lb] += w * float(getattr(ev, f"prob_{lb}"))
        if total_w <= 0 or sum(mass.values()) <= 0:
            assert got[i]["emotion_note"] == "no_speech_window"
        else:
            wp = {lb: mass[lb] / total_w for lb in LABELS}
            best = max(LABELS, key=wp.__getitem__)
            assert got[i]["emotion_state"] == ("emotion" if has_em else "uncertain")
            assert got[i]["emotion"] == (best if has_em else None)
            assert got[i]["emotion_confidence"] == pytest.approx(wp[best], abs=1e-12)


def test_align_transcript_turns_bounds_the_work_of_heavily_overlapping_windows():
    """Thousands of windows over the same moment must not turn one read into minutes of CPU."""
    events = [
        SimpleNamespace(start_s=i * 0.0005, end_s=60 + i * 0.0005, state="emotion",
                        prob_anger=0.7, prob_happiness=0.1, prob_neutral=0.1, prob_sadness=0.1)
        for i in range(20_000)
    ]
    turns = [
        TranscriptTurn(id=i + 1, session_id="s", client_turn_id=f"t{i}", speaker="customer", locale="en-US",
                       text="x", start_ms=30_000 + i, end_ms=31_000 + i, is_final=True)
        for i in range(500)
    ]
    res = align_transcript_turns(turns, events)
    assert res[0]["emotion"] == "anger"  # turns within the limit are aligned as usual
    assert res[-1]["emotion_note"] == "no_speech_window"  # past it, the windows are no longer read
