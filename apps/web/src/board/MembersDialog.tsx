import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import type { Member, Role } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { Modal } from "../components/Modal";
import { Avatar } from "../components/Avatar";
import { Button, Input } from "../components/ui";
import { useToast } from "../components/Toasts";
import { useBoard } from "./context";

const ROLE_HELP: Record<Role, string> = {
  owner: "Manages members and settings",
  editor: "Can add, edit and move cards",
  viewer: "Can only look",
};

export function MembersDialog({ onClose }: { onClose: () => void }) {
  const { board, me, presence } = useBoard();
  const toast = useToast();
  const navigate = useNavigate();
  const isOwner = board.role === "owner";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [busy, setBusy] = useState(false);
  const online = new Set(presence.map((p) => p.id));

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api<{ member: Member }>("POST", `/api/boards/${board.id}/members`, { email, role });
      setEmail("");
      toast("Member added", "info");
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
    <Modal title="Members" onClose={onClose}>
      {isOwner && (
        <form onSubmit={invite} className="mb-5 flex gap-2">
          <Input
            type="email"
            required
            placeholder="teammate@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as "editor" | "viewer")}
            className="rounded-lg border border-slate-200 bg-white px-2 text-sm"
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
          <Button type="submit" disabled={busy}>
            Invite
          </Button>
        </form>
      )}
      <ul className="divide-y divide-slate-100">
        {board.members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2.5">
            <span className="relative">
              <Avatar user={m} size="md" />
              {online.has(m.id) && (
                <span
                  className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white"
                  title="Online"
                />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {m.name} {m.id === me.id && <span className="text-slate-400">(you)</span>}
              </p>
              <p className="truncate text-xs text-slate-500">{m.email}</p>
            </div>
            {isOwner && m.role !== "owner" ? (
              <select
                value={m.role}
                onChange={(e) =>
                  run(() => api("PATCH", `/api/boards/${board.id}/members/${m.id}`, { role: e.target.value }))
                }
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs"
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
            ) : (
              <span className="text-xs capitalize text-slate-500" title={ROLE_HELP[m.role]}>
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
                className="rounded px-1.5 py-1 text-xs text-rose-600 hover:bg-rose-50"
              >
                {m.id === me.id ? "Leave" : "Remove"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
