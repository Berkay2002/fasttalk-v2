import { Logo } from "./Logo";
import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { Check, Folder, Plus, X } from "lucide-react";
import {
  agents,
  type AgentId,
  type AgentSession,
  type SavedSession,
  type Workspace,
} from "./capabilities";
import { maxAgents, type Slot, type Thread } from "./thread";
import type { Book } from "./memory";
import { errorMessage } from "../bridge";

export function ThreadPanel({
  book,
  thread,
  initial,
  connect,
  choose,
  close,
}: {
  book: Book;
  thread: Thread;
  initial?: Slot | "add";
  connect: (workspace: Workspace) => AgentSession;
  choose: (slot: Slot, transfer: boolean) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(
    initial === "add" ? undefined : initial,
  );
  const [adding, setAdding] = useState(initial === "add");
  const [agent, setAgent] = useState<AgentId>("claude");
  const [folder, setFolder] = useState<string>();
  const [problem, setProblem] = useState("");
  const [found, setFound] = useState<Partial<Record<AgentId, string>>>({});
  const [, redraw] = useState(0);
  const preset = book.workspaces.find(
    (w) => w.agent === agent && w.project === book.project,
  );
  const cwd =
    folder ??
    preset?.cwd ??
    thread.active.workspace?.cwd ??
    thread.slots.find((s) => s.workspace)?.workspace?.cwd ??
    "";
  const missed = thread.missed(selected);
  const [transfer, setTransfer] = useState(false);
  const target: Workspace | undefined = adding
    ? {
        project: book.project,
        agent,
        cwd,
        screen: preset?.screen ?? "provider",
        actions: preset?.actions ?? "desktop",
        knowledge: preset?.knowledge ?? "native",
      }
    : selected?.workspace;
  const browser = useRef<AgentSession | null>(null);
  const [saved, setSaved] = useState<SavedSession[]>();
  const [cursor, setCursor] = useState<string>();
  const [resume, setResume] = useState("");
  const [loading, setLoading] = useState(false);
  function reset() {
    browser.current?.close();
    browser.current = null;
    setSaved(undefined);
    setCursor(undefined);
    setResume("");
    setProblem("");
    setLoading(false);
  }
  async function browse() {
    if (!target || loading) return;
    const client = browser.current ?? connect(target);
    browser.current = client;
    setLoading(true);
    setProblem("");
    try {
      const result = await client.list(cursor);
      if (browser.current !== client) return;
      const available = result.sessions.filter(
        (s) =>
          !thread.slots.some(
            (slot) =>
              slot.workspace?.agent === agent &&
              slot.client?.sessionId === s.sessionId,
          ),
      );
      setSaved((old) =>
        Array.from(
          new Map(
            [...(old ?? []), ...available].map((s) => [s.sessionId, s]),
          ).values(),
        ),
      );
      setCursor(result.nextCursor ?? undefined);
    } catch (e) {
      if (browser.current === client) {
        reset();
        setProblem(errorMessage(e));
      }
    } finally {
      if (browser.current === client) setLoading(false);
    }
  }
  async function switchTo() {
    const client = browser.current;
    try {
      if (!adding) return choose(selected!, transfer);
      if (!client || !resume) {
        reset();
        return choose(thread.add(target), transfer);
      }
      setLoading(true);
      const options = await client.load(resume);
      if (browser.current !== client) return;
      const slot = thread.add(target);
      slot.client = client;
      slot.options = options;
      slot.savedTitle =
        saved?.find((s) => s.sessionId === resume)?.title ?? resume;
      browser.current = null;
      choose(slot, transfer);
    } catch (e) {
      if (client !== browser.current) return;
      reset();
      setProblem(errorMessage(e));
    }
  }
  const full = thread.slots.filter((s) => s.workspace).length >= maxAgents;
  useEffect(() => {
    ref.current?.showModal();
    let done = false;
    for (const id of Object.keys(agents) as AgentId[]) {
      void invoke("desktop_agent_discover", { agent: id })
        .then(() => {
          if (!done) setFound((old) => ({ ...old, [id]: "" }));
        })
        .catch((e) => {
          if (!done) setFound((old) => ({ ...old, [id]: errorMessage(e) }));
        });
    }
    return () => {
      done = true;
      browser.current?.close();
      browser.current = null;
    };
  }, []);
  return (
    <dialog className="agent-settings thread-panel" ref={ref} onCancel={close}>
      <header>
        <h2>Who are you talking to?</h2>
        <button
          className="quiet icon"
          aria-label="Close sessions"
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="agent-body">
        <small>
          Everyone shares this thread, and keeps their own tools, model and
          history.
        </small>
        {thread.slots.map((slot) => (
          <div key={slot.id} className="pair">
            <button
              className="session-choice"
              title={[slot.savedTitle, slot.workspace?.cwd]
                .filter(Boolean)
                .join(" · ")}
              aria-pressed={!adding && (selected ?? thread.active) === slot}
              disabled={slot === thread.active || slot.disconnected}
              onClick={() => {
                reset();
                setSelected(slot);
                setAdding(false);
                setTransfer(false);
                setProblem("");
              }}
            >
              <Logo of={slot.workspace?.agent} />
              <span>
                <strong>{slot.name}</strong>
                <small>
                  {slot.disconnected
                    ? "Disconnected"
                    : slot === thread.active
                      ? "Current"
                      : slot.client
                        ? "Connected"
                        : slot.workspace
                          ? "Ready to connect"
                          : "On this computer"}
                  {slot.savedTitle && " · " + slot.savedTitle}
                  {slot.workspace ? " · " + slot.workspace.cwd : ""}
                </small>
              </span>
              {thread.active === slot && <Check />}
            </button>
            {slot !== thread.active && slot.workspace && (
              <button
                className="quiet icon"
                aria-label={"Close " + slot.name + " session"}
                onClick={() => {
                  thread.remove(slot);
                  if (slot === selected) setSelected(undefined);
                  redraw((n) => n + 1);
                }}
              >
                <X />
              </button>
            )}
          </div>
        ))}
        {!adding && (
          <button
            disabled={full}
            onClick={() => {
              setAdding(true);
              setSelected(undefined);
              setTransfer(false);
              setProblem("");
            }}
          >
            <Plus />
            New agent session
          </button>
        )}
        {full && (
          <small>Close an inactive agent to make room for a new one.</small>
        )}
        {adding && (
          <>
            <select
              aria-label="New session agent"
              value={agent}
              onChange={(e) => {
                reset();
                setAgent(e.target.value as AgentId);
                setFolder(undefined);
                setTransfer(false);
              }}
            >
              {Object.entries(agents).map(([id, a]) => (
                <option key={id} value={id}>
                  {a.name}
                  {found[id as AgentId] ? " · unavailable" : ""}
                </option>
              ))}
            </select>
            <button
              onClick={async () => {
                try {
                  const path = await open({
                    directory: true,
                    multiple: false,
                    title: "Working folder for this session",
                  });
                  if (path) {
                    reset();
                    setFolder(path);
                  }
                } catch (e) {
                  setProblem(errorMessage(e));
                }
              }}
            >
              <Folder />
              {cwd ? "Change folder" : "Choose folder"}
            </button>
            <small>{cwd}</small>
            {found[agent] !== "" && (
              <small role="status">{found[agent] ?? "Checking adapter…"}</small>
            )}
            {(!saved || cursor) && (
              <button
                disabled={loading || !cwd || found[agent] !== ""}
                onClick={browse}
              >
                {loading
                  ? "Connecting…"
                  : cursor
                    ? "More saved sessions"
                    : "Browse saved sessions"}
              </button>
            )}
            {saved &&
              (saved.length ? (
                <>
                  <select
                    aria-label="Saved conversation"
                    disabled={loading}
                    value={resume}
                    onChange={(e) => setResume(e.target.value)}
                  >
                    <option value="">Start fresh</option>
                    {saved.map((s) => (
                      <option value={s.sessionId} key={s.sessionId}>
                        {s.title || s.sessionId}
                        {s.updatedAt
                          ? " · " + new Date(s.updatedAt).toLocaleString()
                          : ""}
                      </option>
                    ))}
                  </select>
                  {resume && (
                    <small>
                      The agent continues its saved conversation. Previous
                      messages stay with the agent.
                    </small>
                  )}
                </>
              ) : (
                <small>No other saved sessions in this folder.</small>
              ))}
          </>
        )}
        {(adding || selected) && (
          <>
            {target && (
              <small>
                Screen questions ·{" "}
                {target.screen === "auto"
                  ? "Image when supported"
                  : target.screen === "text"
                    ? "Screen text"
                    : "Separate vision provider"}{" "}
                · Knowledge ·{" "}
                {target.knowledge === "notes"
                  ? "Project notes"
                  : target.knowledge === "hindsight"
                    ? "Hindsight"
                    : "Agent memory"}
              </small>
            )}
            {!!missed.length && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={transfer}
                    onChange={(e) => setTransfer(e.target.checked)}
                  />
                  Include recent chat with the next question
                </label>
                <details>
                  <summary>
                    Review {missed.length}{" "}
                    {missed.length === 1 ? "exchange" : "exchanges"}
                  </summary>
                  <small>
                    Only the excerpts below go to the selected conversation.
                    Questions routed to another provider will leave them queued.
                  </small>
                  {missed.map((m, i) => (
                    <section key={i}>
                      <strong>{m.from}</strong>
                      <p>{m.question}</p>
                      <small>{m.answer}</small>
                    </section>
                  ))}
                </details>
              </>
            )}
          </>
        )}
      </div>
      {(adding || selected) && (
        <footer>
          {problem && <p role="alert">{problem}</p>}
          <button
            className="primary"
            disabled={loading || (adding && (!cwd || found[agent] !== ""))}
            onClick={switchTo}
          >
            Switch session
          </button>
        </footer>
      )}
    </dialog>
  );
}
