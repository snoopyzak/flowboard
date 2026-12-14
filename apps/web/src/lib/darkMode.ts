import { useEffect, useState } from "react";

type Mode = "light" | "dark";
const KEY = "flowboard.theme";

function initial(): Mode {
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyMode(mode: Mode = initial()) {
  document.documentElement.classList.toggle("dark", mode === "dark");
}

export function useDarkMode() {
  const [mode, setMode] = useState<Mode>(initial);
  useEffect(() => {
    applyMode(mode);
  }, [mode]);
  return {
    dark: mode === "dark",
    toggle: () =>
      setMode((m) => {
        const next = m === "dark" ? "light" : "dark";
        localStorage.setItem(KEY, next);
        return next;
      }),
  };
}
