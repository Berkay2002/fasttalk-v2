import test from "node:test";
import assert from "node:assert/strict";
import { graphs, dispatch } from "../src/jarvis/graphs.ts";
import {
  answer,
  begin,
  current,
  observation,
  observe,
  resolve,
  idleMs,
} from "../src/jarvis/ledger.ts";
import { profiles, scenario, questions } from "../lab/scenarios.mjs";

for (const g of graphs) {
  test(g.id + " graph has unique fields and legal predecessors", () => {
    const seen = new Set<string>();
    for (const s of g.steps) {
      assert(!seen.has(s.id));
      assert(s.requires.every((id) => seen.has(id)));
      seen.add(s.id);
    }
    assert.equal(g.mistakes.length, 10);
  });
  for (const p of profiles)
    test(g.id + " / " + p.id, () => {
      let l = begin(g);
      const plan = scenario(g, p, 7);
      for (const event of plan) {
        l = observe(l, { ...event, confidence: 1, path: "form" });
        const entry = l.entries.at(-1)!;
        assert.equal(
          entry.decision !== "quiet",
          !!event.window,
          JSON.stringify(event),
        );
        if (entry.text) assert((entry.text.match(/[.?]/g)?.length ?? 0) <= 2);
      }
      for (const [q, expected] of questions(g, plan))
        assert.equal(answer(l, q), expected);
    });
  test(g.id + " demo and scoped confirmation", () => {
    let l = begin(g);
    for (const s of g.steps.slice(0, 12))
      l = observe(l, observation(s.id, s.expected));
    assert(l.entries.every((e) => e.decision === "quiet"));
    const final = g.steps[13],
      gap = g.steps[12];
    l = observe(l, observation(final.id, final.expected));
    assert.equal(l.entries.at(-1)?.decision, "ask");
    assert.equal(l.values[gap.id], undefined);
    const id = l.pending!.id;
    assert.equal(resolve(l, id + 1, true), l);
    const rejected = resolve(l, id, false);
    assert.equal(resolve(rejected, id, true), rejected);
    assert.equal(rejected.values[gap.id], undefined);
    const expired = observe(l, observation(final.id, final.expected));
    assert.equal(resolve(expired, id, true), expired);
    assert.equal(expired.entries.at(-1)?.decision, "quiet");
    const confirmed = resolve(l, id, true);
    assert.equal(current(confirmed), undefined);
    assert.equal(confirmed.entries.at(-1)?.decision, "quiet");
    assert.deepEqual(
      confirmed.audit.map((a) => a.status),
      ["proposed", "confirmed", "applied"],
    );
    assert.equal(resolve(confirmed, id, true), confirmed);
  });
}
test("a legal parallel step is quiet, idle guidance fires once", () => {
  let l = begin(dispatch);
  l = observe(l, observation("order", "PO-3816", 1));
  l = observe(l, observation("city", "Malmö", 2));
  assert.equal(l.entries.at(-1)?.decision, "quiet");
  for (const offset of [1, idleMs, idleMs + 100]) {
    l = observe(l, {
      ...observation("receiver", "", 2 + offset),
      action: "idle",
    });
  }
  assert.deepEqual(
    l.entries.slice(-3).map((e) => e.decision),
    ["quiet", "guide", "quiet"],
  );
});
test("reject uncertain, late and ungrounded values", () => {
  let l = observe(begin(dispatch), observation("order", "PO-3816", 100));
  l = observe(l, {
    ...observation("receiver", "Forma AB", 110),
    confidence: 0.3,
  });
  l = observe(l, observation("receiver", "Forma AB", 10));
  assert.equal(current(l)?.id, "receiver");
  assert.match(answer(l, "Where did 7738 come from?"), /can’t verify/);
  assert.match(answer(l, "What did I just do?"), /PO-3816/);
  assert.match(answer(l, "Where did 48 come from?"), /can’t verify/);
  assert.equal(l.pending, undefined);
});
