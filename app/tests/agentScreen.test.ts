import test from "node:test";
import assert from "node:assert/strict";
import { gradeValues } from "../lab/agent-grading.mjs";

test("reject incidental numbers, wrong final answers and conflicting colors", () => {
  for (const a of [
    "33 and 88. Therefore 88 and 88.",
    "33 and 88 then 88",
    "88, 33",
    "33",
    "3388",
    "",
  ])
    assert(!gradeValues(a, "quantity", [33, 88]).correct);
  assert(
    gradeValues(
      "Chrome 33, sheet 88. In order: 33 and 88.",
      "quantity",
      [33, 88],
    ).correct,
  );
  assert(!gradeValues("Either purple or red", "color", ["Red"]).correct);
  assert(!gradeValues("Monday then Friday", "appointment", ["Monday"]).correct);
  assert(gradeValues("Tuesday", "appointment", ["Tuesday"]).correct);
});

test("a reply can quote then restate each source before the final pair", () => {
  assert(
    gradeValues(
      "Chrome says 41: 41 posters. Sheet says 79: 79 posters. Answer 41, 79.",
      "quantity",
      [41, 79],
    ).correct,
  );
  assert(
    !gradeValues("Chrome 41, sheet 79. Answer 79 and 79.", "quantity", [41, 79])
      .correct,
  );
});
