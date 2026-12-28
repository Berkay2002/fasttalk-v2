import test from "node:test";
import assert from "node:assert/strict";
import {
  capabilities,
  chooseWorkspace,
  chooseExecutor,
  delegatedRequest,
  screenInput,
  makerOf,
  modelLabel,
  named,
  tokens,
  shortName,
  withPicks,
} from "../src/jarvis/capabilities.ts";
import { emptyBook, retain } from "../src/jarvis/memory.ts";
import {
  Observations,
  extraKnowledge,
  sources,
  evidenceText,
} from "../src/jarvis/evidence.ts";
import type { Frame } from "../src/jarvis/desktopPolicy.ts";

function frame(app: string, at: number, text: string): Frame {
  return {
    at,
    seq: at,
    target: { app, title: app + " document", id: app },
    lines: [{ text, rect: [0, 0, 1, 1] }],
    image: "private-frame-" + at,
  };
}
test("switching engines retains each project's independent configuration", () => {
  const b = emptyBook();
  assert.equal(capabilities(b).conversation, "Local chat");
  b.workspaces = chooseWorkspace(b, "hermes", {
    cwd: "E:/demo",
    screen: "text",
  });
  b.banks.push({ project: b.project, id: "test" });
  assert.equal(capabilities(b).recall, "Notebook + Hindsight");
  b.workspaces = chooseWorkspace(b, "codex", { cwd: "E:/other" });
  assert.equal(capabilities(b).screenAgent, undefined);
  b.workspaces = chooseWorkspace(b, "");
  assert.equal(capabilities(b).workspace, undefined);
  b.workspaces = chooseWorkspace(b, "hermes");
  assert.equal(capabilities(b).screenAgent?.cwd, "E:/demo");
  assert.equal(capabilities(b).screen, "text");
  b.project = "different";
  assert.equal(capabilities(b).screenAgent, undefined);
  assert.equal(capabilities(b).recall, "Notebook");
});
test("screen evidence uses one current image plus recent attributable text, paused turns carry no observations", () => {
  const history = new Observations();
  history.observe(frame("Old", 10, "Oranges in storage"));
  history.observe(frame("Private", 1999997, "Password: never include this"));
  history.observe(frame("Browser", 1999999, "Rows to plant: 25"));
  const current = frame("Sheet", 2000000, "Trees per row: 15");
  history.observe(current);
  const turn = history.turn("How many trees?", current, "", "A hypothesis");
  assert.deepEqual(
    turn.evidence?.earlier.map((r) => r.app),
    ["Browser"],
  );
  assert.equal(turn.evidence?.jpeg, current.image);
  assert.equal(JSON.stringify(turn).includes("private-frame-1999999"), false);
  assert.deepEqual(history.turn("continue", null, "goal", "guess"), {
    question: "continue",
  });
  assert.throws(
    () =>
      history.turn(
        "ask",
        frame("Private", 2000001, "Password: secret"),
        "",
        "",
      ),
    /sensitive/,
  );
  assert.equal(screenInput(turn, { image: false, loadSession: true }), "text");
  assert.equal(screenInput(turn, { image: true, loadSession: false }), "image");
  assert.equal(
    screenInput({ question: "hi" }, { image: true, loadSession: true }),
    "chat",
  );
});

test("agent memory is native unless a project explicitly attaches relevant knowledge", async () => {
  let book = retain(emptyBook(), "note", "Orchard supply in Lund", "You asked");
  book = retain(
    { ...book, project: "Other" },
    "note",
    "Orchard supply in Oslo",
    "You asked",
  );
  book.project = "General";
  const seen: string[] = [];
  const read = async (bank: string, q: string) => {
    seen.push(bank + " " + q);
    return ["Password: secret", "Grove 13"];
  };
  for (const mode of [undefined, "native"] as const)
    assert.equal(await extraKnowledge(book, mode, "orchard", read), undefined);
  assert.deepEqual(await extraKnowledge(book, "notes", "orchard", read), {
    source: "Project notes",
    items: ["Orchard supply in Lund"],
  });
  await assert.rejects(
    extraKnowledge(book, "hindsight", "orchard", read),
    /bank/,
  );
  book.banks = [
    { project: "Other", id: "oslo" },
    { project: "General", id: "lund" },
  ];
  for (const q of ["/status", "Password: secret"])
    assert.equal(await extraKnowledge(book, "hindsight", q, read), undefined);
  assert.deepEqual(await extraKnowledge(book, "hindsight", "orchard", read), {
    source: "Hindsight",
    items: ["Grove 13"],
  });
  assert.deepEqual(seen, ["lund orchard"]);
});

test("task selection never changes conversation, attaches notes or inherits screen permission", () => {
  const b = emptyBook();
  b.workspaces = chooseWorkspace(b, "claude", {
    cwd: "E:/chat",
    screen: "auto",
    knowledge: "notes",
  });
  b.executors = chooseExecutor(b, "hermes");
  assert.equal(capabilities(b).executor?.cwd, "E:/chat");
  assert.equal(capabilities(b).executor?.screen, "provider");
  assert.equal(capabilities(b).executor?.knowledge, "native");
  b.executors = chooseExecutor(b, "hermes", {
    cwd: "E:/tools",
    screen: "text",
    actions: "agent",
  });
  b.workspaces = chooseWorkspace(b, "");
  assert.equal(capabilities(b).conversation, "Local chat");
  assert.equal(capabilities(b).taskName, "Hermes");
  b.executors = chooseExecutor(b, "codex");
  assert.equal(capabilities(b).executor?.actions, "desktop");
  b.executors = chooseExecutor(b, "hermes");
  assert.equal(capabilities(b).executor?.cwd, "E:/tools");
  assert.equal(capabilities(b).executor?.screen, "text");
  b.project = "Elsewhere";
  assert.equal(capabilities(b).executor, undefined);
});
test("only explicit delegation routes a free-form task", () => {
  assert.equal(
    delegatedRequest("Delegate: check this folder"),
    "check this folder",
  );
  assert.equal(
    delegatedRequest("Run in the background, explain the tests"),
    "explain the tests",
  );
  assert.equal(delegatedRequest("How should I delegate the work?"), undefined);
  assert.equal(delegatedRequest("What runs in the background?"), undefined);
});

test("paused local recall uses recent shared OCR only for references to earlier views", () => {
  const history = new Observations();
  history.observe(frame("Expired", 1, "apple order: 2"));
  history.observe(frame("Sheet", 2000000, "apple order: 42"));
  history.observe(frame("Secrets", 2000001, "Password: hidden"));
  assert.deepEqual(history.recall("What is 4+2?", 2000002, null), []);
  const readings = history.recall("Earlier apple order?", 2000002, null);
  assert.deepEqual(
    readings.map((r) => r.app),
    ["Sheet"],
  );
  assert.doesNotMatch(JSON.stringify(readings), /private-frame|hidden/);
  assert.deepEqual(history.recall("Earlier apple order?", 4000000, null), []);
});

test("local question can find a synonym after unrelated windows without asking for history", async () => {
  const log = new Observations();
  log.observe(frame("Browser", 100, "Vehicle mechanic on Friday"));
  log.observe(frame("Sheet", 150, "Posters: 42"));
  log.observe(frame("Private", 160, "Password: hidden"));
  const hits = await log.related(
    "When is my car repair?",
    180,
    null,
    async (query, items) => {
      assert.equal(query, "car repair");
      assert.doesNotMatch(items.join(" "), /hidden|private-frame/);
      return items.map((s) => (s.includes("mechanic") ? 0.65 : 0.03));
    },
  );
  assert.deepEqual(
    hits.map((r) => r.app),
    ["Browser"],
  );
  assert.match(hits[0].text, /Friday/);
  assert.equal(log.turn("car repair", null, "", "").evidence, undefined);
  assert.deepEqual(
    await log.related("car repair", 1900000, null, async () => {
      throw Error("expired");
    }),
    [],
  );
  assert.deepEqual(
    await log.related("unrelated", 190, null, async () => [1]),
    [],
  );
  assert.deepEqual(
    await log.related("unrelated", 190, null, async (_, rows) =>
      rows.map(() => NaN),
    ),
    [],
  );
  assert.equal(
    (
      await log.related("vehicle mechanic", 190, null, async () => {
        throw Error("offline");
      })
    )[0].app,
    "Browser",
  );
});
test("source display uses the exact agent evidence, retains the latest transition and excludes images", () => {
  const log = new Observations();
  for (let i = 0; i < 4; i++)
    log.observe(frame("Order" + i, 100 + i, "Project poster quantity " + i));
  log.observe(frame("Latest", 200, "Delivery driver"));
  const current = frame("Sheet", 201, "Quantity 47");
  const evidence = log.turn(
    "Project poster quantity?",
    current,
    "",
    "",
  ).evidence!;
  const rows = sources(evidence)!;
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.slice(-2).map((r) => r.app),
    ["Latest", "Sheet"],
  );
  assert.doesNotMatch(JSON.stringify(rows), /private-frame/);
  for (const r of rows) assert(evidenceText(evidence).includes(r.app));
  assert.equal(sources(undefined), undefined);
  assert.deepEqual(
    log.turn("history", current, "", "", 2000000).evidence?.earlier,
    [],
  );
});

test("a matching screen line keeps its value and excludes unrelated rows in agent context", () => {
  const log = new Observations();
  log.observe(
    frame("Browser", 100, "Print order\nPosters: 61\nMeeting on Friday"),
  );
  const evidence = log.turn(
    "How many posters were requested?",
    frame("Sheet", 110, "Posters: 81"),
    "",
    "",
  ).evidence!;
  for (const image of [true, false]) {
    const payload = evidenceText(evidence, image);
    assert.match(payload, /Posters: 61/);
    assert.match(payload, /Posters: 81/);
    assert.doesNotMatch(payload, /Meeting|private-frame/);
  }
});
test("a model shows its short name and effort, and keeps your pick", () => {
  const options = [
    {
      id: "model",
      name: "Model",
      category: "model",
      value: "default",
      choices: [
        {
          id: "default",
          name: "Default (recommended)",
          description: "Claude Opus 5.6 · Most capable",
        },
        { id: "sonnet", name: "Sonnet 5.6" },
      ],
    },
    {
      id: "effort",
      name: "Effort",
      category: "thought_level",
      value: "default",
      choices: [
        { id: "default", name: "Default" },
        { id: "high", name: "High" },
      ],
    },
  ];
  assert.deepEqual(modelLabel(options), {
    model: "Opus 5.6",
    effort: undefined,
  });
  const picked = { model: "sonnet", effort: "high", gone: "x" };
  assert.deepEqual(modelLabel(withPicks({ options, picked })), {
    model: "Sonnet 5.6",
    effort: "High",
  });
  // A model that is no longer offered falls back to the agent's own.
  assert.equal(
    modelLabel(withPicks({ options, picked: { model: "old" } })).model,
    "Opus 5.6",
  );
  assert.deepEqual(modelLabel([]), { model: undefined, effort: undefined });
  assert.deepEqual(["Claude Opus 5.6", "Xhigh", "6.3 Astra"].map(shortName), [
    "Opus 5.6",
    "Extra high",
    "6.3 Astra",
  ]);
});
test("models are named by what they are, not by their ids", () => {
  const list = [
    "Anthropic · claude-fable-5",
    "Anthropic · claude-opus-5-6",
    "Anthropic · claude-opus-4-5-20251101",
    "Anthropic · claude-haiku-4-5-20251001",
    "Anthropic · claude-3-5-sonnet-20241022",
    "OpenAI Codex · gpt-6.1",
    "Custom endpoint · Qwen3.5-9B-Q5_K_M.gguf",
    "Custom endpoint · /models/Gemma-4-12B-it-UD-IQ2_M.gguf",
  ].map((name) => ({ id: name, name }));
  assert.deepEqual(
    named(list, true).map((c) => [c.group, c.name, makerOf(c)]),
    [
      ["Anthropic", "Fable 5", "claude"],
      ["Anthropic", "Opus 5.6", "claude"],
      ["Anthropic", "Opus 4.5", "claude"],
      ["Anthropic", "Haiku 4.5", "claude"],
      ["Anthropic", "Sonnet 3.5", "claude"],
      ["OpenAI Codex", "gpt-6.1", "codex"],
      ["Custom endpoint", "Qwen3.5-9B", ""],
      ["Custom endpoint", "Gemma-4-12B-it-UD", undefined],
    ],
  );
  // Two builds of one model must stay apart.
  const twins = ["a-Q4_K_M.gguf", "a-Q8_0.gguf", "b.gguf"];
  assert.deepEqual(
    named(
      twins.map((name) => ({ id: name, name })),
      true,
    ).map((c) => c.name),
    ["a-Q4_K_M.gguf", "a-Q8_0.gguf", "b"],
  );
  // Only models carry their maker in front.
  assert.equal(
    named([{ id: "x", name: "Ask · always" }], false)[0].name,
    "Ask · always",
  );
});
test("token counts are short", () => {
  assert.deepEqual([950, 371_200, 999_600, 1_250_000].map(tokens), [
    "950",
    "371k",
    "1m",
    "1.3m",
  ]);
});
