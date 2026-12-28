import test from "node:test";
import assert from "node:assert/strict";
import { Thread } from "../src/jarvis/thread.ts";
import type { Workspace } from "../src/jarvis/capabilities.ts";

const claude: Workspace = {
  project: "Example",
  agent: "claude",
  cwd: "E:/demo",
};
test("round-trip sends only missed exchanges and isolates same-provider conversations", () => {
  const t = new Thread(claude);
  const original = t.active;
  t.record("how many?", "six");
  const other = t.add(claude);
  assert.notEqual(other.name, original.name);
  t.switchTo(other, true);
  assert.equal(other.pending.length, 1);
  t.delivered(other);
  t.record("which?", "orchard");
  t.switchTo(original, true);
  assert.deepEqual(original.pending, [
    { from: "Claude Code 2", question: "which?", answer: "orchard" },
  ]);
  t.delivered(original);
  t.record("unfinished", "example");
  t.switchTo(other, false);
  assert.equal(other.pending.length, 0);
  t.switchTo(original, true);
  assert.equal(original.pending.length, 0);
  assert.throws(() => t.remove(original));
});
test("thread handoff is bounded and ignores commands and sensitive exchanges", () => {
  const t = new Thread();
  t.record("First request", "plan an orchard");
  t.record("/tools", "sensitive output");
  t.record("screen", "Password: hidden");
  for (let i = 0; i < 15; i++) t.record("question " + i, "🌍".repeat(280));
  const pending = t.missed();
  assert.ok(Buffer.byteLength(JSON.stringify(pending)) < 4100);
  assert.equal(pending[0].question, "First request");
  assert.equal(pending.at(-1)?.question, "question 14");
  assert.doesNotMatch(JSON.stringify(pending), /tools|hidden/);
  t.close();
  assert.equal(t.missed().length, 0);
});
test("closing one session releases just its adapter and keeps the others usable", () => {
  const t = new Thread(claude);
  const calls: number[] = [];
  for (let i = 0; i < 3; i++) {
    const slot = t.add(claude);
    slot.client = { close: () => calls.push(slot.id) } as NonNullable<
      typeof slot.client
    >;
  }
  assert.throws(() => t.add(claude));
  const first = t.slots[2];
  t.remove(first);
  assert.deepEqual(calls, [first.id]);
  t.close();
  assert.equal(new Set(calls).size, 3);
});
