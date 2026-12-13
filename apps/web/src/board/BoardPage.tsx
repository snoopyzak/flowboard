import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { generateKeyBetween } from "fractional-indexing";
import { Activity as ActivityIcon, ChevronLeft, Plus, Search, Users, X } from "lucide-react";
import {
  LABELS,
  type Activity,
  type Board,
  type Card,
  type Column,
  type Comment,
  type ServerEnvelope,
} from "@flowboard/shared";
import { ApiError, api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Header } from "../components/Header";
import { AvatarStack } from "../components/Avatar";
import { Spinner } from "../components/ui";
import { useToast } from "../components/Toasts";
import { boardReducer, cardsIn, initialState, sortedColumns } from "./state";
import { useBoardSocket, type SocketStatus } from "./useBoardSocket";
import { BoardContext, useBoard as useContextBoard, type BoardCtx } from "./context";
import { ColumnView } from "./ColumnView";
import { CardFace } from "./CardTile";
import { CardModal } from "./CardModal";
import { MembersDialog } from "./MembersDialog";
import { ActivityPanel } from "./ActivityPanel";

export function BoardPage() {
  const { boardId } = useParams();
  return <BoardScreen key={boardId} boardId={boardId!} />;
}

type Drag = { type: "column"; id: string } | { type: "card"; id: string; items: Record<string, string[]> };

// Cards prefer other cards as drop targets and fall back to the column under
// the pointer (so empty columns accept drops); columns only see columns.
const collision: CollisionDetection = (args) => {
  const isType = (id: string | number, type: string) =>
    args.droppableContainers.find((c) => c.id === id)?.data.current?.type === type;
  if (args.active.data.current?.type === "column") {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => c.data.current?.type === "column"),
    });
  }
  const hits = pointerWithin(args);
  const candidates = hits.length ? hits : rectIntersection(args);
  const cardHits = candidates.filter((h) => isType(h.id, "card"));
  if (cardHits.length) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => cardHits.some((h) => h.id === c.id)),
    });
  }
  return candidates;
};

function BoardScreen({ boardId }: { boardId: string }) {
  const me = useAuth().user!;
  const navigate = useNavigate();
  const toast = useToast();
  const [{ board, presence }, dispatch] = useReducer(boardReducer, initialState);
  const [missing, setMissing] = useState(false);
  const [params, setParams] = useSearchParams();
  const [showMembers, setShowMembers] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("");
  const [mine, setMine] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const commentSubs = useRef(new Set<(c: Comment) => void>());

  const reload = useCallback(async () => {
    try {
      const res = await api<{ board: Board }>("GET", `/api/boards/${boardId}`);
      dispatch({ type: "loaded", board: res.board });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setMissing(true);
      else toast(errorMessage(err));
    }
  }, [boardId, toast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!showActivity) return;
    api<{ activity: Activity[] }>("GET", `/api/boards/${boardId}/activity`)
      .then((r) => setActivity(r.activity))
      .catch((err) => toast(errorMessage(err)));
  }, [showActivity, boardId, toast]);

  const onEnvelope = (env: ServerEnvelope) => {
    const e = env.event;
    switch (e.type) {
      case "resync":
        return void reload();
      case "board.deleted":
        toast("This board was deleted", "info");
        return navigate("/");
      case "activity":
        return setActivity((list) => (list ? [e.activity, ...list].slice(0, 100) : list));
      case "comment.created":
        commentSubs.current.forEach((fn) => fn(e.comment));
        break;
      case "member.upserted":
        if (e.member.id === me.id) void reload(); // our role changed
        break;
    }
    dispatch({ type: "event", event: e });
  };

  const { status, send } = useBoardSocket(boardId, board !== null, {
    onEnvelope,
    onOpen: () => void reload(),
    onRevoked: () => {
      toast("You no longer have access to this board", "info");
      navigate("/");
    },
  });

  const onComment = useCallback((fn: (c: Comment) => void) => {
    commentSubs.current.add(fn);
    return () => void commentSubs.current.delete(fn);
  }, []);

  const columns = useMemo(() => (board ? sortedColumns(board) : []), [board]);
  const filtering = query.trim() !== "" || label !== "" || mine;
  const visible = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (!board) return out;
    const q = query.trim().toLowerCase();
    for (const col of columns) {
      out[col.id] = cardsIn(board, col.id)
        .filter(
          (c) =>
            (!q || c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)) &&
            (!label || c.labels.includes(label)) &&
            (!mine || c.assigneeId === me.id),
        )
        .map((c) => c.id);
    }
    return out;
  }, [board, columns, query, label, mine, me.id]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (missing) {
    return (
      <div className="flex h-full flex-col">
        <Header />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <p className="text-lg font-semibold">Board not found</p>
          <p className="text-sm text-slate-500">It was deleted, or you don't have access to it.</p>
          <Link to="/" className="text-sm font-medium text-indigo-600">
            Back to your boards
          </Link>
        </div>
      </div>
    );
  }
  if (!board) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const canEdit = board.role !== "viewer";
  const cardById = new Map(board.cards.map((c) => [c.id, c]));
  const items = drag?.type === "card" ? drag.items : visible;
  const containerOf = (id: string) => Object.keys(items).find((col) => items[col]!.includes(id));
  const openCard = cardById.get(params.get("card") ?? "");

  function keyBetween(
    list: { id: string; position: string }[],
    beforeId: string | null,
    afterId: string | null,
  ) {
    const pos = (id: string | null) => (id ? (list.find((x) => x.id === id)?.position ?? null) : null);
    try {
      return generateKeyBetween(pos(beforeId), pos(afterId));
    } catch {
      return null;
    }
  }

  function onDragStart({ active }: DragStartEvent) {
    const id = String(active.id);
    if (active.data.current?.type === "column") setDrag({ type: "column", id });
    else setDrag({ type: "card", id, items: structuredClone(visible) });
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (drag?.type !== "card" || !over) return;
    const from = containerOf(String(active.id));
    const to = over.data.current?.type === "column" ? String(over.id) : containerOf(String(over.id));
    if (!from || !to || from === to) return;
    setDrag((d) => {
      if (d?.type !== "card") return d;
      const next = { ...d.items };
      next[from] = next[from]!.filter((x) => x !== active.id);
      const target = [...next[to]!];
      const overIndex = target.indexOf(String(over.id));
      target.splice(overIndex >= 0 ? overIndex : target.length, 0, String(active.id));
      next[to] = target;
      return { ...d, items: next };
    });
  }

  async function onDragEnd({ active, over }: DragEndEvent) {
    const current = drag;
    setDrag(null);
    if (!current || !over || !board) return;
    const id = String(active.id);

    if (current.type === "column") {
      const ids = columns.map((c) => c.id);
      const from = ids.indexOf(id);
      const to = ids.indexOf(String(over.id));
      if (from < 0 || to < 0 || from === to) return;
      const order = arrayMove(ids, from, to);
      const i = order.indexOf(id);
      const beforeId = order[i - 1] ?? null;
      const afterId = order[i + 1] ?? null;
      const key = keyBetween(columns, beforeId, afterId);
      if (key) dispatch({ type: "columnMovedLocally", columnId: id, position: key });
      try {
        await api<{ column: Column }>("POST", `/api/columns/${id}/move`, { beforeId, afterId });
      } catch (err) {
        toast(errorMessage(err));
        void reload();
      }
      return;
    }

    const column = Object.keys(current.items).find((col) => current.items[col]!.includes(id));
    if (!column) return;
    let list = current.items[column]!;
    const overId = String(over.id);
    if (overId !== id && list.includes(overId))
      list = arrayMove(list, list.indexOf(id), list.indexOf(overId));
    const card = cardById.get(id)!;
    if (column === card.columnId && list.join() === visible[column]!.join()) return; // dropped where it was

    const i = list.indexOf(id);
    const beforeId = list[i - 1] ?? null;
    const afterId = list[i + 1] ?? null;
    // Show the move immediately; the server's answer (a newer version) replaces it.
    const key = keyBetween(board.cards, beforeId, afterId);
    if (key) dispatch({ type: "cardMovedLocally", cardId: id, columnId: column, position: key });
    try {
      const res = await api<{ card: Card }>("POST", `/api/cards/${id}/move`, {
        columnId: column,
        beforeId,
        afterId,
      });
      dispatch({ type: "cardSaved", card: res.card });
    } catch (err) {
      toast(errorMessage(err));
      void reload();
    }
  }

  const ctx: BoardCtx = {
    board,
    me,
    canEdit,
    presence,
    dispatch,
    send,
    onComment,
    reload,
    openCard: (c) => setParams({ card: c.id }),
  };

  const dragged = drag?.type === "card" ? cardById.get(drag.id) : null;
  const draggedColumn = drag?.type === "column" ? columns.find((c) => c.id === drag.id) : null;

  return (
    <BoardContext.Provider value={ctx}>
      <div className="flex h-full flex-col">
        <Header>
          <Link
            to="/"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="All boards"
          >
            <ChevronLeft size={18} />
          </Link>
          <BoardTitle />
        </Header>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter cards"
              className="w-48 rounded-lg border border-slate-200 py-1.5 pr-2 pl-8 text-sm outline-none focus:border-indigo-400"
            />
          </div>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm capitalize"
            aria-label="Filter by label"
          >
            <option value="">All labels</option>
            {LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <button
            onClick={() => setMine(!mine)}
            className={`rounded-lg px-2.5 py-1.5 text-sm font-medium ring-1 ${
              mine
                ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
                : "text-slate-600 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            Assigned to me
          </button>
          {filtering && (
            <button
              onClick={() => {
                setQuery("");
                setLabel("");
                setMine(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-slate-500 hover:bg-slate-100"
            >
              <X size={14} /> Clear
            </button>
          )}
          <span className="flex-1" />
          <StatusPill status={status} />
          {presence.length > 0 && (
            <div
              className="flex items-center gap-2"
              title={`Online: ${presence.map((p) => p.name).join(", ")}`}
            >
              <AvatarStack users={presence} max={5} />
            </div>
          )}
          <button
            onClick={() => setShowMembers(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          >
            <Users size={14} /> {board.members.length}
          </button>
          <button
            onClick={() => setShowActivity(!showActivity)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium ring-1 ${
              showActivity
                ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
                : "text-slate-600 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            <ActivityIcon size={14} /> Activity
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <main className="board-scroll flex min-w-0 flex-1 items-start gap-3 overflow-x-auto p-4">
            <DndContext
              sensors={sensors}
              collisionDetection={collision}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDragEnd={onDragEnd}
              onDragCancel={() => setDrag(null)}
            >
              <SortableContext items={columns.map((c) => c.id)} strategy={horizontalListSortingStrategy}>
                {columns.map((col) => (
                  <ColumnView
                    key={col.id}
                    column={col}
                    cards={(items[col.id] ?? []).map((id) => cardById.get(id)!).filter(Boolean)}
                    total={board.cards.filter((c) => c.columnId === col.id).length}
                    filtered={filtering}
                  />
                ))}
              </SortableContext>
              <DragOverlay dropAnimation={{ duration: 150, easing: "ease-out" }}>
                {dragged ? (
                  <div className="w-68">
                    <CardFace card={dragged} lifted />
                  </div>
                ) : draggedColumn ? (
                  <div className="w-72 rotate-1 rounded-xl bg-slate-100 p-3 shadow-xl ring-1 ring-indigo-200">
                    <p className="text-sm font-semibold text-slate-700">{draggedColumn.title}</p>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
            {canEdit && <AddColumn afterId={columns.at(-1)?.id ?? null} />}
          </main>
          {showActivity && <ActivityPanel activity={activity} onClose={() => setShowActivity(false)} />}
        </div>
      </div>
      {openCard && <CardModal key={openCard.id} card={openCard} onClose={() => setParams({})} />}
      {showMembers && <MembersDialog onClose={() => setShowMembers(false)} />}
    </BoardContext.Provider>
  );
}

function StatusPill({ status }: { status: SocketStatus }) {
  const s = {
    live: { dot: "bg-emerald-500", text: "Live", cls: "text-emerald-700" },
    connecting: { dot: "bg-slate-400 animate-pulse", text: "Connecting", cls: "text-slate-500" },
    offline: { dot: "bg-amber-500 animate-pulse", text: "Reconnecting", cls: "text-amber-700" },
  }[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.cls}`}
      title="Real-time connection"
    >
      <span className={`h-2 w-2 rounded-full ${s.dot}`} />
      {s.text}
    </span>
  );
}

function BoardTitle() {
  const { board } = useContextBoard();
  const toast = useToast();
  const [value, setValue] = useState(board.title);
  useEffect(() => setValue(board.title), [board.title]);
  const isOwner = board.role === "owner";

  async function save() {
    const title = value.trim();
    if (!title || title === board.title) return setValue(board.title);
    try {
      await api("PATCH", `/api/boards/${board.id}`, { title });
    } catch (err) {
      toast(errorMessage(err));
      setValue(board.title);
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      {isOwner ? (
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          maxLength={200}
          className="field-sizing-content max-w-[40vw] min-w-24 rounded-md px-1.5 py-0.5 text-base font-semibold outline-none hover:bg-slate-100 focus:bg-white focus:ring-2 focus:ring-indigo-200"
          aria-label="Board title"
        />
      ) : (
        <h1 className="truncate px-1.5 text-base font-semibold">{board.title}</h1>
      )}
      {board.role !== "owner" && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium capitalize text-slate-600">
          {board.role}
        </span>
      )}
    </div>
  );
}

function AddColumn({ afterId }: { afterId: string | null }) {
  const { board } = useContextBoard();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    setTitle("");
    try {
      await api("POST", `/api/boards/${board.id}/columns`, { title: t, afterId });
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex w-72 shrink-0 items-center gap-1.5 rounded-xl border-2 border-dashed border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-500 hover:border-slate-300 hover:bg-white hover:text-slate-700"
      >
        <Plus size={16} /> Add a list
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="w-72 shrink-0 rounded-xl bg-slate-100 p-2 ring-1 ring-slate-200">
      <input
        autoFocus
        value={title}
        maxLength={60}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        onBlur={() => !title.trim() && setOpen(false)}
        placeholder="List name"
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400"
      />
      <div className="mt-1.5 flex gap-1">
        <button
          type="submit"
          className="rounded-md bg-indigo-600 px-2.5 py-1 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Add list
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
