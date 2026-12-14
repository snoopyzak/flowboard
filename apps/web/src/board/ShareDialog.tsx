import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import QRCode from "qrcode";
import { Check, Copy, Link2, Link2Off, QrCode } from "lucide-react";
import type { Invite, Member, Role } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { Modal } from "../components/Modal";
import { Avatar } from "../components/Avatar";
import { Button, Input, Spinner } from "../components/ui";
import { useToast } from "../components/Toasts";
import { useBoard } from "./context";

const ROLE_HELP: Record<Role, string> = {
  owner: "Manages members and settings",
  editor: "Can add, edit and move cards",
  viewer: "Can look and react",
};

export function ShareDialog({ onClose }: { onClose: () => void }) {
  const { board } = useBoard();
  return (
    <Modal title={`Share “${board.title}”`} onClose={onClose}>
      {board.role === "owner" && <InviteLink />}
      <Members />
    </Modal>
  );
}

function InviteLink() {
  const { board } = useBoard();
  const toast = useToast();
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);

  const url = invite ? `${location.origin}/join/${invite.token}` : "";

  useEffect(() => {
    setLoading(true);
    setInvite(null);
    api<{ invite: Invite }>("POST", `/api/boards/${board.id}/invites`, { role })
      .then((r) => setInvite(r.invite))
      .catch((err) => toast(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [board.id, role, toast]);

  useEffect(() => {
    if (!url) return setQr(null);
    QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#1e1b4b", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function turnOff() {
    if (!invite || !confirm("Turn off this link? People who already joined stay on the board.")) return;
    await api("DELETE", `/api/boards/${board.id}/invites/${invite.token}`);
    toast("Link turned off. A new one was created.", "info");
    const r = await api<{ invite: Invite }>("POST", `/api/boards/${board.id}/invites`, { role });
    setInvite(r.invite);
  }

  return (
    <div className="mb-6 rounded-2xl bg-gradient-to-br from-indigo-50 to-fuchsia-50 p-4 ring-1 ring-indigo-100 dark:from-indigo-500/10 dark:to-fuchsia-500/10 dark:ring-indigo-400/20">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Link2 size={15} /> Invite with a link
        </p>
        <div className="flex rounded-lg bg-white p-0.5 text-xs font-semibold ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
          {(["editor", "viewer"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRole(r)}
              className={`rounded-md px-2.5 py-1 capitalize transition ${
                role === r
                  ? "bg-indigo-600 text-white"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              {r === "editor" ? "Can edit" : "Can view"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Anyone with the link can join. No account needed: they just type a name.
      </p>
      <div className="mt-3 flex gap-2">
        <div className="flex min-w-0 flex-1 items-center rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
          {loading ? <Spinner className="h-4 w-4" /> : <span className="truncate">{url}</span>}
        </div>
        <Button onClick={copy} disabled={!invite}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button variant="secondary" onClick={() => setShowQr(!showQr)} disabled={!qr} title="Show QR code">
          <QrCode size={15} />
        </Button>
      </div>
      {showQr && qr && (
        <div className="animate-pop mt-3 flex flex-col items-center gap-2 rounded-xl bg-white p-4 dark:bg-slate-900">
          <img src={qr} alt="QR code for the invite link" className="h-44 w-44 rounded-lg" />
          <p className="text-xs text-slate-500">Scan with a phone camera to join</p>
        </div>
      )}
      {invite && (
        <button
          onClick={turnOff}
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
        >
          <Link2Off size={12} /> Reset link
        </button>
      )}
    </div>
  );
}

function Members() {
  const { board, me, presence } = useBoard();
  const toast = useToast();
  const navigate = useNavigate();
  const isOwner = board.role === "owner";
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const online = new Set(presence.map((p) => p.id));

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api<{ member: Member }>("POST", `/api/boards/${board.id}/members`, { email, role: "editor" });
      setEmail("");
      toast("Added to the board", "info");
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <div>
      <p className="mb-2 text-sm font-semibold">
        Members <span className="font-normal text-slate-400">· {board.members.length}</span>
      </p>
      {isOwner && (
        <form onSubmit={invite} className="mb-3 flex gap-2">
          <Input
            type="email"
            required
            placeholder="Add someone by email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={busy}>
            Add
          </Button>
        </form>
      )}
      <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {board.members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2.5">
            <span className="relative">
              <Avatar user={m} size="md" />
              {online.has(m.id) && (
                <span
                  className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                  title="Online now"
                />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {m.name} {m.id === me.id && <span className="text-slate-400">(you)</span>}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {m.guest ? "Guest" : m.email}
              </p>
            </div>
            {isOwner && m.role !== "owner" ? (
              <select
                value={m.role}
                onChange={(e) =>
                  run(() => api("PATCH", `/api/boards/${board.id}/members/${m.id}`, { role: e.target.value }))
                }
                className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
            ) : (
              <span className="text-xs text-slate-500 capitalize" title={ROLE_HELP[m.role]}>
                {m.role}
              </span>
            )}
            {m.role !== "owner" && (isOwner || m.id === me.id) && (
              <button
                onClick={() =>
                  run(async () => {
                    const leaving = m.id === me.id;
                    if (!confirm(leaving ? "Leave this board?" : `Remove ${m.name} from the board?`)) return;
                    await api("DELETE", `/api/boards/${board.id}/members/${m.id}`);
                    if (leaving) navigate("/");
                  })
                }
                className="rounded-md px-1.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
              >
                {m.id === me.id ? "Leave" : "Remove"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
