# MTKD4SER Enterprise Backend (FastAPI + PostgreSQL)

Edge AI Speech Emotion Recognition backend (emotion metadata + optional opt-in transcripts; raw audio stays on-device):
- **JWT auth and 3-role RBAC** (`agent`, `qa`, `admin`).
- **Session, emotion-timeline, and opt-in transcript ingestion.** Clients post lightweight JSON windows and (when opted in) on-device transcript turns; audio never leaves the device.
- **Automated escalation alerts.** Configurable consecutive-window rules, pushed live over the WebSocket `/ws/alerts`.
- **QA review, analytics overview and CSV export.**

Clients:
- **Chrome extension** (`chrome-extension/`, "Enterprise Sync" section of the side panel): posts each analysed window during a live call. Windows that fail to send are kept and resent in order, and a panel closed mid-call resumes its session when reopened. Its default server is `http://localhost:8000`, hence the `http://localhost/*` host permission in `manifest.json` (next to the older `http://127.0.0.1/*` one used by `serve_extension.py`).
- **CLI** (`python predict_video.py <file> --sync-url http://localhost:8000 --email <agent>`, code in `mtkd4ser/cli_sync.py`): uploads a finished file's timeline. The password comes from `$MTKD_API_PASSWORD` or a terminal prompt (never a flag, which `ps` and the shell history would show); `$MTKD_API_URL` and `$MTKD_API_EMAIL` can replace the flags. It signs in before the analysis, and signs in again once if that token has died by the time it uploads (the server restarted, or the analysis outlived `JWT_EXPIRE_MINUTES`). Each session request (create, upload, complete) is tried up to 3 times on a network error or 5xx; files longer than 24 h are not synced. Once it receives a session ID, it tries to complete the session even after a failed upload or a Ctrl-C (one quick attempt). Completion is best effort.
- **QA dashboard** (`dashboard/`, React): sessions, timelines, QA reviews, live alerts, user and rule administration. `cd dashboard && npm install && npm run dev`, then open `http://localhost:5173`.

Both recording clients refuse plain `http://` to anything but this machine, so passwords and tokens never cross a network unencrypted: put a remote server behind `https://`. The CLI also ignores `$http_proxy` for that local traffic.

## Quick start

Requires Python ≥ 3.10 and Docker.

```bash
# 1. Start PostgreSQL (from the repo root). It listens on 127.0.0.1:5433.
docker compose up -d --wait postgres

# 2. Install and run the API (from backend/)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # then set JWT_SECRET, and ADMIN_EMAIL/ADMIN_PASSWORD or SEED_DEMO_DATA=true
uvicorn app.main:app --reload --port 8000 --ws-max-size 65536 --no-proxy-headers --no-access-log
```

Interactive OpenAPI docs: set `API_DOCS=true` in `.env`, then open `http://localhost:8000/docs`.

Run the tests (they use a temporary SQLite database, not PostgreSQL):

```bash
cd backend && pytest -q
```

## Configuration

`backend/.env` (read from the directory uvicorn runs in) or environment variables, which take precedence. The tests ignore both.

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://mtkd4ser:mtkd4ser_dev@localhost:5433/mtkd4ser` | Must match the `POSTGRES_*` values docker compose uses (repo-root `.env`, or its defaults). |
| `JWT_SECRET` | random at each start | At least 32 characters. Without it, every login ends when the server restarts. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | empty | First admin, created at startup when the database has no active admin. Set both or neither. The email must be one the login form accepts (not `@localhost`, `.local`, `.test`), or startup fails. Without it (or the demo seed) nobody can log in. Used only on that first start: change the password from the dashboard, then remove `ADMIN_PASSWORD` from `.env`. |
| `SEED_DEMO_DATA` | `false` | Creates the demo accounts below and three sample sessions. For local demos only. |
| `API_DOCS` | `false` | Serves the interactive API docs at `/docs` and `/redoc`. For development only: they list every endpoint. |
| `ALLOWED_HOSTS` | `localhost`, `127.0.0.1`, `[::1]` | Host names the API answers to; any other `Host` header gets 400. This stops a web page that points its own domain at 127.0.0.1 (DNS rebinding) from using the API. Add the server's name or LAN address when clients reach it another way (e.g. a demo over the network). |
| `CORS_ORIGINS` | `localhost:5173`, `127.0.0.1:5173` | Dashboard origins. Chrome-extension origins are always allowed; they still need a token. |
| `JWT_EXPIRE_MINUTES` | `480` | Access-token lifetime (8 h, one shift). |
| `REPORT_TIMEZONE` | `Asia/Ho_Chi_Minh` | Time zone used to group sessions into days in the analytics overview. |

At startup the server creates missing tables, the default alert rule ("Sustained Anger Escalation": 2 anger windows in a row at ≥ 0.65) and the bootstrap admin. Tables are created with `create_all`. There are no migrations yet: after a schema change, reset the database with `docker compose down -v`. Run one worker. Live alerts are kept in memory per process, so with several workers a supervisor only gets the alerts of the worker its socket landed on. Without `JWT_SECRET` each worker would also make up its own secret, and tokens would fail on the other workers.

## Demo accounts (only with `SEED_DEMO_DATA=true`)

The passwords are public, so never enable seeding on a server other people can reach (for example uvicorn with `--host 0.0.0.0`). While seeding is on, each start re-enables any demo account that still has its public password, even one an admin disabled; to keep one off, change its password. Users change their own password from the dashboard (sidebar, "Change password", which calls `POST /api/auth/me/password`), and an admin can reset someone else's forgotten one (Admin page, "Reset password", which sends `password` in `PATCH /api/auth/users/{id}`; not for their own account, which needs the current password. This only stops a stolen admin token from locking the real admin out: while it is valid it can still create another admin, and admin actions on users are not audited yet). The user list (`GET /api/auth/users`) is admin-only. Either way every existing session of that account is signed out.

- **Admin:** `admin@mtkd4ser.com` / `admin123` (unless `ADMIN_EMAIL` is that same address: the bootstrap admin is created first, with `ADMIN_PASSWORD`)
- **QA supervisor:** `qa@mtkd4ser.com` / `qa123456`
- **Agent (EN/FR):** `agent@mtkd4ser.com` / `agent123`
- **Agent (FR):** `agent2@mtkd4ser.com` / `agent123`

## Event contract

`POST /api/sessions` takes `{"title", "language", "source", "client_key"}`. `client_key` is optional, one per call (the extension sends `chrome:<capture start>`, the CLI `cli:<random uuid>` per run): if the agent already has a session with that key, it is returned with 200 instead of creating another. So a client whose first answer was lost, or a second side panel on the same call, can safely ask again.

`POST /api/sessions/{id}/events` takes `{"events": [...]}`, 1–2000 windows per call. Each window is one entry of the extension's timeline (`chrome-extension/timeline.js`):

| Field | Timeline entry | Notes |
|---|---|---|
| `start_s`, `end_s` | `start`, `end` | Seconds since the session started, `end_s > start_s`. |
| `state` | `state` | `emotion`, `uncertain`, `no-speech` or `skipped` (model busy or failed). |
| `emotion` | `label` | Required for `emotion`; must be absent otherwise. |
| `probs` | `raw`, as `{"anger": raw[0], "happiness": raw[1], "neutral": raw[2], "sadness": raw[3]}` | All four labels, each in [0, 1]. Required for `emotion` and `uncertain`; absent for `no-speech` and `skipped`. |
| `confidence` | — | Optional, `emotion` windows only: the probability of `emotion` in this window. Defaults to `probs[emotion]`. |

Behaviour:
- Only agents create sessions, and only for themselves. Only the agent who recorded a call adds windows to it; an admin may also end (complete) any session; QA reads but never writes. Nobody reviews their own session or acknowledges their own alert (this matters for an agent later promoted to QA).
- A window with the same `start_s` and `end_s` as a stored one is skipped (`duplicates_skipped`), so a batch can safely be retried.
- A completed session accepts no more windows (409), and a session holds at most 43,200 windows (24 h at a 2 s stride; 409 beyond).
- Shares count each speech window (`emotion` or `uncertain`) for the top class of its `probs`, weighted by its length in seconds. Extension windows are all 6 s, so this is the extension's own per-window summary; for the CLI's uneven segments it matches `predict_video.py`'s duration-weighted summary. `speech_s` is the union of speech windows, since windows overlap.
- An alert rule fires once per run of at least `consecutive_windows` windows in a row that are `emotion`, the rule's emotion, and at least `min_confidence`. The alert covers the run's first `consecutive_windows` windows; its `confidence` is that of the last of them. Any other analysed window ends the run, and so does a gap of more than 6 s with no window at all, not even a `skipped` one (the CLI sends only speech segments, so utterances minutes apart are not consecutive); `skipped` windows are ignored. A session gets at most 20 alerts per rule (`MAX_ALERTS_PER_RULE_PER_SESSION`): it is flagged either way. The cap bounds one session; it does not stop an agent token (or a stolen one) from opening many sessions, each with its own alerts (see "Known limits"; deactivate the account to stop it).
- Windows posted in time order give the same alerts however they are batched. A late or retried window never alerts a run a second time. A late window that falls inside an alerted run and breaks it (say a `neutral` one) creates no alert by itself; the part after it alerts once it gains new windows, as it would have in order.
- Rule changes (including re-activating a rule) are evaluated when new windows arrive: a run that gains a new window is judged whole by the current rule, and its alert points at its first `consecutive_windows` windows. Runs that gain no new window are never re-evaluated.
- Client rules (the alert guarantees above rely on them): post a session's batches in time order with at most one request in flight; retry network errors and 5xx responses before later batches. The extension also retries 429. For 401, sign in again. Fix or drop other refused batches. Call `/complete` after the last batch succeeds or when giving up. If completion fails, the recording agent or an admin can end the session from the dashboard (session page, "Mark Call as Ended"); QA reviews need a completed session. A missing window cannot break a run, so a later batch that overtakes an earlier one can raise an alert that in-order delivery would not.
- Errors: every 422 returns `detail` as a list of `{loc, msg, type}`; every other error returns `detail` as a string (an unexpected 5xx may not be JSON). Request bodies over 2 MB (64 KB under `/api/auth/`) get 413.

## Transcript contract (opt-in)

`POST /api/sessions/{id}/transcripts` takes `{"turns": [...]}` (1–500 turns per batch, max 5,000 turns per active session, agent owner only). Each turn carries `client_turn_id`, `speaker` (`"customer"` | `"agent"`), BCP-47 `locale`, non-blank `text`, integer `start_ms` / `end_ms` (`0 <= start_ms <= end_ms <= 86_400_000`), and `is_final`. Retries with the same `client_turn_id` are deduplicated (`duplicates_skipped`), and transcripts never mutate `EmotionEvent`, session metrics, or alerts.

`GET /api/sessions/{id}/transcripts` (accessible to the recording agent, QA, and admins; supports `speaker`, `q`, `limit`, `offset`) performs read-time overlap-weighted alignment of the requested page against `emotion` / `uncertain` windows for EN/FR `customer` turns, keeps `agent` turns (`emotion_note="agent_channel"`) and non-EN/FR customer locales (`emotion_note="non_ser_locale"`) unattributed, and stops looking at windows after `MAX_ALIGN_CHECKS` comparisons (only reached when thousands of windows overlap; later turns get `no_speech_window`), and returns `transcript_count` on session summaries via `COUNT(*)`. The search text `q` is a query parameter, so uvicorn's access log would record searched names and numbers: `--no-access-log` in the start command turns that log off. A reverse proxy in front of the server has its own access log: leave the query string out of it too.

The CSV export (`GET /api/analytics/export.csv`, QA and admin) is UTF-8 with a BOM and quotes every field; times are UTC (`started_at_utc`: when the server created the session, so the upload time for a command-line file or a call synced after an outage), while the dashboard's daily trend counts days in `REPORT_TIMEZONE`. Text that starts (after any spaces) with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, and so does a `=`, `+`, `-` or `@` right after a `;`, tab or line break (where spreadsheets in fr/vi locales start a new cell), so spreadsheets don't run it as a formula.

## Live alerts

Connect to `ws://localhost:8000/ws/alerts`, from an origin in `CORS_ORIGINS` (or from a client that sends no `Origin`), then send `{"type": "auth", "token": "<access token>"}` within 5 s. QA and admin accounts get `{"type": "ready"}`, then `{"type": "alert", "data": {...}}` for every new alert and `{"type": "ack", "data": {"id": ...}}` when one is acknowledged. Other users are disconnected with code 1008. The token goes in a message, not the URL, so it never appears in access logs. The token is checked again before every alert, so a socket whose token expired or was revoked, or whose user was demoted or disabled, is closed with 1008 instead of receiving it. Sockets that have not authenticated yet are capped at 5 per client address and 100 in total; past that, new ones are closed with 1013 (try again later), so one machine cannot take every slot and lock supervisors out. The cap is per exact address: an attacker with many addresses (e.g. an IPv6 /64) can still fill the 100, like the login throttle above.

## Security notes

- **Tokens** last `JWT_EXPIRE_MINUTES` (8 h, one shift). Each request re-reads the user, so a role change, deactivation, password change or `POST /api/auth/logout` revokes every token of that account at once. Tokens carry no device id, so logging out signs the account out everywhere (dashboard and extension).
- **Sign-in throttling:** after 5 failed sign-ins for one email from one client address, or 20 from one address, that client gets 429 (with `Retry-After`) for up to 15 minutes, before any password is hashed. Keyed per address so a stranger cannot lock a real user out; for the same reason there is no account-wide limit, so guessing from many addresses is slowed only per address. Password changes are throttled the same way (per user). Kept in memory per process, like the live alerts. The client address is the TCP peer. By default uvicorn would instead believe an `X-Forwarded-For` header on any connection from 127.0.0.1, so anyone reaching the server through a local tunnel (`ssh -L`, IDE port forwarding) could pick a fresh address for every guess; `--no-proxy-headers` in the start command turns that off. Behind a real reverse proxy that sets the header, replace it with `--forwarded-allow-ips <proxy address>` (never a wildcard). Behind one shared NAT address, 20 failures lock the whole office out for up to 15 minutes. Limits are per exact address, so an attacker with many addresses (for example a whole IPv6 /64) gets a fresh budget per address.
- **Trust boundary:** session events come from the agent's own client (extension or CLI). The server checks their shape, but an agent with their own token can send made-up windows for their own sessions. Emotion metrics and alerts are therefore evidence for QA review, not tamper-proof records.
- **Dashboard token storage:** the dashboard keeps its token in `localStorage` so a reload keeps the user signed in. Any script running on the dashboard's origin could read it; React escapes all rendered text and the build has no third-party runtime scripts, but a production deployment should also serve a Content-Security-Policy (`script-src 'self'; connect-src <api> <ws>`).

## Known limits of this version

Fine for a team-sized deployment; to fix before a large one.

- One worker process (see above).
- The session and alert lists come in pages (`limit`, default 100 and at most 500, and `offset`; the dashboard has "Load more"), but the analytics overview and the CSV export still read every matching session, so they slow down with many thousands of sessions.
- The dashboard loads at most 500 open alerts; its badge shows "500+" while that list is full, and after acknowledgements it counts down from 500 until the list is next refreshed (every 60 s).
- Pages are by position (`offset`), so with the dominant-emotion filter a live session whose emotion changes between two "Load more" clicks can shift a row out of view until the list is reloaded.
- Synced sessions and transcripts are kept until someone deletes them, and there is no API or dashboard control for that. For an erasure request, delete the row in `sessions` with SQL: its windows, transcript, alerts and reviews go with it.
- There is no per-account quota or rate limit on sessions, beyond the 43,200-window cap per session. An agent token, or a stolen one, can therefore open session after session and raise up to 20 alerts per rule in each, all pushed live to supervisors; deactivating the account stops it at once.
- If the CLI loses all creation responses or is interrupted during creation, the session may already exist. Check Call Sessions before retrying. The recording agent or an admin can end a stranded call.
- The extension keeps one pending call. It retries that call first, then syncs the current live call. Calls that start and finish while an earlier call is still pending are missed: the panel says so during the call and after it, so the agent can export the timeline.
- A session's `started_at` is when the server received it, so a call synced after an outage is dated by its sync time (e.g. the next morning) in the trend chart, the session order and the CSV.
- A pending call must be synced by its original agent on the original server. If that account or server becomes unavailable, sign out and choose **Discard pending sync** twice. This permanently drops unsent windows. End any stranded session on the dashboard.
- While the server is unreachable, the extension keeps the call's unsent windows and the keys of every window already sent in `chrome.storage.local` (10 MB). Only a very long call offline could fill it; a failed save is not reported, so closing the panel then loses the unsent windows.
- The 64 KB WebSocket message limit comes from uvicorn's `--ws-max-size 65536` in the start command above; started without it, uvicorn accepts messages up to 16 MiB before authentication.
- The session page reloads and redraws every window every 5 s while a call is live; for calls of several hours it gets slow (no paging of the per-window table yet).
- The dashboard does not check that `VITE_API_URL` uses https (the extension and the CLI do): build it against an https API when it runs anywhere but this machine.
- The PostgreSQL password defaults to `mtkd4ser_dev` (docker-compose.yml, `DATABASE_URL`); that is safe only because the database listens on 127.0.0.1. Set `POSTGRES_PASSWORD` and `DATABASE_URL` before running it anywhere else.
