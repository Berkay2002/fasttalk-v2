import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { desktopAgent, display } from "./agent-window.mjs";
import { said } from "./turn.mjs";
const dir = await mkdtemp(resolve("../.cache/agent-check-"));
const adapter = resolve(
  dir,
  "node_modules/@agentclientprotocol/claude-agent-acp/dist",
);
await mkdir(adapter, { recursive: true });
await copyFile("lab/agent-fixture.cjs", resolve(adapter, "index.js"));
const alt = resolve(dir, "node_modules/@agentclientprotocol/codex-acp/dist");
await mkdir(alt, { recursive: true });
await copyFile("lab/agent-fixture.cjs", resolve(alt, "index.js"));
await desktopAgent(
  async ({ page, ask, expectReply, check, button }) => {
    let chrome, sheet;
    try {
      // Seed a folder in the isolated DPAPI store so no native file picker opens.
      await page.evaluate(async (cwd) => {
        await window.__TAURI_INTERNALS__.invoke("desktop_memory", {
          save: JSON.stringify({
            version: 1,
            project: "Example",
            projects: ["Example"],
            mode: "open",
            entries: [],
            workspaces: [{ project: "Example", agent: "codex", cwd }],
          }),
        });
      }, dir);
      await page.reload();
      await button("Settings and memory").click();
      await page.getByLabel("Conversation agent").selectOption("claude");
      await page.getByLabel("Screen questions").selectOption("auto");
      await page
        .getByLabel("Task agent", { exact: true })
        .selectOption("codex");
      assert.equal(
        await page.getByLabel("Task screen access").inputValue(),
        "provider",
      );
      await button("Close settings").click();
      await button("Talk to Claude Code").click();
      await button("Agent controls").click();
      await page.getByRole("menuitem", { name: "All settings" }).click();
      await page.getByLabel("Session model").selectOption("deep");
      await page.getByLabel("Filter commands").fill("usage");
      await page.getByText("/usage", { exact: true }).click();
      assert.equal(await page.getByLabel("Ask Jarvis").inputValue(), "/usage ");
      await button("Agent controls").filter({ hasText: "Thorough" }).waitFor();
      await button("Task controls").click();
      assert.equal(
        await page.getByLabel("Session model").inputValue(),
        "quick",
      );
      await page.getByLabel("Filter commands").fill("usage");
      await page.getByText("/usage", { exact: true }).click();
      assert.equal(
        await page.getByLabel("Ask Jarvis").inputValue(),
        "Delegate /usage ",
      );
      await button("Agent controls").filter({ hasText: "Thorough" }).waitFor();
      await page.getByLabel("Ask Jarvis").fill("background");
      await button("Delegate to Codex").click();
      await button("Cancel delegated task").waitFor();
      await ask("first");
      await expectReply("Reply 1 · first");
      await button("Cancel delegated task").waitFor();
      await expectReply(/Reply 1 · background.*Task · Codex/s);
      await ask("Delegate permission");
      const delegated = page.getByRole("group", {
        name: "Task · Codex permission",
      });
      await delegated.waitFor();
      await page.screenshot({ path: "../.cache/task-permission.png" });
      await ask("permission");
      await page
        .getByRole("group", { name: "Claude Code permission" })
        .getByText("Cancel request")
        .click();
      await delegated.getByText("Allow once").click();
      await expectReply(/Reply allowed.*Task · Codex/s);
      await expectReply(/Reply cancelled.*Claude Code/s);
      await ask("Delegate wait");
      await page.getByText(/Waiting for interrupt/).waitFor();
      await button("Cancel delegated task").click();
      console.log(
        "Independent foreground, task replies, simultaneous permissions and cancellation passed",
      );
      await ask("next");
      await expectReply("Reply 3 · next");
      await ask("permission");
      await button("Allow once").click();
      await expectReply(/Reply allowed.*Claude Code/s);
      await ask("permission");
      await button("Cancel request").click();
      await page
        .locator(".turn.Jarvis")
        .filter({ hasText: /Reply cancelled.*Claude Code/s })
        .nth(1)
        .waitFor();
      await ask("wait");
      await page.getByText("Waiting for interrupt", { exact: true }).waitFor();
      await button("Interrupt").click();
      await ask("after interrupt");
      await expectReply("Reply 7 · after interrupt");
      const position = display(
        '$a=([Windows.Forms.Screen]::AllScreens | Where-Object {!$_.Primary}|Select-Object -First 1).WorkingArea;Write-Output ("{0},{1}" -f ($a.X+30),($a.Y+30))',
      );
      chrome = await chromium.launch({
        channel: "chrome",
        headless: false,
        args: [
          "--window-position=" + position,
          "--window-size=850,640",
          "--force-renderer-accessibility",
        ],
      });
      const sample = await chrome.newPage({ offline: true, viewport: null });
      await sample.setContent(
        '<title>Orchard source plan</title><main style="font:38px Segoe UI;padding:45px">Orchard planting plan<p>Apple trees: 14 rows</p><p>City <input aria-label="City"></p></main>',
      );
      const choose = async (title, buttonName) => {
        await button("Refresh sources").click();
        const picker = page.getByLabel("Resume source");
        await picker.selectOption(
          await picker
            .locator("option")
            .filter({ hasText: title })
            .getAttribute("value"),
        );
        await button(buttonName).click();
        await page.locator(".screen img").waitFor();
        await page.getByLabel("Local vision", { exact: true }).uncheck();
      };
      assert.equal(
        display(
          "[Windows.Forms.Screen]::FromHandle((Get-Process chrome | Where-Object MainWindowTitle -like 'Orchard source plan*'|Select-Object -First 1).MainWindowHandle).Primary",
        ),
        "False",
      );
      await choose("Orchard source plan", "Share window");
      await ask("source view");
      await expectReply("Reply 8 · source view");
      await page.screenshot({ path: "../.cache/task-foreground.png" });
      // A fill belongs to one exact capture. Let Chromium finish its opening
      // animation before proposing the action. Never replay a confirmed write.
      await delay(1800);
      assert.equal(await sample.getByLabel("City").inputValue(), "");
      await ask("Fill City with Stockholm");
      await button("Confirm").click();
      await page
        .locator(".Activity")
        .filter({ hasText: "Filled City" })
        .waitFor()
        .catch(async (error) => {
          console.error(
            "City fill",
            (await page.locator(".Activity").last().innerText()).slice(0, 200),
          );
          throw error;
        });
      assert.equal(await sample.getByLabel("City").inputValue(), "Stockholm");
      await button("Pause capture").click();
      await page.getByLabel("Resume source").waitFor();
      await ask("paused");
      await expectReply("Reply 9 · paused");
      sheet = spawn(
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
    $f.Text="Orchard destination worksheet"
    $f.StartPosition="Manual"
    $f.Location=New-Object Drawing.Point(($screen.WorkingArea.X+80),($screen.WorkingArea.Y+120))
    $f.Size=New-Object Drawing.Size(800,500)
    $l=New-Object Windows.Forms.Label
    $l.Font=New-Object Drawing.Font("Segoe UI",24)
    $l.Dock="Fill"
    $l.BackColor="White"
    $l.Text="Orchard order"+[Environment]::NewLine+[Environment]::NewLine+"Apple order: 42 trees"
    $f.Controls.Add($l)
    $f.add_Shown({if([Windows.Forms.Screen]::FromHandle($f.Handle).Primary){$f.Close()}})
    $f.Show()
    $f.Hide()
    $f.Show()
    [Windows.Forms.Application]::Run($f)`,
        ],
        { windowsHide: true },
      );
      await delay(1900);
      await choose("Orchard destination", "Resume watching");
      await ask("Delegate private task");
      await expectReply(/Reply 4 · private task.*Task · Codex/s);
      await ask("destination view");
      await expectReply("Reply 10 · destination view");
      await button("Pause capture").click();
      await ask("background");
      await button("Run in background").click();
      await ask("Show my notes");
      await expectReply("matching memory");
      await button("Cancel background task").waitFor();
      await expectReply("Reply 11 · background");
      await ask("wait");
      await button("Run in background").click();
      await button("Cancel background task").click();
      await ask("agent again");
      await expectReply("Reply 13 · agent again");
      await ask("failed lookup");
      await expectReply(/A tool call failed.*Reply 14/s);
      await page
        .locator(".turn.Jarvis small")
        .filter({ hasText: "Agent reported tool failed" })
        .waitFor({ state: "attached" });
      console.log(
        "Background reply, independent local recall, cancel and return passed",
      );
      const pickerDialog = page.locator(".thread-panel");
      const transfer = page.getByLabel(
        "Include recent chat with the next question",
      );
      const chooseSession = async (name) => {
        await button("Thread sessions").click();
        await pickerDialog
          .locator(".session-choice")
          .filter({ has: page.getByText(name, { exact: true }) })
          .click();
      };
      await button("Thread sessions").click();
      await button("New agent session").click();
      await page.getByLabel("New session agent").selectOption("codex");
      await transfer.check();
      await pickerDialog.locator("summary").click();
      await page.screenshot({ path: "../.cache/thread-picker.png" });
      await button("Switch session").click();
      await ask("take over");
      await expectReply(/Reply 1 · take over.*Codex.*Thread context/s);
      await ask("only once");
      await expectReply("Reply 2 · only once");
      await chooseSession("Claude Code");
      await transfer.check();
      await button("Switch session").click();
      await button("Agent controls").filter({ hasText: "Thorough" }).waitFor();
      await ask("return switch");
      await expectReply(
        /Reply 15 · return switch.*Claude Code.*Thread context/s,
      );
      await button("Thread sessions").click();
      await button("New agent session").click();
      await transfer.check();
      await button("Switch session").click();
      await button("Remove context").click();
      await ask("independent");
      await expectReply(/Reply 1 · independent.*Claude Code 2/s);
      await chooseSession("Codex");
      await button("Switch session").click();
      await ask("resume with no history");
      await expectReply(/Reply 3 · resume with no history.*Codex/s);
      await ask("Delegate one more task");
      await expectReply(/Reply 5 · one more task.*Task · Codex/s);
      await button("Thread sessions").click();
      await button("New agent session").click();
      await button("Browse saved sessions").click();
      const saved = page.getByLabel("Saved conversation");
      await saved.selectOption("past");
      assert.equal(await saved.locator("option").count(), 2);
      await page.screenshot({ path: "../.cache/thread-saved.png" });
      await button("Switch session").click();
      await button("Agent controls").filter({ hasText: "Thorough" }).waitFor();
      await ask("from archive");
      await expectReply(/Reply 41 · from archive.*Claude Code 3/s);
      assert.equal(await page.getByText("Archive replay").count(), 0);
      console.log(
        "Agent archive · project filtering, live session exclusion, restore, controls and silent replay passed",
      );
      await chooseSession("Local chat");
      await button("Switch session").click();
      await ask("Show my notes");
      await page
        .locator(".turn.Jarvis")
        .filter({ hasText: "matching memory" })
        .nth(1)
        .waitFor();
      await page.screenshot({ path: "../.cache/thread-live.png" });
      console.log(
        "One thread · per-session controls, selective handoff, same-agent sessions, returning delta and independent delegation passed",
      );
      await button("Stop").click();
      await page.getByLabel("Capture source").waitFor();
      await button("Settings and memory").click();
      await page.getByLabel("Conversation agent").selectOption("codex");
      await page.getByLabel("Computer use while sharing").selectOption("agent");
      await page.getByLabel("Screen questions").selectOption("auto");
      await button("Close settings").click();
      await button("Talk to Codex").click();
      await choose("Orchard destination", "Share window");
      await ask("text only");
      await expectReply("Reply 1 · text only");
      await ask("Open Notepad");
      await expectReply("Reply 2 · Open Notepad");
      await button("Stop").click();
      await page.getByLabel("Capture source").waitFor();
      await button("Settings and memory").click();
      await page.getByLabel("Conversation agent").selectOption("");
      await page.getByLabel("Task screen access").selectOption("text");
      await page.getByLabel(/Route Windows action requests/).check();
      await button("Close settings").click();
      await button("Start conversation").click();
      await ask("Remember that the herb garden is on terrace 19");
      await page.getByText("Added a note to Example.").waitFor();
      await button("Stop").click();
      await page.reload();
      await button("Start conversation").click();
      await ask("Show my notes");
      await expectReply("terrace 19");
      await choose("Orchard destination", "Share window");
      await ask("Open Notepad");
      await expectReply(/Reply 1 · Open Notepad.*Task · Codex.*screen text/s);
      await button("Pause capture").click();
      await page.getByLabel("Resume source").waitFor();
      await ask("Delegate paused");
      await expectReply(/Reply 2 · paused.*Task · Codex/s);
      const verifyRecall = async (q) => {
        const prior = page
          .locator(".turn.Jarvis")
          .filter({ has: page.locator("details.prior-evidence") });
        const entry = prior.nth(await prior.count());
        await ask(q);
        await entry.waitFor({ timeout: 50000 });
        const text = await entry.evaluate(said);
        console.log("Earlier order", text);
        assert.match(text, /\b42\b/);
        assert.match(await entry.locator("details").textContent(), /42 trees/i);
      };
      await verifyRecall("How many trees were in the earlier apple order?");
      await choose("Orchard source plan", "Resume watching");
      await verifyRecall(
        "How many trees were in the previous apple order in the worksheet?",
      );
      console.log(
        "Local paused and resumed cross-app OCR answers and sources passed",
      );
      console.log(
        "Local conversation with independently routed computer actions and paused tasks passed",
      );
      await button("Stop").click();
      console.log(
        "ACP fixture · real Chrome and WinForms views, actual UIA fill, pause/resume, agent switch, image and OCR fallback passed",
      );
      check();
      console.log(
        "Secondary display · project agent, streamed replies, follow-up, tool choices, interruption and stop passed",
      );
    } finally {
      if (sheet?.exitCode === null) sheet.kill();
      await chrome?.close();
    }
  },
  { FASTTALK_ADAPTER_PREFIX: dir },
);
