import {
  Activity,
  AlertTriangle,
  Bell,
  LayoutDashboard,
  LogOut,
  PhoneCall,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { AlertAckButton } from "./AlertAckButton";
import { useAlerts } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import { MAX_PAGE_SIZE } from "../lib/api";
import { formatDuration, formatPercent } from "../lib/format";

export function Layout() {
  const { user, isSupervisor, logout } = useAuth();
  const navigate = useNavigate();
  const { unacknowledgedAlerts, latestToast, wsStatus, dismissToast } = useAlerts();
  // The list holds at most one page of open alerts, so a full page means there may be more.
  const alertCount = unacknowledgedAlerts.length >= MAX_PAGE_SIZE ? `${MAX_PAGE_SIZE}+` : `${unacknowledgedAlerts.length}`;

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? "bg-indigo-50 text-indigo-700"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      {/* Sidebar: above the page on a narrow screen (a phone, or a laptop zoomed in to 300-400%). */}
      <aside className="w-full border-b border-slate-200 bg-white flex flex-col md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r">
        <div className="p-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-900">MTKD4SER</div>
              <div className="text-xs text-slate-500">Enterprise QA Platform</div>
            </div>
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Edge AI · Audio Stays On-Device
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          <NavLink to="/overview" className={navLinkClass}>
            <span className="flex items-center gap-2.5">
              <LayoutDashboard className="h-4 w-4" />
              Overview Analytics
            </span>
          </NavLink>

          <NavLink to="/sessions" className={navLinkClass}>
            <span className="flex items-center gap-2.5">
              <PhoneCall className="h-4 w-4" />
              Call Sessions
            </span>
          </NavLink>

          <NavLink to="/alerts" className={navLinkClass}>
            <span className="flex items-center gap-2.5">
              <Bell className="h-4 w-4" />
              Escalation Alerts
            </span>
            {unacknowledgedAlerts.length > 0 && (
              // Red only for supervisors, who act on alerts; for an agent they are waiting on QA.
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${isSupervisor ? "bg-red-600 text-white" : "bg-slate-200 text-slate-700"}`}
                aria-label={`${alertCount} unacknowledged alerts`}
              >
                {alertCount}
              </span>
            )}
          </NavLink>

          {user?.role === "admin" && (
            <NavLink to="/admin" className={navLinkClass}>
              <span className="flex items-center gap-2.5">
                <Sliders className="h-4 w-4" />
                Admin & Rules
              </span>
            </NavLink>
          )}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {isSupervisor && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span
                className={`h-2 w-2 rounded-full ${wsStatus === "connected" ? "bg-emerald-500" : "bg-amber-400"}`}
              />
              {wsStatus === "connected"
                ? "Live alerts connected"
                : wsStatus === "connecting"
                  ? "Connecting to live alerts..."
                  : "Live alerts reconnecting..."}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900">{user?.full_name}</div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className="uppercase font-semibold text-indigo-600">{user?.role}</span>
                <span className="truncate">· {user?.email}</span>
              </div>
              <Link to="/account" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                Change password
              </Link>
            </div>
            <button
              type="button"
              onClick={() => {
                const extensionNote = user?.role === "agent"
                  ? " This also signs out the Chrome extension; a call it is syncing pauses until you log in there again."
                  : "";
                if (!window.confirm(`Sign out everywhere?${extensionNote}`)) return;
                // Go to /login first: otherwise the next person to sign in here returns to this page.
                navigate("/login", { replace: true });
                logout();
              }}
              title="Sign out everywhere, including the Chrome extension"
              aria-label="Sign out everywhere, including the Chrome extension"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {latestToast && (
          <div role="alert" className="sticky top-0 z-10 bg-red-600 text-white px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shadow-sm">
            <div className="flex items-center gap-3 text-sm">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <div>
                <span className="font-semibold">Escalation Alert:</span>{" "}
                <span className="capitalize">{latestToast.emotion}</span> detected at{" "}
                {formatPercent(latestToast.confidence)} confidence in{" "}
                {/* In a new tab: the alert may arrive in the middle of a QA review, whose notes would be lost. */}
                <Link
                  to={`/sessions/${latestToast.session_id}`}
                  target="_blank"
                  title="Opens in a new tab"
                  className="underline font-medium hover:text-red-100 [overflow-wrap:anywhere]"
                >
                  {latestToast.session_title || latestToast.session_id}
                </Link>{" "}
                ({latestToast.agent_name || "Agent"}, window {formatDuration(latestToast.window_start_s)}–
                {formatDuration(latestToast.window_end_s)})
              </div>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <AlertAckButton key={latestToast.id} alert={latestToast} variant="onRed" />
              <button
                type="button"
                onClick={dismissToast}
                aria-label="Dismiss alert"
                className="rounded-md p-1 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
