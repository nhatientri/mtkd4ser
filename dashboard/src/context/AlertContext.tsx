import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import * as api from "../lib/api";
import type { AlertOut } from "../types/api";
import { useAuth } from "./AuthContext";

type WsStatus = "connecting" | "connected" | "reconnecting";

interface AlertContextValue {
  unacknowledgedAlerts: AlertOut[];
  latestToast: AlertOut | null;
  /** "connecting" until the first "ready", "reconnecting" after a drop. */
  wsStatus: WsStatus;
  dismissToast: () => void;
  ackAlert: (alertId: string) => Promise<void>;
}

// The server closes the socket with 1008 when auth fails (bad token, not a supervisor, or no auth
// message within 5 s). Reconnecting with a dead token would loop forever, so check it first.
const WS_POLICY_VIOLATION = 1008;

const AlertContext = createContext<AlertContextValue | undefined>(undefined);

export function AlertProvider({ children }: { children: ReactNode }) {
  const { user, token, isSupervisor } = useAuth();
  const [unacknowledgedAlerts, setUnacknowledgedAlerts] = useState<AlertOut[]>([]);
  const [latestToast, setLatestToast] = useState<AlertOut | null>(null);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  // What changed while the latest refresh was in flight: its (older) list must neither drop alerts
  // pushed since nor bring back alerts acknowledged since. Only the latest refresh writes its list.
  const pendingRefreshRef = useRef<{ arrivals: AlertOut[]; acked: Set<string> } | null>(null);

  const refreshAlerts = useCallback(async () => {
    if (!user) {
      pendingRefreshRef.current = null; // a refresh still in flight for the old user must not write
      setUnacknowledgedAlerts([]);
      return;
    }
    const pending = { arrivals: [] as AlertOut[], acked: new Set<string>() };
    pendingRefreshRef.current = pending;
    try {
      const items = await api.listAlerts({ acknowledged: false, limit: api.MAX_PAGE_SIZE });
      if (pendingRefreshRef.current !== pending) return; // a newer refresh started: it wins
      const known = new Set(items.map((a) => a.id));
      const merged = [...pending.arrivals.filter((a) => !known.has(a.id)), ...items];
      setUnacknowledgedAlerts(merged.filter((a) => !pending.acked.has(a.id)));
    } catch {
      // keep the current list on a transient failure; the next refresh corrects it
    } finally {
      if (pendingRefreshRef.current === pending) pendingRefreshRef.current = null;
    }
  }, [user]);

  /** An alert was acknowledged (here, or by another supervisor): it is no longer open. */
  const forgetAlert = useCallback((alertId: string) => {
    pendingRefreshRef.current?.acked.add(alertId); // a refresh already under way must not bring it back
    setUnacknowledgedAlerts((prev) => prev.filter((a) => a.id !== alertId));
    setLatestToast((prev) => (prev?.id === alertId ? null : prev));
  }, []);

  // The socket effect below calls the latest refreshAlerts without reconnecting when it changes.
  const refreshAlertsRef = useRef(refreshAlerts);
  refreshAlertsRef.current = refreshAlerts;

  useEffect(() => {
    void refreshAlerts();
  }, [refreshAlerts]);

  // Agents get no live stream (alerts are for supervisors), so their badge needs the poll. For
  // supervisors it is the fallback for a socket that died without the browser noticing.
  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => void refreshAlertsRef.current(), isSupervisor ? 60000 : 30000);
    return () => window.clearInterval(timer);
  }, [token, isSupervisor]);

  useEffect(() => {
    if (!token || !isSupervisor) return;
    setWsStatus("connecting");

    let closedIntentionally = false;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (closedIntentionally) return;
      const socket = new WebSocket(api.buildAlertsWsUrl());
      ws = socket;

      ws.onopen = () => {
        if (!closedIntentionally) socket.send(JSON.stringify({ type: "auth", token }));
      };

      ws.onmessage = (event) => {
        if (closedIntentionally) return;
        try {
          const msg = JSON.parse(event.data) as { type?: string; data?: AlertOut };
          if (msg.type === "ack" && msg.data) {
            // Acknowledged by someone (maybe another supervisor): no longer open.
            forgetAlert(msg.data.id);
            return;
          }
          if (msg.type === "ready") {
            attempt = 0;
            setWsStatus("connected");
            // Alerts raised while the socket was down (restart, network blip) are never pushed.
            void refreshAlertsRef.current();
          } else if (msg.type === "alert" && msg.data) {
            const incoming = msg.data;
            pendingRefreshRef.current?.arrivals.push(incoming);
            setUnacknowledgedAlerts((prev) => {
              if (prev.some((a) => a.id === incoming.id)) return prev;
              return [incoming, ...prev];
            });
            setLatestToast(incoming);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = (event) => {
        if (closedIntentionally) return;
        setWsStatus((prev) => (prev === "connecting" ? "connecting" : "reconnecting"));
        const delayMs = Math.min(1000 * 2 ** attempt, 15000);
        attempt += 1;
        const retry = () => {
          reconnectTimer = window.setTimeout(connect, delayMs);
        };
        if (event.code === WS_POLICY_VIOLATION) {
          // A 401 here signs the user out (SESSION_EXPIRED_EVENT), which ends this effect.
          api.getMe().then(retry, (err) => {
            if (!(err instanceof api.ApiError && err.status === 401)) retry();
          });
        } else {
          retry();
        }
      };
    };

    connect();

    return () => {
      closedIntentionally = true;
      setWsStatus("connecting");
      setLatestToast(null);
      window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [token, isSupervisor]);

  const ackAlert = useCallback(async (alertId: string) => {
    await api.ackAlert(alertId);
    forgetAlert(alertId);
  }, [forgetAlert]);

  const dismissToast = useCallback(() => {
    setLatestToast(null);
  }, []);

  return (
    <AlertContext.Provider
      value={{
        unacknowledgedAlerts,
        latestToast,
        wsStatus,
        dismissToast,
        ackAlert,
      }}
    >
      {children}
    </AlertContext.Provider>
  );
}

export function useAlerts(): AlertContextValue {
  const ctx = useContext(AlertContext);
  if (!ctx) throw new Error("useAlerts must be used inside AlertProvider");
  return ctx;
}
