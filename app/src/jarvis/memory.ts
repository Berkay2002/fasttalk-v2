import type { Workspace } from "./capabilities.ts";
import type { Checklist } from "./checklist.ts";
import type { Chat } from "./chats.ts";
export type Mode = "open" | "wake" | "push";
export type Entry = {
  id: string;
  project: string;
  kind: "note" | "conversation" | "activity";
  text: string;
  at: number;
  until?: number;
  source: string;
};
export type Provider = {
  preset: string;
  kind: string;
  base: string;
  model: string;
};
export type Embedding = {
  project: string;
  kind: "ollama" | "lmstudio";
  model: string;
};
export type HelpKind = "error" | "missing" | "failure" | "goal";
export type Feedback = {
  project: string;
  app: string;
  kind: HelpKind;
  count: number;
  until: number;
};
export type TaskRule = { name: string; phrases: string[] };
export type Book = {
  workspaces: Workspace[];
  executors: Workspace[];
  embeddings: Embedding[];
  feedback: Feedback[];
  taskRules: { project: string; rules: TaskRule[] }[];

  checklists: Checklist[];
  provider: Provider;
  piper: boolean;
  banks: { project: string; id: string }[];
  version: 1;
  project: string;
  projects: string[];
  preferences: string;
  saveChats: boolean;
  saveActivity: boolean;
  mode: Mode;
  assist: boolean;
  entries: Entry[];
  chats: Chat[];
  keepChats: boolean; // Off: chats live until the app closes.
};
export function emptyBook(): Book {
  return {
    workspaces: [],
    executors: [],
    embeddings: [],
    feedback: [],
    taskRules: [],
    checklists: [],
    provider: { preset: "builtin", kind: "builtin", base: "", model: "" },
    piper: false,
    banks: [],
    version: 1,
    project: "General",
    projects: ["General"],
    preferences: "",
    saveChats: false,
    saveActivity: false,
    mode: "open",
    assist: false,
    entries: [],
    chats: [],
    keepChats: false,
  };
}
export function parseBook(data: string | null): Book {
  if (!data) return emptyBook();
  const b = JSON.parse(data);
  if (
    b.version !== 1 ||
    !Array.isArray(b.entries) ||
    !Array.isArray(b.projects) ||
    !b.projects.includes(b.project) ||
    !["open", "wake", "push"].includes(b.mode)
  )
    throw Error(
      "Could not read the local notebook. It has not been overwritten.",
    );
  return { ...emptyBook(), ...b };
}
export function changeProject(book: Book, name: string): Book {
  const requested = name.trim().slice(0, 48);
  if (!requested) return book;
  const existing = book.projects.find(
    (p) => p.toLowerCase() === requested.toLowerCase(),
  );
  if (!existing && book.projects.length >= 24) return book;
  return {
    ...book,
    project: existing ?? requested,
    projects: existing ? book.projects : [...book.projects, requested],
  };
}
// Projects are kept by name, so a new name has to reach everything in them.
export function renameProject(book: Book, from: string, to: string): Book {
  const name = to.trim().slice(0, 48);
  const taken = book.projects.some(
    (p) => p !== from && p.toLowerCase() === name.toLowerCase(),
  );
  if (!name || taken || !book.projects.includes(from)) return book;
  return eachProject(book, (p) => (p === from ? name : p));
}
export function removeProject(book: Book, name: string): Book {
  if (!book.projects.includes(name) || book.projects.length < 2) return book;
  const next = eachProject(book, (p) => (p === name ? null : p));
  return book.project === name ? { ...next, project: next.projects[0] } : next;
}
function eachProject(book: Book, to: (name: string) => string | null): Book {
  const rows = <T extends { project: string }>(list: T[]): T[] =>
    list.flatMap((row) => {
      const project = to(row.project);
      return project === null ? [] : [{ ...row, project }];
    });
  return {
    ...book,
    project: to(book.project) ?? book.project,
    projects: book.projects.flatMap((p) => to(p) ?? []),
    workspaces: rows(book.workspaces),
    executors: rows(book.executors),
    embeddings: rows(book.embeddings),
    feedback: rows(book.feedback),
    taskRules: rows(book.taskRules),
    checklists: rows(book.checklists),
    banks: rows(book.banks),
    entries: rows(book.entries),
    chats: rows(book.chats).map((c) =>
      c.workspace
        ? { ...c, workspace: { ...c.workspace, project: c.project } }
        : c,
    ),
  };
}
export const terms = (s: string) =>
  Array.from(
    new Set(
      s
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\d][\p{L}\d_-]*/gu) ?? [],
    ),
  ).filter(
    (t) =>
      !/^(the|it|a|what|was|in|is|of|that|to|did|you|about|do|how|my|me|and|i|remember|we|from|when|were|on|for|this|previous|last|before|where|why|with|have|said|our|are|which|your|earlier|tell)$/.test(
        t,
      ),
  );
export const sensitive = (s: string) =>
  /\b(password|passcode|secret|security code|one.time code|bearer|otp|api[ _-]?key|private key|cvv|lösenord|access token|pin)\b|(?:sk-|ghp_)[\w-]{12,}/i.test(
    s,
  );
function noteKey(s: string) {
  return s
    .match(/^([^=\n]{1,60}?)(?:\s*=\s*|\s+is\s+)(?=.)/i)?.[1]
    ?.trim()
    .toLowerCase();
}
export function retain(
  book: Book,
  kind: Entry["kind"],
  text: string,
  source: string,
  at = Date.now(),
  replace?: string,
): Book {
  text = text.trim().slice(0, 650);
  if (!text || sensitive(text) || sensitive(source)) return book;
  const key =
    kind === "note" && !source.startsWith("Markdown · ") ? noteKey(text) : null;
  const same = (e: Entry) =>
    e.project === book.project && e.kind === kind && !e.until;
  if (
    kind === "note" &&
    !replace &&
    book.entries.some(
      (e) => same(e) && e.text.toLowerCase() === text.toLowerCase(),
    )
  )
    return book;
  const entry: Entry = {
    kind,
    project: book.project,
    text,
    source: source.slice(0, 110),
    at,
    id: crypto.randomUUID(),
  };
  const entries = [
    entry,
    ...book.entries.map((e) =>
      same(e) && (e.id === replace || (key && noteKey(e.text) === key))
        ? { ...e, until: at }
        : e,
    ),
  ];
  // Automatically collected events can never evict a user-written note.
  const limits = { note: 80, activity: 60, conversation: 70 };
  if (
    kind === "note" &&
    entries.filter((e) => e.kind === "note" && !e.until).length > 80
  )
    return book;
  const kept = entries.filter(
    (e) =>
      (e.kind === "note" && !e.until) ||
      (e.kind !== "note" && limits[e.kind]-- > 0),
  );
  const oldNotes = entries
    .filter((e) => e.kind === "note" && e.until)
    .slice(0, 20);
  return {
    ...book,
    entries: [...kept, ...oldNotes].sort((a, b) => b.at - a.at),
  };
}

// Local inverse-document-frequency ranking. Older facts are only candidates for historical questions.
export function candidates(book: Book, query: string) {
  const past = /\b(previously|used to|before|old value|originally)\b/i.test(
    query,
  );
  const pool = book.entries.filter(
    (e) => e.project === book.project && (!e.until || past),
  );
  const keywords = terms(query).filter(
    (t) => !["originally", "previously", "used", "old", "value"].includes(t),
  );
  return { pool, keywords, past };
}
export function recall(
  book: Book,
  query: string,
  max = 4,
  now = Date.now(),
  scores: ReadonlyMap<string, number> = new Map(),
) {
  const { pool, keywords, past } = candidates(book, query);
  const docs = pool.map((e) => ({ e, words: terms(e.text + " " + e.source) }));
  const weights = keywords.map((t) =>
    Math.log(
      1 +
        (docs.length + 1) /
          (1 + docs.filter((d) => d.words.includes(t)).length),
    ),
  );
  return docs
    .map(({ e, words }) => {
      const score = keywords.reduce(
        (sum, k, i) =>
          sum + (words.includes(k) ? weights[i] * (/\d/.test(k) ? 2 : 1) : 0),
        0,
      );
      const similarity = scores.get(e.id) ?? 0;
      // Do not let a similar document substitute a different ticket or amount.
      const identifiers = keywords.filter((t) => /\d/.test(t));
      const wrongId = identifiers.some((t) => !words.includes(t));
      const semantic = similarity >= 0.43 ? similarity * 0.95 : 0;
      const age = Math.max(0, now - e.at) / 86400000;
      return {
        e,
        score:
          wrongId || (keywords.length && !score && !semantic)
            ? 0
            : score +
              semantic +
              0.35 / (1 + age / 7) +
              (e.kind === "note" ? 0.2 : 0) +
              (past && e.until ? 1 : 0),
      };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.e.at - a.e.at)
    .slice(0, max)
    .map((r) => r.e);
}
export function contextFor(
  book: Book,
  query: string,
  rows = recall(book, query, 3),
) {
  return {
    rows,
    context: [
      "Project: " + book.project,
      book.preferences && "Preferences: " + book.preferences,
      ...rows.map(
        (e) =>
          new Date(e.at).toISOString().slice(0, 10) +
          " " +
          e.kind +
          (e.until ? " (superseded)" : "") +
          " · " +
          e.text.slice(0, 180),
      ),
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 900),
  };
}
export type Tool =
  | { kind: "open"; app: string }
  | { kind: "folder"; folder: string }
  | { kind: "search"; query: string }
  | { kind: "fill"; field: string; value: string };
export function command(q: string): Tool | undefined {
  const app = q.match(
    /^(?:open|launch) (?:file )?(notepad|calculator|explorer)[.!]?$/i,
  )?.[1];
  if (app) return { kind: "open", app: app.toLowerCase() };
  const folder = q.match(
    /^(?:open|go to|show) (?:my )?(documents|desktop|downloads)(?: folder)?[.!]?$/i,
  )?.[1];
  if (folder) return { kind: "folder", folder: folder.toLowerCase() };
  const query = q.match(
    /^(?:search (?:my )?(?:files|documents) for|find files? (?:named|matching)) (.{2,100})$/i,
  )?.[1];
  if (query) return { kind: "search", query };
  const fill = q.match(
    /^fill (?:the )?(.{1,80}?)(?: field)? with (.{1,240})$/i,
  );
  if (fill && !sensitive(q))
    return { kind: "fill", field: fill[1], value: fill[2] };
}
export function description(action: Tool) {
  switch (action.kind) {
    case "open":
      return "Open " + action.app;
    case "folder":
      return "Open the " + action.folder + " folder";
    case "search":
      return "Search Documents for filenames containing “" + action.query + "”";
    case "fill":
      return (
        "Fill the empty “" +
        action.field +
        "” field with “" +
        action.value +
        "”"
      );
  }
}
// The same action as a question to answer before it runs.
export function askTo(action: Tool, window: string) {
  switch (action.kind) {
    case "open":
      return { title: "Open " + action.app + "?", detail: "", act: "Open" };
    case "folder":
      return {
        title: "Open the " + action.folder + " folder?",
        detail: "",
        act: "Open",
      };
    case "search":
      return {
        title: "Search Documents for “" + action.query + "”?",
        detail: "Looks at file names only",
        act: "Search",
      };
    case "fill":
      return {
        title: "Fill in “" + action.field + "”?",
        detail: action.value + " · " + window + " may save it right away",
        act: "Fill in",
      };
  }
}
export function spokenCommand(mode: Mode, transcript: string) {
  if (mode !== "wake") return transcript;
  return (
    transcript
      .trim()
      .match(
        /^(?:(?:hey|okay|ok)[, ]+)?(?:jarvis|fast ?talk)[,.:! ]+(.+)$/i,
      )?.[1]
      ?.trim() ?? ""
  );
}
