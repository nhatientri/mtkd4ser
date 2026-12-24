import {LABELS, argmax} from "./smoothing.js";
import {Timeline, capitalize, clock, insertByEnd} from "./timeline.js";
import {DEFAULT_BACKEND} from "./predictors.js";
import {createSyncPanel} from "./sync-panel.js";
import {installLocalAsr, probeLocalAsr} from "./transcriber.js";

const $ = selector => document.querySelector(selector);
const statusLabel = $("#state");
const captureSource = $("#capture-source");
const emotion = $("#emotion");
const detail = $("#detail");
const captureError = $("#capture-error");
const scores = $("#scores");
const button = $("#toggle");
const timelineEl = $("#timeline");
const timelineCount = $("#timeline-count");
const summaryEl = $("#summary");
const modelEl = $("#model");
const csvButton = $("#export-csv");
const srtButton = $("#export-srt");
const exportTxtButton = $("#export-transcript-txt");
const exportJsonButton = $("#export-transcript-json");
const backendSelect = $("#backend");

const txModeBadge = $("#tx-mode");
const txEnabledInput = $("#tx-enabled");
const txMicInput = $("#tx-mic");
const txCustomerLocale = $("#tx-customer-locale");
const txAgentLocale = $("#tx-agent-locale");
const txPermissionsBtn = $("#tx-permissions");
const txInstallPackBtn = $("#tx-install-pack");
const txMicLabel = $("#tx-mic-label");
const txPackStatus = $("#tx-pack-status");
const txChannelStatus = $("#tx-channel-status");
const transcriptCard = $("#transcript-card");
const transcriptCount = $("#transcript-count");
const transcriptList = $("#transcript-list");

const offscreenUrl = chrome.runtime.getURL("offscreen.html");
const percent = new Intl.NumberFormat(undefined, {style: "percent"});

// "loading" until the first state reply: sync must not take a placeholder for "no call is running".
let view = {status: "loading", entries: [], transcripts: []};
let busy = false;
let sourceRequest = 0;
let txMicDeviceId = null;
let txMicLabelText = "";
// Start and Stop are one button: a double-click on Stop must not land on Start, which clears the call.
const HOLD_MS = 1000;
let heldUntil = 0;
const syncPanel = createSyncPanel({$, getView: () => view, isBusy: () => busy, percent});

function send(command, fields = {}) {
  return chrome.runtime.sendMessage({target: "worker", command, ...fields});
}

function bars(list, values, kinds = LABELS) {
  list.replaceChildren(...LABELS.map((label, i) => {
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = capitalize(label);
    const track = document.createElement("span");
    track.className = "bar";
    track.setAttribute("role", "img");
    track.setAttribute("aria-label", `${capitalize(label)} ${percent.format(values[i])}`);
    const fill = document.createElement("i");
    fill.dataset.kind = kinds[i];
    fill.style.width = `${Math.round(values[i] * 100)}%`;
    fill.style.background = "var(--kind)";
    track.append(fill);
    const number = document.createElement("span");
    number.textContent = percent.format(values[i]);
    row.append(name, track, number);
    return row;
  }));
}

function cell(entry) {
  const item = document.createElement("i");
  item.setAttribute("role", "listitem");
  const kind = entry.state === "emotion" ? entry.label : entry.state;
  item.dataset.kind = kind;
  const raw = entry.raw ? ` · this window: ${capitalize(LABELS[argmax(entry.raw)])} ${percent.format(Math.max(...entry.raw))}` : "";
  const name = {emotion: capitalize(entry.label), uncertain: "Uncertain", "no-speech": "No speech",
    skipped: "Skipped (model busy or failed)"}[entry.state];
  item.title = `${clock(entry.start)}–${clock(entry.end)} · ${name}${raw}`;
  return item;
}

function renderNow() {
  const active = view.status === "active";
  const finalizing = Boolean(view.finalizing);
  const current = view.current;
  document.body.toggleAttribute("data-active", active);
  button.toggleAttribute("data-active", active);
  button.disabled = busy || finalizing || performance.now() < heldUntil;
  button.textContent = finalizing ? "Finalizing…" : (active ? "Stop analysis" : "Start analysis");
  backendSelect.disabled = active || busy;  // the backend is chosen per session
  txEnabledInput.disabled = active || busy;
  txMicInput.disabled = active || busy || !txEnabledInput.checked;
  txCustomerLocale.disabled = active || busy || !txEnabledInput.checked;
  txAgentLocale.disabled = active || busy || !txEnabledInput.checked || !txMicInput.checked;
  txInstallPackBtn.disabled = active || busy || !txEnabledInput.checked;
  statusLabel.textContent = finalizing ? "Stopping" : (active ? "Listening" : "Idle");

  let text, kind;
  if (current?.state === "emotion") [text, kind] = [capitalize(current.label), current.label];
  else if (current?.state === "uncertain") [text, kind] = ["Uncertain", "uncertain"];
  else if (current?.state === "no-speech") [text, kind] = ["No speech", "no-speech"];
  else [text, kind] = [active ? "Listening…" : "Ready to analyze", ""];
  // Only on change: both lines are live regions, so rewriting them every window would be read again.
  if (emotion.textContent !== text) emotion.textContent = text;
  const problem = view.error || "";
  if (captureError.textContent !== problem) captureError.textContent = problem;
  detail.hidden = Boolean(problem);
  emotion.dataset.kind = kind;

  const steady = "Smoothed over the last few windows. Updates about every 2 seconds.";
  if (finalizing) detail.textContent = "Finalizing on-device transcript…";
  else if (!active) {
    // After a call the headline above is its last estimate: say why it stopped, not that it updates.
    detail.textContent = view.note
      ? `${view.note}${current ? " The last estimate is shown." : ""}`
      : "Play English or French speech in this tab, then start.";
  } else if (view.catchingUp) detail.textContent = "Model catching up: this is the last estimate, not the latest audio.";
  else if (current?.state === "uncertain") detail.textContent = "Not sure yet: the scores are close, or have just changed.";
  else if (current?.state === "no-speech") detail.textContent = "No clear speech in the last window.";
  else if (current?.state === "emotion") detail.textContent = steady;
  else detail.textContent = "The first estimate arrives after 6 seconds of audio.";

  scores.hidden = !current?.probs;
  if (current?.probs) bars(scores, current.probs);
}

// One line per channel that is not running during a call, with its reason and the next step,
// so a refused mic or a missing pack is not silent. "disabled" (turned off in the settings) is not
// shown, and "starting" only when it takes long (e.g. a permission question nobody has answered).
const sentence = text => String(text).replace(/\.+$/, "");
function channelNotes(tx) {
  if (!tx) return [];
  const notes = [];
  const restart = "To transcribe again: stop, export this call (a new start clears it), then start.";
  const noPack = locale => `no usable on-device ${locale} speech pack. Check it with Download on-device pack after this call.`;
  for (const [name, channel] of [["Customer", tx.customer], ["Agent", tx.agent]]) {
    if (channel?.status === "ended") {
      notes.push(`${name} transcription stopped${channel.error ? ` (${sentence(channel.error)})` : ""}. ${restart}`);
    } else if (channel?.status === "error") {
      notes.push(`${name} transcription failed: ${sentence(channel.error || "unknown error")}.`
        + (name === "Agent" ? " If the microphone is the cause, open Mic setup & permissions." : ""));
    } else if (channel?.status === "unavailable") {
      notes.push(`${name} transcription off: ${noPack(channel.locale)}`);
    } else if (channel?.status === "starting" && tx.slow) {
      notes.push(`${name} transcription is still starting.`
        + (name === "Agent" ? " If Chrome or macOS asks for the microphone, answer it." : ""));
    }
  }
  if (tx.agent?.status === "skipped") {
    notes.push("Agent transcription skipped because the customer channel is not running.");
  }
  return notes;
}

function renderTranscription() {
  const active = view.status === "active";
  const tx = view.transcription;
  // After a call, the mode of the last call would be stale: show the settings instead.
  // offscreen.js keeps status "active" while finalizing, so the badge shows the call's mode until it ends.
  const mode = active ? tx?.mode : undefined;
  let badgeText = "SER only";
  let badgeState = "disconnected";
  if (mode === "two-way") {
    badgeText = "2-way ASR + SER";
    badgeState = "authenticated";
  } else if (mode === "customer-only") {
    badgeText = "Customer-only ASR + SER";
    badgeState = "offline";
  } else if (mode === "agent-only") {
    badgeText = "Agent-only ASR + SER";
    badgeState = "offline";
  } else if (!active && txEnabledInput.checked) {
    badgeText = txMicInput.checked ? "2-way selected" : "Customer selected";
    badgeState = "disconnected";
  }
  txModeBadge.textContent = badgeText;
  txModeBadge.dataset.state = badgeState;
  // No notes once Stop is pressed: channels ending during the drain are expected, not a problem.
  const notes = active && !view.finalizing ? channelNotes(tx) : [];
  const channelText = notes.join(" ");
  txChannelStatus.hidden = notes.length === 0;
  // Only on change: the line is a live region, so rewriting it on every turn would be read again.
  if (txChannelStatus.textContent !== channelText) txChannelStatus.textContent = channelText;
  txMicLabel.textContent = txMicDeviceId
    ? `Microphone: ${txMicLabelText || txMicDeviceId}`
    : "Microphone: Default (open Mic setup to choose)";

  const transcripts = view.transcripts;
  const showTranscripts = !active && transcripts.length > 0;
  transcriptCard.hidden = !showTranscripts;
  exportTxtButton.disabled = active || transcripts.length === 0;
  exportJsonButton.disabled = active || transcripts.length === 0;

  if (!showTranscripts) {
    transcriptCount.textContent = "";
    transcriptList.replaceChildren();
    return;
  }

  transcriptCount.textContent = `${transcripts.length} turn${transcripts.length === 1 ? "" : "s"}`;
  transcriptList.replaceChildren(...transcripts.map(turn => {
    const item = document.createElement("li");
    item.className = "transcript-turn";
    item.dataset.speaker = turn.speaker === "agent" ? "agent" : "customer";

    const meta = document.createElement("div");
    meta.className = "transcript-meta";
    const who = document.createElement("span");
    who.textContent = turn.speaker === "agent" ? "Agent · Microphone" : "Customer · Tab audio";
    const time = document.createElement("span");
    time.textContent = `~${clock((turn.startMs ?? 0) / 1000)}`;
    meta.append(who, time);
    if (!turn.isFinal) {
      const prov = document.createElement("span");
      prov.className = "transcript-provisional";
      prov.textContent = "provisional";
      meta.append(prov);
    }

    const body = document.createElement("p");
    body.className = "transcript-text";
    body.textContent = turn.text ?? "";

    item.append(meta, body);
    return item;
  }));
}

// The speech packs the current settings need: the customer's, plus the agent's when the mic is on.
function selectedLocales() {
  const locales = [txCustomerLocale.value || "en-US"];
  if (txMicInput.checked && txAgentLocale.value && !locales.includes(txAgentLocale.value)) {
    locales.push(txAgentLocale.value);
  }
  return locales;
}

async function refreshPackStatus() {
  if (!txEnabledInput.checked) {
    txPackStatus.textContent = "On-device transcription is turned off (SER only).";
    return;
  }
  const locales = selectedLocales();
  const statuses = await Promise.all(locales.map(locale => probeLocalAsr(locale)));
  const lines = locales.map((locale, i) => {
    const status = statuses[i];
    if (status === "available") return `On-device speech pack ready (${locale}).`;
    if (status === "downloadable") return `${locale} pack is not installed. Click Download on-device pack.`;
    if (status === "downloading") return `${locale} pack is downloading.`;
    return `On-device speech pack unavailable for ${locale} (SER-only fallback).`;
  });
  txPackStatus.textContent = lines.join(" ");
}

async function updateCaptureSource() {
  const request = ++sourceRequest;
  const tabId = view.tabId;
  captureSource.hidden = view.status !== "active";
  if (captureSource.hidden) {
    captureSource.textContent = "";
    return;
  }
  if (!Number.isInteger(tabId)) {
    captureSource.textContent = "Capturing tab audio";
    return;
  }
  const [tab, [activeTab]] = await Promise.all([
    chrome.tabs.get(tabId).catch(() => null),
    chrome.tabs.query({active: true, currentWindow: true}).catch(() => []),
  ]);
  if (request !== sourceRequest) return;
  const location = activeTab ? (activeTab.id === tabId ? "Current tab" : "Background tab") : "Captured tab";
  const title = tab?.title?.trim();
  captureSource.textContent = title ? `${location}: ${title}` : location;
}

function renderTimeline() {
  const entries = view.entries;
  timelineEl.replaceChildren(...entries.map(cell));
  timelineEl.scrollLeft = timelineEl.scrollWidth;
  updateTimelineMeta();
}

function updateTimelineMeta() {
  const entries = view.entries;
  const skipped = view.summary?.skippedWindows ?? 0;
  timelineCount.textContent = entries.length
    ? `${clock(entries[entries.length - 1].end)} analysed${skipped ? ` · ${skipped} skipped` : ""}` : "";
  csvButton.disabled = srtButton.disabled = entries.length === 0;
  const share = view.summary?.share;
  bars(summaryEl, LABELS.map(l => share?.[l] ?? 0));
}

function renderModel() {
  const m = view.model;
  const vad = view.vad;
  const vadLabel = vad?.mode === "silero" ? "VAD: Silero v6"
    : vad?.mode === "energy-fallback" ? "VAD: energy fallback" : null;
  if (!m) {
    modelEl.textContent = vadLabel ?? "";
    return;
  }
  const parts = [m.backend, m.model?.backbone, m.model?.checkpoint].filter(Boolean);
  parts.push(m.calibrated ? "calibrated" : "uncalibrated: scores are raw");
  if (vadLabel) parts.push(vadLabel);
  modelEl.textContent = `Model: ${parts.join(" · ")}`;
}

function render(next) {
  syncPanel.onCaptureChange(next.startedAt);
  if (view.status !== "loading" && (next.status === "active") !== (view.status === "active")) {
    heldUntil = performance.now() + HOLD_MS;
    setTimeout(renderNow, HOLD_MS + 50);
  }
  const sourceChanged = next.tabId !== view.tabId || next.status !== view.status;
  view = {...next, entries: next.entries ?? [], transcripts: next.transcripts ?? []};
  renderNow();
  renderTimeline();
  renderModel();
  renderTranscription();
  if (sourceChanged) {
    captureSource.textContent = "Capturing tab audio";
    updateCaptureSource();
  }
  syncPanel.requestSync();
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const link = Object.assign(document.createElement("a"), {href: url, download: name});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportTimeline(kind) {
  const timeline = new Timeline(LABELS);
  view.entries.forEach(entry => timeline.add(entry));
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  if (kind === "csv") download(`speech-emotion-${stamp}.csv`, timeline.toCSV(), "text/csv");
  else download(`speech-emotion-${stamp}.srt`, timeline.toSRT(), "application/x-subrip");
}

function exportTranscript(kind) {
  const transcripts = view.transcripts;
  if (!transcripts.length) return;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  if (kind === "txt") {
    const lines = transcripts.map(turn => {
      const speaker = turn.speaker === "agent" ? "Agent" : "Customer";
      const tag = turn.isFinal ? "" : " [provisional]";
      return `[~${clock((turn.startMs ?? 0) / 1000)}] ${speaker} (${turn.locale})${tag}: ${turn.text}`;
    });
    download(`speech-transcript-${stamp}.txt`, lines.join("\n") + "\n", "text/plain");
  } else {
    const payload = {
      exportedAt: new Date().toISOString(),
      startedAt: view.startedAt ?? null,
      durationS: view.durationS ?? null,
      mode: view.transcription?.mode ?? "ser-only",
      turns: transcripts,
    };
    download(`speech-transcript-${stamp}.json`, JSON.stringify(payload, null, 2), "application/json");
  }
}

function appendTranscriptTurn(turn) {
  if (!turn) return;
  const current = view.transcripts;
  if (turn.clientTurnId && current.some(t => t.clientTurnId === turn.clientTurnId)) return;
  view = {...view, transcripts: [...current, turn]};
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.target !== "panel" || sender.url !== offscreenUrl || busy) return;
  if (message.event === "status") {
    render(message.view);
  } else if (message.event === "window") {
    const entries = [...view.entries];
    const index = insertByEnd(entries, message.entry);  // same window order as the offscreen timeline
    // A skip leaves the last estimate on screen; say so instead of implying it is current.
    view = {...view, status: "active", error: undefined, current: message.current, summary: message.summary,
      entries, catchingUp: message.entry.state === "skipped"};
    renderNow();
    const atEnd = timelineEl.scrollLeft + timelineEl.clientWidth >= timelineEl.scrollWidth - 12;
    timelineEl.insertBefore(cell(message.entry), timelineEl.children[index] ?? null);
    if (atEnd) timelineEl.scrollLeft = timelineEl.scrollWidth;
    updateTimelineMeta();
    syncPanel.requestSync();
  } else if (message.event === "transcript") {
    if (message.transcription) view = {...view, transcription: message.transcription};
    appendTranscriptTurn(message.turn);
    renderTranscription();
    syncPanel.requestSync();
  }
});

chrome.tabs.onActivated.addListener(() => {
  if (view.status === "active") updateCaptureSource();
});
chrome.tabs.onUpdated.addListener((tabId, changes) => {
  if (view.status === "active" && tabId === view.tabId &&
      (changes.title !== undefined || changes.status !== undefined)) updateCaptureSource();
});

button.addEventListener("click", async () => {
  if (busy || performance.now() < heldUntil) return;
  busy = true;
  button.disabled = true;
  backendSelect.disabled = true;
  let next = view;
  try {
    if (view.status === "active") {
      button.textContent = "Finalizing…";  // broadcasts are ignored while busy, so show it here
      statusLabel.textContent = "Stopping";
      next = await send("stop");
      // The capture was already gone (its document crashed): this panel holds the only copy of the call.
      if (!next.error && !Number.isFinite(next.startedAt)) {
        next = {...view, status: "idle", finalizing: false, note: "Analysis had already stopped."};
      }
    } else {
      button.textContent = "Starting analysis…";
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      next = await send("start", {
        tabId: tab?.id,
        backend: backendSelect.value,
        transcription: {
          micDeviceId: txMicDeviceId,
          transcriptionEnabled: txEnabledInput.checked,
          micEnabled: txMicInput.checked,
          customerLocale: txCustomerLocale.value,
          agentLocale: txAgentLocale.value,
        },
      });
    }
    // The reply is only an error (nothing started, or Stop got no answer): keep the call on screen.
    // Its history may be the only copy, and its startedAt lets a pending sync go on.
    if (next.error && !Number.isFinite(next.startedAt)) next = {...view, error: next.error};
  } catch (error) {
    next = {...view, error: error.message};
  } finally {
    busy = false;
    render(next);
  }
});

csvButton.addEventListener("click", () => exportTimeline("csv"));
srtButton.addEventListener("click", () => exportTimeline("srt"));
exportTxtButton.addEventListener("click", () => exportTranscript("txt"));
exportJsonButton.addEventListener("click", () => exportTranscript("json"));

txPermissionsBtn.addEventListener("click", () => {
  chrome.tabs?.create?.({url: chrome.runtime.getURL("permissions.html")});
});

txInstallPackBtn.addEventListener("click", async () => {
  if (view.status === "active" || busy) return;
  txInstallPackBtn.disabled = true;
  txPackStatus.textContent = "Downloading on-device speech pack…";
  try {
    const locales = selectedLocales();
    for (const locale of locales) {
      await installLocalAsr(locale);
    }
    txPackStatus.textContent = `On-device pack ready (${locales.join(", ")}).`;
  } catch (error) {
    txPackStatus.textContent = error?.message || "On-device pack download failed.";
  } finally {
    renderNow();
    renderTranscription();
  }
});

function saveTxPrefs() {
  chrome.storage.local.set({
    transcriptionEnabled: txEnabledInput.checked,
    micEnabled: txMicInput.checked,
    customerLocale: txCustomerLocale.value,
    agentLocale: txAgentLocale.value,
  });
  renderNow();
  renderTranscription();
  refreshPackStatus().catch(() => {});
}

txEnabledInput.addEventListener("change", saveTxPrefs);
txMicInput.addEventListener("change", saveTxPrefs);
txCustomerLocale.addEventListener("change", saveTxPrefs);
txAgentLocale.addEventListener("change", saveTxPrefs);

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.micDeviceId) txMicDeviceId = changes.micDeviceId.newValue || null;
  if (changes.micLabel) txMicLabelText = changes.micLabel.newValue || "";
  if (changes.micDeviceId || changes.micLabel) renderTranscription();
});

backendSelect.addEventListener("change", () => chrome.storage.local.set({backend: backendSelect.value}));
chrome.storage.local.get({
  backend: DEFAULT_BACKEND,
  micDeviceId: null,
  micLabel: "",
  transcriptionEnabled: true,
  micEnabled: true,
  customerLocale: "en-US",
  agentLocale: "en-US",
}).then(config => {
  backendSelect.value = config.backend;
  txMicDeviceId = config.micDeviceId || null;
  txMicLabelText = config.micLabel || "";
  txEnabledInput.checked = Boolean(config.transcriptionEnabled);
  txMicInput.checked = Boolean(config.micEnabled);
  txCustomerLocale.value = config.customerLocale || "en-US";
  txAgentLocale.value = config.agentLocale || "en-US";
  renderNow();
  renderTranscription();
  refreshPackStatus().catch(() => {});
});

send("state").then(render, error => render({status: "idle", error: error.message}));
