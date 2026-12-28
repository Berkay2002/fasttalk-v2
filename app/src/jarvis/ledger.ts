import type { Graph, Step } from "./graphs.ts";

export type Observation = {
  at: number;
  action: "enter" | "idle" | "restart";
  target: string;
  value: string;
  confidence: number;
  path: "form" | "accessibility" | "pixels" | "assistant";
  evidence?: string;
};
export type Decision = "quiet" | "guide" | "ask" | "offer";
export type Proposal = { id: number; field: string; value: string };
export type Entry = {
  event: Observation;
  step: string | null;
  decision: Decision;
  reason: string;
  deviation?: string;
  text?: string;
};
export type Ledger = {
  graph: Graph;
  values: Record<string, string>;
  entries: Entry[];
  pending?: Proposal;
  audit: {
    at: number;
    proposal: Proposal;
    status: "proposed" | "declined" | "confirmed" | "applied" | "expired";
  }[];
  warned: string[];
  lastAccepted?: Observation;
};
export const idleMs = 45000;
export function begin(graph: Graph): Ledger {
  return { graph, values: {}, entries: [], warned: [], audit: [] };
}
export function remaining(l: Ledger) {
  return l.graph.steps.filter((s) => l.values[s.id] !== s.expected);
}
export function current(l: Ledger) {
  return remaining(l)[0] as Step | undefined;
}
export function observation(
  target: string,
  value: string,
  at = Date.now(),
): Observation {
  return { at, action: "enter", target, value, confidence: 1, path: "form" };
}

function missing(l: Ledger, step: Step): Step | undefined {
  for (const id of step.requires) {
    const parent = l.graph.steps.find((s) => s.id === id)!;
    const ancestor = missing(l, parent);
    if (ancestor) return ancestor;
    if (l.values[id] !== parent.expected) return parent;
  }
}

// A proposal belongs to one ledger revision. Editing any field expires it.
export function observe(
  previous: Ledger,
  event: Observation,
  threshold = 0.85,
): Ledger {
  const { at, target, value, action } = event;
  const l = { ...previous };
  const step = l.graph.steps.find((s) => s.id === target);
  function record(
    reason: string,
    decision: Decision = "quiet",
    text?: string,
    deviation?: string,
  ): Ledger {
    return {
      ...l,
      entries: [
        ...l.entries,
        {
          event,
          step: current(l)?.id ?? null,
          decision,
          reason,
          text,
          deviation,
        },
      ],
    };
  }
  if (
    !Number.isFinite(event.confidence) ||
    event.confidence < threshold ||
    event.confidence > 1 ||
    !Number.isFinite(at) ||
    at < (l.lastAccepted?.at ?? 0)
  )
    return record("Uncertain or late evidence");
  if (action === "idle") {
    const next = current(l);
    const last = l.lastAccepted;
    if (
      !next ||
      last?.action !== "enter" ||
      at - last.at < idleMs ||
      l.pending ||
      l.warned.includes("idle")
    )
      return record("No prompt due");
    l.warned = [...l.warned, "idle"];
    return record(
      "No progress for 45 seconds",
      "guide",
      "Next is " +
        next.label +
        " on the " +
        l.graph.document.toLowerCase() +
        ".",
      "idle",
    );
  }
  if (action === "enter" && !step) return record("Unknown field");
  l.lastAccepted = event;
  if (l.pending)
    l.audit = [...l.audit, { at, proposal: l.pending, status: "expired" }];
  l.pending = undefined;
  if (action === "restart") {
    l.values = {};
    l.warned = [];
    return record("New draft started", "quiet", undefined, "restart");
  }
  if (!step) return record("No field");
  l.values = { ...l.values, [target]: value };
  l.warned = l.warned.filter(
    (key) => key !== "idle" && !(key === target && value === step.expected),
  );
  const gap = missing(l, step);
  const issue = gap ?? (value !== step.expected ? step : undefined);
  if (!issue) return record("Matches source");
  const blank = !l.values[issue.id];
  const deviation = (blank ? "missing:" : "mismatch:") + issue.id;
  if (l.warned.includes(issue.id))
    return record("Already raised", "quiet", undefined, deviation);
  l.warned = [...l.warned, issue.id];
  l.pending = {
    id: l.entries.length + 1,
    field: issue.id,
    value: issue.expected,
  };
  l.audit = [...l.audit, { at, proposal: l.pending, status: "proposed" }];
  const prefix = blank
    ? issue.label + " is blank"
    : issue.label + " differs from the source";
  return record(
    prefix,
    blank ? "ask" : "offer",
    prefix + ". Shall I enter " + issue.expected + "?",
    deviation,
  );
}

export function resolve(
  l: Ledger,
  id: number,
  confirmed: boolean,
  at = Date.now(),
): Ledger {
  const proposal = l.pending;
  if (
    !proposal ||
    proposal.id !== id ||
    !Number.isFinite(at) ||
    at < (l.lastAccepted?.at ?? 0)
  )
    return l;
  const step = l.graph.steps.find((s) => s.id === proposal.field);
  if (!step || step.expected !== proposal.value) return l;
  const next: Ledger = {
    ...l,
    pending: undefined,
    audit: [
      ...l.audit,
      { at, proposal, status: confirmed ? "confirmed" : "declined" },
    ],
  };
  if (!confirmed) return next;
  const updated = observe(next, {
    ...observation(step.id, proposal.value, at),
    path: "assistant",
  });
  return {
    ...updated,
    audit: [...updated.audit, { at, proposal, status: "applied" }],
  };
}

export function answer(l: Ledger, query: string): string {
  const q = query.toLowerCase().replace(/[’']/g, "");
  const last = l.lastAccepted;
  const field = l.graph.steps.find((s) => s.id === last?.target);
  if (/\b(left|remain\w*|next|still|finish\w*|progress)\b/.test(q)) {
    const rest = remaining(l);
    if (!rest.length)
      return "All " + l.graph.steps.length + " fields match the source.";
    return (
      rest.length +
      " " +
      (rest.length === 1 ? "field remains" : "fields remain") +
      ". Next is " +
      rest[0].label +
      "."
    );
  }
  if (/\b(where|source|come from|came from|origin)\b/.test(q)) {
    const numbers = q.match(/\b\d+\b/g);
    const words = " " + q.replace(/[^\p{L}\d-]+/gu, " ").trim() + " ";
    const named =
      l.graph.steps.find((s) => q.includes(s.label.toLowerCase())) ??
      l.graph.steps.find((s) =>
        words.includes(" " + s.expected.toLowerCase() + " "),
      );
    const s =
      named ??
      (!numbers && /\b(that|this|it|last)\b/.test(q) ? field : undefined);
    if (
      !s ||
      !l.values[s.id] ||
      l.values[s.id] !== s.expected ||
      (numbers && !numbers.every((n) => s.expected.match(/\d+/g)?.includes(n)))
    )
      return "I can’t verify that value from the draft and source.";
    return (
      s.expected +
      " matches " +
      s.label +
      " on " +
      l.graph.document.toLowerCase() +
      " " +
      l.graph.ref +
      "."
    );
  }
  if (/\b(just|last|happened|did i|did you)\b/.test(q)) {
    if (last?.action === "restart") return "You restarted the draft.";
    return field && last
      ? (last.path === "assistant" ? "I" : "You") +
          " entered " +
          last.value +
          " for " +
          field.label +
          "."
      : "Nothing has been entered yet.";
  }
  return "I can only verify recent entries, remaining fields and their sources.";
}
