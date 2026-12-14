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
import { Activity as ActivityIcon, ChevronLeft, Paintbrush, Plus, Search, Share2, X } from "lucide-react";
import { LABELS } from "@flowboard/shared/constants";
import type { Activity, Board, Card, Column, Comment, ServerEnvelope } from "@flowboard/shared";
import { ApiError, api, clientId, errorMessage } from "../lib/api";
import { celebrate } from "../lib/confetti";
import { THEME_INFO, isDoneColumn } from "../lib/themes";
import { EmojiChoices, ThemeSwatches } from "../components/ThemePicker";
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
import { ShareDialog } from "./ShareDialog";
import { GLASS } from "./ColumnView";
import { LiveLayer, ReactionDock, useLiveLayer } from "./LiveLayer";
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
  const [showShare, setShowShare] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("");
  const [mine, setMine] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const commentSubs = useRef(new Set<(c: Comment) => void>());
  const live = useLiveLayer();
  const mainRef = useRef<HTMLElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null); // our cursor, in board coordinates
  const lastCursorSent = useRef(0);
  const cursorPositions = useRef<Record<string, { x: number; y: number }>>({});

  /** Confetti from a card's position on screen (after it has rendered there). */
  const celebrateCard = useCallback((cardId: string) => {
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-card="${cardId}"]`);
      const r = el?.getBoundingClientRect();
      celebrate(r ? r.left + r.width / 2 : undefined, r ? r.top + r.height / 2 : undefined);
    });
  }, []);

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
      case "cursor":
        if (e.x !== null && e.y !== null) cursorPositions.current[e.user.id] = { x: e.x, y: e.y };
        else delete cursorPositions.current[e.user.id];
        return live.moveCursor(e.user, e.x, e.y);
      case "burst": {
        const at = cursorPositions.current[e.user.id] ?? viewCenter();
        return live.addBurst(e.emoji, at.x, at.y);
      }
      case "card.upserted": {
        // Someone else finished a card: celebrate with them.
        const before = board?.cards.find((c) => c.id === e.card.id);
        const into = board?.columns.find((c) => c.id === e.card.columnId);
        const from = board?.columns.find((c) => c.id === before?.columnId);
        if (
          env.clientId !== clientId &&
          before &&
          before.columnId !== e.card.columnId &&
          e.card.version > before.version &&
          into &&
          isDoneColumn(into.title) &&
          !(from && isDoneColumn(from.title))
        ) {
          celebrateCard(e.card.id);
        }
        break;
      }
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

  function viewCenter() {
    const m = mainRef.current;
    return m
      ? { x: m.scrollLeft + m.clientWidth / 2, y: m.scrollTop + m.clientHeight - 90 }
      : { x: 400, y: 400 };
  }

  function toBoard(e: React.PointerEvent) {
    const m = mainRef.current!;
    const r = m.getBoundingClientRect();
    return { x: e.clientX - r.left + m.scrollLeft, y: e.clientY - r.top + m.scrollTop };
  }

  function onPointerMove(e: React.PointerEvent) {
    if (e.pointerType === "touch") return;
    pointer.current = toBoard(e);
    const now = Date.now();
    if (now - lastCursorSent.current < 50) return;
    lastCursorSent.current = now;
    send({ type: "cursor", ...pointer.current });
  }

  function onPointerLeave() {
    pointer.current = null;
    send({ type: "cursor", x: null, y: null });
  }

  const sendBurst = useCallback(
    (emoji: string) => {
      const at = pointer.current ?? viewCenter();
      live.addBurst(emoji, at.x, at.y);
      send({ type: "burst", emoji });
    },
    [send, live.addBurst],
  );

  const toggleReaction = useCallback(
    async (card: Card, emoji: string) => {
      try {
        const res = await api<{ card: Card }>("POST", `/api/cards/${card.id}/reactions`, { emoji });
        dispatch({ type: "cardSaved", card: res.card });
      } catch (err) {
        toast(errorMessage(err));
      }
    },
    [toast],
  );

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
          <p className="text-sm text-slate-500 dark:text-slate-400">
            It was deleted, or you don't have access to it.
          </p>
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
    const into = columns.find((c) => c.id === column);
    const from = columns.find((c) => c.id === card.columnId);
    if (column !== card.columnId && into && isDoneColumn(into.title) && !(from && isDoneColumn(from.title))) {
      celebrateCard(id);
    }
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
    toggleReaction: (card, emoji) => void toggleReaction(card, emoji),
    openCard: (c) => setParams({ card: c.id }),
  };

  const dragged = drag?.type === "card" ? cardById.get(drag.id) : null;
  const draggedColumn = drag?.type === "column" ? columns.find((c) => c.id === drag.id) : null;

  const base =
    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition backdrop-blur-md";
  const off =
    "bg-white/70 text-slate-700 ring-1 ring-white/60 hover:bg-white/90 dark:bg-slate-900/60 dark:text-slate-200 dark:ring-white/10 dark:hover:bg-slate-900/80";
  const on =
    "bg-indigo-600 text-white ring-1 ring-indigo-500 shadow-md shadow-indigo-900/20 hover:bg-indigo-500";
  const pill = `${base} ${off}`;
  const pillState = (active: boolean) => `${base} ${active ? on : off}`;

  return (
    <BoardContext.Provider value={ctx}>
      <div className={`theme-bg ${THEME_INFO[board.theme].className} flex h-full flex-col`}>
        <Header glass>
          <Link
            to="/"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-900/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            aria-label="All boards"
          >
            <ChevronLeft size={18} />
          </Link>
          <BoardTitle />
        </Header>

        <div className="relative z-10 flex flex-wrap items-center gap-2 px-4 pt-3">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter cards"
              className={`${pill} w-48 py-1.5 pr-2 pl-8 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-400`}
            />
          </div>
          <select
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className={`${pill} capitalize outline-none`}
            aria-label="Filter by label"
          >
            <option value="">All labels</option>
            {LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <button onClick={() => setMine(!mine)} className={pillState(mine)}>
            Assigned to me
          </button>
          {filtering && (
            <button
              onClick={() => {
                setQuery("");
                setLabel("");
                setMine(false);
              }}
              className={pill}
            >
              <X size={14} /> Clear
            </button>
          )}
          <span className="flex-1" />
          <span className={pill}>
            <StatusPill status={status} />
            {presence.length > 0 && (
              <span className="ml-1" title={`Online: ${presence.map((p) => p.name).join(", ")}`}>
                <AvatarStack users={presence} max={5} size="xs" />
              </span>
            )}
          </span>
          <button onClick={() => setShowActivity(!showActivity)} className={pillState(showActivity)}>
            <ActivityIcon size={14} /> Activity
          </button>
          <button onClick={() => setShowShare(true)} className={pillState(true)}>
            <Share2 size={14} /> Share
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <main
            ref={mainRef}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
            className="board-scroll relative flex min-w-0 flex-1 items-start gap-3 overflow-x-auto p-4 pb-24"
          >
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
              <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }}>
                {dragged ? (
                  <div className="w-68">
                    <CardFace card={dragged} lifted />
                  </div>
                ) : draggedColumn ? (
                  <div className={`w-72 rotate-1 rounded-2xl p-3 shadow-2xl ${GLASS}`}>
                    <p className="font-display text-sm font-semibold">{draggedColumn.title}</p>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
            {canEdit && <AddColumn afterId={columns.at(-1)?.id ?? null} />}
            <LiveLayer cursors={live.cursors} bursts={live.bursts} />
          </main>
          {showActivity && <ActivityPanel activity={activity} onClose={() => setShowActivity(false)} />}
        </div>
        <ReactionDock onSend={sendBurst} />
      </div>
      {openCard && <CardModal key={openCard.id} card={openCard} onClose={() => setParams({})} />}
      {showShare && <ShareDialog onClose={() => setShowShare(false)} />}
    </BoardContext.Provider>
  );
}

function StatusPill({ status }: { status: SocketStatus }) {
  const s = {
    live: { dot: "bg-emerald-500", text: "Live", cls: "text-emerald-700 dark:text-emerald-400" },
    connecting: { dot: "bg-slate-400 animate-pulse", text: "Connecting", cls: "text-slate-500" },
    offline: {
      dot: "bg-amber-500 animate-pulse",
      text: "Reconnecting",
      cls: "text-amber-700 dark:text-amber-400",
    },
  }[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.cls}`}
      title="Real-time connection"
    >
      <span className="relative flex h-2 w-2">
        {status === "live" && (
          <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60" />
        )}
        <span className={`relative h-2 w-2 rounded-full ${s.dot}`} />
      </span>
      {s.text}
    </span>
  );
}

function BoardTitle() {
  const { board } = useContextBoard();
  const toast = useToast();
  const [value, setValue] = useState(board.title);
  const [open, setOpen] = useState(false);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => setValue(board.title), [board.title]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !pop.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const isOwner = board.role === "owner";

  async function update(changes: { title?: string; theme?: string; emoji?: string }) {
    try {
      await api("PATCH", `/api/boards/${board.id}`, changes);
    } catch (err) {
      toast(errorMessage(err));
      setValue(board.title);
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="text-xl">{board.emoji}</span>
      {isOwner ? (
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => {
            const title = value.trim();
            if (!title || title === board.title) setValue(board.title);
            else void update({ title });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          maxLength={200}
          className="field-sizing-content max-w-[40vw] min-w-24 rounded-lg bg-transparent px-1.5 py-0.5 font-display text-lg font-bold outline-none hover:bg-slate-900/5 focus:bg-white focus:ring-2 focus:ring-indigo-300 dark:hover:bg-white/10 dark:focus:bg-slate-900"
          aria-label="Board title"
        />
      ) : (
        <h1 className="truncate px-1.5 font-display text-lg font-bold">{board.title}</h1>
      )}
      {isOwner && (
        <div className="relative" ref={pop}>
          <button
            onClick={() => setOpen(!open)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-900/5 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            title="Background and icon"
            aria-label="Change background and icon"
          >
            <Paintbrush size={16} />
          </button>
          {open && (
            <div className="animate-pop absolute top-full left-0 z-40 mt-2 w-80 rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
              <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Background</p>
              <ThemeSwatches value={board.theme} onChange={(theme) => void update({ theme })} />
              <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Icon</p>
              <EmojiChoices value={board.emoji} onChange={(emoji) => void update({ emoji })} />
            </div>
          )}
        </div>
      )}
      {board.role !== "owner" && (
        <span className="rounded-full bg-slate-900/5 px-2 py-0.5 text-xs font-semibold text-slate-600 capitalize dark:bg-white/10 dark:text-slate-300">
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
        className="flex w-72 shrink-0 items-center gap-1.5 rounded-2xl bg-white/30 px-4 py-3 text-sm font-semibold text-slate-800 ring-1 ring-white/50 backdrop-blur-md transition hover:bg-white/50 dark:bg-slate-900/30 dark:text-slate-100 dark:ring-white/10 dark:hover:bg-slate-900/50"
      >
        <Plus size={16} /> Add a list
      </button>
    );
  }
  return (
    <form onSubmit={submit} className={`w-72 shrink-0 rounded-2xl p-2 ${GLASS}`}>
      <input
        autoFocus
        value={title}
        maxLength={60}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        onBlur={() => !title.trim() && setOpen(false)}
        placeholder="List name"
        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800"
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
          className="rounded-md px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
