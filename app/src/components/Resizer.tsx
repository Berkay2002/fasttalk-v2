import { useRef } from "react";
import { defaults, getPrefs, setPrefs } from "../prefs";

const limits = { nav: [220, 420], side: [340, 900] } as const;

// The edge of a panel. Drag it, use the arrow keys, or double-click to reset.
// Dragging well past the smallest size closes the panel.
export function Resizer({
  panel,
  label,
  close,
}: {
  panel: "nav" | "side";
  label: string;
  close: () => void;
}) {
  const from = useRef<{ x: number; width: number } | null>(null);
  const [min, max] = limits[panel];
  const sign = panel === "nav" ? 1 : -1;
  const set = (width: number) =>
    setPrefs({ [panel]: Math.round(Math.min(max, Math.max(min, width))) });
  return (
    <div
      className="resizer"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={getPrefs()[panel]}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = e.currentTarget.parentElement!.getBoundingClientRect();
        from.current = { x: e.clientX, width: box.width };
      }}
      onPointerMove={(e) => {
        const start = from.current;
        if (!start) return;
        const width = start.width + (e.clientX - start.x) * sign;
        if (width < min - 90) {
          from.current = null;
          close();
        } else set(width);
      }}
      onPointerUp={() => (from.current = null)}
      onPointerCancel={() => (from.current = null)}
      onDoubleClick={() => setPrefs({ [panel]: defaults[panel] })}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (!step) return;
        e.preventDefault();
        set(getPrefs()[panel] + step * sign);
      }}
    />
  );
}
