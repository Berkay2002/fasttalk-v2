import { useSyncExternalStore } from "react";
import type { Known } from "./jarvis/capabilities.ts";

// How FastTalk looks and feels on this computer. Nothing private lives here,
// so it is plain local storage and is ready before the first paint.
export type Look = { bg: string; ink: string; accent: string; k: number };
export type Prefs = {
  mode: "system" | "light" | "dark";
  dark: Look;
  light: Look;
  uiFont: string;
  codeFont: string;
  size: number;
  codeSize: number;
  pointer: boolean;
  motion: "system" | "on" | "off";
  wrap: boolean;
  marks: "color" | "signs";
  followUp: "queue" | "steer";
  send: "enter" | "mod";
  details: boolean; // The thread details card.
  attention: boolean;
  told: boolean; // That chats are not kept unless you ask.
  group: "project" | "list";
  sort: "at" | "created";
  closed: string[]; // Projects folded shut in the sidebar.
  nav: number;
  side: number;
  keys: Record<string, string>; // Command id to its own shortcut, "" for none.
  models: Record<string, Known>; // By agent, so a new chat shows and keeps them.
};
export const defaults: Prefs = {
  mode: "system",
  dark: { bg: "#181818", ink: "#ffffff", accent: "#3a83f7", k: 1 },
  light: { bg: "#ffffff", ink: "#1a1c1f", accent: "#3a83f7", k: 1 },
  uiFont: "",
  codeFont: "",
  size: 14,
  codeSize: 12.5,
  pointer: false,
  motion: "system",
  wrap: false,
  marks: "color",
  followUp: "queue",
  send: "enter",
  details: true,
  attention: true,
  told: false,
  group: "project",
  sort: "at",
  closed: [],
  nav: 260,
  side: 400,
  keys: {},
  models: {},
};
type Preset = Record<
  "dark" | "light",
  [bg: string, ink: string, accent: string]
>;
export const presets: Record<string, Preset> = {
  FastTalk: {
    dark: ["#181818", "#ffffff", "#3a83f7"],
    light: ["#ffffff", "#1a1c1f", "#3a83f7"],
  },
  "Black and white": {
    dark: ["#181818", "#ededed", ""],
    light: ["#ffffff", "#1a1c1f", ""],
  },
  Catppuccin: {
    dark: ["#1e1e2e", "#cdd6f4", "#cba6f7"],
    light: ["#eff1f5", "#4c4f69", "#8839ef"],
  },
  Everforest: {
    dark: ["#2d353b", "#d3c6aa", "#a7c080"],
    light: ["#fdf6e3", "#5c6a72", "#6f7f00"],
  },
  GitHub: {
    dark: ["#0d1117", "#e6edf3", "#4493f8"],
    light: ["#ffffff", "#1f2328", "#0969da"],
  },
  Gruvbox: {
    dark: ["#282828", "#ebdbb2", "#fabd2f"],
    light: ["#fbf1c7", "#3c3836", "#af3a03"],
  },
  Nord: {
    dark: ["#2e3440", "#d8dee9", "#88c0d0"],
    light: ["#eceff4", "#2e3440", "#4c6a94"],
  },
  One: {
    dark: ["#282c34", "#d7dae0", "#61afef"],
    light: ["#fafafa", "#383a42", "#3a66d6"],
  },
  "Rosé Pine": {
    dark: ["#191724", "#e0def4", "#ebbcba"],
    light: ["#faf4ed", "#575279", "#a5505a"],
  },
  Solarized: {
    dark: ["#002b36", "#c3cfcf", "#2aa198"],
    light: ["#fdf6e3", "#4a5f66", "#1f73b0"],
  },
  "Tokyo Night": {
    dark: ["#1a1b26", "#c0caf5", "#7aa2f7"],
    light: ["#e6e7ed", "#343b58", "#2959aa"],
  },
};
const hex = (v: unknown) => typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
const between = (v: unknown, low: number, high: number, or: number) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(high, Math.max(low, v))
    : or;

// Saved or pasted by hand, so every value is checked before it is used.
export function readLook(v: unknown, or: Look): Look {
  const l = (v ?? {}) as Partial<Look>;
  return {
    bg: hex(l.bg) ? l.bg! : or.bg,
    ink: hex(l.ink) ? l.ink! : or.ink,
    accent: l.accent === "" || hex(l.accent) ? l.accent! : or.accent,
    k: between(l.k, 0.5, 2, or.k),
  };
}
export function readPrefs(text: string | null): Prefs {
  let p: Partial<Prefs> = {};
  try {
    p = JSON.parse(text ?? "{}") ?? {};
  } catch {
    // An unreadable file only costs the look, so start over.
  }
  const d = defaults;
  const one = <T>(v: unknown, all: readonly T[], or: T) =>
    all.includes(v as T) ? (v as T) : or;
  const flag = (v: unknown, or: boolean) => (typeof v === "boolean" ? v : or);
  const font = (v: unknown) =>
    typeof v === "string"
      ? v.replace(/[^\p{L}\d ,'"-]/gu, "").slice(0, 80)
      : "";
  return {
    mode: one(p.mode, ["system", "light", "dark"], d.mode),
    dark: readLook(p.dark, d.dark),
    light: readLook(p.light, d.light),
    uiFont: font(p.uiFont),
    codeFont: font(p.codeFont),
    size: between(p.size, 11, 20, d.size),
    codeSize: between(p.codeSize, 10, 20, d.codeSize),
    pointer: flag(p.pointer, d.pointer),
    motion: one(p.motion, ["system", "on", "off"], d.motion),
    wrap: flag(p.wrap, d.wrap),
    marks: one(p.marks, ["color", "signs"], d.marks),
    followUp: one(p.followUp, ["queue", "steer"], d.followUp),
    send: one(p.send, ["enter", "mod"], d.send),
    details: flag(p.details, d.details),
    attention: flag(p.attention, d.attention),
    told: flag(p.told, d.told),
    group: one(p.group, ["project", "list"], d.group),
    sort: one(p.sort, ["at", "created"], d.sort),
    closed: Array.isArray(p.closed)
      ? p.closed.filter((v) => typeof v === "string")
      : [],
    nav: between(p.nav, 220, 420, d.nav),
    side: between(p.side, 340, 900, d.side),
    models: Object.fromEntries(
      Object.entries(p.models ?? {}).filter(
        ([, k]) =>
          k?.picked &&
          Array.isArray(k.options) &&
          k.options.every((o) => o?.id && Array.isArray(o.choices)),
      ),
    ),
    keys: Object.fromEntries(
      Object.entries(p.keys ?? {}).filter(([, v]) => typeof v === "string"),
    ),
  };
}
// Dark or light text on top of an accent, whichever reads better.
export function textOn(color: string, strength = 1) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = (parseInt(color.slice(i, i + 2), 16) / 255) * strength;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? "#0d0d0d" : "#ffffff";
}

const store = "fasttalk.look";
const browser = typeof document !== "undefined";
let prefs = readPrefs(browser ? localStorage.getItem(store) : null);
const listeners = new Set<() => void>();
const light = browser ? matchMedia("(prefers-color-scheme: light)") : null;
const calm = browser ? matchMedia("(prefers-reduced-motion: reduce)") : null;
export const scheme = () =>
  prefs.mode === "system" ? (light?.matches ? "light" : "dark") : prefs.mode;
function apply() {
  if (!browser) return;
  const root = document.documentElement;
  const set = (name: string, value: string) =>
    value
      ? root.style.setProperty(name, value)
      : root.style.removeProperty(name);
  const theme = scheme();
  const look = prefs[theme];
  root.dataset.theme = theme;
  root.toggleAttribute("data-pointer", prefs.pointer);
  root.toggleAttribute(
    "data-calm",
    prefs.motion === "system" ? !!calm?.matches : prefs.motion === "on",
  );
  set("--bg", look.bg);
  set("--ink", look.ink);
  set("--k", String(look.k));
  // theme.css draws buttons with 79% of the accent and black.
  root.toggleAttribute("data-plain", !look.accent);
  set("--accent", look.accent);
  set("--on-fill", look.accent && textOn(look.accent, 0.79));
  set("--size", prefs.size + "px");
  set("--code-size", prefs.codeSize + "px");
  set("--ui-font", prefs.uiFont);
  set("--code-font", prefs.codeFont);
  set("--nav", prefs.nav + "px");
  set("--side", prefs.side + "px");
}
export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  localStorage.setItem(store, JSON.stringify(prefs));
  apply();
  listeners.forEach((f) => f());
}
export const getPrefs = () => prefs;
export function usePrefs() {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, getPrefs);
}
// Light or dark, whichever is on screen now.
export const useScheme = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    light?.addEventListener("change", f);
    return () => {
      listeners.delete(f);
      light?.removeEventListener("change", f);
    };
  }, scheme);
apply();
light?.addEventListener("change", apply);
calm?.addEventListener("change", apply);
