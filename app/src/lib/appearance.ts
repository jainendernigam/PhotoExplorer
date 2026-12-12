// App look: colour theme, layout and side pane, remembered on this PC.
import { useSyncExternalStore } from "react";

export type AppTheme = "dark" | "light" | "midnight";
export type AppLayout = "gallery";
export type Appearance = { theme: AppTheme; layout: AppLayout; sideClosed: boolean; intro: boolean; tune: boolean; strip: boolean };

export const THEMES: [AppTheme, string][] = [
  ["dark", "Dark"], ["light", "Light"], ["midnight", "Midnight"],
];
const COLORFUL: AppTheme[] = ["midnight"];
const DARK: AppTheme[] = ["dark", "midnight"];
export const LAYOUTS: [AppLayout, string][] = [["gallery", "Gallery"]];
// Colour dots shown on the Look button for each theme.
export const SWATCH: Record<AppTheme, string[]> = {
  dark: ["#171717", "#38bdf8"], light: ["#ffffff", "#2563eb"],
  midnight: ["#0f172a", "#3b82f6"],
};

const KEY = "pe.appearance";
let current: Appearance = load();
const listeners = new Set<() => void>();

function load(): Appearance {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return {
      theme: THEMES.some(([t]) => t === v.theme) ? v.theme : "dark",
      layout: LAYOUTS.some(([l]) => l === v.layout) ? v.layout : "gallery",
      sideClosed: v.sideClosed === true,
      intro: v.intro !== false,
      tune: v.tune !== false,
      strip: v.strip !== false,
    };
  } catch {
    return { theme: "dark", layout: "gallery", sideClosed: false, intro: true, tune: true, strip: true };
  }
}

function apply(a: Appearance): void {
  const el = document.documentElement;
  el.dataset.theme = a.theme;
  el.dataset.tone = DARK.includes(a.theme) ? "dark" : "light";
  if (COLORFUL.includes(a.theme)) el.dataset.colorful = ""; else delete el.dataset.colorful;
  delete el.dataset.multi;
}
apply(current);

export function setAppearance(change: Partial<Appearance>): void {
  current = { ...current, ...change };
  apply(current);
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* not saved; fine */ }
  listeners.forEach((f) => f());
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (f) => { listeners.add(f); return () => listeners.delete(f); },
    () => current,
  );
}
