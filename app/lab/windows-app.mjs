import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { mkdtemp, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

// Attach only to this test's WebView2 profile, never to the user's browser.
const exe = resolve(process.argv[2] ?? "../target/debug/fasttalk-app.exe");
const dir = await mkdtemp(resolve("../.cache/webview-"));
const position = execFileSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-Command",
    `Add-Type -AssemblyName System.Windows.Forms
$second=[Windows.Forms.Screen]::AllScreens | Where-Object { !$_.Primary } | Select-Object -First 1
if($second){$r=$second.WorkingArea; Write-Output ("{0},{1}" -f ($r.X+40),($r.Y+60))}`,
  ],
  { windowsHide: true, encoding: "utf8" },
).trim();
if (process.env.FASTTALK_REQUIRE_SECONDARY === "1")
  assert(position, "A secondary display is required");
const chrome = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: [
    ...(position ? ["--window-position=" + position] : []),
    "--window-size=920,640",
    "--force-renderer-accessibility",
  ],
});
let child, view, second;
try {
  const sample = await chrome.newPage({ offline: true, viewport: null });
  const review = (approved, failed) =>
    sample.setContent(`<title>FastTalk-Window-Check</title>
  <style>body{margin:0;color:#242b3d;background:#f6f7fb;font:23px "Segoe UI"}header{background:#242b3d;color:#fff;padding:22px 40px;font-weight:600}main{margin:40px}h1{font-size:38px;margin:0 0 6px}p{margin:0 0 32px;color:#444d61}section{border:1px solid #dfe3ed;border-radius:12px;background:white;padding:24px 32px}div{display:flex;justify-content:space-between;padding:18px 0}div+div{border-top:1px solid #e6e9f1}b{color:#06734c}strong{color:#b03523}</style>
  <header>Studio / Releases</header><main><h1>Design review</h1><p>Project number 8427</p>
  <section><div>Design sign-off <b>${approved ? "Approved" : "In review"}</b></div>
  <div>Windows package ${failed ? "<strong>Build failed</strong>" : "Building"}</div><div>City <input aria-label="City"></div></section></main>`);
  await review(false, false);
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  child = spawn(exe, ["--secondary"], {
    cwd: resolve(".."),
    windowsHide: false,
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: dir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
  });
  for (let i = 0; i < 100 && !view; i++) {
    await delay(150);
    try {
      view = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 1500,
      });
    } catch {}
    if (child.exitCode !== null)
      throw Error("FastTalk exited with " + child.exitCode);
  }
  assert(view, "Test WebView2 not available");
  const page = view.contexts()[0].pages()[0];
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => console.error(error.message));
  function checkDisplay() {
    if (!position) return;
    const displays = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.Windows.Forms
$windows=Get-Process -Name FastTalk,fasttalk-app,chrome -ErrorAction SilentlyContinue | Where-Object { $_.Id -eq ${child.pid} -or $_.MainWindowTitle -like 'FastTalk-Window-Check*' }
foreach ($w in $windows) { if($w.MainWindowHandle -ne 0){[Windows.Forms.Screen]::FromHandle($w.MainWindowHandle).Primary} }`,
      ],
      { windowsHide: true, encoding: "utf8" },
    )
      .trim()
      .split(/\s+/);
    assert.deepEqual(
      displays,
      ["False", "False"],
      "Both test windows should be on a secondary display",
    );
    console.log("Both windows on secondary display");
  }
  const picker = page.getByLabel("Capture source");
  await picker.waitFor();
  // Agent tests also use this disposable profile. Avoid relying on settings
  // from the previous test or on its last pending notebook write.
  if ((await readFile(exe)).includes("com.fasttalk.harnesscheck")) {
    await page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("desktop_memory", {
        save: JSON.stringify({
          version: 1,
          project: "Example",
          projects: ["Example"],
          mode: "open",
          entries: [],
        }),
      }),
    );
    await page.reload();
    await picker.waitFor();
    await page.getByRole("button", { name: "Start conversation" }).waitFor();
  }
  checkDisplay();
  await page.screenshot({ path: "../.cache/desktop-home.png" });
  await page.getByLabel("Settings and memory").click();
  const providers = page.getByLabel("Inference provider");
  assert.equal(
    await providers.inputValue(),
    "builtin",
    "Run this smoke test with the default local profile.",
  );
  assert.equal(await page.getByLabel("Voice input").inputValue(), "open");
  assert.equal(await page.getByLabel(/Save window titles/).isChecked(), false);
  assert.equal(
    await page.getByLabel("Save questions and answers").isChecked(),
    false,
  );
  await page.screenshot({ path: "../.cache/desktop-settings.png" });
  assert.equal(
    await page.getByLabel("Embedding provider").inputValue(),
    "builtin",
  );
  await page.getByRole("button", { name: "Test embedding model" }).click();
  await page.getByText("Embedding model ready").waitFor();
  const similarities = await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("desktop_similarity", {
      provider: "builtin",
      model: "",
      key: null,
      query: "car repair",
      items: ["Vehicle mechanic on Friday", "Lunch with the design team"],
    }),
  );
  assert(similarities[0] > 0.43 && similarities[1] < 0.43);
  console.log("Bundled offline semantic retrieval passed");
  await page.getByLabel("Markdown file").setInputFiles({
    name: "example.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "---\ntitle: metadata\n---\n# Notes\nTravel plans\n\nInvoice paid",
    ),
  });
  await page
    .locator(".import-note p")
    .filter({ hasText: "Travel plans" })
    .waitFor();
  await page.locator(".import-note").getByText("Next", { exact: true }).click();
  await page
    .locator(".import-note p")
    .filter({ hasText: "Invoice paid" })
    .waitFor();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  assert.equal(await page.locator(".import-note").count(), 0);
  console.log("Local Markdown preview and discard passed");
  await page.getByLabel("Close settings").click();
  console.log("Settings and built-in defaults passed");
  const test = picker
    .locator("option")
    .filter({ hasText: "FastTalk-Window-Check" });
  const id = await test.getAttribute("value");
  await picker.selectOption(id);
  await page.getByText("Start watching", { exact: true }).click();
  await page.locator(".screen img").waitFor();
  const ask = async (text) => {
    await page.getByLabel("Ask Jarvis").fill(text);
    await page.getByLabel("Send", { exact: true }).click();
  };
  await page.getByLabel("Local vision", { exact: true }).uncheck();
  if (process.env.FASTTALK_MEASURE === "initiative") {
    const { desktopInitiative } = await import("./desktop-initiative.mjs");
    await desktopInitiative(page, sample, id);
    checkDisplay();
  } else if (process.env.FASTTALK_MEASURE === "1") {
    const { desktopMeasurement } = await import("./desktop-measure.mjs");
    await desktopMeasurement(page, sample, ask, child.pid);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    checkDisplay();
  } else await exercise();
  async function exercise() {
    await ask("Which project number is shown in this window?");
    await page
      .locator('.turn.Jarvis, [role="alert"]')
      .first()
      .waitFor({ timeout: 45000 })
      .catch(async (e) => {
        console.error(
          await page.locator(".companion").innerText(),
          await page.locator(".live").innerText(),
        );
        throw e;
      });
    assert.match(
      await page.locator(".turn.Jarvis, [role=alert]").first().innerText(),
      /8427/,
    );
    console.log("Desktop capture and local answer passed");
    await page.getByLabel("Watch phrase").fill("Approved");
    await page.getByText("Watch once").click();
    await review(true, false);
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "Approved" })
      .waitFor();
    console.log("Visible text alert passed");
    await ask("Where did 8427 come from?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "earliest match" })
      .waitFor();
    await page.getByRole("checkbox", { name: /Alert me to new build/ }).check();
    await review(true, true);
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "failure message" })
      .waitFor();
    console.log("Evidence recall and opt-in failure alert passed");
    await ask("Highlight Approved");
    await page.getByRole("button", { name: "Confirm", exact: true }).waitFor();
    // An unchanged WGC surface may produce no new frames. Pending proposals
    // must survive a reading pause without being silently dismissed.
    await delay(6000);
    assert(
      await page
        .getByRole("button", { name: "Confirm", exact: true })
        .isVisible(),
    );
    await page.screenshot({ path: "../.cache/desktop-live.png" });
    const confirm = page.getByRole("button", { name: "Confirm", exact: true });
    if (process.env.FASTTALK_FOREGROUND_TEST === "1") {
      console.log("Awaiting a foreground confirmation");
      await confirm.waitFor({ state: "hidden", timeout: 120000 });
    } else await confirm.click();
    const result = await page
      .locator(".Activity")
      .filter({ hasText: /focused|did not confirm|changed/ })
      .last()
      .innerText();
    console.log(result);
    if (result.includes("did not confirm")) {
      assert.match(result, /marked in the preview/);
      assert.equal(await page.locator(".photo i").count(), 1);
    } else assert.match(result, /focused/);
    await ask("Open Calculator");
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByText("Dismissed. No action taken.").waitFor();
    // The focus highlight expires after three seconds and changes the captured frame.
    // Request the fill only after the observer sees the stable post-highlight surface.
    if (result.includes("focused")) await delay(4700);
    await ask("Fill City with Stockholm");
    await confirm.waitFor();
    assert.equal(await sample.getByLabel("City").inputValue(), "");
    await confirm.click();
    await page
      .locator(".Activity")
      .filter({ hasText: "Confirmed · Fill" })
      .waitFor();
    await page
      .locator(".Activity")
      .filter({ hasText: "Filled City" })
      .waitFor({ timeout: 8000 })
      .catch(async (e) => {
        console.error(
          (await page.locator(".Activity").last().innerText()).slice(0, 200),
        );
        throw e;
      });
    assert.equal(await sample.getByLabel("City").inputValue(), "Stockholm");
    console.log("Dismissal and confirmed Windows field fill passed");
    const checklist = page.getByRole("button", {
      name: "Checklist",
      exact: true,
    });
    const screenTab = page.getByRole("button", {
      name: "Screen",
      exact: true,
    });
    await checklist.click();
    await page.getByLabel("Checklist name").fill("Release review");
    await page
      .getByLabel("Checklist steps")
      .fill(
        "Check design | Design accepted\nRun tests | Tests passed\nPublish | Deployment complete",
      );
    await page.getByText("Start checklist", { exact: true }).click();
    // Keep the title and window handle stable during the transition.
    const status = async (text) =>
      sample.locator("body").evaluate((body, label) => {
        body.style.cssText = "font:36px Segoe UI;padding:42px";
        const heading = document.createElement("h1");
        heading.textContent = "Release review";
        const message = document.createElement("p");
        message.textContent = label;
        body.replaceChildren(heading, message);
      }, text);
    const turns = await page.locator(".turn.Jarvis").count();
    await status("Design accepted");
    await checklist
      .filter({ hasText: "1/3" })
      .waitFor()
      .catch(async (e) => {
        await page.screenshot({ path: "../.cache/first-miss.png" });
        await page.getByText("Read text", { exact: true }).click();
        console.error(await page.getByLabel("Recognized text").innerText());
        throw e;
      });
    assert.equal(await page.locator(".turn.Jarvis").count(), turns);
    await ask("What is left?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "Run tests, Publish" })
      .waitFor();
    await status("Deployment complete");
    const missed = page
      .locator(".turn.Jarvis")
      .filter({ hasText: "Did you finish" });
    await missed.waitFor().catch(async (e) => {
      console.error(
        await checklist.innerText(),
        await page.locator(".companion").innerText(),
      );
      await page.screenshot({ path: "../.cache/desktop-gap.png" });
      throw e;
    });
    await page.screenshot({ path: "../.cache/desktop-gap.png" });
    await page.getByRole("button", { name: "Mark done" }).click();
    await checklist.filter({ hasText: "3/3" }).click();
    await page.getByText(/Marked by you/).waitFor();
    await page.getByRole("button", { name: "Reopen" }).nth(1).click();
    await page
      .locator(".side")
      .getByRole("button", { name: "Mark done" })
      .click();
    await screenTab.click();
    await page.getByRole("button", { name: "Read text" }).click();
    await page
      .getByLabel("Recognized text")
      .getByText(/Deployment complete/i)
      .click();
    await page.locator(".photo i").waitFor();
    assert.equal(await missed.count(), 1);
    console.log(
      "Quiet checklist, skipped-step question and manual evidence passed",
    );
    await page
      .locator(".task-link")
      .filter({ hasText: "Preparing a release" })
      .click();
    await page
      .locator(".side")
      .getByText(/Matched.*release review/i)
      .waitFor();
    await screenTab.click();
    await ask("What task am I working on?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: /Preparing a release.*matched/i })
      .waitFor();
    await status("Invoice number");
    // Replace the release heading as well, so only one task has evidence.
    await sample.locator("h1").evaluate((n) => (n.textContent = "Accounts"));
    await page
      .locator(".task-link")
      .filter({ hasText: "Working with invoices" })
      .waitFor();
    await ask("What did I switch from?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: /last task looked like Preparing a release/i })
      .waitFor();
    await page.screenshot({ path: "../.cache/desktop-tasks.png" });
    console.log("Task inference, evidence and switch recall passed");
    for (const [text, task] of [
      ["Invoice date", "Working with invoices"],
      ["Release notes", "Preparing a release"],
      ["Amount due", "Working with invoices"],
      ["Meeting details", "Planning a meeting"],
    ]) {
      await sample.locator("p").evaluate(async (n, label) => {
        for (let i = 0; i < 6; i++) {
          n.textContent = "Updating " + i;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        n.textContent = label;
      }, text);
      await page.locator(".task-link").filter({ hasText: task }).waitFor();
    }
    console.log("Rapid updates settle on the final status");
    await sample.locator("body").evaluate((n) => {
      n.innerHTML =
        "<h1>Orchard layout</h1><p>Apple trees: 14 rows</p><p>Pear trees: 8 rows</p><p>Planting distance: 4 meters</p>";
    });
    await page.getByText("Read text", { exact: true }).click();
    await page
      .getByLabel("Recognized text")
      .getByText(/Planting distance/i)
      .waitFor();
    await page.getByText("Preview", { exact: true }).click();
    await page.getByLabel("Local vision", { exact: true }).check();
    await page
      .locator(".task-link")
      .filter({ hasText: /orchard|planting|trees/i })
      .waitFor({ timeout: 45000 });
    console.log(
      "Novel visual task",
      await page.locator(".task-link").innerText(),
    );
    if (position) {
      await page.getByLabel("Offer help across apps").check();
      second = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-STA",
          "-Command",
          `
    Add-Type -AssemblyName System.Windows.Forms
    $screen=[Windows.Forms.Screen]::AllScreens|Where-Object {!$_.Primary}|Select-Object -First 1
    if(!$screen){exit 1}
    $f=New-Object Windows.Forms.Form
    $f.Text="North Orchard - Cost Worksheet"
    $f.StartPosition="Manual"
    $f.Location=New-Object Drawing.Point(($screen.WorkingArea.X+80),($screen.WorkingArea.Y+120))
    $f.Size=New-Object Drawing.Size(800,500)
    $l=New-Object Windows.Forms.Label
    $l.Font=New-Object Drawing.Font("Segoe UI",22)
    $l.Dock="Fill"
    $l.BackColor="White"
    $l.Text="Orchard supply order"+[Environment]::NewLine+[Environment]::NewLine+"Apple trees: 14 rows"+[Environment]::NewLine+"Pear trees: 8 rows"+[Environment]::NewLine+"Planting distance: 7 meters"
    $f.Controls.Add($l)
    $f.add_Shown({if([Windows.Forms.Screen]::FromHandle($f.Handle).Primary){$f.Close()}})
    $f.Show()
    $f.Hide()
    $f.Show()
    [Windows.Forms.Application]::Run($f)`,
        ],
        { windowsHide: true },
      );
      second.stderr.on("data", (b) => console.log(b.toString()));
      second.on("exit", (code) => console.log("worksheet closed", code));
      await page.getByLabel("Pause capture").click();
      await page.getByLabel("Resume source").waitFor();
      await delay(3500);
      await page.getByLabel("Refresh sources").click();
      const option = page
        .getByLabel("Resume source")
        .locator("option")
        .filter({ hasText: "North Orchard" });
      await option.waitFor({ state: "attached" });
      await page
        .getByLabel("Resume source")
        .selectOption(await option.getAttribute("value"));
      await page.getByLabel("Resume capture").click();
      const offer = page
        .locator(".turn.Jarvis")
        .filter({ hasText: /4 meters.*7 meters.*compare/i });
      await offer.waitFor({ timeout: 50000 }).catch(async (e) => {
        console.error(
          await page.locator(".task-link").innerText(),
          await page.locator(".turn").last().innerText(),
        );
        await page.getByText("Read text", { exact: true }).click();
        console.error(await page.getByLabel("Recognized text").innerText());
        throw e;
      });
      await ask("What am I trying to accomplish?");
      await page
        .locator(".turn.Jarvis")
        .filter({ hasText: /best guess.*chrome.exe.*powershell.exe/i })
        .waitFor();
      assert.equal(await offer.count(), 1);
      console.log("Cross-app inference and single proactive comparison passed");
    }
    await page.getByLabel("Keep on top").click();
    await page.getByLabel("Floating orb").click();
    await page.getByLabel("Expand orb").click();
    await page.getByLabel("Keep on top").waitFor();
    console.log("Floating orb passed");
    // Worker startup only. Do not initialize the host microphone or speakers.
    const { ensureSpeech } = await import("./desktop-measure.mjs");
    await ensureSpeech(page);
    console.log("Installed speech workers ready alongside vision");
    await ask("Open Calculator");
    await confirm.waitFor();
    await page.getByLabel("Pause capture").click();
    await page.getByText("Capture paused", { exact: true }).waitFor();
    assert.equal(await confirm.count(), 0);
    assert.equal(await page.locator(".screen img").count(), 0);
    await ask("What's left?");
    await page.getByText(/All 3 steps are accounted/).waitFor();
    await page.getByLabel("Resume capture").click();
    await page.locator(".screen img").waitFor();
    await checklist.filter({ hasText: "3/3" }).waitFor();
    console.log("Pause drops view and proposal, resume preserves checklist");
    await page.getByLabel("Keep on top").click();
    await page.getByLabel("Expand").waitFor();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await picker.waitFor();
    checkDisplay();
    assert.equal(await page.locator(".screen img").count(), 0);
    assert.equal(await page.locator(".turn").count(), 0);
    console.log("Compact mode and stop passed");
    await page.getByRole("button", { name: "Start conversation" }).click();
    await page.getByText("Screen off", { exact: true }).waitFor();
    await ask("My goal is to plan a lunar greenhouse");
    await ask(
      "Give me one practical first step toward my goal. Mention the goal.",
    );
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: /greenhouse|lunar/i })
      .waitFor({ timeout: 45000 });
    assert.equal(await page.locator(".screen img").count(), 0);
    await page.getByLabel("Resume source").selectOption(id);
    await page
      .getByRole("button", { name: "Share window", exact: true })
      .click();
    await page.locator(".screen img").waitFor();
    await ask("What is my goal?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: /Your goal is to plan a lunar greenhouse/i })
      .waitFor();
    await page.getByLabel("Pause capture").click();
    await page.getByText("Capture paused", { exact: true }).waitFor();
    await ask("Tell me about one challenge of that project. Include its name.");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: /Local chat/ })
      .nth(1)
      .waitFor({ timeout: 45000 });
    console.log(
      "Local conversation, goal, sharing and paused follow-up passed",
    );
    await ask("What do you remember about sample-missing-b482?");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "matching memory" })
      .waitFor();
    await ask("Open Calculator");
    await page
      .locator(".turn.Jarvis")
      .filter({ hasText: "No window" })
      .waitFor();
    assert.equal(await confirm.count(), 0);
    assert.equal(await page.locator(".screen img").count(), 0);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await picker.waitFor();
    checkDisplay();
    console.log("Screen-free recall and disabled actions passed");
  }
} finally {
  if (second?.exitCode === null) second.kill();
  if (view) await view.close();
  if (child?.exitCode === null) child.kill();
  await chrome.close();
}
