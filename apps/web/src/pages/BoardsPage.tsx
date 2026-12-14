import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Plus } from "lucide-react";
import type { Board, BoardSummary, Theme } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { relativeTime } from "../lib/format";
import { THEME_INFO } from "../lib/themes";
import { Header } from "../components/Header";
import { AvatarStack } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { Button, Input, Spinner } from "../components/ui";
import { useToast } from "../components/Toasts";
import { EmojiChoices, ThemeSwatches } from "../components/ThemePicker";

const TEMPLATES = [
  { id: "kanban", name: "Kanban", columns: "To do · In progress · Review · Done" },
  { id: "sprint", name: "Sprint", columns: "Backlog · Sprint · In progress · Done" },
  { id: "empty", name: "Blank", columns: "Start from scratch" },
] as const;

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function BoardsPage() {
  const { user } = useAuth();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api<{ boards: BoardSummary[] }>("GET", "/api/boards")
      .then((r) => setBoards(r.boards))
      .catch((err) => toast(errorMessage(err)));
  }, [toast]);

  const owned = boards?.filter((b) => b.role === "owner") ?? [];
  const shared = boards?.filter((b) => b.role !== "owner") ?? [];

  return (
    <div className="flex min-h-full flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-indigo-600 dark:text-indigo-400">
              {greeting()}, {user?.name.split(" ")[0]} 👋
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Your boards</h1>
          </div>
          <Button onClick={() => setCreating(true)} className="px-4 py-2">
            <Plus size={16} /> New board
          </Button>
        </div>

        {!boards ? (
          <div className="mt-20 flex justify-center">
            <Spinner />
          </div>
        ) : boards.length === 0 ? (
          <button
            onClick={() => setCreating(true)}
            className="mt-10 w-full rounded-3xl border-2 border-dashed border-slate-300 p-14 text-center transition hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-slate-700 dark:hover:bg-indigo-500/5"
          >
            <p className="text-5xl">✨</p>
            <p className="mt-4 font-display text-xl font-semibold">Start your first board</p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Plan a trip, a project or a party, then share it with a link.
            </p>
          </button>
        ) : (
          <>
            <BoardGrid boards={owned} onNew={() => setCreating(true)} />
            {shared.length > 0 && (
              <>
                <h2 className="mt-12 font-display text-xl font-semibold">Shared with you</h2>
                <BoardGrid boards={shared} />
              </>
            )}
          </>
        )}
      </main>
      {creating && <CreateBoardDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function BoardGrid({ boards, onNew }: { boards: BoardSummary[]; onNew?: () => void }) {
  return (
    <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {boards.map((b) => (
        <Link
          key={b.id}
          to={`/b/${b.id}`}
          className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          <div className={`theme-bg ${THEME_INFO[b.theme].className} flex h-28 items-end p-4`}>
            <span className="relative text-4xl drop-shadow-md transition duration-300 group-hover:scale-110 group-hover:-rotate-6">
              {b.emoji}
            </span>
          </div>
          <div className="p-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                {b.title}
              </h3>
              {b.role !== "owner" && (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {b.role}
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-1 text-sm text-slate-500 dark:text-slate-400">
              {b.description || "No description"}
            </p>
            <div className="mt-4 flex items-center justify-between">
              <AvatarStack users={b.members} />
              <span className="text-xs text-slate-400">
                {b.cardCount} {b.cardCount === 1 ? "card" : "cards"} · {relativeTime(b.updatedAt)}
              </span>
            </div>
          </div>
        </Link>
      ))}
      {onNew && (
        <button
          onClick={onNew}
          className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 text-slate-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:hover:text-indigo-400"
        >
          <Plus size={22} />
          <span className="text-sm font-medium">New board</span>
        </button>
      )}
    </div>
  );
}

function CreateBoardDialog({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState<(typeof TEMPLATES)[number]["id"]>("kanban");
  const [theme, setTheme] = useState<Theme>("aurora");
  const [emoji, setEmoji] = useState("🚀");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { board } = await api<{ board: Board }>("POST", "/api/boards", { title, template, theme, emoji });
      navigate(`/b/${board.id}`);
    } catch (err) {
      toast(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New board"
      onClose={onClose}
      header={
        <div className={`theme-bg ${THEME_INFO[theme].className} flex h-24 items-center gap-3 px-6`}>
          <span className="relative text-4xl drop-shadow-md">{emoji}</span>
          <span className="relative truncate font-display text-xl font-bold text-white drop-shadow-md">
            {title || "Untitled board"}
          </span>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Title</span>
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
            placeholder="Summer road trip"
          />
        </label>
        <div>
          <p className="mb-2 text-sm font-medium">Background</p>
          <ThemeSwatches value={theme} onChange={setTheme} />
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Icon</p>
          <EmojiChoices value={emoji} onChange={setEmoji} />
        </div>
        <div>
          <p className="mb-2 text-sm font-medium">Start with</p>
          <div className="grid grid-cols-3 gap-2">
            {TEMPLATES.map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setTemplate(t.id)}
                className={`rounded-xl border px-3 py-2 text-left transition ${
                  template === t.id
                    ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                }`}
              >
                <span className="block text-sm font-semibold">{t.name}</span>
                <span className="line-clamp-2 block text-[11px] leading-snug text-slate-500">
                  {t.columns}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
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
