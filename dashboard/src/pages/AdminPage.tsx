import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { AlertRulesSection } from "../components/AlertRulesSection";
import { ErrorBanner } from "../components/ErrorBanner";
import { UserManagementSection } from "../components/UserManagementSection";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  createUser,
  listAlertRules,
  listUsers,
  updateAlertRule,
  updateUser,
} from "../lib/api";
import { errorMessage } from "../lib/format";
import { useLatestRequest } from "../lib/useLatestRequest";
import type { AlertRuleOut, AlertRuleUpdate, UserCreate, UserOut, UserRole } from "../types/api";
import { usePageTitle } from "../lib/usePageTitle";

export function AdminPage() {
  usePageTitle("Admin & Rules");
  const { user } = useAuth();
  const [users, setUsers] = useState<UserOut[]>([]);
  const [rules, setRules] = useState<AlertRuleOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Separate from `error` (a failed change): without the data there is nothing to manage.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // True while any change is being saved; disables the buttons so a double click sends one request.
  const [saving, setSaving] = useState(false);

  const beginRequest = useLatestRequest();
  const messagesRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    const isLatest = beginRequest();
    setLoading(true);
    setLoadError(null);
    try {
      const [uRes, rRes] = await Promise.all([listUsers(), listAlertRules()]);
      if (!isLatest()) return;
      setUsers(uRes);
      setRules(rRes);
    } catch (err) {
      if (isLatest()) setLoadError(errorMessage(err, "Failed to load admin data"));
    } finally {
      if (isLatest()) setLoading(false);
    }
  };

  // The outcome banner sits at the top; bring it into view after a change further down the page.
  useEffect(() => {
    if (error || notice) messagesRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [error, notice]);

  useEffect(() => {
    if (user?.role === "admin") {
      void load();
    }
  }, [user?.role]);

  if (user?.role !== "admin") {
    return <Navigate to="/overview" replace />;
  }

  /** Run one admin change: clears old messages, blocks other changes meanwhile, shows the outcome. */
  const runChange = async (action: () => Promise<string>, failure: string): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      return true;
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0
        ? "The server did not answer, so the change may have been saved. Reload the page to check before trying again."
        : errorMessage(err, failure));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const replaceUser = (updated: UserOut) =>
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));

  const handleSaveRule = async (ruleId: string, payload: AlertRuleUpdate) => {
    await runChange(async () => {
      const updated = await updateAlertRule(ruleId, payload);
      setRules((prev) => prev.map((r) => (r.id === ruleId ? updated : r)));
      return `Saved alert rule "${updated.name}".`;
    }, "Failed to save alert rule");
  };

  const handleCreateUser = (payload: UserCreate) =>
    runChange(async () => {
      const created = await createUser(payload);
      setUsers((prev) => [...prev, created]);
      return `Created ${created.email}.`;
    }, "Failed to create user");

  const handleRoleChange = (target: UserOut, newRole: UserRole) => {
    if (!window.confirm(`Change ${target.email} from ${target.role} to ${newRole}? They will be signed out everywhere.`)) {
      return;
    }
    void runChange(async () => {
      const updated = await updateUser(target.id, { role: newRole });
      replaceUser(updated);
      return `Updated role for ${updated.email}.`;
    }, "Failed to update user");
  };

  const handleToggleActive = (target: UserOut) => {
    if (target.is_active && !window.confirm(`Disable ${target.email}? They will be signed out everywhere.`)) {
      return;
    }
    void runChange(async () => {
      const updated = await updateUser(target.id, { is_active: !target.is_active });
      replaceUser(updated);
      return `${updated.is_active ? "Enabled" : "Disabled"} ${updated.email}.`;
    }, "Failed to change user status");
  };

  const handleResetPassword = (target: UserOut, newPassword: string) =>
    runChange(async () => {
      const updated = await updateUser(target.id, { password: newPassword });
      replaceUser(updated);
      return `Password reset for ${updated.email}. `
        + (updated.is_active ? "Give them the new password and ask them to change it."
          : "The account is still disabled: enable it before they sign in.");
    }, "Failed to reset the password");

  if (loading) {
    return <div className="text-sm text-slate-500">Loading admin configuration...</div>;
  }
  if (loadError) {
    return (
      <ErrorBanner onRetry={() => void load()}>
        {loadError}
      </ErrorBanner>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Admin & Escalation Rules</h1>
        <p className="text-sm text-slate-500">
          Manage enterprise RBAC accounts and automated alert thresholds.
        </p>
      </div>

      <div ref={messagesRef} />
      {error && (
        <ErrorBanner>
          {error}
        </ErrorBanner>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <AlertRulesSection rules={rules} saving={saving} onSaveRule={handleSaveRule} />
      <UserManagementSection
        users={users}
        currentUserId={user.id}
        saving={saving}
        onCreateUser={handleCreateUser}
        onRoleChange={handleRoleChange}
        onToggleActive={handleToggleActive}
        onResetPassword={handleResetPassword}
      />
    </div>
  );
}
