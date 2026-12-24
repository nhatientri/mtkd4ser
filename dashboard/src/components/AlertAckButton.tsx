import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useAlerts } from "../context/AlertContext";
import { useAuth } from "../context/AuthContext";
import type { AlertOut } from "../types/api";
import { errorMessage } from "../lib/format";

/**
 * The acknowledge control for one alert: "Acknowledged", an Acknowledge button, or "Pending QA".
 *
 * Same rule as the backend (routers/alerts.py): only QA/admin may acknowledge, and never an alert
 * raised on their own call. Shows its own error, so a failed click never fails silently.
 */
export function AlertAckButton({
  alert,
  onAcked,
  variant = "solid",
}: {
  alert: AlertOut;
  onAcked?: () => void | Promise<void>;
  variant?: "solid" | "onRed";
}) {
  const { user, isSupervisor } = useAuth();
  const { ackAlert } = useAlerts();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (alert.acknowledged) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-4 w-4" /> Acknowledged
        {alert.acknowledged_by_name && ` by ${alert.acknowledged_by_name}`}
        {alert.acknowledged_at && ` · ${new Date(alert.acknowledged_at).toLocaleString()}`}
      </span>
    );
  }
  if (!isSupervisor || alert.agent_id === user?.id) {
    return variant === "onRed" ? null : (
      <span className="rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-medium text-amber-700">
        Pending QA
      </span>
    );
  }

  const handleClick = async () => {
    setBusy(true);
    setError(null);
    try {
      await ackAlert(alert.id);
      await onAcked?.();
    } catch (err) {
      setError(errorMessage(err, "Failed to acknowledge alert"));
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    variant === "onRed"
      ? "rounded-md bg-white hover:bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 disabled:opacity-50"
      : "rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50";

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" disabled={busy} onClick={() => void handleClick()} className={buttonClass}>
        {busy ? "Acknowledging..." : "Acknowledge"}
      </button>
      {error && (
        <span role="alert" className={variant === "onRed" ? "text-xs text-white" : "text-xs text-red-700"}>
          {error}
        </span>
      )}
    </div>
  );
}
