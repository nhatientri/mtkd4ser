import { useEffect, useState, type FormEvent } from "react";
import { ROLES, type UserCreate, type UserOut, type UserRole } from "../types/api";

interface UserManagementSectionProps {
  users: UserOut[];
  currentUserId: string;
  saving: boolean;
  onCreateUser: (payload: UserCreate) => Promise<boolean>;
  onRoleChange: (target: UserOut, newRole: UserRole) => void;
  onToggleActive: (target: UserOut) => void;
  onResetPassword: (target: UserOut, newPassword: string) => Promise<boolean>;
}

/** Admin section for creating RBAC users, toggling status/role, and resetting passwords. */
export function UserManagementSection({
  users,
  currentUserId,
  saving,
  onCreateUser,
  onRoleChange,
  onToggleActive,
  onResetPassword,
}: UserManagementSectionProps) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("agent");

  // The "Reset password" form under the user table: whose password, and the two typed copies.
  const [resetTarget, setResetTarget] = useState<UserOut | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [mismatch, setMismatch] = useState(false);

  // Bring the reset form (under the user table) into view, with the cursor in its first field.
  useEffect(() => {
    if (resetTarget) document.getElementById("reset-password")?.focus();
  }, [resetTarget]);

  const openResetForm = (target: UserOut | null) => {
    setResetTarget(target);
    setResetPassword("");
    setResetConfirm("");
    setMismatch(false);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await onCreateUser({ email, full_name: fullName, password, role });
    if (ok) {
      setEmail("");
      setFullName("");
      setPassword("");
      setRole("agent"); // the next account must not become an admin by leftover choice
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const target = resetTarget;
    if (!target) return;
    setMismatch(resetPassword !== resetConfirm);
    if (resetPassword !== resetConfirm) return;
    const ok = await onResetPassword(target, resetPassword);
    if (ok) openResetForm(null);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
      <h2 className="text-base font-semibold text-slate-900">User Management (RBAC)</h2>

      <form
        onSubmit={(e) => void handleCreateSubmit(e)}
        className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end rounded-lg bg-slate-50 border border-slate-200 p-4"
      >
        <div>
          <label htmlFor="new-user-name" className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
          <input
            disabled={saving}
            id="new-user-name"
            type="text"
            required
            maxLength={255}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="new-user-email" className="block text-xs font-semibold text-slate-600 mb-1">Email</label>
          <input
            disabled={saving}
            id="new-user-email"
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="new-user-password" className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
          <input
            disabled={saving}
            id="new-user-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="Min. 8 chars"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="new-user-role" className="block text-xs font-semibold text-slate-600 mb-1">Role</label>
          <select
            disabled={saving}
            id="new-user-role"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          Create User
        </button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3 font-medium text-slate-900">{u.full_name}</td>
                <td className="px-4 py-3 text-slate-600">{u.email}</td>
                <td className="px-4 py-3">
                  <select
                    value={u.role}
                    aria-label={`Role for ${u.email}`}
                    disabled={saving || u.id === currentUserId}
                    title={u.id === currentUserId ? "You cannot change your own role" : undefined}
                    onChange={(e) => onRoleChange(u, e.target.value as UserRole)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium uppercase"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      u.is_active
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {u.is_active ? "Active" : "Disabled"}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    disabled={saving || u.id === currentUserId}
                    title={u.id === currentUserId ? "You cannot disable your own account" : undefined}
                    aria-label={`${u.is_active ? "Disable" : "Enable"} ${u.email}`}
                    onClick={() => onToggleActive(u)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
                  >
                    {u.is_active ? "Disable" : "Enable"}
                  </button>
                  <button
                    aria-label={`Reset the password of ${u.email}`}
                    type="button"
                    disabled={saving || u.id === currentUserId}
                    title={u.id === currentUserId ? "Change your own password from the sidebar" : undefined}
                    onClick={() => openResetForm(u)}
                    className="ml-3 text-xs font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-40"
                  >
                    Reset password
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {resetTarget && (
        <form onSubmit={(e) => void handleResetSubmit(e)} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
          <p className="text-sm text-slate-700 sm:col-span-3">
            New password for <strong>{resetTarget.email}</strong>. They are signed out everywhere.
          </p>
          <div>
            <label htmlFor="reset-password" className="block text-xs font-semibold text-slate-600 mb-1">New password</label>
            <input
              disabled={saving}
              id="reset-password"
              type="password"
              required
              minLength={8}
              maxLength={256}
              autoComplete="new-password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="reset-confirm" className="block text-xs font-semibold text-slate-600 mb-1">Repeat it</label>
            <input
              disabled={saving}
              id="reset-confirm"
              type="password"
              required
              minLength={8}
              maxLength={256}
              autoComplete="new-password"
              value={resetConfirm}
              onChange={(e) => setResetConfirm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Reset password"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => openResetForm(null)}
              className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
          {mismatch && (
            <p role="alert" className="text-sm text-red-700 sm:col-span-3">
              The two passwords do not match.
            </p>
          )}
        </form>
      )}
    </section>
  );
}
