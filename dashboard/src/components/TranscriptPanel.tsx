import { useEffect, useRef, useState } from "react";
import { Download, MessageSquare, Search, X } from "lucide-react";
import { EmotionBadge } from "./EmotionBadge";
import { ErrorBanner } from "./ErrorBanner";
import { MAX_PAGE_SIZE, PAGE_SIZE, getSessionTranscripts } from "../lib/api";
import { errorMessage, formatDuration, formatPercent } from "../lib/format";
import { useLatestRequest } from "../lib/useLatestRequest";
import type { SessionDetailOut, SpeakerRole, TranscriptTurnOut } from "../types/api";

interface TranscriptPanelProps {
  session: SessionDetailOut;
}

type SpeakerFilter = "" | SpeakerRole;

function formatExportLine(turn: TranscriptTurnOut): string {
  const ts = `~${formatDuration(turn.start_ms / 1000)}`;
  const who = turn.speaker === "customer" ? "Customer (Tab audio)" : "Agent (Microphone)";
  const tags: string[] = [turn.locale];

  if (turn.speaker === "customer") {
    if (turn.emotion_state === "emotion" && turn.emotion) {
      const conf = turn.emotion_confidence !== null ? ` ${formatPercent(turn.emotion_confidence)}` : "";
      tags.push(`~${turn.emotion}${conf}`);
    } else if (turn.emotion_state === "uncertain") {
      tags.push("Uncertain");
    } else if (turn.emotion_note === "non_ser_locale") {
      tags.push("Locale unsupported for SER");
    } else if (turn.emotion_note === "no_speech_window") {
      tags.push("No emotion reading");
    }
  }
  if (!turn.is_final) {
    tags.push("provisional");
  }
  return `[${ts}] ${who} [${tags.join(" · ")}]: ${turn.text}`;
}

function mergeTurns(existing: TranscriptTurnOut[], incoming: TranscriptTurnOut[]): TranscriptTurnOut[] {
  const seen = new Set(existing.map((t) => t.id));
  return [...existing, ...incoming.filter((t) => !seen.has(t.id))];
}

export function TranscriptPanel({ session }: TranscriptPanelProps) {
  const [turns, setTurns] = useState<TranscriptTurnOut[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [speaker, setSpeaker] = useState<SpeakerFilter>("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const beginRequest = useLatestRequest();
  const mountedRef = useRef(true);
  const turnsRef = useRef<TranscriptTurnOut[]>(turns);
  turnsRef.current = turns;

  const committedRef = useRef<{
    sessionId: string;
    count: number;
    speaker: SpeakerFilter;
    q: string;
  } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    if (trimmed === "") {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  // Fetch on mount, when filters change, or when the live poll observes new transcripts.
  // Re-renders from the 5 s session poll with unchanged transcript_count do not re-fetch.
  // committedRef is only recorded after a request finishes as isLatest(), so React StrictMode's
  // simulated unmount/remount never skips the second mount's fetch.
  useEffect(() => {
    const committed = committedRef.current;
    const needsInitialOrSession = committed === null || committed.sessionId !== session.id;
    const filtersChanged =
      committed !== null && (committed.speaker !== speaker || committed.q !== debouncedQuery);
    const countIncreased = committed !== null && session.transcript_count > committed.count;

    if (!needsInitialOrSession && !filtersChanged && !countIncreased) {
      return;
    }

    const isLatest = beginRequest();
    const quietRefresh = !needsInitialOrSession && !filtersChanged && countIncreased;
    if (!quietRefresh) {
      committedRef.current = null;
      setLoading(true);
    }
    setError(null);

    const fetchInitialOrRefreshed = async () => {
      try {
        const targetLoaded = quietRefresh ? Math.max(PAGE_SIZE, turnsRef.current.length) : PAGE_SIZE;
        let collected: TranscriptTurnOut[] = [];
        let latestTotal = 0;
        let offset = 0;

        while (offset < targetLoaded) {
          const pageLimit = Math.min(MAX_PAGE_SIZE, Math.max(PAGE_SIZE, targetLoaded - offset));
          const res = await getSessionTranscripts(session.id, {
            speaker: speaker || undefined,
            q: debouncedQuery || undefined,
            limit: pageLimit,
            offset,
          });
          if (!isLatest()) return;
          collected = mergeTurns(collected, res.turns);
          latestTotal = res.total;
          if (res.turns.length < pageLimit || collected.length >= res.total) {
            break;
          }
          offset += res.turns.length;
        }

        if (isLatest()) {
          committedRef.current = {
            sessionId: session.id,
            count: session.transcript_count,
            speaker,
            q: debouncedQuery,
          };
          setTurns(collected);
          setTotal(latestTotal);
        }
      } catch (err) {
        if (isLatest()) {
          if (!quietRefresh) {
            setTurns([]);
            setTotal(0);
          }
          setError(errorMessage(err, "Failed to load transcript"));
        }
      } finally {
        if (isLatest()) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    };

    void fetchInitialOrRefreshed();
  }, [session.id, session.transcript_count, speaker, debouncedQuery, beginRequest]);

  const handleLoadMore = async () => {
    const isLatest = beginRequest();
    setLoadingMore(true);
    setError(null);
    try {
      const res = await getSessionTranscripts(session.id, {
        speaker: speaker || undefined,
        q: debouncedQuery || undefined,
        limit: PAGE_SIZE,
        offset: turns.length,
      });
      if (isLatest()) {
        setTurns((prev) => mergeTurns(prev, res.turns));
        setTotal(res.total);
      }
    } catch (err) {
      if (isLatest()) {
        setError(errorMessage(err, "Failed to load more transcript turns"));
      }
    } finally {
      if (isLatest()) {
        setLoadingMore(false);
      }
    }
  };

  const handleExportTxt = async () => {
    setExporting(true);
    setExportError(null);
    const activeSpeaker = speaker;
    const activeQuery = debouncedQuery;
    try {
      let allTurns = [...turns];
      let expectedTotal = total;

      while (allTurns.length < expectedTotal) {
        const res = await getSessionTranscripts(session.id, {
          speaker: activeSpeaker || undefined,
          q: activeQuery || undefined,
          limit: MAX_PAGE_SIZE,
          offset: allTurns.length,
        });
        expectedTotal = res.total;
        if (res.turns.length === 0) break;
        const prevLen = allTurns.length;
        allTurns = mergeTurns(allTurns, res.turns);
        if (allTurns.length === prevLen) break;
      }

      const header = [
        `Session: ${session.title} (${session.id})`,
        `Agent: ${session.agent_name || session.agent_id}`,
        `Started: ${new Date(session.started_at).toLocaleString()}`,
        `Filters: speaker=${activeSpeaker || "all"}, query=${activeQuery || "(none)"}`,
        "Note: Timestamps (~mm:ss) and customer emotion attributions are approximate read-time alignments.",
        "",
      ];
      const body = allTurns.map(formatExportLine);
      const blob = new Blob([[...header, ...body].join("\n")], {
        type: "text/plain;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${session.id}-transcript.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Delay revocation slightly so browsers like Safari/Firefox finish starting the download.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      if (mountedRef.current) {
        setExportError(errorMessage(err, "Failed to export transcript"));
      }
    } finally {
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const hasFilters = speaker !== "" || debouncedQuery !== "";
  const clearFilters = () => {
    setSpeaker("");
    setSearchInput("");
    setDebouncedQuery("");
  };

  const renderEmptyState = () => {
    if (hasFilters) {
      return (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm text-slate-600">
            No transcript turns match your current speaker or search filters.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            Clear filters
          </button>
        </div>
      );
    }
    if (session.source === "cli") {
      return (
        <div className="py-10 text-center text-sm text-slate-500">
          CLI sessions analyse offline audio files for emotion metadata only and do not include call transcripts.
        </div>
      );
    }
    if (session.status === "active") {
      return (
        <div className="py-10 text-center text-sm text-slate-500 max-w-xl mx-auto">
          No transcript turns synced yet. If on-device transcription and opt-in transcript sync are enabled in the
          Chrome extension, turns will appear here as utterances complete.
        </div>
      );
    }
    return (
      <div className="py-10 text-center text-sm text-slate-500 max-w-xl mx-auto">
        No transcript was synced for this completed call. Transcript sync is opt-in and may have been disabled or
        unavailable during this session.
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Call Transcript ({hasFilters ? `${total} matching` : session.transcript_count || total})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
            {(
              [
                { value: "", label: "All" },
                { value: "customer", label: "Customer" },
                { value: "agent", label: "Agent" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setSpeaker(opt.value)}
                aria-pressed={speaker === opt.value}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  speaker === opt.value
                    ? "bg-white text-indigo-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setDebouncedQuery(searchInput.trim());
                }
              }}
              placeholder="Search transcript..."
              aria-label="Search transcript"
              className="rounded-lg border border-slate-300 bg-white pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                }}
                aria-label="Clear transcript search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleExportTxt()}
            disabled={loading || exporting || total === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? "Exporting..." : "Export .txt"}
          </button>
        </div>
      </div>

      <div className="p-5 space-y-4">
        {error && <ErrorBanner>{error}</ErrorBanner>}
        {exportError && <ErrorBanner>{exportError}</ErrorBanner>}

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">Loading transcript...</div>
        ) : turns.length === 0 && !error ? (
          renderEmptyState()
        ) : (
          <>
            <div className="space-y-3">
              {turns.map((t) => {
                const isCustomer = t.speaker === "customer";
                return (
                  <div
                    key={t.id}
                    className={`flex ${isCustomer ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-2xl rounded-2xl border px-4 py-3 space-y-1.5 ${
                        isCustomer
                          ? "rounded-tl-sm border-slate-200 bg-slate-50"
                          : "rounded-tr-sm border-indigo-200 bg-indigo-50/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            isCustomer ? "text-slate-700" : "text-indigo-800"
                          }`}
                        >
                          {isCustomer ? "Customer · Tab audio" : "Agent · Microphone"}
                        </span>
                        <span
                          className={`font-mono text-[11px] ${
                            isCustomer ? "text-slate-500" : "text-indigo-600/80"
                          }`}
                        >
                          {t.locale}
                        </span>
                        <span
                          className={`font-mono ${
                            isCustomer ? "text-slate-500" : "text-indigo-600/80"
                          }`}
                          title="Approximate capture-relative timestamp"
                        >
                          ~{formatDuration(t.start_ms / 1000)}
                        </span>
                        {!t.is_final && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            Provisional
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-slate-900 whitespace-pre-wrap break-words">
                        {t.text}
                      </p>

                      {isCustomer && (
                        <div className="pt-0.5">
                          {t.emotion_state === "emotion" && t.emotion ? (
                            <span
                              className="inline-flex items-center gap-1.5 text-xs text-slate-500"
                              title="Approximate emotion aligned at read time from overlapping customer speech windows"
                            >
                              <span className="font-semibold">~</span>
                              <EmotionBadge emotion={t.emotion} />
                              <span className="text-[11px]">
                                approx.
                                {t.emotion_confidence !== null
                                  ? ` (${formatPercent(t.emotion_confidence)})`
                                  : ""}
                              </span>
                            </span>
                          ) : t.emotion_state === "uncertain" ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800"
                                title="Model abstained on overlapping speech windows"
                              >
                                Uncertain
                              </span>
                              {t.emotion_confidence !== null && (
                                <span className="text-[11px] text-slate-500">
                                  ({formatPercent(t.emotion_confidence)})
                                </span>
                              )}
                            </span>
                          ) : t.emotion_note === "non_ser_locale" ? (
                            <span className="text-xs italic text-slate-500">
                              Locale unsupported for SER
                            </span>
                          ) : t.emotion_note === "no_speech_window" ? (
                            <span
                              className="text-xs text-slate-400"
                              title="No analysed speech window overlaps this turn (the model was busy, or the speech gate skipped it)"
                            >
                              No emotion reading
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {turns.length < total && (
              <div className="pt-2 text-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleLoadMore()}
                  disabled={loadingMore}
                  className="text-sm font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                >
                  {loadingMore
                    ? "Loading..."
                    : `Load more (${turns.length} of ${total} shown)`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
