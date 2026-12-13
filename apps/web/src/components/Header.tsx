import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { LogOut } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Avatar } from "./Avatar";
import { Logo } from "./Logo";

export function Header({ children }: { children?: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-slate-200 bg-white px-4">
      <Link to="/" className="text-slate-900">
        <Logo />
      </Link>
      <div className="flex min-w-0 flex-1 items-center gap-3">{children}</div>
      {user && (
        <div className="flex items-center gap-2">
          <Avatar user={user} />
          <span className="hidden text-sm font-medium text-slate-700 sm:inline">{user.name}</span>
          <button
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      )}
    </header>
  );
}
