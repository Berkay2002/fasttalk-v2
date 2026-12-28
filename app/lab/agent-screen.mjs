// Real FastTalk window capture and ACP adapters. No target values are put in
// the prompt, project, agent profile or native session before the first turn.
import { gradeValues } from "./agent-grading.mjs";
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { display } from "./agent-window.mjs";
import assert from "node:assert/strict";

export async function screenSession({
  page,
  ask,
  button,
  check,
  folder,
  developmentMode,
}) {
  const before = randomInt(26, 49),
    now = randomInt(62, 95);
  const color = ["Red", "Blue", "Green", "Purple"][randomInt(4)];
  const day = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"][
    randomInt(5)
  ];
  const ocr = process.argv.includes("--ocr");
  const position = display(
    '$a=([Windows.Forms.Screen]::AllScreens | Where-Object {!$_.Primary}|Select-Object -First 1).WorkingArea;Write-Output ("{0},{1}" -f ($a.X+30),($a.Y+30))',
  );
  const chrome = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: ["--window-position=" + position, "--window-size=850,640"],
  });
  let sheet;
  const results = [];
  async function share(title, action) {
    await button("Refresh sources").click();
    const picker = page.getByLabel("Resume source");
    await picker.selectOption(
      await picker
        .locator("option")
        .filter({ hasText: title })
        .getAttribute("value"),
    );
    await button(action).click();
    await page.locator(".screen img").waitFor();
    await page.getByLabel("Local vision", { exact: true }).uncheck();
    check();
  }
  async function query(name, question, kind, expected) {
    if (sheet.exitCode !== null)
      throw Error("Worksheet closed, exit " + sheet.exitCode);
    await page.locator(".screen img").waitFor({ timeout: 8000 });
    const messages = page.locator(".turn.Jarvis");
    const entry = messages.nth(await messages.count());
    const start = Date.now();
    await ask(question);
    const errors = page.locator('[role="alert"]:visible');
    await entry.or(errors).first().waitFor({ timeout: 65000 });
    if (!(await entry.isVisible())) {
      console.log(name, "failed", await errors.allTextContents());
      results.push({
        name,
        question,
        error: await errors.allTextContents(),
        ok: false,
      });
      return;
    }
    const answer = await entry.evaluate((el) => el.firstChild.textContent);
    const source = await entry.locator("small").first().innerText();
    const route = source.includes("image + text")
      ? "image"
      : source.includes("screen text")
        ? "text"
        : "unknown";
    const excerpts = await entry
      .locator("details.prior-evidence section")
      .allTextContents();
    const attributed =
      excerpts.some(
        (t) => t.includes("chrome.exe") && t.includes(before + " posters"),
      ) &&
      excerpts.some(
        (t) => t.includes("powershell.exe") && t.includes(now + " posters"),
      );
    const { correct, values } = gradeValues(answer, kind, expected);
    const ok =
      source.includes(name) &&
      source.includes("powershell.exe") &&
      route === (ocr ? "text" : "image") &&
      attributed &&
      !answer.includes("A tool call failed") &&
      correct;
    const result = {
      name,
      question,
      kind,
      expected,
      values,
      answer,
      source,
      route,
      attributed,
      ok,
      ms: Date.now() - start,
    };
    results.push(result);
    console.log(JSON.stringify(result));
    return route;
  }
  try {
    const sample = await chrome.newPage({ offline: true, viewport: null });
    await sample.setContent(
      '<title>Harbor print request</title><main style="font:40px Segoe UI;padding:42px">Harbor print request<p>Original quantity: ' +
        before +
        " posters</p><p>Vehicle mechanic on " +
        day +
        "</p></main>",
    );
    assert.equal(
      display(
        "[Windows.Forms.Screen]::FromHandle((Get-Process chrome | Where-Object MainWindowTitle -like 'Harbor print request*'|Select-Object -First 1).MainWindowHandle).Primary",
      ),
      "False",
    );
    await share("Harbor print request", "Share window");
    await button("Pause capture").click();
    await page.getByLabel("Resume source").waitFor();
    sheet = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-STA",
        "-Command",
        [
          "Add-Type -AssemblyName System.Windows.Forms",
          "$screen=[Windows.Forms.Screen]::AllScreens|Where-Object {!$_.Primary}|Select-Object -First 1",
          "if(!$screen){exit 1}",
          "$f=New-Object Windows.Forms.Form",
          '$f.Text="Harbor production worksheet"',
          '$f.StartPosition="Manual"',
          "$f.Location=New-Object Drawing.Point(($screen.WorkingArea.X+80),($screen.WorkingArea.Y+120))",
          "$f.Size=New-Object Drawing.Size(780,450)",
          '$f.BackColor="White"',
          "$l=New-Object Windows.Forms.Label",
          '$l.Font=New-Object Drawing.Font("Segoe UI",24)',
          "$l.AutoSize=$true",
          "$l.Location=New-Object Drawing.Point(35,35)",
          '$l.Text="Harbor production worksheet"+[Environment]::NewLine+"Current quantity: ' +
            now +
            ' posters"',
          "$f.Controls.Add($l)",
          "$block=New-Object Windows.Forms.Panel",
          "$block.Location=New-Object Drawing.Point(45,180)",
          "$block.Size=New-Object Drawing.Size(310,180)",
          "$block.BackColor=[Drawing.Color]::" + color,
          "$f.Controls.Add($block)",
          "$f.add_Shown({if([Windows.Forms.Screen]::FromHandle($f.Handle).Primary){$f.Close()}})",
          "$f.Show();$f.Hide();$f.Show()",
          "[Windows.Forms.Application]::Run($f)",
        ].join("\n"),
      ],
      { windowsHide: true },
    );
    await page.waitForTimeout(2000);
    assert.equal(sheet.exitCode, null);
    await share("Harbor production worksheet", "Resume watching");
    console.log({ before, now, color });
    for (const [name, id] of [
      ["Hermes"],
      ["Claude Code", "claude"],
      ["Codex", "codex"],
    ]) {
      if (id) {
        await button("Thread sessions").click();
        await button("New agent session").click();
        await page.getByLabel("New session agent").selectOption(id);
        await button("Switch session").click();
        await button("Thread sessions").filter({ hasText: name }).waitFor();
        await developmentMode(page, button, id);
      }
      const route = await query(
        name,
        "How many posters were requested in Chrome and how many are on the current worksheet? Give the two numbers in that order.",
        "quantity",
        [before, now],
      );
      if (route === "image") {
        await query(
          name,
          "What color is the solid rectangle beneath the text on the current worksheet? Reply with just the color.",
          "color",
          [color],
        );
      }
      check();
    }
    await page.locator(".turn.Jarvis details summary").last().click();
    await page.locator(".turn.Jarvis details").last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(folder, "screen.png") });
    console.log(
      "Notices",
      await page
        .locator(".Activity")
        .filter({ hasText: "metadata" })
        .allTextContents(),
    );
    await button("Pause capture").click();
    await page.getByLabel("Resume source").waitFor();
    await button("Thread sessions").click();
    await page
      .locator(".thread-panel .session-choice")
      .filter({ has: page.getByText("Local chat", { exact: true }) })
      .click();
    await button("Switch session").click();
    const messages = page.locator(".turn.Jarvis");
    const entry = messages.nth(await messages.count());
    const question = "When is my car repair?";
    const start = Date.now();
    await ask(question);
    await entry.waitFor();
    const answer = await entry.evaluate((el) => el.firstChild.textContent);
    const excerpts = await entry
      .locator("details.prior-evidence section")
      .allTextContents();
    const ok =
      gradeValues(answer, "appointment", [day]).correct &&
      excerpts.some(
        (t) =>
          t.includes("chrome.exe") && t.includes("Vehicle mechanic on " + day),
      );
    results.push({
      name: "Local chat",
      question,
      answer,
      excerpts,
      day,
      ok,
      ms: Date.now() - start,
    });
    console.log("Paused semantic recall", results.at(-1));
    check();
    assert(
      results.every((r) => r.ok),
      "A real desktop answer or route did not match",
    );
  } finally {
    if (sheet?.exitCode === null) sheet.kill();
    await chrome.close();
    await writeFile(
      resolve(folder, "screen.json"),
      JSON.stringify(
        { mode: ocr ? "text" : "image", before, now, color, day, results },
        null,
        2,
      ),
    );
  }
}
