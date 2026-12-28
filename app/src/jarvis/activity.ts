import { Goals } from "./goals.ts";
import { normalize, type Frame } from "./desktopPolicy.ts";
import {
  sensitive,
  type TaskRule,
  type Book,
  type HelpKind,
} from "./memory.ts";

const builtins: TaskRule[] = [
  {
    name: "Reviewing code",
    phrases: [
      "pull request",
      "merge request",
      "code review",
      "changes requested",
      "review changes",
      "files changed",
    ],
  },
  {
    name: "Preparing a release",
    phrases: [
      "release review",
      "studio releases",
      "release notes",
      "deployment complete",
      "deployment failed",
      "publish release",
      "deploy to production",
    ],
  },
  {
    name: "Debugging",
    phrases: [
      "build failed",
      "tests failed",
      "stack trace",
      "traceback most recent",
      "compilation failed",
      "test result failed",
      "unhandled exception",
    ],
  },
  {
    name: "Working on a ticket",
    phrases: [
      "issue tracker",
      "assigned to",
      "jira software",
      "acceptance criteria",
      "bug report",
    ],
  },
  {
    name: "Working with invoices",
    phrases: [
      "invoice number",
      "invoice date",
      "amount due",
      "payment terms",
      "invoice total",
      "vat amount",
    ],
  },
  {
    name: "Writing email",
    phrases: [
      "new message",
      "compose email",
      "new mail",
      "reply all",
      "send message",
    ],
  },
  {
    name: "Planning a meeting",
    phrases: [
      "meeting details",
      "meeting invitation",
      "schedule meeting",
      "invite attendees",
      "new event",
    ],
  },
  {
    name: "Editing a document",
    phrases: [
      "google docs",
      "microsoft word",
      "word document",
      "document editor",
      "libreoffice writer",
    ],
  },
  {
    name: "Editing a spreadsheet",
    phrases: [
      "google sheets",
      "microsoft excel",
      "excel workbook",
      "libreoffice calc",
    ],
  },
  {
    name: "Editing code",
    phrases: [
      "visual studio code",
      "jetbrains rider",
      "intellij idea",
      "android studio",
      "sublime text",
    ],
  },
  {
    name: "Editing photos",
    phrases: [
      "adobe lightroom",
      "adobe photoshop",
      "capture one",
      "affinity photo",
    ],
  },
];
export function parseRules(text: string): TaskRule[] {
  if (text.length > 4000 || sensitive(text))
    throw Error("Keep it short, and leave passwords and codes out.");
  const seen = new Set<string>();
  const rows = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (rows.length > 12) throw Error("There is room for 12 tasks.");
  return rows.map((row) => {
    const [name, raw, ...rest] = row.split("|").map((s) => s.trim());
    const phrases = raw?.split(",").map((s) => s.trim()) ?? [];
    if (
      !name ||
      name.length > 48 ||
      !phrases.length ||
      phrases.length > 8 ||
      rest.length
    )
      throw Error(
        "Give each task up to eight words or phrases, with commas between.",
      );
    for (const phrase of phrases) {
      const key = normalize(phrase);
      if (key.length < 4 || phrase.length > 70 || seen.has(key))
        throw Error(
          "Words need four letters or more, and can only be used once.",
        );
      seen.add(key);
    }
    return { name, phrases };
  });
}
export type Activity = {
  visual?: boolean;
  name: string;
  anchor: string;
  apps: string[];
  at: number;
  start: number;
  reason: string;
  title: string;
};
function detect(f: Frame, rules: TaskRule[]) {
  if (sensitive(f.target.title)) return;
  const lines = f.lines
    .slice(0, 55)
    .map((l) => l.text)
    .filter((s) => s.length <= 150 && !sensitive(s));
  const title = " " + normalize(f.target.title) + " ";
  const body = lines.map((s) => " " + normalize(s) + " ").join("\n");
  const issue = /\b[A-Z][A-Z0-9]{1,8}-[1-9]\d{0,7}\b/;
  const anchor =
    f.target.title.match(issue)?.[0] ??
    lines
      .slice(0, 6)
      .find((s) => issue.test(s))
      ?.match(issue)?.[0] ??
    "";
  const picks = [...rules, ...builtins]
    .map((rule, i) => {
      const phrases = rule.phrases.filter(
        (p) =>
          body.includes(" " + normalize(p) + " ") ||
          title.includes(" " + normalize(p) + " "),
      );
      const direct = phrases.find((p) =>
        title.includes(" " + normalize(p) + " "),
      );
      const score =
        phrases.length +
        (direct ? 2 : 0) +
        (i < rules.length && phrases.length ? 5 : 0);
      return { name: rule.name, score, reason: direct || phrases[0], anchor };
    })
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score);
  if (picks.length && picks[0].score !== picks[1]?.score) return picks[0];
  if (anchor) return { name: "Working on a ticket", reason: anchor, anchor };
}
export function activityLabel(item: Activity) {
  return item.name + (item.anchor ? " · " + item.anchor : "");
}
export class ActivityTracker {
  goals = new Goals();
  history: Activity[] = [];
  current?: Activity;
  observe(f: Frame, rules: TaskRule[] = []) {
    const next = detect(f, rules);
    const last = this.history[0];
    if (!next) {
      this.current = undefined;
      return;
    }
    const linked =
      last &&
      f.at - last.at < 15 * 60 * 1000 &&
      (next.anchor
        ? last.anchor === next.anchor
        : !last.anchor && next.name === last.name);
    const item: Activity = {
      name: next.name,
      anchor: next.anchor,
      apps: linked
        ? [...new Set([...last.apps, f.target.app])].slice(-6)
        : [f.target.app],
      title: f.target.title,
      start: linked ? last.start : f.at,
      at: f.at,
      reason: next.reason,
    };
    if (linked) this.history[0] = item;
    else this.history = [item, ...this.history].slice(0, 12);
    this.current = item;
  }
  context(at: number) {
    return this.history
      .filter((h) => h.visual && at - h.at < 900000)
      .slice(0, 4)
      .reverse()
      .map(
        (h) => h.apps.join(" → ") + ": " + h.name + " (saw " + h.reason + ")",
      )
      .join("\n")
      .slice(-640);
  }
  supported(f: Frame, quote: string) {
    return (
      !sensitive(f.target.title) &&
      !f.lines.some((l) => sensitive(l.text)) &&
      [f.target.title, ...f.lines.map((l) => l.text)].some((line) =>
        (" " + normalize(line) + " ").includes(" " + normalize(quote) + " "),
      )
    );
  }
  infer(f: Frame, raw: string) {
    if (sensitive(f.target.title)) return false;
    const match = raw.match(/\{[^{}]*\}/);
    if (!match) return false;
    let data;
    try {
      data = JSON.parse(match[0]);
    } catch {
      return false;
    }
    const { task, continues } = data;
    if (typeof data.evidence !== "string") return false;
    const evidence = data.evidence
      .split(/\r?\n/)
      .map((line: string) => line.trim())
      .find(
        (line: string) =>
          normalize(line).length >= 4 &&
          line.length <= 90 &&
          this.supported(f, line),
      );
    if (
      typeof task !== "string" ||
      typeof evidence !== "string" ||
      task.length > 88 ||
      task.trim().length < 5 ||
      evidence.length > 90 ||
      normalize(evidence).length < 4 ||
      sensitive(task + " " + evidence) ||
      /unknown|uncertain|insufficient|cannot determine/i.test(task)
    )
      return false;
    if (!this.supported(f, evidence)) return false;
    const last = this.history[0];
    const linked =
      last?.visual &&
      f.at - last.at < 900000 &&
      (continues === true || normalize(last.name) === normalize(task));
    const item: Activity = {
      visual: true,
      name: task.trim(),
      anchor: "",
      reason: evidence,
      title: f.target.title,
      at: f.at,
      start: linked ? last.start : f.at,
      apps: linked
        ? [...last.apps.filter((a) => a !== f.target.app), f.target.app].slice(
            -6,
          )
        : [f.target.app],
    };
    this.history = [item, ...this.history.slice(linked ? 1 : 0)].slice(0, 12);
    this.current = item;
    this.goals.observe(
      f,
      task,
      evidence,
      continues === true,
      data.goal,
      data.blocker,
    );
    return true;
  }
  answer(q: string) {
    const current = this.current;
    if (
      /^(?:what (?:task )?am i (?:doing|working on)|what(?:'s| is) my current task|why this task)[.?!]?$/i.test(
        q,
      )
    ) {
      if (!current) return "I can’t identify a current task from this view.";
      return (
        "It looks like " +
        activityLabel(current) +
        ". I matched “" +
        current.reason +
        "” in " +
        current.apps.at(-1) +
        "."
      );
    }
    if (
      /^(?:what was i doing before(?: this)?|what was my (?:last|previous) task|what did i switch from)[.?!]?$/i.test(
        q,
      )
    ) {
      const prior = this.history[current ? 1 : 0];
      return prior
        ? "The last task looked like " +
            activityLabel(prior) +
            " in " +
            prior.apps.join(", ") +
            " at " +
            new Date(prior.at).toLocaleTimeString() +
            "."
        : "I haven't identified an earlier task in this session.";
    }
    if (
      /^(?:what did i work on|summarize my (?:work|session)|what tasks have you seen)[.?!]?$/i.test(
        q,
      )
    ) {
      return this.history.length
        ? "Recent tasks look like " +
            this.history
              .slice(0, 3)
              .reverse()
              .map(activityLabel)
              .join(", then ") +
            "."
        : "I haven’t identified any tasks yet.";
    }
  }
}
export function muted(
  book: Book,
  app: string,
  kind: HelpKind,
  at = Date.now(),
) {
  return book.feedback.some(
    (r) =>
      r.project === book.project &&
      r.kind === kind &&
      r.app === app &&
      r.until > at,
  );
}
export function dismiss(
  book: Book,
  app: string,
  kind: HelpKind,
  at = Date.now(),
): Book {
  const previous = book.feedback.find(
    (r) => r.project === book.project && r.kind === kind && r.app === app,
  );
  const count =
    previous && at - previous.until < 30 * 86400000
      ? Math.min(3, previous.count + 1)
      : 1;
  const until = at + [0, 1, 24, 168][count] * 3600000;
  const row = { project: book.project, app, kind, count, until };
  return {
    ...book,
    feedback: [
      row,
      ...book.feedback.filter(
        (r) => r !== previous && at - r.until < 30 * 86400000,
      ),
    ].slice(0, 48),
  };
}
