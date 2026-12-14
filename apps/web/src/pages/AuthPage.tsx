import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import type { User } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Button, Input } from "../components/ui";
import { Logo } from "../components/Logo";
import { DarkToggle } from "../components/Header";

/** Only same-site paths, so ?next= can't send people to another website. */
export const safeNext = (next: string | null) =>
  next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  async function submit(e: FormEvent, demoEmail?: string) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = demoEmail
        ? await api<{ user: User }>("POST", "/api/auth/login", { email: demoEmail, password: "demo1234" })
        : await api<{ user: User }>("POST", `/api/auth/${mode}`, form);
      setUser(res.user);
      navigate(next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  const other = `${mode === "login" ? "/register" : "/login"}${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <div className="flex min-h-full">
      <div className="theme-bg theme-aurora hidden flex-1 flex-col justify-between p-12 text-white lg:flex">
        <Link to="/" className="relative">
          <Logo />
        </Link>
        <div className="relative">
          <h1 className="max-w-md font-display text-5xl leading-tight font-bold tracking-tight">
            Plan together,
            <br />
            in real time.
          </h1>
          <p className="mt-4 max-w-md text-lg text-indigo-100/90">
            Boards that update live for everyone on them. See who's online, who's editing which card, and
            every change as it happens.
          </p>
        </div>
        <p className="relative text-sm text-indigo-200/80">
          Open the same board in two windows to see it sync.
        </p>
      </div>
      <div className="relative flex flex-1 items-center justify-center p-6">
        <DarkToggle className="absolute top-4 right-4" />
        <div className="animate-pop w-full max-w-sm">
          <Link to="/" className="mb-10 inline-block lg:hidden">
            <Logo />
          </Link>
          <h2 className="font-display text-3xl font-bold tracking-tight">
            {mode === "login" ? "Welcome back" : "Create your account"}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {mode === "login" ? "No account yet? " : "Already have one? "}
            <Link
              className="font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
              to={other}
            >
              {mode === "login" ? "Sign up for free" : "Sign in"}
            </Link>
          </p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === "register" && (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Name</span>
                <Input value={form.name} onChange={set("name")} required autoComplete="name" />
              </label>
            )}
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Email</span>
              <Input type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Password</span>
              <Input
                type="password"
                value={form.password}
                onChange={set("password")}
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </label>
            {error && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy} className="w-full py-2.5">
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
          </form>
          {mode === "login" && (
            <div className="mt-8 rounded-xl border border-dashed border-slate-300 p-4 text-sm dark:border-slate-700">
              <p className="font-semibold">Just looking around?</p>
              <p className="mt-0.5 text-slate-500 dark:text-slate-400">Jump in as one of the demo users:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[
                  ["ada", "Ada"],
                  ["grace", "Grace"],
                  ["linus", "Linus"],
                ].map(([id, name]) => (
                  <button
                    key={id}
                    disabled={busy}
                    onClick={(e) => submit(e, `${id}@demo.dev`)}
                    className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-indigo-100 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-500/20"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
