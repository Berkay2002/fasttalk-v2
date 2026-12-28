import test from "node:test";
import assert from "node:assert/strict";
import { keys, osFrom } from "../src/platform.ts";

test("each webview is recognised as its system", () => {
  const webkit = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
  assert.equal(
    osFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " + webkit),
    "macos",
  );
  assert.equal(
    osFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/143.0"),
    "windows",
  );
  assert.equal(osFrom("Mozilla/5.0 (X11; Linux x86_64) " + webkit), "linux");
});

test("shortcuts are written the way each system writes them", () => {
  assert.equal(keys("Ctrl + Alt + Shift + X", "macos"), "⌃⌥⇧X");
  assert.equal(keys("Ctrl + Alt + Space", "linux"), "Ctrl+Alt+Space");
});
