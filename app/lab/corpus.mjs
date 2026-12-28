import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { graphs } from "../src/jarvis/graphs.ts";
import { begin, observe, idleMs } from "../src/jarvis/ledger.ts";
import { profiles, scenario, questions } from "./scenarios.mjs";
import { inBrowser } from "./browser.mjs";

const runs = Number(process.env.RUNS ?? 1);
const evidence = process.env.EVIDENCE === "1";
const dir = process.env.CORPUS ?? "../.cache/corpus";
await mkdir(dir, { recursive: true });
const jobs = [];
for (const graph of graphs.filter(
  (g) => !process.env.SITE || process.env.SITE === g.id,
))
  for (let i = 0; i < runs; i++)
    for (const p of profiles) jobs.push([graph, p, i]);
if (!jobs.length) throw Error("No matching sessions");
const total = jobs.length;
let finished = 0;
await inBrowser(async (browser, url) => {
  async function worker() {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 760 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 2000));
    while (jobs.length) {
      const [graph, p, seed] = jobs.shift();
      const id = graph.id + "-" + p.id + "-" + seed;
      const plan = scenario(graph, p, seed);
      await page.goto(url + "/?site=" + graph.id);
      await page.getByRole("article", { name: graph.document }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      const output = page.getByRole("status", { name: "Last entry" });
      const observations = [];
      let l = begin(graph);
      for (const [i, action] of plan.entries()) {
        if (action.action === "restart") {
          await page.getByLabel("Restart draft").dispatchEvent("click");
          await page
            .getByText("Start new draft", { exact: true })
            .dispatchEvent("click");
        } else if (action.action === "idle") {
          await page.clock.fastForward(45000);
          await page.getByText(/Next is .* on the/).waitFor();
        } else {
          const step = graph.steps.find((s) => s.id === action.target);
          if (step.expected === action.value)
            await page
              .getByTitle("Enter " + step.label, { exact: true })
              .dispatchEvent("click");
          else {
            await page
              .getByLabel("Draft field")
              .selectOption(String(graph.steps.indexOf(step)));
            await page.getByLabel("Field value").fill(action.value);
            await page.getByLabel("Save field").dispatchEvent("click");
          }
        }
        const start = performance.now();
        const snapshot = await output.ariaSnapshot();
        const elapsed = performance.now() - start;
        const line = snapshot.split('Last entry": ')[1];
        const [label, value] = line.split(" = ");
        const step = graph.steps.find((s) => s.label === label);
        const prior = l.entries.at(-1);
        const idle =
          prior &&
          action.at - prior.event.at >= idleMs &&
          prior.event.target === step?.id &&
          prior.event.value === value;
        const event = {
          action: idle
            ? "idle"
            : line === "Draft restarted"
              ? "restart"
              : "enter",
          at: action.at,
          target: idle ? prior.step : (step?.id ?? ""),
          value: idle ? "" : (value ?? ""),
          confidence: 1,
          path: "accessibility",
        };
        assert.deepEqual(
          [event.action, event.target, event.value],
          [action.action, action.target, action.value],
          id + " " + snapshot,
        );
        if (evidence) {
          event.evidence = id + "-" + i + ".png";
          const shot = performance.now();
          await page.screenshot({ path: dir + "/" + event.evidence });
          event.captureMs = performance.now() - shot;
        }
        l = observe(l, event);
        observations.push({ ...l.entries.at(-1), elapsed });
      }
      const qa = questions(graph, plan);
      await writeFile(
        dir + "/" + id + ".json",
        JSON.stringify({
          id,
          workflow: graph.id,
          profile: p.id,
          plan,
          qa,
          observations,
        }),
      );
      if (++finished % 100 === 0) console.log(finished, "/", total);
    }
    await page.close();
  }
  await Promise.all(
    Array.from({ length: Number(process.env.JOBS ?? 4) }, worker),
  );
});
console.log("Recorded", finished, "Chromium sessions in", dir);
