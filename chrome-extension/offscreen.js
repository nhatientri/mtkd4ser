// Offscreen document: owns tab capture, the SER analysis pipeline, and local 2-way ASR.
// window (native rate) → resample to 16 kHz → speech gate → predictor → calibrated softmax
// → smoothing/abstain → timeline → push to the side panel and the toolbar badge.
// Audio stays in memory; only per-window results and local transcripts are kept.

import {resample, MODEL_RATE} from "./resample.js";
import {SileroVadGate} from "./silero-vad.js";
import {Smoother, softmax, LABELS} from "./smoothing.js";
import {Timeline} from "./timeline.js";
import {ServerPredictor, OnnxPredictor, BusyError, DEFAULT_BACKEND} from "./predictors.js";
import {ChannelTranscriber, SUPPORTED_ASR_LOCALES, checkLocalAsr} from "./transcriber.js";

const REQUEST_TIMEOUT_MS = 12_000;
const DRAIN_TIMEOUT_MS = 1800;
const CHANNEL_START_TIMEOUT_MS = 2000;
const vadGate = new SileroVadGate();
let session;
let view = {status: "idle", finalizing: false, transcripts: []};
// The in-browser model is loaded once (~0.3–0.6 s) and reused by later sessions.
let browserModel;

async function loadPredictor(backend) {
  if (backend === "server") {
    const predictor = new ServerPredictor();
    return {predictor, model: await predictor.load()};
  }
  browserModel ??= (async () => {
    const predictor = new OnnxPredictor();
    return {predictor, model: await predictor.load()};
  })().catch(error => {
    browserModel = undefined;  // allow a retry after the user exports the model
    throw error;
  });
  return browserModel;
}

function broadcast(message) {
  chrome.runtime.sendMessage({target: "panel", ...message}).catch(() => {});  // panel may be closed
}

function setView(next) {
  view = next;
  broadcast({event: "status", view: snapshot()});
}

// While a session runs, its own fields (transcription, transcripts, vad, timeline) win;
// `view` only keeps the finished session's copy of them after stop().
function snapshot() {
  const timeline = session?.timeline;
  return {
    ...view,
    tabId: session?.tabId,
    model: session?.model ?? view.model,
    vad: session?.vad ?? view.vad,
    transcription: session?.transcription ?? view.transcription,
    transcripts: session?.transcripts ? [...session.transcripts] : (view.transcripts ?? []),
    entries: timeline?.entries ?? view.entries ?? [],
    summary: timeline?.summary() ?? view.summary,
  };
}

// The badge mode follows whichever channels are still transcribing.
function refreshTranscriptionMode(current) {
  const {customer, agent} = current.transcription;
  current.transcription.mode = customer?.enabled
    ? (agent?.enabled ? "two-way" : "customer-only")
    : (agent?.enabled ? "agent-only" : "ser-only");
}

// Chrome can end a recognition on its own mid-call (an error, a long silence). Mark that channel
// off and tell the panel, so it never shows a channel as live after it has stopped transcribing.
function channelStatusHandler(current, channel) {
  return info => {
    if (session !== current) return;
    const previous = current.transcription[channel];
    const endedEarly = info.status === "ended" && !current.stopping;
    current.transcription[channel] = {
      ...previous,
      status: info.status,
      // Keep the error that ended the channel ("no-speech", "network", ...) next to "ended".
      error: info.status === "ended" ? previous?.error : info.error,
      ...(endedEarly ? {enabled: false} : {}),
    };
    if (current.stopping) return;
    // Nobody listens to the microphone any more: let it go, so Chrome stops showing it in use.
    if (endedEarly && channel === "agent") current.micStream?.getTracks().forEach(track => track.stop());
    refreshTranscriptionMode(current);
    broadcast({event: "status", view: snapshot()});
  };
}

function badge(display) {
  chrome.runtime.sendMessage({target: "worker", command: "badge", state: display.state, label: display.label})
    .catch(() => {});
}

async function stop(current, note = "Analysis stopped.") {
  if (!current || session !== current || current.stopping) return snapshot();
  current.stopping = true;
  // The call ends when Stop is pressed: the ASR drain below must not stretch its duration or the
  // end of a provisional turn by up to DRAIN_TIMEOUT_MS.
  current.stopPerfMs = performance.now();
  current.request?.abort();
  if (current.worklet) {
    current.worklet.port.onmessage = null;
    current.worklet.disconnect();
  }

  // Keep status "active" with finalizing: true during the bounded drain so sync-panel does not
  // prematurely complete the session before provisional/final turns flush.
  setView({...snapshot(), status: "active", finalizing: true});

  await Promise.all([
    current.customerTranscriber?.stopAndDrain(DRAIN_TIMEOUT_MS).catch(() => {}),
    current.agentTranscriber?.stopAndDrain(DRAIN_TIMEOUT_MS).catch(() => {}),
  ]);

  current.stream?.getTracks().forEach(track => track.stop());
  current.asrCloneTrack?.stop();
  current.micStream?.getTracks().forEach(track => track.stop());

  const durationS = Math.max(0, (current.stopPerfMs - current.originPerfMs) / 1000);

  const finished = snapshot();
  session = undefined;
  // Keep the finished session's history and transcripts so they can still be exported until the next start.
  setView({
    status: "idle",
    finalizing: false,
    note,
    model: finished.model,
    vad: finished.vad,
    entries: finished.entries,
    summary: finished.summary,
    current: finished.current,
    startedAt: finished.startedAt,
    durationS,
    transcription: finished.transcription,
    transcripts: finished.transcripts,
  });
  await Promise.all([
    current.context?.close(),
    chrome.runtime.sendMessage({target: "worker", command: "ended"}).catch(() => {}),
  ]);
  return snapshot();
}

function record(current, entry, display) {
  if (session !== current || current.stopping) return;
  current.timeline.add(entry);
  view = {...view, status: "active", error: undefined, current: display};
  broadcast({event: "window", entry, current: display, summary: current.timeline.summary()});
  badge(display);
}

function recordSkipped(current, skipped) {
  const entry = current.timeline.add(skipped);
  broadcast({event: "window", entry, current: view.current, summary: current.timeline.summary()});
}

async function analyse(current, {samples, endFrame, rate}) {
  if (session !== current || current.stopping) return;
  const start = (endFrame - samples.length) / rate;
  const end = endFrame / rate;
  // A window without a result (the model was busy or failed) stays in the timeline as a gap.
  const skipped = {start, end, state: "skipped", label: null, raw: null, smoothed: null};
  // Lock synchronously before the first await (resample / async Silero VAD) so overlapping windows
  // are skipped in time order instead of racing through speechGate() or clobbering newer entries.
  if (current.busy) {
    recordSkipped(current, skipped);
    return;
  }
  current.busy = true;
  let timeout;
  try {
    const audio = resample(samples, rate, MODEL_RATE);
    const gate = await vadGate.speechGate(audio, MODEL_RATE);
    if (session !== current || current.stopping) return;
    const nextVad = vadGate.status();
    if (nextVad.mode !== current.vad?.mode) {
      current.vad = nextVad;
      broadcast({event: "status", view: snapshot()});  // e.g. a mid-call fallback to the energy gate
    }
    if (!gate.speech) {
      const display = current.smoother.update(null);
      record(current, {start, end, state: "no-speech", label: null, raw: null, smoothed: null}, display);
      return;
    }
    const controller = new AbortController();
    current.request = controller;
    timeout = setTimeout(() => controller.abort(new Error("The model took too long. Retrying on the next window.")),
      REQUEST_TIMEOUT_MS);
    // Only the span with speech goes to the model, never the silence around it.
    const scores = await current.predictor.predict(audio.subarray(gate.start, gate.end), controller.signal);
    if (session !== current || current.stopping) return;
    const raw = scores ? softmax(scores, current.model.temperature) : null;
    const display = current.smoother.update(raw);
    record(current, {start, end, state: display.state, label: display.label, raw,
      smoothed: display.probs ? [...display.probs] : null}, display);
  } catch (error) {
    if (session !== current || current.stopping) return;
    if (error instanceof BusyError) {
      recordSkipped(current, skipped);
    } else {
      current.timeline.add(skipped);  // the status update below carries the whole timeline
      setView({...view, status: "active", error: error.message});
      badge({state: "skipped"});  // with the panel closed, an old emotion would look current
    }
  } finally {
    clearTimeout(timeout);
    current.request = undefined;
    current.busy = false;
  }
}

// Start the on-device ASR channels in separate isolated try/catch blocks (never call install() here).
// May finish long after start() has replied, or after the call: check the session after every await.
async function startTranscription(current, track, txConfig) {
  // Capped at the Stop press, so turns committed during the drain never end after the call.
  const getElapsedMs = () =>
    Math.max(0, Math.round(Math.min(performance.now(), current.stopPerfMs ?? Infinity) - current.originPerfMs));
  const onTurn = turn => {
    if (session !== current) return;
    current.transcripts.push(turn);
    broadcast({event: "transcript", turn, transcription: current.transcription});
  };

  let customerReady = false;
  if (txConfig.transcriptionEnabled) {
    try {
      const customerAvail = await checkLocalAsr(txConfig.customerLocale);
      if (session !== current || current.stopping) return;
      if (customerAvail === "available") {
        const cloneTrack = track.clone();
        current.asrCloneTrack = cloneTrack;
        const transcriber = new ChannelTranscriber({
          speaker: "customer",
          locale: txConfig.customerLocale,
          getElapsedMs,
          onTurn,
          onStatus: channelStatusHandler(current, "customer"),
        });
        await transcriber.start(cloneTrack);
        if (session !== current || current.stopping) {
          await transcriber.stopAndDrain(0).catch(() => {});
          cloneTrack.stop();
          return;
        }
        current.customerTranscriber = transcriber;
        current.transcription.customer = {
          enabled: true,
          status: "active",
          locale: txConfig.customerLocale,
        };
        customerReady = true;
      } else {
        current.transcription.customer = {enabled: false, status: "unavailable", locale: txConfig.customerLocale};
      }
    } catch (error) {
      current.asrCloneTrack?.stop();
      current.asrCloneTrack = null;
      current.customerTranscriber = null;
      current.transcription.customer = {
        enabled: false,
        status: "error",
        locale: txConfig.customerLocale,
        error: error?.message || String(error),
      };
    }
  }

  // The agent channel only runs next to the customer's: record that it was skipped, not "starting".
  if (!customerReady && current.transcription.agent.status === "starting") {
    current.transcription.agent = {enabled: false, status: "skipped", locale: txConfig.agentLocale};
  }
  if (customerReady && txConfig.micEnabled) {
    try {
      const agentAvail = await checkLocalAsr(txConfig.agentLocale);
      if (session !== current || current.stopping) return;
      if (agentAvail === "available") {
        const audioConstraints = {
          ...(txConfig.micDeviceId ? {deviceId: {ideal: txConfig.micDeviceId}} : {}),
          autoGainControl: false,
          echoCancellation: true,
          noiseSuppression: true,
        };
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
        if (session !== current || current.stopping) {
          micStream.getTracks().forEach(t => t.stop());
          return;
        }
        current.micStream = micStream;
        const micTrack = micStream.getAudioTracks()[0];
        if (!micTrack) throw new Error("No microphone audio track available.");
        const transcriber = new ChannelTranscriber({
          speaker: "agent",
          locale: txConfig.agentLocale,
          getElapsedMs,
          onTurn,
          onStatus: channelStatusHandler(current, "agent"),
        });
        await transcriber.start(micTrack);
        if (session !== current || current.stopping) {
          await transcriber.stopAndDrain(0).catch(() => {});
          micStream.getTracks().forEach(t => t.stop());
          return;
        }
        current.agentTranscriber = transcriber;
        current.transcription.agent = {
          enabled: true,
          status: "active",
          locale: txConfig.agentLocale,
        };
        micTrack.addEventListener("ended", () => {
          if (session !== current || current.stopping) return;
          // Stays on `current` until drained, so a Stop meanwhile waits for the agent's last words.
          transcriber.stopAndDrain(DRAIN_TIMEOUT_MS).catch(() => {}).finally(() => {
            current.agentTranscriber = null;
            current.micStream?.getTracks().forEach(t => t.stop());
            current.micStream = null;
            if (session === current && !current.stopping) {
              current.transcription.agent = {
                ...current.transcription.agent,
                enabled: false,
                status: "ended",
                error: "Microphone disconnected",
              };
              refreshTranscriptionMode(current);
              broadcast({event: "status", view: snapshot()});
            }
          });
        }, {once: true});
      } else {
        current.transcription.agent = {enabled: false, status: "unavailable", locale: txConfig.agentLocale};
      }
    } catch (error) {
      current.micStream?.getTracks().forEach(t => t.stop());
      current.micStream = null;
      current.agentTranscriber = null;
      current.transcription.agent = {
        enabled: false,
        status: "error",
        locale: txConfig.agentLocale,
        error: error?.message || String(error),
      };
    }
  }

  // Stop may have been pressed while a channel was starting: do not undo its "finalizing" view.
  if (session !== current || current.stopping) return;
  current.transcription.slow = false;
  refreshTranscriptionMode(current);
  setView({...view, status: "active", finalizing: false});
}

async function start({streamId, tabId, backend = DEFAULT_BACKEND, transcription = {}}) {
  if (session) return snapshot();
  const txConfig = {
    transcriptionEnabled: transcription?.transcriptionEnabled !== false,
    micEnabled: transcription?.micEnabled !== false,
    micDeviceId: typeof transcription?.micDeviceId === "string" && transcription.micDeviceId
      ? transcription.micDeviceId
      : null,
    customerLocale: SUPPORTED_ASR_LOCALES.includes(transcription?.customerLocale)
      ? transcription.customerLocale
      : "en-US",
    agentLocale: SUPPORTED_ASR_LOCALES.includes(transcription?.agentLocale)
      ? transcription.agentLocale
      : "en-US",
  };
  const current = {
    tabId,
    timeline: new Timeline(LABELS),
    originPerfMs: performance.now(),
    transcripts: [],
    transcription: {
      mode: "ser-only",
      customer: {
        enabled: false,
        status: txConfig.transcriptionEnabled ? "starting" : "disabled",
        locale: txConfig.customerLocale,
      },
      agent: {
        enabled: false,
        status: txConfig.transcriptionEnabled && txConfig.micEnabled ? "starting" : "disabled",
        locale: txConfig.agentLocale,
      },
    },
  };
  session = current;
  // Forget the previous call before anything can stop this one: a capture that ends during startup
  // must not come back carrying the last call's startedAt (sync-panel would take it for that call).
  // Only a start that fails outright brings it back, below: its history may be the only copy.
  const previous = view;
  view = {status: "idle", finalizing: false, transcripts: []};
  try {
    // 1. Chrome's single-use stream ID expires quickly. Redeem it and restore playback BEFORE
    // loading models, checking ASR, or touching microphone getUserMedia.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {mandatory: {chromeMediaSource: "tab", chromeMediaSourceId: streamId}},
      video: false,
    });
    if (session !== current || current.stopping) {
      stream.getTracks().forEach(track => track.stop());
      return snapshot();
    }
    current.stream = stream;
    const track = stream.getAudioTracks()[0];
    track.addEventListener("ended", () => stop(current, "The tab stopped sharing audio.").catch(() => {}), {once: true});

    // 2. Native rate: tab playback goes through this context, so it must not be downsampled.
    current.context = new AudioContext();
    const source = current.context.createMediaStreamSource(stream);
    source.connect(current.context.destination);
    await current.context.resume();
    if (session !== current || current.stopping) return snapshot();

    // Initialize capture-relative clock synchronously before worklet/ASR startup.
    current.originPerfMs = performance.now();

    // 3. Load emotion predictor, Silero VAD, and attach PCM worklet.
    const {predictor, model} = await loadPredictor(backend);
    if (session !== current || current.stopping) return snapshot();
    if (!vadGate.ready) await vadGate.load();
    if (session !== current || current.stopping) return snapshot();
    current.vad = vadGate.status();
    Object.assign(current, {predictor, model, smoother: new Smoother({threshold: model.threshold})});
    await current.context.audioWorklet.addModule("pcm.js");
    if (session !== current || current.stopping) return snapshot();
    current.worklet = new AudioWorkletNode(current.context, "pcm-window");
    current.worklet.port.onmessage = ({data}) => {
      if (data.type === "clock") {  // sent once, before the first sample
        current.originPerfMs = performance.now();
        return;
      }
      return analyse(current, data);
    };
    // The worklet emits silent output. The direct source connection preserves tab audio.
    source.connect(current.worklet).connect(current.context.destination);
    setView({
      status: "active",
      finalizing: false,
      startedAt: Date.now(),
    });

    // 4. Transcription. Normally it is ready in well under a second and the reply reports it. A
    // microphone request can stay open for as long as a permission question does, though, and Stop
    // waits for this reply: after the timeout the call goes on and the channel joins when it can.
    let timer;
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => {
        if (session === current && !current.stopping) {
          current.transcription.slow = true;
          refreshTranscriptionMode(current);
          broadcast({event: "status", view: snapshot()});
        }
        resolve();
      }, CHANNEL_START_TIMEOUT_MS);
    });
    await Promise.race([startTranscription(current, track, txConfig), timeout]);
    clearTimeout(timer);
  } catch (error) {
    if (session !== current) return snapshot();
    await stop(current);
    setView({...previous, status: "idle", finalizing: false, error: error.message});
  }
  return snapshot();
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target !== "audio" || sender.id !== chrome.runtime.id) return;
  if (message.command === "state") {
    respond(snapshot());
    return;
  }
  const task = message.command === "start" ? start(message) : stop(session);
  task.then(respond, error => respond({status: "idle", finalizing: false, error: error.message}));
  return true;
});
