// On-device Web Speech API wrapper for MV3 extension transcription.
// Enforces `processLocally = true` fail-closed via SpeechRecognition.available({ processLocally: true })
// and never falls back to cloud speech recognition (`processLocally = false`).

export const SUPPORTED_ASR_LOCALES = ["en-US", "en-GB", "fr-FR", "vi-VN"];

export const ASR_LOCALE_LABELS = {
  "en-US": "English (US)",
  "en-GB": "English (UK)",
  "fr-FR": "French (FR)",
  "vi-VN": "Vietnamese (VN)",
};

export function getSpeechRecognitionCtor() {
  return globalThis.SpeechRecognition ?? null;
}

export async function probeLocalAsr(locale, RecognitionCtor = getSpeechRecognitionCtor()) {
  if (!locale || !RecognitionCtor || typeof RecognitionCtor.available !== "function") {
    return "unavailable";
  }
  try {
    const status = await RecognitionCtor.available({langs: [locale], processLocally: true});
    if (status === "available" || status === "downloadable" || status === "downloading") {
      return status;
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function checkLocalAsr(locale, RecognitionCtor = getSpeechRecognitionCtor()) {
  const status = await probeLocalAsr(locale, RecognitionCtor);
  return status === "available" ? "available" : "unavailable";
}

export async function installLocalAsr(locale, RecognitionCtor = getSpeechRecognitionCtor()) {
  if (!RecognitionCtor || typeof RecognitionCtor.install !== "function") {
    throw new Error("On-device speech pack installation is not supported in this browser.");
  }
  const installed = await RecognitionCtor.install({langs: [locale], processLocally: true});
  if (installed === false) {
    throw new Error(`Could not install on-device speech pack for ${locale}.`);
  }
  const status = await checkLocalAsr(locale, RecognitionCtor);
  if (status !== "available") {
    throw new Error(`On-device speech pack for ${locale} is unavailable.`);
  }
  return status;
}

export class ChannelTranscriber {
  constructor({
    speaker,
    locale = "en-US",
    getElapsedMs = () => 0,
    RecognitionCtor = getSpeechRecognitionCtor(),
    onTurn = () => {},
    onStatus = () => {},
  } = {}) {
    this.speaker = speaker;
    this.locale = locale;
    this.getElapsedMs = getElapsedMs;
    this.RecognitionCtor = RecognitionCtor;
    this.onTurn = onTurn;
    this.onStatus = onStatus;
    this.started = false;
    this.ended = false;
    this.recognition = null;
    this.track = null;
    this._pending = new Map();
    this._seq = 0;
    this._endWaiters = [];
    this._drainPromise = null;
  }

  _nowMs() {
    const value = Number(this.getElapsedMs());
    return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  }

  _resolveEndWaiters() {
    while (this._endWaiters.length > 0) {
      const resolve = this._endWaiters.shift();
      resolve();
    }
  }

  _commitProvisional() {
    if (this._pending.size === 0) return;
    const entries = [...this._pending.entries()].sort((a, b) => a[0] - b[0]);
    for (const [index, slot] of entries) {
      this._pending.delete(index);
      const text = (slot.text ?? "").trim();
      if (!text) continue;
      const endMs = Math.max(slot.startMs, this._nowMs());
      this.onTurn({
        clientTurnId: slot.clientTurnId,
        speaker: this.speaker,
        locale: this.locale,
        text,
        startMs: slot.startMs,
        endMs,
        isFinal: false,
        provisional: true,
      });
    }
  }

  _handleResult(event) {
    if (this.ended) return;
    const results = event?.results;
    if (!results) return;
    const startIndex = Number.isInteger(event.resultIndex) && event.resultIndex >= 0
      ? event.resultIndex
      : 0;
    for (let i = startIndex; i < results.length; i += 1) {
      const result = results[i];
      if (!result) continue;
      const transcript = String(result[0]?.transcript ?? "");
      const isFinal = Boolean(result.isFinal);
      let slot = this._pending.get(i);
      if (!slot) {
        const startMs = this._nowMs();
        this._seq += 1;
        slot = {
          clientTurnId: `${this.speaker}:${this.locale}:${startMs}:${this._seq}`,
          startMs,
          text: "",
        };
        this._pending.set(i, slot);
      }
      slot.text = transcript;
      if (isFinal) {
        this._pending.delete(i);
        const text = transcript.trim();
        if (!text) continue;
        const endMs = Math.max(slot.startMs, this._nowMs());
        this.onTurn({
          clientTurnId: slot.clientTurnId,
          speaker: this.speaker,
          locale: this.locale,
          text,
          startMs: slot.startMs,
          endMs,
          isFinal: true,
          provisional: false,
        });
      }
    }
  }

  async start(track) {
    if (!track) {
      throw new Error("Missing audio track for transcription.");
    }
    const availability = await checkLocalAsr(this.locale, this.RecognitionCtor);
    if (availability !== "available") {
      this.onStatus({speaker: this.speaker, status: "unavailable", locale: this.locale});
      throw new Error(`On-device speech recognition is unavailable for ${this.locale}.`);
    }

    const recognition = new this.RecognitionCtor();
    recognition.processLocally = true;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = this.locale;

    recognition.onstart = () => {
      if (this.ended) return;
      this.started = true;
      this.onStatus({speaker: this.speaker, status: "active", locale: this.locale});
    };
    recognition.onresult = event => {
      if (this.ended) return;
      this._handleResult(event);
    };
    recognition.onerror = event => {
      if (this.ended) return;
      const code = event?.error || "error";
      this.onStatus({speaker: this.speaker, status: "error", error: code, locale: this.locale});
    };
    recognition.onend = () => {
      if (this.ended) return;
      this.ended = true;
      // Ended by Chrome on its own (or by stop()): keep words that never got a final result.
      this._commitProvisional();
      this._resolveEndWaiters();
      this.onStatus({speaker: this.speaker, status: "ended", locale: this.locale});
    };

    this.recognition = recognition;
    this.track = track;
    this.started = true;
    this.ended = false;
    try {
      recognition.start(track);
    } catch (error) {
      this.started = false;
      this.ended = true;
      this.recognition = null;
      this.track = null;
      throw error;
    }
    return true;
  }

  async stopAndDrain(timeoutMs = 1800) {
    if (this._drainPromise) return this._drainPromise;
    this._drainPromise = (async () => {
      if (!this.started || this.ended || !this.recognition) {
        this.ended = true;
        this._commitProvisional();
        this.recognition = null;
        this.track = null;
        return;
      }
      const waitForEnd = new Promise(resolve => {
        this._endWaiters.push(resolve);
      });
      let timer;
      const waitTimeout = new Promise(resolve => {
        timer = setTimeout(resolve, Math.max(0, timeoutMs));
      });
      try {
        // Call stop(), never abort(), so buffered final results can drain.
        this.recognition.stop();
      } catch {
        this.ended = true;
        this._resolveEndWaiters();
      }
      if (!this.ended) {
        await Promise.race([waitForEnd, waitTimeout]);
      }
      clearTimeout(timer);
      this.ended = true;
      this._resolveEndWaiters();
      this._commitProvisional();
      this.recognition = null;
      this.track = null;
    })();
    return this._drainPromise;
  }
}
