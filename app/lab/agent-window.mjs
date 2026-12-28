import { source } from "./controls.mjs";
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const exe = resolve(
  process.env.FASTTALK_HARNESS_EXE ?? "../target/debug/fasttalk-app.exe",
);
assert(
  (await readFile(exe)).includes("com.fasttalk.harnesscheck"),
  "Build with the harnesscheck test identifier first",
);
export const display = (cmd) =>
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; " + cmd,
    ],
    { windowsHide: true, encoding: "utf8" },
  ).trim();
assert.equal(
  display("[Windows.Forms.Screen]::AllScreens.Count -gt 1"),
  "True",
  "Requires secondary display",
);

export async function desktopAgent(run, env = {}) {
  const dir = await mkdtemp(resolve("../.cache/agent-check-"));
  const probe = createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  const child = spawn(exe, ["--secondary"], {
    env: {
      ...(env.CODEX_HOME
        ? {
            APPDATA: process.env.APPDATA,
            SystemDrive: process.env.SystemDrive,
            ProgramData: process.env.ProgramData,
            USERNAME: process.env.USERNAME,
          }
        : process.env),
      ...env,
      WEBVIEW2_USER_DATA_FOLDER: resolve(dir, "profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
  });
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  let view, page;
  try {
    for (let i = 0; i < 80 && !view; i++) {
      await delay(150);
      assert.equal(child.exitCode, null);
      try {
        view = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
          timeout: 1000,
        });
      } catch {}
    }
    page = view.contexts()[0].pages()[0];
    page.setDefaultTimeout(7500);
    page.on("pageerror", (error) => console.error(error.message));
    const check = () =>
      assert.equal(
        display(
          `[Windows.Forms.Screen]::FromHandle((Get-Process -Id ${child.pid}).MainWindowHandle).Primary`,
        ),
        "False",
      );
    const button = (name) => page.getByRole("button", { name, exact: true });
    await source(page, "Capture");
    check();
    const ask = async (text) => {
      await page.getByLabel("Ask Jarvis").fill(text);
      await button("Send").click();
    };
    const expectReply = (text) =>
      page.locator(".turn.Jarvis").filter({ hasText: text }).waitFor();
    await run({ page, ask, expectReply, check, button, dir });
  } catch (e) {
    console.error(await page?.locator("[role=alert]").allTextContents());
    throw e;
  } finally {
    await view?.close();
    if (child.exitCode === null) child.kill();
  }
}
