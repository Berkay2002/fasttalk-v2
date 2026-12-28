import test from "node:test";
import assert from "node:assert/strict";
import { intent, sessionContext } from "../src/jarvis/harness.ts";

test("spoken and typed goals can override a guess or be cleared", () => {
  assert.deepEqual(intent("My goal is to deliver a portfolio."), {
    kind: "goal",
    goal: "deliver a portfolio",
  });
  assert.equal(intent("What is my goal?").kind, "recap");
  assert.equal(intent("Clear my goal").kind, "clear");
  assert.equal(intent("My goal is to change my password").kind, "invalid");
});
test("ordinary discussion stays available without authorizing computer use", () => {
  for (const q of [
    "Open Calculator",
    "Fill City with Stockholm",
    "Highlight Settings",
    "What is on my screen?",
  ])
    assert.equal(intent(q).kind, "desktop");
  for (const q of [
    "Can we brainstorm?",
    "How do I build that?",
    "Tell me a story",
  ])
    assert.equal(intent(q).kind, "talk");
});
test("private context is bounded and keeps explicit goals ahead of observations", () => {
  const context = sessionContext(
    "Test a camera",
    "Editing photos",
    [
      { who: "You", text: "It is a Nikon" },
      { who: "Activity", text: "tool output" },
      { who: "You", text: "password is hidden" },
    ],
    "Studio",
  );
  assert.match(context, /Test a camera.*\n.*Editing photos/);
  assert.match(context, /Nikon/);
  assert.doesNotMatch(context, /password|tool output/);
  assert.ok(
    new TextEncoder().encode(
      sessionContext(
        "goal",
        "漢".repeat(900),
        Array(9).fill({ who: "You", text: "漢".repeat(320) }),
        "漢".repeat(800),
      ),
    ).length <= 4096,
  );
});
