import { normalize, type Frame } from "./desktopPolicy.ts";

export type Step = { label: string; phrase: string };
export type Checklist = { name: string; project: string; steps: Step[] };
type Proof = { at: number; app?: string; title?: string };
export type Run = {
  list: Checklist;
  proofs: (Proof | null)[];
  visible: boolean[] | null;
  asked: number[];
  pending?: number;
};
export function parseSteps(text: string): Step[] {
  const rows = text
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);
  if (!rows.length || rows.length > 16)
    throw Error("Add between 1 and 16 steps.");
  const seen = new Set<string>();
  return rows.map((row) => {
    const parts = row.split("|").map((t) => t.trim());
    const [label, phrase = label] = parts;
    const key = normalize(phrase);
    if (
      parts.length > 2 ||
      !label ||
      label.length > 70 ||
      key.length < 2 ||
      phrase.length > 90
    )
      throw Error(
        "Use a short step name and a distinct confirmation phrase on each line.",
      );
    if (seen.has(key))
      throw Error("Use a different confirmation phrase for each step.");
    seen.add(key);
    return { label, phrase };
  });
}
export function begin(list: Checklist, frame: Frame | null): Run {
  return {
    list,
    proofs: list.steps.map(() => null),
    visible: frame?.lines.length ? matches(list, frame) : null,
    asked: [],
  };
}
function matches(list: Checklist, frame: Frame) {
  const lines = new Set(
    frame.lines.map((line) => normalize(line.text)).filter(Boolean),
  );
  return list.steps.map((s) => lines.has(normalize(s.phrase)));
}
export function nextStep(run: Run) {
  return run.proofs.indexOf(null);
}
export function gap(run: Run) {
  const next = nextStep(run);
  return next !== -1 && run.proofs.slice(next + 1).some(Boolean) ? next : -1;
}
export function complete(run: Run, index: number, proof: Proof): Run {
  if (index < 0 || index >= run.proofs.length || run.proofs[index]) return run;
  const proofs = run.proofs.slice();
  proofs[index] = proof;
  return {
    ...run,
    proofs,
    pending: run.pending === index ? undefined : run.pending,
  };
}

export function reopen(run: Run, index: number): Run {
  if (!run.proofs[index]) return run;
  const proofs = run.proofs.slice();
  proofs[index] = null;
  // Do not immediately re-accept the same visible line or ask about the user's correction.
  return {
    ...run,
    proofs,
    asked: run.asked.includes(index) ? run.asked : [...run.asked, index],
    pending: undefined,
  };
}

// The initial frame only establishes a baseline. Evidence is a new, whole
// line. Apply all sightings atomically to avoid false gaps in the same frame.
export function observeSteps(run: Run, f: Frame): Run {
  if (!f.lines.length) return run;
  const visible = matches(run.list, f);
  if (!run.visible) return { ...run, visible };
  let result = run;
  for (let i = 0; i < visible.length; i++) {
    if (visible[i] && !run.visible[i] && !run.proofs[i])
      result = complete(result, i, {
        at: f.at,
        app: f.target.app,
        title: f.target.title,
      });
  }
  if (result === run && visible.every((v, i) => v === run.visible![i]))
    return run;
  result = { ...result, visible };
  const missing = gap(result);
  if (missing < 0) return { ...result, pending: undefined };
  if (
    !result.asked.includes(missing) &&
    result.proofs.some((p, i) => i > missing && p && !run.proofs[i])
  ) {
    return { ...result, pending: missing };
  }
  return result;
}
export function questionForGap(run: Run) {
  const index = run.pending;
  if (index === undefined || gap(run) !== index) return;
  const later = run.proofs.findIndex((p, i) => i > index && p?.app);
  if (later < 0) return;
  return (
    "I saw “" +
    run.list.steps[later].phrase +
    "” but missed “" +
    run.list.steps[index].phrase +
    "”. Did you finish “" +
    run.list.steps[index].label +
    "”?"
  );
}
export function acknowledge(run: Run): Run {
  return run.pending === undefined
    ? run
    : { ...run, asked: [...run.asked, run.pending], pending: undefined };
}
export function checklistAnswer(run: Run, q: string) {
  const left = run.list.steps.filter((_, i) => !run.proofs[i]);
  const next = left[0];
  if (
    /^(?:what(?:'s| is|’s) (?:left|next|remaining|my next step)|what (?:remains|should i do next)|how far (?:am i|are we)|checklist status|what did i miss)[?.!]?$/i.test(
      q,
    )
  ) {
    if (!next) return "All " + run.proofs.length + " steps are accounted for.";
    if (left.length === 1) return "One step left. " + next.label + ".";
    const names = left
      .slice(0, 3)
      .map((s) => s.label)
      .join(", ");
    return (
      left.length +
      " of " +
      run.proofs.length +
      " steps left. " +
      names +
      (left.length > 3 ? ", then " + (left.length - 3) + " more." : ".")
    );
  }
  if (
    /^(?:what did i just (?:do|finish)|what was (?:my )?last step|which step did i finish|why did you (?:ask|interrupt))[?.!]?$/i.test(
      q,
    )
  ) {
    const last = run.proofs.reduce(
      (best, p, i) => (p && p.at >= (run.proofs[best]?.at ?? 0) ? i : best),
      -1,
    );
    const proof = run.proofs[last];
    if (!proof)
      return "I haven’t recorded any completed steps in this checklist yet.";
    const observed = proof.app
      ? "I saw “" + run.list.steps[last].phrase + "” in " + proof.app
      : "You marked “" + run.list.steps[last].label + "” done";
    return (
      observed +
      " at " +
      new Date(proof.at).toLocaleTimeString() +
      "." +
      (gap(run) >= 0
        ? " I’m missing confirmation for “" + next.label + "”."
        : "")
    );
  }
}
