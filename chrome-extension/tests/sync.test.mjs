import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SYNC_URL,
  EnterpriseSyncClient,
  MAX_TRANSCRIPT_BATCH_BYTES,
  MAX_TRANSCRIPTS_PER_BATCH,
  SyncError,
  checkServerUrl,
  chunkTurnBatches,
  loadSyncConfig,
  pendingEvents,
  pendingTurns,
  saveSyncConfig,
  timelineEntryToEvent,
  turnToPayload,
} from "../sync.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return body === undefined ? "" : JSON.stringify(body);
    },
  };
}

test("timelineEntryToEvent converts emotion state using raw window probs and label probability", () => {
  const entry = {
    start: 0,
    end: 6,
    state: "emotion",
    label: "neutral",
    raw: [0.8, 0.1, 0.05, 0.05],
    smoothed: [0.16, 0.1, 0.64, 0.1],
  };
  assert.deepEqual(timelineEntryToEvent(entry), {
    start_s: 0,
    end_s: 6,
    state: "emotion",
    emotion: "neutral",
    confidence: 0.05,
    probs: {
      anger: 0.8,
      happiness: 0.1,
      neutral: 0.05,
      sadness: 0.05,
    },
  });

  const rawOnly = timelineEntryToEvent({
    start: 2,
    end: 8,
    state: "emotion",
    label: "happiness",
    raw: [0.1, 0.72, 0.1, 0.08],
    smoothed: null,
  });
  assert.equal(rawOnly.emotion, "happiness");
  assert.equal(rawOnly.confidence, 0.72);
  assert.equal(rawOnly.probs.happiness, 0.72);
});

test("timelineEntryToEvent converts uncertain state with probs and null emotion/confidence", () => {
  const event = timelineEntryToEvent({
    start: 4,
    end: 10,
    state: "uncertain",
    label: null,
    raw: [0.3, 0.35, 0.2, 0.15],
    smoothed: [0.28, 0.32, 0.25, 0.15],
  });
  assert.deepEqual(event, {
    start_s: 4,
    end_s: 10,
    state: "uncertain",
    emotion: null,
    confidence: null,
    probs: {
      anger: 0.3,
      happiness: 0.35,
      neutral: 0.2,
      sadness: 0.15,
    },
  });
});

test("timelineEntryToEvent clears emotion, confidence, and probs for no-speech and skipped", () => {
  const noSpeech = timelineEntryToEvent({
    start: 6,
    end: 12,
    state: "no-speech",
    label: null,
    raw: null,
    smoothed: [0.1, 0.1, 0.7, 0.1],
  });
  assert.deepEqual(noSpeech, {
    start_s: 6,
    end_s: 12,
    state: "no-speech",
    emotion: null,
    confidence: null,
    probs: null,
  });

  const skipped = timelineEntryToEvent({
    start: 8,
    end: 14,
    state: "skipped",
    label: null,
    raw: null,
    smoothed: null,
  });
  assert.deepEqual(skipped, {
    start_s: 8,
    end_s: 14,
    state: "skipped",
    emotion: null,
    confidence: null,
    probs: null,
  });
});

test("pendingEvents returns unsent windows in window order, skipping acknowledged ones", () => {
  const entries = [
    {start: 4, end: 10, state: "no-speech"},
    {start: 0, end: 6, state: "emotion", label: "anger", raw: [0.9, 0.05, 0.03, 0.02]},
    {start: 2, end: 8, state: "skipped"},
  ];
  assert.deepEqual(pendingEvents(entries, new Set()).map(e => e.start_s), [0, 2, 4]);
  // A window lost to a failed request (2-8) is sent again, before the later one.
  assert.deepEqual(pendingEvents(entries, new Set(["0|6"])).map(e => [e.start_s, e.state]), [[2, "skipped"], [4, "no-speech"]]);
  assert.deepEqual(pendingEvents(entries, new Set(["0|6", "2|8", "4|10"])), []);
  // Events kept from earlier are merged in (once each, in window order) until acknowledged.
  const kept = pendingEvents([{start: 6, end: 12, state: "no-speech"}], new Set());
  assert.deepEqual(pendingEvents(entries, new Set(["0|6"]), kept).map(e => e.start_s), [2, 4, 6]);
  assert.deepEqual(pendingEvents([], new Set(["6|12"]), kept), []);
});

test("checkServerUrl allows https anywhere but plain http only for this machine", () => {
  assert.equal(checkServerUrl("http://localhost:8000/"), "http://localhost:8000");
  assert.equal(checkServerUrl("http://127.0.0.1:8000"), "http://127.0.0.1:8000");
  assert.equal(checkServerUrl("http://[::1]:8000"), "http://[::1]:8000");
  assert.equal(checkServerUrl("https://qa.example.com"), "https://qa.example.com");
  assert.equal(checkServerUrl("  "), DEFAULT_SYNC_URL);
  for (const bad of ["http://qa.example.com", "ftp://localhost", "file:///etc/passwd", "not a url"]) {
    assert.throws(() => checkServerUrl(bad), SyncError, bad);
  }
});

test("EnterpriseSyncClient logs in, starts a session, sends a batch, completes and logs out", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({url, method: options.method, headers: options.headers, body: options.body && JSON.parse(options.body)});
    if (url.endsWith("/api/auth/login")) {
      return jsonResponse({
        access_token: "jwt-token-123",
        token_type: "bearer",
        user: {id: "u1", email: "agent@mtkd4ser.com", full_name: "Agent One", role: "agent"},
      });
    }
    if (url.endsWith("/api/sessions")) return jsonResponse({id: "sess-1", status: "active"}, 201);
    if (url.endsWith("/api/sessions/sess-1/events")) {
      return jsonResponse({
        ingested: 1,
        duplicates_skipped: 0,
        session: {id: "sess-1", status: "active", flagged: true},
        triggered_alerts: [{id: "alert-1", emotion: "anger", confidence: 0.85, window_start_s: 0, window_end_s: 6}],
      });
    }
    if (url.endsWith("/api/sessions/sess-1/complete")) return jsonResponse({id: "sess-1", status: "completed"});
    if (url.endsWith("/api/auth/logout")) return jsonResponse(undefined, 204);
    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = new EnterpriseSyncClient({baseUrl: "http://localhost:8000/", fetchImpl});
  const loginResult = await client.login(" agent@mtkd4ser.com ", "secret-pass");
  assert.equal(loginResult.token, "jwt-token-123");
  assert.equal(loginResult.user.role, "agent");
  assert.equal(client.token, "jwt-token-123");

  const session = await client.startSession({title: "Support Call #42", language: "fr"});
  const events = pendingEvents([{start: 0, end: 6, state: "emotion", label: "anger", raw: [0.85, 0.05, 0.05, 0.05]}], new Set());
  const ingest = await client.sendEvents(session.id, events);
  assert.equal(ingest.triggered_alerts[0].emotion, "anger");
  assert.equal((await client.completeSession(session.id)).status, "completed");
  await client.logout();
  assert.equal(client.token, null);

  assert.deepEqual(calls.map(c => c.url.replace("http://localhost:8000", "")), [
    "/api/auth/login", "/api/sessions", "/api/sessions/sess-1/events", "/api/sessions/sess-1/complete", "/api/auth/logout",
  ]);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[0].body.email, "agent@mtkd4ser.com");
  assert.equal(calls[1].headers.Authorization, "Bearer jwt-token-123");
  assert.deepEqual(calls[1].body, {title: "Support Call #42", language: "fr", source: "chrome_extension"});
  assert.equal(calls[2].body.events[0].emotion, "anger");
  assert.deepEqual(calls[3].body, {});  // the server derives duration and speech time itself
});

test("EnterpriseSyncClient reports offline, HTTP and validation failures as SyncError", async () => {
  const offlineClient = new EnterpriseSyncClient({
    token: "tok",
    fetchImpl: async () => { throw new TypeError("Failed to fetch"); },
  });
  await assert.rejects(
    () => offlineClient.startSession({title: "Offline Call"}),
    err => err instanceof SyncError && err.offline && err.status === 0 && err.retryable,
  );

  const authErrorClient = new EnterpriseSyncClient({
    fetchImpl: async () => jsonResponse({detail: "Invalid email or password"}, 401),
  });
  await assert.rejects(
    () => authErrorClient.login("agent@mtkd4ser.com", "wrong"),
    err => err instanceof SyncError && !err.offline && err.status === 401 && !err.retryable
      && err.message === "Invalid email or password",
  );

  const validationErrorClient = new EnterpriseSyncClient({
    token: "tok",
    fetchImpl: async () => jsonResponse({
      detail: [{loc: ["body", "events", 0], msg: "end_s must be greater than start_s", type: "value_error"}],
    }, 422),
  });
  await assert.rejects(
    () => validationErrorClient.sendEvents("sess-2", []),
    err => err instanceof SyncError && err.status === 422 && err.message.includes("end_s must be greater than start_s"),
  );

  const serverErrorClient = new EnterpriseSyncClient({token: "tok", fetchImpl: async () => jsonResponse({}, 503)});
  await assert.rejects(() => serverErrorClient.completeSession("s"), err => err.status === 503 && err.retryable);
  const busyClient = new EnterpriseSyncClient({token: "tok", fetchImpl: async () => jsonResponse({}, 429)});
  await assert.rejects(() => busyClient.completeSession("s"), err => err.status === 429 && err.retryable);

  const unauthClient = new EnterpriseSyncClient({fetchImpl: async () => jsonResponse({})});
  await assert.rejects(() => unauthClient.startSession({title: "No Token"}), err => err.status === 401);

  const remoteHttpClient = new EnterpriseSyncClient({baseUrl: "http://10.0.0.5:8000", fetchImpl: async () => jsonResponse({})});
  await assert.rejects(() => remoteHttpClient.login("a@b.c", "pw"), /https:\/\//);
});

test("loadSyncConfig and saveSyncConfig keep the token in memory-only storage and the rest on disk", async () => {
  const fallback = await loadSyncConfig({});
  assert.equal(fallback.baseUrl, DEFAULT_SYNC_URL);
  assert.equal(fallback.token, null);
  await saveSyncConfig({syncEnabled: true}, {});  // no chrome.storage: a no-op

  const area = () => {
    const store = {};
    return {
      store,
      async get(defaults) { return {...defaults, ...store}; },
      async set(patch) { Object.assign(store, patch); },
    };
  };
  const local = area();
  const session = area();
  await saveSyncConfig({email: "agent@mtkd4ser.com", language: "fr", token: "tok", user: {role: "agent"}},
    {local, session});
  const loaded = await loadSyncConfig({local, session});
  assert.equal(loaded.email, "agent@mtkd4ser.com");
  assert.equal(loaded.language, "fr");
  assert.equal(loaded.token, "tok");
  assert.equal(loaded.syncTranscripts, false);
  assert.deepEqual(Object.keys(session.store).sort(), ["token", "user"]);
  assert.equal("token" in local.store, false);  // the token never goes to disk
});

test("turnToPayload, pendingTurns, and chunkTurnBatches enforce schema, ordering, and byte/count limits", () => {
  const turns = [
    {clientTurnId: "t2", speaker: "agent", locale: "en-US", text: "Hi there", startMs: 1200.4, endMs: 1800.6, isFinal: true},
    {clientTurnId: "t1", speaker: "customer", locale: "fr-FR", text: "Bonjour", startMs: 300, endMs: 900, isFinal: false},
  ];
  assert.deepEqual(turnToPayload(turns[1]), {
    client_turn_id: "t1",
    speaker: "customer",
    locale: "fr-FR",
    text: "Bonjour",
    start_ms: 300,
    end_ms: 900,
    is_final: false,
  });

  const kept = [turnToPayload({
    clientTurnId: "t3",
    speaker: "customer",
    locale: "en-US",
    text: "Bye",
    startMs: 2500,
    endMs: 2900,
    isFinal: true,
  })];
  assert.deepEqual(
    pendingTurns(turns, new Set(["t2"]), kept).map(t => t.client_turn_id),
    ["t1", "t3"],
  );

  // Count cap (250) and UTF-8 byte budget (900_000 bytes).
  assert.equal(MAX_TRANSCRIPTS_PER_BATCH, 250);
  assert.equal(MAX_TRANSCRIPT_BATCH_BYTES, 900_000);
  const countBatches = chunkTurnBatches(
    Array.from({length: 255}, (_, i) => ({
      client_turn_id: `c-${i}`,
      speaker: "customer",
      locale: "en-US",
      text: "ok",
      start_ms: i,
      end_ms: i + 1,
      is_final: true,
    })),
  );
  assert.deepEqual(countBatches.map(b => b.length), [250, 5]);

  const encoder = new TextEncoder();
  const bigText = "é".repeat(2000); // 4000 UTF-8 bytes per turn
  const bigTurns = Array.from({length: 240}, (_, i) => ({
    client_turn_id: `b-${i}`,
    speaker: "customer",
    locale: "fr-FR",
    text: bigText,
    start_ms: i * 10,
    end_ms: i * 10 + 5,
    is_final: true,
  }));
  const byteBatches = chunkTurnBatches(bigTurns);
  assert.ok(byteBatches.length >= 2);
  for (const batch of byteBatches) {
    assert.ok(batch.length <= MAX_TRANSCRIPTS_PER_BATCH);
    assert.ok(encoder.encode(JSON.stringify({turns: batch})).length <= MAX_TRANSCRIPT_BATCH_BYTES);
  }

  // Exact UTF-8 byte boundary (900_000 vs 900_001) using 3-byte Vietnamese and 4-byte emoji characters.
  const makePayload = (id, text, startMs) => ({
    client_turn_id: id,
    speaker: "customer",
    locale: "vi-VN",
    text,
    start_ms: startMs,
    end_ms: startMs + 500,
    is_final: true,
  });
  const v1 = makePayload("v-1", "ế".repeat(149_950), 0);
  const v2Base = makePayload("v-2", "ế".repeat(149_950), 100);
  const baseBytes = encoder.encode(JSON.stringify({turns: [v1, v2Base]})).length;
  const padLen = MAX_TRANSCRIPT_BATCH_BYTES - baseBytes;
  const v2Exact = makePayload("v-2", v2Base.text + "a".repeat(padLen), 100);
  assert.equal(encoder.encode(JSON.stringify({turns: [v1, v2Exact]})).length, MAX_TRANSCRIPT_BATCH_BYTES);
  assert.equal(chunkTurnBatches([v1, v2Exact]).length, 1);

  const v2Over = makePayload("v-2", v2Exact.text + "a", 100);
  assert.equal(encoder.encode(JSON.stringify({turns: [v1, v2Over]})).length, MAX_TRANSCRIPT_BATCH_BYTES + 1);
  assert.equal(chunkTurnBatches([v1, v2Over]).length, 2);

  const e1 = makePayload("e-1", "😡".repeat(112_500), 200);
  const e2 = makePayload("e-2", "😡".repeat(112_500), 300);
  const emojiBatches = chunkTurnBatches([e1, e2]);
  assert.equal(emojiBatches.length, 2);
  for (const batch of emojiBatches) {
    assert.ok(encoder.encode(JSON.stringify({turns: batch})).length <= MAX_TRANSCRIPT_BATCH_BYTES);
  }
});

test("EnterpriseSyncClient handles sendTranscripts, 422 turns[i] indexes, and completeSession duration_s", async () => {
  const calls = [];
  const client = new EnterpriseSyncClient({
    token: "tok",
    fetchImpl: async (url, options) => {
      const path = new URL(url).pathname;
      const body = options.body ? JSON.parse(options.body) : undefined;
      calls.push({path, body});
      if (path.endsWith("/transcripts") && body.turns.length === 2) {
        return jsonResponse({
          detail: [
            {loc: ["body", "turns", 1, "text"], msg: "text cannot be blank"},
            {loc: ["body", "turns", 1, "end_ms"], msg: "bad end_ms"},
          ],
        }, 422);
      }
      return jsonResponse({ingested: 1, duplicates_skipped: 0, transcript_count: 1});
    },
  });

  await assert.rejects(
    () => client.sendTranscripts("sess-9", [
      {client_turn_id: "t1", speaker: "customer", locale: "en-US", text: "hi", start_ms: 0, end_ms: 500, is_final: true},
      {client_turn_id: "t2", speaker: "agent", locale: "en-US", text: " ", start_ms: 600, end_ms: 700, is_final: true},
    ]),
    err => err instanceof SyncError && err.status === 422 && JSON.stringify(err.rejected) === "[1]",
  );

  await client.completeSession("sess-9");
  await client.completeSession("sess-9", {durationS: 3.45});
  await client.completeSession("sess-9", {durationS: 4.2});
  await client.completeSession("sess-9", {durationS: Number.NaN});

  assert.deepEqual(
    calls.slice(1).map(c => c.body),
    [{}, {duration_s: 3.45}, {duration_s: 4.2}, {}],
  );
});

test("changing servers during login cannot redirect the token", async () => {
  const client = new EnterpriseSyncClient({fetchImpl: async () => Response.json({access_token: "abc"})});
  const login = client.login("agent@example.com", "password");
  client.baseUrl = "http://localhost:9000";
  await login;
  await assert.rejects(client.startSession({}), {status: 401});
});

test("turnToPayload trims text and cuts it to the server's 4000 code points without splitting a pair", () => {
  const long = turnToPayload({clientTurnId: "c1", speaker: "customer", locale: "en-US", text: ` ${"😀".repeat(4100)} `, startMs: 0, endMs: 1});
  assert.equal(Array.from(long.text).length, 4000);
  assert.equal(long.text, "😀".repeat(4000));
  assert.equal(turnToPayload({clientTurnId: "c2", text: "  hi  ", startMs: 0, endMs: 1}).text, "hi");
});

test("a 200 answer that is not JSON acknowledges nothing and is retried", async () => {
  const client = new EnterpriseSyncClient({token: "t", fetchImpl: async () => new Response("<html>Maintenance</html>")});
  await assert.rejects(client.sendEvents("s", []), error => error.retryable);
});
