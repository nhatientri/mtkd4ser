import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Flag, RefreshCw } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertAckButton } from "../components/AlertAckButton";
import { EMOTION_STYLE, EmotionBadge } from "../components/EmotionBadge";
import { ErrorBanner } from "../components/ErrorBanner";
import { legendText } from "../components/legendText";
import { SessionEventsTable } from "../components/SessionEventsTable";
import { SessionQAPanel } from "../components/SessionQAPanel";
import { TranscriptPanel } from "../components/TranscriptPanel";
import { getSession } from "../lib/api";
import { errorMessage, formatDuration, formatPercent, startLabel, toPercentNumber } from "../lib/format";
import { useLatestRequest } from "../lib/useLatestRequest";
import { EMOTIONS, SOURCE_LABEL, STATUS_LABEL, type EmotionLabel, type SessionDetailOut } from "../types/api";
import { usePageTitle } from "../lib/usePageTitle";

// The same gap that ends an alert run on the server (MAX_RUN_GAP_S in backend/app/analysis.py).
const MAX_RUN_GAP_S = 6;

// Percentages at one time; an emotion left out is a gap in its line.
type ChartPoint = { time: number } & Partial<Record<EmotionLabel, number>>;

export function SessionDetailPage() {
  const { id } = useParams<{ id: string }>();
  // The Sessions list with the filters it had, when we came from it (see SessionsPage).
  const sentBack = (useLocation().state as { backTo?: string } | null)?.backTo;
  const backTo = sentBack?.startsWith("/sessions?") ? sentBack : "/sessions";

  const [session, setSession] = useState<SessionDetailOut | null>(null);
  usePageTitle("Call");  // not its title, which may name a customer: the browser history outlives sign-out
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [pollFailed, setPollFailed] = useState(false);  // a quiet reload failed: the page may be stale

  const beginRequest = useLatestRequest();
  // The session on screen now: a reload started by an older render (after a submit that finished
  // once the user had moved to another session) must load this one, not the old one.
  const idRef = useRef(id);
  idRef.current = id;

  // `quiet` reloads (after an action, or polling a live call) keep the current page on screen,
  // and a failed one keeps the last good data instead of replacing the page with an error.
  const load = async (quiet = false) => {
    const currentId = idRef.current;
    if (!currentId) return;
    const isLatest = beginRequest();
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await getSession(currentId);
      if (isLatest()) {
        setSession(res);
        setPollFailed(false);
      }
    } catch (err) {
      if (isLatest() && quiet) setPollFailed(true);
      if (isLatest() && !quiet) setError(errorMessage(err, "Failed to load session"));
    } finally {
      if (isLatest()) setLoading(false);
    }
  };

  useEffect(() => {
    setSession(null);
    setPollFailed(false);
    void load();
  }, [id]);

  // While the call is live, refresh quietly so new windows and alerts appear and the review form
  // unlocks once the call ends.
  const isActive = session?.status === "active";
  useEffect(() => {
    if (!isActive) return;
    let pending = false; // a slow answer is waited for: a newer request would discard it every time
    const timer = window.setInterval(() => {
      if (pending) return;
      pending = true;
      void load(true).finally(() => {
        pending = false;
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isActive, id]);

  if (loading) {
    return <div className="text-sm text-slate-500">Loading session timeline...</div>;
  }
  if (error || !session) {
    return (
      <div className="space-y-4">
        <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm text-indigo-600">
          <ArrowLeft className="h-4 w-4" /> Back to Sessions
        </Link>
        <ErrorBanner onRetry={() => void load()}>
          {error || "Session not found"}
        </ErrorBanner>
      </div>
    );
  }

  // Every analysed window at its real time. No-speech windows give null values, which the lines leave
  // as gaps, so silence shows instead of joining two bursts into one. Skipped windows are left out:
  // the model gave no result for them, which says nothing about silence. The command line sends no
  // windows for silence at all, so a long hole between windows gets an empty point.
  const chartData: ChartPoint[] = [];
  let coveredTo = 0;
  for (const ev of session.events) {
    if (ev.start_s - coveredTo > MAX_RUN_GAP_S) chartData.push({ time: ev.start_s });
    coveredTo = Math.max(coveredTo, ev.end_s);
    if (ev.state === "skipped") continue;
    const point: ChartPoint = { time: ev.end_s };
    for (const emo of EMOTIONS) {
      const p = ev[`prob_${emo}`];
      if (p !== null) point[emo] = toPercentNumber(p, 1);
    }
    chartData.push(point);
  }
  // A window between two gaps has no line to either side, so it only shows if it gets a dot.
  // (Recharts hides dots while a line animates, which a live call's polling would restart every 5 s,
  // so the lines are not animated.)
  const hasProbs = (i: number) => chartData[i]?.anger !== undefined;
  const isolatedDot = (color: string) => ({ cx, cy, index }: { cx?: number; cy?: number; index: number }) =>
    hasProbs(index) && !hasProbs(index - 1) && !hasProbs(index + 1)
      ? <circle key={index} cx={cx} cy={cy} r={3} fill={color} />
      : <g key={index} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to={backTo}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-800 mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Call Sessions
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900 [overflow-wrap:anywhere]">{session.title}</h1>
            {session.flagged && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                <Flag className="h-3 w-3" /> Flagged
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Agent: <span className="font-medium text-slate-700">{session.agent_name}</span> · Language:{" "}
            <span className="uppercase font-medium text-slate-700">{session.language}</span> · Source:{" "}
            <span className="font-medium text-slate-700">{SOURCE_LABEL[session.source]}</span> · Duration:{" "}
            <span className="font-medium text-slate-700">{formatDuration(session.duration_s)}</span>
          </p>
          <p className="text-sm text-slate-500 mt-0.5">
            {startLabel(session)} {new Date(session.started_at).toLocaleString()}
            {session.ended_at && startLabel(session) === "Started" && <> · Ended {new Date(session.ended_at).toLocaleString()}</>} ·{" "}
            <span className="font-medium text-slate-700">{STATUS_LABEL[session.status]}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Overall:</span>
          <EmotionBadge emotion={session.overall_emotion} />
          {/* A live call refreshes itself; a finished one only on request (e.g. another reviewer's review). */}
          <button
            type="button"
            onClick={() => {
              setRefreshes((n) => n + 1);
              setRefreshing(true);
              void load(true).finally(() => setRefreshing(false));
            }}
            disabled={refreshing}
            className="ml-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> {refreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {pollFailed && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {session.status === "active"
            ? "Live updates paused: cannot reach the server. Retrying every 5 seconds; what you see may be out of date."
            : "This page could not be refreshed, so it may be out of date. Press Refresh to try again."}
        </div>
      )}

      {/* Share summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {EMOTIONS.map((emo) => (
          <div key={emo} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500 capitalize">{emo} Share</div>
            <div className={`mt-1 text-xl font-bold ${EMOTION_STYLE[emo].text}`}>
              {formatPercent(session.overall_emotion && session[`${emo}_share`], 1)}
            </div>
          </div>
        ))}
      </div>

      {/* Emotion Timeline Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">
          Emotion Probability Timeline (%)
        </h2>
        <div className="h-72">
          {!chartData.some((point) => point.anger !== undefined) ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              {session.events.length === 0 ? "No emotion events recorded for this session." : "No analysed speech in this session."}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} accessibilityLayer>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" type="number" domain={[0, "dataMax"]} tick={{ fontSize: 12 }}
                  tickFormatter={(s: number) => formatDuration(s)} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                <Tooltip labelFormatter={(s) => formatDuration(Number(s))} />
                <Legend formatter={legendText} />
                {EMOTIONS.map((emo) => (
                  <Line key={emo} type="monotone" dataKey={emo} stroke={EMOTION_STYLE[emo].hex} strokeWidth={2}
                    dot={isolatedDot(EMOTION_STYLE[emo].hex)} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Alerts + QA Review Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Escalation Alerts ({session.alerts.length})
          </h2>
          {session.alerts.length === 0 ? (
            <p className="text-sm text-slate-500">No escalation alerts triggered for this call.</p>
          ) : (
            <div className="space-y-3">
              {session.alerts.map((al) => (
                <div
                  key={al.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                      <EmotionBadge emotion={al.emotion} />
                      <span>{formatPercent(al.confidence)} confidence</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Window {formatDuration(al.window_start_s)} – {formatDuration(al.window_end_s)}
                    </div>
                  </div>
                  <AlertAckButton alert={al} onAcked={() => load(true)} />
                </div>
              ))}
            </div>
          )}
        </div>

        <SessionQAPanel key={session.id} session={session} onReload={() => load(true)} />
      </div>

      <TranscriptPanel key={session.id} session={session} refreshes={refreshes} />

      <SessionEventsTable events={session.events} />
    </div>
  );
}
