import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { gap, marks, seen, share } from "./marks";
import type { Turn } from "./Message";

// Adapted from the timeline minimap in T3 Code (MIT, see THIRD-PARTY-NOTICES.md).
// Marks grow near the pointer, those in view are darker, and pointing at one
// shows what you asked and what came back.
const left = 32;
const nothing = { from: -1, to: -1, now: -1, end: false, room: 0, gutter: 0 };
export function Rail({
  turns,
  inside,
}: {
  turns: Turn[];
  inside: React.RefObject<HTMLElement | null>;
}) {
  const items = useMemo(() => marks(turns), [turns]);
  const rail = useRef<HTMLElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [seenLast, setView] = useState(nothing);
  useEffect(() => {
    const el = inside.current;
    if (!el || items.length < 2) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const box = el.getBoundingClientRect();
      const rows = new Map(
        Array.from(el.querySelectorAll<HTMLElement>("[data-turn]"), (row) => [
          row.dataset.turn,
          row,
        ]),
      );
      const tops = items.map(
        (i) => rows.get(i.id)?.getBoundingClientRect().top ?? box.top,
      );
      const next = {
        ...seen(tops, box.top, box.bottom),
        end: el.scrollHeight - el.scrollTop - el.clientHeight <= 1,
        room: rail.current?.clientHeight ?? 0,
        gutter: Math.round(parseFloat(getComputedStyle(el).paddingLeft)),
      };
      setView((old) =>
        JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    el.addEventListener("scroll", soon, { passive: true });
    const size = new ResizeObserver(soon);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", soon);
      size.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [items, inside]);
  if (items.length < 2) return null;

  const last = items.length - 1;
  // Another chat can be shorter than the one this was measured in.
  const view = { ...seenLast, now: Math.min(seenLast.now, last) };
  const active = at === null ? null : Math.min(at, last);
  // Two pixels each: closer than five and neighbours run together.
  const room = view.room
    ? Math.min(items.length, Math.max(2, Math.floor(view.room / 5) + 1))
    : items.length;
  const lit = (i: number) => i >= view.from && i <= view.to;
  const strips = Array.from({ length: room }, () => false);
  items.forEach((_, i) => {
    if (lit(i)) strips[share(i, items.length, room)] = true;
  });
  const near = active === null ? null : share(active, items.length, room);
  const go = (i: number) => {
    const el = inside.current;
    const row = el?.querySelector(`[data-turn="${items[i]?.id}"]`);
    if (!el || !row) return;
    el.scrollTo({
      top:
        el.scrollTop +
        row.getBoundingClientRect().top -
        el.getBoundingClientRect().top -
        gap,
      behavior: document.documentElement.matches("[data-calm]")
        ? "instant"
        : "smooth",
    });
  };
  const under = (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const part = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    return Math.round(part * last);
  };
  const wide = view.gutter >= left + 14;
  return (
    <nav
      ref={rail}
      className={"rail" + (wide ? "" : " tight")}
      aria-label="Your messages"
      style={
        {
          "--rail": last * 8 + "px",
          "--reach":
            (wide
              ? Math.min(40, view.gutter - left)
              : Math.min(8, view.gutter)) + "px",
        } as React.CSSProperties
      }
      // It lies beside the chat, so it passes the wheel on.
      onWheel={(e) => inside.current?.scrollBy(0, e.deltaY)}
    >
      <button
        type="button"
        className="quiet icon"
        title="Previous message"
        aria-label="Previous message"
        disabled={view.now < 1}
        onClick={() => go(view.now - 1)}
      >
        <ChevronUp />
      </button>
      <button
        type="button"
        className="marks"
        aria-label={
          "Go to: " + (items[active ?? Math.max(0, view.now)].ask || "Message")
        }
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={(e) => setAt(under(e))}
        onMouseLeave={() => setAt(null)}
        onFocus={() => setAt((old) => old ?? Math.max(0, view.now))}
        onBlur={() => setAt(null)}
        onClick={(e) => go(e.detail ? under(e) : (active ?? view.now))}
        onKeyDown={(e) => {
          const now = active ?? view.now;
          const to = {
            ArrowDown: Math.min(last, now + 1),
            ArrowUp: Math.max(0, now - 1),
            Home: 0,
            End: last,
          }[e.key];
          if (e.key === "Escape" && at !== null) setAt(null);
          else if (to !== undefined) setAt(to);
          else return;
          e.preventDefault();
        }}
      >
        {strips.map((on, i) => (
          <i
            key={i}
            className={on ? "on" : ""}
            data-near={near === null ? undefined : Math.abs(i - near)}
            style={{ top: (i / (room - 1)) * 100 + "%" }}
          />
        ))}
      </button>
      <button
        type="button"
        className="quiet icon"
        title="Next message"
        aria-label="Next message"
        disabled={view.end || view.now >= last}
        onClick={() => go(view.now + 1)}
      >
        <ChevronDown />
      </button>
      {active !== null && (
        <span className="peek" style={{ top: (active / last) * 100 + "%" }}>
          <b>{items[active].ask || "Message"}</b>
          {items[active].answer && <span>{items[active].answer}</span>}
        </span>
      )}
    </nav>
  );
}
