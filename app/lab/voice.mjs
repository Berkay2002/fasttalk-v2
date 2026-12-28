import { writeFile } from "node:fs/promises";
import { graphs } from "../src/jarvis/graphs.ts";
import { begin, observe } from "../src/jarvis/ledger.ts";
import { profiles, scenario } from "./scenarios.mjs";

// Measure from entering the policy to receipt of the first non-silent PCM,
// including the leading silence that would have to play through the output device.
const timings = [];
const url =
  "http://127.0.0.1:" + (process.env.KOKORO_PORT ?? 18328) + "/v1/audio/speech";
for (let run = 0; run < 2; run++)
  for (const g of graphs)
    for (const p of profiles) {
      let ledger = begin(g);
      for (const action of scenario(g, p, run)) {
        const start = performance.now();
        ledger = observe(ledger, { ...action, confidence: 1, path: "form" });
        const text = ledger.entries.at(-1).text;
        if (!text) continue;
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: process.env.WHOLE ? text : text.split(/(?<=\.) /)[0],
            voice: "10",
            response_format: "pcm",
          }),
        });
        if (!response.ok) throw Error(await response.text());
        const rate = Number(response.headers.get("x-sample-rate"));
        if (rate !== 24000) throw Error("Expected Kokoro PCM at 24 kHz");
        let onset,
          first,
          offset = 0,
          tail = Buffer.alloc(0);
        for await (const part of response.body) {
          const chunk = Buffer.concat([tail, part]);
          first ??= performance.now() - start;
          for (let i = 0; onset === undefined && i + 1 < chunk.length; i += 2) {
            if (Math.abs(chunk.readInt16LE(i)) > 32)
              onset = Math.max(
                performance.now() - start,
                first + ((offset + i) * 500) / rate,
              );
          }
          tail = chunk.subarray(chunk.length - (chunk.length % 2));
          offset += chunk.length - tail.length;
        }
        if (!onset) throw Error("Silent synthesis");
        timings.push({
          workflow: g.id,
          profile: p.id,
          run,
          ms: Math.round(onset),
        });
      }
    }
const sorted = timings.map((t) => t.ms).sort((a, b) => a - b);
const pct = (p) => sorted[Math.ceil(p * sorted.length) - 1];
const result = {
  count: timings.length,
  p50: pct(0.5),
  p95: pct(0.95),
  timings,
};
console.log({ count: result.count, p50: result.p50, p95: result.p95 });
await writeFile("../.cache/voice.json", JSON.stringify(result, null, 2) + "\n");
