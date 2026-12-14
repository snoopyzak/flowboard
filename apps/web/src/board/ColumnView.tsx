import { useEffect, useRef, useState, type FormEvent } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type { Card, Column } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { isDoneColumn } from "../lib/themes";
import { useToast } from "../components/Toasts";
import { useBoard } from "./context";
import { SortableCard } from "./CardTile";

interface Props {
  column: Column;
  cards: Card[];
  total: number; // cards in the column, ignoring filters
  filtered: boolean;
}

export const GLASS =
  "bg-white/65 ring-1 ring-white/70 shadow-lg shadow-slate-900/5 backdrop-blur-xl dark:bg-slate-900/65 dark:ring-white/10";

export function ColumnView({ column, cards, total, filtered }: Props) {
  const { canEdit } = useBoard();
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: "column" },
    disabled: !canEdit,
  });
  const atLimit = column.wipLimit !== null && total >= column.wipLimit;
  const overLimit = column.wipLimit !== null && total > column.wipLimit;
  const done = isDoneColumn(column.title);

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex max-h-full w-72 shrink-0 flex-col rounded-2xl ${GLASS} ${isDragging ? "opacity-40" : ""}`}
    >
      <header className="flex items-center gap-1 px-2 pt-2.5 pb-1.5">
        {canEdit && (
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab rounded-md p-1 text-slate-400 hover:bg-slate-900/5 hover:text-slate-600 active:cursor-grabbing dark:hover:bg-white/10 dark:hover:text-slate-200"
            aria-label={`Move list ${column.title}`}
          >
            <GripVertical size={14} />
          </button>
        )}
        <ColumnTitle column={column} />
        {done && <span title="Cards moved here get confetti">🎉</span>}
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
            overLimit
              ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
              : atLimit
                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                : "bg-slate-900/5 text-slate-500 dark:bg-white/10 dark:text-slate-400"
          }`}
          title={column.wipLimit !== null ? `Work-in-progress limit: ${column.wipLimit}` : undefined}
        >
          {filtered ? `${cards.length}/${total}` : total}
          {column.wipLimit !== null && ` / ${column.wipLimit}`}
        </span>
        {canEdit && <ColumnMenu column={column} />}
      </header>
      <div className="board-scroll flex min-h-10 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-1 pb-2">
        <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <SortableCard key={card.id} card={card} />
          ))}
        </SortableContext>
      </div>
      {canEdit && <AddCard column={column} disabled={atLimit} />}
    </section>
  );
}

function ColumnTitle({ column }: { column: Column }) {
  const { canEdit } = useBoard();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(column.title);
  useEffect(() => setValue(column.title), [column.title]);

  async function save() {
    setEditing(false);
    const title = value.trim();
    if (!title || title === column.title) return setValue(column.title);
    try {
      await api("PATCH", `/api/columns/${column.id}`, { title });
    } catch (err) {
      toast(errorMessage(err));
      setValue(column.title);
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={value}
        maxLength={60}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValue(column.title);
            setEditing(false);
          }
        }}
        className="min-w-0 flex-1 rounded-md border border-indigo-300 bg-white px-1.5 py-0.5 text-sm font-semibold outline-none dark:bg-slate-800"
      />
    );
  }
  return (
    <h3
      className={`min-w-0 flex-1 truncate px-1 font-display text-sm font-semibold text-slate-800 dark:text-slate-100 ${canEdit ? "cursor-text" : ""}`}
      onClick={() => canEdit && setEditing(true)}
      title={canEdit ? "Click to rename" : undefined}
    >
      {column.title}
    </h3>
  );
}

function ColumnMenu({ column }: { column: Column }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(column.wipLimit?.toString() ?? "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setLimit(column.wipLimit?.toString() ?? "");
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, column.wipLimit]);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      setOpen(false);
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  function saveLimit(e: FormEvent) {
    e.preventDefault();
    const n = limit.trim() === "" ? null : Number.parseInt(limit, 10);
    if (n !== null && (!Number.isFinite(n) || n < 1))
      return toast("Enter a number from 1 to 999, or leave it empty");
    void run(() => api("PATCH", `/api/columns/${column.id}`, { wipLimit: n }));
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="rounded-md p-1 text-slate-400 hover:bg-slate-900/5 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
        aria-label="List actions"
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="animate-pop absolute right-0 z-30 mt-1 w-60 rounded-xl bg-white p-3 text-sm shadow-xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
          <form onSubmit={saveLimit}>
            <label className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Work-in-progress limit
            </label>
            <div className="mt-1.5 flex gap-1.5">
              <input
                type="number"
                min={1}
                max={999}
                placeholder="No limit"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2 py-1 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-2.5 font-medium text-white hover:bg-indigo-500"
              >
                Save
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">Stops new cards once the list is full.</p>
          </form>
          <hr className="my-3 border-slate-100 dark:border-slate-800" />
          <button
            onClick={() =>
              run(async () => {
                if (confirm(`Delete “${column.title}” and all its cards?`))
                  await api("DELETE", `/api/columns/${column.id}`);
              })
            }
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
          >
            <Trash2 size={14} /> Delete list
          </button>
        </div>
      )}
    </div>
  );
}

function AddCard({ column, disabled }: { column: Column; disabled: boolean }) {
  const { board, dispatch } = useBoard();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle("");
    try {
      const { card } = await api<{ card: Card }>("POST", `/api/boards/${board.id}/cards`, {
        columnId: column.id,
        title: t,
      });
      dispatch({ type: "cardSaved", card });
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={disabled ? "This list is at its work-in-progress limit" : undefined}
        className="m-2 mt-0 flex items-center gap-1.5 rounded-xl px-2 py-2 text-sm font-medium text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-100"
      >
        <Plus size={16} /> Add a card
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="m-2 mt-0">
      <textarea
        autoFocus
        rows={2}
        value={title}
        maxLength={200}
        placeholder="What needs to be done?"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
          if (e.key === "Escape") setOpen(false);
        }}
        onBlur={() => !title.trim() && setOpen(false)}
        className="w-full resize-none rounded-xl border border-slate-200 bg-white p-2.5 text-sm shadow-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800"
      />
      <div className="mt-1.5 flex gap-1">
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-3 py-1 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Add card
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10"
        >
          Cancel
        </button>
      </div>
      <p className="mt-1 px-1 text-[11px] text-slate-400">Enter to add · Shift+Enter for a new line</p>
    </form>
  );
}
