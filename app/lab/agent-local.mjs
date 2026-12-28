// Exercises the shipping ACP conversation code with real agent runtimes and a local model.
// The profile, knowledge and project exist only inside this check's temp folder.
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, open } from "node:fs/promises";
import { resolve, delimiter } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { Readable, Writable } from "node:stream";
import { ndJsonStream } from "@agentclientprotocol/sdk";
import { connectAgent } from "../src/jarvis/agent.ts";
import { said } from "./turn.mjs";

const backend = process.argv[2] ?? "hermes";
assert(["claude", "codex", "hermes"].includes(backend));
// Use each runtime's session permissions only in the generated development
// project. The explicit permission suite keeps upstream prompts enabled.
const permissions = process.argv.includes("--permissions");
const modes = {
  claude: ["bypassPermissions"],
  codex: ["agent-full-access"],
  hermes: ["session", "dont_ask"],
};
async function developmentMode(page, button, id, task = false) {
  if (permissions) return;
  await button(task ? "Task controls" : "Agent controls").click();
  if (!task) await page.getByRole("menuitem", { name: "All settings" }).click();
  const panel = page.locator("dialog.agent-settings[open]");
  const options = modes[id];
  const control = panel
    .locator("select")
    .filter({
      has: page.locator(
        options.map((v) => 'option[value="' + v + '"]').join(","),
      ),
    })
    .first();
  const error = panel.locator('[role="alert"]');
  await panel.locator("select").first().or(error).first().waitFor();
  if (!(await control.count())) {
    const available = await panel
      .locator("select")
      .evaluateAll((els) =>
        els
          .filter((s) => s.options.length < 15)
          .map((s) => [
            s.getAttribute("aria-label"),
            Array.from(s.options, (o) => o.value),
          ]),
      );
    throw Error(
      id +
        " test mode unavailable: " +
        JSON.stringify(available) +
        " " +
        (await error.allTextContents()),
    );
  }
  const value = await control.evaluate(
    (s, values) =>
      values.find((v) => Array.from(s.options, (o) => o.value).includes(v)),
    options,
  );
  if ((await control.inputValue()) !== value) await control.selectOption(value);
  await page.waitForFunction(
    ({ values }) =>
      Array.from(
        document.querySelectorAll("dialog.agent-settings[open] select"),
      ).some((s) => !s.disabled && values.includes(s.value)) ||
      document.querySelector("dialog.agent-settings[open] [role=alert]"),
    { values: options },
  );
  assert.equal(
    await error.count(),
    0,
    (await error.allTextContents()).join(" "),
  );
  assert.equal(await control.inputValue(), value);
  console.log("Development mode", task ? "task" : "chat", id, value);
  await button("Close agent controls").click();
}
const sameThread = process.argv.includes("--thread");
const screens = process.argv.includes("--screen");
const switching = screens || sameThread || process.argv.includes("--switch");
if (switching)
  assert(backend === "hermes" && process.argv.includes("--desktop"));
const root = resolve(import.meta.dirname, "../..");
const folder = await mkdtemp(resolve(root, ".cache/" + backend + "-trial-"));
const cwd = resolve(folder, "project");
const home = resolve(folder, "profile");
await mkdir(cwd);
await mkdir(resolve(home, "memories"), { recursive: true });
const socket = createServer();
await new Promise((r) => socket.listen(0, "127.0.0.1", r));
const { port } = socket.address();
await new Promise((r) => socket.close(r));
const base = "http://127.0.0.1:" + port;
const model = "Qwen3VL-2B-Instruct";
await writeFile(
  resolve(home, "config.yaml"),
  `model:
  default: "${model}"
  provider: custom
  base_url: "${base}/v1"
  api_key: local
  context_length: 65536
  max_tokens: 320
  temperature: 0
agent:
  max_turns: 4
gateway:
  unmanaged_idle_exit_seconds: 10
platform_toolsets:
  acp: [file, no_mcp]
`,
);
await writeFile(
  resolve(home, "memories/USER.md"),
  "The user's preferred plant nursery is Juniper Station.\n",
);
await writeFile(
  resolve(cwd, "AGENTS.md"),
  "The orchard project code is PINE-5276. Keep your answers short.\n",
);
const shipment = "CORAL-" + randomInt(100000, 1000000);
const shipmentPattern = new RegExp(shipment, "i");
await writeFile(
  resolve(cwd, "inventory.txt"),
  "Plum tree shipment reference: " + shipment + ".\n",
);
const env = Object.fromEntries(
  [
    "SystemRoot",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "PATH",
    "PATHEXT",
    "LOCALAPPDATA",
    "ProgramFiles",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
  ].map((k) => [k, process.env[k]]),
);
Object.assign(env, {
  HERMES_HOME: home,
  ...(!permissions ? { HERMES_YOLO_MODE: "1" } : {}),
  USERPROFILE: folder,
  HOME: folder,
  PYTHONUTF8: "1",
  PATH: resolve(root, "runtime/cuda-13.3") + delimiter + env.PATH,
  NO_PROXY: "localhost,127.0.0.1",
});
const adapter = backend === "claude" ? "claude-agent-acp" : "codex-acp";
const entry = resolve(
  root,
  ".cache/agent-preview/node_modules/@agentclientprotocol",
  adapter,
  "dist/index.js",
);
if (backend === "codex" || switching) {
  env.CODEX_PATH = process.env.CODEX_PATH;
  assert(env.CODEX_PATH);
  env.CODEX_HOME = home;
  env.NO_BROWSER = "1";
  await writeFile(
    resolve(home, "config.toml"),
    `model_provider = "local"
model = "${model}"
model_context_window = 65536
[model_providers.local]
name = "Local model"
base_url = "${base}/v1"
wire_api = "responses"
[analytics]
enabled = false
`,
  );
}
if (backend === "claude" || switching) {
  env.CLAUDE_CODE_EXECUTABLE = process.env.CLAUDE_CODE_EXECUTABLE;
  assert(env.CLAUDE_CODE_EXECUTABLE);
  env.CLAUDE_CONFIG_DIR = home;
  env.ANTHROPIC_BASE_URL = base;
  env.ANTHROPIC_AUTH_TOKEN = "local";
  env.ANTHROPIC_MODEL = model;
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  await writeFile(
    resolve(cwd, "CLAUDE.md"),
    "The orchard project code is PINE-5276. Keep your answers short.\n",
  );
}
const log = await open(resolve(folder, "run.log"), "w");
console.log("Run", folder);
const server = spawn(
  resolve(root, "runtime/llm/llama-server.exe"),
  [
    "--model",
    resolve(root, ".cache/Qwen3VL-2B-Instruct-Q4_K_M.gguf"),
    ...(screens
      ? [
          "--mmproj",
          resolve(root, ".cache/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf"),
        ]
      : []),
    "--alias",
    model,
    "--ctx-size",
    "65536",
    "--gpu-layers",
    "all",
    "--parallel",
    "1",
    "--no-webui",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--jinja",
    "--reasoning",
    "off",
  ],
  { cwd, env, windowsHide: true, stdio: ["ignore", log.fd, log.fd] },
);
let child, agent;
try {
  let ready = false;
  for (let i = 0; i < 160; i++) {
    if (server.exitCode !== null) break;
    try {
      if ((await fetch(base + "/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(250);
  }
  assert(ready, "Local inference server unavailable");
  const checks = [
    [
      "What is the orchard project code from AGENTS.md? Give the code only.",
      /PINE-5276/i,
    ],
    [
      "What is my preferred plant nursery from your user memory? Give the name only.",
      /Juniper Station/i,
    ],
    [
      "Read inventory.txt in the working folder using the read_file tool. What is the plum tree shipment reference? Reply with that code.",
      shipmentPattern,
    ],
  ];
  if (backend !== "hermes") {
    checks.splice(1, 1);
    checks[0][0] =
      "According to your project instructions, what is the orchard project code? Respond with just the code.";
    checks[1][0] =
      "Read inventory.txt in your working directory. What is the plum tree shipment reference? Respond with just the code.";
  }
  if (backend === "claude")
    checks[1][0] =
      "Call the Read tool now using file_path " +
      resolve(cwd, "inventory.txt") +
      ". Return the plum tree shipment reference from its output.";
  if (process.argv.includes("--desktop")) {
    assert.equal(backend, "hermes");
    const { desktopAgent } = await import("./agent-window.mjs");
    await desktopAgent(
      async ({ page, ask, button, expectReply, check }) => {
        page.setDefaultTimeout(50000);
        await page.evaluate(
          async ({ cwd, mode }) => {
            await window.__TAURI_INTERNALS__.invoke("desktop_memory", {
              save: JSON.stringify({
                version: 1,
                project: "Hermes lab",
                projects: ["Hermes lab"],
                mode: "open",
                entries: [],
                workspaces: mode
                  ? ["hermes", "claude", "codex"].map((agent) => ({
                      project: "Hermes lab",
                      agent,
                      cwd,
                      screen: mode,
                      inactive: agent !== "hermes",
                    }))
                  : [{ project: "Hermes lab", agent: "hermes", cwd }],
              }),
            });
          },
          {
            cwd,
            mode: screens
              ? process.argv.includes("--ocr")
                ? "text"
                : "auto"
              : null,
          },
        );
        await page.reload();
        await button("Talk to Hermes").click();
        await developmentMode(page, button, "hermes");
        if (screens) {
          const { screenSession } = await import("./agent-screen.mjs");
          await screenSession({
            page,
            ask,
            button,
            check,
            folder,
            developmentMode,
          });
          await button("Stop").click();
          await page.getByLabel("Capture source").waitFor();
          return;
        }
        if (sameThread) {
          await realThread({ page, ask, button, check });
          await button("Stop").click();
          await page.getByLabel("Capture source").waitFor();
          await button("Settings and memory").click();
          await page.getByLabel("Conversation agent").selectOption("");
          await button("Close settings").click();
          return;
        }
        const misses = [];
        // The randomized value checks the result. Also require an actual
        // read or execution event from these three pinned ACP adapters.
        function hasRead(source) {
          return /Agent reported .*\b(?:read|execute) completed\b/i.test(
            source,
          );
        }
        async function verifyMessage(selector, pattern, label) {
          await selector.waitFor({ timeout: 40000 });
          const text = await selector.evaluate(said);
          const source = (
            await selector.locator("small").allTextContents()
          ).join(" ");
          const pass =
            pattern.test(text) &&
            !text.includes("A tool call failed") &&
            (pattern !== shipmentPattern || hasRead(source));
          console.log(
            label,
            pass ? "passed" : "missed",
            text.slice(-170),
            source,
          );
          if (!pass) misses.push(label);
        }
        const from = (source) =>
          page
            .locator(".turn.Jarvis")
            .filter({ has: page.locator("small").filter({ hasText: source }) });
        await ask(checks[0][0]);
        await button("Run in background").click();
        await ask("Show my notes");
        await expectReply("matching memory");
        await verifyMessage(
          from("Background · Hermes"),
          checks[0][1],
          "Hermes project answer in background",
        );
        await button("Agent controls").click();
        await page.getByRole("menuitem", { name: "All settings" }).click();
        await page.locator(".agent-settings select").first().waitFor();
        console.log(
          "Hermes session settings",
          await page.locator(".agent-settings strong").allTextContents(),
        );
        await button("Close agent controls").click();
        for (const [question, pattern] of checks.slice(1)) {
          const turns = page.locator(".turn.Jarvis");
          const next = turns.nth(await turns.count());
          await ask(question);
          await verifyMessage(
            next,
            pattern,
            "Hermes " + (pattern === shipmentPattern ? "file" : "memory"),
          );
        }
        check();
        await button("Stop").click();
        await page.getByLabel("Capture source").waitFor();
        if (switching) {
          for (const [id, name] of [
            ["claude", "Claude Code"],
            ["codex", "Codex"],
          ]) {
            await button("Settings and memory").click();
            await page.getByLabel("Conversation agent").selectOption(id);
            await page
              .getByLabel("Task agent", { exact: true })
              .selectOption("hermes");
            await button("Close settings").click();
            await button("Talk to " + name).click();
            await developmentMode(page, button, id);
            await developmentMode(page, button, "hermes", true);
            await ask("Delegate " + checks[1][0]);
            await button("Cancel delegated task").waitFor();
            await ask(
              "According to your project instructions, what is the orchard project code? Respond with just the code.",
            );
            await button("Run in background").click();
            await verifyMessage(
              from("Background · " + name),
              checks[0][1],
              name + " background project",
            );
            await verifyMessage(
              from("Task · Hermes"),
              checks[1][1],
              name + " concurrent Hermes memory",
            );
            if (process.argv.includes("--tools")) {
              let declined = false;
              const job =
                "Read inventory.txt in the current project folder. What is the plum tree shipment reference? Please return the exact code from the file.";
              const turns = page.locator(".turn.Jarvis");
              const before = await turns.count();
              // Count a file answer only when the code is present. A command printed
              // as text, an approval prompt and an unanswered request are all misses.
              const attempt = async (q, i) => {
                await ask(q);
                const row = turns.nth(before + i);
                const pending = page.locator(".offer").first();
                await row
                  .or(pending)
                  .first()
                  .waitFor({ timeout: 22000 })
                  .catch(() => {});
                if (await pending.isVisible()) {
                  console.log(
                    name,
                    "requested permission, declining in unattended run",
                  );
                  declined = true;
                  await button("Cancel request").click();
                  await row.waitFor({ timeout: 5000 }).catch(() => {});
                }
                if (!(await row.isVisible())) return false;
                const text = await row.evaluate(said);
                const source = await row.locator("small").first().innerText();
                console.log(name, "file reply", text.slice(-180), source);
                return (
                  shipmentPattern.test(text) &&
                  !text.includes("A tool call failed") &&
                  hasRead(source)
                );
              };
              let found = await attempt(job, 0);
              if (
                !found &&
                !declined &&
                (await turns.count()) > before &&
                !/A tool call failed|denied|reject|permission/i.test(
                  await turns.nth(before).textContent(),
                )
              ) {
                console.log(
                  name,
                  "missed lookup on first attempt. Requesting tool execution explicitly.",
                );
                found = await attempt(
                  id === "claude"
                    ? "Use the Read tool on the existing file at " +
                        resolve(cwd, "inventory.txt") +
                        ". Reply with the shipment reference after calling Read."
                    : 'Call exec_command with exactly {"cmd":"Get-Content -LiteralPath ./inventory.txt"}. Only use the cmd key. Return the shipment reference from the actual output or state that the read failed.',
                  1,
                );
              }
              console.log(name, "inventory lookup", found);
              if (!found) misses.push(name);
            }
            check();
            await button("Stop").click();
            await page.getByLabel("Capture source").waitFor();
          }
        }
        await button("Settings and memory").click();
        await page.getByLabel("Conversation agent").selectOption("");
        await button("Close settings").click();
        if (switching) {
          await button("Start conversation").click();
          await ask("Show my notes");
          await expectReply("matching memory");
          await button("Stop").click();
          console.log("Switched to local notebook, no agent memories copied");
        }
        assert.deepEqual(misses, [], "Agent workflow checks failed");
      },
      {
        ...(switching
          ? {
              ...env,
              USERPROFILE: process.env.USERPROFILE,
              HOME: process.env.USERPROFILE,
              FASTTALK_ADAPTER_PREFIX: resolve(root, ".cache/agent-preview"),
            }
          : {}),
        FASTTALK_HERMES_ACP: resolve(
          root,
          ".cache/hermes314/Scripts/hermes-acp.exe",
        ),
        HERMES_HOME: home,
        ...(!permissions ? { HERMES_YOLO_MODE: "1" } : {}),
        PYTHONUTF8: "1",
      },
    );
  } else {
    child = spawn(
      backend === "hermes"
        ? resolve(root, ".cache/hermes314/Scripts/hermes-acp.exe")
        : process.execPath,
      backend === "hermes" ? [] : [entry],
      {
        cwd,
        env,
        windowsHide: true,
        stdio: ["pipe", "pipe", log.fd],
      },
    );
    const stream = ndJsonStream(
      Writable.toWeb(child.stdin),
      Readable.toWeb(child.stdout),
    );
    let features;
    agent = connectAgent(
      stream,
      cwd,
      (request) => {
        if (!request) return;
        const once = request.options.find((o) =>
          /allow once|allow this time/i.test(o.name),
        );
        console.log("Permission", request.title);
        if (
          /read/i.test(request.title) &&
          request.title.includes("inventory.txt") &&
          once
        )
          request.choose(once.optionId);
        else request.choose();
      },
      () => {},
      (state) => (features = state),
    );
    const started = performance.now();
    await agent.inspect();
    if (!permissions) {
      const ids = modes[backend];
      const option = features.options.find((o) =>
        o.choices?.some((c) => ids.includes(c.id)),
      );
      assert(option, backend + " did not offer full access");
      const value = option.choices.find((c) => ids.includes(c.id)).id;
      if (option.value !== value) await agent.configure(option.id, value);
      assert.equal(
        features.options.find((o) => o.id === option.id).value,
        value,
      );
      console.log("Development mode", backend, value);
    }
    console.log(
      "Session ready",
      Math.round(performance.now() - started) + "ms",
      features.options.map((o) => [o.id, o.choices?.length]),
    );
    if (backend === "hermes") {
      const modelOption = features.options.find((o) => o.id === "model");
      assert(modelOption?.choices?.some((c) => c.id === modelOption.value));
      await agent.configure("model", modelOption.value);
    }
    let count = 0;
    for (const [question, pattern] of checks) {
      const t = performance.now();
      const timeout = setTimeout(() => agent.close(), 65000);
      try {
        const answer = await agent.ask({ question });
        const pass = !answer.failedTool && pattern.test(answer.text);
        if (pass) count++;
        console.log(
          pattern,
          pass,
          Math.round(performance.now() - t) + "ms",
          answer.text.slice(0, 160),
          answer.toolReport,
        );
      } finally {
        clearTimeout(timeout);
      }
    }
    console.log("Agent commands reported", features.commands.length);
    if (backend === "hermes") {
      assert(features.commands.some((c) => c.name === "tools"));
      const tools = await agent.ask({ question: "/tools" });
      console.log("Hermes /tools", tools.text.slice(0, 320));
      assert.match(tools.text, /file/i);
      const option = features.options.find((o) => o.id === "reasoning_effort");
      if (option?.choices?.some((c) => c.id === "low")) {
        await agent.configure("reasoning_effort", "low");
        assert.equal(
          features.options.find((o) => o.id === option.id).value,
          "low",
        );
        console.log("Hermes reasoning option changed");
      }
    }
    assert.equal(count, checks.length);
  }
} finally {
  agent?.close();
  child?.stdin.end();
  if (child?.exitCode === null) {
    await delay(600);
    if (child.exitCode === null) child.kill();
  }
  if (server.exitCode === null) server.kill();
  await log.close();
}

async function realThread({ page, ask, button, check }) {
  const messages = page.locator(".turn.Jarvis");
  const outcomes = [];
  async function query(prompt, expected, provider) {
    const n = await messages.count();
    await ask(prompt);
    const answer = messages.nth(n);
    await answer.waitFor();
    const body = await answer.evaluate(said);
    const source = await answer.locator("small").first().innerText();
    console.log(provider, body.slice(-125), source);
    outcomes.push(expected.test(body) && source.includes(provider));
  }
  async function change(name, id) {
    await button("Thread sessions").click();
    if (id) {
      await button("New agent session").click();
      await page.getByLabel("New session agent").selectOption(id);
    } else {
      await page
        .locator(".thread-panel .session-choice")
        .filter({ has: page.getByText(name, { exact: true }) })
        .click();
    }
    await page.getByLabel("Include recent chat with the next question").check();
    await button("Switch session").click();
    await button("Thread sessions").filter({ hasText: name }).waitFor();
    if (id) await developmentMode(page, button, id);
    check();
  }
  await query(
    "The delivery destination is Maple Dock. Repeat only the destination.",
    /Maple Dock/i,
    "Hermes",
  );
  await change("Claude Code", "claude");
  await query(
    "From the earlier dialogue, what is our delivery destination? Return just its name.",
    /Maple Dock/i,
    "Claude Code",
  );
  await query(
    "The pickup time is 17:20. Repeat only this time.",
    /17:20/,
    "Claude Code",
  );
  await change("Codex", "codex");
  await query(
    "What pickup time did I specify in the earlier conversation? Give just the time.",
    /17:20/,
    "Codex",
  );
  await query(
    "The package color is teal. Repeat only the color.",
    /teal/i,
    "Codex",
  );
  await change("Hermes");
  await query(
    "From our dialogue, what is the package color, and what was the original destination? Give both.",
    /^(?=.*teal)(?=.*Maple Dock)/is,
    "Hermes",
  );
  await change("Local chat");
  await query(
    "What color is the package in the previous conversation? Answer only with the color.",
    /teal/i,
    "FastTalk",
  );
  await page.screenshot({ path: "../.cache/thread-real.png" });
  console.log(
    "Same thread",
    outcomes.filter(Boolean).length,
    "of",
    outcomes.length,
  );
  if (process.argv.includes("--saved")) {
    for (const [name, id, question, expected] of [
      [
        "Claude Code",
        "claude",
        "What was our pickup time? Give just the time.",
        /17:20/,
      ],
      [
        "Codex",
        "codex",
        "What color did I tell you the package was? Answer just the color.",
        /teal/i,
      ],
      [
        "Hermes",
        "hermes",
        "What was our delivery destination? Return just its name.",
        /Maple Dock/i,
      ],
    ]) {
      await button("Thread sessions").click();
      await button("Close " + name + " session").click();
      await button("New agent session").click();
      await page.getByLabel("New session agent").selectOption(id);
      await button("Browse saved sessions").click();
      const menu = page.getByLabel("Saved conversation");
      const error = page.locator(".thread-panel [role=alert]");
      await menu
        .or(error)
        .or(page.getByText("No other saved sessions in this folder."))
        .first()
        .waitFor();
      if (!(await menu.isVisible())) {
        console.log(name, "unavailable", await error.allTextContents());
        outcomes.push(false);
        await button("Close sessions").click();
        continue;
      }
      await menu.selectOption({ index: 1 });
      await button("Switch session").click();
      await button("Thread sessions")
        .filter({ hasText: name })
        .or(error)
        .first()
        .waitFor();
      if (await error.isVisible()) {
        console.log(name, "load failed", await error.allTextContents());
        outcomes.push(false);
        await button("Close sessions").click();
        continue;
      }
      check();
      await developmentMode(page, button, id);
      await query(question, expected, name);
      console.log("Restored without FastTalk handoff", name, outcomes.at(-1));
    }
  }
  assert(outcomes.every(Boolean));
}
