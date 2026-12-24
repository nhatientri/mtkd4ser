import assert from "node:assert/strict";
import test from "node:test";
import {setTimeout as sleep} from "node:timers/promises";
import "./web-locks.mjs";

// Load a fresh copy of the side panel with fake DOM, chrome.* and fetch, then drive it with the
// messages the offscreen document would send.
let copies = 0;

// The panel's long timers (an expiring question, a retry) must not keep the finished tests waiting.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (task, ms, ...args) => {
  const timer = realSetTimeout(task, ms, ...args);
  if (ms >= 1000) timer.unref();
  return timer;
};

// `beside`: an open panel whose storage this one shares, as in a second Chrome window. Changes then
// reach the listeners of both, and `requests` holds what either of them sends.
async function openPanel(t, {stored = {}, workerView = {status: "idle", entries: []}, respond, beside}) {
  function element() {
    return {
      dataset: {}, style: {}, children: [], listeners: {}, value: "", checked: false,
      append() {}, setAttribute() {}, toggleAttribute() {}, replaceChildren() {}, insertBefore() {},
      addEventListener(type, listener) { this.listeners[type] = listener; },
    };
  }
  const controls = new Map();
  const select = selector => {
    if (!controls.has(selector)) controls.set(selector, element());
    return controls.get(selector);
  };
  // One object stands for both storage areas; sync.js decides which area each key goes to.
  const storageListeners = beside?.storageListeners ?? [];
  const saved = beside?.saved ?? {tokenUrl: "http://localhost:8000", token: "demo-token", user: {id: "a", role: "agent", email: "agent@x.com"}, syncEnabled: true, ...stored};
  const local = {
    // Copies, as in Chrome: a change to an object that was read or written is not saved by itself.
    async get(defaults) { return structuredClone(Object.fromEntries(Object.keys(defaults).map(k => [k, saved[k] ?? defaults[k]]))); },
    async set(patch) {
      patch = structuredClone(patch);
      const changes = Object.fromEntries(Object.entries(patch)
        .filter(([key, value]) => JSON.stringify(saved[key]) !== JSON.stringify(value))
        .map(([key, value]) => [key, {newValue: value}]));
      Object.assign(saved, patch);
      if (!beside) return;
      for (const fn of storageListeners) fn(changes, "token" in changes ? "session" : "local");
    },
  };
  const requests = beside?.requests ?? [];
  // Lets a test wait out a double-click or a held button without sleeping.
  let waited = 0;
  const now = performance.now.bind(performance);
  t.mock.method(performance, "now", () => now() + waited);
  const wait = ms => { waited += ms; };
  t.mock.method(globalThis, "fetch", async (url, request) => {
    const path = new URL(url).pathname;
    requests.push({path, body: request.body && JSON.parse(request.body)});
    return respond(path, request);
  });
  let receive;
  // Left in place after the test: the panel may still be finishing a redraw.
  globalThis.document = {body: element(), createElement: element, querySelector: select};
  globalThis.chrome = {
    storage: {local, session: local, onChanged: {addListener(fn) { storageListeners.push(fn); }}},
    runtime: {
      getURL: path => path, sendMessage: async () => workerView,
      onMessage: {addListener(fn) { receive = fn; }},
    },
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}},
  };
  copies += 1;
  await import(`../sidepanel.js?copy=${copies}`);
  await sleep(5);
  return {
    requests,
    saved,
    storageListeners,
    select,
    send: message => receive({target: "panel", ...message}, {url: "offscreen.html"}),
    settle: () => sleep(10),
    wait,
    storageChanged: changes => storageListeners.forEach(fn => fn(changes, "local")),
    // Irreversible actions take a second click to confirm.
    signOut: async () => {
      await select("#sync-auth-btn").listeners.click();
      wait(1100);
      await select("#sync-auth-btn").listeners.click();
    },
    switchSyncOff: () => {
      for (let i = 0; i < 2; i += 1) {
        select("#sync-enabled").checked = false;
        select("#sync-enabled").listeners.change();
        wait(1100);
      }
    },
  };
}

const ok = path => Response.json(path === "/api/sessions" ? {id: "demo"} : {});
const win = start => ({state: "skipped", start, end: start + 6});
const paths = requests => requests.map(r => r.path);

test("sign-out sends the call's windows and completes its session before revoking the token", async t => {
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  panel.send({event: "window", entry: win(2)});
  await panel.signOut();
  const sent = panel.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(sent, [0, 2]);
  assert.deepEqual(paths(panel.requests).filter(p => !p.endsWith("/events")),
    ["/api/sessions", "/api/sessions/demo/complete", "/api/auth/logout"]);
  assert.equal(panel.saved.token, null);
  assert.equal(panel.saved.syncSession, null);
  // Signing out ended this call's sync on purpose: nothing needs attention.
  assert.equal(panel.select("#sync-status").dataset.state, "disconnected");
});

test("a window lost while the server is down is sent again, before later windows", async t => {
  let down = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (down && path.endsWith("/events")) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  down = true;
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  assert.equal(panel.select("#sync-status").dataset.state, "offline");
  down = false;
  panel.send({event: "window", entry: win(4)});
  await panel.settle();
  const batches = panel.requests.filter(r => r.path.endsWith("/events")).map(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(batches.at(-1), [2, 4]);  // the lost window first, in one ordered batch
  assert.deepEqual(panel.saved.syncSession.sentKeys.sort(), ["0|6", "2|8", "4|10"]);
});

test("a panel reopened during a synced call resumes its session instead of starting another", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 7, sentKeys: ["0|6"]}},
    workerView: {status: "active", startedAt: 7, entries: [win(0), win(2)]},
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/demo/events"]);
  assert.deepEqual(panel.requests[0].body.events.map(e => e.start_s), [2]);  // only what was missed
});

test("a session left by a capture that ended while the panel was closed is completed", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "old", captureStartedAt: 3, sentKeys: ["0|6"]}},
    workerView: {status: "idle", startedAt: 3, entries: [win(0), win(2)]},
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/old/events", "/api/sessions/old/complete"]);
  assert.equal(panel.saved.syncSession, null);
});

test("a 401 keeps the session so it resumes after the next login", async t => {
  let expired = true;
  const panel = await openPanel(t, {
    respond: path => {
      if (path === "/api/auth/login") return Response.json({access_token: "new-token", user: {id: "a", role: "agent"}});
      if (expired && path.endsWith("/events")) return Response.json({detail: "Token has been revoked"}, {status: 401});
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  assert.equal(panel.saved.token, null);
  assert.equal(panel.saved.syncSession.id, "demo");
  assert.equal(panel.select("#sync-status").dataset.state, "attention");

  expired = false;
  panel.select("#sync-email").value = "agent@x.com";
  panel.select("#sync-password").value = "pw";
  await panel.select("#sync-auth-btn").listeners.click();
  await panel.settle();
  assert.deepEqual(panel.requests.at(-1).body.events.map(e => e.start_s), [0]);
  assert.equal(paths(panel.requests).filter(p => p === "/api/sessions").length, 1);
});

test("a session the server refuses (e.g. ended by an admin) is not reopened as a duplicate", async t => {
  const panel = await openPanel(t, {
    respond: path => path.endsWith("/events")
      ? Response.json({detail: "Session is already completed"}, {status: 409})
      : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  // `complete` after a 409 is harmless when the session is already completed, and needed when it
  // is full (it must not stay "active"); no new session is opened either way.
  assert.deepEqual(paths(panel.requests),
    ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  assert.equal(panel.select("#sync-status").dataset.state, "attention");
  assert.match(panel.select("#sync-auth-status").textContent, /already completed/);
});

test("switching sync off and on during a call does not upload the call into a second session", async t => {
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  const toggle = panel.select("#sync-enabled");
  panel.switchSyncOff();
  await panel.settle();
  toggle.checked = true;
  toggle.listeners.change();
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  assert.deepEqual(paths(panel.requests),
    ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  assert.match(panel.select("#sync-auth-status").textContent, /next call will be synced/);
});

test("a call whose sync ended is not uploaded again after the panel is reopened", async t => {
  const refuse = path => path.endsWith("/events")
    ? Response.json({detail: "Session is already completed"}, {status: 409})
    : ok(path);
  const first = await openPanel(t, {respond: refuse});
  first.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  first.send({event: "window", entry: win(0)});
  await first.settle();
  // Reopen with what the first panel saved, while the same capture is still running.
  const workerView = {status: "active", startedAt: 1, entries: [win(0), win(2)]};
  const second = await openPanel(t, {stored: {...first.saved}, workerView, respond: ok});
  await second.settle();
  assert.deepEqual(paths(second.requests), []);
});

test("a window the server refuses (422) is dropped alone; the rest of its batch is still sent", async t => {
  let calls = 0;
  const panel = await openPanel(t, {
    respond: path => {
      if (!path.endsWith("/events")) return ok(path);
      calls += 1;
      return calls === 1
        ? Response.json({detail: [{loc: ["body", "events", 1, "end_s"], msg: "bad window"}]}, {status: 422})
        : ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0), win(2)]}});
  panel.send({event: "window", entry: win(4)});
  await panel.settle();
  const posted = panel.requests.filter(r => r.path.endsWith("/events")).map(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(posted, [[0, 2, 4], [0, 4]]);
});

test("a refusal that names no window stops this call's sync instead of silently skipping windows", async t => {
  const panel = await openPanel(t, {
    respond: path => path.endsWith("/events")
      ? Response.json({detail: "Request body too large"}, {status: 413})
      : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  assert.deepEqual(paths(panel.requests),
    ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  assert.equal(panel.select("#sync-status").dataset.state, "attention");
  assert.match(panel.select("#sync-auth-status").textContent, /too large/);
});

test("signing out while the server is down says the call stays open; a refusal keeps its own note", async t => {
  let down = false;
  const offline = await openPanel(t, {
    respond: path => {
      if (down) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  offline.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  offline.send({event: "window", entry: win(0)});
  await offline.settle();
  down = true;
  offline.send({event: "window", entry: win(2)});
  await offline.signOut();
  assert.equal(offline.saved.token, null);
  assert.match(offline.select("#sync-auth-status").textContent, /could not be reached/);

  const refused = await openPanel(t, {
    respond: path => path.endsWith("/events")
      ? Response.json({detail: "Session is already completed"}, {status: 409})
      : ok(path),
  });
  refused.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  refused.send({event: "window", entry: win(0)});
  await refused.settle();
  await refused.signOut();
  assert.match(refused.select("#sync-auth-status").textContent, /already completed/);
  assert.doesNotMatch(refused.select("#sync-auth-status").textContent, /could not be reached/);
});

test("starting a session again for the same capture sends the same key, so the server returns one session", async t => {
  let creates = 0;
  const panel = await openPanel(t, {
    respond: path => {
      if (path === "/api/sessions" && ++creates === 1) throw new TypeError("Failed to fetch");  // answer lost
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  const keys = panel.requests.filter(r => r.path === "/api/sessions").map(r => r.body.client_key);
  assert.deepEqual(keys, ["chrome:1", "chrome:1"]);
});

test("windows a call could not send before the next call started are sent to its session first", async t => {
  let down = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (down) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  down = true;
  panel.send({event: "window", entry: win(2)});  // not sent: the server is down
  await panel.settle();
  // Stop (offscreen.js keeps the finished windows; an empty list must not lose them), then the next call.
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: []}});
  await panel.settle();
  panel.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});
  await panel.settle();
  down = false;
  panel.requests.length = 0;
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  await panel.settle();
  const order = panel.requests.map(r => r.path.endsWith("/events")
    ? `events ${r.body.events.map(e => e.start_s).join(",")}` : r.path);
  assert.deepEqual(order.slice(0, 2), ["events 2", "/api/sessions/demo/complete"]);
  assert.ok(order.includes("/api/sessions"), "the new call then gets its own session");
});

test("windows arriving while a request hangs queue one more sync, not one each", async t => {
  let release;
  const hanging = new Promise(resolve => { release = resolve; });
  let eventPosts = 0;
  let recovered = false;
  const panel = await openPanel(t, {
    respond: async path => {
      if (!path.endsWith("/events")) return ok(path);
      if (++eventPosts === 1) {
        await hanging;
        return ok(path);
      }
      // Failing until the end of the test: every extra queued sync would post (and fail) once more.
      return recovered ? ok(path) : Response.json({detail: "busy"}, {status: 503});
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  for (let i = 1; i <= 10; i++) panel.send({event: "window", entry: win(i * 2)});
  await panel.settle();
  release();
  await panel.settle();
  await panel.settle();
  const posts = panel.requests.filter(r => r.path.endsWith("/events"));
  assert.equal(posts.length, 2);  // the hung one, then one sync for all ten newer windows (not ten syncs)
  assert.equal(posts[1].body.events.length, 10);
  // Leave nothing running: once signed out, the 10 s retry the 503 scheduled does nothing.
  recovered = true;
  await panel.signOut();
});

test("a supervisor who logs in here is refused without being signed out of the dashboard", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: "qa-token", user: {role: "qa", email: "qa@x.com"}})
      : ok(path),
  });
  panel.select("#sync-url").value = "http://localhost:8000";
  panel.select("#sync-email").value = "qa@x.com";
  panel.select("#sync-password").value = "pw";
  await panel.select("#sync-auth-btn").listeners.click();
  assert.deepEqual(paths(panel.requests), ["/api/auth/login"]);  // no logout: that would revoke their dashboard
  assert.notEqual(panel.saved.token, "qa-token");
  assert.match(panel.select("#sync-auth-status").textContent, /only agent accounts/);
  assert.equal(panel.select("#sync-auth-btn").textContent, "Log in");
});

test("a call that ran while the server was unreachable is synced once the server is back", async t => {
  let serverUp = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (!serverUp) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  // The call ends while the server is still down; the finished capture stays on screen.
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  serverUp = true;
  panel.requests.length = 0;
  // Stands in for the scheduled retry (10 s): any status update runs a sync.
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  assert.deepEqual(paths(panel.requests),
    ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  // Synced and completed: another sync does not open it again.
  panel.requests.length = 0;
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  assert.deepEqual(paths(panel.requests), []);
});

test("a call recorded with sync off is not uploaded when sync is switched on after it ends", async t => {
  const panel = await openPanel(t, {stored: {syncEnabled: false}, respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  const toggle = panel.select("#sync-enabled");
  toggle.checked = true;  // for the next call
  toggle.listeners.change();
  await panel.settle();
  assert.deepEqual(paths(panel.requests), []);  // the panel said this call is not recorded
});

test("a failed state reply mid-call does not end the call's session", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 7, sentKeys: ["0|6"]}},
    // The worker could not reach the offscreen document: no capture info, only an error.
    workerView: {status: "idle", error: "Receiving end does not exist"},
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), []);
  // The real snapshot arrives: the call is still live and resumes its session.
  panel.send({event: "status", view: {status: "active", startedAt: 7, entries: [win(0), win(2)]}});
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/demo/events"]);
});

test("after a browser restart (no capture at all), the cut-off call's session is still completed", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "old", captureStartedAt: 3, sentKeys: ["0|6"]}},
    workerView: {status: "idle"},  // background.js's reply when no offscreen document exists
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/old/complete"]);
  assert.equal(panel.saved.syncSession, null);
});

test("one untick during a synced call only asks; the call keeps syncing", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 7, sentKeys: ["0|6"]}},
    workerView: {status: "active", startedAt: 7, entries: [win(0)]},
    respond: ok,
  });
  await panel.settle();
  const box = panel.select("#sync-enabled");
  box.checked = false;
  box.listeners.change();
  await panel.settle();
  assert.equal(box.checked, true);
  assert.equal(panel.saved.syncEnabled, true);
  assert.deepEqual(paths(panel.requests), []);
  assert.match(panel.select("#sync-auth-status").textContent, /Untick again within 15 s/);
});

test("sign-out takes a second click; one click alone keeps the account signed in", async t => {
  const panel = await openPanel(t, {respond: ok});
  await panel.select("#sync-auth-btn").listeners.click();
  assert.deepEqual(paths(panel.requests), []);
  assert.equal(panel.select("#sync-auth-btn").textContent, "Click again to sign out");
  panel.wait(1100);
  await panel.select("#sync-auth-btn").listeners.click();
  assert.deepEqual(paths(panel.requests), ["/api/auth/logout"]);
});

test("windows recorded after sync is switched off are never uploaded, even once the server is back", async t => {
  let down = false;
  const panel = await openPanel(t, {respond: path => {
    if (down) throw new TypeError("Failed to fetch");
    return ok(path);
  }});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  down = true;
  panel.send({event: "window", entry: win(2)});  // recorded while syncing, but not sent yet
  await panel.settle();
  panel.switchSyncOff();
  await panel.settle();
  panel.send({event: "window", entry: win(4)});  // recorded after sync was switched off
  await panel.settle();
  down = false;
  panel.send({event: "window", entry: win(6)});
  await panel.settle();
  const delivered = panel.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
  assert.ok(!delivered.includes(4) && !delivered.includes(6), `uploaded ${delivered}`);
  assert.ok(delivered.includes(2));  // recorded before the switch: still sent
  assert.equal(paths(panel.requests).at(-1), "/api/sessions/demo/complete");
});

test("sync switched off then on again while offline still completes that call's session", async t => {
  let down = false;
  const panel = await openPanel(t, {respond: path => {
    if (down) throw new TypeError("Failed to fetch");
    return ok(path);
  }});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  down = true;
  panel.switchSyncOff();
  await panel.settle();
  const box = panel.select("#sync-enabled");
  box.checked = true;  // ticked again: this call's sync has ended for good
  box.listeners.change();
  await panel.settle();
  down = false;
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  assert.equal(paths(panel.requests).at(-1), "/api/sessions/demo/complete");
  assert.match(panel.select("#sync-auth-status").textContent, /sync of this call has ended/);
});

test("an escalation alert shows until the agent dismisses it", async t => {
  const panel = await openPanel(t, {respond: path => path.endsWith("/events")
    ? Response.json({triggered_alerts: [{emotion: "anger", confidence: 0.87}]})
    : ok(path)});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  assert.equal(panel.select("#sync-alert").hidden, false);
  assert.match(panel.select("#sync-alert-text").textContent, /Escalation alert: Anger/);
  panel.select("#sync-alert-dismiss").listeners.click();
  assert.equal(panel.select("#sync-alert").hidden, true);
});

for (const action of ["switch off", "replace call"]) {
  test(`delayed creation keeps only the original windows on ${action}`, async t => {
    let release;
    const first = new Promise(resolve => { release = resolve; });
    const panel = await openPanel(t, {
      workerView: {status: "active", startedAt: 1, entries: [win(0)]},
      respond: (path, request) => path === "/api/sessions" && JSON.parse(request.body).client_key === "chrome:1"
        ? first : ok(path),
    });
    if (action === "switch off") {
      panel.switchSyncOff();
      panel.send({event: "window", entry: win(4)});
    } else {
      panel.send({event: "status", view: {status: "active", startedAt: 2, entries: [win(4)]}});
    }
    release(Response.json({id: "first"}));
    await panel.settle();
    const uploads = panel.requests.filter(r => r.path.endsWith("/events"));
    assert.deepEqual(uploads.map(r => [r.path, r.body.events.map(e => e.start_s)]),
      [["/api/sessions/first/events", [0]], ...(action === "switch off" ? [] : [["/api/sessions/demo/events", [4]]])]);
    assert.ok(paths(panel.requests).includes("/api/sessions/first/complete"));
  });
}

test("offline logout without a call only warns about other sign-ins", async t => {
  const panel = await openPanel(t, {respond: () => { throw new TypeError("offline"); }});
  await panel.signOut();
  assert.doesNotMatch(panel.select("#sync-auth-status").textContent, /call/);
});

test("failed upload does not imply failed logout", async t => {
  const panel = await openPanel(t, {
    workerView: {status: "active", startedAt: 1, entries: [win(0)]},
    respond: path => {
      if (path.endsWith("/events")) throw new TypeError("offline");
      return ok(path);
    },
  });
  await panel.signOut();
  assert.match(panel.select("#sync-auth-status").textContent, /finish syncing/);
  assert.doesNotMatch(panel.select("#sync-auth-status").textContent, /not revoked/);
});

test("a stop in another panel prevents later uploads even during creation", async t => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const panel = await openPanel(t, {
    workerView: {status: "active", startedAt: 7, entries: []},
    respond: path => path === "/api/sessions" ? first : ok(path),
  });
  Object.assign(panel.saved, {syncEnabled: false, stoppedCapture: 7});
  panel.send({event: "window", entry: win(8)});
  release(ok("/api/sessions"));
  await panel.settle();
  assert.equal(panel.select("#sync-enabled").checked, false);
  assert.ok(!paths(panel.requests).some(path => path.endsWith("/events")));
});

test("a different saved server cannot receive a stored token", async t => {
  const panel = await openPanel(t, {
    stored: {baseUrl: "http://localhost:9090", tokenUrl: "http://localhost:8000"},
    workerView: {status: "active", startedAt: 7, entries: []}, respond: ok,
  });
  assert.deepEqual(panel.requests, []);
});

test("stopping during upload drains the last window before completing", async t => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const panel = await openPanel(t, {
    workerView: {status: "active", startedAt: 1, entries: [win(0)]},
    respond: path => path.endsWith("/events") ? first.then(() => ok(path)) : ok(path),
  });
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [win(0), win(2)]}});
  release();
  await panel.settle();
  assert.deepEqual(panel.requests.filter(r => r.body?.events).flatMap(r => r.body.events.map(e => e.start_s)), [0, 2]);
  assert.equal(paths(panel.requests).at(-1), "/api/sessions/demo/complete");
});

for (const next of ["same agent", "other agent", "other server"]) {
  test(`offline sign-out limits pending uploads after login by ${next}`, async t => {
    let offline = true;
    const panel = await openPanel(t, {
      stored: {user: {id: "a", role: "agent"}},
      workerView: {status: "active", startedAt: 1, entries: [win(0)]},
      respond: path => {
        if (offline) throw new TypeError("offline");
        if (path === "/api/auth/login") return Response.json({access_token: "new",
          user: {role: "agent", id: next === "other agent" ? "b" : "a"}});
        return ok(path);
      },
    });
    await panel.signOut();
    panel.send({event: "window", entry: win(4)});
    offline = false;
    panel.requests.length = 0;
    if (next === "other server") panel.select("#sync-url").value = "http://localhost:9000";
    panel.select("#sync-email").value = "agent@x.com";
    panel.select("#sync-password").value = "pw";
    await panel.select("#sync-auth-btn").listeners.click();
    await panel.settle();
    const uploads = panel.requests.filter(r => r.body?.events);
    assert.deepEqual(uploads.flatMap(r => r.body.events.map(e => e.start_s)), next === "same agent" ? [0] : []);
    if (next !== "same agent") assert.ok(!paths(panel.requests).includes("/api/sessions"));
  });
}

test("discarding a legacy pending call requires confirmation and prevents a later upload", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null, syncSession: {id: "old", captureStartedAt: 1, sentKeys: [], unsent: []}},
    workerView: {status: "active", startedAt: 1, entries: [win(0)]},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: "new", user: {id: "a", role: "agent"}}) : ok(path),
  });
  const discard = panel.select("#sync-discard");
  assert.equal(discard.hidden, false);
  await discard.listeners.click();
  assert.equal(panel.saved.syncSession.id, "old");
  panel.wait(1100);
  await discard.listeners.click();
  assert.equal(panel.saved.syncSession, null);
  panel.select("#sync-email").value = "agent@x.com";
  panel.select("#sync-password").value = "pw";
  await panel.select("#sync-auth-btn").listeners.click();
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/auth/login"]);
});

for (const token of [null, "other-token"]) {
  test(`another panel changing the token to ${token} stops new captures here`, async t => {
    const panel = await openPanel(t, {respond: ok});
    panel.saved.token = token;
    panel.send({event: "status", view: {status: "active", startedAt: 9, entries: [win(0)]}});
    await panel.settle();
    assert.deepEqual(panel.requests, []);
    assert.equal(panel.saved.token, token);
    assert.equal(panel.select("#sync-auth-btn").textContent, "Log in");
  });
}

for (const state of ["pending", "discarded"]) {
  test(`a stale signed-out panel respects another panel's ${state} call`, async t => {
    const panel = await openPanel(t, {
      stored: {token: null, user: null},
      workerView: {status: "active", startedAt: 1, entries: [win(0)]},
      respond: path => path === "/api/auth/login"
        ? Response.json({access_token: "new", user: {id: "b", role: "agent"}}) : ok(path),
    });
    if (state === "pending") {
      panel.saved.syncSession = {id: "old", agentId: "a", baseUrl: "http://localhost:8000", captureStartedAt: 1};
    } else {
      panel.saved.endedCaptureStartedAt = 1;
    }
    panel.select("#sync-email").value = "b@x.com";
    panel.select("#sync-password").value = "pw";
    await panel.select("#sync-auth-btn").listeners.click();
    await panel.settle();
    assert.deepEqual(paths(panel.requests), ["/api/auth/login"]);
    assert.equal(panel.saved.token, state === "pending" ? null : "new");
  });
}

test("late logout keeps another panel's newer login", async t => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const panel = await openPanel(t, {respond: path => wait.then(() => ok(path))});
  const logout = panel.signOut();
  await panel.settle();
  panel.saved.token = "new-login";
  release();
  await logout;
  assert.equal(panel.saved.token, "new-login");
});

test("discard confirmation cannot delete a newer pending call from another panel", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null, syncSession: {id: "old", captureStartedAt: 1}},
    respond: ok,
  });
  const discard = panel.select("#sync-discard");
  await discard.listeners.click();
  panel.saved.syncSession = {id: "next", captureStartedAt: 2};
  panel.wait(1100);
  await discard.listeners.click();
  assert.equal(panel.saved.syncSession?.id, "next");
});

const turn = (id, startMs = 0, text = "Hello", speaker = "customer", isFinal = true) => ({
  clientTurnId: id,
  speaker,
  locale: "en-US",
  text,
  startMs,
  endMs: startMs + 400,
  isFinal,
});

test("transcript sync defaults to opt-out, locks per call across reopen, and never writes turns to storage", async t => {
  const offPanel = await openPanel(t, {respond: ok});
  assert.equal(offPanel.select("#sync-transcripts").checked, false);
  offPanel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: []}});
  offPanel.send({event: "transcript", turn: turn("t-off-1", 100, "Private speech")});
  await offPanel.settle();
  // Checkbox is locked while session is active; even mutating it mid-call cannot upload earlier turns.
  assert.equal(offPanel.select("#sync-transcripts").disabled, true);
  offPanel.select("#sync-transcripts").checked = true;
  offPanel.select("#sync-transcripts").listeners.change();
  await offPanel.settle();
  assert.ok(!paths(offPanel.requests).some(p => p.endsWith("/transcripts")));

  // Opted-in call keeps syncTranscripts lock across reopen and keeps zero transcript text on disk.
  const first = await openPanel(t, {stored: {syncTranscripts: true}, respond: ok});
  first.send({event: "status", view: {status: "active", startedAt: 9, entries: [], transcripts: []}});
  first.send({event: "transcript", turn: turn("t-on-1", 200, "Secret customer text")});
  await first.settle();
  assert.equal(first.saved.syncSession.syncTranscripts, true);
  assert.equal(JSON.stringify(first.saved).includes("Secret customer text"), false);
  assert.equal("unsentTurns" in first.saved.syncSession, false);

  const reopened = await openPanel(t, {
    stored: first.saved,
    workerView: {status: "active", startedAt: 9, entries: [], transcripts: [turn("t-on-1", 200, "Secret customer text"), turn("t-on-2", 800, "Agent reply", "agent")]},
    respond: ok,
  });
  await reopened.settle();
  assert.equal(reopened.select("#sync-transcripts").disabled, true);
  const postedIds = reopened.requests.filter(r => r.path.endsWith("/transcripts")).flatMap(r => r.body.turns.map(x => x.client_turn_id));
  assert.deepEqual(postedIds, ["t-on-1", "t-on-2"]);
});

test("finalizing:true delays /complete until drain finishes, then uploads turns before sending duration_s", async t => {
  const panel = await openPanel(t, {stored: {syncTranscripts: true}, respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: []}});
  await panel.settle();
  panel.send({event: "status", view: {status: "active", finalizing: true, startedAt: 1, entries: [], transcripts: []}});
  await panel.settle();
  assert.ok(!paths(panel.requests).includes("/api/sessions/demo/complete"));

  panel.send({event: "transcript", turn: turn("t-prov", 500, "Short call phrase", "customer", false)});
  panel.send({
    event: "status",
    view: {status: "idle", finalizing: false, startedAt: 1, durationS: 3.25, entries: [], transcripts: [turn("t-prov", 500, "Short call phrase", "customer", false)]},
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions", "/api/sessions/demo/transcripts", "/api/sessions/demo/complete"]);
  assert.deepEqual(panel.requests.at(-1).body, {duration_s: 3.25});
});

test("422 turns[i] drops only rejected turns, and dynamic batching caps UTF-8 bytes <= 900000 and <= 250 turns", async t => {
  let txCalls = 0;
  const panel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => {
      if (path.endsWith("/transcripts") && ++txCalls === 1) {
        return Response.json({detail: [{loc: ["body", "turns", 1, "text"], msg: "text cannot be blank"}]}, {status: 422});
      }
      return ok(path);
    },
  });
  panel.send({
    event: "status",
    view: {
      status: "active",
      startedAt: 1,
      entries: [],
      transcripts: [turn("t0", 100, "ok"), turn("t1-bad", 200, "   "), turn("t2", 300, "valid")],
    },
  });
  await panel.settle();
  const batches422 = panel.requests.filter(r => r.path.endsWith("/transcripts")).map(r => r.body.turns.map(x => x.client_turn_id));
  assert.deepEqual(batches422, [["t0", "t1-bad", "t2"], ["t0", "t2"]]);

  const bigTurns = Array.from({length: 260}, (_, i) => turn(`big-${i}`, i * 10, "é".repeat(1900)));
  const batchPanel = await openPanel(t, {stored: {syncTranscripts: true}, respond: ok});
  batchPanel.send({event: "status", view: {status: "active", startedAt: 2, entries: [], transcripts: bigTurns}});
  await batchPanel.settle();
  const encoder = new TextEncoder();
  const posts = batchPanel.requests.filter(r => r.path.endsWith("/transcripts"));
  assert.ok(posts.length >= 2);
  for (const req of posts) {
    assert.ok(req.body.turns.length <= 250);
    assert.ok(encoder.encode(JSON.stringify(req.body)).length <= 900_000);
  }
  assert.equal(posts.reduce((n, req) => n + req.body.turns.length, 0), 260);
});

test("pending opt-in turns are cleared on opt-out, sign-out, discard, and account switch", async t => {
  // 1. Opt-out mid-call clears memory-only turns immediately even when offline.
  let offline = true;
  const optOutPanel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => {
      if (offline && path.endsWith("/transcripts")) throw new TypeError("offline");
      return ok(path);
    },
  });
  optOutPanel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: []}});
  optOutPanel.send({event: "transcript", turn: turn("t-optout", 100, "Never after opt-out")});
  await optOutPanel.settle();
  optOutPanel.switchSyncOff();
  await optOutPanel.settle();
  offline = false;
  optOutPanel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 2.1, entries: [], transcripts: [turn("t-optout", 100, "Never after opt-out")]}});
  await optOutPanel.settle();
  assert.equal(optOutPanel.requests.filter(r => r.path.endsWith("/transcripts") && r.body.turns.length > 0).length, 1);

  // 2. Offline sign-out clears pending turns so re-login does not upload old verbatim transcripts.
  let down = true;
  const signOutPanel = await openPanel(t, {
    stored: {syncTranscripts: true},
    workerView: {status: "active", startedAt: 5, entries: [], transcripts: [turn("t-signout", 100, "Before signout")]},
    respond: path => {
      if (down) throw new TypeError("offline");
      if (path === "/api/auth/login") return Response.json({access_token: "new", user: {id: "a", role: "agent"}});
      return ok(path);
    },
  });
  await signOutPanel.settle();
  await signOutPanel.signOut();
  down = false;
  signOutPanel.requests.length = 0;
  signOutPanel.select("#sync-email").value = "agent@x.com";
  signOutPanel.select("#sync-password").value = "pw";
  await signOutPanel.select("#sync-auth-btn").listeners.click();
  await signOutPanel.settle();
  assert.ok(!paths(signOutPanel.requests).some(p => p.endsWith("/transcripts")));
});

test("a transcript refusal (409 turn cap) stops only transcript sync; emotion windows keep syncing", async t => {
  const panel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => path.endsWith("/transcripts")
      ? Response.json({detail: "A session holds at most 5000 transcript turns"}, {status: 409})
      : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: []}});
  panel.send({event: "window", entry: win(0)});
  panel.send({event: "transcript", turn: turn("t-cap", 100, "Over the cap")});
  await panel.settle();
  assert.equal(panel.saved.syncSession.id, "demo");
  assert.equal(panel.saved.syncSession.syncTranscripts, false);
  assert.equal(panel.select("#sync-status").dataset.state, "attention");

  panel.send({event: "window", entry: win(2)});
  panel.send({event: "transcript", turn: turn("t-after", 900, "Not sent")});
  await panel.settle();
  const sent = panel.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(sent, [0, 2]);
  assert.equal(panel.requests.filter(r => r.path.endsWith("/transcripts")).length, 1);
  assert.ok(!paths(panel.requests).includes("/api/sessions/demo/complete"));
  // The next successful window clears the error badge, but the note that transcripts stopped stays.
  assert.equal(panel.select("#sync-status").dataset.state, "syncing");
  assert.match(panel.select("#sync-auth-status").textContent, /Transcript sync was stopped/);
  assert.equal(panel.saved.syncSession.transcriptsStopped, true);
});

test("the transcript opt-in is locked for a live call even before sign-in creates its session", async t => {
  const panel = await openPanel(t, {stored: {token: null, user: null, syncTranscripts: true}, respond: ok});
  assert.equal(panel.select("#sync-transcripts").disabled, false);
  panel.send({event: "status", view: {status: "active", startedAt: 3, entries: [], transcripts: []}});
  await panel.settle();
  assert.equal(panel.select("#sync-transcripts").disabled, true);
  panel.send({event: "status", view: {status: "idle", startedAt: 3, entries: [], transcripts: []}});
  await panel.settle();
  assert.equal(panel.select("#sync-transcripts").disabled, false);
});

test("a failed start keeps the finished call on screen and its pending sync going", async t => {
  let down = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (down) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  down = true;
  panel.send({event: "window", entry: win(2)});
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 8, note: "Analysis stopped.",
    entries: [win(0), win(2)], transcripts: [{clientTurnId: "t1", speaker: "customer", text: "hi", isFinal: true}]}});
  await panel.settle();
  assert.equal(panel.select("#export-transcript-txt").disabled, false);

  // Start on a tab the toolbar button was not clicked on: background.js answers with only an error.
  chrome.tabs.query = async () => [{id: 5}];
  chrome.tabs.get = async () => ({});
  chrome.runtime.sendMessage = async () => ({status: "idle", error: "Click the toolbar button first."});
  down = false;
  panel.wait(1100);
  await panel.select("#toggle").listeners.click();
  assert.equal(panel.select("#capture-error").textContent, "Click the toolbar button first.");
  assert.equal(panel.select("#export-transcript-txt").disabled, false);
  assert.equal(panel.select("#export-csv").disabled, false);
  await panel.settle();
  assert.equal(panel.requests.at(-1).path, "/api/sessions/demo/complete");
  assert.equal(panel.saved.syncSession, null);
});

test("a pending session of a stopped call completes even when the panel only knows an error", async t => {
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "old", captureStartedAt: 3,
      sentKeys: ["0|6"], durationS: 8, unsent: [{start_s: 2, end_s: 8, state: "skipped"}]}},
    workerView: {status: "idle", error: "Model missing."},
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/old/events", "/api/sessions/old/complete"]);
});

test("after a call the panel says why it stopped, not that the estimate still updates", async t => {
  const panel = await openPanel(t, {respond: ok});
  const current = {state: "emotion", label: "anger", probs: [0.9, 0.05, 0.03, 0.02]};
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], current}});
  assert.match(panel.select("#detail").textContent, /Updates about every 2 seconds/);
  panel.send({event: "status", view: {status: "idle", startedAt: 1, entries: [], current, note: "The tab stopped sharing audio."}});
  assert.match(panel.select("#detail").textContent, /^The tab stopped sharing audio\./);
});

test("stopping sync during a transcript upload stops the batches after it", async t => {
  let release;
  const hanging = new Promise(resolve => { release = resolve; });
  const panel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => path.endsWith("/transcripts") ? hanging.then(() => Response.json({})) : ok(path),
  });
  const turns = Array.from({length: 600}, (_, i) => turn(`t-${i}`, i * 10, "words"));
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: turns}});
  await panel.settle();
  panel.switchSyncOff();
  release();
  await panel.settle();
  await panel.settle();
  assert.equal(paths(panel.requests).filter(p => p.endsWith("/transcripts")).length, 1);
  assert.equal(panel.requests.at(-1).path, "/api/sessions/demo/complete");
});

test("a stop in another panel also covers the turns this panel still holds", async t => {
  let down = false;
  const panel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => {
      if (down) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: []}});
  await panel.settle();
  down = true;
  panel.send({event: "transcript", turn: turn("held", 100, "held back")});
  await panel.settle();
  assert.ok(paths(panel.requests).some(p => p.endsWith("/transcripts")));  // tried, not delivered
  panel.requests.length = 0;
  Object.assign(panel.saved, {syncEnabled: false, stoppedCapture: 1});  // what the other panel saves
  down = false;
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  assert.ok(!paths(panel.requests).some(p => p.endsWith("/transcripts")));
});

test("Stop keeps the call on screen when its capture is already gone", async t => {
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)], transcripts: [turn("t1", 0, "hi")]}});
  await panel.settle();
  chrome.runtime.sendMessage = async () => ({status: "idle"});  // background.js: no offscreen document
  panel.wait(1100);
  await panel.select("#toggle").listeners.click();
  await panel.settle();
  assert.equal(panel.select("#state").textContent, "Idle");
  assert.equal(panel.select("#export-csv").disabled, false);
  assert.equal(panel.select("#export-transcript-txt").disabled, false);
  assert.equal(panel.requests.at(-1).path, "/api/sessions/demo/complete");
});

test("a call that ends while an earlier one still waits is reported as not synced", async t => {
  let serverUp = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (!serverUp) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  const note = () => panel.select("#sync-auth-status").textContent;
  const show = (status, startedAt) => {
    panel.send({event: "status", view: {status, startedAt, entries: [win(0)]}});
    return panel.settle();
  };
  await show("active", 1);
  await show("idle", 1);
  assert.doesNotMatch(note(), /last call was not synced/);  // call 1 is pending, not lost
  await show("active", 2);
  assert.match(note(), /earlier call is still waiting.*only if that finishes before this call ends/);
  await show("idle", 2);
  assert.match(note(), /last call was not synced\. Export it/);
  serverUp = true;
  panel.requests.length = 0;
  await show("idle", 2);
  assert.deepEqual(panel.requests.filter(r => r.path === "/api/sessions").map(r => r.body.client_key), ["chrome:1"]);
  // Call 1 is done and the server answers, but the loss stays on screen.
  assert.equal(panel.select("#sync-status").dataset.state, "attention");
  assert.match(note(), /last call was not synced\. Export it/);
});

test("a call is synced, with no loss reported, when the earlier one finishes before it ends", async t => {
  let serverUp = false;
  const panel = await openPanel(t, {
    respond: path => {
      if (!serverUp) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  const show = (status, startedAt) => {
    panel.send({event: "status", view: {status, startedAt, entries: [win(0)]}});
    return panel.settle();
  };
  await show("active", 1);
  await show("idle", 1);
  await show("active", 2);
  serverUp = true;
  await show("active", 2);
  assert.match(panel.select("#sync-auth-status").textContent, /this call is being synced/);
  await show("idle", 2);
  assert.equal(panel.requests.filter(r => r.path.endsWith("/complete")).length, 2);
  assert.equal(panel.select("#sync-status").dataset.state, "authenticated");
  assert.doesNotMatch(panel.select("#sync-auth-status").textContent, /not synced/);
});

test("a create answer lost while its body is read is retried with the same key", async t => {
  let lost = true;
  const panel = await openPanel(t, {
    respond: path => {
      if (path === "/api/sessions" && lost) {
        lost = false;
        return {ok: true, status: 201, text: async () => { throw new TypeError("network error"); }};
      }
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  assert.equal(panel.select("#sync-status").dataset.state, "offline");
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  const creates = panel.requests.filter(r => r.path === "/api/sessions");
  assert.deepEqual(creates.map(r => r.body.client_key), ["chrome:1", "chrome:1"]);
  assert.equal(panel.saved.syncSession.id, "demo");
});

for (const [who, id, kept, lastUserId] of [
  ["the same agent", "a", true, "a"], ["another agent", "b", false, "a"], ["the first agent on this profile", "a", false, null],
]) {
  test(`the transcript opt-in is ${kept ? "kept" : "cleared"} when ${who} signs in`, async t => {
    const panel = await openPanel(t, {
      stored: {token: null, user: null, lastUserId, syncTranscripts: true, sessionTitle: "Call with Mr Lee"},
      respond: path => path === "/api/auth/login"
        ? Response.json({access_token: "new", user: {id, role: "agent", email: "x@x.com"}}) : ok(path),
    });
    panel.select("#sync-email").value = "x@x.com";
    panel.select("#sync-password").value = "demo-password";
    await panel.select("#sync-auth-btn").listeners.click();
    await panel.settle();
    assert.equal(panel.saved.syncTranscripts, kept);
    assert.equal(panel.select("#sync-transcripts").checked, kept);
    assert.equal(panel.saved.sessionTitle, kept ? "Call with Mr Lee" : "");
    assert.equal(panel.select("#sync-title").value, panel.saved.sessionTitle);
    assert.equal(panel.saved.lastUserId, id);
  });
}

test("the old transcript opt-in is gone before a new agent's token can start a sync", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null, lastUserId: "a", syncTranscripts: true},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: "new", user: {id: "b", role: "agent", email: "b@x.com"}}) : ok(path),
  });
  const store = globalThis.chrome.storage.local;
  const write = store.set;
  let optInWithToken;
  store.set = async patch => {
    if (patch.token) optInWithToken = panel.saved.syncTranscripts;
    return write(patch);
  };
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  panel.select("#sync-email").value = "b@x.com";
  panel.select("#sync-password").value = "demo-password";
  await panel.select("#sync-auth-btn").listeners.click();
  assert.equal(optInWithToken, false);
  assert.match(panel.select("#sync-auth-status").textContent, /Transcript sync was turned off for the new account/);
  await panel.settle();
  assert.equal(panel.saved.syncSession.syncTranscripts, false);
});

test("a call whose sync was stopped offline is completed without the whole call's duration", async t => {
  let serverUp = true;
  const panel = await openPanel(t, {
    respond: path => {
      if (!serverUp) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  serverUp = false;
  panel.switchSyncOff();
  await panel.settle();
  serverUp = true;
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 1800, entries: [win(0)]}});
  await panel.settle();
  const complete = panel.requests.filter(r => r.path.endsWith("/complete")).at(-1);
  assert.equal(complete.body.duration_s, undefined);  // the server then uses the last window's end
});

// The call runs and ends in one browser run; Chrome then quits, and only what was stored is left.
for (const [how, failure] of [
  ["the server was down from its start", () => { throw new TypeError("Failed to fetch"); }],
  ["the sign-in expired during it", path => path.endsWith("/events")
    ? Response.json({detail: "Token revoked"}, {status: 401}) : ok(path)],
]) {
  test(`a call keeps its windows and duration across a browser restart when ${how}`, async t => {
    let respond = failure;
    const first = await openPanel(t, {respond: path => respond(path)});
    first.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
    for (const start of [0, 2, 4]) {
      first.send({event: "window", entry: win(start)});
      await first.settle();
    }
    first.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 12, entries: [0, 2, 4].map(win)}});
    await first.settle();
    const stored = JSON.parse(JSON.stringify(first.saved));
    assert.ok(!JSON.stringify(stored.syncSession).includes("text"));

    respond = path => path === "/api/auth/login"
      ? Response.json({access_token: "new", user: {id: "a", role: "agent", email: "agent@x.com"}}) : ok(path);
    const second = await openPanel(t, {stored: {...stored, token: null, tokenUrl: null, user: null}, respond: path => respond(path)});
    second.select("#sync-email").value = "agent@x.com";
    second.select("#sync-password").value = "demo-password";
    await second.select("#sync-auth-btn").listeners.click();
    await second.settle();
    const sent = second.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
    assert.deepEqual(sent, [0, 2, 4]);
    assert.equal(second.requests.find(r => r.path.endsWith("/complete")).body.duration_s, 12);
  });
}

test("a signed-out panel adds its windows to the stored call without undoing another panel's changes", async t => {
  const call = {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: ["0|6"]};
  const panel = await openPanel(t, {
    stored: {token: null, user: null, syncSession: call},
    workerView: {status: "active", startedAt: 1, entries: [win(0)]},
    respond: ok,
  });
  // Another panel has since sent window 2, kept window 4 and stopped transcripts.
  panel.saved.syncSession = {...call, sentKeys: ["0|6", "2|8"], unsent: [{state: "skipped", start_s: 4, end_s: 10}], transcriptsStopped: true};
  for (const start of [2, 6]) panel.send({event: "window", entry: win(start)});
  await panel.settle();
  assert.deepEqual(panel.saved.syncSession.unsent.map(e => e.start_s), [4, 6]);
  assert.deepEqual(panel.saved.syncSession.sentKeys, ["0|6", "2|8"]);
  assert.equal(panel.saved.syncSession.transcriptsStopped, true);

  Object.assign(panel.saved, {syncSession: null, endedCaptureStartedAt: 1});  // finished or discarded there
  panel.send({event: "window", entry: win(8)});
  await panel.settle();
  assert.equal(panel.saved.syncSession, null);
  assert.equal(panel.requests.length, 0);
});

for (const [what, change] of [
  ["a new capture starts", panel => panel.send({event: "status", view: {status: "active", startedAt: 9, entries: []}})],
  ["sync is unticked", panel => panel.switchSyncOff()],
]) {
  test(`a stale signed-out panel does not bring back a call finished in another panel when ${what}`, async t => {
    const panel = await openPanel(t, {
      stored: {token: null, user: null,
        syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: []}},
      workerView: {status: "active", startedAt: 1, entries: [win(0)]},
      respond: ok,
    });
    Object.assign(panel.saved, {syncSession: null, endedCaptureStartedAt: 1});  // the other panel completed it
    change(panel);
    await panel.settle();
    assert.equal(panel.saved.syncSession, null);
  });
}

test("a signed-in panel does not bring back a call that another panel finished before signing out", async t => {
  const panel = await openPanel(t, {
    respond: path => path.endsWith("/complete") ? Response.json({detail: "Token revoked"}, {status: 401}) : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  assert.equal(panel.saved.syncSession.id, "demo");
  Object.assign(panel.saved, {syncSession: null, endedCaptureStartedAt: 1});
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 6, entries: [win(0)]}});
  await panel.settle();
  assert.equal(panel.saved.syncSession, null);
  assert.ok(!paths(panel.requests).some(p => p.endsWith("/complete")));
});

test("a typed title does not pass from a refused call to the next one", async t => {
  const panel = await openPanel(t, {
    stored: {sessionTitle: "Billing - Mrs Durand"},
    respond: path => path.endsWith("/events") ? Response.json({detail: "Session completed"}, {status: 409}) : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  assert.equal(panel.requests[0].body.title, "Billing - Mrs Durand");
  assert.equal(panel.select("#sync-title").value, "");
  assert.equal(panel.saved.sessionTitle, "");
});

test("the sign-out progress stays on screen while the panel redraws", async t => {
  let answer;
  const panel = await openPanel(t, {
    respond: path => path === "/api/auth/logout" ? new Promise(resolve => { answer = () => resolve(ok(path)); }) : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await panel.settle();
  const signingOut = panel.signOut();
  await panel.settle();
  panel.storageChanged({stoppedCapture: {newValue: 1}});  // Chrome reports the panel's own writes too
  await panel.settle();
  assert.equal(panel.select("#sync-auth-btn").textContent, "Signing out…");
  assert.match(panel.select("#sync-auth-status").textContent, /then signing out/);
  answer();
  await signingOut;
  assert.equal(panel.select("#sync-auth-btn").textContent, "Log in");
});

test("windows recorded after a signed-out stop stay on this computer, also after the panel is reopened", async t => {
  let revoked = false;
  const respond = path => {
    if (path === "/api/auth/login") {
      return Response.json({access_token: "new", user: {id: "a", role: "agent", email: "agent@x.com"}});
    }
    return revoked && path.endsWith("/events") ? Response.json({detail: "Token revoked"}, {status: 401}) : ok(path);
  };
  const panel = await openPanel(t, {respond});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  revoked = true;
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  panel.switchSyncOff();
  await panel.settle();
  revoked = false;

  const reopened = await openPanel(t, {
    stored: JSON.parse(JSON.stringify(panel.saved)),
    workerView: {status: "active", startedAt: 1, entries: [0, 2, 4, 6].map(win)},
    respond,
  });
  await reopened.settle();
  assert.deepEqual(reopened.saved.syncSession.unsent.map(e => e.start_s), [2]);
  reopened.select("#sync-email").value = "agent@x.com";
  reopened.select("#sync-password").value = "demo-password";
  await reopened.select("#sync-auth-btn").listeners.click();
  await reopened.settle();
  const sent = reopened.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(sent, [2]);
});

for (const [who, token] of [["signed in", "demo-token"], ["signed out", null]]) {
  test(`the transcript opt-in can be withdrawn between calls while a call still waits (${who})`, async t => {
    let down = true;
    const respond = path => {
      if (down) throw new TypeError("Failed to fetch");
      return path === "/api/auth/login"
        ? Response.json({access_token: "new", user: {id: "a", role: "agent", email: "agent@x.com"}}) : ok(path);
    };
    const call = {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: [], syncTranscripts: true};
    const ended = {status: "idle", startedAt: 1, durationS: 6, entries: [win(0)], transcripts: [turn("t-1", 100, "Private speech")]};
    const panel = await openPanel(t, {
      stored: {token, syncTranscripts: true, syncSession: call}, workerView: ended, respond,
    });
    await panel.settle();
    const box = panel.select("#sync-transcripts");
    assert.equal(box.disabled, false);
    box.checked = false;
    box.listeners.change();
    await panel.settle();
    assert.equal(panel.saved.syncTranscripts, false);
    assert.equal(panel.saved.syncSession.syncTranscripts, false);

    down = false;
    const reopened = await openPanel(t, {
      stored: JSON.parse(JSON.stringify({...panel.saved, token: "demo-token"})), workerView: ended, respond,
    });
    await reopened.settle();
    assert.ok(paths(reopened.requests).some(p => p.endsWith("/complete")));
    assert.ok(!paths(reopened.requests).some(p => p.endsWith("/transcripts")));
  });
}

test("an opt-in withdrawn in one panel also covers the turns another panel holds", async t => {
  let down = true;
  const panel = await openPanel(t, {
    stored: {syncTranscripts: true},
    respond: path => {
      if (down && path !== "/api/sessions") throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [], transcripts: [turn("t-1", 100, "Private speech")]}});
  await panel.settle();
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 6, entries: [], transcripts: [turn("t-1", 100, "Private speech")]}});
  await panel.settle();
  down = false;
  panel.requests.length = 0;
  panel.saved.syncTranscripts = false;  // unticked in the other panel
  panel.storageChanged({syncTranscripts: {newValue: false}});
  await panel.settle();
  assert.ok(paths(panel.requests).some(p => p.endsWith("/complete")));
  assert.ok(!paths(panel.requests).some(p => p.endsWith("/transcripts")));
});

test("an opt-in ticked mid-call is refused even while an earlier call's request hangs", async t => {
  let answer;
  const panel = await openPanel(t, {
    stored: {syncSession: {agentId: "a", baseUrl: "http://localhost:8000", id: "old", captureStartedAt: 1, sentKeys: []}},
    workerView: {status: "idle", startedAt: 1, durationS: 6, entries: [win(0)]},
    respond: path => path === "/api/sessions/old/events"
      ? new Promise(resolve => { answer = () => resolve(ok(path)); }) : ok(path),
  });
  await panel.settle();
  panel.send({event: "status", view: {status: "active", startedAt: 2, entries: [], transcripts: []}});
  panel.send({event: "transcript", turn: turn("t-early", 100, "Said before the opt-in")});
  const box = panel.select("#sync-transcripts");
  box.checked = true;
  box.listeners.change();
  assert.equal(box.checked, false);
  assert.equal(box.disabled, true);
  answer();
  await panel.settle();
  await panel.settle();
  assert.equal(panel.saved.syncSession.captureStartedAt, 2);
  assert.equal(panel.saved.syncSession.syncTranscripts, false);
  assert.ok(!paths(panel.requests).some(p => p.endsWith("/transcripts")));
});

test("another panel's stop during a slow request keeps the windows recorded before it", async t => {
  let answer;
  const panel = await openPanel(t, {
    respond: path => path.endsWith("/events") && !answer
      ? new Promise(resolve => { answer = () => resolve(ok(path)); }) : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  panel.send({event: "window", entry: win(2)});  // recorded while the request for window 0 hangs
  Object.assign(panel.saved, {syncEnabled: false, stoppedCapture: 1});  // the other panel then closes
  panel.storageChanged({syncEnabled: {newValue: false}, stoppedCapture: {newValue: 1}});
  await panel.settle();
  panel.send({event: "window", entry: win(4)});  // after the stop: never sent
  answer();
  await panel.settle();
  await panel.settle();
  const sent = panel.requests.filter(r => r.path.endsWith("/events")).flatMap(r => r.body.events.map(e => e.start_s));
  assert.deepEqual(sent, [0, 2]);
  assert.equal(panel.requests.at(-1).path, "/api/sessions/demo/complete");
});

for (const down of [false, true]) {
  test(`a panel still holding a call another panel finished leaves the next call alone (server ${down ? "down" : "up"})`, async t => {
    let offline = false;
    const done = new Set();
    const respond = (path, request) => {
      if (offline) throw new TypeError("Failed to fetch");
      if (path === "/api/sessions") return Response.json({id: `s${JSON.parse(request.body).client_key.split(":")[1]}`});
      const [, id, action] = path.match(/sessions\/(\w+)\/(\w+)$/);
      if (action === "complete") done.add(id);
      else if (done.has(id)) return Response.json({detail: "Session is already completed"}, {status: 409});
      return Response.json({});
    };
    const first = await openPanel(t, {respond});
    const second = await openPanel(t, {respond, beside: first});
    const both = message => { first.send(message); second.send(message); };
    both({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
    await first.settle();
    offline = true;  // the server goes away as the call ends: both panels keep its last window
    both({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0), win(2)]}});
    await first.settle();
    assert.equal(second.select("#sync-status").dataset.state, "offline");

    offline = false;
    const next = {event: "status", view: {status: "active", startedAt: 2, entries: [win(0)]}};
    first.send(next);  // retries call 1, finishes it and starts syncing the next call
    await first.settle();
    await first.settle();
    assert.deepEqual([...done], ["s1"]);
    offline = true;
    first.send({event: "window", entry: win(2)});  // saved, not yet sent
    await first.settle();
    const pending = structuredClone(first.saved.syncSession);
    assert.deepEqual([pending.captureStartedAt, pending.unsent.map(e => e.start_s)], [2, [2]]);

    offline = down;
    const sent = first.requests.length;
    second.select("#sync-enabled").listeners.change();  // anything that makes it try call 1 again
    await second.settle();
    await second.settle();
    assert.equal(first.saved.syncSession?.captureStartedAt, 2);
    assert.equal(first.saved.endedCaptureStartedAt, 1);
    assert.doesNotMatch(second.select("#sync-auth-status").textContent, /stopped this call/);
    assert.ok(!paths(first.requests.slice(sent)).some(path => path.includes("/s1/")));  // nothing more for call 1
  });
}

test("windows only one of two signed-in panels holds survive the other panel's save", async t => {
  let offline = true;
  const respond = path => {
    if (offline) throw new TypeError("Failed to fetch");
    return ok(path);
  };
  const first = await openPanel(t, {respond});
  const second = await openPanel(t, {respond, beside: first});
  const view = {status: "active", startedAt: 1, entries: [win(0)]};
  for (const panel of [first, second]) panel.send({event: "status", view});
  await first.settle();
  await first.settle();
  first.send({event: "window", entry: win(2)});  // the other panel has not heard of it
  await first.settle();
  assert.deepEqual(first.saved.syncSession.unsent.map(e => e.start_s), [0, 2]);
  second.select("#sync-enabled").listeners.change();
  await second.settle();
  await second.settle();
  assert.deepEqual(first.saved.syncSession.unsent.map(e => e.start_s), [0, 2]);
});

test("a signed-out panel keeps the windows of a call that a panel now closed had started", async t => {
  const panel = await openPanel(t, {stored: {token: null, user: null}, respond: ok});
  // Another panel signs in, reserves the call and is closed.
  panel.saved.syncSession = {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: []};
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  panel.send({event: "window", entry: win(2)});
  await panel.settle();
  panel.send({event: "status", view: {status: "active", startedAt: 5, entries: []}});  // the next call replaces it
  await panel.settle();
  assert.deepEqual(panel.saved.syncSession.unsent.map(e => e.start_s), [0, 2]);
  assert.equal(panel.requests.length, 0);
});

test("a call started after the clock was set back is synced like any other", async t => {
  const panel = await openPanel(t, {stored: {endedCaptureStartedAt: 5000, sessionTitle: "Refund"}, respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1000, entries: [win(0)]}});
  await panel.settle();
  assert.equal(panel.requests[0].body.title, "Refund");
  panel.send({event: "status", view: {status: "idle", startedAt: 1000, durationS: 6, entries: [win(0)]}});
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  assert.equal(panel.saved.endedCaptureStartedAt, 1000);
});

test("a double-click does not confirm an action that cannot be undone", async t => {
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  const box = panel.select("#sync-enabled");
  for (let i = 0; i < 2; i += 1) {
    box.checked = false;
    box.listeners.change();
  }
  assert.equal(box.checked, true);
  assert.match(panel.select("#sync-auth-status").textContent, /^Untick again/);
  const signOut = panel.select("#sync-auth-btn");
  await signOut.listeners.click();
  await signOut.listeners.click();
  await panel.settle();
  assert.equal(panel.saved.token, "demo-token");
  assert.equal(signOut.textContent, "Click again to sign out");
  panel.wait(1100);  // the question has been on screen: now it counts
  await signOut.listeners.click();
  assert.equal(panel.saved.token, null);
});

test("a double-click on Stop does not start a new analysis over the finished call", async t => {
  const replies = {stop: {status: "idle", startedAt: 1, durationS: 6, entries: [win(0)]}, start: {status: "active", startedAt: 2, entries: []}};
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  panel.wait(1100);
  const commands = [];
  chrome.runtime.sendMessage = async ({command}) => { commands.push(command); return replies[command]; };
  chrome.tabs.query = async () => [{id: 1}];
  const toggle = panel.select("#toggle");
  await toggle.listeners.click();
  assert.equal(toggle.disabled, true);
  await toggle.listeners.click();
  assert.deepEqual(commands, ["stop"]);
  panel.wait(1100);
  await toggle.listeners.click();
  assert.deepEqual(commands, ["stop", "start"]);
});

test("a transcript opt-in ticked while Start is unanswered is refused", async t => {
  const panel = await openPanel(t, {respond: ok});
  let started;
  chrome.runtime.sendMessage = () => new Promise(resolve => { started = resolve; });
  chrome.tabs.query = async () => [{id: 1}];
  const click = panel.select("#toggle").listeners.click();
  await panel.settle();
  const box = panel.select("#sync-transcripts");
  box.checked = true;
  box.listeners.change();
  assert.equal(box.checked, false);
  started({status: "active", startedAt: 1, entries: []});
  await click;
  await panel.settle();
  assert.equal(panel.saved.syncSession.syncTranscripts, false);
});

test("the title typed in one panel names the call that another panel creates", async t => {
  const first = await openPanel(t, {respond: ok});
  const second = await openPanel(t, {respond: ok, beside: first});
  Object.assign(second.select("#sync-title"), {value: "Refund"}).listeners.change();
  Object.assign(second.select("#sync-language"), {value: "fr"}).listeners.change();
  await second.settle();
  first.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await first.settle();
  assert.deepEqual([first.requests[0].body.title, first.requests[0].body.language], ["Refund", "fr"]);
});

for (const [answer, status] of [["accepted", 200], ["refused", 409]]) {
  test(`a request still running at the next login is credited to its own call (${answer})`, async t => {
    let offline = false;
    let release;
    let held = false;
    const respond = (path, request) => {
      if (offline) throw new TypeError("Failed to fetch");
      if (path === "/api/auth/login") return Response.json({access_token: "new", user: {id: "a", role: "agent", email: "agent@x.com"}});
      if (path === "/api/sessions") return Response.json({id: `s${JSON.parse(request.body).client_key.split(":")[1]}`});
      if (path === "/api/sessions/s1/events" && !held) {
        held = true;
        return new Promise(resolve => { release = () => resolve(Response.json({detail: "Session is already completed"}, {status})); });
      }
      return Response.json({});
    };
    const first = await openPanel(t, {respond});
    const second = await openPanel(t, {respond, beside: first});
    const both = message => { first.send(message); second.send(message); };
    offline = true;  // call 1 waits in both panels
    both({event: "status", view: {status: "active", startedAt: 1, entries: [win(0), win(2)]}});
    await first.settle();
    both({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0), win(2)]}});
    await first.settle();
    offline = false;
    first.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});  // its upload of call 1 hangs
    await first.settle();
    second.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});  // finishes call 1, creates call 2
    await second.settle();
    await second.settle();
    assert.equal(first.saved.syncSession.id, "s2");

    first.saved.token = null;  // signed out in the dashboard, then in again here
    for (const changed of first.storageListeners) changed({token: {newValue: null}}, "session");
    await first.settle();
    first.select("#sync-email").value = "agent@x.com";
    first.select("#sync-password").value = "password";
    const login = first.select("#sync-auth-btn").listeners.click();
    await first.settle();
    assert.ok(release, "the upload of call 1 is still running");
    release();
    await login;
    both({event: "window", entry: win(0)});  // the same times as in call 1
    both({event: "window", entry: win(2)});
    await first.settle();
    await first.settle();
    const sent = first.requests.filter(r => r.path === "/api/sessions/s2/events").flatMap(r => r.body.events.map(e => e.start_s));
    assert.deepEqual([...new Set(sent)].sort(), [0, 2]);
    assert.ok(!paths(first.requests).includes("/api/sessions/s2/complete"));
    assert.equal(first.select("#sync-status").dataset.state, "syncing");
  });
}

test("the transcript opt-in can be ticked only while signed in", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: "new", user: {id: "a", role: "agent", email: "agent@x.com"}}) : ok(path),
  });
  const box = panel.select("#sync-transcripts");
  assert.equal(box.disabled, true);
  box.checked = true;  // e.g. signed out by another panel, before this one is redrawn
  box.listeners.change();
  await panel.settle();
  assert.equal(box.checked, false);
  assert.ok(!panel.saved.syncTranscripts);

  panel.select("#sync-email").value = "agent@x.com";
  panel.select("#sync-password").value = "demo-password";
  await panel.select("#sync-auth-btn").listeners.click();
  assert.equal(box.disabled, false);
  box.checked = true;
  box.listeners.change();
  await panel.settle();
  assert.equal(panel.saved.syncTranscripts, true);
});

test("a panel closed during a slow sign-out leaves nobody signed in", async t => {
  let answer;
  const respond = path => path.endsWith("/events") && !answer
    ? new Promise(resolve => { answer = () => resolve(ok(path)); }) : ok(path);
  const other = await openPanel(t, {respond});
  const panel = await openPanel(t, {respond, beside: other});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  const signingOut = panel.signOut();
  await panel.settle();
  assert.ok(answer, "the upload is still running");
  assert.equal(panel.saved.token, null);  // what a reopened panel would find
  assert.equal(panel.saved.user, null);
  assert.equal(other.select("#sync-auth-btn").textContent, "Log in");
  assert.match(panel.select("#sync-auth-status").textContent, /Keep this panel open/);

  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)]}});
  await panel.settle();
  panel.select("#sync-transcripts").checked = true;  // whoever ticks it now is not the agent signing out
  panel.select("#sync-transcripts").listeners.change();
  assert.equal(panel.select("#sync-transcripts").checked, false);

  answer();  // left open, it still finishes the call and signs out on the server
  await signingOut;
  assert.deepEqual(paths(panel.requests), ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete", "/api/auth/logout"]);
  assert.equal(panel.saved.syncSession, null);
  assert.equal(panel.select("#sync-auth-btn").textContent, "Log in");
});

test("a call another agent stores during this agent's sign-in is never sent with this agent's account", async t => {
  const panel = await openPanel(t, {
    stored: {token: null, user: null, lastUserId: "b"},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: "new", user: {id: "b", role: "agent", email: "b@x.com"}})
      : Response.json({detail: "Not your session"}, {status: 403}),
  });
  const call = {id: "sA", captureStartedAt: 1, agentId: "a", baseUrl: "http://localhost:8000", sentKeys: [],
    unsent: [{start_s: 0, end_s: 6, state: "skipped"}]};
  const store = globalThis.chrome.storage.local;
  const read = store.get;
  store.get = async defaults => {
    if ("lastUserId" in defaults) {  // the owner of the pending call has been checked by now
      panel.saved.syncSession = call;
      panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
      await panel.settle();
    }
    return read(defaults);
  };
  panel.select("#sync-email").value = "b@x.com";
  panel.select("#sync-password").value = "demo-password";
  await panel.select("#sync-auth-btn").listeners.click();
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/auth/login"]);
  assert.equal(panel.saved.syncSession.id, "sA");
  assert.match(panel.select("#sync-auth-status").textContent, /Sign in with its original agent account/);
});

test("a call that another panel is just completing is not reported as stopped by the server", async t => {
  let completing;  // the first panel's /complete: carried out, but its answer is still on the way
  let events = 0;
  let refuse;
  const respond = path => {
    if (path.endsWith("/events")) {
      events += 1;
      if (events === 2) return new Promise(resolve => { refuse = () => resolve(Response.json({detail: "Session is already completed"}, {status: 409})); });
    }
    if (path.endsWith("/complete") && !completing) return new Promise(resolve => { completing = () => resolve(ok(path)); });
    return ok(path);
  };
  const first = await openPanel(t, {respond});
  const second = await openPanel(t, {respond, beside: first});
  first.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await first.settle();
  second.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await second.settle();
  const ended = {event: "status", view: {status: "idle", startedAt: 1, durationS: 8, entries: [win(0)]}};
  first.send(ended);
  second.send(ended);
  await first.settle();
  assert.ok(completing && refuse, "one panel completes the call while the other's upload is running");
  refuse();
  await second.settle();
  for (const panel of [first, second]) assert.doesNotMatch(panel.select("#sync-auth-status").textContent, /server stopped/);
  completing();
  await first.settle();
  for (const panel of [first, second]) {
    assert.doesNotMatch(panel.select("#sync-auth-status").textContent, /server stopped/);
    assert.equal(panel.select("#sync-status").dataset.state, "authenticated");
  }
  assert.equal(first.saved.syncSession, null);
});

const agentLogin = (id = "a") => Response.json({access_token: "new", user: {id, role: "agent", email: "agent@x.com"}});
const logIn = async panel => {
  panel.select("#sync-email").value = "agent@x.com";
  panel.select("#sync-password").value = "demo-password";
  await panel.select("#sync-auth-btn").listeners.click();
  await panel.settle();
};
const statusText = panel => panel.select("#sync-auth-status").textContent;

test("an older note never hides that the next call is not recorded", async t => {
  // The server refused call 1; sync is then switched off.
  const refused = await openPanel(t, {
    respond: path => path.endsWith("/events") ? Response.json({detail: "Session is already completed"}, {status: 409}) : ok(path),
  });
  refused.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await refused.settle();
  refused.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)]}});
  refused.switchSyncOff();
  refused.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});
  await refused.settle();
  assert.match(statusText(refused), /Sync is off, so this call is not recorded/);
  assert.doesNotMatch(statusText(refused), /this call's sync/);  // the refusal was about call 1

  // Another agent's opt-in was reset at sign-in, and sync is off on this profile.
  const reset = await openPanel(t, {
    stored: {token: null, user: null, lastUserId: "b", syncTranscripts: true, syncEnabled: false},
    respond: path => path === "/api/auth/login" ? agentLogin() : ok(path),
  });
  await logIn(reset);
  assert.match(statusText(reset), /Transcript sync was turned off/);
  reset.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await reset.settle();
  assert.match(statusText(reset), /Sync is off, so this call is not recorded/);
  reset.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: []}});
  await reset.signOut();
  assert.equal(statusText(reset), "Not signed in");  // the box it pointed to is locked now

  // A pending call was discarded while signed out.
  const discarded = await openPanel(t, {
    stored: {token: null, user: null, syncSession: {id: "old", captureStartedAt: 1, agentId: "a", baseUrl: "http://localhost:8000"}},
    respond: ok,
  });
  await discarded.select("#sync-discard").listeners.click();
  discarded.wait(1100);
  await discarded.select("#sync-discard").listeners.click();
  discarded.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});
  await discarded.settle();
  assert.match(statusText(discarded), /signed out, so it is not syncing this call/);
});

test("a call started while the panel is still signing out is not sent with the old sign-in", async t => {
  let release;
  const panel = await openPanel(t, {
    respond: path => {
      if (path === "/api/auth/login") return agentLogin();
      if (path === "/api/sessions/demo/events" && !release) return new Promise(resolve => { release = () => resolve(ok(path)); });
      return ok(path);
    },
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)]}});  // queues a sync
  const signingOut = panel.signOut();
  await panel.settle();
  panel.send({event: "status", view: {status: "active", startedAt: 2, entries: [win(0)]}});  // perhaps the next agent
  await panel.settle();
  release();
  await signingOut;
  await panel.settle();
  assert.deepEqual(paths(panel.requests),
    ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete", "/api/auth/logout"]);

  await logIn(panel);  // whoever signs in next can still sync it from its start
  assert.deepEqual(panel.requests.filter(r => r.path === "/api/sessions").map(r => r.body.client_key), ["chrome:1", "chrome:2"]);
  assert.equal(panel.select("#sync-status").dataset.state, "syncing");
});

for (const between of ["after a stop", "replacing it directly"]) {
  test(`a full disk neither repeats a finished call nor loses the next one (${between})`, async t => {
    const panel = await openPanel(t, {respond: async path => {
      await sleep(2);
      return path === "/api/sessions" ? Response.json({id: `s${panel.requests.filter(r => r.path === path).length}`}) : ok(path);
    }});
    panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
    await sleep(40);
    globalThis.chrome.storage.local.set = async () => { throw new Error("QUOTA_BYTES"); };
    if (between === "after a stop") {
      panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)]}});
      await sleep(40);
    }
    panel.send({event: "status", view: {status: "active", startedAt: 2, entries: [win(0)]}});
    await sleep(80);
    const sent = paths(panel.requests);
    assert.equal(sent.filter(p => p === "/api/sessions/s1/complete").length, 1);
    assert.ok(sent.includes("/api/sessions/s2/events"));
    panel.send({event: "status", view: {status: "idle", startedAt: 2, durationS: 9, entries: [win(0)]}});  // ends any loop
    await sleep(20);
  });
}

test("a call that ended while the disk was full is not taken up again once saving works", async t => {
  const panel = await openPanel(t, {respond: async path => {
    await sleep(2);
    return path.endsWith("/events") ? Response.json({detail: "Session is already completed"}, {status: 409}) : ok(path);
  }});
  const store = globalThis.chrome.storage.local;
  const write = store.set;
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await sleep(20);
  store.set = async () => { throw new Error("QUOTA_BYTES"); };
  panel.send({event: "window", entry: win(0)});  // refused: this call's sync is over
  await sleep(30);
  store.set = write;
  for (const start of [2, 4]) {
    panel.send({event: "window", entry: win(start)});
    await sleep(30);
  }
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: []}});  // ends any loop
  await sleep(20);
  assert.deepEqual(paths(panel.requests), ["/api/sessions", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
});

test("a transcript opt-in withdrawn while the disk is full still counts, and is saved later", async t => {
  const panel = await openPanel(t, {stored: {syncTranscripts: true}, respond: ok});
  const store = globalThis.chrome.storage.local;
  const write = store.set;
  store.set = async () => { throw new Error("QUOTA_BYTES"); };
  const box = panel.select("#sync-transcripts");
  box.checked = false;
  box.listeners.change();
  await panel.settle();
  assert.equal(box.checked, false);
  assert.match(statusText(panel), /could not be saved/);

  const spoken = [turn("t-1", 100, "Private speech")];
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)], transcripts: spoken}});
  await panel.settle();
  store.set = write;
  panel.send({event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)], transcripts: spoken}});
  await panel.settle();
  await panel.settle();
  assert.ok(paths(panel.requests).includes("/api/sessions/demo/complete"));
  assert.ok(!paths(panel.requests).includes("/api/sessions/demo/transcripts"));
  assert.equal(panel.saved.syncTranscripts, false);

  box.checked = true;  // a later opt-in is not undone by the withdrawal
  box.listeners.change();
  await panel.settle();
  panel.send({event: "status", view: {status: "active", startedAt: 2, entries: [], transcripts: []}});
  await panel.settle();
  assert.equal(box.checked, true);
  assert.equal(panel.saved.syncSession.syncTranscripts, true);
});

const diskFull = () => {
  const store = globalThis.chrome.storage.local;
  const write = store.set;
  store.set = async patch => {
    if (!("token" in patch)) throw new Error("QUOTA_BYTES");  // the sign-in is kept in memory, not on the disk
    return write(patch);
  };
  return () => { store.set = write; };
};

test("a withdrawal made signed out while the disk is full is saved once there is room", async t => {
  const panel = await openPanel(t, {stored: {token: null, user: null, syncTranscripts: true}, respond: ok});
  const free = diskFull();
  panel.select("#sync-transcripts").checked = false;
  panel.select("#sync-transcripts").listeners.change();
  await panel.settle();
  assert.match(statusText(panel), /could not be saved/);
  free();
  panel.send({event: "status", view: {status: "idle", entries: []}});  // runs a sync, as the retry timer does
  await panel.settle();
  assert.equal(panel.saved.syncTranscripts, false);
  assert.equal(statusText(panel), "Not signed in");
});

test("logging in while the disk is full does not undo a transcript withdrawal", async t => {
  let down = true;
  const spoken = [turn("t-1", 100, "Private speech")];
  const call = {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: [], syncTranscripts: true};
  const panel = await openPanel(t, {
    stored: {token: null, user: null, lastUserId: "a", syncTranscripts: true, syncSession: call},
    workerView: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)], transcripts: spoken},
    respond: path => {
      if (path === "/api/auth/login") return agentLogin();
      if (down) throw new TypeError("Failed to fetch");
      return ok(path);
    },
  });
  await panel.settle();
  const free = diskFull();
  panel.select("#sync-transcripts").checked = false;
  panel.select("#sync-transcripts").listeners.change();
  await panel.settle();
  down = false;
  await logIn(panel);
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/auth/login", "/api/sessions/demo/events", "/api/sessions/demo/complete"]);
  free();
});

test("logging in while the disk is full does not undo a stop, nor lose windows that could not be saved", async t => {
  let revoked = false;
  const respond = (path, request) => {
    if (path === "/api/auth/login") { revoked = false; return agentLogin(); }
    if (revoked) return Response.json({detail: "Token revoked"}, {status: 401});
    return path === "/api/sessions" ? Response.json({id: `s${JSON.parse(request.body).client_key.split(":")[1]}`}) : ok(path);
  };
  const sent = (panel, id) => panel.requests.filter(r => r.path === `/api/sessions/${id}/events` && r.body)
    .flatMap(r => r.body.events.map(e => e.start_s));

  const stopped = await openPanel(t, {stored: {token: null, user: null, lastUserId: "a"}, respond});
  let free = diskFull();
  stopped.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await stopped.settle();
  stopped.switchSyncOff();
  await stopped.settle();
  stopped.select("#sync-enabled").checked = true;  // for the next call
  stopped.select("#sync-enabled").listeners.change();
  stopped.send({event: "window", entry: win(2)});
  stopped.saved.syncEnabled = true;
  await logIn(stopped);
  await stopped.settle();
  assert.deepEqual(paths(stopped.requests), ["/api/auth/login"]);
  free();

  const pending = await openPanel(t, {stored: {lastUserId: "a"}, respond});
  pending.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await pending.settle();
  free = diskFull();
  revoked = true;
  pending.send({event: "window", entry: win(0)});
  await pending.settle();
  pending.send({event: "status", view: {status: "active", startedAt: 2, entries: []}});  // window 0 is only in this panel now
  await pending.settle();
  pending.requests.length = 0;
  await logIn(pending);
  await pending.settle();
  assert.deepEqual(sent(pending, "s1"), [0]);
  assert.ok(paths(pending.requests).includes("/api/sessions/s1/complete"));
  free();
});

test("a finished call that a full disk kept in storage is removed once there is room", async t => {
  const panel = await openPanel(t, {respond: ok});
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: [win(0)]}});
  await panel.settle();
  const free = diskFull();
  const ended = {event: "status", view: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)]}};
  panel.send(ended);
  await panel.settle();
  assert.ok(paths(panel.requests).includes("/api/sessions/demo/complete"));
  assert.equal(panel.saved.syncSession.id, "demo");  // another agent could not sign in on this profile
  free();
  panel.send(ended);  // runs a sync, as the retry timer does
  await panel.settle();
  assert.equal(panel.saved.syncSession, null);
  assert.equal(panel.saved.endedCaptureStartedAt, 1);
  assert.equal(paths(panel.requests).filter(p => p.endsWith("/complete")).length, 1);
});

test("a sign-in that expires after the first sign-out click withdraws the question", async t => {
  let revoked = false;
  const panel = await openPanel(t, {
    respond: path => revoked ? Response.json({detail: "Token revoked"}, {status: 401}) : ok(path),
  });
  panel.send({event: "status", view: {status: "active", startedAt: 1, entries: []}});
  await panel.settle();
  await panel.select("#sync-auth-btn").listeners.click();
  assert.equal(panel.select("#sync-auth-btn").textContent, "Click again to sign out");
  revoked = true;
  panel.send({event: "window", entry: win(0)});
  await panel.settle();
  assert.equal(panel.select("#sync-auth-btn").textContent, "Log in");
  assert.match(statusText(panel), /You were signed out/);
  panel.wait(1100);
  await panel.select("#sync-auth-btn").listeners.click();
  assert.equal(statusText(panel), "Enter email and password.");
});

test("a withdrawal that reached only the setting still covers the pending call of a reopened panel", async t => {
  // Two writes: the setting, then the call. The second one failed, or Chrome quit before it.
  const call = {agentId: "a", baseUrl: "http://localhost:8000", id: "demo", captureStartedAt: 1, sentKeys: [], syncTranscripts: true};
  const panel = await openPanel(t, {
    stored: {syncTranscripts: false, syncSession: call},
    workerView: {status: "idle", startedAt: 1, durationS: 9, entries: [win(0)], transcripts: [turn("t-1", 100, "Private speech")]},
    respond: ok,
  });
  await panel.settle();
  assert.deepEqual(paths(panel.requests), ["/api/sessions/demo/events", "/api/sessions/demo/complete"]);
});

test("one failed save at sign-in does not pass an agent's opt-in to another agent", async t => {
  let user = "b";
  const panel = await openPanel(t, {
    stored: {token: null, user: null, lastUserId: "a"},
    respond: path => path === "/api/auth/login"
      ? Response.json({access_token: `token-${user}`, user: {id: user, role: "agent", email: `${user}@x.com`}}) : ok(path),
  });
  const store = globalThis.chrome.storage.local;
  const write = store.set;
  store.set = async patch => {
    if ("email" in patch) throw new Error("QUOTA_BYTES");  // the write that follows the opt-in reset
    return write(patch);
  };
  await logIn(panel);
  store.set = write;
  assert.equal(panel.saved.token, "token-b");
  panel.select("#sync-transcripts").checked = true;
  panel.select("#sync-transcripts").listeners.change();
  await panel.settle();
  assert.equal(panel.saved.syncTranscripts, true);
  await panel.signOut();
  user = "a";
  await logIn(panel);
  await panel.settle();
  assert.equal(panel.saved.token, "token-a");
  assert.equal(panel.saved.syncTranscripts, false);
  assert.equal(panel.select("#sync-transcripts").checked, false);
});
