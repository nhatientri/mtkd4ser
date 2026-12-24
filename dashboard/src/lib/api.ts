import type {
  AlertOut,
  AlertQuery,
  AlertRuleOut,
  AlertRuleUpdate,
  AnalyticsOverviewOut,
  QAReviewCreate,
  QAReviewOut,
  SessionDetailOut,
  SessionQuery,
  SessionSummaryOut,
  TokenResponse,
  TranscriptListOut,
  TranscriptQuery,
  UserCreate,
  UserOut,
  UserUpdate,
} from "../types/api";

const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
export const TOKEN_STORAGE_KEY = "mtkd4ser_token";
// Fired when the server rejects our stored token (expired, revoked, or user deactivated).
// AuthContext listens for it and signs the user out.
export const SESSION_EXPIRED_EVENT = "mtkd4ser:session-expired";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

// A half-open connection (laptop sleep, VPN drop) must fail, or a live page would look current for minutes.
const REQUEST_TIMEOUT_MS = 30_000;
const EXPORT_TIMEOUT_MS = 180_000; // the server builds the whole CSV first
const UNREACHABLE =
  "The server could not be reached or failed to answer. Try again; if it keeps happening, check that the backend runs without errors and that this address is in CORS_ORIGINS.";

/** fetch() with the stored token; a 401 for a sent token signs the user out (SESSION_EXPIRED_EVENT). */
async function authedFetch(path: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const token = getStoredToken();
  const headers = new Headers();
  if (init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  let res: Response;
  try {
    // no-store: transcripts and call data must not stay in the browser's disk cache after sign-out.
    res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // fetch only throws when no answer arrived; its message ("Failed to fetch") means nothing to users.
    throw new ApiError(0, UNREACHABLE);
  }
  // Only if the token we sent is still the current one: a late 401 for an old token must not sign out
  // a user who has already signed in again.
  if (res.status === 401 && token && getStoredToken() === token) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return res;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authedFetch(path, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        detail = data.detail;
      } else if (Array.isArray(data?.detail)) {
        // A 422: one {loc, msg} per problem; name the field, e.g. "full_name: String should have...".
        detail = data.detail
          .map((d: { loc?: unknown[]; msg?: string }) => {
            const field = d.loc?.[d.loc.length - 1];
            const prefix = typeof field === "string" && field !== "body" ? `${field}: ` : "";
            return prefix + (d.msg || JSON.stringify(d));
          })
          .join("; ");
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(0, UNREACHABLE); // the connection was lost halfway through the answer
  }
}

export async function login(email: string, password: string): Promise<TokenResponse> {
  return request<TokenResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

/** Revoke this account's tokens on the server. Signs the user out on every device. */
export async function logout(): Promise<void> {
  await request<void>("/api/auth/logout", { method: "POST" });
}

/** Change your own password. The server then signs this account out everywhere, this tab included. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await request<void>("/api/auth/me/password", {
    method: "POST",
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
}

export async function getMe(): Promise<UserOut> {
  return request<UserOut>("/api/auth/me");
}

export async function listUsers(): Promise<UserOut[]> {
  return request<UserOut[]>("/api/auth/users");
}

export async function createUser(payload: UserCreate): Promise<UserOut> {
  return request<UserOut>("/api/auth/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateUser(userId: string, payload: UserUpdate): Promise<UserOut> {
  return request<UserOut>(`/api/auth/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/** Rows per page of the session and alert lists, and the most the server sends (PAGE_LIMIT_MAX). */
export const PAGE_SIZE = 100;
export const MAX_PAGE_SIZE = 500;

/** Rows already shown plus the next page. A row added since the last page shifts the pages by one,
 * so the next page can repeat a shown row: those are skipped. */
export function appendNew<T extends { id: string | number }>(shown: T[], page: T[]): T[] {
  const ids = new Set(shown.map((row) => row.id));
  return [...shown, ...page.filter((row) => !ids.has(row.id))];
}

/** "?a=1&b=x", leaving out "" and undefined values (an "All" dropdown, an unset option). */
function queryString(values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== "" && value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function listSessions(query: SessionQuery = {}): Promise<SessionSummaryOut[]> {
  return request<SessionSummaryOut[]>(`/api/sessions${queryString({ limit: PAGE_SIZE, ...query })}`);
}

export async function getSession(sessionId: string): Promise<SessionDetailOut> {
  return request<SessionDetailOut>(`/api/sessions/${encodeURIComponent(sessionId)}`);
}

export async function getSessionTranscripts(
  sessionId: string,
  query: TranscriptQuery = {},
): Promise<TranscriptListOut> {
  return request<TranscriptListOut>(
    `/api/sessions/${encodeURIComponent(sessionId)}/transcripts${queryString({ limit: PAGE_SIZE, ...query })}`,
  );
}

/** End a session (admins: for a call whose client never reported the end, e.g. after a crash). */
export async function completeSession(sessionId: string): Promise<SessionSummaryOut> {
  return request<SessionSummaryOut>(`/api/sessions/${encodeURIComponent(sessionId)}/complete`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function createQAReview(sessionId: string, payload: QAReviewCreate): Promise<QAReviewOut> {
  return request<QAReviewOut>(`/api/sessions/${encodeURIComponent(sessionId)}/reviews`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getAnalyticsOverview(): Promise<AnalyticsOverviewOut> {
  return request<AnalyticsOverviewOut>("/api/analytics/overview");
}

/** Save a blob to the user's downloads under `filename`. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: some browsers (Firefox, Safari) cancel the download if the URL dies right away.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadCsvReport(): Promise<void> {
  const res = await authedFetch("/api/analytics/export.csv", {}, EXPORT_TIMEOUT_MS);
  if (!res.ok) {
    throw new ApiError(res.status, `Failed to export CSV (${res.status})`);
  }
  const csv = await res.blob().catch(() => {
    throw new ApiError(0, UNREACHABLE); // the connection was lost halfway through the file
  });
  saveBlob(csv, "mtkd4ser_qa_report.csv");
}

export async function listAlerts(query: AlertQuery = {}): Promise<AlertOut[]> {
  return request<AlertOut[]>(`/api/alerts${queryString({ limit: PAGE_SIZE, ...query })}`);
}

export async function ackAlert(alertId: string): Promise<AlertOut> {
  return request<AlertOut>(`/api/alerts/${encodeURIComponent(alertId)}/ack`, {
    method: "PATCH",
  });
}

export async function listAlertRules(): Promise<AlertRuleOut[]> {
  return request<AlertRuleOut[]>("/api/alert-rules");
}

export async function updateAlertRule(ruleId: string, payload: AlertRuleUpdate): Promise<AlertRuleOut> {
  return request<AlertRuleOut>(`/api/alert-rules/${encodeURIComponent(ruleId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function buildAlertsWsUrl(): string {
  const wsBase = API_BASE_URL.replace(/^http/i, "ws");
  return `${wsBase}/ws/alerts`;
}
