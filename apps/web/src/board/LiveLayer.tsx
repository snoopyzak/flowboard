// Other people's cursors and the emoji bursts flying over the board.
import { useCallback, useEffect, useRef, useState } from "react";
import { REACTIONS } from "@flowboard/shared/constants";
import type { CursorUser } from "@flowboard/shared";
import { Cursor } from "../pages/Landing";

interface RemoteCursor {
  user: CursorUser;
  x: number;
  y: number;
  at: number;
}
interface Burst {
  id: number;
  emoji: string;
  x: number;
  y: number;
  dx: number;
  rot: number;
}

const STALE_MS = 10_000;
let burstId = 0;

export function useLiveLayer() {
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});
  const [bursts, setBursts] = useState<Burst[]>([]);

  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setCursors((cs) => {
        const live = Object.entries(cs).filter(([, c]) => now - c.at < STALE_MS);
        return live.length === Object.keys(cs).length ? cs : Object.fromEntries(live);
      });
    }, 2000);
    return () => clearInterval(t);
  }, []);

  const moveCursor = useCallback((user: CursorUser, x: number | null, y: number | null) => {
    setCursors((cs) => {
      if (x === null || y === null) {
        if (!cs[user.id]) return cs;
        const { [user.id]: _, ...rest } = cs;
        return rest;
      }
      return { ...cs, [user.id]: { user, x, y, at: Date.now() } };
    });
  }, []);

  const addBurst = useCallback((emoji: string, x: number, y: number) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A handful of copies with random drift reads as a "burst".
    const copies = Array.from({ length: 5 }, () => ({
      id: ++burstId,
      emoji,
      x: x + (Math.random() - 0.5) * 30,
      y,
      dx: (Math.random() - 0.5) * 120,
      rot: (Math.random() - 0.5) * 50,
    }));
    setBursts((b) => [...b.slice(-40), ...copies]);
    setTimeout(() => setBursts((b) => b.filter((x) => !copies.includes(x))), 1900);
  }, []);

  return { cursors, bursts, moveCursor, addBurst };
}

export function LiveLayer({ cursors, bursts }: { cursors: Record<string, RemoteCursor>; bursts: Burst[] }) {
  return (
    <>
      {Object.values(cursors).map((c) => (
        <Cursor
          key={c.user.id}
          color={c.user.color}
          name={c.user.name.split(" ")[0]!}
          className="transition-transform duration-100 ease-linear"
          style={{ transform: `translate(${c.x}px, ${c.y}px)` }}
        />
      ))}
      {bursts.map((b) => (
        <span
          key={b.id}
          className="burst pointer-events-none absolute z-40 text-3xl select-none"
          style={{ left: b.x, top: b.y, ["--dx" as string]: `${b.dx}px`, ["--rot" as string]: `${b.rot}deg` }}
        >
          {b.emoji}
        </span>
      ))}
    </>
  );
}

/** Floating bar to send an emoji burst to everyone on the board (keys 1-8). */
export function ReactionDock({ onSend }: { onSend: (emoji: string) => void }) {
  const last = useRef(0);
  const send = useCallback(
    (emoji: string) => {
      const now = Date.now();
      if (now - last.current < 250) return;
      last.current = now;
      onSend(emoji);
    },
    [onSend],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [role=dialog]")) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < REACTIONS.length) send(REACTIONS[i]!);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [send]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center">
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-2xl bg-white/80 p-1.5 shadow-xl ring-1 ring-white/70 backdrop-blur-xl dark:bg-slate-900/80 dark:ring-white/10">
        {REACTIONS.map((emoji, i) => (
          <button
            key={emoji}
            onClick={() => send(emoji)}
            title={`Send ${emoji} to everyone (${i + 1})`}
            className="rounded-xl px-2 py-1 text-xl transition duration-150 ease-[var(--ease-spring)] hover:-translate-y-1 hover:scale-125 hover:bg-slate-900/5 active:scale-95 dark:hover:bg-white/10"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
