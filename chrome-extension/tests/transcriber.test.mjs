import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {
  ChannelTranscriber,
  SUPPORTED_ASR_LOCALES,
  checkLocalAsr,
  installLocalAsr,
} from "../transcriber.js";

test("checkLocalAsr enforces processLocally = true fail-closed", async () => {
  assert.deepEqual(SUPPORTED_ASR_LOCALES, ["en-US", "en-GB", "fr-FR", "vi-VN"]);
  assert.equal(await checkLocalAsr("en-US", null), "unavailable");

  for (const state of ["unavailable", "downloadable", "downloading", "other", null]) {
    const Ctor = {
      async available(opts) {
        assert.deepEqual(opts, {langs: ["en-US"], processLocally: true});
        return state;
      },
    };
    assert.equal(await checkLocalAsr("en-US", Ctor), "unavailable");
  }

  const ThrowingCtor = {
    async available() { throw new Error("boom"); },
  };
  assert.equal(await checkLocalAsr("fr-FR", ThrowingCtor), "unavailable");

  const AvailableCtor = {
    async available(opts) {
      assert.deepEqual(opts, {langs: ["fr-FR"], processLocally: true});
      return "available";
    },
  };
  assert.equal(await checkLocalAsr("fr-FR", AvailableCtor), "available");
});

test("installLocalAsr passes processLocally = true and verifies availability", async () => {
  let state = "downloadable";
  const Ctor = {
    async available({langs, processLocally}) {
      assert.deepEqual(langs, ["vi-VN"]);
      assert.equal(processLocally, true);
      return state;
    },
    async install({langs, processLocally}) {
      assert.deepEqual(langs, ["vi-VN"]);
      assert.equal(processLocally, true);
      state = "available";
      return true;
    },
  };
  assert.equal(await installLocalAsr("vi-VN", Ctor), "available");

  await assert.rejects(installLocalAsr("vi-VN", null), /not supported/);
  await assert.rejects(
    installLocalAsr("vi-VN", {
      async available() { return "downloadable"; },
      async install() { return false; },
    }),
    /Could not install/,
  );
});

test("ChannelTranscriber fails closed when available() is not 'available'", async () => {
  for (const availability of ["unavailable", "downloadable", "downloading"]) {
    let constructed = false;
    class MockRecognition {
      static async available() { return availability; }
      constructor() { constructed = true; }
    }
    const tx = new ChannelTranscriber({speaker: "customer", locale: "en-US", RecognitionCtor: MockRecognition});
    await assert.rejects(tx.start({id: "track"}), /unavailable/);
    assert.equal(constructed, false);
  }
});

test("ChannelTranscriber isolates per-result-index batches, skips blank finals, and uses capture clock", async () => {
  let elapsed = 1000;
  let instance;
  class MockRecognition {
    static async available({langs, processLocally}) {
      assert.deepEqual(langs, ["en-US"]);
      assert.equal(processLocally, true);
      return "available";
    }
    start(track) {
      this.startedWith = track;
      instance = this;
    }
    stop() {
      this.stopped = true;
      this.onend?.();
    }
    abort() {
      throw new Error("abort() must never be called");
    }
  }

  const turns = [];
  const statuses = [];
  const track = {id: "tab-clone"};
  const tx = new ChannelTranscriber({
    speaker: "customer",
    locale: "en-US",
    getElapsedMs: () => elapsed,
    RecognitionCtor: MockRecognition,
    onTurn: t => turns.push(t),
    onStatus: s => statuses.push(s),
  });

  await tx.start(track);
  assert.equal(instance.processLocally, true);
  assert.equal(instance.continuous, true);
  assert.equal(instance.interimResults, true);
  assert.equal(instance.lang, "en-US");
  assert.equal(instance.startedWith, track);

  // Result 0 interim starts at 1000 ms; result 1 interim starts at 1500 ms.
  instance.onresult({
    resultIndex: 0,
    results: [
      Object.assign([{transcript: "hello"}], {isFinal: false}),
    ],
  });
  elapsed = 1500;
  instance.onresult({
    resultIndex: 1,
    results: [
      Object.assign([{transcript: "hello"}], {isFinal: false}),
      Object.assign([{transcript: "world"}], {isFinal: false}),
    ],
  });

  // Batch with final for index 0, blank final for index 2, and final without prior interim for index 3.
  elapsed = 2400;
  instance.onresult({
    resultIndex: 0,
    results: [
      Object.assign([{transcript: " hello there "}], {isFinal: true}),
      Object.assign([{transcript: "world"}], {isFinal: false}),
      Object.assign([{transcript: "   "}], {isFinal: true}),
      Object.assign([{transcript: "quick reply"}], {isFinal: true}),
    ],
  });

  assert.equal(turns.length, 2);
  assert.deepEqual(
    turns.map(({speaker, locale, text, startMs, endMs, isFinal, provisional}) => ({
      speaker, locale, text, startMs, endMs, isFinal, provisional,
    })),
    [
      {speaker: "customer", locale: "en-US", text: "hello there", startMs: 1000, endMs: 2400, isFinal: true, provisional: false},
      {speaker: "customer", locale: "en-US", text: "quick reply", startMs: 2400, endMs: 2400, isFinal: true, provisional: false},
    ],
  );
  assert.notEqual(turns[0].clientTurnId, turns[1].clientTurnId);

  // Non-fatal onerror reporting
  instance.onerror({error: "no-speech"});
  assert.equal(statuses.at(-1)?.error, "no-speech");

  // Index 1 remained interim; stopAndDrain() commits it as provisional after onend.
  elapsed = 2800;
  await tx.stopAndDrain(500);
  assert.equal(instance.stopped, true);
  assert.equal(tx.ended, true);
  assert.equal(turns.length, 3);
  assert.deepEqual(
    {
      speaker: turns[2].speaker,
      text: turns[2].text,
      startMs: turns[2].startMs,
      endMs: turns[2].endMs,
      isFinal: turns[2].isFinal,
      provisional: turns[2].provisional,
    },
    {speaker: "customer", text: "world", startMs: 1500, endMs: 2800, isFinal: false, provisional: true},
  );
});

test("ChannelTranscriber stopAndDrain bounds wait and commits provisional interim on timeout", async () => {
  let elapsed = 500;
  let instance;
  class HangingRecognition {
    static async available() { return "available"; }
    start() { instance = this; }
    stop() { this.stopCalled = true; /* never fires onend */ }
    abort() { throw new Error("abort() must not be called"); }
  }

  const turns = [];
  const tx = new ChannelTranscriber({
    speaker: "agent",
    locale: "fr-FR",
    getElapsedMs: () => elapsed,
    RecognitionCtor: HangingRecognition,
    onTurn: t => turns.push(t),
  });
  await tx.start({id: "mic"});
  instance.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "bonjour"}], {isFinal: false})],
  });
  elapsed = 900;

  const t0 = Date.now();
  await tx.stopAndDrain(40);
  const waited = Date.now() - t0;
  assert.equal(instance.stopCalled, true);
  assert.ok(waited < 500, `drain exceeded bound: ${waited} ms`);
  assert.equal(tx.ended, true);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].speaker, "agent");
  assert.equal(turns[0].locale, "fr-FR");
  assert.equal(turns[0].text, "bonjour");
  assert.equal(turns[0].isFinal, false);
  assert.equal(turns[0].provisional, true);
  await sleep(5);
});

test("ChannelTranscriber handles stopAndDrain before onstart and concurrent stopAndDrain calls", async () => {
  let instance;
  let elapsed = 200;
  class DelayedStartRecognition {
    static async available() { return "available"; }
    start() { instance = this; /* onstart not fired yet */ }
    stop() { this.stopCalled = true; setTimeout(() => this.onend?.(), 10); }
    abort() { throw new Error("abort() must not be called"); }
  }

  const turns = [];
  const tx = new ChannelTranscriber({
    speaker: "customer",
    locale: "en-US",
    getElapsedMs: () => elapsed,
    RecognitionCtor: DelayedStartRecognition,
    onTurn: t => turns.push(t),
  });
  await tx.start({id: "tab"});
  instance.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "partial"}], {isFinal: false})],
  });
  elapsed = 600;
  await Promise.all([tx.stopAndDrain(200), tx.stopAndDrain(200)]);
  assert.equal(instance.stopCalled, true);
  assert.equal(tx.ended, true);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].provisional, true);
  assert.equal(turns[0].text, "partial");
});

test("ChannelTranscriber ignores late onresult events after stopAndDrain() marks ended", async () => {
  let instance;
  class HangingRecognition {
    static async available() { return "available"; }
    start() { instance = this; }
    stop() { /* hangs: never fires onend */ }
  }

  const turns = [];
  const tx = new ChannelTranscriber({
    speaker: "agent",
    locale: "en-US",
    getElapsedMs: () => 1000,
    RecognitionCtor: HangingRecognition,
    onTurn: t => turns.push(t),
  });
  await tx.start({id: "mic"});
  instance.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "hello"}], {isFinal: false})],
  });
  await tx.stopAndDrain(20);
  assert.equal(tx.ended, true);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].provisional, true);

  // A late onresult arriving after stopAndDrain() completed must not emit a duplicate turn.
  instance.onresult({
    resultIndex: 0,
    results: [Object.assign([{transcript: "hello"}], {isFinal: true})],
  });
  assert.equal(turns.length, 1);
});

test("ChannelTranscriber keeps interim words when Chrome ends the recognition on its own", async () => {
  let instance;
  class MockRecognition {
    static async available() { return "available"; }
    start() { instance = this; }
    stop() { throw new Error("stop() is not expected"); }
  }
  const turns = [];
  const statuses = [];
  const tx = new ChannelTranscriber({
    speaker: "customer",
    getElapsedMs: () => 3000,
    RecognitionCtor: MockRecognition,
    onTurn: turn => turns.push(turn),
    onStatus: status => statuses.push(status.status),
  });
  await tx.start({id: "tab-clone"});
  instance.onresult({resultIndex: 0, results: [Object.assign([{transcript: "half a sentence"}], {isFinal: false})]});
  instance.onend();
  assert.equal(tx.ended, true);
  assert.deepEqual(turns.map(turn => [turn.text, turn.isFinal, turn.provisional]), [["half a sentence", false, true]]);
  assert.equal(statuses.at(-1), "ended");
  await tx.stopAndDrain(10);  // nothing left to commit, and stop() is not called again
  assert.equal(turns.length, 1);
});

test("every language select offers exactly the locales the extension transcribes", () => {
  // offscreen.js replaces any other value with en-US, so an extra option would be transcribed wrongly.
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const selects = (read("sidepanel.html") + read("permissions.html")).match(/<select[\s\S]*?<\/select>/g)
    .map(html => [...html.matchAll(/<option value="([a-z]{2}-[A-Z]{2})"/g)].map(m => m[1]))
    .filter(values => values.length > 0);
  assert.equal(selects.length, 3);
  for (const values of selects) assert.deepEqual(values.sort(), [...SUPPORTED_ASR_LOCALES].sort());
});
