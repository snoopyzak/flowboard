import { useEffect, useRef, useState, type FormEvent } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, MoreHorizontal, Plus, Trash2, Gauge, Pencil } from "lucide-react";
import type { Card, Column } from "@flowboard/shared";
import { api, errorMessage } from "../lib/api";
import { useToast } from "../components/Toasts";
import { useBoard } from "./context";
import { SortableCard } from "./CardTile";

interface Props {
  column: Column;
  cards: Card[];
  total: number; // cards in the column, ignoring filters
  filtered: boolean;
}

export function ColumnView({ column, cards, total, filtered }: Props) {
  const { canEdit } = useBoard();
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: "column" },
    disabled: !canEdit,
  });
  const atLimit = column.wipLimit !== null && total >= column.wipLimit;
  const overLimit = column.wipLimit !== null && total > column.wipLimit;

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex max-h-full w-72 shrink-0 flex-col rounded-xl bg-slate-100/80 ring-1 ring-slate-200/70 ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      <header className="flex items-center gap-1 px-2 pt-2 pb-1">
        {canEdit && (
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600 active:cursor-grabbing"
            aria-label={`Move list ${column.title}`}
          >
            <GripVertical size={14} />
          </button>
        )}
        <ColumnTitle column={column} />
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            overLimit
              ? "bg-rose-100 text-rose-700"
              : atLimit
                ? "bg-amber-100 text-amber-800"
                : "text-slate-500"
          }`}
          title={column.wipLimit !== null ? `Work-in-progress limit: ${column.wipLimit}` : undefined}
        >
          {filtered ? `${cards.length}/${total}` : total}
          {column.wipLimit !== null && ` / ${column.wipLimit}`}
        </span>
        {canEdit && <ColumnMenu column={column} />}
      </header>
      <div className="board-scroll flex min-h-8 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-1 pb-2">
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
        className="min-w-0 flex-1 rounded border border-indigo-300 bg-white px-1.5 py-0.5 text-sm font-semibold outline-none"
      />
    );
  }
  return (
    <h3
      className={`min-w-0 flex-1 truncate px-1 text-sm font-semibold text-slate-700 ${canEdit ? "cursor-text" : ""}`}
      onClick={() => canEdit && setEditing(true)}
    >
      {column.title}
    </h3>
  );
}

function ColumnMenu({ column }: { column: Column }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function run(fn: () => Promise<unknown>) {
    setOpen(false);
    try {
      await fn();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
        aria-label="List actions"
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-48 rounded-lg bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200">
          <MenuItem
            icon={<Pencil size={14} />}
            label="Rename"
            onClick={() =>
              run(async () => {
                const title = prompt("List name", column.title)?.trim();
                if (title && title !== column.title)
                  await api("PATCH", `/api/columns/${column.id}`, { title });
              })
            }
          />
          <MenuItem
            icon={<Gauge size={14} />}
            label={column.wipLimit ? `WIP limit: ${column.wipLimit}` : "Set WIP limit"}
            onClick={() =>
              run(async () => {
                const raw = prompt(
                  "Maximum cards in this list (empty for no limit)",
                  column.wipLimit?.toString() ?? "",
                );
                if (raw === null) return;
                const n = raw.trim() === "" ? null : Number.parseInt(raw, 10);
                if (n !== null && (!Number.isFinite(n) || n < 1)) throw new Error("Enter a positive number");
                await api("PATCH", `/api/columns/${column.id}`, { wipLimit: n });
              })
            }
          />
          <MenuItem
            icon={<Trash2 size={14} />}
            label="Delete list"
            danger
            onClick={() =>
              run(async () => {
                if (confirm(`Delete “${column.title}” and all its cards?`))
                  await api("DELETE", `/api/columns/${column.id}`);
              })
            }
          />
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50 ${danger ? "text-rose-600" : "text-slate-700"}`}
    >
      {icon}
      {label}
    </button>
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
        className="m-2 mt-0 flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-slate-500 hover:bg-slate-200/70 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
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
        className="w-full resize-none rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-sm outline-none focus:border-indigo-400"
      />
      <div className="mt-1 flex gap-1">
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Add
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-md px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-200"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
