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
import { trigger, type Sign } from "./lookup";

export type Suggestion = {
  label: string;
  hint?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  insert?: string; // Replaces the sign and what was typed after it.
  run?: () => void;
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
  suggest,
  look,
  empty,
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
  suggest: (sign: Sign, query: string) => Suggestion[];
  look: (sign: Sign) => void; // A sign was just typed, so read what it lists.
  empty: (sign: Sign) => string; // Said when nothing matches, or "" for no menu.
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
  const put = useRef(-1); // Where the caret goes in text that was filled in.
  const back = useRef(-1); // How far back the arrow keys went.
  const open = disabled ? undefined : trigger(value, caret);
  const query = open?.query ?? "";
  const found = open ? suggest(open.sign, query) : [];
  const nothing = open && !found.length ? empty(open.sign) : "";
  const shown = !!open && closed !== value;
  const showing = shown && !!found.length;
  useEffect(() => {
    if (open) look(open.sign);
  }, [open?.sign, open?.from]);
  const current = Math.min(pick, found.length - 1);
  useEffect(() => setPick(0), [open?.sign, query]);
  useEffect(() => {
    list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [current, showing]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    if (put.current >= 0) el.setSelectionRange(put.current, put.current);
    put.current = -1;
    // Chromium grows the field by itself. WebKit needs its height set.
    if (CSS.supports("field-sizing", "content")) return;
    el.style.height = "0";
    el.style.height = el.scrollHeight + "px";
  }, [value]);
  function choose(s: Suggestion) {
    const before = value.slice(0, open!.from) + (s.insert ?? "");
    // What is left of a command's name goes too, and one space is enough.
    const after = value
      .slice(caret)
      .replace(open!.sign === "/" ? /^\S* ?/ : s.insert ? /^ / : "", "");
    set(before + after);
    setCaret(before.length);
    put.current = before.length;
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
      {shown && (showing || nothing) && (
        <div className="suggest">
          {showing ? (
            <div
              role="listbox"
              id="suggest"
              aria-label="Suggestions"
              ref={list}
            >
              {found.map((s, i) => (
                <button
                  key={i}
                  id={"suggest-" + i}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === current}
                  title={s.hint && s.hint.length > 70 ? s.hint : undefined}
                  onPointerMove={() => setPick(i)}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                >
                  {s.icon}
                  <span>{s.label}</span>
                  <small>{s.hint}</small>
                  {s.badge && <b>{s.badge}</b>}
                </button>
              ))}
            </div>
          ) : (
            <p role="status">{nothing}</p>
          )}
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
          if (shown && nothing && e.key === "Escape")
            return act(() => setClosed(value));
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
