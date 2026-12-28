import { mkdir, appendFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { graphs } from "../src/jarvis/graphs.ts";
import { inBrowser } from "./browser.mjs";
import { observer, parser } from "./pixels.mjs";

// Explicit, operator-started recording of one isolated fixture tab. No audio or desktop capture.
const graph = graphs.find((g) => g.id === (process.env.SITE ?? "dispatch"));
if (!graph) throw Error("Choose dispatch or studio");
const folder = "../.cache/recordings/" + graph.id + "-" + Date.now();
await mkdir(folder, { recursive: true });
await inBrowser(
  async (browser, base) => {
    const url = new URL("/?site=" + graph.id, base);
    if (!["localhost", "127.0.0.1"].includes(url.hostname))
      throw Error("Only local fixtures can be recorded");
    const page = await browser.newPage({
      viewport: { width: 1100, height: 760 },
      deviceScaleFactor: 1,
    });
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === url.origin
        ? route.continue()
        : route.abort(),
    );
    await page.goto(url.href);
    await page.getByRole("article", { name: graph.document }).waitFor();
    const ocr = await parser(),
      sample = observer(graph, ocr);
    try {
      console.log("Recording fixture frames. Close the tab to finish.", folder);
      let count = 0;
      while (!page.isClosed() && page.url() === url.href) {
        const at = Date.now();
        const frame = await page.screenshot().catch((error) => {
          if (!page.isClosed()) throw error;
        });
        if (!frame || page.url() !== url.href) break;
        const file = count++ + ".png";
        await writeFile(folder + "/" + file, frame);
        const result = await sample(frame, at, file);
        await appendFile(
          folder + "/frames.jsonl",
          JSON.stringify({ file, at, ...result, elapsed: Date.now() - at }) +
            "\n",
        );
        if (result.event) console.log(result.event.target, result.decision);
        if (process.env.SMOKE) break;
        await delay(Math.max(0, 1000 - (Date.now() - at)));
      }
    } finally {
      await ocr.close();
    }
  },
  { headless: !!process.env.SMOKE },
);
