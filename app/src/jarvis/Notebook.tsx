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
import { Providers } from "./Providers";
import {
  Fragment,
  useEffect,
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
  Box,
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
  changeProject,
  emptyBook,
  parseBook,
  retain,
  sensitive,
  type Book,
  type Mode,
} from "./memory.ts";
import { errorMessage } from "../bridge";
import { keys, osName, type Feature } from "../platform";
import { Group, Row } from "./Settings";
import { storable, type Chat } from "./chats";
import { Appearance, KeptChats, Shortcuts, Typing } from "./Looks";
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
  ["models", "Models", Box, "Assistant"],
  ["help", "Suggestions", Lightbulb, "Assistant"],
  ["memory", "Memory", NotebookText, "Data"],
  ["chats", "Chats", MessageCircle, "Data"],
  ["computer", "This computer", Laptop, "Data"],
] as const;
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
      void invoke("desktop_agent_discover", { agent: workspace.agent })
        .then(() => {
          if (current)
            setAvailability(
              "Ready. It signs in and checks its own tools when you use it.",
            );
        })
        .catch((e) => {
          if (current) setAvailability(errorMessage(e));
        });
    return () => {
      current = false;
    };
  }, [workspace?.agent]);
  const [startup, setStartup] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [project, setProject] = useState("");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState("");
  const [clear, setClear] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState<string>(section);
  // Hides what doesn't match, and headings with nothing left under them.
  const [filter, setFilter] = useState("");
  useEffect(() => {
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
      }
      part.toggleAttribute(
        "data-off",
        !whole && !part.querySelector(".group:not([data-off])"),
      );
    }
  });
  const [none, setNone] = useState(false);
  useEffect(
    () => setNone(!page.current?.querySelector("section:not([data-off])")),
    [filter],
  );
  useEffect(() => {
    page.current?.querySelector("#" + section)?.scrollIntoView();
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
  const sorted = metrics.slice().sort((a, b) => a - b);
  const percentile = (p: number) =>
    ((sorted[Math.ceil(p * sorted.length) - 1] ?? 0) / 1000).toFixed(2) + "s";
  useEffect(() => {
    const leave = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [onClose]);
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
                aria-current={here === id || undefined}
                onClick={() => {
                  setFilter("");
                  requestAnimationFrame(() =>
                    page.current?.querySelector("#" + id)?.scrollIntoView(),
                  );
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
        <div
          className="pages"
          ref={page}
          onScroll={(e) => {
            const box = e.currentTarget;
            const end =
              box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
            const seen = Array.from(box.querySelectorAll("section")).filter(
              (s) => end || s.offsetTop - box.offsetTop <= box.scrollTop + 90,
            );
            setHere(seen.at(-1)?.id ?? sections[0][0]);
          }}
        >
          {(problem || error) && <p role="alert">{problem || error}</p>}
          {none && <p className="none-yet">No matching settings</p>}
          <section id="general">
            <h2>General</h2>
            <Group title="Starting up">
              <Row
                label="Start hidden at sign-in"
                hint="The microphone and screen sharing stay off until you turn them on."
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
            </Group>
            <Group title="How it should answer">
              <textarea
                rows={2}
                maxLength={240}
                placeholder="Give short answers in English."
                value={book.preferences}
                onChange={(e) => update({ preferences: e.target.value })}
                aria-label="Response preferences"
              />
            </Group>
            <Typing />
          </section>
          <section id="appearance">
            <h2>Appearance</h2>
            <Appearance />
          </section>
          <section id="shortcuts">
            <h2>Shortcuts</h2>
            <Shortcuts commands={commands} />
          </section>
          <section id="voice">
            <h2>Voice</h2>
            <Group title="Microphone">
              <Row
                label="When it listens"
                hint={
                  live
                    ? "Stop the microphone to change this."
                    : book.mode === "wake"
                      ? "Listens on this computer. Start each request with “Jarvis” or “FastTalk”."
                      : book.mode === "push"
                        ? "Turn the microphone on, then hold " +
                          keys("Ctrl + Alt + Space") +
                          " in any app to talk."
                        : "Speak freely while the microphone is on. Talk over an answer to interrupt it."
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
                  label="Time until it starts speaking"
                  hint={"Last " + sorted.length + " replies"}
                >
                  <output>
                    {percentile(0.5)} typical · {percentile(0.95)} slowest
                  </output>
                </Row>
              )}
            </Group>
          </section>
          <section id="agents">
            <h2>Agents</h2>
            <Group title="Conversation agent">
              <Row
                label={"Who answers in " + book.project}
                hint={
                  locked
                    ? "Stop the conversation to change these."
                    : workspace
                      ? availability
                      : "FastTalk’s own model, on this computer."
                }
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
                  <Row
                    label="Folder it works in"
                    hint={workspace.cwd || "Choose one to start."}
                  >
                    <button
                      type="button"
                      disabled={locked}
                      onClick={async () => {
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
                    >
                      {workspace.cwd
                        ? "Change agent folder"
                        : "Choose agent folder"}
                    </button>
                  </Row>
                  <Row
                    label="Questions about your screen"
                    hint={
                      plan.screenAgent
                        ? "While you share, each question includes the current view and recent screen text. Pause to leave them out."
                        : plan.conversation +
                          " never sees your screen. " +
                          plan.vision +
                          " answers those questions."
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
                      <option value="provider">{plan.vision}</option>
                      <option value="text">
                        {plan.conversation} · text only
                      </option>
                      <option value="auto">
                        {plan.conversation} · image when supported
                      </option>
                    </select>
                  </Row>
                  <Row
                    label="Opening, searching and filling"
                    hint={
                      plan.executor?.actions === "agent"
                        ? "Handled by your task agent, " + plan.taskName + "."
                        : workspace.actions === "agent"
                          ? "Follows the agent’s own tools and permissions. FastTalk can’t verify what it controls."
                          : "FastTalk asks before each action."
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
                        ? "Matching notes from this project go along with each question. Saved chats and activity stay out."
                        : workspace.knowledge === "hindsight"
                          ? "Each question is looked up in your Hindsight bank, and up to three results go along."
                          : "The agent uses its own memory."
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
          </section>
          <section id="models">
            <h2>Models</h2>
            <Providers
              book={book}
              update={update}
              token={token}
              setToken={setToken}
            />
          </section>
          <section id="help">
            <h2>Suggestions</h2>
            <Group title="Speaking up">
              <Row
                label="Suggest help with errors and stalls"
                hint="Waits for an error, a repeated problem or a missing field. Quiet while you talk or type."
              >
                <input
                  type="checkbox"
                  className="switch"
                  checked={book.assist}
                  onChange={(e) => update({ assist: e.target.checked })}
                />
              </Row>
            </Group>
            <TaskSettings key={book.project} book={book} update={update} />
          </section>
          <section id="memory">
            <h2>Memory</h2>
            <Group title="Project">
              <Row
                label="What it remembers is kept per project"
                hint={locked && "Stop the conversation to change project."}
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
                  }}
                >
                  {book.projects.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Row>
              {!locked && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!project.trim()) return;
                    setBook((b) => changeProject(b, project));
                    setProject("");
                    setEdit("");
                    setNote("");
                    setQuery("");
                  }}
                >
                  <input
                    aria-label="New project"
                    maxLength={48}
                    value={project}
                    placeholder="New project"
                    onChange={(e) => setProject(e.target.value)}
                  />
                  <button
                    disabled={!project.trim() || book.projects.length >= 24}
                  >
                    Create
                  </button>
                </form>
              )}
            </Group>
            <Group title="Saved automatically, in every project">
              <Row label="Save questions and answers">
                <input
                  type="checkbox"
                  className="switch"
                  checked={book.saveChats}
                  onChange={(e) => update({ saveChats: e.target.checked })}
                />
              </Row>
              <Row
                label="Save window titles, app changes and task labels"
                hint="Encrypted for your account on this computer. Images and recordings are never saved."
              >
                <input
                  type="checkbox"
                  className="switch"
                  checked={book.saveActivity}
                  onChange={(e) => update({ saveActivity: e.target.checked })}
                />
              </Row>
            </Group>
            <Group title={"Remembered in " + book.project}>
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
              <div className="find">
                <input
                  aria-label="Search memory"
                  placeholder="Search by words or meaning"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <small>
                  {entries.length} {entries.length === 1 ? "item" : "items"}
                </small>
              </div>
              {entries.map((e) => (
                <article key={e.id}>
                  <div>
                    <p>{e.text}</p>
                    <small>
                      {e.until ? "Previous version · " : ""}
                      {e.source} · {new Date(e.at).toLocaleString()}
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
                      update({
                        entries: book.entries.filter((i) => i.id !== e.id),
                      });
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
              <MarkdownNotes key={book.project} book={book} save={setBook} />
            </Group>
            <Group title="Start over">
              <Row
                label={
                  clear
                    ? "This erases every project, note and preference"
                    : "Erase everything FastTalk has saved"
                }
                hint={
                  (locked || live) &&
                  "Stop the conversation and microphone first."
                }
              >
                <span className="pair">
                  {clear && (
                    <button type="button" onClick={() => setClear(false)}>
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      if (!clear) {
                        setClear(true);
                        return;
                      }
                      setToken("");
                      setBook(emptyBook());
                      setNote("");
                      setEdit("");
                      setQuery("");
                      setClear(false);
                    }}
                    disabled={locked || live}
                  >
                    {clear ? "Confirm erase" : "Erase FastTalk memory"}
                  </button>
                </span>
              </Row>
            </Group>
          </section>
          <section id="chats">
            <h2>Chats</h2>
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
            <Group title={"What works on " + osName}>
              {features.length ? (
                features.map((f) => (
                  <Row
                    key={f.id}
                    label={featureNames[f.id] ?? f.id}
                    hint={f.detail}
                  >
                    <output className={f.available ? "" : "off"}>
                      {f.available ? "Available" : "Not available"}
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
