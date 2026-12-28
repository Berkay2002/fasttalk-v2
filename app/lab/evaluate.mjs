import { readFile, readdir, writeFile } from "node:fs/promises";
import { graphs } from "../src/jarvis/graphs.ts";
import { begin, observe, answer } from "../src/jarvis/ledger.ts";

const dir = process.env.CORPUS ?? "../.cache/corpus";
const budget = Number(process.env.BUDGET ?? 650);
const sessions = [];
for (const name of (await readdir(dir)).filter((n) => n.endsWith(".json"))) {
  const session = JSON.parse(await readFile(dir + "/" + name, "utf8"));
  if (session.workflow) sessions.push(session);
}
const hasPixels = sessions.every((s) => s.pixels);
const hasModel = sessions.every((s) => s.model);
const ratio = (a, b) => (b ? Math.round((a / b) * 10000) / 10000 : null);
function score(set, mode, threshold = 0.85) {
  let hits = 0,
    expected = 0,
    spoken = 0,
    correct = 0,
    asked = 0,
    exact = 0,
    events = 0,
    missedBudget = 0;
  const errors = [],
    latencies = [];
  for (const s of set) {
    const graph = graphs.find((g) => g.id === s.workflow);
    let ledger = begin(graph);
    const windows = s.plan.flatMap((a) => (a.window ? [a.window] : []));
    expected += windows.length;
    const predictions =
      mode === "pixels"
        ? s.pixels
        : mode === "model"
          ? s.model
          : s.observations;
    for (const [i, p] of predictions.entries()) {
      const { elapsed, event } = p,
        truth = s.plan[i];
      const timely = elapsed <= budget;
      if (!timely) missedBudget++;
      latencies.push(elapsed);
      events++;
      if (event && timely) {
        ledger = observe(ledger, event, threshold);
        if (
          event.target === truth.target &&
          event.value === truth.value &&
          event.action === truth.action
        )
          exact++;
      }
      const speak =
        mode === "always" ||
        (mode === "model" && p.speak) ||
        (["ledger", "pixels"].includes(mode) &&
          event &&
          ledger.entries.at(-1)?.decision !== "quiet");
      if (!timely || !speak) continue;
      spoken++;
      const when = truth.at + elapsed;
      const index = windows.findIndex(([a, b]) => when >= a && when <= b);
      if (index >= 0) {
        hits++;
        errors.push(when - windows[index][0]);
        windows.splice(index, 1);
      }
    }
    for (const [i, [q, gold]] of s.qa.entries()) {
      asked++;
      const response =
        mode === "model"
          ? s.model.at(-1).answers?.[i]
          : mode === "never"
            ? ""
            : answer(ledger, q);
      if (response === gold) correct++;
    }
  }
  latencies.sort((a, b) => a - b);
  const pct = (p) =>
    Math.round(latencies[Math.ceil(latencies.length * p) - 1] * 10) / 10;
  return {
    sessions: set.length,
    events,
    questions: asked,
    answerAccuracy: ratio(correct, asked),
    windows: expected,
    hits,
    spoken,
    precision: ratio(hits, spoken),
    recall: ratio(hits, expected),
    unnecessaryPerSession: ratio(spoken - hits, set.length),
    meanOnsetErrorMs: ratio(
      errors.reduce((a, b) => a + b, 0),
      errors.length,
    ),
    ...(mode !== "model" ? { eventAccuracy: ratio(exact, events) } : {}),
    missedBudget,
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
  };
}
const dev = sessions.filter((s) => s.workflow === "dispatch"),
  test = sessions.filter((s) => s.workflow === "studio");
if (!dev.length || !test.length)
  throw Error("Need both workflows for calibration and evaluation.");
const results = {
  budgetMs: budget,
  calibration: "dispatch",
  heldOut: "studio",
  systems: {},
};
for (const mode of [
  "ledger",
  "never",
  "always",
  ...(hasPixels ? ["pixels"] : []),
  ...(hasModel ? ["model"] : []),
]) {
  const points = {};
  if (["ledger", "pixels"].includes(mode)) {
    const sweep = [1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.5].map((t) => ({
      t,
      metrics: score(dev, mode, t),
    }));
    for (const r of [0.5, 0.8, 0.95]) {
      const point = sweep
        .filter((x) => x.metrics.recall >= r)
        .sort((a, b) => b.metrics.precision - a.metrics.precision)[0];
      points[r] = point
        ? {
            threshold: point.t,
            calibrationRecall: point.metrics.recall,
            heldOut: score(test, mode, point.t),
          }
        : null;
    }
  }
  results.systems[mode] = { ...score(test, mode), points };
}
console.log(JSON.stringify(results, null, 2));
await writeFile(dir + "/report.json", JSON.stringify(results, null, 2) + "\n");
