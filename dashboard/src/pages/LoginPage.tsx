import { useState, type FormEvent } from "react";
import { useLocation, useNavigate, type Location } from "react-router-dom";
import { Activity, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/format";
import { usePageTitle } from "../lib/usePageTitle";

// Accounts created by the backend's SEED_DEMO_DATA=true. Shown only in `npm run dev` builds, so a
// production build never advertises well-known passwords.
const DEMO_ACCOUNTS = !import.meta.env.DEV ? [] : [
  { label: "Admin", email: "admin@mtkd4ser.com", pw: "admin123", badge: "Full Access" },
  { label: "QA Supervisor", email: "qa@mtkd4ser.com", pw: "qa123456", badge: "Review & Alerts" },
  { label: "Agent (EN/FR)", email: "agent@mtkd4ser.com", pw: "agent123", badge: "Own Calls" },
  { label: "Agent (FR)", email: "agent2@mtkd4ser.com", pw: "agent123", badge: "Own Calls" },
];

export function LoginPage() {
  usePageTitle("Sign in");
  const { login, signOutReason } = useAuth();
  const navigate = useNavigate();
  // The page that sent us here (ProtectedRoute), to return to after signing in.
  const from = (useLocation().state as { from?: Location } | null)?.from;
  // Only a path inside this app ("//host" or "/\host" would leave it).
  const fromPath = from ? `${from.pathname}${from.search}` : "";
  const returnTo = /^\/(?![/\\])/.test(fromPath) ? fromPath : "/overview";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const signIn = async (signInEmail: string, signInPassword: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(signInEmail, signInPassword);
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Sign-in failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void signIn(email, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">MTKD4SER QA Dashboard</h1>
            <p className="text-xs text-slate-500">Multilingual Edge Speech Emotion Analytics</p>
          </div>
        </div>

        <div className="mb-6 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Audio stays on-device for local inference; emotion metadata and optional opt-in transcripts sync to PostgreSQL.
        </div>

        {signOutReason && !error && (
          <div role="status" className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-800">
            {signOutReason}
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">
              Email
            </label>
            <input
              id="login-email"
              autoComplete="username"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1">
              Password
            </label>
            <input
              id="login-password"
              autoComplete="current-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        {DEMO_ACCOUNTS.length > 0 && (
        <div className="mt-6 pt-5 border-t border-slate-200">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2.5">
            Demo Accounts (backend started with SEED_DEMO_DATA=true)
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                disabled={submitting}
                onClick={() => {
                  setEmail(acc.email);
                  setPassword(acc.pw);
                  void signIn(acc.email, acc.pw);
                }}
                className="text-left rounded-lg border border-slate-200 p-2.5 hover:border-indigo-300 hover:bg-indigo-50/50 transition-colors"
              >
                <div className="text-xs font-semibold text-slate-900">{acc.label}</div>
                <div className="text-[11px] text-slate-500">{acc.badge}</div>
              </button>
            ))}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
