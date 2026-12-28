import { readFile, readdir, writeFile } from "node:fs/promises";
import { graphs } from "../src/jarvis/graphs.ts";
import { crop, infer, observer, parser } from "./pixels.mjs";

const dir = process.env.CORPUS ?? "../.cache/evidence";
const ocr = await parser();
try {
  for (const name of (await readdir(dir)).filter(
    (n) => n.endsWith(".json") && n !== "report.json",
  )) {
    const file = dir + "/" + name;
    const s = JSON.parse(await readFile(file, "utf8"));
    const graph = graphs.find((g) => g.id === s.workflow);
    const sample = observer(graph, ocr),
      recent = [];
    s.pixels = [];
    const reuse = process.env.REUSE_BASELINE === "1" && !!s.model;
    if (!reuse) {
      delete s.model;
      if (process.env.VLM_URL) s.model = [];
    }
    let last = 0;
    for (const {
      event: { at, evidence, captureMs },
    } of s.observations) {
      if (!evidence) throw Error("Record with EVIDENCE=1 first.");
      const frame = await readFile(dir + "/" + evidence);
      const start = performance.now();
      const pixel = await sample(frame, at, evidence);
      s.pixels.push({
        ...pixel,
        elapsed: performance.now() - start + captureMs,
      });
      if (!s.model || reuse) continue;
      // Exclude the assistant pane so the baseline cannot read its decisions.
      const t = performance.now();
      recent.push(crop(frame, 32, 140, 640, 585));
      if (recent.length > 2) recent.shift();
      const output = await infer(
        recent,
        "These are consecutive form screenshots " +
          (at - last) +
          " ms apart. The source is in column order. Green checks are completed. Speak only for a new missing or incorrect entry or 45 seconds without progress. A restart is fine. Return just SPEAK or QUIET.",
        8,
      );
      last = at;
      s.model.push({
        output,
        speak: /^speak/i.test(output),
        elapsed: performance.now() - t + captureMs,
      });
    }
    if (s.model && !reuse) {
      const result = await infer(
        recent,
        "Answer in order, one line per question with no numbering. Use these exact formats where applicable: You entered VALUE for FIELD. / N field remains. Next is FIELD. / All N fields match the source. / VALUE matches FIELD on DOCUMENT REFERENCE. Use lowercase document type and the field labels as shown.\n" +
          s.qa.map((q) => q[0]).join("\n"),
        140,
      );
      s.model.at(-1).answers = result.split(/\n+/);
    }
    console.log(
      s.id,
      s.pixels.filter((x) => x.event).length,
      "events",
      s.model?.at(-1)?.elapsed,
    );
    await writeFile(file, JSON.stringify(s));
  }
} finally {
  await ocr.close();
}
