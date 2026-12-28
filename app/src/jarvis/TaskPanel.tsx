import { Fragment, useState } from "react";
import { History, Trash2 } from "lucide-react";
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
  const [rows, setRows] = useState(() =>
    (book.taskRules.find((r) => r.project === book.project)?.rules ?? []).map(
      (r) => ({ name: r.name, words: r.phrases.join(", ") }),
    ),
  );
  const [problem, setProblem] = useState("");
  const feedback = book.feedback.filter((r) => r.project === book.project);
  // Saves as you type. A half-written task waits, and the problem with it
  // shows once you leave the field.
  const check = (list: typeof rows) => {
    try {
      const rules = parseRules(
        list
          .filter((r) => r.name.trim() && r.words.trim())
          .map((r) => r.name + "|" + r.words)
          .join("\n"),
      );
      setProblem("");
      return rules;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const save = (list: typeof rows) => {
    setRows(list);
    const rules = check(list);
    if (typeof rules === "string") return;
    const next = book.taskRules.filter((r) => r.project !== book.project);
    if (rules.length) next.push({ project: book.project, rules });
    update({ taskRules: next });
  };
  const field = (i: number, key: "name" | "words", placeholder: string) => (
    <input
      aria-label={key === "name" ? "Task name" : "Words on screen"}
      placeholder={placeholder}
      maxLength={key === "name" ? 48 : 300}
      value={rows[i]?.[key] ?? ""}
      onChange={(e) =>
        save(
          [...rows, ...(rows[i] ? [] : [{ name: "", words: "" }])].map(
            (r, n) =>
              n === i ? { ...r, [key]: e.target.value.replace("|", "") } : r,
          ),
        )
      }
      onBlur={() => {
        const found = check(rows);
        if (typeof found === "string") setProblem(found);
      }}
    />
  );
  return (
    <>
      <Group
        title="Your tasks"
        hint={
          "What to call your work in " +
          book.project +
          ", and the words on screen to look for"
        }
      >
        <div className="tasks">
          <span aria-hidden>Task</span>
          <span aria-hidden>Words on screen</span>
          {/* The last line is empty, ready for the next one. */}
          {[...rows, null].slice(0, 12).map((row, i) => (
            <Fragment key={i}>
              {field(i, "name", "Photo delivery")}
              {field(i, "words", "export catalog, send gallery")}
              {row ? (
                <button
                  type="button"
                  className="quiet icon"
                  title="Remove"
                  aria-label={"Remove " + (row.name || "task")}
                  onClick={() => save(rows.filter((r) => r !== row))}
                >
                  <Trash2 />
                </button>
              ) : (
                <i />
              )}
            </Fragment>
          ))}
          {problem && <p role="alert">{problem}</p>}
        </div>
      </Group>
      {!!feedback.length && (
        <Group title="Muted suggestions">
          {feedback.map((r) => (
            <Row
              key={r.app + r.kind}
              label={r.app + " · " + r.kind}
              hint={
                r.until > Date.now()
                  ? "Quiet until " + new Date(r.until).toLocaleString()
                  : "On again after " + r.count + " dismissed"
              }
            >
              <button
                type="button"
                aria-label="Reset feedback"
                onClick={() =>
                  update({ feedback: book.feedback.filter((f) => f !== r) })
                }
              >
                Unmute
              </button>
            </Row>
          ))}
        </Group>
      )}
    </>
  );
}
