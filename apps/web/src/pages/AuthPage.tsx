import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import type { User } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Button, Input } from "../components/ui";
import { Logo } from "../components/Logo";

export function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(e: FormEvent, override?: typeof form) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = override ?? form;
      const res = await api<{ user: User }>(
        "POST",
        `/api/auth/${mode === "login" || override ? "login" : "register"}`,
        body,
      );
      setUser(res.user);
      navigate("/");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <div className="flex min-h-full">
      <div className="hidden flex-1 flex-col justify-between bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-800 p-12 text-white lg:flex">
        <Logo className="text-white" />
        <div>
          <h1 className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
            Plan together, in real time.
          </h1>
          <p className="mt-4 max-w-md text-indigo-100">
            Boards that update live for everyone on them. See who's online, who's editing which card, and
            every change as it happens.
          </p>
        </div>
        <p className="text-sm text-indigo-200">Open the same board in two windows to see it sync.</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Logo className="mb-8 text-slate-900 lg:hidden" />
          <h2 className="text-2xl font-semibold tracking-tight">
            {mode === "login" ? "Welcome back" : "Create your account"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {mode === "login" ? "No account yet? " : "Already have one? "}
            <Link
              className="font-medium text-indigo-600 hover:text-indigo-500"
              to={mode === "login" ? "/register" : "/login"}
            >
              {mode === "login" ? "Sign up" : "Sign in"}
            </Link>
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === "register" && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-slate-700">Name</span>
                <Input value={form.name} onChange={set("name")} required autoComplete="name" />
              </label>
            )}
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">Email</span>
              <Input type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">Password</span>
              <Input
                type="password"
                value={form.password}
                onChange={set("password")}
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </label>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <Button type="submit" disabled={busy} className="w-full py-2">
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
          </form>
          {mode === "login" && (
            <div className="mt-6 rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">
              <p className="font-medium text-slate-700">Trying it out?</p>
              <p className="mt-1">Demo accounts (password demo1234):</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {["ada", "grace", "linus"].map((n) => (
                  <button
                    key={n}
                    disabled={busy}
                    onClick={(e) => submit(e, { name: "", email: `${n}@demo.dev`, password: "demo1234" })}
                    className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700 hover:bg-slate-200"
                  >
                    {n}@demo.dev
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
