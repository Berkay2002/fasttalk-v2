import { excerpts } from "../src/jarvis/markdown.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  ActivityTracker,
  parseRules,
  muted,
  dismiss,
} from "../src/jarvis/activity.ts";
import {
  changeProject,
  emptyBook,
  parseBook,
  retain,
  recall,
} from "../src/jarvis/memory.ts";
import { search } from "../src/jarvis/search.ts";
import type { Frame } from "../src/jarvis/desktopPolicy.ts";

function frame(
  at: number,
  app: string,
  title: string,
  ...lines: string[]
): Frame {
  return {
    at,
    seq: at,
    target: { id: app, app, title },
    image: "private image",
    lines: lines.map((text) => ({ text, rect: [0, 0, 1, 1] })),
  };
}
test("task recognition groups shared ticket evidence across windows without retaining frames", () => {
  const t = new ActivityTracker();
  t.observe(frame(0, "Browser", "ACME-104 pull request", "private OCR"));
  t.observe(frame(1, "Editor", "ACME-104 Visual Studio Code"));
  assert.equal(t.history.length, 1);
  assert.deepEqual(t.current?.apps, ["Browser", "Editor"]);
  assert.match(
    t.answer("What task am I working on?")!,
    /Editing code.*ACME-104/,
  );
  t.observe(frame(2, "Client", "Accounts", "Invoice number"));
  assert.match(
    t.answer("what did I switch from?")!,
    /ACME-104.*Browser.*Editor/,
  );
  assert.doesNotMatch(JSON.stringify(t), /private/);
  assert.equal(t.answer("Open app"), undefined);
});
test("ordinary app changes with the same task stay together and expire", () => {
  const t = new ActivityTracker();
  t.observe(frame(1, "Browser", "Google Docs"));
  t.observe(frame(2, "Word", "Microsoft Word"));
  assert.equal(t.history.length, 1);
  t.observe(frame(9999999, "Browser", "Google Docs"));
  assert.equal(t.history.length, 2);
  for (let i = 0; i < 20; i++)
    t.observe(frame(10000000 + i, "Browser", "TASK-" + (1 + i)));
  assert.equal(t.history.length, 12);
});
test("ambiguous, unknown and sensitive views cannot claim a current task", () => {
  const t = new ActivityTracker();
  t.observe(frame(0, "a", "build failed"));
  for (const f of [
    frame(1, "b", "page", "Invoice date", "New message"),
    frame(2, "c", "password pull request"),
    frame(3, "d", "empty", "API key: deployment complete"),
  ]) {
    t.observe(f);
    assert.equal(t.current, undefined);
    assert.match(t.answer("what am I doing?")!, /can’t identify/);
  }
});
test("custom task rules use literal word boundaries and outrank defaults", () => {
  const t = new ActivityTracker();
  const rules = parseRules(
    "Photo delivery | export catalog, send gallery\nArchive | ship originals",
  );
  t.observe(frame(0, "A", "Adobe Lightroom", "Export catalog"), rules);
  assert.equal(t.current?.name, "Photo delivery");
  t.observe(frame(1, "A", "main", "ship originalsXYZ"), rules);
  assert.equal(t.current, undefined);
  for (const invalid of [
    "Bill | password",
    "Bill | ...",
    "Broken",
    "Test | Invoice, invoice!",
    "a | b | c",
  ])
    assert.throws(() => parseRules(invalid));
});
test("feedback progressively quiets one app, project and class, then expires", () => {
  const hour = 3600000;
  let b = dismiss(emptyBook(), "Browser", "missing", 0);
  b = parseBook(JSON.stringify(b));
  assert(muted(b, "Browser", "missing", hour - 1));
  assert(!muted(b, "Browser", "missing", hour));
  assert(!muted(b, "Browser", "error", 1));
  assert(!muted(b, "Editor", "missing", 1));
  assert(!muted(changeProject(b, "Other"), "Browser", "missing", 1));
  b = dismiss(b, "Browser", "missing", hour);
  assert.equal(b.feedback[0].until, 25 * hour);
  b = dismiss(b, "Browser", "missing", 25 * hour);
  assert.equal(b.feedback[0].until, 193 * hour);
  assert.equal(
    dismiss(b, "Browser", "missing", 1000 * hour).feedback[0].count,
    1,
  );
});
test("semantic candidates exclude other projects and superseded facts before invoking a model", async () => {
  let b = retain(emptyBook(), "note", "Mechanic is Thursday", "Me", 1);
  b = retain(b, "note", "Mechanic is Friday", "Me", 2);
  b = retain(changeProject(b, "Other"), "note", "Unrelated history", "Me", 3);
  b = changeProject(b, "General");
  b.embeddings = [{ project: "General", kind: "ollama", model: "embedding" }];
  const result = await search(b, "car repair", async (p) => {
    assert.equal(p.provider, "builtin");
    assert.deepEqual(p.items, ["Mechanic is Friday"]);
    return [0.59];
  });
  assert.equal(result.rows[0].text, "Mechanic is Friday");
  assert.equal(result.source, "FastTalk");
  const remote = await search(
    b,
    "car repair",
    async (p) => {
      assert.equal(p.provider, "ollama");
      assert.equal(p.key, "live");
      return [0.7];
    },
    "live",
  );
  assert.equal(remote.source, "Ollama");
});
test("optional service failure falls back to local vectors, then exact search", async () => {
  const b = retain(emptyBook(), "note", "Mechanic Friday", "Me");
  b.embeddings = [{ project: "General", kind: "lmstudio", model: "embedding" }];
  const calls: string[] = [];
  const result = await search(
    b,
    "car repair",
    async (p) => {
      calls.push(p.provider);
      if (p.provider === "lmstudio") throw Error("cancelled");
      return [0.54];
    },
    "active",
  );
  assert.equal(result.rows.length, 1);
  assert.match(result.warning, /built-in/);
  assert.deepEqual(calls, ["lmstudio", "builtin"]);
  const plain = await search(b, "mechanic", async () => [NaN]);
  assert.equal(plain.source, "Keyword");
  assert.equal(plain.rows.length, 1);
});
test("weak semantic matches and other identifiers cannot sneak into results", async () => {
  const b = retain(emptyBook(), "note", "invoice AB-51", "Me");
  assert.equal(
    (await search(b, "invoice AB-15", async () => [0.99])).rows.length,
    0,
  );
  assert.equal(
    (await search(b, "movie tickets", async () => [0.23])).rows.length,
    0,
  );
  assert.equal(recall(b, "AB-51")[0].text, "invoice AB-51");
});

test("Markdown import skips front matter, code, sensitive paragraphs and duplicates", () => {
  const file =
    "\ufeff---\ntitle: metadata\n---\n# Notes\nFirst\nparagraph\n\n~~~ts\nnot in memory\n~~~\n\n- [x] Release today\n- First paragraph\n\nAPI key = do not store";
  assert.deepEqual(excerpts("notes.md", file), [
    "First paragraph",
    "Release today",
  ]);
  for (const name of ["notes.json", "password.md"])
    assert.throws(() => excerpts(name, file));
  assert.throws(() => excerpts("notes.md", "a".repeat(65537)));
  assert.throws(() => excerpts("notes.md", "---\nprivate metadata"));
});
test("an imported fact cannot silently supersede a user note", () => {
  const book = retain(emptyBook(), "note", "Release is Friday", "Your note");
  const updated = retain(
    book,
    "note",
    "Release is Monday",
    "Markdown · plan.md",
  );
  assert.equal(updated.entries.filter((e) => !e.until).length, 2);
  assert.equal(
    retain(updated, "note", "Release is Monday", "Markdown · plan.md"),
    updated,
  );
});
test("visual tasks require real evidence, connect applications and expire", () => {
  const tracker = new ActivityTracker();
  const a = frame(1, "Planner", "North garden", "Planting distance");
  const b = frame(2, "Sheets", "Budget", "Tree prices");
  tracker.observe(a);
  assert.equal(tracker.current, undefined);
  assert.equal(
    tracker.infer(a, '{"task":"Selecting seeds","evidence":"Seed supply"}'),
    false,
  );
  assert.equal(
    tracker.infer(
      a,
      '{"task":"Planning an orchard","evidence":"Planting distance"}',
    ),
    true,
  );
  assert.match(tracker.context(2), /orchard/);
  assert.equal(
    tracker.infer(
      b,
      '{"task":"Pricing the orchard","evidence":"Tree prices","continues":true}',
    ),
    true,
  );
  assert.deepEqual(tracker.history[0].apps, ["Planner", "Sheets"]);
  assert.equal(tracker.context(1000000), "");
  assert.equal(
    tracker.infer(b, '{"task":"Unknown","evidence":"Tree prices"}'),
    false,
  );
  assert.equal(
    tracker.infer(b, '{"task":"Reading password","evidence":"Tree prices"}'),
    false,
  );
});

test("a multiline model quote retains only a verified line", () => {
  const tracker = new ActivityTracker();
  const view = frame(1, "Browser", "Plan", "Orchard layout");
  assert(
    tracker.infer(
      view,
      JSON.stringify({
        task: "Planning the orchard",
        evidence: "Invented text\nOrchard layout\nOther detail",
      }),
    ),
  );
  assert.equal(tracker.current?.reason, "Orchard layout");
});
test("an inferred goal spans apps, offers once for conflicting measurements, and expires", () => {
  const tracker = new ActivityTracker();
  const a = frame(
    1,
    "Planner",
    "North garden",
    "Orchard design",
    "Tree spacing: 4 meters",
  );
  const b = frame(
    2,
    "Orders",
    "Tree order",
    "Orchard trees",
    "Tree spacing: 7 meters",
  );
  tracker.infer(
    a,
    JSON.stringify({
      task: "Designing orchard",
      goal: "Plant a new orchard",
      evidence: "Orchard design",
    }),
  );
  assert.equal(tracker.goals.take(a, 2), undefined);
  tracker.infer(
    b,
    JSON.stringify({
      task: "Ordering orchard trees",
      continues: true,
      evidence: "Orchard trees",
    }),
  );
  assert.match(
    tracker.goals.answer("What am I trying to accomplish?", 3)!,
    /Plant a new orchard.*Planner.*Orders/,
  );
  assert.match(tracker.goals.take(b, 4)!.text, /4 meters.*7 meters/);
  assert.equal(tracker.goals.take(b, 5), undefined);
  assert.equal(tracker.goals.context(1800003), "");
});
test("same values, unrelated work, ambiguous fields and different units stay quiet", () => {
  for (const value of ["4 meters", "4.0 meters", "7 feet", "unknown"]) {
    const t = new ActivityTracker();
    t.goals.observe(
      frame(1, "One", "test", "Tree spacing: 4 meters"),
      "Planning orchard",
      "Orchard",
      false,
    );
    const b = frame(2, "Two", "sample", "Tree spacing: " + value);
    t.goals.observe(b, "Orchard supplies", "Orchard", true);
    assert.equal(t.goals.take(b, 3), undefined);
  }
});
test("only a quoted obstacle on a related second application can prompt", () => {
  const t = new ActivityTracker();
  t.goals.observe(
    frame(1, "A", "Draft"),
    "Submitting proposal",
    "Proposal",
    false,
  );
  const b = frame(2, "B", "Upload", "Attachment exceeds quota");
  t.goals.observe(
    b,
    "Uploading proposal",
    "Proposal",
    true,
    undefined,
    "Imagined problem",
  );
  assert.equal(t.goals.take(b, 3), undefined);
  t.goals.observe(
    b,
    "Uploading proposal",
    "Proposal",
    true,
    undefined,
    "Attachment exceeds quota",
  );
  assert.match(t.goals.take(b, 4)!.text, /exceeds quota/);
});
