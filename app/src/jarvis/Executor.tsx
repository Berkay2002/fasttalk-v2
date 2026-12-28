import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Forward, Square, SlidersHorizontal } from "lucide-react";
import { errorMessage } from "../bridge";
import { osName } from "../platform";
import { Group, Row } from "./Settings";
import { openAgent } from "./agentTransport";
import {
  agents,
  agentMessage,
  capabilities,
  chooseExecutor,
  type Controls,
  type AgentId,
  type AgentSession,
  type Approval,
  type Workspace,
} from "./capabilities";
import type { Book } from "./memory";
import { sources, type Reading, type AgentTurn } from "./evidence";

export function ExecutorSettings({
  book,
  locked,
  update,
}: {
  book: Book;
  locked: boolean;
  update: (patch: Partial<Book>) => void;
}) {
  const { executor, taskName } = capabilities(book);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    setError("");
    setStatus("");
    if (executor)
      void invoke("desktop_agent_discover", { agent: executor.agent })
        .then(() => {
          if (!stale)
            setStatus("Ready. Say “Delegate” and what you want done.");
        })
        .catch((e) => {
          if (!stale) setStatus(errorMessage(e));
        });
    return () => {
      stale = true;
    };
  }, [executor?.agent]);
  const change = (
    patch: Partial<Pick<Workspace, "cwd" | "screen" | "actions">>,
  ) => {
    if (executor)
      update({ executors: chooseExecutor(book, executor.agent, patch) });
  };
  return (
    <Group title="Task agent">
      <Row
        label="Works on tasks while you keep talking"
        hint={
          executor
            ? error || status || "Say “Delegate” and what you want done."
            : "A second agent with its own session, tools and permissions."
        }
      >
        <select
          aria-label="Task agent"
          disabled={locked}
          value={executor?.agent ?? ""}
          onChange={(e) =>
            update({
              executors: chooseExecutor(book, e.target.value as AgentId | ""),
            })
          }
        >
          <option value="">No separate agent</option>
          {Object.entries(agents).map(([id, a]) => (
            <option key={id} value={id}>
              {a.name}
            </option>
          ))}
        </select>
      </Row>
      {executor && (
        <>
          <Row
            label="Task folder"
            hint={executor.cwd || "Choose one before you delegate."}
          >
            <button
              type="button"
              disabled={locked}
              onClick={async () => {
                try {
                  const cwd = await open({
                    directory: true,
                    multiple: false,
                    title: "Task working folder",
                  });
                  if (cwd) {
                    change({ cwd });
                    setError("");
                  }
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            >
              {executor.cwd ? "Change task folder" : "Choose task folder"}
            </button>
          </Row>
          <Row
            label="What the task agent sees"
            hint={
              executor.screen === "text" || executor.screen === "auto"
                ? "While you share, each task includes the current view and recent screen text."
                : "Only your request. Your chat and notes stay out."
            }
          >
            <select
              aria-label="Task screen access"
              disabled={locked}
              value={executor.screen ?? "provider"}
              onChange={(e) =>
                change({ screen: e.target.value as Workspace["screen"] })
              }
            >
              <option value="provider">Request only</option>
              <option value="text">Include screen text</option>
              <option value="auto">Include text and image</option>
            </select>
          </Row>
          <Row
            label={
              "Route " +
              osName +
              " action requests to " +
              taskName +
              " while sharing"
            }
            hint="Opening, searching and filling then follow the agent’s own permissions. It may lack desktop tools."
          >
            <input
              disabled={locked}
              type="checkbox"
              className="switch"
              checked={executor.actions === "agent"}
              onChange={(e) =>
                change({ actions: e.target.checked ? "agent" : "desktop" })
              }
            />
          </Row>
        </>
      )}
    </Group>
  );
}

type TaskTurn = {
  who: "You" | "Jarvis" | "Activity";
  text: string;
  source: string;
  delegated: true;
  evidence?: Reading[];
};

export function useExecutor(
  workspace: Workspace | undefined,
  append: (turn: TaskTurn) => void,
) {
  const client = useRef<AgentSession | null>(null);
  const current = useRef<symbol | null>(null);
  const [options, setOptions] = useState<Controls | null>(null);
  const [request, setRequest] = useState("");
  const [approval, setApproval] = useState<Approval | null>(null);
  const [update, setUpdate] = useState("");
  const name = workspace ? agents[workspace.agent].name : "";
  function reset() {
    current.current = null;
    setRequest("");
    setApproval(null);
    setUpdate("");
  }
  function close() {
    reset();
    setOptions(null);
    client.current?.close();
    client.current = null;
  }
  useEffect(
    () => () => {
      current.current = null;
      client.current?.close();
      client.current = null;
    },
    [],
  );
  function cancel() {
    if (!current.current) return;
    client.current?.interrupt();
    reset();
    append({
      who: "Activity",
      text: "Cancellation requested.",
      source: "Task · " + name,
      delegated: true,
    });
  }
  function connect(key: string) {
    if (!key || !workspace?.cwd)
      throw Error("Choose a task folder in settings before connecting.");
    return (client.current ??= openAgent(
      key,
      workspace,
      setApproval,
      setUpdate,
      setOptions,
      (text) => {
        if (client.current)
          append({
            who: "Activity",
            text,
            source: "Task · " + name,
            delegated: true,
          });
      },
    ));
  }
  async function inspect(key: string) {
    const session = connect(key);
    try {
      await session.inspect();
    } catch (e) {
      if (client.current === session) close();
      throw e;
    }
  }
  function start(key: string, turn: AgentTurn) {
    if (!workspace?.cwd)
      throw Error("Choose a task agent and working folder in settings.");
    if (current.current)
      throw Error(
        name + " is still working. Cancel that task or wait for its result.",
      );
    const id = Symbol();
    const source = "Task · " + name;
    const session = connect(key);
    current.current = id;
    setRequest(turn.question);
    setUpdate("");
    append({ who: "You", text: turn.question, source, delegated: true });
    void session
      .ask(turn)
      .then((answer) => {
        if (current.current !== id) return;
        const view = turn.evidence?.view;
        const context = view
          ? " · " +
            view.app +
            " · " +
            new Date(view.at).toLocaleTimeString() +
            " · " +
            (answer.input === "image" ? "image + text" : "screen text")
          : "";
        append({
          who: "Jarvis",
          text: agentMessage(answer),
          source:
            source +
            context +
            (answer.toolReport ? " · Agent reported " + answer.toolReport : ""),
          evidence: sources(turn.evidence),
          delegated: true,
        });
      })
      .catch((e) => {
        if (current.current !== id) return;
        session.close();
        client.current = null;
        setOptions(null);
        append({
          who: "Activity",
          text: "Task stopped. " + errorMessage(e),
          source,
          delegated: true,
        });
      })
      .finally(() => {
        if (current.current === id) reset();
      });
  }
  return {
    start,
    cancel,
    close,
    request,
    approval,
    update,
    name,
    connect,
    inspect,
    options,
  };
}

export function TaskBar({
  task,
  delegate,
  inspect,
  ready,
}: {
  task: ReturnType<typeof useExecutor>;
  delegate: () => void;
  inspect: () => void;
  ready: boolean;
}) {
  const { request, name } = task;
  if (!name) return null;
  if (!request)
    return (
      <div className="delegate">
        <button
          className="quiet"
          disabled={!ready}
          onClick={delegate}
          title="Send the draft as a separate task"
        >
          <Forward />
          Delegate to {name}
        </button>
        <button
          className="quiet icon"
          aria-label="Task controls"
          title="Task models, settings and commands"
          onClick={inspect}
        >
          <SlidersHorizontal />
        </button>
      </div>
    );
  return (
    <div className="strip" role="status">
      <span title={request}>
        <b>{name}</b> · {task.update || request}
      </span>
      <button
        className="quiet icon"
        onClick={task.cancel}
        aria-label="Cancel delegated task"
        title="Cancel delegated task"
      >
        <Square fill="currentColor" />
      </button>
    </div>
  );
}

export function Permission({
  approval,
  name,
}: {
  approval: Approval;
  name: string;
}) {
  const [what, ...where] = approval.title.split(" · ");
  // The main button is last, where every question here has it.
  const options = [...approval.options].sort(
    (a, b) => Number(a.kind === "allow_once") - Number(b.kind === "allow_once"),
  );
  return (
    <div className="offer" role="group" aria-label={name + " permission"}>
      <span>
        {name} · {what}
        {!!where.length && <small>{where.join(" · ")}</small>}
      </span>
      <div>
        <button className="quiet" onClick={() => approval.choose()}>
          Cancel request
        </button>
        {options.map((o) => (
          <button
            key={o.optionId}
            className={o.kind === "allow_once" ? "primary" : ""}
            onClick={() => approval.choose(o.optionId)}
          >
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}
