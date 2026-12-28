import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  ListChecks,
  RotateCcw,
  Trash2,
  X,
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
  close: () => void;
  start: (list: Checklist | null) => void;
  mark: (i: number) => void;
  undo: (i: number) => void;
  save: (lists: Checklist[]) => void;
};
export function ChecklistPanel({
  run,
  book,
  close,
  start,
  mark,
  undo,
  save,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [store, setStore] = useState(false);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState("");
  const [reset, setReset] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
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
    <dialog ref={dialog} onCancel={close} className="steps-dialog">
      <div className="desk-row">
        <ListChecks />
        <h2>{run ? run.list.name : "New checklist"}</h2>
        <button aria-label="Close checklist" onClick={close}>
          <X />
        </button>
      </div>
      {run ? (
        <>
          <p>
            {run.proofs.filter(Boolean).length} of {run.proofs.length} complete
            · {book.project}
          </p>
          <ol>
            {run.list.steps.map((s, i) => {
              const proof = run.proofs[i];
              return (
                <li
                  key={i}
                  className={proof ? "done" : gap(run) === i ? "missed" : ""}
                >
                  <b>{proof ? <Check /> : i + 1}</b>
                  <div>
                    <strong>{s.label}</strong>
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
                  {proof && <button onClick={() => undo(i)}>Reopen</button>}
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
          <p>
            List the status messages you expect to see, one per line. FastTalk
            checks for new matches in order and asks once if a step looks
            missing.
          </p>
          {saved.length > 0 && (
            <div className="saved-lists">
              {saved.map((l) => (
                <div key={l.name} className="desk-row">
                  <button onClick={() => open(l)}>
                    {l.name}
                    <ChevronRight />
                  </button>
                  <button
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
          <label>
            Checklist name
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
            Use “Step name | exact line of text” or just a phrase. Text already
            visible at the start is ignored. You can also mark steps yourself.
          </small>
          <label className="failure-alert">
            <input
              type="checkbox"
              checked={store}
              onChange={(e) => setStore(e.target.checked)}
            />
            Save this checklist to {book.project}
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button onClick={close}>Cancel</button>
            <button className="blue" onClick={submit}>
              {updating ? "Replace and start" : "Start checklist"}
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}

export function ProgressButton({
  run,
  open,
}: {
  run: Run | null;
  open: () => void;
}) {
  const next = run ? nextStep(run) : -1;
  return (
    <button
      aria-label="Checklist"
      title="Checklist"
      className={
        "progress-link" + (run && gap(run) >= 0 ? " needs-review" : "")
      }
      onClick={open}
    >
      <ListChecks />
      {run ? (
        <>
          <span>
            {run.proofs.filter(Boolean).length}/{run.proofs.length} ·{" "}
            {next < 0 ? "Complete" : run.list.steps[next].label}
          </span>
        </>
      ) : (
        "Checklist"
      )}
    </button>
  );
}
