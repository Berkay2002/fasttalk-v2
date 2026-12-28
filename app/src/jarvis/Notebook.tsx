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
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { BookOpen, Settings2, X, Trash2, Pencil } from "lucide-react";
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

let writes = Promise.resolve();
export function useNotebook() {
  const [book, setBook] = useState<Book>(emptyBook);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const previous = useRef<Book | null>(null);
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
    setSaving(true);
    writes = writes
      .then(async () => {
        await invoke("desktop_memory", {
          save:
            JSON.stringify(book) === JSON.stringify(emptyBook())
              ? ""
              : JSON.stringify(book),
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

export function Notebook({
  book,
  setBook,
  token,
  setToken,
  onClose,
  live,
  locked,
  saving,
  problem,
  metrics,
}: {
  token: string;
  setToken: (s: string) => void;
  book: Book;
  setBook: Dispatch<SetStateAction<Book>>;
  onClose: () => void;
  live: boolean;
  locked: boolean;
  saving: boolean;
  problem: string;
  metrics: number[];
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
              "Adapter found · Sign-in and tools checked by the agent when used.",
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
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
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
  return (
    <dialog className="notebook" ref={dialog} onCancel={onClose}>
      <header className="desk-row">
        <Settings2 />
        <h2>Companion settings</h2>
        <button aria-label="Close settings" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="pages">
        <section>
          <h3>Desktop</h3>
          <label>
            <input
              type="checkbox"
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
            Start in the tray at sign-in
          </label>
          <small>Startup leaves the microphone and capture off.</small>
          <label>
            Voice input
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
          </label>
          <small>
            {book.mode === "wake"
              ? "With the mic on, local speech recognition runs continuously. Begin each request with “Jarvis” or “FastTalk” in the same breath."
              : book.mode === "push"
                ? "Enable the mic, then hold Ctrl + Alt + Space to talk from any app. Audio input is muted between presses."
                : "Enable the mic to speak freely. Interrupt an answer by speaking."}{" "}
            {live && "Stop the microphone to change modes."}
          </small>
          <label>
            <input
              type="checkbox"
              checked={book.assist}
              onChange={(e) => update({ assist: e.target.checked })}
            />
            Suggest help with errors and stalls
          </label>
          <small>
            Waits for an error, a repeated problem or missing required input.
            Pauses during conversation.
          </small>
          <Providers
            book={book}
            update={update}
            token={token}
            setToken={setToken}
          />
          <TaskSettings key={book.project} book={book} update={update} />
          <h3>Preferences</h3>
          <textarea
            maxLength={240}
            placeholder="e.g. Give short answers in English."
            value={book.preferences}
            onChange={(e) => update({ preferences: e.target.value })}
            aria-label="Response preferences"
          />
          <small>Applied across projects. Avoid adding secrets.</small>
          {sorted.length > 0 && (
            <small>
              Time to first audio · {sorted.length} replies
              <br />
              p50 {percentile(0.5)} · p95 {percentile(0.95)}
            </small>
          )}
          <h3>Actions</h3>
          <small>
            Try “Open Notepad”, “Go to Downloads”, “Search files for invoice” or
            “Fill City with Stockholm”. You confirm each built-in action. An app
            may auto-save a field.
          </small>
        </section>
        <section>
          <h3>
            <BookOpen /> Project memory
          </h3>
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
          {locked ? (
            <small>Stop watching to switch projects.</small>
          ) : (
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
              <button disabled={!project.trim() || book.projects.length >= 24}>
                Create
              </button>
            </form>
          )}
          <h3>Conversation agent</h3>
          <select
            aria-label="Conversation agent"
            disabled={locked}
            value={workspace?.agent ?? ""}
            onChange={(e) => selectAgent(e.target.value as AgentId | "")}
          >
            <option value="">FastTalk · local</option>
            {Object.entries(agents).map(([id, entry]) => (
              <option value={id} key={id}>
                {entry.name} · ACP
              </option>
            ))}
          </select>
          {workspace && (
            <>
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
                {workspace.cwd ? "Change agent folder" : "Choose agent folder"}
              </button>
              <small style={{ overflowWrap: "anywhere" }}>
                {workspace.cwd || "Choose a folder to start."}
              </small>
              <small>
                {plan.conversation} handles conversation and can use its own
                tools, access files and retain history.
              </small>
              {workspace.agent === "hermes" && (
                <small>
                  Hermes uses its configured provider, memory and ACP tools.
                  Open Agent controls during a chat to see available models and
                  commands.
                </small>
              )}
              <h3>Screen questions</h3>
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
                <option value="provider">
                  Separate vision provider · {plan.vision}
                </option>
                <option value="text">
                  {plan.conversation} · screen text only
                </option>
                <option value="auto">
                  {plan.conversation} · image when supported
                </option>
              </select>
              <small>
                {plan.screenAgent
                  ? "On each question while watching, the agent receives the current view and recent screen text. Pause to exclude new screen evidence. Earlier messages remain in the agent session."
                  : "The agent stays connected while the vision provider handles screen questions."}
              </small>
              <h3>Computer use while sharing</h3>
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
                <option value="desktop">FastTalk · Windows actions</option>
                <option value="agent">{plan.conversation} · agent tools</option>
              </select>
              <small>
                {plan.executor?.actions === "agent"
                  ? "Handled by the separate task agent · " + plan.taskName
                  : workspace.actions === "agent"
                    ? "Open, navigate, search and fill requests go to the agent. Its tools and permissions apply. Computer control is unverified." +
                      (plan.screenAgent
                        ? ""
                        : " Screen evidence stays with your vision provider.")
                    : "FastTalk asks before running its Windows actions. Other agent requests use the agent’s own permissions."}
              </small>
              <h3>Additional knowledge</h3>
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
                <option value="notes">Include matching project notes</option>
                <option value="hindsight" disabled={!plan.bank}>
                  Include Hindsight matches
                  {!plan.bank ? " · set a bank first" : ""}
                </option>
              </select>
              <small>
                {workspace.knowledge === "notes"
                  ? "Matching notes from this project go to the agent with each question. Saved chats and activity stay out."
                  : workspace.knowledge === "hindsight"
                    ? "For each question, FastTalk queries the selected bank on localhost and sends up to three results to the agent."
                    : "The agent manages its own memory. FastTalk keeps no extra copy of agent conversations."}
              </small>
              <small>
                Speech · {plan.voice} · Local recall · {plan.recall}
              </small>
              <small role="status">{availability}</small>
            </>
          )}
          <ExecutorSettings book={book} locked={locked} update={update} />
          <label>
            <input
              type="checkbox"
              checked={book.saveChats}
              onChange={(e) => update({ saveChats: e.target.checked })}
            />
            Save questions and answers
          </label>
          <label>
            <input
              type="checkbox"
              checked={book.saveActivity}
              onChange={(e) => update({ saveActivity: e.target.checked })}
            />
            Save window titles, app changes and task labels
          </label>
          <small>
            These switches apply to all projects. External agent chats stay out
            of this notebook. Saved items are encrypted for this Windows user.
            No images or recordings are saved.
          </small>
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
              placeholder="Remember a fact, e.g. Release = Friday"
            />
            <button disabled={!note.trim() || sensitive(note)}>
              {edit ? "Update" : "Save note"}
            </button>
          </form>
          <MarkdownNotes key={book.project} book={book} save={setBook} />
          <input
            aria-label="Search memory"
            placeholder="Search by words or meaning…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <small>
            {saving ? "Saving…" : entries.length + " items · " + book.project}
          </small>
          {entries.map((e) => (
            <article key={e.id}>
              <small>
                {e.until ? "Previous version · " : ""}
                {e.source} · {new Date(e.at).toLocaleString()}
              </small>
              <div>{e.text}</div>
              <div className="desk-row">
                {e.kind === "note" && !e.until && (
                  <button
                    aria-label="Edit note"
                    onClick={() => {
                      setEdit(e.id);
                      setNote(e.text);
                    }}
                  >
                    <Pencil />
                    Edit
                  </button>
                )}
                <button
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
                  Forget
                </button>
              </div>
            </article>
          ))}
          <button
            className="stop"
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
            {clear
              ? "Confirm erase all projects and preferences"
              : "Erase FastTalk memory"}
          </button>
          {clear && <button onClick={() => setClear(false)}>Cancel</button>}
        </section>
      </div>
      {(problem || error) && <p role="alert">{problem || error}</p>}
    </dialog>
  );
}
