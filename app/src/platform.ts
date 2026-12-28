import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

export type Os = "windows" | "macos" | "linux";
export type Feature = { id: string; available: boolean; detail: string };

// The webview knows its system before the first paint; the backend answers later.
export const osFrom = (agent: string): Os =>
  /mac os|macintosh/i.test(agent)
    ? "macos"
    : /windows/i.test(agent)
      ? "windows"
      : "linux";
export const os = osFrom(navigator.userAgent);
export const osName = { windows: "Windows", macos: "macOS", linux: "Linux" }[os];

// "Ctrl + Alt + Shift + X" is written ⌃⌥⇧X on a Mac.
export const keys = (combo: string, system: Os = os) =>
  system === "macos"
    ? combo
        .replace("Ctrl", "⌃")
        .replace("Alt", "⌥")
        .replace("Shift", "⇧")
        .replaceAll(" + ", "")
    : combo.replaceAll(" + ", "+");

if (isTauri()) document.documentElement.dataset.os = os;

export function useSupport() {
  const [features, setFeatures] = useState<Feature[]>([]);
  useEffect(() => {
    let live = true;
    invoke<{ features: Feature[] }>("desktop_support")
      .then((s) => live && setFeatures(s.features))
      .catch(() => {}); // An older backend has no such command. Assume nothing is missing.
    return () => {
      live = false;
    };
  }, []);
  // The reason a feature can't be used here, or "" when nothing is known to be wrong.
  const missing = (id: string) => {
    const f = features.find((f) => f.id === id);
    return f && !f.available ? f.detail : "";
  };
  return { features, missing };
}
