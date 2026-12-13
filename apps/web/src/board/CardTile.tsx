import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, MessageSquare, AlignLeft } from "lucide-react";
import type { Card } from "@flowboard/shared";
import { Avatar } from "../components/Avatar";
import { LABEL_STYLES, daysUntil, formatDue } from "../lib/format";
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
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={() => openCard(card)}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) openCard(card);
      }}
      className={isDragging ? "opacity-40" : ""}
    >
      <CardFace card={card} />
    </div>
  );
}

export function CardFace({ card, lifted }: { card: Card; lifted?: boolean }) {
  const { board } = useBoard();
  const editors = useEditors(card.id);
  const assignee = board.members.find((m) => m.id === card.assigneeId);
  const due = card.dueDate ? daysUntil(card.dueDate) : null;
  return (
    <div
      className={`group relative cursor-pointer rounded-lg border bg-white p-3 text-left shadow-sm transition ${
        lifted
          ? "rotate-2 border-indigo-300 shadow-xl"
          : "border-slate-200 hover:border-slate-300 hover:shadow"
      } ${editors.length ? "ring-2" : ""}`}
      style={editors.length ? ({ "--tw-ring-color": editors[0]!.color } as React.CSSProperties) : undefined}
    >
      {card.labels.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {card.labels.map((l) => (
            <span
              key={l}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${LABEL_STYLES[l] ?? ""}`}
            >
              {l}
            </span>
          ))}
        </div>
      )}
      <p className="text-sm font-medium leading-snug break-words text-slate-800">{card.title}</p>
      {(due !== null || card.commentCount > 0 || card.description || assignee) && (
        <div className="mt-2.5 flex items-center gap-3 text-xs text-slate-500">
          {due !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded px-1 ${
                due < 0 ? "bg-rose-100 text-rose-700" : due <= 2 ? "bg-amber-100 text-amber-800" : ""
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
      {editors.length > 0 && (
        <span
          className="absolute -top-2 right-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white shadow"
          style={{ backgroundColor: editors[0]!.color }}
        >
          {editors[0]!.name.split(" ")[0]} is editing
        </span>
      )}
    </div>
  );
}
