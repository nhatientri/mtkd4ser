import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AlertProvider } from "./context/AlertContext";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AccountPage } from "./pages/AccountPage";
import { AdminPage } from "./pages/AdminPage";
import { AlertsPage } from "./pages/AlertsPage";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { SessionDetailPage } from "./pages/SessionDetailPage";
import { SessionsPage } from "./pages/SessionsPage";

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading, serverUnreachable, retryVerify, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  if (serverUnreachable) {
    return (
      <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        Could not restore your session: the server is unreachable or answered with an error. Is the backend running?
        <button
          type="button"
          onClick={retryVerify}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Retry
        </button>
        {/* On a shared computer, the next person must not be signed in as this one by Retry, nor land
            on this one's page: go to /login first, as Layout does. */}
        <button
          type="button"
          onClick={() => {
            navigate("/login", { replace: true });
            logout();
          }}
          className="font-semibold text-indigo-600 underline"
        >
          Sign out
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Restoring session...
      </div>
    );
  }
  if (!user) {
    // Remember the page, so signing in again (e.g. after the token expired) returns to it.
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <>{children}</>;
}

/** Signed-in users who open /login go straight to the dashboard. */
function LoginRoute() {
  const { user, loading } = useAuth();
  if (user && !loading) return <Navigate to="/overview" replace />;
  return <LoginPage />;
}

export default function App() {
  return (
    <AuthProvider>
      <AlertProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginRoute />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<Navigate to="/overview" replace />} />
              <Route path="overview" element={<OverviewPage />} />
              <Route path="sessions" element={<SessionsPage />} />
              <Route path="sessions/:id" element={<SessionDetailPage />} />
              <Route path="alerts" element={<AlertsPage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="account" element={<AccountPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </BrowserRouter>
      </AlertProvider>
    </AuthProvider>
  );
}
