import type { AgentTurn } from "./evidence.ts";
import type { Step } from "./work.ts";
import type { Book } from "./memory.ts";

export const agents = {
  claude: { name: "Claude Code" },
  codex: { name: "Codex" },
  hermes: { name: "Hermes" },
} as const;
export type AgentId = keyof typeof agents;
export type Workspace = {
  project: string;
  agent: AgentId;
  cwd: string;
  inactive?: boolean;
  knowledge?: "native" | "notes" | "hindsight";
  actions?: "desktop" | "agent";
  screen?: "provider" | "text" | "auto";
};
export type Approval = {
  title: string;
  options: readonly { optionId: string; name: string; kind?: string }[];
  choose: (optionId?: string) => void;
};
export type Option = {
  id: string;
  name: string;
  description?: string;
  category?: string;
  value: string | boolean;
  choices?: { id: string; name: string; group?: string }[];
};
export type Controls = AgentFeatures & {
  options: Option[];
  commands: { name: string; description: string }[];
  usage?: { used: number; size: number }; // Of its context window, in tokens.
};
export type SavedSession = {
  sessionId: string;
  title?: string | null;
  updatedAt?: string | null;
};
export type AgentSession = {
  readonly sessionId: string;
  list(
    cursor?: string,
  ): Promise<{ sessions: SavedSession[]; nextCursor?: string | null }>;
  load(id: string): Promise<Controls>;
  inspect(): Promise<void>;
  configure(id: string, value: string | boolean): Promise<void>;
  ask(turn: AgentTurn): Promise<{
    text: string;
    failedTool: boolean;
    toolReport: string;
    steps: Step[];
    input: "text" | "image" | "chat";
  }>;
  interrupt(): void;
  close(): void;
};
export type AgentFeatures = {
  image: boolean;
  loadSession: boolean;
  files?: boolean;
};

export function capabilities(book: Book, override?: Workspace | null) {
  const workspace =
    override === null
      ? undefined
      : (override ??
        book.workspaces.find((w) => w.project === book.project && !w.inactive));
  const executor = book.executors.find(
    (w) => w.project === book.project && !w.inactive,
  );
  const agent = workspace ? agents[workspace.agent] : undefined;
  const screen = workspace?.screen ?? "provider";
  const vision =
    book.provider.kind === "builtin" ? "Local vision" : book.provider.preset;
  const bank = book.banks.find((b) => b.project === book.project)?.id;
  return {
    workspace,
    executor,
    taskName: executor ? agents[executor.agent].name : undefined,
    agent,
    conversation: agent?.name ?? "Local chat",
    screen,
    vision,
    screenAgent: screen === "provider" ? undefined : workspace,
    screenLabel: agent && screen !== "provider" ? agent.name : vision,
    bank,
    recall: bank ? "Notebook + Hindsight" : "Notebook",
    voice: book.piper ? "Piper" : "Kokoro",
  };
}

// Explicit text-only selection takes precedence over a remote's image support.
export function screenInput(
  turn: AgentTurn,
  features: AgentFeatures,
): "text" | "image" | "chat" {
  if (!turn.evidence) return "chat";
  return features.image && turn.evidence.jpeg ? "image" : "text";
}

// Retain each agent's working folder and screen preference across switches.
export function chooseWorkspace(
  book: Book,
  id: AgentId | "",
  patch: Partial<
    Pick<Workspace, "cwd" | "screen" | "knowledge" | "actions">
  > = {},
) {
  const previous = book.workspaces.find(
    (w) => w.project === book.project && w.agent === id,
  );
  const rest = book.workspaces
    .filter((w) => w.project !== book.project || w.agent !== id)
    .map((w) => (w.project === book.project ? { ...w, inactive: true } : w));
  if (!id) return rest;
  return [
    ...rest,
    {
      project: book.project,
      agent: id,
      cwd: previous?.cwd ?? capabilities(book).workspace?.cwd ?? "",
      screen: previous?.screen ?? "provider",
      actions: previous?.actions ?? "desktop",
      knowledge: previous?.knowledge ?? "native",
      ...patch,
    },
  ];
}

// Task sessions never inherit screen access or extra knowledge from another role.
export function chooseExecutor(
  book: Book,
  id: AgentId | "",
  patch: Partial<Pick<Workspace, "cwd" | "screen" | "actions">> = {},
) {
  const previous = book.executors.find(
    (w) => w.project === book.project && w.agent === id,
  );
  const folder =
    book.workspaces.find((w) => w.project === book.project && w.agent === id)
      ?.cwd ?? capabilities(book).workspace?.cwd;
  return chooseWorkspace({ ...book, workspaces: book.executors }, id, {
    cwd: previous?.cwd ?? folder ?? "",
    ...patch,
  });
}

export function delegatedRequest(input: string) {
  return input
    .trim()
    .match(
      /^(?:delegate(?: this task)?[,:]?|run (?:this )?in (?:the )?background[,:]?)\s+(.+)$/i,
    )?.[1]
    ?.trim();
}

export function agentMessage(answer: { text: string; failedTool: boolean }) {
  return answer.failedTool
    ? "A tool call failed. Check the result before relying on this answer.\n" +
        answer.text
    : answer.text;
}
