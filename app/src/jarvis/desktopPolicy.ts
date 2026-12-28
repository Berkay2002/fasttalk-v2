export type Target = { id: string; title: string; app: string };
export type ScreenLine = {
  text: string;
  rect: [number, number, number, number];
};
export type Frame = {
  seq: number;
  at: number;
  target: Target;
  image: string;
  lines: ScreenLine[];
};

export function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function findLabel(lines: ScreenLine[], text: string) {
  const key = normalize(text);
  if (!key) return -1;
  const exact = lines.findIndex((l) => normalize(l.text) === key);
  return exact >= 0
    ? exact
    : lines.findIndex((l) =>
        (" " + normalize(l.text) + " ").includes(" " + key + " "),
      );
}

export function locateRequest(q: string) {
  return q
    .trim()
    .match(
      /^(?:jarvis[, ]+)?(?:find|highlight|show me where|point (?:to|at))\s+(?:the )?(.+?)(?: button| is)?[?.!]*$/i,
    )?.[1];
}

// An explicit watch fires only on a transition from absent to visible.
// The first observation establishes the baseline without interrupting.
export function checkWatch(
  previous: Frame | null,
  next: Frame,
  phrase: string,
) {
  return (
    normalize(phrase).length >= 2 &&
    previous !== null &&
    findLabel(previous.lines, phrase) < 0 &&
    findLabel(next.lines, phrase) >= 0
  );
}

type Source = Pick<Frame, "at" | "target">;
type Recall = { text: string; source: Source };

// Keep a bounded index of sightings, never a replay buffer of screenshots.
export class DesktopLedger {
  private windows: Source[] = [];
  private numbers = new Map<string, Source>();
  private lastWarning = -Infinity;
  private lastQuestion = -Infinity;
  private issue?: {
    id: string;

    detected: number;

    kind: "missing" | "error";
    warned: boolean;
  };
  private lastProblem = "";
  private repeated = false;
  private revisiting = false;

  trail() {
    return this.windows.slice(-6);
  }
  checkProblem(f: Frame, now = Date.now()) {
    const candidates = f.lines
      .map((l) => l.text.trim())
      .filter((t) => t.length < 180);
    const missing = candidates.find((t) =>
      /^(?:this field is required|please (?:enter|select) .{2,55}|.{2,40} is required|required field missing)[.!]?$/i.test(
        t,
      ),
    );
    const problem =
      missing ??
      candidates.find((t) =>
        /^(?:error(?:\s*\[\w+\])?[: ]|fatal:|exception:|permission denied\b|access denied\b|connection (?:failed|refused|timed out)|cannot find module|failed to (?:save|load|open|connect)\b|unable to (?:save|load|connect)\b|something went wrong\b|404 not found\b)/i.test(
          t,
        ),
      );
    if (!problem) {
      this.issue = undefined;
      return;
    }
    const id = f.target.id + "|" + f.target.title + "|" + normalize(problem);
    if (this.issue?.id === id) {
      return;
    }
    this.repeated = this.lastProblem === id;
    this.lastProblem = id;
    this.issue = {
      id,

      detected: now,

      kind: missing ? "missing" : "error",
      warned: false,
    };
  }
  issueKind() {
    return this.issue?.kind;
  }
  nudge(now = Date.now()) {
    const p = this.issue;
    if (
      !p ||
      p.warned ||
      now - Math.max(this.lastQuestion, this.lastWarning) < 60000
    )
      return;
    const age = now - p.detected;
    if (
      age <
      (this.repeated
        ? 4500
        : this.revisiting
          ? 10000
          : p.kind === "missing"
            ? 20000
            : 35000)
    )
      return;
    this.lastWarning = now;
    p.warned = true;
    if (p.kind === "missing")
      return "The window is asking for a required value. Would you like help finding it?";
    return this.repeated
      ? "The same error appeared again. Want me to explain it?"
      : "The last view still showed an error. Want me to take a look?";
  }
  pause() {
    this.issue = undefined;
  }
  silence(now = Date.now()) {
    this.lastQuestion = now;
    if (this.issue) this.issue.warned = true;
  }

  observe(f: Frame) {
    const source = { at: f.at, target: f.target };
    const last = this.windows.at(-1)?.target;
    if (last?.id !== f.target.id || last.title !== f.target.title) {
      this.revisiting = this.windows
        .slice(-4)
        .some(
          (s) =>
            s.target.id === f.target.id &&
            s.target.title === f.target.title &&
            f.at - s.at < 120000,
        );
      this.windows.push(source);
      if (this.windows.length > 30) this.windows.shift();
    }
    for (const { text } of f.lines) {
      if (
        /\b(pin|otp|password|token|key|verification|passcode|secret|security code|2fa|lösenord)\b/i.test(
          text,
        )
      )
        continue;
      for (const value of text.match(/\b\d{1,9}(?:[.,]\d{1,4})?\b/g) ?? []) {
        if (this.numbers.has(value)) continue;
        if (this.numbers.size >= 500)
          this.numbers.delete(this.numbers.keys().next().value!);
        this.numbers.set(value, source);
      }
    }
  }

  recall(question: string, current: Frame): Recall | undefined {
    const value = question.match(
      /^(?:where did (?:the (?:number|value) )?(\d+(?:[.,]\d+)?) come from|where (?:did (?:you|i) (?:first )?see|was) (\d+(?:[.,]\d+)?)(?: first)?)\s*[?.!]?$/i,
    );
    if (value) {
      const seen = this.numbers.get(value[1] ?? value[2]);
      return seen
        ? {
            source: seen,
            text:
              "My earliest match was in “" +
              seen.target.title +
              "” at " +
              new Date(seen.at).toLocaleTimeString() +
              ". I can’t verify its original source.",
          }
        : {
            source: current,
            text: "I don’t have a recorded match for that number.",
          };
    }
    if (
      /^(?:what|which) (?:app|window|tab) (?:was i (?:in|using)|did i (?:have open|use))(?: (?:before(?: this)?|previously|last))?[?.!]?$/i.test(
        question,
      )
    ) {
      const previous = this.windows.at(-2);
      return previous
        ? {
            source: previous,
            text:
              "The previous view was “" +
              previous.target.title +
              "” in " +
              previous.target.app +
              ".",
          }
        : {
            source: current,
            text: "I’ve only seen one window title in this session.",
          };
    }
  }

  // Alert only on an observed transition within the same window and title.
  warning(previous: Frame | null, next: Frame) {
    if (
      !previous ||
      previous.target.id !== next.target.id ||
      previous.target.title !== next.target.title ||
      !previous.lines.length ||
      next.at - this.lastWarning < 60000
    )
      return;
    const failure = (f: Frame) =>
      f.lines.some(({ text }) =>
        /^(?:build failed|compilation failed|tests? failed|deployment failed|test result:\s*failed|\d*[1-9]\d* tests? failed)[.!]?(?:\s*$|[.;]\s+\d+ passed\b)/i.test(
          text.trim(),
        ),
      );
    if (!failure(previous) && failure(next)) {
      this.lastWarning = next.at;
      return (
        "A failure message appeared in " +
        next.target.app +
        ". Ask me to explain it if you’d like."
      );
    }
  }
}
