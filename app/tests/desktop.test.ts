import test from "node:test";
import assert from "node:assert/strict";
import {
  DesktopLedger,
  checkWatch,
  findLabel,
  locateRequest,
  type Frame,
} from "../src/jarvis/desktopPolicy.ts";

function frame(text: string): Frame {
  return {
    seq: 1,
    at: 1,
    target: { app: "work.exe", id: "1-2", title: "work" },
    image: "",
    lines: [{ text, rect: [0, 0, 0.1, 0.1] }],
  };
}
test("alert only when an explicitly watched phrase becomes visible", () => {
  const a = frame("Building"),
    b = frame("Build complete!");
  assert(!checkWatch(null, b, "build complete"));
  assert(!checkWatch(b, b, "build complete"));
  assert(checkWatch(a, b, "build COMPLETE"));
  assert(!checkWatch(a, b, ""));
  assert(!checkWatch(a, b, "com"));
  assert(!checkWatch(a, b, "completed"));
});
test("match requested visible labels without interpreting other commands", () => {
  const lines = [
    ...frame("Account settings").lines,
    ...frame("Settings").lines,
  ];
  assert.equal(findLabel(lines, "settings"), 1);
  assert.equal(findLabel(lines, "delete"), -1);
  assert.equal(findLabel(frame("Räkna om").lines, "räkna om"), 0);
  assert.equal(locateRequest("Show me where Settings is."), "Settings");
  assert.equal(locateRequest("Highlight the Settings button."), "Settings");
  assert.equal(locateRequest("Send a message"), undefined);
  assert.equal(locateRequest("click delete"), undefined);
});

test("recall distinguishes prior windows and exact first sightings from provenance", () => {
  const ledger = new DesktopLedger();
  const a = frame("Project 8427");
  const b = frame("Total 8427");
  b.target.title = "Report";
  b.at = 2;
  ledger.observe(a);
  ledger.observe(b);
  assert.equal(ledger.recall("Where did 8427 come from?", b)?.source.at, 1);
  assert.equal(
    ledger.recall("Which window was I in before?", b)?.source.target.title,
    "work",
  );
  assert.match(
    ledger.recall("Where did 842 come from?", b)!.text,
    /don’t have/,
  );
  ledger.observe(frame("Verification code 73611"));
  assert.match(
    ledger.recall("Where did you see 73611?", b)!.text,
    /don’t have/,
  );
  assert.equal(ledger.recall("What is the report about?", b), undefined);
  assert.match(
    new DesktopLedger().recall("Where did 8427 come from?", b)!.text,
    /don’t have/,
  );
});

test("failure alerts need new evidence in the same window and respect cooldown", () => {
  const ledger = new DesktopLedger();
  const normal = frame("Build in progress");
  const failed = frame("Build failed.");
  const other = frame("Tests failed");
  other.target.id = "other";
  assert(!ledger.warning(null, failed));
  assert(!ledger.warning(normal, other));
  assert(!ledger.warning(normal, frame("How to fix build failed")));
  assert(!ledger.warning(normal, frame("0 tests failed")));
  assert(!ledger.warning(failed, failed));
  assert(ledger.warning(normal, failed));
  assert(!ledger.warning(normal, failed));
  failed.at += 61000;
  assert(ledger.warning(normal, failed));
});
