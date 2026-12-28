import test from "node:test";
import assert from "node:assert/strict";
import { marks, seen, share } from "../src/jarvis/marks.ts";
import { defaults, readPrefs, textOn } from "../src/prefs.ts";
import {
  combos,
  findCommand,
  keysOf,
  showKeys,
  usable,
} from "../src/shortcuts.ts";
import {
  asMarkdown,
  exchanges,
  nameFrom,
  searchChats,
  storable,
  titleOf,
  type Chat,
} from "../src/jarvis/chats.ts";
import type { Workspace } from "../src/jarvis/capabilities.ts";
import { Thread } from "../src/jarvis/thread.ts";
import {
  diff,
  duration,
  files,
  fold,
  noWork,
  summary,
  tally,
} from "../src/jarvis/work.ts";

test("a damaged look falls back to the default, value by value", () => {
  assert.deepEqual(readPrefs("{"), defaults);
  assert.deepEqual(readPrefs(null), defaults);
  const p = readPrefs(
    JSON.stringify({
      mode: "blue",
      size: 900,
      dark: { bg: "url(x)", ink: "#abcdef" },
      uiFont: "Arial;}{",
      keys: { a: 3, b: "Mod+K" },
    }),
  );
  assert.equal(p.mode, "system");
  assert.equal(p.size, 20);
  assert.equal(p.dark.bg, defaults.dark.bg);
  assert.equal(p.dark.ink, "#abcdef");
  assert.equal(p.uiFont, "Arial");
  assert.deepEqual(p.keys, { b: "Mod+K" });
  assert.equal(textOn("#fabd2f"), "#0d0d0d");
  assert.equal(textOn("#0969da"), "#ffffff");
});

const key = (key: string, code: string, mods = "") => ({
  key,
  code,
  ctrlKey: mods.includes("c"),
  metaKey: mods.includes("m"),
  altKey: mods.includes("a"),
  shiftKey: mods.includes("s"),
});
test("shortcuts work on other keyboard layouts", () => {
  assert(combos(key("k", "KeyK", "c"), "linux").includes("Mod+K"));
  assert(combos(key("k", "KeyK", "m"), "macos").includes("Mod+K"));
  // Option+B types ∫ on a Mac.
  assert(combos(key("∫", "KeyB", "ma"), "macos").includes("Mod+Alt+B"));
  // On a Swedish keyboard / is Shift+7, and it must not also mean Mod+7.
  const slash = combos(key("/", "Digit7", "cs"), "windows");
  assert(slash.includes("Mod+/") && !slash.includes("Mod+7"));
  assert(
    combos(key("{", "BracketLeft", "cs"), "linux").includes("Mod+Shift+["),
  );
  // Dvorak: the letter typed counts, not the place.
  assert(combos(key("k", "KeyV", "c"), "linux").includes("Mod+K"));
  // The Swedish - sits where / is on a US keyboard, and + where - is.
  const commands = ["Mod+/", "Mod+=", "Mod+-"].map((k) => ({
    id: k,
    title: "",
    group: "",
    keys: [k],
    run() {},
  }));
  const run = (e: ReturnType<typeof key>) => findCommand(commands, e, {})?.id;
  assert.equal(run(key("-", "Slash", "c")), "Mod+-");
  assert.equal(run(key("+", "Minus", "c")), "Mod+=");
  assert.equal(run(key("/", "Digit7", "cs")), "Mod+/");
  assert.equal(run(key("+", "Equal", "cs")), "Mod+=");
  assert.equal(showKeys("Mod+Shift+ArrowLeft", "macos"), "⇧⌘←");
  assert.equal(showKeys("Mod+Alt+B", "windows"), "Ctrl+Alt+B");
  assert(!usable("K") && !usable("Shift+K") && usable("F5"));
  const c = { id: "a", title: "", group: "", keys: ["Mod+K"], run() {} };
  assert.deepEqual(keysOf(c, { a: "" }), []);
  assert.deepEqual(keysOf(c, { a: "Mod+J" }), ["Mod+J"]);
});

const chat = (id: string, at: number, text: string, more = {}): Chat => ({
  id,
  project: "General",
  title: id,
  at,
  created: at,
  turns: [
    { id: "1", who: "You", text, at },
    { id: "2", who: "Activity", text: "Switched", at },
    { id: "3", who: "Jarvis", text: "Answer " + id, at, by: "claude" },
  ],
  ...more,
});
test("saved chats leave out secrets and never outgrow their room", () => {
  const all = [
    chat("old", 1, "x".repeat(3000)),
    chat("pinned", 0, "x".repeat(3000), { pinned: true }),
    chat("new", 9, "x".repeat(3000)),
    chat("secret", 10, "my password is hunter2"),
  ];
  // The question is dropped, and an answer without one is not kept either.
  assert.deepEqual(
    storable(all).map((c) => c.id),
    ["old", "pinned", "new"],
  );
  assert.deepEqual(
    storable(all, 7000).map((c) => c.id),
    ["pinned", "new"],
  );
  assert(!("evidence" in storable([chat("a", 1, "b")])[0].turns[0]));
  assert.deepEqual(exchanges(all[0].turns), [
    { question: "x".repeat(3000), answer: "Answer old", by: "claude" },
  ]);
  // An answer from the screen or notes has no "by", and stays out of later handoffs.
  const seen = chat("a", 1, "What is this?");
  delete seen.turns[2].by;
  assert.deepEqual(exchanges(storable([seen])[0].turns), []);
  assert.equal(storable([chat("a", 1, "b")])[0].turns[2].by, "claude");
  assert.equal(
    searchChats([chat("Release", 1, "bump the version")], "version")[0].snippet,
    "bump the version",
  );
  assert.equal(searchChats([chat("Release", 1, "bump")], "nothing").length, 0);
  assert(!asMarkdown(all[0]).includes("Switched"));
});

test("a chat never takes its name from a secret", () => {
  const long =
    "Please help me with this very long request today, " +
    "my password is hunter2";
  assert.equal(nameFrom(long), "Chat");
  assert.equal(nameFrom("Plan the release"), "Plan the release");
  const cut = chat("a", 1, "Something harmless", { title: titleOf(long) });
  cut.turns.unshift({ id: "0", who: "You", text: long, at: 0 });
  assert(!cut.title.includes("password"));
  assert.equal(storable([cut])[0].title, "Chat");
});
test("an agent gets back only what it said itself", () => {
  const workspace = {
    project: "General",
    agent: "claude",
    cwd: "/a",
  } as Workspace;
  const turns = [
    { question: "Local one", answer: "A", by: "local" },
    { question: "Mine", answer: "B", by: "claude" },
    { question: "Theirs", answer: "C", by: "codex" },
  ];
  const t = new Thread(workspace);
  assert.equal(t.restore(turns, "Earlier"), true);
  assert.deepEqual(t.active.pending, [
    { from: "Earlier", question: "Mine", answer: "B" },
  ]);
  const local = new Thread();
  assert.equal(local.restore(turns, "Earlier"), false);
  assert.deepEqual(local.active.pending, []);
});

test("agent updates fold into steps, a plan and file changes", () => {
  let w = noWork;
  const tool = (u: object) =>
    (w = fold(w, { sessionUpdate: "tool_call_update", toolCallId: "a", ...u }));
  tool({ title: "Edit a.txt", kind: "edit", status: "in_progress" });
  tool({
    content: [
      { type: "diff", path: "a.txt", oldText: "1\n2\n", newText: "1\n3\n" },
    ],
  });
  tool({ status: "completed" });
  assert.equal(w.steps.length, 1);
  assert.equal(w.steps[0].title, "Edit a.txt");
  assert.equal(w.steps[0].changes.length, 1);
  fold(w, { sessionUpdate: "tool_call", toolCallId: "b" });
  tool({
    toolCallId: "b",
    kind: "edit",
    status: "completed",
    content: [
      { type: "diff", path: "a.txt", oldText: "1\n3\n", newText: "4\n" },
    ],
  });
  tool({
    toolCallId: "c",
    kind: "edit",
    status: "failed",
    content: [{ type: "diff", path: "b.txt", newText: "no" }],
  });
  assert.deepEqual(files(w.steps), [
    { path: "a.txt", parts: [{ path: "a.txt", old: "1\n2\n", text: "4\n" }] },
  ]);
  assert.equal(summary(w.steps), "Edited 3 files");
  assert.equal(duration(400), "1s");
  assert.equal(duration(125000), "2m 5s");
});

test("what an agent says around a step does not run together", () => {
  const say = (text: string) => ({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
  });
  const w = [
    say("Checking "),
    say("the files."),
    { sessionUpdate: "tool_call", toolCallId: "a", title: "ls" },
    { sessionUpdate: "tool_call_update", toolCallId: "a", status: "completed" },
    { sessionUpdate: "tool_call", toolCallId: "b", title: "cat" },
    say("There are two."),
  ].reduce(fold, noWork);
  assert.equal(w.text, "Checking the files.\n\nThere are two.");
});
test("the diff is smallest and keeps both line numbers", () => {
  const lines = diff("a\nb\nc\nd\n", "a\nx\nc\nd\ne\n");
  assert.equal(
    lines.map((l) => l.sign + l.text).join(" "),
    " a -b +x  c  d +e",
  );
  assert.deepEqual(lines.at(-1), { sign: "+", text: "e", b: 5 });
  assert.deepEqual(lines[4], { sign: " ", text: "d", a: 4, b: 4 });
  assert.deepEqual(tally(diff("", "a\nb")), { added: 2, removed: 0 });
  assert.deepEqual(
    diff("same", "same").map((l) => l.sign),
    [" "],
  );
});
test("marks beside a chat follow your messages", () => {
  const turns = [
    { id: "a", who: "You", text: "Fix `it`" },
    { id: "b", who: "Jarvis", text: "On it" },
    { id: "c", who: "Jarvis", text: "**Done**, see [the file](x)" },
    { id: "d", who: "Activity", text: "Switched" },
    { id: "e", who: "You", text: "Thanks" },
  ];
  assert.deepEqual(marks(turns), [
    { id: "a", ask: "Fix it", answer: "Done, see the file" },
    { id: "e", ask: "Thanks", answer: "" },
  ]);
  assert.deepEqual(
    [share(3, 10, 20), share(0, 99, 9), share(98, 99, 9)],
    [3, 0, 8],
  );
  // The long second answer fills the view, so only its mark is lit.
  assert.deepEqual(seen([-900, -500, 1200], 0, 800), {
    from: 1,
    to: 1,
    now: 1,
  });
  // Just jumped to the second message: Next goes on from there.
  assert.equal(seen([-300, 24, 300], 0, 800).now, 1);
});
