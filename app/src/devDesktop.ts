// Stand-in for the desktop backend, for looking at the UI in a browser: ?mock=desktop
import { emit } from "@tauri-apps/api/event";
import { mockWindows } from "@tauri-apps/api/mocks";
import { emptyBook } from "./jarvis/memory.ts";
import type { Frame, Target } from "./jarvis/desktopPolicy.ts";

const windows: Target[] = [
  { id: "1", app: "Chrome", title: "Release 2.4 checklist · Notion" },
  {
    id: "2",
    app: "Code",
    title: "release.yml - fasttalk - Visual Studio Code",
  },
  { id: "3", app: "Terminal", title: "npm run build" },
];
// ?worst fills every name and answer with text that is hard to fit.
const worst = new URLSearchParams(location.search).has("worst");
const wide = "Donaudampfschifffahrtsgesellschaftskapitänsmütze";
if (worst)
  for (const w of windows) w.title = (wide + " – مرحبا 你好 👩🏽‍🚀 ").repeat(3);
const lines = [
  "Release 2.4 checklist",
  "Owner  Maja Lind",
  "1. Update the changelog",
  "2. Bump the version to 2.4.0",
  "3. Run the build on all three systems",
  "4. Tag and publish",
  "Status  Waiting for release review",
];
const book = {
  ...emptyBook(),
  project: "FastTalk",
  projects: ["General", "FastTalk", "Thesis"],
  entries: [
    ["note", "The release goes out on Friday.", "You asked"],
    ["note", "Maja reviews every release before it is tagged.", "You asked"],
    [
      "conversation",
      "What is left for 2.4? — The changelog and the version bump.",
      "FastTalk · Chrome",
    ],
  ].map(([kind, text, source], i) => ({
    id: String(i),
    project: "FastTalk",
    kind,
    text,
    source,
    at: Date.now() - (i + 1) * 5400000,
  })),
  workspaces: [
    {
      project: "FastTalk",
      agent: new URLSearchParams(location.search).get("agent") ?? "",
      cwd: "/home/maja/fasttalk",
    },
  ].filter((w) => w.agent),
  chats: [
    ["Why did the Linux build fail?", 40, "FastTalk", true],
    ["Write the 2.4 changelog", 130, "FastTalk"],
    ["Compare Parakeet and Whisper", 1600, "FastTalk"],
    ["Outline for chapter three", 300, "Thesis"],
    ["Dinner ideas for Friday", 2900, "General"],
  ].map(([title, minutes, project, pinned], i) => {
    const at = Date.now() - Number(minutes) * 60000;
    return {
      id: "chat" + i,
      title,
      project,
      pinned,
      at,
      created: at - 60000 * i,
      unread: i === 1,
      turns: [
        { id: i + "a", who: "You", text: title, at },
        {
          id: i + "b",
          who: "Jarvis",
          text: "Here is what I found about “" + title + "”.",
          at,
          source: "Local chat",
        },
      ],
    };
  }),
  checklists: [
    {
      id: "release",
      project: "FastTalk",
      name: "Release",
      steps: [
        "Update the changelog",
        "Bump the version",
        "Tag and publish",
      ].map((label) => ({ label, phrase: label + " done" })),
    },
  ],
};

function picture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 760;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 1200, 760);
  c.fillStyle = "#ececef";
  c.fillRect(0, 0, 1200, 56);
  lines.forEach((text, i) => {
    c.fillStyle = i ? "#33363d" : "#111";
    c.font = i ? "26px sans-serif" : "bold 42px sans-serif";
    c.fillText(text, 120, 160 + i * 74);
  });
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}
if (worst) {
  book.projects.push(wide);
  book.project = wide;
  for (const row of [...book.entries, ...book.workspaces, ...book.checklists])
    row.project = wide;
  for (const e of book.entries) e.text = wide.repeat(6);
  for (const s of book.checklists[0].steps)
    s.label = wide.slice(0, 40) + " " + s.label;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let memory: string | null = null;
let key = "";
let seq = 0;
let timer = 0;
async function watch(target: Target, follow: boolean) {
  // Following waits until you switch to another app.
  const started = key;
  await wait(follow ? 1500 : 200);
  if (key !== started) return;
  void emit("desktop-status", [key, "Watching"]);
  const image = picture();
  const show = () => {
    const frame: Frame = {
      seq: ++seq,
      at: Date.now(),
      target,
      image,
      lines: lines.map((text, i) => ({
        text,
        rect: [0.1, 0.165 + i * 0.0974, 0.012 * text.length, 0.05],
      })),
    };
    void emit("desktop-frame", [key, frame]);
  };
  show();
  timer = window.setInterval(show, 4000);
}

// A longer job: a plan, commands, file changes, and an answer that streams in.
async function writeScript(
  update: (u: unknown) => void,
  finish: (text: string) => void,
) {
  const mine = turn;
  const plan = ["Read the build file", "Write the script", "Run the tests"];
  const at = (now: number) =>
    update({
      sessionUpdate: "plan",
      entries: plan.map((content, i) => ({
        content,
        priority: "medium",
        status: i < now ? "completed" : i === now ? "in_progress" : "pending",
      })),
    });
  const step = (id: string, title: string, kind: string, more = {}) =>
    update({
      sessionUpdate: "tool_call",
      toolCallId: id + mine,
      title,
      kind,
      status: "completed",
      ...more,
    });
  at(0);
  await wait(400);
  step("r", "Read package.json", "read");
  at(1);
  await wait(400);
  const old = Array.from({ length: 30 }, (_, i) => "  line " + i + ",");
  const now = old.with(12, '  "release": "node scripts/release.mjs",');
  now.splice(20, 2);
  step("a", "Edit package.json", "edit", {
    content: [
      {
        type: "diff",
        path: "/home/maja/fasttalk/package.json",
        oldText: old.join("\n"),
        newText: now.join("\n"),
      },
    ],
  });
  step("b", "Write scripts/release.mjs", "edit", {
    content: [
      {
        type: "diff",
        path: "/home/maja/fasttalk/scripts/release.mjs",
        newText:
          'import { execSync } from "node:child_process";\n\nconst version = process.argv[2];\nif (!version) throw Error("Which version?");\nexecSync("git tag v" + version);\nexecSync("git push --tags");\n',
      },
    ],
  });
  at(2);
  await wait(300);
  update({
    sessionUpdate: "tool_call",
    toolCallId: "c" + mine,
    title: "npm test",
    kind: "execute",
    status: "in_progress",
  });
  await wait(1200);
  if (turn !== mine) return;
  update({
    sessionUpdate: "tool_call_update",
    toolCallId: "c" + mine,
    status: "completed",
    content: [
      { type: "content", content: { type: "text", text: "92 tests passed" } },
    ],
  });
  at(3);
  for (const part of ["`npm run release 2.4.0` ", "now tags the version "]) {
    update({
      sessionUpdate: "agent_message_chunk",
      content: { type: "text", text: part },
    });
    await wait(300);
    if (turn !== mine) return;
  }
  finish(
    'and pushes the tag.\n\n| Step | Command |\n|---|---|\n| Tag | `git tag` |\n| Publish | `git push --tags` |\n\n```js\nconst version = process.argv[2]; // 2.4.0\nif (!version) throw Error("Which version?");\n```',
  );
}

// The smallest agent that speaks the Agent Client Protocol.
const agents = new Map<string, (message: Record<string, unknown>) => void>();
let turn: number | null = null;
const chosen: Record<string, string> = { model: "opus", effort: "high" };
let asHermes = false;
// Hermes names its models by provider and id, as many as you have keys for.
const hermes = [
  ..."fable-5-2 opus-5-6 opus-5 opus-4-8 opus-4-7 sonnet-5-6 opus-4-6 sonnet-4-6 opus-4-5-20251101 sonnet-4-5-20250929 haiku-4-5-20251001"
    .split(" ")
    .map((id) => "Anthropic · claude-" + id),
  "OpenAI Codex · gpt-6.1",
  "OpenAI Codex · gpt-6.1-codex",
  "Custom endpoint · Qwen3.5-9B-Q5_K_M.gguf",
].map((name) => ({ value: name, name }));
function agentReply(id: string, data: string) {
  const send = agents.get(id);
  if (!send) return;
  const options = [
    {
      type: "select",
      id: "model",
      name: "Model",
      category: "model",
      currentValue:
        asHermes && !hermes.some((m) => m.value === chosen.model)
          ? hermes.at(-1)!.value
          : chosen.model,
      options: asHermes
        ? hermes
        : [
            {
              value: "default",
              name: "Default (recommended)",
              description: "Claude Opus 5.6 · For everyday tasks",
            },
            { value: "opus", name: "Claude Opus 5.6" },
            { value: "fable", name: "Claude Fable 5.2" },
            { value: "sonnet", name: "Claude Sonnet 5.6" },
            { value: "haiku", name: "Claude Haiku 5.5" },
          ],
    },
    {
      type: "select",
      id: "effort",
      name: "Effort",
      category: "thought_level",
      currentValue: chosen.effort,
      options: [
        { value: "low", name: "Low" },
        { value: "medium", name: "Medium" },
        { value: "high", name: "High" },
        { value: "xhigh", name: "Xhigh" },
        { value: "max", name: "Max" },
      ],
    },
    {
      type: "select",
      id: "mode",
      name: "Permissions",
      category: "mode",
      currentValue: "ask",
      description: "When the agent asks before it changes something",
      options: [
        { value: "ask", name: "Ask first" },
        { value: "auto", name: "Allow edits" },
      ],
    },
  ];
  for (const line of data.split("\n").filter(Boolean)) {
    const m = JSON.parse(line);
    const done = (result: unknown) =>
      send({ jsonrpc: "2.0", id: m.id, result });
    const update = (u: unknown) =>
      send({
        jsonrpc: "2.0",
        method: "session/update",
        params: { sessionId: "s", update: u },
      });
    const finish = (text: string) => {
      update({
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text },
      });
      send({ jsonrpc: "2.0", id: turn, result: { stopReason: "end_turn" } });
      turn = null;
    };
    if (m.method === "initialize")
      done({
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true, embeddedContext: true },
          sessionCapabilities: { list: {} },
        },
      });
    else if (m.method === "session/new" || m.method === "session/load") {
      done({ sessionId: "s", configOptions: options });
      setTimeout(() =>
        update({
          sessionUpdate: "available_commands_update",
          availableCommands: [
            { name: "review", description: "Review the open changes" },
            { name: "usage", description: "Show how much of the plan is used" },
          ],
        }),
      );
    } else if (m.method === "session/list")
      done({
        sessions: [
          "Fix the failing Linux build",
          "Write the 2.4 changelog",
        ].map((title, i) => ({
          sessionId: "old" + i,
          title,
          cwd: "/home/maja/fasttalk",
          updatedAt: new Date(Date.now() - i * 9e7).toISOString(),
        })),
      });
    else if (m.method === "session/set_config_option") {
      chosen[m.params.configId] = m.params.value;
      done({
        configOptions: options.map((o) => ({
          ...o,
          currentValue: chosen[o.id] ?? o.currentValue,
        })),
      });
    } else if (m.method === "session/cancel" && turn !== null) {
      send({ jsonrpc: "2.0", id: turn, result: { stopReason: "cancelled" } });
      turn = null;
    } else if (m.method === "session/prompt") {
      turn = m.id;
      update({
        sessionUpdate: "tool_call",
        toolCallId: "t" + m.id,
        title: "Read CHANGELOG.md",
        kind: "read",
        status: "completed",
        content: [
          {
            type: "content",
            content: { type: "text", text: "# Changelog\n\n## 2.3" },
          },
        ],
      });
      update({ sessionUpdate: "usage_update", used: 68000, size: 200000 });
      if (/release script/i.test(JSON.stringify(m.params.prompt.at(-1)))) {
        void writeScript(update, finish);
        continue;
      }
      if (/changelog/i.test(JSON.stringify(m.params.prompt.at(-1))))
        send({
          jsonrpc: "2.0",
          id: "p",
          method: "session/request_permission",
          params: {
            sessionId: "s",
            toolCall: {
              toolCallId: "t2",
              title: "Edit CHANGELOG.md",
              locations: [{ path: "/home/maja/fasttalk/CHANGELOG.md" }],
            },
            options: [
              { optionId: "yes", name: "Allow", kind: "allow_once" },
              {
                optionId: "always",
                name: "Always allow",
                kind: "allow_always",
              },
              { optionId: "no", name: "Reject", kind: "reject_once" },
            ],
          },
        });
      else
        setTimeout(
          () =>
            finish(
              "Two steps are left before **2.4** can go out:\n\n1. Bump the version in `package.json`.\n2. Tag the commit and publish.\n\n```sh\ngit tag v2.4.0\ngit push --tags\n```",
            ),
          1500,
        );
    } else if (m.id === "p") finish("The changelog has an entry for 2.4 now.");
  }
}

export async function desktopCommand(
  command: string,
  args: Record<string, unknown> = {},
) {
  switch (command) {
    case "desktop_support":
      return {
        os: "linux",
        features: [
          ["capture", true, "PipeWire screen sharing"],
          ["group", true, "Follows the windows you pick"],
          ["text", true, "Tesseract 5"],
          ["vision", true, "Runs on this computer"],
          ["voice", true, "Parakeet and Kokoro"],
          [
            "actions",
            false,
            "Clicking and typing need X11. This session runs on Wayland.",
          ],
          ["shortcut", true, "Ctrl + Alt + Shift + X"],
          ["autostart", true, "Starts when you sign in"],
          ["secrets", true, "Secret Service"],
        ].map(([id, available, detail]) => ({ id, available, detail })),
      };
    case "desktop_memory":
      if (args.save === null) return memory ?? JSON.stringify(book);
      memory = String(args.save);
      return null;
    case "desktop_windows":
      return windows;
    case "desktop_start":
      clearInterval(timer);
      key = String(args.key);
      if (!args.memoryOnly)
        void watch(
          windows.find((w) => [args.target].flat().includes(w.id)) ??
            windows[0],
          args.target === null,
        );
      return true;
    case "desktop_stop":
      clearInterval(timer);
      key = "";
      return null;
    case "desktop_ask":
      if (args.activity)
        return {
          text: '{"task":"Prepare release 2.4","evidence":"Waiting for release review","continues":false,"goal":"Ship version 2.4","blocker":""}',
        };
      await wait(1200);
      return {
        provider: "FastTalk",
        text: worst
          ? wide.repeat(8) +
            "\n\n| a | b |\n|---|---|\n\n```\n" +
            "x".repeat(400) +
            "\n```"
          : args.seq
            ? "The release checklist for 2.4. The changelog comes first, then the version bump, and the page is waiting for a release review."
            : "The release goes out on Friday, and Maja reviews it before you tag.",
      };
    case "desktop_similarity":
      return (args.items as unknown[]).map(() => 0.5);
    case "desktop_recall":
      return [];
    case "desktop_action":
      return "Done.";
    case "desktop_startup":
      return args.enable ?? false;
    case "desktop_folder":
      return "/home/maja/FastTalk/" + args.project;
    case "desktop_files":
      return "AGENTS.md README.md app/package.json app/index.html app/src/App.tsx app/src/main.tsx app/src/theme.css app/src/jarvis/Composer.tsx app/src/jarvis/Desktop.tsx app/src/jarvis/lookup.ts app/src/assets/logo.svg app/tests/capabilities.test.ts docs/agents.md docs/design.md docs/desktop.png"
        .split(" ")
        .concat("docs/release notes.md");
    case "desktop_pull_requests":
      return [
        [31, "Tag and publish from one button", "OPEN", true],
        [30, "Show the release checklist in the side panel", "OPEN", false],
        [28, "Keep chats when the app restarts", "MERGED", false],
        [
          27,
          "Read window text on Wayland through the accessibility tree",
          "MERGED",
          false,
        ],
        [24, "Bundle a second speech model", "CLOSED", false],
      ].map(([number, title, state, isDraft]) => ({
        number,
        title,
        state,
        isDraft,
      }));
    case "desktop_skills":
      return [
        [
          "release",
          "Tag a version, build the installers and write the notes",
          "Project",
        ],
        [
          "ui-check",
          "Run the interface in every theme and look at the pictures",
          "Project",
        ],
        [
          "animate",
          "Build an animation from scratch, making the decisions in the order that decides whether it feels right",
          "Personal",
        ],
        ["code-review", "Look for bugs in the current changes", "Personal"],
        ["skill-creator", "Make a new skill or improve one you have", "System"],
      ].map(([name, description, scope]) => ({ name, description, scope }));
    case "desktop_agent_discover":
      if (args.agent === "hermes" && !location.search.includes("hermes"))
        throw "Hermes is not installed on this computer.";
      return null;
    case "desktop_agent_open": {
      asHermes = args.agent === "hermes";
      if (asHermes && !location.search.includes("hermes"))
        throw "Hermes is not installed on this computer.";
      const output = args.output as { onmessage: (bytes: ArrayBuffer) => void };
      agents.set(String(args.id), (message) =>
        output.onmessage(
          new TextEncoder().encode(JSON.stringify(message) + "\n")
            .buffer as ArrayBuffer,
        ),
      );
      return null;
    }
    case "desktop_agent_write":
      agentReply(String(args.id), String(args.data));
      return null;
    default:
      // Window, focus, push-to-talk and the like have nothing to show in a browser.
      if (/^(desktop_|plugin:window\|)/.test(command)) return null;
      throw Error(`Unhandled FastTalk preview command: ${command}`);
  }
}

export function installDesktop() {
  (window as unknown as { isTauri: boolean }).isTauri = true;
  mockWindows("main");
}
