import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Users } from "lucide-react";
import type { InvitePreview, User } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { THEME_INFO } from "../lib/themes";
import { Button, Input, Spinner } from "../components/ui";
import { Logo } from "../components/Logo";
import { Avatar } from "../components/Avatar";

/** Landing spot for invite links: join with an account or just a name. */
export function JoinPage() {
  const { token } = useParams();
  const { user, setUser, loading } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ invite: InvitePreview }>("GET", `/api/invites/${token}`)
      .then((r) => setInvite(r.invite))
      .catch((err) => setError(errorMessage(err)));
  }, [token]);

  async function accept() {
    const res = await api<{ boardId: string }>("POST", `/api/invites/${token}/accept`);
    navigate(`/b/${res.boardId}`, { replace: true });
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  async function joinAsGuest(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const res = await api<{ user: User }>("POST", "/api/auth/guest", { name });
      setUser(res.user);
      await accept();
    });
  }

  const theme = invite ? THEME_INFO[invite.board.theme].className : "theme-aurora";
  const here = encodeURIComponent(`/join/${token}`);

  return (
    <div className={`theme-bg ${theme} flex min-h-full flex-col items-center justify-center p-6`}>
      <Link to="/" className="relative mb-8 text-white drop-shadow">
        <Logo />
      </Link>
      <div className="animate-pop relative w-full max-w-md rounded-3xl bg-white/85 p-8 text-center shadow-2xl ring-1 ring-white/60 backdrop-blur-xl dark:bg-slate-900/80 dark:ring-white/10">
        {!invite && !error && <Spinner className="mx-auto" />}
        {error && !invite && (
          <>
            <p className="text-4xl">🔗</p>
            <h1 className="mt-3 font-display text-2xl font-bold">Link not working</h1>
            <p className="mt-2 text-slate-500 dark:text-slate-400">{error}</p>
            <Link to="/" className="mt-6 inline-block font-semibold text-indigo-600 dark:text-indigo-400">
              Go to Flowboard
            </Link>
          </>
        )}
        {invite && (
          <>
            <p className="text-6xl">{invite.board.emoji}</p>
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-200">{invite.invitedBy}</span>{" "}
              invited you to {invite.role === "editor" ? "edit" : "view"}
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">{invite.board.title}</h1>
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
              <Users size={14} /> {invite.memberCount} {invite.memberCount === 1 ? "member" : "members"}
            </p>

            <div className="mt-7">
              {loading ? (
                <Spinner className="mx-auto" />
              ) : user ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                    <Avatar user={user} size="xs" /> Joining as {user.name}
                  </div>
                  <Button className="w-full py-2.5" disabled={busy} onClick={() => run(accept)}>
                    Open the board
                  </Button>
                </div>
              ) : (
                <>
                  <form onSubmit={joinAsGuest} className="space-y-3 text-left">
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium">What should we call you?</span>
                      <Input
                        autoFocus
                        required
                        maxLength={40}
                        placeholder="Your name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <Button type="submit" className="w-full py-2.5" disabled={busy || !name.trim()}>
                      Join the board
                    </Button>
                  </form>
                  <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                    Have an account?{" "}
                    <Link
                      className="font-semibold text-indigo-600 dark:text-indigo-400"
                      to={`/login?next=${here}`}
                    >
                      Sign in
                    </Link>{" "}
                    or{" "}
                    <Link
                      className="font-semibold text-indigo-600 dark:text-indigo-400"
                      to={`/register?next=${here}`}
                    >
                      sign up
                    </Link>
                  </p>
                </>
              )}
              {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
