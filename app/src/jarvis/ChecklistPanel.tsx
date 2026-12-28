import { useState } from "react";
import {
  Check,
  ChevronRight,
  ListChecks,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  gap,
  nextStep,
  parseSteps,
  type Run,
  type Checklist,
} from "./checklist.ts";
import { sensitive, type Book } from "./memory.ts";

type Props = {
  run: Run | null;
  book: Book;
  start: (list: Checklist | null) => void;
  mark: (i: number) => void;
  undo: (i: number) => void;
  save: (lists: Checklist[]) => void;
};
export function ChecklistPanel({ run, book, start, mark, undo, save }: Props) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [store, setStore] = useState(false);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState("");
  const [reset, setReset] = useState(false);
  const saved = book.checklists.filter((l) => l.project === book.project);
  const open = (list: Checklist) => {
    setName(list.name);
    setText(
      list.steps
        .map((s) =>
          s.label === s.phrase ? s.label : s.label + " | " + s.phrase,
        )
        .join("\n"),
    );
    setStore(false);
    setError("");
  };
  const submit = () => {
    try {
      const steps = parseSteps(text);
      if (!name.trim()) throw Error("Name your checklist.");
      const list = { project: book.project, name: name.trim(), steps };
      if (store) {
        if (sensitive(name + " " + text))
          throw Error("Remove sensitive details before saving.");
        const rest = book.checklists.filter(
          (l) =>
            l.project !== book.project ||
            l.name.toLowerCase() !== list.name.toLowerCase(),
        );
        if (rest.length >= 24)
          throw Error("Delete an unused checklist to save another.");
        save([...rest, list]);
      }
      start(list);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const updating =
    store &&
    saved.some((l) => l.name.toLowerCase() === name.trim().toLowerCase());
  return (
    <div className="steps">
      {run ? (
        <>
          <div className="headline">
            <span>{run.list.name}</span>
            <small>
              {run.proofs.filter(Boolean).length} of {run.proofs.length}{" "}
              complete
            </small>
            <progress
              max={run.proofs.length}
              value={run.proofs.filter(Boolean).length}
            />
          </div>
          <ol>
            {run.list.steps.map((s, i) => {
              const proof = run.proofs[i];
              return (
                <li
                  key={i}
                  className={
                    proof
                      ? "done"
                      : gap(run) === i
                        ? "missed"
                        : i === nextStep(run)
                          ? "now"
                          : ""
                  }
                >
                  <b>{proof && <Check />}</b>
                  <div>
                    {s.label}
                    <small>
                      {proof
                        ? (proof.app
                            ? "Saw “" + s.phrase + "” in " + proof.app
                            : "Marked by you") +
                          " · " +
                          new Date(proof.at).toLocaleTimeString()
                        : "Waiting for “" + s.phrase + "”"}
                    </small>
                    {proof?.title && <small>{proof.title}</small>}
                  </div>
                  {proof && (
                    <button className="quiet" onClick={() => undo(i)}>
                      Reopen
                    </button>
                  )}
                  {!proof && i === nextStep(run) && (
                    <button onClick={() => mark(i)}>Mark done</button>
                  )}
                </li>
              );
            })}
          </ol>
          <footer>
            <button
              onClick={() => {
                if (reset) start(run.list);
                else setReset(true);
              }}
            >
              <RotateCcw />
              {reset ? "Confirm restart" : "Restart"}
            </button>
            <button onClick={() => start(null)}>End checklist</button>
          </footer>
        </>
      ) : (
        <>
          <small>
            A step is ticked when its text appears on screen. You are asked once
            if one looks skipped.
          </small>
          {saved.length > 0 && <h3>Saved</h3>}
          {saved.length > 0 && (
            <div className="saved-lists">
              {saved.map((l) => (
                <div key={l.name}>
                  <button className="quiet line" onClick={() => open(l)}>
                    <ListChecks />
                    <span>{l.name}</span>
                    <small>
                      {l.steps.length} {l.steps.length === 1 ? "step" : "steps"}
                    </small>
                    <ChevronRight />
                  </button>
                  <button
                    className={
                      "quiet " + (remove === l.name ? "danger" : "icon")
                    }
                    aria-label={"Delete " + l.name}
                    onClick={() => {
                      if (remove === l.name) {
                        save(book.checklists.filter((s) => s !== l));
                        setRemove("");
                      } else setRemove(l.name);
                    }}
                  >
                    {remove === l.name ? "Confirm delete" : <Trash2 />}
                  </button>
                </div>
              ))}
            </div>
          )}
          <h3>New checklist</h3>
          <label>
            Name
            <input
              aria-label="Checklist name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Release review"
              maxLength={54}
            />
          </label>
          <label>
            Steps
            <textarea
              aria-label="Checklist steps"
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={2608}
              placeholder={
                "Review design | Approved\nRun tests | All tests passed\nPublish | Deployment complete"
              }
            />
          </label>
          <small>
            One step per line: a name, then the exact text to wait for.
          </small>
          <label className="check">
            <input
              type="checkbox"
              checked={store}
              onChange={(e) => setStore(e.target.checked)}
            />
            Save this checklist to {book.project}
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button className="primary" onClick={submit}>
              {updating ? "Replace and start" : "Start checklist"}
            </button>
          </footer>
        </>
      )}
    </div>
  );
}
