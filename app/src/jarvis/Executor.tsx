import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { SendHorizontal, Square, SlidersHorizontal } from "lucide-react";
import { errorMessage } from "../bridge";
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
            setStatus(
              "Adapter found · Tools and sign-in depend on the session.",
            );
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
    <>
      <h3>Task agent</h3>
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
      {executor ? (
        <>
          <small>
            Say “Delegate” followed by a request, or use the task button.{" "}
            {taskName} works in a separate session with its own tools,
            permissions and memory. Your chat stays available.
          </small>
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
          <small style={{ overflowWrap: "anywhere" }}>
            {executor.cwd || "Choose a working folder before delegating."}
          </small>
          <select
            aria-label="Task screen access"
            disabled={locked}
            value={executor.screen ?? "provider"}
            onChange={(e) =>
              change({ screen: e.target.value as Workspace["screen"] })
            }
          >
            <option value="provider">Request only · no screen</option>
            <option value="text">Include screen text</option>
            <option value="auto">
              Include screen text and image when supported
            </option>
          </select>
          <small>
            {executor.screen === "text" || executor.screen === "auto"
              ? "While sharing, each task includes the current view and recent screen text. Pause to exclude new evidence."
              : "Only your task request goes to this session. FastTalk leaves your chat and notebook out."}
          </small>
          <label>
            <input
              disabled={locked}
              type="checkbox"
              checked={executor.actions === "agent"}
              onChange={(e) =>
                change({ actions: e.target.checked ? "agent" : "desktop" })
              }
            />
            Route Windows action requests to {taskName} while sharing
          </label>
          <small>
            When selected, the task agent handles open, navigation, search and
            fill requests using its own permissions. The agent may lack desktop
            tools.
          </small>
          <small role="status">{error || status}</small>
        </>
      ) : (
        <small>
          Choose a separate agent for tasks while keeping your current
          conversation.
        </small>
      )}
    </>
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
  const { request, approval, name } = task;
  if (!name) return null;
  if (!request)
    return (
      <div className="shortcuts">
        <button
          disabled={!ready}
          onClick={delegate}
          title="Send the draft as a separate task"
        >
          <SendHorizontal />
          Delegate to {name}
        </button>
        <button
          aria-label="Task controls"
          title="Task models, settings and commands"
          onClick={inspect}
        >
          <SlidersHorizontal />
        </button>
      </div>
    );
  return (
    <>
      <div className="desk-row task-progress" role="status">
        <span title={request}>
          <b>{name}</b> · {task.update || request}
        </span>
        <button
          onClick={task.cancel}
          aria-label="Cancel delegated task"
          title="Cancel delegated task"
        >
          <Square />
        </button>
      </div>
      {approval && <Permission approval={approval} name={"Task · " + name} />}
    </>
  );
}

export function Permission({
  approval,
  name,
}: {
  approval: Approval;
  name: string;
}) {
  return (
    <div className="offer" role="group" aria-label={name + " permission"}>
      <span>
        <b>{name}</b> · {approval.title}
      </span>
      <div className="desk-row">
        {approval.options.map((o) => (
          <button key={o.optionId} onClick={() => approval.choose(o.optionId)}>
            {o.name}
          </button>
        ))}
        <button onClick={() => approval.choose()}>Cancel request</button>
      </div>
    </div>
  );
}
