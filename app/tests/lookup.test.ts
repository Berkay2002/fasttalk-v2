import test from "node:test";
import assert from "node:assert/strict";
import {
  findFiles,
  mention,
  trigger,
  withSkills,
} from "../src/jarvis/lookup.ts";

const at = (text: string) => {
  const caret = text.indexOf("|");
  const t = trigger(text.replace("|", ""), caret);
  return t && [t.sign, t.query, t.from];
};
test("a sign opens its list where you type it", () => {
  assert.deepEqual(at("/re|"), ["/", "re", 0]);
  assert.deepEqual(at("look at @src/a|"), ["@", "src/a", 8]);
  assert.deepEqual(at("see (#12|"), ["#", "12", 5]);
  assert.deepEqual(at("fix #|"), ["#", "", 4]);
  // Any currency sign, since $ is hard to reach on many keyboards.
  for (const sign of "$€£¥")
    assert.deepEqual(at(`run ${sign}rel|`), ["$", "rel", 4]);
  assert.deepEqual(at("$|"), ["$", "", 0]);
});
test("paths, addresses, headings and money are only text", () => {
  for (const text of [
    "/home/me|",
    "do /review|",
    "me@example.com|",
    "a#b|",
    "it costs $5|",
    "€9.99|",
    "$10k|",
    "$20/month|",
    "$5-10|",
    "/review now|",
    "word|",
  ])
    assert.equal(at(text), undefined, text);
});
test("files are found by name first, with their folders", () => {
  const files = ["app/src/main.ts", "app/lab/ui.mjs", "main.md", "domain/x.ts"];
  assert.deepEqual(
    findFiles(files, "main").map((f) => [f.kind, f.path]),
    [
      ["file", "main.md"],
      ["file", "app/src/main.ts"],
      ["folder", "domain"],
      ["file", "domain/x.ts"],
    ],
  );
  assert.equal(findFiles(files, "").at(0)!.folder, "");
  assert.equal(findFiles(files, "", 2).length, 2);
  assert.equal(mention("a/b.ts"), "@a/b.ts ");
  assert.equal(mention("my file.md"), '@"my file.md" ');
});
test("each agent gets a skill the way it understands it", () => {
  const names = ["release", "ui-check"];
  const q = "First $ui-check, then €release the app";
  assert.deepEqual(withSkills("codex", q, names), {
    question: "First $ui-check, then $release the app",
  });
  assert.deepEqual(withSkills("claude", q, names), {
    question: "/release the app",
    lead: "First /ui-check, then /release the app",
  });
  assert.deepEqual(withSkills("claude", "$release", names), {
    question: "/release",
  });
  assert.deepEqual(withSkills("hermes", "$release now", names), {
    question: "the “release” skill now",
  });
  // Not a skill it has, so it is only text.
  const plain = { question: "What is $HOME and $5?" };
  assert.deepEqual(withSkills("claude", plain.question, names), plain);
});
