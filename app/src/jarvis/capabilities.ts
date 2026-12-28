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
  choices?: {
    id: string;
    name: string;
    full?: string; // As the agent wrote it, when that is longer.
    group?: string;
    description?: string;
  }[];
};
// What an agent offered in its last new session, and what you picked from it.
export type Known = { options: Option[]; picked: Record<string, string> };
// The logo in front already says who makes it.
const capital = (word: string) =>
  word[0].toUpperCase() + word.slice(1).toLowerCase();
export const shortName = (name: string) =>
  name
    .trim()
    // Ids in place of names: claude-opus-4-5-20251101, claude-3-5-haiku-20241022.
    .replace(
      /^(?:.*\/)?claude-([a-z]+)-(\d{1,2})(?:[-.](\d{1,2}))?(?:-\d{8})?$/i,
      (_, kind, major, minor) =>
        capital(kind) + " " + major + (minor ? "." + minor : ""),
    )
    .replace(
      /^(?:.*\/)?claude-(\d)(?:[-.](\d))?-([a-z]+)(?:-\d{8})?$/i,
      (_, major, minor, kind) =>
        capital(kind) + " " + major + (minor ? "." + minor : ""),
    )
    // A model file: its folder, its ending and how it was made smaller say little.
    .replace(/^.*[\\/](?=[^\\/]+\.gguf$)/i, "")
    .replace(/(?:[-_.](?:i?q\d\w*|b?f16))?\.gguf$/i, "")
    .replace(/^claude\s+/i, "")
    .replace(/^x-?high$/i, "Extra high");
// Short names for what an agent lets you choose. Some agents put the provider in
// front: "Anthropic · claude-opus-5-6". Two that get the same name keep their own.
type Choice = NonNullable<Option["choices"]>[number];
export function named(choices: Choice[], models: boolean): Choice[] {
  const list = choices.map((c) => {
    const [, group, rest] =
      (models && !c.group && c.name.match(/^(.+?) · (.+)$/)) || [];
    const own = rest ?? c.name;
    return { ...c, group: group || c.group, name: shortName(own), own };
  });
  return list.map(({ own, ...c }) => {
    const twins = list.filter((o) => o.name === c.name && o.group === c.group);
    const name = twins.length > 1 ? own : c.name;
    return name === own ? { ...c, name } : { ...c, name, full: own };
  });
}
// Whose logo a model gets, when its name tells. "" is the one on this computer.
export function makerOf(c: Choice): AgentId | "" | undefined {
  const text = [c.group, c.id, c.name].join(" ");
  return /claude|anthropic/i.test(text)
    ? "claude"
    : /\bgpt|openai/i.test(text)
      ? "codex"
      : /qwen/i.test(text)
        ? ""
        : undefined;
}
export const isDefault = (name: string) => /^default\b/i.test(name);
export const tuned = (options: Option[] = []) =>
  options.filter(
    (o) =>
      o.choices && (o.category === "model" || o.category === "thought_level"),
  );
export const withPicks = (known?: Known) =>
  (known?.options ?? []).map((o) =>
    o.choices?.some((c) => c.id === known!.picked[o.id])
      ? { ...o, value: known!.picked[o.id] }
      : o,
  );
// A default model has its real name in its description: "Opus 5.6 · For …".
export const defaultName = (description = "") =>
  shortName(description.split(/ · | with /)[0]);
// "Opus 5.6" and "High".
export function modelLabel(options: Option[]) {
  const [model, effort] = ["model", "thought_level"].map((category) => {
    const o = options.find((o) => o.category === category);
    return o?.choices?.find((c) => c.id === o.value) ?? undefined;
  });
  return {
    model:
      model && isDefault(model.name) && model.description
        ? defaultName(model.description)
        : model?.name,
    effort: effort && !isDefault(effort.name) ? effort.name : undefined,
  };
}
// 371k and 1m, for counts of tokens.
export const tokens = (n: number) =>
  n < 1000
    ? String(n)
    : n < 999_500
      ? Math.round(n / 1000) + "k"
      : +(n / 1e6).toFixed(1) + "m";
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

// What can look at the screen: its name, kind of service, address and model.
export const providers: Record<string, [string, string, string, string]> = {
  builtin: ["FastTalk · Qwen3-VL", "builtin", "", ""],
  ollama: ["Ollama · local", "ollama", "", ""],
  studio: ["LM Studio · local", "chat", "http://127.0.0.1:1234/v1", ""],
  codex: ["Codex CLI · signed in", "codex", "", ""],
  openai: ["OpenAI API", "responses", "https://api.openai.com/v1", ""],
  claude: ["Claude API", "anthropic", "https://api.anthropic.com/v1", ""],
  gemini: [
    "Gemini API",
    "chat",
    "https://generativelanguage.googleapis.com/v1beta/openai",
    "",
  ],
  grok: ["Grok API", "chat", "https://api.x.ai/v1", ""],
  chat: ["OpenAI-compatible · Chat", "chat", "http://127.0.0.1:8080/v1", ""],
  responses: ["OpenAI-compatible · Responses", "responses", "", ""],
  anthropic: ["Anthropic-compatible", "anthropic", "", ""],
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
    book.provider.kind === "builtin"
      ? "Local vision"
      : (providers[book.provider.preset]?.[0] ?? book.provider.preset);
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
