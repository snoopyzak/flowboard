export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

export function relativeTime(iso: string, now = Date.now()) {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Days from today to a YYYY-MM-DD date (negative = overdue). */
export function daysUntil(date: string, today = new Date()) {
  const [y, m, d] = date.split("-").map(Number);
  const due = Date.UTC(y!, m! - 1, d!);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due - now) / 86_400_000);
}

export function formatDue(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export const LABEL_STYLES: Record<string, string> = {
  bug: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  feature: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  design: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/20 dark:text-fuchsia-300",
  research: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
  urgent: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  chore: "bg-slate-200 text-slate-700 dark:bg-slate-600/40 dark:text-slate-300",
};
