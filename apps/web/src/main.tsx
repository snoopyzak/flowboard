import { StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import "./index.css";
import { applyMode } from "./lib/darkMode";
import { AuthProvider, useAuth } from "./lib/auth";
import { ToastProvider } from "./components/Toasts";
import { Spinner } from "./components/ui";
import { AuthPage } from "./pages/AuthPage";
import { BoardsPage } from "./pages/BoardsPage";
import { Landing } from "./pages/Landing";
import { JoinPage } from "./pages/JoinPage";
// The board screen (drag and drop, QR codes, confetti) loads on demand.
const BoardPage = lazy(() => import("./board/BoardPage").then((m) => ({ default: m.BoardPage })));

applyMode();

function Loading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  );
}

function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  return user ? children : <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? <BoardsPage /> : <Landing />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/register" element={<AuthPage mode="register" />} />
            <Route path="/join/:token" element={<JoinPage />} />
            <Route
              path="/b/:boardId"
              element={
                <RequireUser>
                  <Suspense fallback={<Loading />}>
                    <BoardPage />
                  </Suspense>
                </RequireUser>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  </StrictMode>,
);
