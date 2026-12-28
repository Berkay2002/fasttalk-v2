import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as Keys,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronUp, Search } from "lucide-react";
import { showKeys } from "../shortcuts";
import "./overlay.css";

// Menus, messages, questions and tips, drawn once at the top of the page.
// Anything in the app opens them with a function call.
export type Item =
  | "-"
  | { heading: string; hint?: string }
  | {
      label: string;
      run?: () => void;
      icon?: ReactNode;
      keys?: string;
      hint?: string;
      on?: boolean; // One of several, and this is the chosen one.
      danger?: boolean;
      off?: string | boolean; // Why it can't be used.
      tip?: string;
      stay?: boolean; // Leaves the menu open, for a choice that leads to the next.
    };
// Logos down the side, their models next to them, and how hard to think.
export type Picker = {
  agents: Item[];
  models: Item[];
  effort: Item[];
  foot: Item[];
  search: boolean; // Among the models.
  rights?: { label: string; tip: string; icon: ReactNode; items: Item[] };
};
type At = Element | { x: number; y: number };
type Menu = { at: At; items: Item[] | Picker; end?: boolean };
type Toast = { id: number; text: string; undo?: () => void; act: string };
type Ask = {
  title: string;
  body?: string;
  value?: string; // Asks for words instead of a yes.
  action: string;
  danger?: boolean;
  done: (answer: string | null) => void;
};
let state: { menu?: Menu; toasts: Toast[]; ask?: Ask } = { toasts: [] };
const listeners = new Set<() => void>();
function put(patch: Partial<typeof state>) {
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}
let shut: { at?: At; when: number } = { when: 0 };
export function openMenu(at: At, items: Item[] | Picker, end = false) {
  // The press that closed it was on its own button, so leave it closed.
  if (shut.at === at && performance.now() - shut.when < 250) return;
  put({ menu: { at, items, end } });
}
// New content for a menu that is still open, e.g. once models have loaded.
export function updateMenu(at: At, items: () => Item[] | Picker) {
  if (state.menu?.at === at) put({ menu: { ...state.menu, items: items() } });
}
// Right-click, or the menu key with the focused row as its place.
export function contextMenu(e: React.MouseEvent, items: Item[]) {
  e.preventDefault();
  const at =
    e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : e.currentTarget;
  const open = () => openMenu(at, items);
  // WebKit asks while the button is still down. Letting go would close the menu.
  if (e.buttons)
    addEventListener("pointerup", () => setTimeout(open), { once: true });
  else open();
}
let count = 0;
export function toast(text: string, undo?: () => void, act = "Undo") {
  const id = ++count;
  put({ toasts: [...state.toasts.slice(-2), { id, text, undo, act }] });
  setTimeout(() => dismiss(id), undo ? 7000 : 3500);
}
const dismiss = (id: number) =>
  put({ toasts: state.toasts.filter((t) => t.id !== id) });
export const askFor = (question: Omit<Ask, "done">) =>
  new Promise<string | null>((done) => {
    state.ask?.done(null);
    put({ ask: { ...question, done } });
  });
export function copy(text: string, what = "Copied") {
  navigator.clipboard.writeText(text).then(
    () => toast(what),
    () => toast("Couldn’t copy"),
  );
}

export function Overlay() {
  const s = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
  );
  useEffect(selects, []);
  // An open dialog blocks everything outside it, menus included.
  const inside =
    s.menu?.at instanceof Element ? s.menu.at.closest("dialog") : null;
  return (
    <>
      {s.menu &&
        createPortal(<MenuView menu={s.menu} />, inside ?? document.body)}
      {s.ask && <AskView ask={s.ask} />}
      <Toasts toasts={s.toasts} />
      <Tips />
    </>
  );
}

// Every select in the app opens our own menu. The system's list looks different
// on each system, and out of place on all of them.
function selects() {
  const of = (e: Event) =>
    e.target instanceof HTMLSelectElement && !e.target.disabled
      ? e.target
      : null;
  const show = (el: HTMLSelectElement) => {
    el.focus();
    openMenu(
      el,
      Array.from(el.options, (o) => ({
        label: o.text,
        on: o.selected,
        off: o.disabled,
        run: () => {
          if (!o.isConnected || o.selected) return;
          el.selectedIndex = o.index;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        },
      })),
      !!el.closest(".row, .agent-body"),
    );
  };
  const press = (e: Event) => of(e) && e.preventDefault();
  const click = (e: Event) => {
    const el = of(e);
    if (el) show(el);
  };
  const key = (e: KeyboardEvent) => {
    const el = of(e);
    if (!el || !["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    show(el);
  };
  document.addEventListener("mousedown", press);
  document.addEventListener("click", click);
  document.addEventListener("keydown", key);
  return () => {
    document.removeEventListener("mousedown", press);
    document.removeEventListener("click", click);
    document.removeEventListener("keydown", key);
  };
}

function MenuView({ menu }: { menu: Menu }) {
  const ref = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const opened = useRef<At>(null);
  const [find, setFind] = useState("");
  const [asks, setAsks] = useState(false); // Its permissions are unfolded.
  const select = menu.at instanceof HTMLSelectElement;
  const wide = menu.at instanceof Element && menu.at.matches(".composer");
  useLayoutEffect(() => {
    const el = ref.current!;
    const opens = opened.current !== menu.at;
    opened.current = menu.at;
    if (opens) el.showPopover();
    // New content can arrive while it closes, and must not bring it back.
    else if (!el.matches(":popover-open")) return;
    const box =
      menu.at instanceof Element
        ? menu.at.getBoundingClientRect()
        : new DOMRect(menu.at.x, menu.at.y, 0, 0);
    if (wide) el.style.width = box.width + "px";
    if (select) el.style.minWidth = box.width + "px";
    const gap = menu.at instanceof Element ? 6 : 2;
    const { offsetWidth: w, offsetHeight: h } = el;
    const below = innerHeight - box.bottom - gap - 8;
    const up = below < h && box.top > below;
    const x = menu.end ? box.right - w : box.left;
    el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
    el.style.top = up ? "auto" : box.bottom + gap + "px";
    el.style.bottom = up ? innerHeight - box.top + gap + "px" : "auto";
    el.style.maxHeight = Math.max(120, up ? box.top - gap - 8 : below) + "px";
    el.style.transformOrigin = up ? "bottom" : "top";
    if (opens && (select || !Array.isArray(menu.items)))
      el.querySelector<HTMLElement>(
        select
          ? "[aria-checked=true]"
          : ".models :is(input, [aria-checked=true])",
      )?.focus({ preventScroll: !select });
    if (!el.contains(document.activeElement)) el.focus();
  }, [menu]);
  // A long list opens at the model in use, also when it arrives later.
  const chosen =
    !Array.isArray(menu.items) &&
    menu.items.models.findIndex((m) => m !== "-" && "on" in m && m.on);
  useLayoutEffect(() => {
    if (chosen !== false)
      ref
        .current!.querySelector(".models [aria-checked=true]")
        ?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  const rows = () =>
    Array.from(
      ref.current!.querySelectorAll<HTMLElement>(
        "button:not([aria-disabled=true])",
      ),
    );
  function move(e: Keys) {
    const search = ref.current!.querySelector<HTMLInputElement>("input");
    const typing = document.activeElement === search && !!search;
    const first = ref.current!.querySelector<HTMLElement>(
      ".models button:not([aria-disabled=true])",
    );
    if (typing && ["ArrowDown", "Enter"].includes(e.key)) {
      e.preventDefault();
      return e.key === "Enter" ? first?.click() : first?.focus();
    }
    const all = rows();
    const now = all.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (now + 1) % all.length,
      ArrowUp: (now <= 0 ? all.length : now) - 1,
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (e.key === "Tab") return void ref.current!.hidePopover();
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    // At the end of what you typed, an arrow goes on to the next column.
    if (side && !(typing && find)) {
      const groups = Array.from(
        ref.current!.querySelectorAll('[role="group"]:has(button)'),
      );
      const here = groups.findIndex((g) => g.contains(document.activeElement));
      const to = groups[here + side];
      const row =
        to?.querySelector<HTMLElement>("[aria-checked=true]") ??
        to?.querySelector<HTMLElement>("button:not([aria-disabled=true])");
      row?.focus();
      return;
    }
    if (to !== undefined && !typing) {
      e.preventDefault();
      all[to]?.focus();
    } else if (search) {
      if (e.key.length === 1 && e.key !== " ") search.focus();
    } else if (
      e.key.length === 1 &&
      e.key !== " " &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      const t = typed.current;
      t.text = (e.timeStamp - t.at < 600 ? t.text : "") + e.key.toLowerCase();
      t.at = e.timeStamp;
      all.find((r) => r.textContent?.toLowerCase().startsWith(t.text))?.focus();
    }
  }
  const picker = Array.isArray(menu.items) ? null : menu.items;
  const models = (picker?.models ?? []).filter(
    (m) =>
      !find ||
      (m !== "-" &&
        "label" in m &&
        [m.label, m.hint, m.tip]
          .join(" ")
          .toLowerCase()
          .includes(find.trim().toLowerCase())),
  );
  const row = (item: Item, i: number) =>
    item === "-" ? (
      <hr key={i} />
    ) : "heading" in item ? (
      <small key={i}>
        {item.heading}
        {item.hint && <em>{item.hint}</em>}
      </small>
    ) : (
      <button
        key={i}
        role={item.on === undefined ? "menuitem" : "menuitemradio"}
        aria-checked={item.on}
        aria-disabled={!!item.off || undefined}
        className={item.danger ? "danger" : ""}
        title={typeof item.off === "string" ? item.off : item.tip}
        onPointerMove={(e) =>
          item.off || e.currentTarget.focus({ preventScroll: true })
        }
        onClick={() => {
          if (item.off) return;
          if (!item.stay) ref.current!.hidePopover();
          item.run?.();
        }}
      >
        {item.icon}
        <span>
          {item.label}
          {item.hint && <em>{item.hint}</em>}
        </span>
        {item.keys && <kbd>{showKeys(item.keys)}</kbd>}
        {item.on !== undefined && <Check className={item.on ? "" : "none"} />}
      </button>
    );
  return (
    <div
      className={"menu" + (wide ? " wide" : "") + (picker ? " picks" : "")}
      popover="auto"
      role="menu"
      tabIndex={-1}
      ref={ref}
      onKeyDown={move}
      onToggle={(e) => {
        if (e.newState !== "closed") return;
        shut = { at: menu.at, when: performance.now() };
        put({ menu: undefined });
      }}
    >
      {picker ? (
        <>
          <div className="picker">
            <div role="group" className="agents">
              {picker.agents.map(row)}
            </div>
            <div role="group" className="models">
              {picker.search && (
                <label className="top">
                  <Search />
                  <input
                    aria-label="Search models"
                    placeholder="Search models…"
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                  />
                </label>
              )}
              {models.map(row)}
              {!models.length && <small>No such model</small>}
            </div>
            {!!picker.effort.length && (
              <div role="group" className="effort">
                {picker.effort.map(row)}
              </div>
            )}
          </div>
          <div role="group" className="foot-bar">
            {picker.foot.map(row)}
            {picker.rights && (
              <button
                className="rights"
                role="menuitem"
                title={picker.rights.tip}
                aria-expanded={asks}
                onClick={() => setAsks(!asks)}
              >
                {picker.rights.icon}
                <span>{picker.rights.label}</span>
                <ChevronUp />
              </button>
            )}
          </div>
          {asks && picker.rights && (
            <div
              role="group"
              className="menu-card"
              onClick={() => setAsks(false)}
            >
              {picker.rights.items.map(row)}
            </div>
          )}
        </>
      ) : (
        (menu.items as Item[]).map(row)
      )}
    </div>
  );
}

function AskView({ ask }: { ask: Ask }) {
  const ref = useRef<HTMLDialogElement>(null);
  const answer = useRef<string | null>(null);
  useEffect(() => {
    answer.current = null;
    ref.current!.showModal();
    ref.current!.querySelector("input")?.select();
  }, [ask]);
  return (
    <dialog
      key={ask.title}
      className="ask"
      ref={ref}
      aria-label={ask.title}
      onClose={() => {
        if (state.ask === ask) put({ ask: undefined });
        ask.done(answer.current);
      }}
      onClick={(e) => e.target === ref.current && ref.current!.close()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const words = new FormData(e.currentTarget).get("words");
          answer.current = words === null ? "yes" : String(words).trim();
          ref.current!.close();
        }}
      >
        <h2>{ask.title}</h2>
        {ask.body && <p>{ask.body}</p>}
        {ask.value !== undefined && (
          <input
            autoFocus
            name="words"
            aria-label={ask.title}
            defaultValue={ask.value}
            maxLength={80}
            required
          />
        )}
        <footer>
          <button type="button" onClick={() => ref.current!.close()}>
            Cancel
          </button>
          <button className={ask.danger ? "remove" : "primary"}>
            {ask.action}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" role="status">
      {toasts.map((t) => (
        <div key={t.id}>
          <span>{t.text}</span>
          {t.undo && (
            <button
              className="quiet"
              onClick={() => {
                t.undo!();
                dismiss(t.id);
              }}
            >
              {t.act}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// Draws every title= in the app as our own tip, with its shortcut after a tab
// character. The next one shows at once while you move along a row of buttons.
function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let on: Element | null = null;
    let title = "";
    let timer = 0;
    let last = 0;
    let used: Element | null = null; // Just clicked, so it needs no tip.
    const tip = ref.current!;
    const hide = () => {
      clearTimeout(timer);
      if (on && title && !on.hasAttribute("title"))
        on.setAttribute("title", title);
      if (tip.matches(":popover-open")) {
        tip.hidePopover();
        last = performance.now();
      }
      on = null;
    };
    const show = () => {
      if (!on?.isConnected) return;
      const [text, combo] = title.split("\t");
      tip.replaceChildren(text);
      if (combo) {
        const k = document.createElement("kbd");
        k.textContent = showKeys(combo);
        tip.append(k);
      }
      tip.showPopover();
      const box = on.getBoundingClientRect();
      const up = box.bottom + tip.offsetHeight + 14 > innerHeight;
      tip.style.left =
        Math.max(
          6,
          Math.min(
            box.left + box.width / 2 - tip.offsetWidth / 2,
            innerWidth - tip.offsetWidth - 6,
          ),
        ) + "px";
      tip.style.top =
        (up ? box.top - tip.offsetHeight - 6 : box.bottom + 6) + "px";
    };
    const over = (e: Event) => {
      const el = (e.target as Element).closest?.("[title]");
      if (!el || (e as PointerEvent).pointerType === "touch") {
        if (on && !on.contains(e.target as Node)) hide();
        return;
      }
      if (el === on || el === used) return;
      used = null;
      hide();
      title = el.getAttribute("title")!;
      if (!title) return;
      on = el;
      // The system would draw its own tip on top.
      el.removeAttribute("title");
      if (!el.hasAttribute("aria-label") && !el.textContent?.trim())
        el.setAttribute("aria-label", title.split("\t")[0]);
      timer = window.setTimeout(show, performance.now() - last < 400 ? 0 : 550);
    };
    const press = () => {
      used = on;
      hide();
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerdown", press, { capture: true });
    document.documentElement.addEventListener("pointerleave", hide);
    for (const type of ["keydown", "wheel"])
      document.addEventListener(type, hide, { capture: true, passive: true });
    return () => {
      hide();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerdown", press, { capture: true });
      document.documentElement.removeEventListener("pointerleave", hide);
      for (const type of ["keydown", "wheel"])
        document.removeEventListener(type, hide, { capture: true });
    };
  }, []);
  return <div className="tip" popover="manual" ref={ref} aria-hidden />;
}
