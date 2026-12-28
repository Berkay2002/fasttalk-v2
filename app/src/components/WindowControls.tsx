import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { os } from "../platform";

// macOS draws its own buttons over the title row.
export function WindowControls() {
  if (!isTauri() || os === "macos") return null;
  const window = getCurrentWindow();
  return (
    <div className="window-controls">
      <button aria-label="Minimize" onClick={() => void window.minimize()}>
        <svg viewBox="0 0 11 11">
          <path d="M1 5.5h9" />
        </svg>
      </button>
      <button
        aria-label="Maximize"
        onClick={() => void window.toggleMaximize()}
      >
        <svg viewBox="0 0 11 11">
          <rect x="1" y="1" width="9" height="9" rx="1" />
        </svg>
      </button>
      <button
        className="close"
        aria-label="Close window"
        onClick={() => void window.close()}
      >
        <svg viewBox="0 0 11 11">
          <path d="m1 1 9 9m0-9-9 9" />
        </svg>
      </button>
    </div>
  );
}
