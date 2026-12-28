// Aggregate completed local runs. Do not copy raw replies, screenshots or host paths.
import { readFile, realpath } from "node:fs/promises";
import assert from "node:assert/strict";
import { gradeValues } from "./agent-grading.mjs";

const runs = [];
const files = await Promise.all(process.argv.slice(2).map((f) => realpath(f)));
assert(files.length, "Pass the screen.json files from completed agent checks");
assert(new Set(files).size === files.length, "Duplicate run");
const totals = {};
for (const file of files) {
  const data = JSON.parse(await readFile(file, "utf8"));
  const mode = data.mode ?? data.results.find((r) => r.route)?.route;
  assert(["text", "image"].includes(mode));
  const checks = [];
  for (const r of data.results) {
    const kind =
      r.kind ??
      (r.name === "Local chat"
        ? "appointment"
        : r.question.includes("posters")
          ? "quantity"
          : "color");
    const route = kind === "appointment" ? "local" : mode;
    const expected =
      kind === "quantity"
        ? [data.before, data.now]
        : kind === "color"
          ? [data.color]
          : [data.day];
    const { correct, values } = gradeValues(r.answer ?? "", kind, expected);
    const attributed =
      kind === "appointment"
        ? Boolean(
            r.excerpts?.some(
              (t) =>
                t.includes("chrome.exe") &&
                t.includes("Vehicle mechanic on " + data.day),
            ),
          )
        : r.route === mode &&
          r.attributed === true &&
          r.source.includes(r.name) &&
          r.source.includes("powershell.exe");
    const pass =
      correct &&
      attributed &&
      !r.error &&
      !r.answer.includes("A tool call failed");
    const key = route + " " + kind;
    const tally = (totals[key] ??= { correct: 0, total: 0 });
    tally.total++;
    if (pass) tally.correct++;
    checks.push({
      runtime: r.name,
      kind,
      route,
      expected,
      values,
      attributed,
      pass,
      replyMs: r.ms,
    });
  }
  const planned = ["Hermes", "Claude Code", "Codex"].flatMap((n) => [
    n + "/quantity",
    ...(mode === "image" ? [n + "/color"] : []),
  ]);
  planned.push("Local chat/appointment");
  assert.deepEqual(
    checks.map((c) => c.runtime + "/" + c.kind),
    planned,
    "Incomplete run",
  );
  runs.push({ mode, checks });
}
console.log(
  JSON.stringify(
    {
      environment:
        "Windows desktop, isolated agent profiles, local Qwen3VL 2B Q4_K_M",
      measurement:
        "Submit through completed text and source inspection. Connected sessions. Values extracted from reply body only, including repetitions.",
      totals,
      runs,
    },
    null,
    2,
  ),
);
