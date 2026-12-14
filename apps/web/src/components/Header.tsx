import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { LogOut, Moon, Sun } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useDarkMode } from "../lib/darkMode";
import { Avatar } from "./Avatar";
import { Logo } from "./Logo";

export function DarkToggle({ className = "" }: { className?: string }) {
  const { dark, toggle } = useDarkMode();
  return (
    <button
      onClick={toggle}
      className={`rounded-lg p-2 text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white ${className}`}
      title={dark ? "Light mode" : "Dark mode"}
      aria-label="Toggle dark mode"
    >
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

export function Header({ children, glass }: { children?: ReactNode; glass?: boolean }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <header
      className={`relative z-20 flex h-14 shrink-0 items-center gap-3 px-4 ${
        glass
          ? "border-b border-white/40 bg-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/60"
          : "border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
      }`}
    >
      <Link to="/" className="shrink-0 text-slate-900 dark:text-white">
        <Logo />
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <DarkToggle />
      {user && (
        <div className="flex items-center gap-2">
          <Avatar user={user} />
          <span className="hidden text-sm font-medium text-slate-700 sm:inline dark:text-slate-200">
            {user.name}
            {user.guest && <span className="ml-1 text-xs font-normal text-slate-400">(guest)</span>}
          </span>
          <button
            onClick={async () => {
              await logout();
              navigate("/");
            }}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      )}
    </header>
  );
}
