import { useState, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Circle,
  FilePen,
  FileText,
  Globe,
  LoaderCircle,
  Search,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { Diffs } from "./Changes";
import { duration, files, summary, type Step, type Work } from "./work";

const icons: Record<string, typeof Wrench> = {
  read: FileText,
  edit: FilePen,
  move: FilePen,
  delete: Trash2,
  search: Search,
  execute: Terminal,
  fetch: Globe,
};
function StepRow({ step }: { step: Step }) {
  const Icon = step.status === "failed" ? X : (icons[step.kind] ?? Wrench);
  const line = (
    <>
      <Icon />
      <span title={step.title}>{step.title}</span>
      {step.status === "failed" && <small>Failed</small>}
    </>
  );
  if (!step.output && !step.changes.length)
    return <li className={"step " + step.status}>{line}</li>;
  return (
    <li className={"step " + step.status}>
      <details>
        <summary>
          {line}
          <ChevronRight className="turn-arrow" />
        </summary>
        {step.output && <pre>{step.output}</pre>}
        <Diffs files={files([step])} open />
      </details>
    </li>
  );
}

// While it works: the latest steps. Afterwards: one line that opens.
export function Worked({
  steps,
  ms,
  note,
}: {
  steps: Step[];
  ms: number;
  note?: string;
}) {
  return (
    <details className="worked">
      <summary>
        Worked for {duration(ms)}
        {summary(steps) && <span> · {summary(steps)}</span>}
        <ChevronRight className="turn-arrow" />
      </summary>
      <ol>
        {steps.map((s) => (
          <StepRow key={s.id} step={s} />
        ))}
      </ol>
      {note && <small className="sr">{note}</small>}
    </details>
  );
}
export function Working({
  work,
  children,
}: {
  work: Work;
  children: ReactNode;
}) {
  const now = work.steps.findLast((s) =>
    ["pending", "in_progress"].includes(s.status),
  );
  const done = work.steps.filter((s) => s !== now);
  return (
    <>
      {!!done.length && (
        <ol className="steps-now">
          {done.slice(-4).map((s) => (
            <StepRow key={s.id} step={s} />
          ))}
        </ol>
      )}
      <div className="working">
        <small className="shimmer" title={now?.title}>
          {now?.title ?? (work.text ? "Writing…" : "Thinking…")}
        </small>
        {children}
      </div>
    </>
  );
}

// The agent's own to-do list, on the shelf above the composer.
export function Plan({ plan }: { plan: Work["plan"] }) {
  const [open, setOpen] = useState(false);
  const done = plan.filter((p) => p.status === "completed").length;
  const now =
    plan.find((p) => p.status === "in_progress") ??
    plan.find((p) => p.status !== "completed");
  return (
    <div className="plan">
      <button
        className="quiet strip"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          <b>
            {done}/{plan.length}
          </b>{" "}
          {now?.text ?? "Plan finished"}
        </span>
        <ChevronRight className="turn-arrow" />
      </button>
      {open && (
        <ol>
          {plan.map((p, i) => (
            <li key={i} className={p.status}>
              {p.status === "completed" ? (
                <Check />
              ) : p.status === "in_progress" ? (
                <LoaderCircle className="spin" />
              ) : (
                <Circle />
              )}
              <span>{p.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
