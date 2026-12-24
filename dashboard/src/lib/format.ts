import type { SessionSummaryOut } from "../types/api";

/** A call length for people: "45s", "12:05" or "1:02:05" (h:mm:ss). */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A 0-1 fraction as a percent ("42%"), or "—" when there is no value. A call without any analysed
 * speech has shares of 0 but no overall emotion: pass `overall_emotion && share`, so it shows "—". */
export function formatPercent(fraction: number | null | undefined, digits = 0): string {
  return fraction == null ? "—" : `${(fraction * 100).toFixed(digits)}%`;
}

/** A 0-1 fraction as a numeric percentage (e.g. 0.571 -> 57.1) for charts and number inputs. */
export function toPercentNumber(fraction: number, digits = 1): number {
  return Number((fraction * 100).toFixed(digits));
}

/** The message to show for a failed request: the server's own text, or `fallback`. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/** What `started_at` means. The server dates a session by its upload: for a file from the command
 * line, or a call synced after an outage (which then opens and closes faster than it lasted), that is
 * not when it took place. */
export function startLabel(session: SessionSummaryOut): "Started" | "Uploaded" {
  const openS = session.ended_at ? (Date.parse(session.ended_at) - Date.parse(session.started_at)) / 1000 : Infinity;
  return session.source === "cli" || openS < session.duration_s - 60 ? "Uploaded" : "Started";
}
