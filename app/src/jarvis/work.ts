// What an agent says it is doing, for the screen only. None of this is saved.
export type Change = { path: string; old: string; text: string };
export type Step = {
  id: string;
  title: string;
  kind: string;
  status: string;
  output: string;
  changes: Change[];
};
export type Work = {
  text: string;
  steps: Step[];
  plan: { text: string; status: string }[];
};
export const noWork: Work = { text: "", steps: [], plan: [] };

type Content = {
  type: string;
  path?: string;
  oldText?: string | null;
  newText?: string;
  content?: { type: string; text?: string };
};
type Update = {
  sessionUpdate: string;
  toolCallId?: string;
  title?: string | null;
  kind?: string | null;
  status?: string | null;
  content?: Content[] | { type: string; text?: string } | null;
  entries?: { content: string; status: string }[];
};
export function fold(work: Work, u: Update): Work {
  if (u.sessionUpdate === "plan")
    return {
      ...work,
      plan: (u.entries ?? [])
        .slice(0, 60)
        .map((e) => ({ text: e.content, status: e.status })),
    };
  if (u.sessionUpdate === "agent_message_chunk") {
    const part = u.content as { type: string; text?: string };
    return part?.type === "text" && part.text
      ? { ...work, text: (work.text + part.text).slice(0, 100000) }
      : work;
  }
  if (!["tool_call", "tool_call_update"].includes(u.sessionUpdate)) return work;
  const old = work.steps.find((s) => s.id === u.toolCallId);
  // An update only carries what changed.
  const parts = Array.isArray(u.content) ? u.content : null;
  const step: Step = {
    id: u.toolCallId ?? "",
    title: u.title ?? old?.title ?? "Tool",
    kind: u.kind ?? old?.kind ?? "other",
    status: u.status ?? old?.status ?? "pending",
    output: parts
      ? parts
          .map((c) => (c.type === "content" ? (c.content?.text ?? "") : ""))
          .filter(Boolean)
          .join("\n")
          .slice(0, 6000)
      : (old?.output ?? ""),
    changes: parts
      ? parts.flatMap((c) =>
          c.type === "diff" && c.path
            ? [{ path: c.path, old: c.oldText ?? "", text: c.newText ?? "" }]
            : [],
        )
      : (old?.changes ?? []),
  };
  return {
    ...work,
    // What it says before and after a step are separate pieces.
    text:
      old || !work.text || work.text.endsWith("\n\n")
        ? work.text
        : work.text + "\n\n",
    steps: old
      ? work.steps.map((s) => (s === old ? step : s))
      : [...work.steps, step].slice(-200),
  };
}
const verbs: Record<string, [string, string]> = {
  read: ["read", "file"],
  edit: ["edited", "file"],
  delete: ["deleted", "file"],
  move: ["moved", "file"],
  search: ["searched", "time"],
  execute: ["ran", "command"],
  fetch: ["opened", "page"],
};
export function summary(steps: Step[]) {
  const counts = new Map<string, number>();
  for (const s of steps)
    if (s.kind in verbs) counts.set(s.kind, 1 + (counts.get(s.kind) ?? 0));
  const text = [...counts]
    .map(([kind, n]) => {
      const [verb, noun] = verbs[kind];
      return verb + " " + n + " " + noun + (n === 1 ? "" : "s");
    })
    .join(", ");
  return text && text[0].toUpperCase() + text.slice(1);
}
export function duration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? s + "s" : Math.floor(s / 60) + "m " + (s % 60) + "s";
}

export type Line = {
  sign: " " | "+" | "-";
  text: string;
  a?: number;
  b?: number;
};
export function diff(before: string, after: string): Line[] {
  const a = before ? before.replace(/\n$/, "").split("\n") : [];
  const b = after ? after.replace(/\n$/, "").split("\n") : [];
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let end = 0;
  while (
    end < a.length - top &&
    end < b.length - top &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const x = a.slice(top, a.length - end);
  const y = b.slice(top, b.length - end);
  const out: Line[] = [];
  let i = 0,
    j = 0;
  const keep = () =>
    out.push({ sign: " ", text: x[i], a: top + ++i, b: top + ++j });
  const drop = () => out.push({ sign: "-", text: x[i], a: top + ++i });
  const add = () => out.push({ sign: "+", text: y[j], b: top + ++j });
  for (let n = 0; n < top; n++)
    out.push({ sign: " ", text: a[n], a: n + 1, b: n + 1 });
  // shortcut: a middle past two million cells shows as all removed, all added;
  // use a linear-space diff if agents start rewriting files that large.
  if (x.length * y.length <= 2_000_000) {
    const w = y.length + 1;
    const best = new Uint32Array((x.length + 1) * w);
    for (let p = x.length - 1; p >= 0; p--)
      for (let q = y.length - 1; q >= 0; q--)
        best[p * w + q] =
          x[p] === y[q]
            ? best[(p + 1) * w + q + 1] + 1
            : Math.max(best[(p + 1) * w + q], best[p * w + q + 1]);
    while (i < x.length && j < y.length)
      if (x[i] === y[j]) keep();
      else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) drop();
      else add();
  }
  while (i < x.length) drop();
  while (j < y.length) add();
  for (let n = 0; n < end; n++) {
    const p = a.length - end + n;
    out.push({ sign: " ", text: a[p], a: p + 1, b: b.length - end + n + 1 });
  }
  return out;
}
export const tally = (lines: Line[]) => ({
  added: lines.filter((l) => l.sign === "+").length,
  removed: lines.filter((l) => l.sign === "-").length,
});
// One entry per file. Some agents report only the lines they touched, so two
// edits become one only when the second starts where the first ended.
export type Edited = { path: string; parts: Change[] };
export function files(steps: Step[]): Edited[] {
  const all = new Map<string, Change[]>();
  for (const s of steps)
    if (s.status !== "failed")
      for (const c of s.changes) {
        const parts = all.get(c.path) ?? [];
        const last = parts.at(-1);
        if (last?.text === c.old)
          parts[parts.length - 1] = { ...c, old: last.old };
        else parts.push(c);
        all.set(c.path, parts);
      }
  return [...all]
    .map(([path, parts]) => ({
      path,
      parts: parts.filter((c) => c.old !== c.text),
    }))
    .filter((f) => f.parts.length);
}
