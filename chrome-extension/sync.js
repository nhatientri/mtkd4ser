// Enterprise sync client for the MTKD4SER Enterprise FastAPI backend.
// Raw audio never leaves the browser: emotion metadata (and optional opt-in on-device transcripts) sync.

import {LABELS} from "./smoothing.js";

export const DEFAULT_SYNC_URL = "http://localhost:8000";
// A request still unanswered after this is treated as offline (and retried), so a half-open
// connection (laptop asleep, Wi-Fi change) cannot hold up the sync queue for minutes.
const REQUEST_TIMEOUT_MS = 15_000;
// Batch caps. Events: the backend's own limit (backend/app/schemas.py EventsBatchIn). Transcripts:
// half of TranscriptBatchIn's 500, as a margin; MAX_TRANSCRIPT_BATCH_BYTES keeps long turns under
// the server's 2 MB body limit.
export const MAX_EVENTS_PER_BATCH = 2000;
export const MAX_TRANSCRIPTS_PER_BATCH = 250;
export const MAX_TRANSCRIPT_BATCH_BYTES = 900_000;
// The longest call the server accepts (backend/app/schemas.py Seconds, 24 h).
const MAX_DURATION_S = 86_400;
// backend/app/schemas.py TranscriptTurnIn.text max_length: a longer turn is cut, not refused (a 422
// would drop the whole turn).
const MAX_TURN_TEXT_CHARS = 4000;
const textEncoder = new TextEncoder();
const SYNC_STORAGE_DEFAULTS = {
  baseUrl: DEFAULT_SYNC_URL,
  email: "",
  language: "en",
  sessionTitle: "",
  syncEnabled: false,
  syncTranscripts: false,
  token: null,
  tokenUrl: null,
  user: null,
  // See syncSession in sync-panel.js for pending creation and upload states.
  syncSession: null,
  // `startedAt` of the last capture whose sync is over (see sync-panel.js).
  endedCaptureStartedAt: null,
  // Shared across panels, independent of each panel's pending session.
  stoppedCapture: null,
};
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class SyncError extends Error {
  /** A failed request. `offline`: the server could not be reached; `status`: the HTTP status (0 offline). */
  constructor(message, {status = 0, offline = false, cause, rejected = []} = {}) {
    super(message, {cause});
    this.name = "SyncError";
    this.status = status;
    this.offline = offline;
    this.rejected = rejected;  // a 422's refused windows: their positions in the posted batch
  }

  /** Worth sending again later: unreachable, a server failure (5xx) or "too many requests" (429). */
  get retryable() {
    return this.offline || this.status >= 500 || this.status === 429;
  }
}

/**
 * The server URL without trailing slashes. Throws a SyncError unless it is https://, or plain
 * http:// to this machine: the password and token must never cross a network in clear text.
 */
export function checkServerUrl(url) {
  const cleaned = (typeof url === "string" ? url.trim().replace(/\/+$/, "") : "") || DEFAULT_SYNC_URL;
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new SyncError("Server URL is not a valid URL.");
  }
  const local = LOOPBACK_HOSTS.has(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new SyncError("Use https:// for a remote server (http:// is only allowed for localhost).");
  }
  return cleaned;
}

function extractErrorDetail(data, status) {
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    // A 422: one {loc, msg} per problem; name the field, e.g. "probs: Input should be a finite number".
    return detail.map(item => {
      const field = item?.loc?.at?.(-1);
      const prefix = typeof field === "string" && field !== "body" ? `${field}: ` : "";
      return prefix + (item?.msg || JSON.stringify(item));
    }).join("; ");
  }
  return `Server returned HTTP ${status}`;
}

/** Positions of the items a 422 refused: FastAPI names each one as loc ["body", "events"|"turns", i, ...]. */
function rejectedIndexes(data) {
  if (!Array.isArray(data?.detail)) return [];
  const indexes = data.detail
    .map(item => item?.loc)
    .filter(loc => Array.isArray(loc) && loc[0] === "body" && (loc[1] === "events" || loc[1] === "turns")
      && Number.isInteger(loc[2]) && loc[2] >= 0)
    .map(loc => loc[2]);
  return [...new Set(indexes)];
}

/** The key the backend deduplicates windows on: their start and end, in seconds. */
export function eventKey(start, end) {
  return `${start}|${end}`;
}

/**
 * Convert a Chrome extension Timeline entry into a FastAPI EmotionEventIn payload.
 *
 * Matches backend/app/schemas.py EmotionEventIn:
 * - "emotion": requires emotion + probs + optional confidence
 * - "uncertain": requires probs, with emotion=null and confidence=null
 * - "no-speech" | "skipped": emotion=null, confidence=null, probs=null
 */
export function timelineEntryToEvent(entry) {
  const base = {start_s: entry.start, end_s: entry.end, state: entry.state};
  const probs = Array.isArray(entry.raw) && entry.raw.length === LABELS.length
    ? Object.fromEntries(LABELS.map((label, i) => [label, entry.raw[i]]))
    : null;

  if (entry.state === "uncertain") {
    return {...base, emotion: null, confidence: null, probs};
  }
  if (entry.state === "emotion") {
    const emotion = LABELS.includes(entry.label) ? entry.label : null;
    return {...base, emotion, confidence: probs?.[emotion] ?? null, probs};
  }
  return {...base, emotion: null, confidence: null, probs: null};  // "no-speech" | "skipped"
}

/**
 * The timeline entries the server has not acknowledged yet, as events in window order.
 *
 * Sending every unsent window again (instead of only the newest) means a window lost to a network
 * error is retried before the windows after it, so the server never sees a gap that could join two
 * separate runs of anger into one false escalation alert. `kept` holds events saved earlier (a
 * capture the timeline no longer shows); they are merged in, so none is dropped before it is sent.
 */
export function pendingEvents(entries, sentKeys, kept = []) {
  const byKey = new Map();
  for (const event of [...kept, ...entries.map(entry => timelineEntryToEvent(entry))]) {
    const key = eventKey(event.start_s, event.end_s);
    if (!sentKeys.has(key)) byKey.set(key, event);
  }
  return [...byKey.values()].sort((a, b) => a.end_s - b.end_s || a.start_s - b.start_s);
}

/**
 * Convert a local ChannelTranscriber turn into a FastAPI TranscriptTurnIn payload.
 */
export function turnToPayload(turn) {
  const startMs = Number.isFinite(turn?.startMs) ? Math.max(0, Math.round(turn.startMs)) : turn?.startMs;
  const endMs = Number.isFinite(turn?.endMs) ? Math.max(0, Math.round(turn.endMs)) : turn?.endMs;
  let text = (typeof turn?.text === "string" ? turn.text : String(turn?.text ?? "")).trim();
  // Cut by code point (as the server counts), never through a surrogate pair.
  if (text.length > MAX_TURN_TEXT_CHARS) text = Array.from(text).slice(0, MAX_TURN_TEXT_CHARS).join("");
  return {
    client_turn_id: turn?.clientTurnId,
    speaker: turn?.speaker,
    locale: turn?.locale,
    text,
    start_ms: startMs,
    end_ms: endMs,
    is_final: turn?.isFinal !== false,
  };
}

/**
 * Transcript turns the server has not acknowledged yet, ordered by capture-relative timestamp.
 */
export function pendingTurns(turns, sentTurnIds, kept) {
  const byId = new Map();
  for (const payload of [...kept, ...turns.map(turn => turnToPayload(turn))]) {
    const id = payload?.client_turn_id;
    if (!id || sentTurnIds.has(id)) continue;
    byId.set(id, payload);
  }
  return [...byId.values()].sort(
    (a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms || a.client_turn_id.localeCompare(b.client_turn_id),
  );
}

/**
 * Slice transcript payloads into batches bounded by both item count and UTF-8 JSON byte budget.
 */
export function chunkTurnBatches(turns, maxCount = MAX_TRANSCRIPTS_PER_BATCH, maxBytes = MAX_TRANSCRIPT_BATCH_BYTES) {
  const batches = [];
  let current = [];
  // `{"turns":[]}` is 12 UTF-8 bytes; each subsequent item adds `,` (1 byte) + JSON item bytes.
  let currentBytes = 12;
  for (const turn of turns) {
    const itemBytes = textEncoder.encode(JSON.stringify(turn)).length;
    const addedBytes = current.length === 0 ? itemBytes : itemBytes + 1;
    if (current.length > 0 && (current.length >= maxCount || currentBytes + addedBytes > maxBytes)) {
      batches.push(current);
      current = [turn];
      currentBytes = 12 + itemBytes;
    } else {
      current.push(turn);
      currentBytes += addedBytes;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

// The access token and user stay in chrome.storage.session: in memory only, gone when the browser
// closes, so a token is never left on disk in the Chrome profile. Everything else is on disk.
const MEMORY_KEYS = ["token", "user", "tokenUrl"];

function storageAreas(areas = {}) {
  const chromeStorage = typeof chrome !== "undefined" ? chrome?.storage : undefined;
  return {
    local: areas.local ?? chromeStorage?.local ?? null,
    session: areas.session ?? chromeStorage?.session ?? null,
  };
}

function split(object) {
  const memory = {};
  const disk = {};
  for (const [key, value] of Object.entries(object)) (MEMORY_KEYS.includes(key) ? memory : disk)[key] = value;
  return {memory, disk};
}

export async function loadSyncConfig(areas) {
  const {local, session} = storageAreas(areas);
  const defaults = split(SYNC_STORAGE_DEFAULTS);
  return {
    ...(local?.get ? await local.get(defaults.disk) : defaults.disk),
    ...(session?.get ? await session.get(defaults.memory) : defaults.memory),
  };
}

export async function saveSyncConfig(patch, areas) {
  const {local, session} = storageAreas(areas);
  const {memory, disk} = split(patch);
  if (Object.keys(memory).length) await session?.set?.(memory);
  if (Object.keys(disk).length) await local?.set?.(disk);
}

/**
 * Lightweight HTTP client for enterprise sync to the FastAPI backend.
 * Raw audio never leaves the browser; emotion metadata and optional opt-in transcripts sync.
 * It holds the server URL and the access token; the caller keeps track of the session id.
 */
export class EnterpriseSyncClient {
  constructor({baseUrl = DEFAULT_SYNC_URL, token = null, fetchImpl = (...args) => fetch(...args)} = {}) {
    this.baseUrl = baseUrl;
    this.token = token;
    this.tokenUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }

  async _request(path, {method = "GET", body, auth = true} = {}) {
    if (auth && !this.token) {
      throw new SyncError("Not signed in. Log in before syncing.", {status: 401});
    }
    const baseUrl = checkServerUrl(this.baseUrl);
    if (auth && baseUrl !== checkServerUrl(this.tokenUrl)) {
      throw new SyncError("Server changed. Sign in again.", {status: 401});
    }
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) headers.Authorization = `Bearer ${this.token}`;

    let response;
    try {
      response = await this.fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        // Never follow a redirect: a 307/308 would resend the login body (the password) to
        // wherever it points, even a plain-http host, bypassing checkServerUrl.
        redirect: "error",
      });
    } catch (error) {
      throw new SyncError("Cannot reach the sync server.", {offline: true, cause: error});
    }

    const text = await response.text().catch(error => {
      // The request may have been carried out, but its answer was lost: retry, as for no answer.
      if (response.ok) throw new SyncError("Cannot reach the sync server.", {offline: true, cause: error});
      return "";
    });
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // E.g. a proxy's maintenance page: not an answer to this request, so nothing was acknowledged.
      if (response.ok) throw new SyncError("The sync server gave an unexpected answer.", {offline: true});
    }
    if (!response.ok) {
      throw new SyncError(extractErrorDetail(data, response.status), {
        status: response.status,
        rejected: response.status === 422 ? rejectedIndexes(data) : [],
      });
    }
    return data;
  }

  async login(email, password) {
    const tokenUrl = this.baseUrl;
    const data = await this._request("/api/auth/login", {
      method: "POST",
      auth: false,
      body: {email: String(email ?? "").trim(), password: String(password ?? "")},
    });
    this.tokenUrl = tokenUrl;
    this.token = data.access_token;
    return {token: data.access_token, user: data.user ?? null};
  }

  /** Revoke this account's tokens on the server (every device), then forget the token here. */
  async logout() {
    try {
      await this._request("/api/auth/logout", {method: "POST"});
    } finally {
      this.token = null;
    }
  }

  /** `clientKey` names the call: asking again with the same key returns the session it already made. */
  async startSession({title, language = "en", clientKey} = {}) {
    return this._request("/api/sessions", {
      method: "POST",
      body: {
        // The server checks both (the panel's <select> and maxlength="255" already limit them).
        title: title?.trim() || "Live Call Session",
        language,
        source: "chrome_extension",
        ...(clientKey ? {client_key: clientKey} : {}),
      },
    });
  }

  /** Post a batch of events (at most MAX_EVENTS_PER_BATCH); returns the server's ingest summary. */
  async sendEvents(sessionId, events) {
    return this._request(`/api/sessions/${encodeURIComponent(sessionId)}/events`, {
      method: "POST",
      body: {events},
    });
  }

  /** Post a batch of transcript turns (at most MAX_TRANSCRIPTS_PER_BATCH); returns ingest summary. */
  async sendTranscripts(sessionId, turns) {
    return this._request(`/api/sessions/${encodeURIComponent(sessionId)}/transcripts`, {
      method: "POST",
      body: {turns},
    });
  }

  /** End the session. Sends duration_s when it is known. */
  async completeSession(sessionId, {durationS} = {}) {
    const body = {};
    // The server refuses durations over 24 h (schemas.py Seconds) and the session would stay active.
    if (Number.isFinite(durationS) && durationS >= 0) body.duration_s = Math.min(durationS, MAX_DURATION_S);
    return this._request(`/api/sessions/${encodeURIComponent(sessionId)}/complete`, {method: "POST", body});
  }
}
