import type { AgentTurn } from "./evidence.ts";
import { Channel, invoke } from "@tauri-apps/api/core";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { connectAgent } from "./agent.ts";
import type { Work } from "./work.ts";
import type {
  Approval,
  Workspace,
  AgentSession,
  Controls,
} from "./capabilities.ts";

export function openAgent(
  key: string,
  workspace: Workspace,
  show: (value: Approval | null) => void,
  progress: (text: string) => void,
  publish: (controls: Controls) => void,
  notice: (message: string) => void,
  report?: (work: Work) => void,
): AgentSession {
  const id = crypto.randomUUID();
  const output = new Channel<ArrayBuffer>();
  let ended = false;
  const input = new ReadableStream<Uint8Array>({
    start(controller) {
      output.onmessage = (bytes) => {
        if (ended) return;
        if (bytes.byteLength) controller.enqueue(new Uint8Array(bytes));
        else {
          ended = true;
          controller.close();
        }
      };
    },
    cancel() {
      ended = true;
    },
  });
  const decoder = new TextDecoder();
  const writer = new WritableStream<Uint8Array>({
    write(bytes) {
      return invoke<void>("desktop_agent_write", {
        id,
        data: decoder.decode(bytes, { stream: true }),
      });
    },
  });
  const agent = connectAgent(
    ndJsonStream(writer, input),
    workspace.cwd,
    show,
    progress,
    publish,
    notice,
    report,
  );
  const started = invoke("desktop_agent_open", {
    id,
    key,
    agent: workspace.agent,
    cwd: workspace.cwd,
    output,
  });
  void started.catch(() => agent.close());
  void agent.closed
    .then(() => started)
    .then(() => invoke("desktop_agent_close", { id }))
    .catch(() => {});
  let queue: Promise<unknown> = started;
  let revision = 0;
  function enqueue<T>(op: () => Promise<T>) {
    const value = queue.then(op);
    queue = value.catch(() => {});
    return value;
  }
  return {
    get sessionId() {
      return agent.sessionId;
    },
    list(cursor) {
      return enqueue(() => agent.list(cursor));
    },
    load(id) {
      return enqueue(() => agent.load(id));
    },
    inspect() {
      return enqueue(agent.inspect);
    },
    configure(id, value) {
      return enqueue(() => agent.configure(id, value));
    },
    ask(turnData: AgentTurn) {
      const turn = ++revision;
      const result = queue.then(() => {
        if (turn !== revision) throw Error("Interrupted");
        return agent.ask(turnData);
      });
      queue = result.catch(() => {});
      return result;
    },
    interrupt() {
      revision++;
      agent.interrupt();
    },
    close() {
      revision++;
      agent.close();
    },
  };
}
