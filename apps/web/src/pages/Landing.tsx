import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  ArrowRight,
  Link2,
  MousePointer2,
  Palette,
  PartyPopper,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { User } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Logo } from "../components/Logo";
import { DarkToggle } from "../components/Header";
import { useToast } from "../components/Toasts";

const FEATURES = [
  {
    icon: MousePointer2,
    title: "See each other live",
    text: "Everyone's cursor, who's online, and which card each person has open, all in real time.",
  },
  {
    icon: Link2,
    title: "Share with a link",
    text: "Send a link (or show a QR code). Friends join with just a name, no sign-up needed.",
  },
  {
    icon: Zap,
    title: "Instant everything",
    text: "Drag cards around and they move for everyone in milliseconds. Works across tabs and devices.",
  },
  {
    icon: Palette,
    title: "Make it yours",
    text: "Seven board themes, emoji icons, card covers, labels and a proper dark mode.",
  },
  {
    icon: PartyPopper,
    title: "Fun built in",
    text: "React to cards, send emoji bursts to everyone on the board, and get confetti when something's done.",
  },
  {
    icon: ShieldCheck,
    title: "Never lose an edit",
    text: "If two people edit the same text at once, Flowboard notices and lets you choose what to keep.",
  },
];

const USES = [
  "🌴 Trip planning",
  "📚 Group projects",
  "🏠 Moving house",
  "🎮 Game nights",
  "🚀 Side projects",
  "💍 Weddings",
];

export function useDemoLogin() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function login(email = "ada@demo.dev") {
    setBusy(true);
    try {
      const res = await api<{ user: User }>("POST", "/api/auth/login", { email, password: "demo1234" });
      setUser(res.user);
      navigate("/");
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { login, busy };
}

export function Landing() {
  const demo = useDemoLogin();
  return (
    <div className="min-h-full">
      <section className="theme-bg theme-aurora relative overflow-hidden text-white">
        <nav className="relative z-10 mx-auto flex max-w-6xl items-center gap-3 px-6 py-5">
          <Logo />
          <span className="flex-1" />
          <DarkToggle className="text-white/80 hover:bg-white/10 hover:text-white" />
          <Link
            to="/login"
            className="rounded-lg px-3 py-2 text-sm font-medium text-white/90 hover:bg-white/10"
          >
            Sign in
          </Link>
          <Link
            to="/register"
            className="rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-indigo-700 shadow-lg shadow-indigo-950/20 hover:bg-indigo-50"
          >
            Get started
          </Link>
        </nav>

        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 px-6 pt-10 pb-24 lg:grid-cols-[1fr_1.05fr] lg:pt-16">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium ring-1 ring-white/25 backdrop-blur">
              <Sparkles size={13} /> Real-time boards for teams, friends and families
            </span>
            <h1 className="mt-5 font-display text-5xl leading-[1.02] font-bold tracking-tight sm:text-6xl">
              Plan anything,
              <br />
              <span className="bg-gradient-to-r from-cyan-200 via-white to-pink-200 bg-clip-text text-transparent">
                together, live.
              </span>
            </h1>
            <p className="mt-5 max-w-lg text-lg text-indigo-100/90">
              Flowboard is a shared board you and your people edit at the same time. Watch cards move as
              others drag them, see everyone's cursors, and invite a friend with a single link.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button
                onClick={() => demo.login()}
                disabled={demo.busy}
                className="group inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-indigo-700 shadow-xl shadow-indigo-950/30 transition hover:-translate-y-0.5 hover:bg-indigo-50"
              >
                Try the live demo
                <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
              </button>
              <Link
                to="/register"
                className="inline-flex items-center rounded-xl px-5 py-3 font-semibold text-white ring-1 ring-white/40 transition hover:bg-white/10"
              >
                Create a free account
              </Link>
            </div>
            <p className="mt-4 text-sm text-indigo-200/80">
              Tip: open the demo in two windows, signed in as different people, and watch them sync.
            </p>
          </div>
          <DemoBoard />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="text-center font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Everything happens <span className="text-indigo-600 dark:text-indigo-400">at the same time</span>
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-slate-500 dark:text-slate-400">
          No refresh button, no "someone else is editing" lock screens. Just a board that stays in sync.
        </p>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow-md shadow-indigo-500/20">
                <f.icon size={19} />
              </span>
              <h3 className="mt-4 font-display text-lg font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">{f.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-16 text-center">
          <p className="text-sm font-medium tracking-wide text-slate-400 uppercase">People use it for</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {USES.map((u) => (
              <span
                key={u}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium dark:border-slate-800 dark:bg-slate-900"
              >
                {u}
              </span>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 py-8 text-center text-sm text-slate-500 dark:border-slate-800">
        Flowboard is open source.{" "}
        <a
          className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          href="https://github.com/snoopyzak/flowboard"
        >
          View it on GitHub
        </a>
      </footer>
    </div>
  );
}

/** A looping, purely decorative board with wandering cursors. */
function DemoBoard() {
  const col =
    "w-[150px] shrink-0 rounded-xl bg-white/75 p-2 shadow-lg ring-1 ring-white/50 backdrop-blur dark:bg-slate-900/70";
  const card =
    "rounded-lg bg-white p-2 text-[11px] font-medium text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-200";
  return (
    <div className="animate-float relative hidden h-[340px] sm:block" aria-hidden>
      <div className="absolute inset-0 rounded-3xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm" />
      <div className="relative flex gap-3 p-5">
        <div className={col}>
          <p className="mb-2 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Ideas</p>
          <div className="space-y-2">
            <div className={card}>
              <div className="mb-1.5 h-1.5 w-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" />
              Book the cabin 🏕️
            </div>
            <div className="card-hop relative z-10">
              <div className={`${card} ring-2 ring-pink-400`}>Pack the board games 🎲</div>
            </div>
            <div className={card}>Playlist for the drive</div>
          </div>
        </div>
        <div className={col}>
          <p className="mb-2 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Doing</p>
          <div className="space-y-2">
            <div className={card}>
              Split the grocery list
              <div className="mt-1.5 flex gap-1">
                <span className="rounded-full bg-indigo-50 px-1.5 text-[10px] dark:bg-indigo-500/20">
                  🎉 3
                </span>
                <span className="rounded-full bg-indigo-50 px-1.5 text-[10px] dark:bg-indigo-500/20">
                  🔥 1
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className={col}>
          <p className="mb-2 px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">Done ✅</p>
          <div className="space-y-2">
            <div className={card}>
              <div className="mb-1.5 h-1.5 w-full rounded-full bg-gradient-to-r from-lime-400 to-emerald-500" />
              Pick a weekend
            </div>
            <div className={card}>Invite everyone</div>
          </div>
        </div>
      </div>
      <Cursor className="wander-a" color="#ec4899" name="Grace" />
      <Cursor className="wander-b" color="#06b6d4" name="Linus" />
      <span className="absolute right-10 bottom-6 animate-bounce text-3xl">🎉</span>
    </div>
  );
}

export function Cursor({
  className = "",
  color,
  name,
  style,
}: {
  className?: string;
  color: string;
  name: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`pointer-events-none absolute top-0 left-0 z-30 ${className}`} style={style}>
      <svg width="18" height="18" viewBox="0 0 18 18" className="drop-shadow">
        <path
          d="M2 1.5 16 8l-6.2 1.7L7 16z"
          fill={color}
          stroke="white"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className="ml-3 -mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white shadow-md"
        style={{ backgroundColor: color }}
      >
        {name}
      </span>
    </div>
  );
}
