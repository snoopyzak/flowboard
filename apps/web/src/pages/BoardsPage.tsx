import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { LayoutGrid, Plus } from "lucide-react";
import type { Board, BoardSummary } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { relativeTime } from "../lib/format";
import { Header } from "../components/Header";
import { AvatarStack } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { Button, Input, Spinner } from "../components/ui";
import { useToast } from "../components/Toasts";

const TEMPLATES = [
  { id: "kanban", name: "Kanban", columns: "To do · In progress · Review · Done" },
  { id: "sprint", name: "Sprint", columns: "Backlog · Sprint · In progress · Done" },
  { id: "empty", name: "Blank", columns: "Start from scratch" },
] as const;

export function BoardsPage() {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api<{ boards: BoardSummary[] }>("GET", "/api/boards")
      .then((r) => setBoards(r.boards))
      .catch((err) => toast(errorMessage(err)));
  }, [toast]);

  return (
    <div className="flex min-h-full flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Your boards</h1>
            <p className="mt-1 text-sm text-slate-500">Boards you own or were invited to.</p>
          </div>
          <Button onClick={() => setCreating(true)}>
            <Plus size={16} /> New board
          </Button>
        </div>

        {!boards ? (
          <div className="mt-16 flex justify-center">
            <Spinner />
          </div>
        ) : boards.length === 0 ? (
          <div className="mt-10 rounded-xl border-2 border-dashed border-slate-200 p-12 text-center">
            <LayoutGrid className="mx-auto text-slate-300" size={40} />
            <p className="mt-3 font-medium">No boards yet</p>
            <p className="mt-1 text-sm text-slate-500">Create one and invite your team.</p>
            <Button className="mt-4" onClick={() => setCreating(true)}>
              <Plus size={16} /> New board
            </Button>
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((b) => (
              <Link
                key={b.id}
                to={`/b/${b.id}`}
                className="group flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-slate-900 group-hover:text-indigo-700">{b.title}</h2>
                  {b.role !== "owner" && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium capitalize text-slate-600">
                      {b.role}
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-500">
                  {b.description || "No description"}
                </p>
                <div className="mt-4 flex items-center justify-between">
                  <AvatarStack users={b.members} />
                  <span className="text-xs text-slate-400">
                    {b.cardCount} {b.cardCount === 1 ? "card" : "cards"} · {relativeTime(b.updatedAt)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
      {creating && <CreateBoardDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateBoardDialog({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState<(typeof TEMPLATES)[number]["id"]>("kanban");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { board } = await api<{ board: Board }>("POST", "/api/boards", { title, description, template });
      navigate(`/b/${board.id}`);
    } catch (err) {
      toast(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal title="New board" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">Title</span>
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
            placeholder="Q3 roadmap"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">Description</span>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            placeholder="Optional"
          />
        </label>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">Template</legend>
          <div className="grid gap-2">
            {TEMPLATES.map((t) => (
              <label
                key={t.id}
                className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${
                  template === t.id ? "border-indigo-400 bg-indigo-50" : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="template"
                  checked={template === t.id}
                  onChange={() => setTemplate(t.id)}
                  className="accent-indigo-600"
                />
                <span>
                  <span className="block text-sm font-medium">{t.name}</span>
                  <span className="block text-xs text-slate-500">{t.columns}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !title.trim()}>
            Create board
          </Button>
        </div>
      </form>
    </Modal>
  );
}
