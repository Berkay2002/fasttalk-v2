import { normalize, type Frame } from "./desktopPolicy.ts";
import { sensitive, terms } from "./memory.ts";

type Seen = {
  app: string;
  at: number;
  task: string;
  quote: string;
  facts: Map<string, string>;
  tokens: Set<string>;
};
type Offer = {
  text: string;
  detail: string;
  key: string;
  at: number;
  id: string;
};
function facts(f: Frame) {
  const result = new Map<string, string>();
  const duplicate = new Set<string>();
  for (const line of f.lines.slice(0, 60)) {
    const m = line.text
      .trim()
      .match(
        /^([\p{L}][\p{L} -]{3,48})\s*[:=]\s*(\d{1,7}(?:[.,]\d{1,3})?)\s*([\p{L}%]{0,12})$/u,
      );
    if (!m || sensitive(line.text)) continue;
    const key = normalize(m[1]);
    if (result.has(key)) duplicate.add(key);
    result.set(key, m[2] + " " + m[3].toLowerCase());
  }
  for (const key of duplicate) result.delete(key);
  return result;
}
export class Goals {
  goal = "";
  steps: Seen[] = [];
  pending?: Offer;
  private asked = new Set<string>();
  private last = -Infinity;
  private hint = "";
  context(now: number) {
    if (!this.steps.length || now - this.steps[0].at > 1800000) return "";
    return (
      "Working goal: " +
      this.goal +
      "\n" +
      this.steps
        .slice(0, 5)
        .reverse()
        .map((s) => s.app + " · " + s.task + " · saw " + s.quote)
        .join("\n")
    ).slice(0, 560);
  }
  observe(
    f: Frame,
    task: string,
    quote: string,
    continues: boolean,
    goal?: string,
    blocker?: string,
  ) {
    const app = f.target.app;
    const tokens = new Set(
      terms(
        task +
          " " +
          quote +
          " " +
          f.lines
            .slice(0, 10)
            .map((l) => l.text)
            .join(" "),
      ).filter(
        (w) =>
          w.length >= 5 &&
          !/^(chrome|google|window|about|blank|microsoft|firefox|browser|application|fasttalk|check|screen|layout|current|project)$/.test(
            w,
          ),
      ),
    );
    const values = facts(f);
    const previous = this.steps[0];
    const related =
      previous &&
      this.context(f.at) &&
      this.steps.some((s) => {
        const overlap = [...s.tokens].filter((t) => tokens.has(t)).length;
        const shared = [...values.keys()].some((k) => s.facts.has(k));
        return (
          (continues && overlap >= 1) ||
          (overlap >= 2 && shared) ||
          normalize(task) === normalize(s.task)
        );
      });
    const cleanGoal =
      typeof goal === "string" &&
      goal.length >= 5 &&
      goal.length <= 96 &&
      !sensitive(goal) &&
      !/[\n{}]/.test(goal) &&
      !/^unknown/i.test(goal)
        ? goal
        : task;
    if (!related) {
      this.steps = [];
      this.goal = cleanGoal;
      this.hint = "";
      this.asked.clear();
    }
    const step = { app, at: f.at, task, quote, tokens, facts: values };
    const earlier = this.steps.find((s) => s.app !== app);
    this.pending = undefined;
    if (earlier) {
      for (const [label, value] of values) {
        const source = this.steps.find(
          (s) => s.app !== app && s.facts.has(label),
        );
        const old = source?.facts.get(label);
        if (
          !source ||
          !old ||
          old.split(" ")[1] !== value.split(" ")[1] ||
          Number(old.split(" ")[0].replace(",", ".")) ===
            Number(value.split(" ")[0].replace(",", "."))
        )
          continue;
        const detail =
          "I saw " +
          old.trim() +
          " for " +
          label +
          " in " +
          source.app +
          " and " +
          value.trim() +
          " in " +
          app +
          ".";
        this.pending = {
          text: detail + " Want to compare them?",
          detail:
            detail + " Check which value fits your goal before continuing.",
          key: "difference:" + label,
          at: f.at,
          id: f.target.id,
        };
        break;
      }
      if (
        !this.pending &&
        typeof blocker === "string" &&
        blocker.length >= 7 &&
        blocker.length <= 85 &&
        !sensitive(blocker) &&
        f.lines.some((l) => normalize(l.text) === normalize(blocker))
      ) {
        this.pending = {
          text: "I noticed “" + blocker + "”. Want help with the next step?",
          detail: "",
          key: "obstacle:" + normalize(blocker),
          at: f.at,
          id: f.target.id,
        };
      }
    }
    if (this.steps[0]?.app === app && this.steps[0].task === task)
      this.steps.shift();
    this.steps = [step, ...this.steps].slice(0, 12);
    this.hint = this.pending?.detail || "";
  }
  take(f: Frame, now: number) {
    const offer = this.pending;
    if (
      !offer ||
      offer.id !== f.target.id ||
      offer.at !== f.at ||
      now - offer.at > 45000 ||
      now - this.last < 120000 ||
      this.asked.has(offer.key)
    )
      return;
    this.asked.add(offer.key);
    this.last = now;
    return offer;
  }
  answer(q: string, at: number) {
    if (!this.context(at)) return;
    if (
      /^(what am i trying to (do|accomplish)|what(?:'s| is) my goal|what is the bigger picture)[.?!]?$/i.test(
        q,
      )
    ) {
      return (
        "My best guess is “" +
        this.goal +
        "”. I saw " +
        this.steps
          .slice(0, 3)
          .reverse()
          .map((s) => "“" + s.quote + "” in " + s.app)
          .join(", then ") +
        "."
      );
    }
    if (
      this.hint &&
      /^(compare them|what changed between apps|what should i check)[.?!]?$/i.test(
        q,
      )
    )
      return this.hint;
  }
}
