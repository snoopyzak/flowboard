import { Check } from "lucide-react";
import { THEMES } from "@flowboard/shared/constants";
import type { Theme } from "@flowboard/shared";
import { BOARD_EMOJIS, THEME_INFO } from "../lib/themes";

export function ThemeSwatches({ value, onChange }: { value: Theme; onChange: (t: Theme) => void }) {
  return (
    <div className="grid grid-cols-7 gap-2">
      {THEMES.map((t) => (
        <button
          type="button"
          key={t}
          title={THEME_INFO[t].name}
          aria-label={`${THEME_INFO[t].name} theme`}
          onClick={() => onChange(t)}
          className={`relative aspect-square rounded-xl bg-gradient-to-br ${THEME_INFO[t].swatch} shadow-sm ring-offset-2 transition hover:scale-105 dark:ring-offset-slate-900 ${
            value === t ? "ring-2 ring-indigo-500" : "ring-1 ring-black/5"
          }`}
        >
          {value === t && (
            <Check size={16} className="absolute inset-0 m-auto text-white drop-shadow" strokeWidth={3} />
          )}
        </button>
      ))}
    </div>
  );
}

export function EmojiChoices({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-1.5">
      {BOARD_EMOJIS.map((e) => (
        <button
          type="button"
          key={e}
          onClick={() => onChange(e)}
          className={`rounded-lg py-1.5 text-xl transition hover:scale-110 hover:bg-slate-100 dark:hover:bg-slate-800 ${
            value === e ? "bg-indigo-50 ring-2 ring-indigo-400 dark:bg-indigo-500/20" : ""
          }`}
        >
          {e}
        </button>
      ))}
    </div>
  );
}
