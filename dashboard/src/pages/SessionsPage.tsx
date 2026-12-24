import { useEffect, useRef, useState } from "react";
import { Flag, RefreshCw } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { EmotionBadge } from "../components/EmotionBadge";
import { errorMessage, formatDuration, formatPercent, startLabel } from "../lib/format";
import { PAGE_SIZE, appendNew, listSessions } from "../lib/api";
import { useLatestRequest } from "../lib/useLatestRequest";
import { EMOTIONS, LANGUAGE_LABEL, SOURCE_LABEL, STATUS_LABEL, type SessionSummaryOut } from "../types/api";
import { ErrorBanner } from "../components/ErrorBanner";
import { usePageTitle } from "../lib/usePageTitle";

export function SessionsPage() {
  usePageTitle("Call Sessions");
  const [sessions, setSessions] = useState<SessionSummaryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false); // the last page was full: there may be older sessions
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null); // shown next to its button

  // The filters live in the URL (?language=fr&flagged=1), so Back from a session restores them.
  const [params, setParams] = useSearchParams();
  const language = params.get("language") ?? "";
  const emotion = params.get("emotion") ?? "";
  const source = params.get("source") ?? "";
  const flaggedOnly = params.get("flagged") === "1";
  const setFilter = (key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  };
  // Sent along to a session, for its "Back to Call Sessions" link.
  const backTo = { backTo: `/sessions?${params.toString()}` };
  const beginRequest = useLatestRequest();
  const filters = params.toString();
  const shownFilters = useRef<string | null>(null); // `filters` of the rows on screen; null: none loaded

  // `more`: fetch the next page and add it below the rows already shown.
  const load = async (more = false) => {
    const isLatest = beginRequest();
    if (more) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    setMoreError(null);
    try {
      const page = await listSessions({
        language, emotion, source, flagged: flaggedOnly || undefined, offset: more ? sessions.length : 0,
      });
      if (isLatest()) {
        setSessions((shown) => (more ? appendNew(shown, page) : page));
        setHasMore(page.length === PAGE_SIZE);
        shownFilters.current = filters;
      }
    } catch (err) {
      if (isLatest()) {
        const message = errorMessage(err, "Failed to load sessions");
        if (more) {
          setMoreError(message);
        } else {
          if (shownFilters.current !== filters) {
            setSessions([]); // rows from the previous filters would look like results of the new ones
            setHasMore(false);
            shownFilters.current = null;
          }
          setError(message);
        }
      }
    } finally {
      if (isLatest()) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    void load();
  }, [language, emotion, source, flaggedOnly]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Call Sessions</h1>
          <p className="text-sm text-slate-500">
            Browse Chrome Extension live calls and CLI offline QA analyses.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center gap-4">
        <select
          value={language}
          aria-label="Filter by language"
          onChange={(e) => setFilter("language", e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Languages</option>
          {Object.entries(LANGUAGE_LABEL).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={emotion}
          aria-label="Filter by dominant emotion"
          onChange={(e) => setFilter("emotion", e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Dominant Emotions</option>
          {EMOTIONS.map((emo) => (
            <option key={emo} value={emo}>
              {emo[0].toUpperCase() + emo.slice(1)}
            </option>
          ))}
        </select>

        <select
          value={source}
          aria-label="Filter by source"
          onChange={(e) => setFilter("source", e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All Sources</option>
          {Object.entries(SOURCE_LABEL).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={flaggedOnly}
            onChange={(e) => setFilter("flagged", e.target.checked ? "1" : "")}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          Flagged Only
        </label>
      </div>

      {error && (
        <ErrorBanner>
          {error}
        </ErrorBanner>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Session</th>
                <th className="px-5 py-3">Agent</th>
                <th className="px-5 py-3">Lang</th>
                <th className="px-5 py-3">Source</th>
                <th className="px-5 py-3">Duration</th>
                <th className="px-5 py-3">Overall Emotion</th>
                <th className="px-5 py-3">Anger %</th>
                <th className="px-5 py-3">QA Review</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                    Loading sessions...
                  </td>
                </tr>
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                    {error ? "Sessions could not be loaded." : filters ? "No sessions match the selected filters." : "No calls yet."}
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2 font-medium text-slate-900">
                        {s.flagged && <Flag role="img" aria-label="Flagged" className="h-3.5 w-3.5 text-red-600 shrink-0" />}
                        <Link to={`/sessions/${s.id}`} state={backTo} className="hover:text-indigo-600">
                          {s.title}
                        </Link>
                      </div>
                      <div className="text-xs text-slate-500">
                        {startLabel(s)} {new Date(s.started_at).toLocaleString()} · {STATUS_LABEL[s.status]}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{s.agent_name || s.agent_id}</td>
                    <td className="px-5 py-3 uppercase font-semibold text-xs text-slate-600">
                      {s.language}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">{SOURCE_LABEL[s.source]}</td>
                    <td className="px-5 py-3 text-slate-700">{formatDuration(s.duration_s)}</td>
                    <td className="px-5 py-3">
                      <EmotionBadge emotion={s.overall_emotion} />
                    </td>
                    <td className="px-5 py-3 font-medium">
                      {formatPercent(s.overall_emotion && s.anger_share)}
                    </td>
                    <td className="px-5 py-3">
                      {s.latest_review_score !== null ? (
                        <span className="text-xs font-medium text-slate-700">
                          {s.latest_review_score}/5 ({s.latest_review_status})
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">Unreviewed</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        to={`/sessions/${s.id}`}
                        state={backTo}
                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                      >
                        Inspect →
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {hasMore && !loading && (
          <div className="border-t border-slate-200 px-5 py-3 text-center">
            {moreError && <p role="alert" className="mb-1 text-sm text-red-700">{moreError}</p>}
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loadingMore}
              className="text-sm font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : `Load ${PAGE_SIZE} older sessions`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
