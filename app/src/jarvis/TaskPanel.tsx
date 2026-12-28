import { useState } from "react";
import { History } from "lucide-react";
import { Group, Row } from "./Settings";
import { activityLabel, parseRules, type ActivityTracker } from "./activity.ts";
import type { Book } from "./memory.ts";

const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export function TaskPanel({ tracker }: { tracker: ActivityTracker }) {
  return (
    <div className="steps">
      {tracker.goals.context(Date.now()) && (
        <>
          <h3>Likely goal</h3>
          <p className="lead">{tracker.goals.goal}</p>
          <ol className="trail">
            {tracker.goals.steps.slice(0, 5).map((s, i) => (
              <li key={i}>
                <div>
                  {s.task}
                  <small>
                    “{s.quote}” in {s.app}
                  </small>
                </div>
                <time>{clock(s.at)}</time>
              </li>
            ))}
          </ol>
        </>
      )}
      {!tracker.history.length && (
        <div className="blank">
          <History />
          <p>Nothing recognized yet</p>
          <small>Each guess shows the words on screen it came from.</small>
        </div>
      )}
      {!!tracker.history.length && <h3>Recent tasks</h3>}
      <ol className="trail">
        {tracker.history.map((item, i) => (
          <li key={i}>
            <div>
              {activityLabel(item)}
              <small>{item.apps.join(" → ")}</small>
              <small>
                {item.visual ? "Local vision · Saw" : "Matched"} “{item.reason}”
                in {item.title}
              </small>
            </div>
            <time>{clock(item.start)}</time>
          </li>
        ))}
      </ol>
    </div>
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
    <Group title="Task recognition">
      <textarea
        aria-label="Task rules"
        rows={3}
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
      <Row
        label="Your own task names"
        hint={
          result ||
          "One per line: a name, then words to look for in " +
            book.project +
            "."
        }
      >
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
      </Row>
      {feedback.map((r) => (
        <Row
          key={r.app + r.kind}
          label={r.app + " · " + r.kind + " suggestions"}
          hint={
            r.until > Date.now()
              ? "Quiet until " + new Date(r.until).toLocaleString()
              : "On again after " + r.count + " dismissed"
          }
        >
          <button
            onClick={() =>
              update({ feedback: book.feedback.filter((f) => f !== r) })
            }
          >
            Reset feedback
          </button>
        </Row>
      ))}
    </Group>
  );
}
