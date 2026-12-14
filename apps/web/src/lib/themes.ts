import type { Cover, Theme } from "@flowboard/shared";

export const THEME_INFO: Record<Theme, { name: string; className: string; swatch: string }> = {
  aurora: {
    name: "Aurora",
    className: "theme-aurora",
    swatch: "from-indigo-500 via-fuchsia-500 to-cyan-400",
  },
  sunset: { name: "Sunset", className: "theme-sunset", swatch: "from-amber-400 via-rose-500 to-violet-600" },
  ocean: { name: "Ocean", className: "theme-ocean", swatch: "from-cyan-400 via-sky-500 to-blue-800" },
  forest: {
    name: "Forest",
    className: "theme-forest",
    swatch: "from-lime-400 via-emerald-600 to-emerald-900",
  },
  candy: { name: "Candy", className: "theme-candy", swatch: "from-pink-200 via-indigo-200 to-emerald-200" },
  midnight: {
    name: "Midnight",
    className: "theme-midnight",
    swatch: "from-slate-700 via-slate-900 to-black",
  },
  paper: { name: "Paper", className: "theme-paper", swatch: "from-slate-100 via-slate-200 to-slate-300" },
};

export const COVER_STYLES: Record<Cover, string> = {
  red: "bg-gradient-to-r from-rose-400 to-red-500",
  orange: "bg-gradient-to-r from-amber-400 to-orange-500",
  yellow: "bg-gradient-to-r from-yellow-300 to-amber-400",
  green: "bg-gradient-to-r from-lime-400 to-emerald-500",
  teal: "bg-gradient-to-r from-teal-300 to-cyan-500",
  blue: "bg-gradient-to-r from-sky-400 to-blue-600",
  violet: "bg-gradient-to-r from-violet-400 to-purple-600",
  pink: "bg-gradient-to-r from-pink-400 to-fuchsia-500",
};

export const BOARD_EMOJIS = [
  "📋",
  "🚀",
  "🌴",
  "🎮",
  "🏠",
  "📚",
  "🎨",
  "💡",
  "🧪",
  "🎯",
  "🍕",
  "✈️",
  "💼",
  "🎉",
  "🌱",
  "🛠️",
];

/** Lists whose name looks like "done": moving a card there throws confetti. */
export const isDoneColumn = (title: string) =>
  /\b(done|complete[d]?|finished|shipped|closed)\b|✅/i.test(title);
