import { useEffect, useState } from "react";
import { AlertCircle, Download, Flag, PhoneCall, Radio, Star } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EMOTION_STYLE } from "../components/EmotionBadge";
import { useAuth } from "../context/AuthContext";
import { downloadCsvReport, getAnalyticsOverview } from "../lib/api";
import { EMOTIONS, type AnalyticsOverviewOut } from "../types/api";
import { useLatestRequest } from "../lib/useLatestRequest";
import { errorMessage, formatPercent, toPercentNumber } from "../lib/format";
import { ErrorBanner } from "../components/ErrorBanner";
import { legendText } from "../components/legendText";
import { usePageTitle } from "../lib/usePageTitle";

const LANG_COLORS: Record<string, string> = {
  en: "#4f46e5",
  fr: "#0891b2",
  unknown: "#94a3b8",
};

export function OverviewPage() {
  usePageTitle("Overview");
  const { isSupervisor } = useAuth();
  const [data, setData] = useState<AnalyticsOverviewOut | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  // Separate from `error`, so a failed export does not hide the analytics.
  const [exportError, setExportError] = useState<string | null>(null);

  const beginRequest = useLatestRequest();

  // A quiet refresh keeps the figures on screen (the first load shows "Loading" instead).
  const [refreshing, setRefreshing] = useState(false);
  const load = async (quiet = false) => {
    const isLatest = beginRequest();
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await getAnalyticsOverview();
      if (isLatest()) {
        setData(res);
        setLoadedAt(new Date());
      }
    } catch (err) {
      if (isLatest()) setError(errorMessage(err, "Failed to load analytics"));
    } finally {
      if (isLatest()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await downloadCsvReport();
    } catch (err) {
      setExportError(errorMessage(err, "CSV export failed"));
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <div className="text-sm text-slate-500">Loading overview analytics...</div>;
  }
  if (!data) {
    return (
      <ErrorBanner onRetry={() => void load()}>
        {error || "Failed to load analytics"}
      </ErrorBanner>
    );
  }

  const emotionData = EMOTIONS.map((emo) => ({
    emotion: emo,
    share: toPercentNumber(data.emotion_distribution[emo] ?? 0, 1),
    color: EMOTION_STYLE[emo].hex,
  }));

  const languageData = Object.entries(data.by_language).map(([lang, count]) => ({
    name: `${lang.toUpperCase()} (${count})`, // the count is readable without hovering
    key: lang,
    value: count,
  }));

  const trendData = data.daily_trend.map((pt) => ({
    date: pt.date,
    angerPct: pt.avg_anger_share !== null ? toPercentNumber(pt.avg_anger_share, 1) : null,
    happinessPct: pt.avg_happiness_share !== null ? toPercentNumber(pt.avg_happiness_share, 1) : null,
  }));

  const kpis = [
    { label: "Total Sessions", value: data.total_sessions, icon: PhoneCall, tone: "text-indigo-600 bg-indigo-50" },
    { label: "Active Calls", value: data.active_sessions, icon: Radio, tone: "text-emerald-600 bg-emerald-50" },
    { label: "Flagged Calls", value: data.flagged_sessions, icon: Flag, tone: "text-amber-600 bg-amber-50" },
    {
      label: "Open Alerts",
      value: data.unacknowledged_alerts,
      icon: AlertCircle,
      tone: "text-red-600 bg-red-50",
    },
    {
      label: "Avg QA Score",
      value: data.avg_qa_score !== null ? `${data.avg_qa_score}/5` : "—",
      icon: Star,
      tone: "text-violet-600 bg-violet-50",
    },
  ];

  return (
    <div className="space-y-6">
      {error && ( // a failed refresh: the figures below are from the last successful load
        <ErrorBanner>Refresh failed: {error}</ErrorBanner>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">Overview Analytics</h1>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="rounded-lg border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            {/* The figures are not live, unlike the alert badge in the sidebar. */}
            {loadedAt && <span className="text-xs text-slate-500">Updated {loadedAt.toLocaleTimeString()}</span>}
          </div>
          <p className="text-sm text-slate-500">
            {isSupervisor
              ? "Aggregated multilingual SER metrics across Chrome Extension & CLI sessions."
              : "Metrics for your own calls only."}
          </p>
        </div>
        {isSupervisor && (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exporting ? "Exporting..." : "Export QA CSV"}
            </button>
            {exportError && (
              <span role="alert" className="text-xs text-red-700">
                {exportError}
              </span>
            )}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{kpi.label}</span>
                <span className={`rounded-lg p-2 ${kpi.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">{kpi.value}</div>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Average Emotion Share per Call (%)
          </h2>
          <div className="h-64">
            {emotionData.every((e) => e.share === 0) ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                {data.total_sessions === 0 ? "No sessions yet" : "No analysed speech yet"}
              </div>
            ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={emotionData} accessibilityLayer>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="emotion" tick={{ fontSize: 12 }} />
                <YAxis unit="%" tick={{ fontSize: 12 }} />
                <Tooltip formatter={(val: number) => [`${val}%`, "Share"]} />
                <Bar dataKey="share" radius={[6, 6, 0, 0]}>
                  {emotionData.map((entry) => (
                    <Cell key={entry.emotion} fill={entry.color} />
                  ))}
                  <LabelList dataKey="share" position="top" formatter={(val: number) => `${val}%`} fontSize={12} fill="#334155" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Sessions by Language</h2>
          <div className="h-64">
            {languageData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No sessions yet
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={languageData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {languageData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={LANG_COLORS[entry.key] || "#64748b"}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend formatter={legendText} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Daily Trend */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-4">
          Daily Emotion Trend (Anger vs. Happiness %, days in {data.report_timezone})
        </h2>
        <div className="h-64">
          {trendData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              No trend data yet
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} accessibilityLayer>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis unit="%" tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend formatter={legendText} />
                <Line
                  type="monotone"
                  dataKey="angerPct"
                  name="Avg Anger %"
                  stroke={EMOTION_STYLE.anger.hex}
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="happinessPct"
                  name="Avg Happiness %"
                  stroke={EMOTION_STYLE.happiness.hex}
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Agent Performance Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            {isSupervisor ? "Agent Performance Summary" : "Your Performance Summary"}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Agent</th>
                <th className="px-5 py-3">Sessions</th>
                <th className="px-5 py-3">Flagged</th>
                <th className="px-5 py-3">Avg Anger Share</th>
                <th className="px-5 py-3">Avg QA Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.agent_stats.map((a) => (
                <tr key={a.agent_id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-900">{a.agent_name}</td>
                  <td className="px-5 py-3">{a.sessions}</td>
                  <td className="px-5 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        a.flagged > 0 ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {a.flagged}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    {formatPercent(a.avg_anger_share, 1)}
                  </td>
                  <td className="px-5 py-3">
                    {a.avg_qa_score !== null ? `${a.avg_qa_score} / 5` : "Pending"}
                  </td>
                </tr>
              ))}
              {data.agent_stats.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-slate-500">
                    No agent activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
