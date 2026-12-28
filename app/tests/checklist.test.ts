import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSteps,
  begin,
  observeSteps,
  reopen,
  complete,
  questionForGap,
  acknowledge,
  checklistAnswer,
  nextStep,
  gap,
} from "../src/jarvis/checklist.ts";
import { emptyBook, parseBook } from "../src/jarvis/memory.ts";
import type { Frame } from "../src/jarvis/desktopPolicy.ts";

const list = {
  name: "Release",
  project: "Studio",
  steps: parseSteps(
    "Design | Approved\nRun tests | Tests passed\nPublish | Released",
  ),
};
function frame(at: number, ...text: string[]): Frame {
  return {
    at,
    seq: at,
    image: "never stored",
    target: { id: "1", title: "Releases", app: "Browser" },
    lines: text.map((text) => ({ text, rect: [0, 0, 1, 1] })),
  };
}
test("Existing notebooks load without lists and saved templates round trip", () => {
  const old = { ...emptyBook(), checklists: undefined };
  assert.deepEqual(parseBook(JSON.stringify(old)).checklists, []);
  assert.deepEqual(
    parseBook(JSON.stringify({ ...old, checklists: [list] })).checklists,
    [list],
  );
});
test("reject empty, duplicate, malformed and ambiguous steps", () => {
  for (const text of [
    "",
    "A |",
    "| OK",
    "Ready\nReady!",
    "foo | bar | baz",
    Array.from({ length: 17 }, (_, i) => "step " + i).join("\n"),
  ])
    assert.throws(() => parseSteps(text));
});
test("Initial, partial, empty and resumed frames do not create completions", () => {
  let r = begin(list, null);
  r = observeSteps(r, frame(1, "Approved"));
  r = observeSteps(r, frame(2));
  r = observeSteps(
    r,
    frame(3, "Approved", "Tests passed yesterday", "Not released"),
  );
  assert.equal(nextStep(r), 0);
  assert.equal(gap(r), -1);
  r = observeSteps({ ...r, visible: null }, frame(4, "Released"));
  assert.equal(r.proofs.filter(Boolean).length, 0);
});
test("A dozen correct steps stay silent, including simultaneous confirmations", () => {
  const steps = parseSteps(
    Array.from({ length: 12 }, (_, i) => "Finished " + i).join("\n"),
  );
  let r = begin({ ...list, steps }, frame(0, "Start"));
  for (let i = 0; i < 12; i += 2) {
    r = observeSteps(r, frame(i + 1, steps[i + 1].phrase, steps[i].phrase));
    assert.equal(questionForGap(r), undefined);
  }
  assert.equal(nextStep(r), -1);
  assert.doesNotMatch(JSON.stringify(r), /never stored/);
  assert.match(checklistAnswer(r, "what is left?")!, /All 12/);
});
test("One skipped step has one prompt, an evidence trail and a manual repair", () => {
  let r = begin(list, frame(0, "Working"));
  r = observeSteps(r, frame(1, "APPROVED!"));
  assert.equal(questionForGap(r), undefined);
  assert.match(checklistAnswer(r, "What's left?")!, /Run tests, Publish/);
  r = observeSteps(r, frame(2, "Released"));
  assert.match(questionForGap(r)!, /Tests passed/);
  assert.match(checklistAnswer(r, "What did I just do?")!, /Released.*Browser/);
  assert.equal(r, observeSteps(r, frame(3, "Released")));
  r = acknowledge(r);
  r = observeSteps(observeSteps(r, frame(4, "Working")), frame(5, "Released"));
  assert.equal(questionForGap(r), undefined);
  assert.equal(gap(r), 1);
  r = complete(r, 1, { at: 6 });
  assert.match(checklistAnswer(r, "What was my last step?")!, /You marked/);
  assert.equal(gap(r), -1);
  assert.equal(checklistAnswer(r, "Open Calculator"), undefined);
});
test("Late confirmation closes an outstanding question automatically", () => {
  const r = observeSteps(
    begin(list, frame(0, "Ready")),
    frame(1, "Approved", "Released"),
  );
  assert.equal(r.pending, 1);
  const fixed = observeSteps(r, frame(2, "Tests passed"));
  assert.equal(fixed.pending, undefined);
  assert.equal(nextStep(fixed), -1);
});

test("Reopening a mistaken match does not immediately mark it done or ask again", () => {
  const r = observeSteps(
    begin(list, frame(1, "Ready")),
    frame(2, "Approved", "Tests passed", "Released"),
  );
  const corrected = reopen(r, 1);
  assert.equal(nextStep(corrected), 1);
  assert.equal(questionForGap(corrected), undefined);
  assert.equal(
    observeSteps(corrected, frame(3, "Approved", "Tests passed", "Released")),
    corrected,
  );
  const later = observeSteps(
    observeSteps(corrected, frame(4, "Waiting")),
    frame(5, "Tests passed"),
  );
  assert.equal(nextStep(later), -1);
});
test("A blank opening view defers the baseline until the first readable view", () => {
  const r = observeSteps(
    begin(list, frame(1)),
    frame(2, "Approved", "Released"),
  );
  assert.equal(r.proofs.filter(Boolean).length, 0);
  assert.equal(r.pending, undefined);
});
test("Observation in a different application carries its own source", () => {
  const r = begin(list, frame(1, "Waiting"));
  const f = frame(2, "Approved");
  f.target = { app: "Mail", title: "Review", id: "2" };
  const update = observeSteps(r, f);
  assert.deepEqual(update.proofs[0], { at: 2, app: "Mail", title: "Review" });
  assert.equal(update.pending, undefined);
});
