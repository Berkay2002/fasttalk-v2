import { ExecutorSettings } from "./Executor";
import { open } from "@tauri-apps/plugin-dialog";
import {
  agents,
  capabilities,
  chooseWorkspace,
  type AgentId,
  type Workspace,
} from "./capabilities";
import { MarkdownNotes } from "./MarkdownNotes";
import { search } from "./search.ts";
import { TaskSettings } from "./TaskPanel";
import { Hindsight, MemorySearch, Piper, ScreenModel } from "./Providers";
import { askFor, toast } from "../components/Overlay";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  Bot,
  Check,
  Keyboard,
  Lightbulb,
  MessageCircle,
  NotebookText,
  Mic,
  Palette,
  Laptop,
  Pencil,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import {
  emptyBook,
  parseBook,
  retain,
  sensitive,
  type Book,
  type Mode,
} from "./memory.ts";
import { errorMessage } from "../bridge";
import { keys, osName, type Feature } from "../platform";
import { Folder, Group, Row, Switch } from "./Settings";
import { ago, storable, type Chat } from "./chats";
import { Appearance, Attention, KeptChats, Shortcuts, Typing } from "./Looks";
import type { Command } from "../shortcuts";
import { Resizer } from "../components/Resizer";

let writes = Promise.resolve();
export function useNotebook() {
  const [book, setBook] = useState<Book>(emptyBook);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const previous = useRef<Book | null>(null);
  const written = useRef("");
  useEffect(() => {
    let mounted = true;
    writes
      .then(() => invoke<string | null>("desktop_memory", { save: null }))
      .then((data) => {
        if (!mounted) return;
        const b = parseBook(data);
        previous.current = b;
        setBook(b);
        setLoaded(true);
      })
      .catch((e) => {
        if (mounted) setProblem(errorMessage(e));
      });
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!loaded || previous.current === book) return;
    previous.current = book;
    const file = JSON.stringify({
      ...book,
      chats: book.keepChats ? storable(book.chats) : [],
    });
    // Chats that are not kept change nothing on disk.
    if (file === written.current) return;
    written.current = file;
    setSaving(true);
    writes = writes
      .then(async () => {
        await invoke("desktop_memory", {
          save: file === JSON.stringify(emptyBook()) ? "" : file,
        });
        setProblem("");
      })
      .catch((e) => setProblem("Memory could not be saved. " + errorMessage(e)))
      .finally(() => {
        if (previous.current === book) setSaving(false);
      });
  }, [loaded, book]);
  return { book, setBook, loaded, problem, saving };
}

export const sections = [
  ["general", "General", Settings, "App"],
  ["appearance", "Appearance", Palette, "App"],
  ["shortcuts", "Shortcuts", Keyboard, "App"],
  ["voice", "Voice", Mic, "App"],
  ["agents", "Agents", Bot, "Assistant"],
  ["help", "Suggestions", Lightbulb, "Assistant"],
  ["memory", "Memory", NotebookText, "Data"],
  ["chats", "Chats", MessageCircle, "Data"],
  ["computer", "This computer", Laptop, "Data"],
] as const;
const few = 6; // Notes on show before you ask for all.
const featureNames: Record<string, string> = {
  capture: "Screen sharing",
  text: "Reading text on screen",
  vision: "Local model",
  voice: "Local voice",
  group: "Following several windows",
  actions: "Computer actions",
  shortcut: "Global shortcuts",
  autostart: "Start at sign-in",
  secrets: "Encrypted storage",
};

export function Notebook({
  section,
  features,
  book,
  setBook,
  token,
  setToken,
  onClose,
  live,
  session,
  locked,
  saving,
  problem,
  metrics,
  commands,
  erase,
}: {
  section: string;
  features: Feature[];
  token: string;
  setToken: (s: string) => void;
  book: Book;
  setBook: Dispatch<SetStateAction<Book>>;
  onClose: () => void;
  live: boolean;
  session: ReactNode; // Shown while a conversation is running behind this page.
  locked: boolean;
  saving: boolean;
  problem: string;
  metrics: number[];
  commands: Command[];
  erase: (chat: Chat) => void;
}) {
  const plan = capabilities(book);
  const { workspace } = plan;
  const selectAgent = (
    id: AgentId | "",
    cwd?: string,
    screen?: Workspace["screen"],
  ) =>
    update({
      workspaces: chooseWorkspace(book, id, {
        ...(cwd !== undefined ? { cwd } : {}),
        ...(screen ? { screen } : {}),
      }),
    });
  const [availability, setAvailability] = useState("");
  useEffect(() => {
    let current = true;
    setAvailability("");
    if (workspace)
      void invoke("desktop_agent_discover", { agent: workspace.agent }).catch(
        (e) => {
          if (current) setAvailability(errorMessage(e));
        },
      );
    return () => {
      current = false;
    };
  }, [workspace?.agent]);
  const [startup, setStartup] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState("");
  const [all, setAll] = useState(false); // Every note, not only the latest.
  const page = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState<string>(section);
  // One page at a time. A search looks through all of them, and hides what
  // doesn't match and headings with nothing left under them.
  const [filter, setFilter] = useState("");
  useLayoutEffect(() => {
    const q = filter.trim().toLowerCase();
    const has = (el: Element) => !!el.textContent?.toLowerCase().includes(q);
    for (const part of page.current?.querySelectorAll("section") ?? []) {
      const whole = !q || has(part.querySelector("h2")!);
      for (const group of part.querySelectorAll<HTMLElement>(".group")) {
        const title = group.querySelector("h3");
        const all = whole || (!!title && has(title));
        const rows = group.querySelectorAll<HTMLElement>(":scope > div > *");
        for (const row of rows)
          row.toggleAttribute("data-off", !all && !has(row));
        group.toggleAttribute(
          "data-off",
          !all && [...rows].every((r) => r.hasAttribute("data-off")),
        );
        if (q && group instanceof HTMLDetailsElement) group.open = true;
      }
      part.toggleAttribute(
        "data-off",
        q
          ? !whole && !part.querySelector(".group:not([data-off])")
          : part.id !== here,
      );
    }
  });
  useLayoutEffect(() => {
    page.current!.scrollTop = 0;
  }, [here, filter]);
  const [none, setNone] = useState(false);
  useEffect(
    () => setNone(!page.current?.querySelector("section:not([data-off])")),
    [filter],
  );
  useEffect(() => {
    invoke<boolean>("desktop_startup", { enable: null })
      .then(setStartup)
      .catch((e) => setError(errorMessage(e)));
  }, []);
  const update = (patch: Partial<Book>) => setBook((b) => ({ ...b, ...patch }));
  const [semantic, setSemantic] = useState<{
    query: string;
    project: string;
    ids: string[];
  } | null>(null);
  useEffect(() => {
    if (!query.trim()) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await search(book, query, (p) =>
        invoke<number[]>("desktop_similarity", p),
      );
      if (!cancelled)
        setSemantic({
          query,
          project: book.project,
          ids: result.rows.map((e) => e.id),
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, book]);
  const entries = book.entries.filter(
    (e) =>
      e.project === book.project &&
      ((e.text + " " + e.source).toLowerCase().includes(query.toLowerCase()) ||
        (semantic?.query === query &&
          semantic.project === book.project &&
          semantic.ids.includes(e.id))),
  );
  const shown = all || query ? entries : entries.slice(0, few);
  const sorted = metrics.slice().sort((a, b) => a - b);
  const percentile = (p: number) =>
    ((sorted[Math.ceil(p * sorted.length) - 1] ?? 0) / 1000).toFixed(2) + "s";
  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      // The first press closes an open menu or question, or ends the search.
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        document.querySelector(".menu, dialog[open]")
      )
        return;
      if (filter) setFilter("");
      else onClose();
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [onClose, filter]);
  return (
    <main className="desk notebook">
      <nav className="sidebar" aria-label="Settings sections">
        <div className="bar" data-tauri-drag-region>
          <button
            className="quiet"
            aria-label="Close settings"
            title="Back (Esc)"
            onClick={onClose}
          >
            <ArrowLeft />
            Back to app
          </button>
        </div>
        <div className="seek">
          <Search />
          <input
            type="search"
            aria-label="Search settings"
            placeholder="Search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <div className="lists">
          {sections.map(([id, name, Icon, kind], i) => (
            <Fragment key={id}>
              {kind !== sections[i - 1]?.[3] && (
                <h2 className="kind">{kind}</h2>
              )}
              <button
                className="quiet item"
                aria-current={(!filter.trim() && here === id) || undefined}
                onClick={() => {
                  setFilter("");
                  setHere(id);
                }}
              >
                <Icon />
                <span>{name}</span>
              </button>
            </Fragment>
          ))}
        </div>
        <Resizer panel="nav" label="Sidebar width" close={() => {}} />
      </nav>
      <div className="companion">
        <header className="bar" data-tauri-drag-region>
          <small role="status">{saving && "Saving…"}</small>
          {session}
        </header>
        <div className="pages" ref={page}>
          {(problem || error) && <p role="alert">{problem || error}</p>}
          {none && <p className="none-yet">No matching settings</p>}
          <section id="general">
            <h2>General</h2>
            <p>Choose how FastTalk starts and how you write to it</p>
            <Group>
              <Row
                label="Start at sign-in"
                hint="Open FastTalk in the background, with the microphone off"
              >
                <input
                  type="checkbox"
                  className="switch"
                  checked={!!startup}
                  disabled={startup === null}
                  onChange={async (e) => {
                    const enable = e.target.checked;
                    try {
                      setStartup(
                        await invoke<boolean>("desktop_startup", { enable }),
                      );
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                  }}
                />
              </Row>
              <Attention />
            </Group>
            <Typing />
            <Group
              title="Custom instructions"
              hint="How FastTalk’s own model should answer you"
            >
              <textarea
                rows={3}
                maxLength={240}
                placeholder="Give short answers in English."
                value={book.preferences}
                onChange={(e) => update({ preferences: e.target.value })}
                aria-label="Response preferences"
              />
            </Group>
          </section>
          <section id="appearance">
            <h2>Appearance</h2>
            <p>Set the colors and fonts of the app</p>
            <Appearance />
          </section>
          <section id="shortcuts">
            <h2>Shortcuts</h2>
            <p>Review and change keyboard shortcuts</p>
            <Shortcuts commands={commands} />
          </section>
          <section id="voice">
            <h2>Voice</h2>
            <p>Set up how FastTalk listens and speaks</p>
            <Group>
              <Row
                label="Voice input"
                hint={
                  live
                    ? "Stop the microphone to change this"
                    : book.mode === "wake"
                      ? "Start each request with “Jarvis” or “FastTalk”"
                      : book.mode === "push"
                        ? "Hold " +
                          keys("Ctrl + Alt + Space") +
                          " in any app to talk"
                        : "Speak freely, and talk over an answer to interrupt it"
                }
              >
                <select
                  aria-label="Voice input"
                  disabled={live}
                  value={book.mode}
                  onChange={(e) => update({ mode: e.target.value as Mode })}
                >
                  <option value="open">Open mic</option>
                  <option value="push">Push to talk</option>
                  <option value="wake">Wake phrase</option>
                </select>
              </Row>
              {sorted.length > 0 && (
                <Row
                  label="Reply delay"
                  hint={
                    "Time until it starts speaking, over the last " +
                    sorted.length +
                    " replies"
                  }
                >
                  <output>
                    {percentile(0.5)} typical · {percentile(0.95)} slowest
                  </output>
                </Row>
              )}
            </Group>
            <Group title="Speech">
              <Piper book={book} update={update} />
            </Group>
          </section>
          <section id="agents">
            <h2>Agents</h2>
            <p>
              {locked
                ? "Stop the conversation to change these"
                : "Choose who answers in " +
                  book.project +
                  " and what they can use"}
            </p>
            <Group title="Conversation">
              <Row
                label="Conversation agent"
                hint="Answers you in this project"
                status={!locked && workspace && availability}
              >
                <select
                  aria-label="Conversation agent"
                  disabled={locked}
                  value={workspace?.agent ?? ""}
                  onChange={(e) => selectAgent(e.target.value as AgentId | "")}
                >
                  <option value="">FastTalk · local</option>
                  {Object.entries(agents).map(([id, entry]) => (
                    <option value={id} key={id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </Row>
              {workspace && (
                <>
                  <Row label="Folder" hint="Where the agent works">
                    <Folder
                      path={workspace.cwd}
                      name="agent folder"
                      disabled={locked}
                      pick={async () => {
                        try {
                          const folder = await open({
                            directory: true,
                            multiple: false,
                            title: "Select agent project folder",
                          });
                          if (folder) selectAgent(workspace.agent, folder);
                        } catch (e) {
                          setError(errorMessage(e));
                        }
                      }}
                    />
                  </Row>
                  <Row
                    label="Computer actions"
                    hint={
                      plan.executor?.actions === "agent"
                        ? "Handled by your task agent, " + plan.taskName
                        : workspace.actions === "agent"
                          ? "Opens, searches and fills in with the agent’s own permissions, which FastTalk can’t check"
                          : "Opens, searches and fills in for you, and asks before each action"
                    }
                  >
                    <select
                      aria-label="Computer use while sharing"
                      disabled={locked || plan.executor?.actions === "agent"}
                      value={workspace.actions ?? "desktop"}
                      onChange={(e) =>
                        update({
                          workspaces: chooseWorkspace(book, workspace.agent, {
                            actions: e.target.value as Workspace["actions"],
                          }),
                        })
                      }
                    >
                      <option value="desktop">
                        FastTalk · {osName} actions
                      </option>
                      <option value="agent">
                        {plan.conversation} · agent tools
                      </option>
                    </select>
                  </Row>
                  <Row
                    label="Extra knowledge"
                    hint={
                      workspace.knowledge === "notes"
                        ? "Sends matching notes with each question, but no saved chats or activity"
                        : workspace.knowledge === "hindsight"
                          ? "Looks up each question in Hindsight and sends up to three results along"
                          : "The agent uses only its own memory"
                    }
                  >
                    <select
                      aria-label="Additional knowledge"
                      disabled={locked}
                      value={workspace.knowledge ?? "native"}
                      onChange={(e) =>
                        update({
                          workspaces: chooseWorkspace(book, workspace.agent, {
                            knowledge: e.target.value as Workspace["knowledge"],
                          }),
                        })
                      }
                    >
                      <option value="native">Agent memory only</option>
                      <option value="notes">Matching project notes</option>
                      <option value="hindsight" disabled={!plan.bank}>
                        Hindsight matches
                        {!plan.bank ? " · set a bank first" : ""}
                      </option>
                    </select>
                  </Row>
                </>
              )}
            </Group>
            <ExecutorSettings book={book} locked={locked} update={update} />
            <ScreenModel
              book={book}
              update={update}
              token={token}
              setToken={setToken}
              unused={!!plan.screenAgent}
            >
              {workspace && (
                <Row
                  label="Answered by"
                  hint={
                    plan.screenAgent
                      ? "Sends the current view and recent screen text with each question while you share"
                      : "A separate model looks at your screen, and " +
                        plan.conversation +
                        " never sees it"
                  }
                >
                  <select
                    aria-label="Screen questions"
                    disabled={locked}
                    value={plan.screen}
                    onChange={(e) =>
                      selectAgent(
                        workspace.agent,
                        workspace.cwd,
                        e.target.value as Workspace["screen"],
                      )
                    }
                  >
                    <option value="provider">Separate model</option>
                    <option value="text">
                      {plan.conversation} · text only
                    </option>
                    <option value="auto">
                      {plan.conversation} · image when supported
                    </option>
                  </select>
                </Row>
              )}
            </ScreenModel>
          </section>
          <section id="help">
            <h2>Suggestions</h2>
            <p>Choose when FastTalk offers help on its own</p>
            <Group>
              <Row
                label="Proactive help"
                hint="Offer help with errors, stalls and missing fields, but not while you talk or type"
              >
                <Switch on={book.assist} set={(assist) => update({ assist })} />
              </Row>
            </Group>
            <TaskSettings key={book.project} book={book} update={update} />
          </section>
          <section id="memory">
            <h2>Memory</h2>
            <p>Choose what FastTalk remembers in each project</p>
            <Group>
              <Row
                label="Project"
                hint={
                  locked
                    ? "Stop the conversation to change project"
                    : "Each project has its own notes"
                }
              >
                <select
                  aria-label="Project"
                  disabled={locked}
                  value={book.project}
                  onChange={(e) => {
                    update({ project: e.target.value });
                    setNote("");
                    setEdit("");
                    setQuery("");
                    setAll(false);
                  }}
                >
                  {book.projects.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Row>
            </Group>
            <Group title="Notes">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const next = retain(
                    book,
                    "note",
                    note,
                    "Your note",
                    Date.now(),
                    edit,
                  );
                  if (next === book) {
                    setError("Already saved, sensitive or out of note space.");
                    return;
                  }
                  setBook(next);
                  setNote("");
                  setEdit("");
                  setError("");
                }}
              >
                <input
                  aria-label="Project note"
                  maxLength={350}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Remember a fact, like “Release is Friday”"
                />
                <button disabled={!note.trim() || sensitive(note)}>
                  {edit ? "Update" : "Save note"}
                </button>
              </form>
              <MarkdownNotes key={book.project} book={book} save={setBook} />
              {(!!query || entries.length > few) && (
                <div className="find">
                  <div className="seek">
                    <Search />
                    <input
                      aria-label="Search memory"
                      placeholder="Search by words or meaning"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                </div>
              )}
              {!!query && !entries.length && <Row label="Nothing found" />}
              {shown.map((e) => (
                <article key={e.id}>
                  <div>
                    <p>{e.text}</p>
                    <small>
                      {e.until ? "Previous version · " : ""}
                      {e.source} ·{" "}
                      <time title={new Date(e.at).toLocaleString()}>
                        {ago(e.at)}
                      </time>
                    </small>
                  </div>
                  {e.kind === "note" && !e.until && (
                    <button
                      className="quiet icon"
                      title="Edit note"
                      aria-label="Edit note"
                      onClick={() => {
                        setEdit(e.id);
                        setNote(e.text);
                      }}
                    >
                      <Pencil />
                    </button>
                  )}
                  <button
                    className="quiet icon"
                    title="Forget"
                    aria-label="Delete memory"
                    onClick={() => {
                      const at = book.entries.indexOf(e);
                      update({
                        entries: book.entries.filter((i) => i.id !== e.id),
                      });
                      toast("Forgotten", () =>
                        setBook((b) => ({
                          ...b,
                          entries: b.entries.toSpliced(at, 0, e),
                        })),
                      );
                      if (edit === e.id) {
                        setEdit("");
                        setNote("");
                      }
                    }}
                  >
                    <Trash2 />
                  </button>
                </article>
              ))}
              {shown.length < entries.length && (
                <button className="quiet" onClick={() => setAll(true)}>
                  Show all {entries.length}
                </button>
              )}
            </Group>
            <Group title="Saved automatically">
              <Row
                label="Save questions and answers"
                hint="Ask about earlier answers later on"
              >
                <Switch
                  on={book.saveChats}
                  set={(saveChats) => update({ saveChats })}
                />
              </Row>
              <Row
                label="Save activity"
                hint="Window titles, app changes and task names, but never images or recordings"
              >
                <Switch
                  on={book.saveActivity}
                  set={(saveActivity) => update({ saveActivity })}
                />
              </Row>
            </Group>
            <Group title="Memory search">
              <MemorySearch key={book.project} book={book} update={update} />
              <Hindsight key={"h" + book.project} book={book} update={update} />
            </Group>
            <Group>
              <Row
                label="Erase all data"
                hint={
                  locked || live
                    ? "Stop the conversation and microphone first"
                    : "Permanently delete every project, chat, note and preference"
                }
              >
                <button
                  type="button"
                  className="remove"
                  aria-label="Erase FastTalk memory"
                  disabled={locked || live}
                  onClick={async () => {
                    const yes = await askFor({
                      title: "Erase everything?",
                      body: "Every project, chat, note and preference is removed from FastTalk for good.",
                      action: "Erase",
                      danger: true,
                    });
                    if (!yes) return;
                    setToken("");
                    setBook(emptyBook());
                    setNote("");
                    setEdit("");
                    setQuery("");
                  }}
                >
                  Erase
                </button>
              </Row>
            </Group>
          </section>
          <section id="chats">
            <h2>Chats</h2>
            <p>Keep your chats and bring back archived ones</p>
            <KeptChats
              chats={book.chats}
              keep={book.keepChats}
              set={(chats) => update({ chats })}
              setKeep={(keepChats) => update({ keepChats })}
              erase={erase}
            />
          </section>
          <section id="computer">
            <h2>This computer</h2>
            <p>See what FastTalk can do on {osName}</p>
            <Group>
              {features.length ? (
                features.map((f) => (
                  <Row
                    key={f.id}
                    label={featureNames[f.id] ?? f.id}
                    hint={f.detail}
                  >
                    <output className={f.available ? "" : "off"}>
                      {f.available ? (
                        <Check aria-label="Available" />
                      ) : (
                        "Not available"
                      )}
                    </output>
                  </Row>
                ))
              ) : (
                <Row label="This version can’t report what it supports" />
              )}
            </Group>
          </section>
        </div>
      </div>
    </main>
  );
}
