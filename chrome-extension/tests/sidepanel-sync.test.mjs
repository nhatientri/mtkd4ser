import assert from "node:assert/strict";
import test from "node:test";
import {setTimeout as sleep} from "node:timers/promises";

// Load a fresh copy of the side panel with fake DOM, chrome.* and fetch, then drive it with the
// messages the offscreen document would send.
let copies = 0;

async function openPanel(t, {stored = {}, workerView = {status: "idle", entries: []}, respond}) {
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
  const saved = {tokenUrl: "http://localhost:8000", token: "demo-token", user: {id: "a", role: "agent", email: "agent@x.com"}, syncEnabled: true, ...stored};
  const local = {
    async get(defaults) { return {...defaults, ...Object.fromEntries(Object.keys(defaults).map(k => [k, saved[k] ?? defaults[k]]))}; },
    async set(patch) { Object.assign(saved, patch); },
  };
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, request) => {
    const path = new URL(url).pathname;
    requests.push({path, body: request.body && JSON.parse(request.body)});
    return respond(path, request);
  });
  let receive;
  globalThis.document = {body: element(), createElement: element, querySelector: select};
  globalThis.chrome = {
    storage: {local, session: local},
    runtime: {
      getURL: path => path, sendMessage: async () => workerView,
      onMessage: {addListener(fn) { receive = fn; }},
    },
    tabs: {onActivated: {addListener() {}}, onUpdated: {addListener() {}}},
  };
  t.after(() => { delete globalThis.chrome; delete globalThis.document; });
  copies += 1;
  await import(`../sidepanel.js?copy=${copies}`);
  await sleep(5);
  return {
    requests,
    saved,
    select,
    send: message => receive({target: "panel", ...message}, {url: "offscreen.html"}),
    settle: () => sleep(10),
    // Irreversible actions take a second click to confirm.
    signOut: async () => {
      await select("#sync-auth-btn").listeners.click();
      await select("#sync-auth-btn").listeners.click();
    },
    switchSyncOff: () => {
      for (let i = 0; i < 2; i += 1) {
        select("#sync-enabled").checked = false;
        select("#sync-enabled").listeners.change();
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
  assert.match(panel.select("#sync-auth-status").textContent, /Untick again within 5 s/);
});

test("sign-out takes a second click; one click alone keeps the account signed in", async t => {
  const panel = await openPanel(t, {respond: ok});
  await panel.select("#sync-auth-btn").listeners.click();
  assert.deepEqual(paths(panel.requests), []);
  assert.equal(panel.select("#sync-auth-btn").textContent, "Click again to sign out");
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
    stored: {...first.saved, syncTranscripts: false},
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
  const panel = await openPanel(t, {stored: {token: null, user: null}, respond: ok});
  assert.equal(panel.select("#sync-transcripts").disabled, false);
  panel.send({event: "status", view: {status: "active", startedAt: 3, entries: [], transcripts: []}});
  await panel.settle();
  assert.equal(panel.select("#sync-transcripts").disabled, true);
  panel.send({event: "status", view: {status: "idle", startedAt: 3, entries: [], transcripts: []}});
  await panel.settle();
  assert.equal(panel.select("#sync-transcripts").disabled, false);
});
