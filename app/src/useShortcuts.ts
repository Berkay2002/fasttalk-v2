import { useEffect, useRef } from "react";
import { toast } from "./components/Overlay";
import { getPrefs } from "./prefs";
import { combos, keysOf, type Command } from "./shortcuts";

export function useShortcuts(commands: Command[]) {
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        // AltGr types characters on many keyboards and looks like Ctrl+Alt.
        e.getModifierState("AltGraph") ||
        document.querySelector("dialog[open]")
      )
        return;
      const pressed = combos(e);
      const found = latest.current.find((c) =>
        keysOf(c, getPrefs().keys).some((k) => pressed.includes(k)),
      );
      if (!found) return;
      e.preventDefault();
      if (typeof found.off === "string") toast(found.off);
      else if (!found.off) found.run();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
}
