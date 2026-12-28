import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { showKeys } from "../shortcuts";

export type Entry = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  keys?: string;
  off?: string | boolean;
  run: () => void;
};
// One field that finds a chat, a project, a setting or anything the app can do.
export function CommandMenu({
  find,
  placeholder,
  close,
}: {
  find: (query: string) => Entry[];
  placeholder: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [pick, setPick] = useState(0);
  const found = find(query.trim());
  const current = Math.min(pick, found.length - 1);
  useEffect(() => ref.current!.showModal(), []);
  useEffect(() => {
    list.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [current, query]);
  function run(entry?: Entry) {
    if (!entry || entry.off) return;
    // Close first, so the command can move the focus or open its own dialog.
    ref.current!.close();
    entry.run();
  }
  return (
    <dialog
      className="command"
      ref={ref}
      aria-label="Command menu"
      onClose={close}
      onClick={(e) => e.target === ref.current && ref.current!.close()}
    >
      <div className="query">
        <Search />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="commands"
          aria-activedescendant={
            found[current] ? "command-" + current : undefined
          }
          aria-label={placeholder}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPick(0);
          }}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && found.length)
              setPick((current + step + found.length) % found.length);
            else if (e.key === "Enter" && !e.nativeEvent.isComposing)
              run(found[current]);
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <div className="found" role="listbox" id="commands" ref={list}>
        {found.map((entry, i) => (
          <div key={entry.id} role="presentation">
            {entry.group !== found[i - 1]?.group && <h3>{entry.group}</h3>}
            <button
              id={"command-" + i}
              role="option"
              tabIndex={-1}
              aria-selected={i === current}
              aria-disabled={!!entry.off || undefined}
              title={typeof entry.off === "string" ? entry.off : undefined}
              onPointerMove={() => setPick(i)}
              onClick={() => run(entry)}
            >
              {entry.icon}
              <span>
                {entry.label}
                {entry.hint && <small>{entry.hint}</small>}
              </span>
              {entry.keys && <kbd>{showKeys(entry.keys)}</kbd>}
            </button>
          </div>
        ))}
        {!found.length && <p>No matches</p>}
      </div>
    </dialog>
  );
}
