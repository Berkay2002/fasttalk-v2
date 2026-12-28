import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { FileText, X } from "lucide-react";
import { errorMessage } from "../bridge";
import { usePrefs } from "../prefs";
import { toast } from "../components/Overlay";
import { pictures, readFile, textFile, type Attachment } from "./attachments";

export type Suggestion = {
  label: string;
  hint?: string;
  group: string;
  icon?: ReactNode;
  insert?: string; // Replaces what was typed after / or @.
  run?: () => void;
};
const trigger = (text: string, caret: number) => {
  const slash = text.match(/^\/(\S*)$/);
  if (slash) return { sign: "/" as const, from: 0, query: slash[1] };
  const at = text.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
  if (at)
    return { sign: "@" as const, from: caret - at[1].length - 1, query: at[1] };
};

export function Composer({
  field,
  value,
  set,
  submit,
  stop,
  working,
  disabled,
  limit,
  placeholder,
  slash,
  mentions,
  files,
  setFiles,
  noFiles,
  past,
  top,
  left,
  children,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  value: string;
  set: (text: string) => void;
  submit: (other: boolean) => void; // Other: queue instead of steer, or back.
  stop: () => void;
  working: boolean;
  disabled: boolean;
  limit: number;
  placeholder: string;
  slash: Suggestion[];
  mentions: Suggestion[];
  files: Attachment[];
  setFiles: (change: (files: Attachment[]) => Attachment[]) => void;
  noFiles: string; // Why nothing can be attached, or "".
  past: string[]; // Earlier questions, newest first.
  top?: ReactNode;
  left: (attach: () => void) => ReactNode;
  children: ReactNode;
}) {
  const { send } = usePrefs();
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState("");
  const [over, setOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef(-1); // How far back the arrow keys went.
  const open = disabled ? undefined : trigger(value, caret);
  const query = open?.query.toLowerCase() ?? "";
  const found = open
    ? (open.sign === "/" ? slash : mentions)
        .filter((s) =>
          (s.label + " " + (s.hint ?? "")).toLowerCase().includes(query),
        )
        .sort(
          (a, b) =>
            Number(b.label.toLowerCase().includes(query)) -
            Number(a.label.toLowerCase().includes(query)),
        )
        .slice(0, 40)
    : [];
  const showing = !!found.length && closed !== value;
  const current = Math.min(pick, found.length - 1);
  useEffect(() => setPick(0), [open?.sign, query]);
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current, showing]);
  // Chromium grows the field by itself. WebKit needs its height set.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "0";
    el.style.height = el.scrollHeight + "px";
  }, [value]);
  function choose(s: Suggestion) {
    const after = value.slice(open!.sign === "/" ? value.length : caret);
    set(value.slice(0, open!.from) + (s.insert ?? "") + after);
    s.run?.();
    field.current?.focus();
  }
  async function add(chosen: Iterable<File>) {
    if (noFiles) return toast(noFiles);
    for (const file of chosen)
      try {
        const item = await readFile(file);
        setFiles((old) => {
          if (old.length >= 10) return old;
          return [...old, item];
        });
      } catch (e) {
        toast(errorMessage(e));
      }
    field.current?.focus();
  }
  function paste(e: ClipboardEvent) {
    const chosen = [...e.clipboardData.files];
    if (chosen.length) {
      e.preventDefault();
      void add(chosen);
      return;
    }
    // A long paste would bury the question, so it becomes a file.
    const text = e.clipboardData.getData("text/plain");
    if (text.length < 5000 || noFiles) return;
    e.preventDefault();
    setFiles((old) => [...old, textFile("Pasted text", text)].slice(0, 10));
  }
  return (
    <form
      className={"composer" + (over ? " over" : "")}
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void add([...e.dataTransfer.files]);
      }}
    >
      {showing && (
        <div className="suggest">
          <div role="listbox" id="suggest" aria-label="Suggestions" ref={list}>
            {found.map((s, i) => (
              <button
                key={s.group + s.label}
                id={"suggest-" + i}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                data-group={
                  s.group !== found[i - 1]?.group ? s.group : undefined
                }
                onPointerMove={() => setPick(i)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
              >
                {s.icon}
                <span>{s.label}</span>
                {s.hint && <small>{s.hint}</small>}
              </button>
            ))}
          </div>
        </div>
      )}
      {over && <div className="drop">Drop to attach</div>}
      {top}
      {!!files.length && (
        <div className="attached">
          {files.map((f) => (
            <span key={f.id} title={f.name}>
              {f.kind === "image" ? (
                <img alt="" src={"data:" + f.mime + ";base64," + f.data} />
              ) : (
                <FileText />
              )}
              <b>{f.name}</b>
              <button
                type="button"
                className="quiet icon"
                aria-label={"Remove " + f.name}
                onClick={() =>
                  setFiles((old) => old.filter((o) => o.id !== f.id))
                }
              >
                <X />
              </button>
            </span>
          ))}
        </div>
      )}
      <textarea
        rows={1}
        ref={field}
        value={value}
        maxLength={limit}
        disabled={disabled}
        autoFocus
        aria-label="Ask Jarvis"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={showing ? "suggest" : undefined}
        aria-activedescendant={showing ? "suggest-" + current : undefined}
        placeholder={placeholder}
        onPaste={paste}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onChange={(e) => {
          back.current = -1;
          setCaret(e.target.selectionStart);
          set(e.target.value);
        }}
        onKeyDown={(e) => {
          // A composing input method uses Enter to accept its suggestion.
          if (e.nativeEvent.isComposing) return;
          const act = (run: () => void) => {
            e.preventDefault();
            run();
          };
          if (showing) {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step)
              return act(() =>
                setPick((current + step + found.length) % found.length),
              );
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))
              return act(() => choose(found[current]));
            if (e.key === "Escape") return act(() => setClosed(value));
          }
          if (e.key === "Escape" && working) return act(stop);
          const mod = e.ctrlKey || e.metaKey;
          if (e.key === "Enter" && !e.altKey) {
            if (mod && e.shiftKey) return act(() => submit(true));
            if (!e.shiftKey && (mod || send === "enter"))
              return act(() => submit(false));
          }
          // Walk back through earlier questions, but never over a draft.
          const to = { ArrowUp: back.current + 1, ArrowDown: back.current - 1 }[
            e.key
          ];
          if (
            to !== undefined &&
            (!value || (back.current >= 0 && value === past[back.current])) &&
            to < past.length &&
            to >= -1
          )
            act(() => {
              back.current = to;
              set(past[to] ?? "");
            });
        }}
      />
      <input
        hidden
        multiple
        type="file"
        ref={chooser}
        aria-label="Attach files"
        accept={[
          ...pictures,
          "text/*",
          ".json,.md,.ts,.tsx,.js,.jsx,.py,.rs,.toml,.yml,.yaml,.css,.html,.csv,.log,.sh,.sql,.go,.java,.kt,.swift,.c,.h,.cpp,.cs,.rb,.php,.xml",
        ].join()}
        onChange={(e) => {
          void add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      <div className="tools">
        {left(() => chooser.current?.click())}
        <i />
        {children}
      </div>
    </form>
  );
}
