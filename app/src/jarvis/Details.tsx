import { useEffect, useRef, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { tokens } from "./capabilities.ts";

// Adapted from the thread details card in T3 Code (MIT, see THIRD-PARTY-NOTICES.md).
// Beside the chat when there is room, otherwise on top of it until you look away.
export function Details({
  over,
  close,
  children,
}: {
  over: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (!over) return;
    // Menus open outside the card, and the header button closes it by itself.
    const press = (e: Event) => {
      const at = e.target as Element;
      if (!ref.current?.contains(at) && !at.closest?.(".menu, .details-open"))
        shut.current();
    };
    document.addEventListener("pointerdown", press);
    return () => document.removeEventListener("pointerdown", press);
  }, [over]);
  return (
    <aside
      className={"details" + (over ? " over" : "")}
      aria-label="Thread details"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !over || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
    >
      {children}
    </aside>
  );
}

export function Line({
  icon,
  label,
  value,
  tip,
  off,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value?: ReactNode; // What it leads to, with an arrow.
  tip?: string;
  off?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="quiet"
      title={tip}
      disabled={off}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
      {value !== undefined && (
        <>
          <small>{value}</small>
          <ChevronRight />
        </>
      )}
    </button>
  );
}

// The words size the row. The select lies on top of them, without its own.
export function Pick({
  icon,
  label,
  tip,
  children,
}: {
  icon: ReactNode;
  label: string;
  tip?: string;
  children: ReactNode;
}) {
  return (
    <div className="source" title={tip}>
      {icon}
      <span aria-hidden>{label}</span>
      <ChevronDown />
      {children}
    </div>
  );
}

export function Context({ used, size }: { used: number; size: number }) {
  const part = Math.round(size ? Math.min(100, (used / size) * 100) : 0);
  const text = "Context: " + part + "% used";
  return (
    <div className="meter" role="img" aria-label={text} title={text}>
      <span>Context</span>
      <i className={part >= 90 ? "full" : part >= 80 ? "high" : ""}>
        {part > 0 && <i style={{ width: `max(${part}%, 6px)` }} />}
      </i>
      <b>
        {tokens(used)} / {tokens(size)}
      </b>
    </div>
  );
}
