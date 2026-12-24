import assert from "node:assert/strict";
import test from "node:test";
import {setTimeout as sleep} from "node:timers/promises";
import {OnnxPredictor} from "../predictors.js";
import {SileroVadGate} from "../silero-vad.js";

function setupOffscreenMocks(t) {
  let onMessage;
  let workletNode;
  let playbackConnected = false;
  let trackStopped = false;
  const broadcasts = [];
  const track = Object.assign(new EventTarget(), {stop: () => { trackStopped = true; }});
  const stream = {getAudioTracks: () => [track], getTracks: () => [track]};
  const destination = {};

  function mockGlobal(name, value) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, value});
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }

  mockGlobal("chrome", {runtime: {
    id: "extension",
    onMessage: {addListener(listener) { onMessage = listener; }},
    async sendMessage(msg) { broadcasts.push(msg); },
  }});
  mockGlobal("navigator", {mediaDevices: {async getUserMedia({audio}) {
    assert.equal(audio.mandatory.chromeMediaSourceId, "capture-id");
    return stream;
  }}});
  mockGlobal("AudioContext", class {
    destination = destination;
    audioWorklet = {async addModule() {}};
    async resume() {}
    async close() {}
    createMediaStreamSource(input) {
      assert.equal(input, stream);
      return {connect(node) {
        if (node === destination) playbackConnected = true;
        return node;
      }};
    }
  });
  mockGlobal("AudioWorkletNode", class {
    port = {};
    connect() {}
    disconnect() {}
    constructor() { workletNode = this; }
  });

  return {
    broadcasts,
    getPlaybackConnected: () => playbackConnected,
    getTrackStopped: () => trackStopped,
    getWorklet: () => workletNode,
    send: (command, fields) => new Promise(resolve => {
      onMessage({target: "audio", command, ...fields}, {id: "extension"}, resolve);
    }),
  };
}

test("capture redeems the stream ID and restores playback before loading the model", async t => {
  const {getPlaybackConnected, getTrackStopped, send} = setupOffscreenMocks(t);
  const load = t.mock.method(OnnxPredictor.prototype, "load", async () => {
    assert.equal(getPlaybackConnected(), true);
    return {threshold: 0};
  });
  await import("../offscreen.js");

  const started = await send("start", {streamId: "capture-id", tabId: 42});
  assert.equal(started.status, "active", started.error);
  assert.equal(started.tabId, 42);
  assert.equal(started.vad?.mode, "energy-fallback");
  assert.equal(load.mock.callCount(), 1);
  assert.equal((await send("state")).tabId, 42);
  const stopped = await send("stop");
  assert.equal(stopped.status, "idle");
  assert.equal(stopped.tabId, undefined);
  assert.equal(stopped.vad?.mode, "energy-fallback");
  assert.equal(getTrackStopped(), true);
});

test("offscreen pre-await lock skips overlapping frames while async speechGate runs", async t => {
  const {getWorklet, send} = setupOffscreenMocks(t);
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  const predict = t.mock.method(OnnxPredictor.prototype, "predict", async () => [2, 0, 0, 0]);
  t.mock.method(SileroVadGate.prototype, "load", async function () {
    this.ready = true;
    this.fallbackReason = null;
    return {ready: true, mode: "silero"};
  });
  t.mock.method(SileroVadGate.prototype, "status", function () {
    return {mode: this.ready ? "silero" : "energy-fallback"};
  });

  let releaseGate;
  let gateCalls = 0;
  t.mock.method(SileroVadGate.prototype, "speechGate", async () => {
    gateCalls += 1;
    await new Promise(resolve => { releaseGate = resolve; });
    return {speech: true, speechS: 2, start: 0, end: 32_000, reason: "speech", mode: "silero"};
  });

  await import("../offscreen.js?lock=1");
  const started = await send("start", {streamId: "capture-id", tabId: 7});
  assert.equal(started.status, "active", started.error);
  assert.deepEqual(started.vad, {mode: "silero"});

  const worklet = getWorklet();
  const samples = new Float32Array(16_000 * 6);
  const first = worklet.port.onmessage({data: {samples, endFrame: 16_000 * 6, rate: 16_000}});
  await sleep(5);
  // Second frame arrives before speechGate() resolves: must be skipped synchronously without entering speechGate().
  const second = worklet.port.onmessage({data: {samples, endFrame: 16_000 * 8, rate: 16_000}});
  await second;
  assert.equal(gateCalls, 1);

  releaseGate();
  await first;
  assert.equal(predict.mock.callCount(), 1);

  const state = await send("state");
  assert.deepEqual(state.entries.map(e => [e.start, e.state]), [[0, "emotion"], [2, "skipped"]]);
  await send("stop");
});

test("stop() while speechGate or predict is in flight prevents post-stop record or window broadcast", async t => {
  const {broadcasts, getWorklet, send} = setupOffscreenMocks(t);
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  let releasePredict;
  t.mock.method(OnnxPredictor.prototype, "predict", async () => {
    await new Promise(resolve => { releasePredict = resolve; });
    return [2, 0, 0, 0];
  });
  t.mock.method(SileroVadGate.prototype, "load", async function () {
    this.ready = true;
    return {ready: true, mode: "silero"};
  });
  t.mock.method(SileroVadGate.prototype, "speechGate", async () => ({
    speech: true, speechS: 2, start: 0, end: 32_000, reason: "speech", mode: "silero",
  }));

  await import("../offscreen.js?stopping=1");
  await send("start", {streamId: "capture-id", tabId: 8});
  const worklet = getWorklet();
  const inFlight = worklet.port.onmessage({
    data: {samples: new Float32Array(16_000 * 6), endFrame: 16_000 * 6, rate: 16_000},
  });
  await sleep(5);
  broadcasts.length = 0;

  const stopped = await send("stop");
  assert.equal(stopped.status, "idle");
  assert.equal(stopped.entries.length, 0);

  releasePredict();
  await inFlight;
  assert.equal(broadcasts.some(m => m.event === "window"), false);
  assert.equal((await send("state")).entries.length, 0);
});

function setupTwoWayMocks(t, {
  availableState = "available",
  micError = null,
  micAnswer = null,  // a promise the microphone request waits for
  onInstall = null,
  hangStop = false,
} = {}) {
  let onMessage;
  let workletNode;
  const order = [];
  const broadcasts = [];
  const recognitions = [];

  const tabTrack = Object.assign(new EventTarget(), {
    stopped: false,
    clones: [],
    stop() { this.stopped = true; },
    clone() {
      const cloned = Object.assign(new EventTarget(), {
        stopped: false,
        stop() { this.stopped = true; },
      });
      this.clones.push(cloned);
      return cloned;
    },
  });
  const tabStream = {getAudioTracks: () => [tabTrack], getTracks: () => [tabTrack]};

  const micTrack = Object.assign(new EventTarget(), {
    stopped: false,
    stop() { this.stopped = true; },
  });
  const micStream = {getAudioTracks: () => [micTrack], getTracks: () => [micTrack]};

  let micConstraints = null;
  const destination = {};

  function mockGlobal(name, value) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {configurable: true, value});
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }

  mockGlobal("chrome", {runtime: {
    id: "extension",
    onMessage: {addListener(listener) { onMessage = listener; }},
    async sendMessage(msg) { broadcasts.push(msg); },
  }});
  mockGlobal("navigator", {mediaDevices: {
    async getUserMedia({audio}) {
      if (audio?.mandatory?.chromeMediaSource === "tab") {
        order.push("tab-getUserMedia");
        return tabStream;
      }
      order.push("mic-getUserMedia");
      micConstraints = audio;
      if (micError) throw micError;
      await micAnswer;
      return micStream;
    },
  }});
  mockGlobal("AudioContext", class {
    destination = destination;
    audioWorklet = {async addModule() {}};
    async resume() { order.push("context-resume"); }
    async close() {}
    createMediaStreamSource() {
      return {connect(node) {
        if (node === destination) order.push("playback-connect");
        return node;
      }};
    }
  });
  mockGlobal("AudioWorkletNode", class {
    port = {};
    connect() {}
    disconnect() {}
    constructor() { workletNode = this; }
  });
  mockGlobal("SpeechRecognition", class {
    static async available(opts) {
      order.push(`asr-available:${opts.langs[0]}`);
      return typeof availableState === "function" ? availableState(opts) : availableState;
    }
    static async install() {
      order.push("asr-install");
      onInstall?.();
      return true;
    }
    constructor() {
      this.stopped = false;
      this.aborted = false;
      recognitions.push(this);
    }
    start(track) {
      this.track = track;
    }
    stop() {
      this.stopped = true;
      if (!hangStop) {
        setTimeout(() => this.onend?.(), 15);
      }
    }
    abort() {
      this.aborted = true;
    }
  });

  return {
    order,
    broadcasts,
    recognitions,
    tabTrack,
    micTrack,
    getMicConstraints: () => micConstraints,
    getWorklet: () => workletNode,
    send: (command, fields) => new Promise(resolve => {
      onMessage({target: "audio", command, ...fields}, {id: "extension"}, resolve);
    }),
  };
}

test("two-way ASR orders tab playback before mic/ASR, refines clock, drains with finalizing:true, and stops all tracks", async t => {
  let installedCalled = false;
  const ctx = setupTwoWayMocks(t, {
    onInstall: () => { installedCalled = true; },
  });
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  t.mock.method(SileroVadGate.prototype, "load", async function () {
    this.ready = true;
    return {ready: true, mode: "silero"};
  });

  await import("../offscreen.js?twoway=1");
  const started = await ctx.send("start", {
    streamId: "capture-id",
    tabId: 11,
    transcription: {
      micDeviceId: "usb-mic",
      transcriptionEnabled: true,
      micEnabled: true,
      customerLocale: "en-US",
      agentLocale: "fr-FR",
    },
  });

  assert.equal(started.status, "active", started.error);
  assert.equal(started.transcription.mode, "two-way");
  assert.equal(installedCalled, false);
  assert.ok(ctx.order.indexOf("tab-getUserMedia") < ctx.order.indexOf("asr-available:en-US"));
  assert.ok(ctx.order.indexOf("context-resume") < ctx.order.indexOf("mic-getUserMedia"));
  assert.deepEqual(ctx.getMicConstraints(), {
    deviceId: {ideal: "usb-mic"},
    autoGainControl: false,
    echoCancellation: true,
    noiseSuppression: true,
  });

  // Refine capture clock via pcm.js message
  ctx.getWorklet().port.onmessage({data: {type: "clock"}});

  assert.equal(ctx.recognitions.length, 2);
  const [customerRec, agentRec] = ctx.recognitions;
  customerRec.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "Need help with billing"}], {isFinal: true})],
  });
  agentRec.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "Bonjour, un instant"}], {isFinal: false})],
  });

  ctx.broadcasts.length = 0;
  const stopped = await ctx.send("stop");
  assert.equal(stopped.status, "idle");
  assert.equal(stopped.finalizing, false);
  assert.equal(Number.isFinite(stopped.durationS) && stopped.durationS >= 0, true);

  // finalizing: true was broadcast while status remained "active" during stopAndDrain
  const finalizingStatus = ctx.broadcasts.find(m => m.event === "status" && m.view?.finalizing === true);
  assert.ok(finalizingStatus, "expected finalizing: true broadcast during drain");
  assert.equal(finalizingStatus.view.status, "active");

  // All tracks stopped cleanly (tab, clone, mic) and abort() was never called
  assert.equal(ctx.tabTrack.stopped, true);
  assert.equal(ctx.tabTrack.clones[0].stopped, true);
  assert.equal(ctx.micTrack.stopped, true);
  assert.equal(customerRec.aborted, false);
  assert.equal(agentRec.aborted, false);

  // Both final customer turn and provisional drained agent turn are preserved
  assert.equal(stopped.transcripts.length, 2);
  assert.equal(stopped.transcripts[0].speaker, "customer");
  assert.equal(stopped.transcripts[0].isFinal, true);
  assert.equal(stopped.transcripts[1].speaker, "agent");
  assert.equal(stopped.transcripts[1].isFinal, false);
  assert.equal(stopped.transcripts[1].provisional, true);
});

test("mic denial and micTrack.onended downgrade cleanly to customer-only without interrupting tab capture", async t => {
  // Part A: mic getUserMedia failure -> customer-only
  const deniedCtx = setupTwoWayMocks(t, {micError: new Error("Permission denied")});
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  await import("../offscreen.js?micdeny=1");
  const deniedStart = await deniedCtx.send("start", {
    streamId: "capture-id",
    tabId: 12,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  });
  assert.equal(deniedStart.status, "active");
  assert.equal(deniedStart.transcription.mode, "customer-only");
  assert.equal(deniedCtx.tabTrack.stopped, false);
  await deniedCtx.send("stop");

  // Part B: micTrack.onended mid-call downgrades two-way -> customer-only
  const unplugCtx = setupTwoWayMocks(t);
  await import("../offscreen.js?micunplug=1");
  const unplugStart = await unplugCtx.send("start", {
    streamId: "capture-id",
    tabId: 13,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  });
  assert.equal(unplugStart.transcription.mode, "two-way");
  unplugCtx.micTrack.dispatchEvent(new Event("ended"));
  await sleep(40);

  const midState = await unplugCtx.send("state");
  assert.equal(midState.status, "active");
  assert.equal(midState.transcription.mode, "customer-only");
  assert.equal(unplugCtx.tabTrack.stopped, false);
  assert.equal(unplugCtx.micTrack.stopped, true);
  await unplugCtx.send("stop");
});

test("unavailable or downloadable local ASR fails closed to ser-only without opening mic", async t => {
  const ctx = setupTwoWayMocks(t, {availableState: "downloadable"});
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  await import("../offscreen.js?seronly=1");
  const started = await ctx.send("start", {
    streamId: "capture-id",
    tabId: 14,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  });
  assert.equal(started.status, "active");
  assert.equal(started.transcription.mode, "ser-only");
  assert.equal(started.transcription.customer.status, "unavailable");
  assert.equal(started.transcription.agent.status, "skipped");
  assert.equal(ctx.order.includes("mic-getUserMedia"), false);
  assert.equal(ctx.recognitions.length, 0);
  await ctx.send("stop");
});

test("a recognition Chrome ends on its own is shown as ended, and Stop's drain does not stretch the call", async t => {
  const ctx = setupTwoWayMocks(t, {hangStop: true});
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"],
    temperature: 1,
    threshold: 0,
  }));
  await import("../offscreen.js?naturalend=1");
  const started = await ctx.send("start", {
    streamId: "capture-id",
    tabId: 14,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  });
  assert.equal(started.transcription.mode, "two-way");
  const [customerRec, agentRec] = ctx.recognitions;

  // Chrome stops the customer channel mid-call: its interim words are kept, and the panel is told.
  customerRec.onresult({resultIndex: 0, results: [Object.assign([{transcript: "still talking"}], {isFinal: false})]});
  ctx.broadcasts.length = 0;
  customerRec.onerror({error: "no-speech"});
  customerRec.onend();
  const mid = await ctx.send("state");
  assert.equal(mid.status, "active");
  assert.equal(mid.transcription.mode, "agent-only");
  assert.equal(mid.transcription.customer.enabled, false);
  assert.equal(mid.transcription.customer.status, "ended");
  assert.equal(mid.transcription.customer.error, "no-speech");
  assert.ok(ctx.broadcasts.some(m => m.event === "status" && m.view?.transcription?.mode === "agent-only"));
  assert.equal(mid.transcripts.length, 1);
  assert.equal(mid.transcripts[0].provisional, true);

  // The agent's recognizer never answers stop(): the drain waits its full timeout, but the call's
  // duration and the provisional turn's end are taken at the Stop press.
  agentRec.onresult({resultIndex: 0, results: [Object.assign([{transcript: "one moment"}], {isFinal: false})]});
  const stopped = await ctx.send("stop");
  assert.ok(stopped.durationS < 1, `durationS ${stopped.durationS} includes the drain wait`);
  const agentTurn = stopped.transcripts.find(turn => turn.speaker === "agent");
  assert.ok(agentTurn.endMs <= stopped.durationS * 1000 + 1);
});

test("a capture that ends during startup does not inherit the previous call's startedAt", async t => {
  const {send} = setupOffscreenMocks(t);
  let endDuringLoad = false;
  let tabTrack;
  const realGum = navigator.mediaDevices.getUserMedia;
  navigator.mediaDevices.getUserMedia = async options => {
    const stream = await realGum(options);
    tabTrack = stream.getAudioTracks()[0];
    return stream;
  };
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({threshold: 0}));
  const BaseContext = globalThis.AudioContext;
  Object.defineProperty(globalThis, "AudioContext", {configurable: true, value: class extends BaseContext {
    audioWorklet = {addModule: async () => {
      if (!endDuringLoad) return;
      // The captured tab closes while the capture is still starting.
      tabTrack.dispatchEvent(new Event("ended"));
      await sleep(10);
    }};
  }});
  await import("../offscreen.js?startupstop=1");

  const first = await send("start", {streamId: "capture-id", tabId: 1});
  assert.equal(first.status, "active", first.error);
  const firstStartedAt = first.startedAt;
  assert.ok(Number.isFinite(firstStartedAt));
  const firstStopped = await send("stop");
  assert.equal(firstStopped.startedAt, firstStartedAt);

  endDuringLoad = true;
  const second = await send("start", {streamId: "capture-id", tabId: 2});
  assert.notEqual(second.status, "active");
  assert.equal(second.startedAt, undefined);
  assert.equal((await send("state")).startedAt, undefined);
});

test("a start that fails keeps the previous call's history; a failed window is recorded as skipped", async t => {
  const {getWorklet, send} = setupOffscreenMocks(t);
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({temperature: 1, threshold: 0}));
  t.mock.method(OnnxPredictor.prototype, "predict", async () => { throw new Error("The model took too long."); });
  t.mock.method(SileroVadGate.prototype, "speechGate", async () => ({
    speech: true, speechS: 2, start: 0, end: 32_000, reason: "speech", mode: "silero",
  }));
  await import("../offscreen.js?failedstart=1");
  const first = await send("start", {streamId: "capture-id", tabId: 1});
  assert.equal(first.status, "active", first.error);
  await getWorklet().port.onmessage({data: {samples: new Float32Array(16_000 * 6), endFrame: 16_000 * 6, rate: 16_000}});
  const running = await send("state");
  assert.equal(running.error, "The model took too long.");
  assert.deepEqual(running.entries.map(e => [e.start, e.state]), [[0, "skipped"]]);
  const stopped = await send("stop");

  navigator.mediaDevices.getUserMedia = async () => { throw new Error("Stream expired."); };
  const failed = await send("start", {streamId: "capture-id", tabId: 2});
  assert.equal(failed.status, "idle");
  assert.equal(failed.error, "Stream expired.");
  assert.equal(failed.startedAt, stopped.startedAt);
  assert.equal(failed.durationS, stopped.durationS);
  assert.deepEqual(failed.entries, stopped.entries);
});

test("the microphone is released when agent transcription ends by itself; the call goes on", async t => {
  const ctx = setupTwoWayMocks(t);
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({
    labels: ["anger", "happiness", "neutral", "sadness"], temperature: 1, threshold: 0,
  }));
  await import("../offscreen.js?micrelease=1");
  await ctx.send("start", {
    streamId: "capture-id",
    tabId: 15,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  });
  const [, agentRec] = ctx.recognitions;
  assert.ok(!ctx.micTrack.stopped);
  agentRec.onend();
  assert.equal(ctx.micTrack.stopped, true);
  const mid = await ctx.send("state");
  assert.equal(mid.status, "active");
  assert.equal(mid.transcription.mode, "customer-only");
  await ctx.send("stop");
});

// Start waits a bounded time for the channels. Mocked timers skip that wait; setImmediate stays real.
async function startWithUnansweredMic(t, ctx, tabId) {
  t.mock.timers.enable({apis: ["setTimeout"]});
  let started;
  ctx.send("start", {
    streamId: "capture-id",
    tabId,
    transcription: {transcriptionEnabled: true, micEnabled: true, customerLocale: "en-US", agentLocale: "en-US"},
  }).then(reply => { started = reply; });
  const settle = async () => { for (let i = 0; i < 20; i += 1) await new Promise(resolve => setImmediate(resolve)); };
  for (let i = 0; i < 500 && !ctx.order.includes("mic-getUserMedia"); i += 1) await settle();
  assert.ok(ctx.order.includes("mic-getUserMedia"));
  await settle();
  assert.equal(started, undefined);  // a normal start still reports its channels in the reply
  t.mock.timers.tick(2000);
  await settle();
  t.mock.timers.reset();
  return started;
}

test("a microphone request that stays unanswered does not hold up Start; the agent joins when it is answered", async t => {
  let answer;
  const ctx = setupTwoWayMocks(t, {micAnswer: new Promise(resolve => { answer = resolve; })});
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({temperature: 1, threshold: 0}));
  await import("../offscreen.js?micpending=1");
  const started = await startWithUnansweredMic(t, ctx, 16);
  assert.equal(started?.status, "active");
  assert.equal(started.transcription.mode, "customer-only");
  assert.equal(started.transcription.agent.status, "starting");
  assert.equal(started.transcription.slow, true);
  assert.ok(ctx.broadcasts.some(m => m.view?.transcription?.slow));  // for other open panels

  ctx.broadcasts.length = 0;
  answer();
  await sleep(10);
  const joined = ctx.broadcasts.findLast(m => m.event === "status")?.view;
  assert.equal(joined?.transcription.mode, "two-way");
  assert.equal(joined.transcription.slow, false);
  assert.equal(ctx.recognitions.length, 2);
  assert.equal((await ctx.send("stop")).status, "idle");
  assert.equal(ctx.micTrack.stopped, true);
});

test("a microphone request answered after Stop releases the microphone and leaves the ended call alone", async t => {
  let answer;
  const ctx = setupTwoWayMocks(t, {micAnswer: new Promise(resolve => { answer = resolve; })});
  t.mock.method(OnnxPredictor.prototype, "load", async () => ({temperature: 1, threshold: 0}));
  await import("../offscreen.js?miclate=1");
  assert.equal((await startWithUnansweredMic(t, ctx, 17))?.status, "active");
  assert.equal((await ctx.send("stop")).status, "idle");
  assert.equal(ctx.micTrack.stopped, false);  // not opened yet

  ctx.broadcasts.length = 0;
  answer();
  await sleep(10);
  assert.equal(ctx.micTrack.stopped, true);
  assert.equal(ctx.recognitions.length, 1);
  assert.deepEqual(ctx.broadcasts, []);
  assert.equal((await ctx.send("state")).status, "idle");
});
