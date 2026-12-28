import { os, type Os } from "./platform.ts";

export type Command = {
  id: string;
  title: string;
  group: string;
  keys?: string[]; // The first one is shown.
  off?: string | boolean; // Why it can't run now.
  hidden?: boolean; // Only a shortcut, such as "Go to chat 3".
  run: () => void;
};
type KeyLike = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;
const codes: Record<string, string> = {
  BracketLeft: "[",
  BracketRight: "]",
  Slash: "/",
  Comma: ",",
  Period: ".",
  Minus: "-",
  Equal: "=",
};
const names: Record<string, string> = { " ": "Space", "+": "=" };

// Every way to write what was pressed, the best one first. Signs sit on different
// keys, some behind Shift, so the character comes before its place on a US keyboard.
export function combos(e: KeyLike, system: Os = os): string[] {
  const mac = system === "macos";
  if (["Control", "Shift", "Alt", "Meta", "AltGraph"].includes(e.key))
    return [];
  const write = (key: string, shift: boolean) =>
    [
      (mac ? e.metaKey : e.ctrlKey) && "Mod",
      mac && e.ctrlKey && "Ctrl",
      e.altKey && "Alt",
      shift && "Shift",
      key,
    ]
      .filter(Boolean)
      .join("+");
  const letter = e.code.match(/^(?:Key|Digit)(.)$/)?.[1];
  // Option types other characters on a Mac, so a letter is read by its key.
  const key =
    /^[a-z]$/i.test(e.key) || (!letter && e.key.length > 1)
      ? e.key.length > 1
        ? e.key
        : e.key.toUpperCase()
      : (letter ?? codes[e.code] ?? names[e.key] ?? e.key);
  const out = [write(key, e.shiftKey)];
  const typed = names[e.key] ?? e.key;
  if (Object.values(codes).includes(typed)) out.unshift(write(typed, false));
  return out;
}
const glyphs: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Enter: "↵",
  Escape: "Esc",
};
export function showKeys(combo: string, system: Os = os) {
  const parts = combo.split("+").map((p) => glyphs[p] ?? p);
  if (system !== "macos")
    return parts.map((p) => ({ Mod: "Ctrl", "↵": "Enter" })[p] ?? p).join("+");
  const signs = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Mod: "⌘" };
  return (
    Object.entries(signs)
      .filter(([name]) => parts.includes(name))
      .map(([, sign]) => sign)
      .join("") + parts.filter((p) => !(p in signs)).join("")
  );
}
// What a command listens to, once the user's own choices are applied.
export const keysOf = (c: Command, own: Record<string, string>) =>
  c.id in own ? (own[c.id] ? [own[c.id]] : []) : (c.keys ?? []);
export const usable = (combo: string) =>
  /^(Mod|Ctrl|Alt)\+/.test(combo) || /^(Shift\+)?F\d+$/.test(combo);
export function findCommand(
  commands: Command[],
  e: KeyLike,
  own: Record<string, string>,
) {
  for (const combo of combos(e)) {
    const found = commands.find((c) => keysOf(c, own).includes(combo));
    if (found) return found;
  }
}
