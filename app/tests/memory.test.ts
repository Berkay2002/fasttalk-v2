import test from "node:test";
import assert from "node:assert/strict";
import {
  changeProject,
  command,
  contextFor,
  emptyBook,
  parseBook,
  recall,
  retain,
  spokenCommand,
} from "../src/jarvis/memory.ts";
import { DesktopLedger, type Frame } from "../src/jarvis/desktopPolicy.ts";

test("the built-in profile needs neither an endpoint nor retained history", () => {
  const b = parseBook(null);
  assert.equal(b.provider.kind, "builtin");
  assert.equal(b.saveChats || b.saveActivity || b.assist || b.piper, false);
  assert.equal(b.banks.length, 0);
  assert.throws(() => parseBook('{"version":123}'));
  assert.deepEqual(parseBook(JSON.stringify(b)), b);
});
test("notes retain source and time and support corrections without cross-project recall", () => {
  let b = retain(emptyBook(), "note", "Release = Friday", "Typed note", 10);
  b = retain(b, "note", "Release is Monday", "Voice note", 20);
  assert.equal(recall(b, "release", 5, 30).length, 1);
  assert.equal(recall(b, "release", 5, 30)[0].source, "Voice note");
  assert.equal(recall(b, "release previously", 5, 30)[0].until, 20);
  b = changeProject(b, "Alpine");
  assert.equal(recall(b, "release").length, 0);
  assert.doesNotMatch(contextFor(b, "release").context, /Monday/);
  b = changeProject(b, "general");
  assert.equal(recall(b, "release")[0].text, "Release is Monday");
  assert.equal(retain(b, "note", "release is monday", "duplicate"), b);
  assert.equal(retain(b, "conversation", "My API key is abc", "app"), b);
});
test("unrelated memories stay out of context and activity cannot evict pinned facts", () => {
  let b = retain(emptyBook(), "note", "Release = Friday", "Typed note", 1);
  for (let i = 0; i < 100; i++)
    b = retain(b, "activity", "Page " + i, "app", i + 2);
  assert.equal(b.entries.length, 61);
  assert.equal(recall(b, "release")[0].kind, "note");
  assert.equal(recall(b, "unrelated").length, 0);
  assert.equal(recall(b, "page 98")[0].text, "Page 98");
});
test("wake mode ignores background speech and open input remains explicit", () => {
  assert.equal(spokenCommand("wake", "Jarvis, open Notepad"), "open Notepad");
  assert.equal(
    spokenCommand("wake", "Hey Fast Talk, what changed?"),
    "what changed?",
  );
  assert.equal(spokenCommand("wake", "I told Jarvis to stop"), "");
  assert.equal(spokenCommand("wake", "open calculator"), "");
  assert.equal(spokenCommand("push", "open calculator"), "open calculator");
});
test("only explicit supported requests become proposals", () => {
  assert.deepEqual(command("Open Calculator."), {
    kind: "open",
    app: "calculator",
  });
  assert.deepEqual(command("go to downloads"), {
    kind: "folder",
    folder: "downloads",
  });
  assert.deepEqual(command("Search files for invoice"), {
    kind: "search",
    query: "invoice",
  });
  assert.deepEqual(command("Fill City with Stockholm"), {
    kind: "fill",
    field: "City",
    value: "Stockholm",
  });
  for (const q of [
    "open cmd.exe",
    "Submit this form",
    "fill Password with hi",
    "yes",
    "open notepad && dir",
    "run a script",
  ])
    assert.equal(command(q), undefined);
});
const view = (text: string): Frame => ({
  target: { id: "a", app: "Editor", title: "Draft" },
  at: 1,
  seq: 1,
  image: "",
  lines: [{ text, rect: [0, 0, 1, 1] }],
});
test("intelligent help stays quiet on normal work and resolved or dismissed errors", () => {
  const l = new DesktopLedger();
  l.checkProblem(view("Writing the error handling section"), 10);
  assert(!l.nudge(60000));
  l.checkProblem(view("Error: something failed"), 61000);
  assert(!l.nudge(61500));
  l.checkProblem(view("Success"), 62000);
  assert(!l.nudge(100000));
  l.checkProblem(view("Error: something failed"), 101000);
  assert(l.nudge(106000)?.includes("again"));
  assert(!l.nudge(200000));
  l.checkProblem(view("City is required"), 201000);
  l.silence(201000);
  assert(!l.nudge(300000));
  l.checkProblem(view("State is required"), 301000);
  assert(l.nudge(330000)?.includes("required"));
});

test("a recent question never suppresses a requested build failure alert", () => {
  const ledger = new DesktopLedger();
  ledger.silence(500);
  const a = view("Building"),
    b = view("Build failed");
  b.at = 1000;
  assert(ledger.warning(a, b));
  assert(!ledger.warning(a, b));
});
