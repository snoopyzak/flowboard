import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, Tag, Trash2, UserRound, AlertTriangle, MessageSquare } from "lucide-react";
import { LABELS, type Card, type Comment, type Label, type UpdateCardInput } from "@flowboard/shared";
import { ApiError, api, errorMessage } from "../lib/api";
import { LABEL_STYLES, relativeTime } from "../lib/format";
import { Modal } from "../components/Modal";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/ui";
import { useToast } from "../components/Toasts";
import { useBoard, useEditors } from "./context";

type TextField = "title" | "description";

export function CardModal({ card, onClose }: { card: Card; onClose: () => void }) {
  const { board, canEdit, dispatch, send, onComment } = useBoard();
  const toast = useToast();
  const editors = useEditors(card.id);
  const column = board.columns.find((c) => c.id === card.columnId);

  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  // Set when our text edit lost a race with someone else's.
  const [conflict, setConflict] = useState<TextField | null>(null);
  // The server's text when we started typing in a field (null = not editing).
  const base = useRef<Record<TextField, string | null>>({ title: null, description: null });

  // Follow remote changes to fields we aren't editing.
  useEffect(() => {
    if (base.current.title === null) setTitle(card.title);
    if (base.current.description === null) setDescription(card.description);
  }, [card.title, card.description]);

  // Tell everyone else we have this card open.
  useEffect(() => {
    send({ type: "editing", cardId: card.id });
    return () => send({ type: "editing", cardId: null });
  }, [card.id, send]);

  function startEditing(field: TextField) {
    if (base.current[field] === null) base.current[field] = card[field];
  }

  /** Returns the saved card, `{ current }` on a version conflict, or null on error. */
  async function patch(changes: UpdateCardInput): Promise<Card | { current: Card } | null> {
    try {
      const res = await api<{ card: Card }>("PATCH", `/api/cards/${card.id}`, changes);
      dispatch({ type: "cardSaved", card: res.card });
      return res.card;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.card) {
        const current = err.body.card as Card;
        dispatch({ type: "cardSaved", card: current });
        return { current };
      }
      toast(errorMessage(err));
      return null;
    }
  }

  // Conflicts are detected per field: saving fails only if someone else
  // changed this same text after we started editing it. Changes to other
  // fields (labels, assignee...) don't get in the way.
  async function saveText(field: TextField, value: string, force = false) {
    const started = base.current[field];
    if (started === null) return;
    if (field === "title" && !value.trim()) {
      base.current.title = null;
      setTitle(card.title);
      return;
    }
    let latest = card;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!force && latest[field] !== started) return setConflict(field);
      if (value === latest[field]) break;
      const res = await patch({ [field]: value, expectedVersion: latest.version });
      if (res === null) return;
      if (!("current" in res)) break;
      // Someone saved first: retry only if they changed a different field.
      latest = res.current;
    }
    base.current[field] = null;
    setConflict(null);
  }

  function discardMine() {
    if (!conflict) return;
    base.current[conflict] = null;
    if (conflict === "title") setTitle(card.title);
    else setDescription(card.description);
    setConflict(null);
  }

  async function remove() {
    if (!confirm(`Delete “${card.title}”?`)) return;
    try {
      await api("DELETE", `/api/cards/${card.id}`);
      onClose();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        <div>
          <p className="mb-1 text-xs font-medium text-slate-400">in {column?.title}</p>
          <textarea
            value={title}
            readOnly={!canEdit}
            rows={1}
            maxLength={200}
            onChange={(e) => {
              startEditing("title");
              setTitle(e.target.value);
            }}
            onBlur={() => canEdit && saveText("title", title)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className="field-sizing-content w-full resize-none rounded-md px-1 -mx-1 text-lg font-semibold outline-none focus:bg-slate-50 focus:ring-2 focus:ring-indigo-100"
          />
        </div>
      }
    >
      {editors.length > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          {editors.map((e) => (
            <Avatar key={e.id} user={e} size="xs" />
          ))}
          {editors.map((e) => e.name.split(" ")[0]).join(", ")} {editors.length === 1 ? "is" : "are"} also
          viewing this card
        </div>
      )}
      {conflict && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle size={16} /> Someone else changed the {conflict} while you were editing.
          </p>
          <p className="mt-1 text-amber-800">
            Their version: <span className="font-medium">“{(card[conflict] || "empty").slice(0, 140)}”</span>
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="secondary"
              onClick={() => void saveText(conflict, conflict === "title" ? title : description, true)}
            >
              Keep mine
            </Button>
            <Button variant="ghost" onClick={discardMine}>
              Use theirs
            </Button>
          </div>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-[1fr_200px]">
        <div className="min-w-0">
          <h4 className="mb-2 text-sm font-semibold text-slate-700">Description</h4>
          <textarea
            value={description}
            readOnly={!canEdit}
            rows={5}
            maxLength={4000}
            placeholder={canEdit ? "Add more detail…" : "No description"}
            onChange={(e) => {
              startEditing("description");
              setDescription(e.target.value);
            }}
            onBlur={() => canEdit && saveText("description", description)}
            className="w-full resize-y rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
          <Comments card={card} onComment={onComment} canEdit={canEdit} />
        </div>
        <aside className="space-y-5">
          <Field icon={<UserRound size={14} />} label="Assignee">
            <select
              disabled={!canEdit}
              value={card.assigneeId ?? ""}
              onChange={(e) => patch({ assigneeId: e.target.value || null })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
            >
              <option value="">Unassigned</option>
              {board.members
                .filter((m) => m.role !== "viewer")
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field icon={<CalendarDays size={14} />} label="Due date">
            <input
              type="date"
              disabled={!canEdit}
              value={card.dueDate ?? ""}
              onChange={(e) => patch({ dueDate: e.target.value || null })}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
            />
          </Field>
          <Field icon={<Tag size={14} />} label="Labels">
            <div className="flex flex-wrap gap-1.5">
              {LABELS.map((l) => {
                const on = card.labels.includes(l);
                return (
                  <button
                    key={l}
                    disabled={!canEdit}
                    onClick={() => {
                      const current = card.labels as Label[];
                      void patch({ labels: on ? current.filter((x) => x !== l) : [...current, l] });
                    }}
                    className={`rounded px-2 py-0.5 text-xs font-semibold uppercase tracking-wide transition ${
                      on
                        ? LABEL_STYLES[l]
                        : "bg-white text-slate-400 ring-1 ring-slate-200 hover:text-slate-600"
                    }`}
                  >
                    {l}
                  </button>
                );
              })}
            </div>
          </Field>
          {canEdit && (
            <Button variant="danger" onClick={remove} className="w-full justify-start">
              <Trash2 size={14} /> Delete card
            </Button>
          )}
          <p className="text-xs text-slate-400">
            Updated {relativeTime(card.updatedAt)} · v{card.version}
          </p>
        </aside>
      </div>
    </Modal>
  );
}

function Field({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </p>
      {children}
    </div>
  );
}

function Comments({
  card,
  canEdit,
  onComment,
}: {
  card: Card;
  canEdit: boolean;
  onComment: (fn: (c: Comment) => void) => () => void;
}) {
  const toast = useToast();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [body, setBody] = useState("");

  const add = (c: Comment) =>
    setComments((list) => (list?.some((x) => x.id === c.id) ? list : [...(list ?? []), c]));

  useEffect(() => {
    api<{ comments: Comment[] }>("GET", `/api/cards/${card.id}/comments`)
      .then((r) => setComments(r.comments))
      .catch((err) => toast(errorMessage(err)));
    return onComment((c) => c.cardId === card.id && add(c));
  }, [card.id, onComment, toast]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    setBody("");
    try {
      const { comment } = await api<{ comment: Comment }>("POST", `/api/cards/${card.id}/comments`, {
        body: text,
      });
      add(comment);
    } catch (err) {
      setBody(text);
      toast(errorMessage(err));
    }
  }

  return (
    <div className="mt-6">
      <h4 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
        <MessageSquare size={14} /> Comments
      </h4>
      {canEdit && (
        <form onSubmit={submit} className="mb-4">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Write a comment…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
            }}
            className="w-full resize-none rounded-lg border border-slate-200 p-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
          {body.trim() && (
            <Button type="submit" className="mt-1">
              Comment
            </Button>
          )}
        </form>
      )}
      <ul className="space-y-3">
        {comments?.length === 0 && <li className="text-sm text-slate-400">No comments yet.</li>}
        {[...(comments ?? [])].reverse().map((c) => (
          <li key={c.id} className="flex gap-2.5">
            <Avatar user={c.author} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500">
                <span className="font-semibold text-slate-700">{c.author.name}</span> ·{" "}
                {relativeTime(c.createdAt)}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-700">{c.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
