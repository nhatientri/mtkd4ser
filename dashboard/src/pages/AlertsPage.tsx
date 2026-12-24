import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { AlertAckButton } from "../components/AlertAckButton";
import { EmotionBadge } from "../components/EmotionBadge";
import { useAlerts } from "../context/AlertContext";
import { MAX_PAGE_SIZE, PAGE_SIZE, appendNew, listAlerts } from "../lib/api";
import { useLatestRequest } from "../lib/useLatestRequest";
import type { AlertOut } from "../types/api";
import { errorMessage, formatDuration, formatPercent } from "../lib/format";
import { ErrorBanner } from "../components/ErrorBanner";
import { usePageTitle } from "../lib/usePageTitle";

export function AlertsPage() {
  usePageTitle("Escalation Alerts");
  const { unacknowledgedAlerts } = useAlerts();
  const [showAll, setShowAll] = useState(false);
  const [alerts, setAlerts] = useState<AlertOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false); // the last page was full: there may be older alerts
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null); // shown next to its button
  // The filter on screen now: an acknowledgement that finishes after a filter change must reload this one.
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;
  const beginRequest = useLatestRequest();
  const shownFilter = useRef<boolean | null>(null); // `showAll` of the rows on screen; null: none loaded

  // `quiet` reloads (after an acknowledgement or a live alert) keep the list on screen, with as
  // many rows as are shown now. `more` adds the next page below them.
  const load = async ({ quiet = false, more = false } = {}) => {
    const isLatest = beginRequest();
    if (more) setLoadingMore(true);
    else if (!quiet) setLoading(true);
    if (!quiet) setError(null);
    setMoreError(null);
    const limit = quiet ? Math.min(MAX_PAGE_SIZE, Math.max(PAGE_SIZE, alerts.length)) : PAGE_SIZE;
    try {
      const page = await listAlerts({
        acknowledged: showAllRef.current ? undefined : false, limit, offset: more ? alerts.length : 0,
      });
      if (isLatest()) {
        setAlerts((shown) => (more ? appendNew(shown, page) : page));
        setHasMore(page.length === limit);
        shownFilter.current = showAllRef.current;
        setError(null); // a quiet reload does not clear it up front
      }
    } catch (err) {
      if (isLatest()) {
        const message = errorMessage(err, "Failed to load alerts");
        if (more) setMoreError(message);
        else setError(message);
        if (!quiet && !more && shownFilter.current !== showAllRef.current) {
          setAlerts([]); // they may belong to the other filter
          setHasMore(false);
          shownFilter.current = null;
        }
      }
    } finally {
      if (isLatest()) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  // Reload when the filter changes, and quietly (list kept on screen) when an acknowledgement or a
  // live alert changes the shared unacknowledged list.
  // Keyed on the ids, not the count: one alert acknowledged and another raised keeps the count.
  const openAlertIds = unacknowledgedAlerts.map((a) => a.id).join(",");
  useEffect(() => {
    void load({ quiet: shownFilter.current === showAll });
  }, [showAll, openAlertIds]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Escalation Alerts</h1>
          <p className="text-sm text-slate-500">
            Real-time alerts triggered when consecutive speech windows cross emotion thresholds.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setShowAll(false)}
              aria-pressed={!showAll}
              className={`rounded-md px-3 py-1.5 ${
                !showAll ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Unacknowledged
            </button>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              aria-pressed={showAll}
              className={`rounded-md px-3 py-1.5 ${
                showAll ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Alerts
            </button>
          </div>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <ErrorBanner>
          {error}
        </ErrorBanner>
      )}

      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading alerts...
          </div>
        ) : alerts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {error ? "Alerts could not be loaded." : "No alerts to display."}
          </div>
        ) : (
          alerts.map((al) => (
            <div
              key={al.id}
              className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <EmotionBadge emotion={al.emotion} />
                  <span className="text-sm font-semibold text-slate-900">
                    {formatPercent(al.confidence)} confidence
                  </span>
                  <span className="text-xs text-slate-500">
                    Window {formatDuration(al.window_start_s)} – {formatDuration(al.window_end_s)}
                  </span>
                </div>
                <div className="text-sm text-slate-600">
                  Session:{" "}
                  <Link
                    to={`/sessions/${al.session_id}`}
                    className="font-medium text-indigo-600 hover:underline [overflow-wrap:anywhere]"
                  >
                    {al.session_title || al.session_id}
                  </Link>{" "}
                  · Agent: <span className="font-medium">{al.agent_name || al.agent_id}</span>
                </div>
                <div className="text-xs text-slate-500">
                  {new Date(al.created_at).toLocaleString()}
                </div>
              </div>

              <AlertAckButton alert={al} onAcked={() => load({ quiet: true })} />
            </div>
          ))
        )}
        {moreError && <p role="alert" className="text-sm text-red-700">{moreError}</p>}
        {hasMore && !loading && (
          <button
            type="button"
            onClick={() => void load({ more: true })}
            disabled={loadingMore}
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-indigo-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {loadingMore ? "Loading..." : `Load ${PAGE_SIZE} older alerts`}
          </button>
        )}
      </div>
    </div>
  );
}
