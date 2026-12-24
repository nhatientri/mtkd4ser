import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ApiError, changePassword } from "../lib/api";
import { errorMessage } from "../lib/format";
import { usePageTitle } from "../lib/usePageTitle";

/** Change your own password. Afterwards every sign-in of this account ends, so you sign in again. */
export function AccountPage() {
  usePageTitle("Change Password");
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await changePassword(current, next);
      // To the sign-in page first, so signing in again does not come back to this form.
      navigate("/login", { replace: true });
      logout("Password changed. Sign in with your new password.");
    } catch (err) {
      // No answer: the server may have changed it, and then the old password no longer signs in.
      setError(err instanceof ApiError && err.status === 0
        ? "The server did not answer, so the password may have been changed. If you are signed out, try the new password first."
        : errorMessage(err, "Failed to change the password"));
      setSaving(false);
    }
  };

  const field = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500";
  return (
    <div className="max-w-md space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Change Password</h1>
        <p className="text-sm text-slate-500 mt-1">
          {user?.email} · you will be signed out everywhere (dashboard and Chrome extension) and sign in again.
        </p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <label htmlFor="current-password" className="block text-xs font-semibold text-slate-600 mb-1">
            Current password
          </label>
          <input id="current-password" type="password" autoComplete="current-password" required
                 value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="new-password" className="block text-xs font-semibold text-slate-600 mb-1">
            New password (at least 8 characters)
          </label>
          <input id="new-password" type="password" autoComplete="new-password" required minLength={8}
                 value={next} onChange={(e) => setNext(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="confirm-password" className="block text-xs font-semibold text-slate-600 mb-1">
            New password again
          </label>
          <input id="confirm-password" type="password" autoComplete="new-password" required minLength={8}
                 value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Change password"}
        </button>
      </form>
    </div>
  );
}
