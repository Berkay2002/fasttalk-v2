import assert from "node:assert/strict";
import { inBrowser } from "./browser.mjs";
import { graphs } from "../src/jarvis/graphs.ts";
await inBrowser(async (browser, url) => {
  for (const graph of graphs) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 760 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(4000);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 2000));
    // Inject only at the browser speech boundary. This verifies routing and
    // cancellation, without accessing a microphone or claiming ASR accuracy.
    await page.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          window.recognizer = this;
        }
        abort() {
          this.onend();
        }
      };
      window.spoken = [];
      Object.defineProperty(window, "speechSynthesis", {
        value: {
          speak(u) {
            window.spoken.push(u.text);
            u.onstart();
          },
          cancel() {
            window.cancelled = (window.cancelled ?? 0) + 1;
          },
        },
      });
    });
    await page.goto(url + "/?site=" + graph.id);
    await page.getByText("Run demo").click();
    for (let i = 0; i < 16; i++) {
      await page.clock.fastForward(2500);
      await page.waitForFunction(
        (count) => document.querySelectorAll(".done,.You").length >= count,
        Math.min(i + 1, 14),
      );
    }
    const confirm = page.getByRole("button", { name: "Fill in" });
    await confirm.waitFor();
    assert.equal(await page.locator(".Jarvis").count(), 3);
    assert.equal(await page.locator(".You").count(), 2);
    assert.equal(await page.locator(".done").count(), 13);
    assert.match(
      await page.locator(".Jarvis").first().innerText(),
      new RegExp(graph.steps[3].expected),
    );
    assert.match(
      await page.locator(".Jarvis").nth(1).innerText(),
      new RegExp(graph.ref),
    );
    await page.screenshot({ path: "../.cache/" + graph.id + "-offer.png" });
    await confirm.click();
    await page.getByText("All fields verified").waitFor();
    assert.equal(await page.locator(".Jarvis").count(), 3);
    await page.getByText("Session log").click();
    assert.equal(await page.getByText("ask", { exact: true }).count(), 1);
    assert.equal(await page.getByText("quiet", { exact: true }).count(), 13);
    await page.getByText("Workspace").click();
    await page.getByLabel("Start microphone").click();
    await page.evaluate(() => {
      window.recognizer.onresult({
        results: [{ 0: { transcript: "What's left?" }, isFinal: true }],
      });
      window.recognizer.onend();
    });
    await page.getByLabel("Interrupt speech").waitFor();
    assert.deepEqual(await page.evaluate(() => window.spoken), [
      "All 14 fields match the source.",
    ]);
    const cancels = await page.evaluate(() => window.cancelled);
    await page.getByLabel("Start microphone").click();
    assert((await page.evaluate(() => window.cancelled)) > cancels);
    await page.getByLabel("Stop microphone").click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    assert.deepEqual(errors, []);
    console.log(graph.id, "demo passed");
    await page.close();
  }
});
