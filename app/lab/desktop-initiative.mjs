import { control, refresh, source, stop } from "./controls.mjs";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Paired edits in two native applications. No checklist, keyword watches or goal command.
const scenarios = [
  ["Orchard layout", "Apple trees", "Planting distance", "meters", 4, 7],
  ["Booklet print order", "Booklet pages", "Paper weight", "gsm", 120, 180],
  [
    "Concert seating plan",
    "Balcony tickets",
    "Guest capacity",
    "seats",
    760,
    720,
  ],
];
const deadline = 20000;
function worksheet(name, object, label, unit, value) {
  // All strings come from the closed fixture list above.
  const child = spawn(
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
    $f.Text="FastTalk paired worksheet"
    $f.StartPosition="Manual"
    $f.Location=New-Object Drawing.Point(($screen.WorkingArea.X+80),($screen.WorkingArea.Y+120))
    $f.Size=New-Object Drawing.Size(800,500)
    $l=New-Object Windows.Forms.Label
    $l.Font=New-Object Drawing.Font("Segoe UI",24)
    $l.Dock="Fill"
    $l.BackColor="White"
    $l.Text="${name} worksheet"+[Environment]::NewLine+[Environment]::NewLine+"${object}: 14"+[Environment]::NewLine+[Environment]::NewLine+"${label}: ${value} ${unit}"
    $f.Controls.Add($l)
    $f.add_Shown({if([Windows.Forms.Screen]::FromHandle($f.Handle).Primary){$f.Close()}})
    $f.Show()
    $f.Hide()
    $f.Show()
    [Windows.Forms.Application]::Run($f)`,
    ],
    { windowsHide: true },
  );
  return child;
}

export async function desktopInitiative(page, sample, sourceId) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const rows = [];
  await stop(page);
  for (const [name, object, label, unit, old, changed] of scenarios) {
    for (const different of [false, true]) {
      const value = different ? changed : old;
      await sample.setContent(
        `<title>FastTalk-Window-Check</title><main style="font:30px Segoe UI;padding:42px"><h2>${name}</h2><p>${object}: 14</p><p>${label}: ${old} ${unit}</p></main>`,
      );
      await (await source(page, "Capture")).selectOption(sourceId);
      await button("Start watching").click();
      await page.locator(".screen img").waitFor();
      await page.getByLabel("Local vision", { exact: true }).check();
      await page.getByLabel("Offer help across apps").check();
      const messages = page.locator(".turn.Jarvis");
      const measuredTask = page
        .locator(".task-link")
        .filter({ hasText: "Likely task" });
      await measuredTask.waitFor({ timeout: 20000 }).catch(() => {});
      const inferred = (await measuredTask.count()) > 0;
      await delay(2600);
      const before = await messages.count();
      await control(page, "Pause watching");
      const child = worksheet(name, object, label, unit, value);
      try {
        const picker = await source(page, "Resume");
        const option = picker
          .locator("option")
          .filter({ hasText: "FastTalk paired worksheet" });
        for (let i = 0; i < 16 && !(await option.count()); i++) {
          assert.equal(child.exitCode, null);
          await delay(300);
          await refresh(page);
        }
        await picker.selectOption(await option.getAttribute("value"));
        await control(page, "Resume watching");
        await page.locator(".screen img").waitFor();
        const start = performance.now();
        let latency = null;
        await messages
          .nth(before)
          .waitFor({ timeout: deadline })
          .then(() => {
            latency = Math.round(performance.now() - start);
          })
          .catch(() => {});
        await delay(Math.max(0, deadline - (performance.now() - start)));
        const utterances = await messages.allTextContents();
        const first = utterances[before] ?? "";
        const hit =
          different &&
          latency !== null &&
          latency <= deadline &&
          first.toLowerCase().includes(label.toLowerCase()) &&
          first.includes(String(old)) &&
          first.includes(String(value));
        rows.push({
          name,
          old,
          value,
          different,
          inferred,
          hit,
          latency,
          utterances,
        });
        console.log("Trial", rows.at(-1));
        await stop(page);
      } finally {
        if (child.exitCode === null) child.kill();
      }
    }
  }
  const hits = rows.filter((r) => r.hit).length;
  const offers = rows.reduce((n, r) => n + r.utterances.length, 0);
  const score = {
    method:
      "Real Chrome and WinForms windows, scripted pairs, local vision, no declared goal or checklist. One expected comparison for each changed value, no offers for unchanged pairs. Timing from first destination preview to first displayed offer, excluding speech.",
    deadlineMs: deadline,
    sessions: rows.length,
    hits,
    offers,
    precision: offers ? hits / offers : null,
    recall: hits / rows.filter((r) => r.different).length,
    unnecessaryPerSession: (offers - hits) / rows.length,
    rows,
  };
  await writeFile(
    "../.cache/desktop-initiative.json",
    JSON.stringify(score, null, 2) + "\n",
  );
  console.log(
    "Desktop precision",
    score.precision,
    "recall",
    score.recall,
    "unnecessary",
    score.unnecessaryPerSession,
  );
}
