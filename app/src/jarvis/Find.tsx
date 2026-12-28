import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";

// Marks matches without touching the page, where the webview can.
type Registry = Map<string, unknown>;
const marks = (CSS as unknown as { highlights?: Registry }).highlights;
const Mark = (
  globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }
).Highlight;

export function Find({
  inside,
  changed,
  close,
}: {
  inside: RefObject<HTMLElement | null>;
  changed: unknown; // New messages search again.
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Range[]>([]);
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const q = query.toLowerCase();
    const ranges: Range[] = [];
    if (q && inside.current) {
      const walk = document.createTreeWalker(
        inside.current,
        NodeFilter.SHOW_TEXT,
      );
      while (walk.nextNode() && ranges.length < 500) {
        const node = walk.currentNode as Text;
        if (
          !node.parentElement?.closest(
            ".turn :is(p, li, td, th, h1, h2, h3, pre)",
          )
        )
          continue;
        const text = node.data.toLowerCase();
        for (
          let i = text.indexOf(q);
          i >= 0;
          i = text.indexOf(q, i + q.length)
        ) {
          const range = new Range();
          range.setStart(node, i);
          range.setEnd(node, Math.min(node.length, i + q.length));
          ranges.push(range);
        }
      }
    }
    setFound(ranges);
    setAt(Math.max(0, ranges.length - 1));
  }, [query, changed]);
  useEffect(() => {
    const now = found[at];
    if (marks && Mark) {
      marks.set("find", new Mark(...found));
      if (now) marks.set("find-now", new Mark(now));
      else marks.delete("find-now");
    }
    const box = inside.current;
    if (now && box) {
      // A match in folded steps has no place on screen until they open.
      now.startContainer.parentElement
        ?.closest("details")
        ?.setAttribute("open", "");
      box.scrollTop +=
        now.getBoundingClientRect().top -
        box.getBoundingClientRect().top -
        box.clientHeight / 3;
    }
    return () => {
      marks?.delete("find");
      marks?.delete("find-now");
    };
  }, [found, at]);
  const step = (by: number) =>
    found.length && setAt((at + by + found.length) % found.length);
  return (
    <div className="find-bar" role="search">
      <input
        autoFocus
        ref={field}
        aria-label="Find in chat"
        placeholder="Find in chat"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") step(e.shiftKey ? 1 : -1);
          else if (e.key === "Escape") close();
          else return;
          e.preventDefault();
        }}
      />
      <small aria-live="polite">
        {query && (found.length ? at + 1 + " / " + found.length : "0 results")}
      </small>
      <button
        className="quiet icon"
        title={"Previous\tEnter"}
        aria-label="Previous result"
        disabled={!found.length}
        onClick={() => step(-1)}
      >
        <ChevronUp />
      </button>
      <button
        className="quiet icon"
        title={"Next\tShift+Enter"}
        aria-label="Next result"
        disabled={!found.length}
        onClick={() => step(1)}
      >
        <ChevronDown />
      </button>
      <button
        className="quiet icon"
        title={"Close\tEscape"}
        aria-label="Close find"
        onClick={close}
      >
        <X />
      </button>
    </div>
  );
}
