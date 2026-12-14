import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlignLeft, CalendarDays, MessageSquare } from "lucide-react";
import type { Card } from "@flowboard/shared";
import { Avatar } from "../components/Avatar";
import { LABEL_STYLES, daysUntil, formatDue } from "../lib/format";
import { COVER_STYLES } from "../lib/themes";
import { useBoard, useEditors } from "./context";

export function SortableCard({ card }: { card: Card }) {
  const { canEdit, openCard } = useBoard();
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "card", columnId: card.columnId },
    disabled: !canEdit,
  });
  return (
    <div
      ref={setNodeRef}
      data-card={card.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => openCard(card)}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) openCard(card);
      }}
      className={`rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isDragging ? "opacity-30" : ""}`}
    >
      <CardFace card={card} />
    </div>
  );
}

export function CardFace({ card, lifted }: { card: Card; lifted?: boolean }) {
  const { board, me, toggleReaction } = useBoard();
  const editors = useEditors(card.id);
  const assignee = board.members.find((m) => m.id === card.assigneeId);
  const due = card.dueDate ? daysUntil(card.dueDate) : null;
  const ring = editors[0]?.color;
  return (
    <div
      className={`group relative cursor-pointer overflow-hidden rounded-xl bg-white text-left shadow-sm ring-1 transition duration-150 dark:bg-slate-800 ${
        lifted
          ? "scale-[1.03] rotate-[2.5deg] shadow-2xl ring-indigo-300 dark:ring-indigo-400/50"
          : "ring-slate-900/5 hover:-translate-y-px hover:shadow-md dark:ring-white/5 dark:hover:ring-white/10"
      }`}
      style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined}
    >
      {card.cover && <div className={`h-2 ${COVER_STYLES[card.cover]}`} />}
      <div className="p-3">
        {card.labels.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {card.labels.map((l) => (
              <span
                key={l}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase ${LABEL_STYLES[l] ?? ""}`}
              >
                {l}
              </span>
            ))}
          </div>
        )}
        <p className="text-sm leading-snug font-medium break-words text-slate-800 dark:text-slate-100">
          {card.title}
        </p>
        {card.reactions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {card.reactions.map((r) => {
              const mine = r.userIds.includes(me.id);
              return (
                <button
                  key={r.emoji}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleReaction(card, r.emoji);
                  }}
                  title={r.userIds
                    .map((id) => board.members.find((m) => m.id === id)?.name ?? "Someone")
                    .join(", ")}
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-xs transition hover:scale-105 ${
                    mine
                      ? "bg-indigo-100 text-indigo-700 ring-1 ring-indigo-300 dark:bg-indigo-500/25 dark:text-indigo-200 dark:ring-indigo-400/40"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                  }`}
                >
                  <span>{r.emoji}</span>
                  <span className="font-semibold tabular-nums">{r.userIds.length}</span>
                </button>
              );
            })}
          </div>
        )}
        {(due !== null || card.commentCount > 0 || card.description || assignee) && (
          <div className="mt-2.5 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            {due !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ${
                  due < 0
                    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                    : due <= 2
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                      : ""
                }`}
                title={due < 0 ? "Overdue" : "Due date"}
              >
                <CalendarDays size={12} />
                {formatDue(card.dueDate!)}
              </span>
            )}
            {card.description && <AlignLeft size={12} aria-label="Has a description" />}
            {card.commentCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare size={12} />
                {card.commentCount}
              </span>
            )}
            <span className="flex-1" />
            {assignee && <Avatar user={assignee} size="xs" />}
          </div>
        )}
      </div>
      {editors.length > 0 && (
        <span
          className="absolute top-1.5 right-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
          style={{ backgroundColor: editors[0]!.color }}
        >
          {editors[0]!.name.split(" ")[0]} is here
        </span>
      )}
    </div>
  );
}
