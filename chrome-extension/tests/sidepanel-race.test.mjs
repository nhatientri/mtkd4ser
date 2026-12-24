import assert from "node:assert/strict";
import test from "node:test";
import {setTimeout as sleep} from "node:timers/promises";
import "./web-locks.mjs";

// Reopening the panel mid-call: each of these can arrive before the (slower) first state reply.
const EARLY = {
  window: receive => receive({target: "panel", event: "window", entry: {state: "skipped", start: 2, end: 8}}, {url: "offscreen.html"}),
  transcript: receive => receive({target: "panel", event: "transcript", turn: {clientTurnId: "t1", speaker: "agent",
    locale: "en-US", text: "hi", startMs: 1, endMs: 2, isFinal: true}}, {url: "offscreen.html"}),
  "setting change": (receive, storageChanged) => storageChanged({syncTranscripts: {newValue: false}}, "local"),
};

for (const [what, arrive] of Object.entries(EARLY)) test(`a ${what} that beats the first state reply does not end the live call's session`, async t => {
  function element() {
    return {dataset: {}, style: {}, children: [], listeners: {}, value: "", checked: false,
      append() {}, setAttribute() {}, toggleAttribute() {}, replaceChildren() {}, insertBefore() {},
      addEventListener(type, l) { this.listeners[type] = l; }};
  }
  const controls = new Map();
  const select = s => { if (!controls.has(s)) controls.set(s, element()); return controls.get(s); };
  const saved = {tokenUrl: "http://localhost:8000", token: "tok", user: {id: "a", role: "agent"}, syncEnabled: true,
    syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "live", captureStartedAt: 7, sentKeys: ["0|6"]}};
  const local = {
    async get(d) { return Object.fromEntries(Object.keys(d).map(k => [k, saved[k] ?? d[k]])); },
    async set(p) { Object.assign(saved, p); },
  };
  const requests = [];
  const completed = new Set();
  t.mock.method(globalThis, "fetch", async (url, req) => {
    const path = new URL(url).pathname;
    const body = req.body && JSON.parse(req.body);
    requests.push({path, body});
    if (path === "/api/sessions") return Response.json({id: body.client_key === "chrome:7" ? "live" : "dup"});
    if (path.endsWith("/complete")) { completed.add(path.split("/")[3]); return Response.json({}); }
    if (path.endsWith("/events") && completed.has(path.split("/")[3]))
      return Response.json({detail: "Session is already completed"}, {status: 409});
    return Response.json({ingested: 1, triggered_alerts: []});
  });
  let receive;
  const listeners = [];
  const storageChanged = (...args) => listeners.forEach(listener => listener(...args));
  const workerView = {status: "active", startedAt: 7, entries: [{state: "skipped", start: 0, end: 6}, {state: "skipped", start: 2, end: 8}]};
  globalThis.document = {body: element(), createElement: element, querySelector: select};
  globalThis.chrome = {
    storage: {local, session: local, onChanged: {addListener(fn) { listeners.push(fn); }}},
    runtime: {getURL: p => p, sendMessage: async () => { await sleep(30); return workerView; },
      onMessage: {addListener(fn) { receive = fn; }}},
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}},
  };
  t.after(() => { delete globalThis.chrome; delete globalThis.document; });
  await import(`../sidepanel.js?race=${encodeURIComponent(what)}`);
  await sleep(5);  // the saved sign-in and call have loaded; the state reply is still on its way
  arrive(receive, storageChanged);
  await sleep(200);
  // Only the live session receives windows: nothing is completed, no stray session is opened.
  assert.deepEqual(requests.map(r => r.path), ["/api/sessions/live/events"]);
  assert.equal(saved.syncSession.id, "live");
});
