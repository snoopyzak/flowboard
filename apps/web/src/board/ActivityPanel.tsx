import { X } from "lucide-react";
import type { Activity } from "@flowboard/shared";
import { Avatar } from "../components/Avatar";
import { Spinner } from "../components/ui";
import { relativeTime } from "../lib/format";

export function ActivityPanel({ activity, onClose }: { activity: Activity[] | null; onClose: () => void }) {
  return (
    <aside className="animate-fade flex w-80 shrink-0 flex-col border-l border-white/40 bg-white/75 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/70">
      <div className="flex items-center justify-between border-b border-slate-900/5 px-4 py-3 dark:border-white/10">
        <h2 className="font-display text-sm font-semibold">Activity</h2>
        <button
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-900/5 dark:hover:bg-white/10"
          aria-label="Close activity"
        >
          <X size={16} />
        </button>
      </div>
      <div className="board-scroll flex-1 overflow-y-auto px-4 py-3">
        {!activity ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : activity.length === 0 ? (
          <p className="text-sm text-slate-400">Nothing yet.</p>
        ) : (
          <ul className="space-y-4">
            {activity.map((a) => (
              <li key={a.id} className="flex gap-2.5 text-sm">
                <Avatar user={a.actor} size="xs" />
                <div className="min-w-0">
                  <p className="text-slate-700 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-white">{a.actor.name}</span>{" "}
                    {a.summary}
                  </p>
                  <p className="text-xs text-slate-400">{relativeTime(a.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
