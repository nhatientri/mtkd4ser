"""Session metrics and alert-rule evaluation over a session's emotion windows.

Kept apart from the HTTP layer so the API and the demo seed compute exactly the same numbers.

Definitions (they mirror the Chrome extension, chrome-extension/timeline.js and smoothing.js):
- A *speech window* has state "emotion" or "uncertain" (the extension's speech gate passed).
- Each speech window counts towards the shares with the top class of its raw probabilities, like
  `Timeline.summary()` (the API requires all four probabilities on every speech window).
- `speech_s` is the length of the union of speech windows. Windows overlap (6 s every 2 s), so
  summing their lengths would count the same audio about three times.
- An alert rule fires once per *run*: at least `consecutive_windows` analysed windows in a row whose
  state is "emotion", whose label is the rule's emotion and whose confidence is at least the rule's
  minimum. Any other analysed window (another emotion, low confidence, "uncertain", "no-speech")
  ends the run. "skipped" windows (model still busy) were never analysed and are ignored.
  A gap of more than `MAX_RUN_GAP_S` with no window at all also ends the run: the CLI sends only
  its speech segments (no "no-speech" windows), so two angry utterances minutes apart are not
  "consecutive". Extension windows overlap, so they never leave such a gap.
"""

from collections.abc import Sequence
from typing import get_args

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Alert, AlertRule, CallSession, EmotionEvent, TranscriptTurn
from app.schemas import EmotionLabel

LABELS = get_args(EmotionLabel)  # ("anger", "happiness", "neutral", "sadness"), one source of truth
SPEECH_STATES = ("emotion", "uncertain")
MAX_RUN_GAP_S = 6.0  # one extension window of audio nobody analysed


def union_length(intervals: Sequence[tuple[float, float]]) -> float:
    total = 0.0
    cur_start: float | None = None
    cur_end = 0.0
    for start, end in sorted(intervals):
        if cur_start is None or start > cur_end:
            if cur_start is not None:
                total += cur_end - cur_start
            cur_start, cur_end = start, end
        else:
            cur_end = max(cur_end, end)
    if cur_start is not None:
        total += cur_end - cur_start
    return total


def recompute_session_metrics(sess: CallSession, events: Sequence[EmotionEvent]) -> None:
    """Recompute duration, speech time, shares and overall emotion from all of a session's windows."""
    if events:
        sess.duration_s = max(sess.duration_s, max(e.end_s for e in events))
    speech = [e for e in events if e.state in SPEECH_STATES]
    sess.speech_s = min(union_length([(e.start_s, e.end_s) for e in speech]), sess.duration_s)

    # Each speech window votes for its top class with its length in seconds, so a CLI file's long
    # and short segments count like predict_video.py's own summary (extension windows are all 6 s).
    seconds = {label: 0.0 for label in LABELS}
    mass = {label: 0.0 for label in LABELS}  # tie-break: probability x seconds given to each label
    for ev in speech:  # the API requires all four probabilities on a speech window
        probs = [getattr(ev, f"prob_{label}") for label in LABELS]
        i = probs.index(max(probs))  # the first maximum wins, like the extension's argmax
        length = ev.end_s - ev.start_s
        seconds[LABELS[i]] += length
        mass[LABELS[i]] += probs[i] * length
    total = sum(seconds.values())

    for label in LABELS:  # anger_share, happiness_share, ...
        setattr(sess, f"{label}_share", seconds[label] / total if total else 0.0)
    sess.overall_emotion = (
        # Most seconds, then most probability; max() keeps the first label on a full tie.
        max(LABELS, key=lambda lb: (seconds[lb], mass[lb])) if total else None
    )


def _matches(ev: EmotionEvent, rule: AlertRule) -> bool:
    return (
        ev.state == "emotion"
        and ev.emotion == rule.emotion
        and ev.confidence is not None
        and ev.confidence >= rule.min_confidence
    )


def find_alert_runs(events: Sequence[EmotionEvent], rule: AlertRule) -> list[list[EmotionEvent]]:
    """Every run of at least `consecutive_windows` matching windows in a row, whole, in time order."""
    k = rule.consecutive_windows
    runs: list[list[EmotionEvent]] = []
    run: list[EmotionEvent] = []
    last_end: float | None = None  # end of the previous window of any state, skipped ones included
    for ev in sorted(events, key=lambda e: (e.end_s, e.start_s)):  # window order
        if last_end is not None and ev.start_s - last_end > MAX_RUN_GAP_S:  # no window at all here
            if len(run) >= k:
                runs.append(run)
            run = []
        last_end = ev.end_s if last_end is None else max(last_end, ev.end_s)
        if ev.state == "skipped":
            continue
        if _matches(ev, rule):
            run.append(ev)
        else:
            if len(run) >= k:
                runs.append(run)
            run = []
    if len(run) >= k:
        runs.append(run)
    return runs


# At most this many alerts per rule and session. A real call rarely needs more, and the cap stops a
# client (or a stolen agent token) from flooding supervisors with thousands of alerts: the session
# is flagged either way, and its windows stay available for review.
MAX_ALERTS_PER_RULE_PER_SESSION = 20


def evaluate_alert_rules(
    db: Session,
    sess: CallSession,
    events: Sequence[EmotionEvent],
    new_events: Sequence[EmotionEvent],
) -> list[Alert]:
    """Create the alerts of every active rule that has a new qualifying run; returns the new alerts.

    A run gets one alert, located at its first `consecutive_windows` windows. Two guards keep that
    true when windows arrive late (a retried batch):
    - a run that already contains the start of an alert for the same rule is not alerted again,
      even if late windows have since extended it backwards;
    - only runs that contain at least one window from this batch are considered, so a rule edited
      or re-activated mid-session never fires on old windows alone; a run that gains a new window is
      judged whole by the current rule.
    Windows posted in time order therefore give the same alerts however they are batched. A window
    not yet received cannot break a run, so clients must post a session's batches in order, one at
    a time (see the README's client rules).
    """
    rules = db.scalars(select(AlertRule).where(AlertRule.is_active.is_(True))).all()
    if not rules or not new_events:
        return []

    new_ids = {id(e) for e in new_events}
    alert_starts: dict[str | None, set[float]] = {}
    for a in db.scalars(select(Alert).where(Alert.session_id == sess.id)).all():
        alert_starts.setdefault(a.rule_id, set()).add(a.window_start_s)

    created: list[Alert] = []
    for rule in rules:
        starts = alert_starts.setdefault(rule.id, set())
        for run in find_alert_runs(events, rule):
            if not any(id(e) in new_ids for e in run):
                continue
            if any(e.start_s in starts for e in run):
                continue
            if len(starts) >= MAX_ALERTS_PER_RULE_PER_SESSION:
                break
            first = run[: rule.consecutive_windows]
            starts.add(first[0].start_s)
            alert = Alert(
                session=sess,  # sets session_id, and alert_out reads the session
                rule_id=rule.id,
                agent_id=sess.agent_id,
                emotion=rule.emotion,
                confidence=float(first[-1].confidence or 0.0),
                window_start_s=first[0].start_s,
                window_end_s=first[-1].end_s,
                acknowledged=False,
            )
            db.add(alert)
            sess.flagged = True
            created.append(alert)
    return created


def align_transcript_turns(turns: Sequence[TranscriptTurn], events: Sequence[EmotionEvent]) -> list[dict]:
    """Align transcript turns to speech emotion windows using an O(N + M) active-window sweep.

    Returns one dict per input turn (in the same order as `turns`) with keys:
    `emotion`, `emotion_confidence`, `emotion_state`, `emotion_note`.
    """
    if not turns:
        return []

    speech_events = [
        e
        for e in sorted(events, key=lambda x: (x.start_s, x.end_s))
        if (
            e.state in SPEECH_STATES
            and e.prob_anger is not None
            and e.prob_happiness is not None
            and e.prob_neutral is not None
            and e.prob_sadness is not None
        )
    ]

    results: list[dict] = [{} for _ in turns]
    indexed_turns = sorted(
        enumerate(turns),
        key=lambda item: (item[1].start_ms, item[1].end_ms, item[1].id or 0),
    )

    active: list[EmotionEvent] = []
    idx = 0
    n_events = len(speech_events)

    for orig_idx, turn in indexed_turns:
        turn_start_s = turn.start_ms / 1000.0
        turn_end_s = turn.end_ms / 1000.0

        while idx < n_events and speech_events[idx].start_s <= turn_end_s:
            active.append(speech_events[idx])
            idx += 1
        active = [ev for ev in active if ev.end_s >= turn_start_s]

        if turn.speaker == "agent":
            results[orig_idx] = {
                "emotion": None,
                "emotion_confidence": None,
                "emotion_state": None,
                "emotion_note": "agent_channel",
            }
            continue

        lang_prefix = turn.locale.split("-", 1)[0].lower()
        if lang_prefix not in ("en", "fr"):
            results[orig_idx] = {
                "emotion": None,
                "emotion_confidence": None,
                "emotion_state": None,
                "emotion_note": "non_ser_locale",
            }
            continue

        mass = {label: 0.0 for label in LABELS}
        total_weight = 0.0
        has_emotion = False
        is_point = turn_end_s == turn_start_s

        for ev in active:
            if is_point:
                if ev.start_s <= turn_start_s <= ev.end_s:
                    weight = 1.0
                else:
                    continue
            else:
                weight = min(turn_end_s, ev.end_s) - max(turn_start_s, ev.start_s)
                if weight <= 0:
                    continue
            total_weight += weight
            if ev.state == "emotion":
                has_emotion = True
            for label in LABELS:
                mass[label] += weight * float(getattr(ev, f"prob_{label}"))

        if total_weight <= 0 or sum(mass.values()) <= 0:
            results[orig_idx] = {
                "emotion": None,
                "emotion_confidence": None,
                "emotion_state": None,
                "emotion_note": "no_speech_window",
            }
            continue

        w_probs = {label: mass[label] / total_weight for label in LABELS}
        best_label = max(LABELS, key=w_probs.__getitem__)
        conf = w_probs[best_label]
        if has_emotion:
            results[orig_idx] = {
                "emotion": best_label,
                "emotion_confidence": conf,
                "emotion_state": "emotion",
                "emotion_note": None,
            }
        else:
            results[orig_idx] = {
                "emotion": None,
                "emotion_confidence": conf,
                "emotion_state": "uncertain",
                "emotion_note": None,
            }

    return results
