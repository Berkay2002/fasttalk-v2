import { useEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import { activityLabel, parseRules, type ActivityTracker } from "./activity.ts";
import type { Book } from "./memory.ts";

export function TaskPanel({
  tracker,
  close,
}: {
  tracker: ActivityTracker;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="steps-dialog" onCancel={close}>
      <div className="desk-row">
        <History />
        <h2>Recent tasks</h2>
        <button aria-label="Close tasks" onClick={close}>
          <X />
        </button>
      </div>
      <p>
        Local vision interprets your shared view and recent work. Each guess
        includes a matching phrase. Rules provide a fallback.
      </p>
      {tracker.goals.context(Date.now()) && (
        <>
          <h3>Likely goal · {tracker.goals.goal}</h3>
          <ol>
            {tracker.goals.steps.slice(0, 5).map((s, i) => (
              <li key={i}>
                <div>
                  {s.task}
                  <small>
                    {s.app} · “{s.quote}” ·{" "}
                    {new Date(s.at).toLocaleTimeString()}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {!tracker.history.length && <p>No recognizable tasks yet.</p>}
      <ol>
        {tracker.history.map((item, i) => (
          <li key={i}>
            <div>
              <strong>{activityLabel(item)}</strong>
              <small>
                {new Date(item.start).toLocaleTimeString()} ·{" "}
                {item.apps.join(" → ")}
              </small>
              <small>
                {item.visual ? "Local vision · Saw" : "Matched"} “{item.reason}”
                in {item.title}
              </small>
            </div>
          </li>
        ))}
      </ol>
    </dialog>
  );
}

export function TaskSettings({
  book,
  update,
}: {
  book: Book;
  update: (patch: Partial<Book>) => void;
}) {
  const rules =
    book.taskRules.find((r) => r.project === book.project)?.rules || [];
  const [text, setText] = useState(() =>
    rules.map((r) => r.name + " | " + r.phrases.join(", ")).join("\n"),
  );
  const [result, setResult] = useState("");
  const feedback = book.feedback.filter((r) => r.project === book.project);
  return (
    <>
      <h3>Task recognition</h3>
      <small>
        Built-in rules run locally while watching. Add project rules below, one
        per line. A matching phrase in a title or visible text labels the task.
      </small>
      <textarea
        aria-label="Task rules"
        maxLength={4000}
        value={text}
        placeholder={
          "Photo delivery | export catalog, send gallery\nReconcile payments | ledger balance"
        }
        onChange={(e) => {
          setText(e.target.value);
          setResult("");
        }}
      />
      <button
        onClick={() => {
          try {
            const rules = parseRules(text);
            const next = book.taskRules.filter(
              (r) => r.project !== book.project,
            );
            if (rules.length) next.push({ project: book.project, rules });
            update({ taskRules: next });
            setResult("Applied to " + book.project + ".");
          } catch (e) {
            setResult((e as Error).message);
          }
        }}
      >
        Apply rules
      </button>
      {result && <small role="status">{result}</small>}
      <h3>Suggestion feedback</h3>
      <small>
        Dismiss a suggestion to quiet that kind of help for the app in this
        project. Repeated dismissals extend the pause from one hour to one day,
        then a week. Explicit alerts still work.
      </small>
      {feedback.map((r) => (
        <article key={r.app + r.kind}>
          <small>
            {r.app} · {r.kind} · {r.count} dismissal{r.count === 1 ? "" : "s"}
          </small>
          <small>
            {r.until > Date.now()
              ? "Quiet until " + new Date(r.until).toLocaleString()
              : "Suggestions resumed"}
          </small>
          <button
            onClick={() =>
              update({ feedback: book.feedback.filter((f) => f !== r) })
            }
          >
            Reset feedback
          </button>
        </article>
      ))}
    </>
  );
}
