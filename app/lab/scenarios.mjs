import { mistakes } from "../src/jarvis/graphs.ts";
export const profiles = [
  { id: "correct", kind: "correct", at: -1 },
  ...mistakes,
];

// Actor-side ground truth. No policy or ledger functions participate in labeling.
export function scenario(graph, profile, seed) {
  const { at, kind } = profile;
  const steps = graph.steps;
  let time = 0;
  const plan = [];
  function add(action, i, value, flag = false) {
    time += action === "idle" ? 45000 : 700 + ((seed * 293 + i * 181) % 1200);
    const target = steps[i]?.id ?? "";
    plan.push({
      at: time,
      action,
      target,
      value,
      window: flag ? [time, time + 650] : null,
    });
  }
  const order = steps.map((_, i) => i);
  if (kind === "swap") [order[at], order[at + 1]] = [at + 1, at];
  for (const i of order) {
    if (kind === "skip" && i === at) continue;
    if (kind === "idle" && i === at) add("idle", i, "", true);
    if (kind === "restart" && i === at) {
      add("restart", -1, "");
      for (let j = 0; j < i; j++) add("enter", j, steps[j].expected);
    }
    const wrong = kind === "wrong" && at === i;
    const catchAt = graph.id === "studio" && at === 5 ? 7 : at + 1;
    add(
      "enter",
      i,
      wrong ? String(90000 + seed) : steps[i].expected,
      wrong ||
        (kind === "skip" && i === catchAt) ||
        (kind === "swap" && i === at + 1),
    );
    if (kind === "overwrite" && at === i) add("enter", i, "X" + seed, true);
  }
  return plan;
}

export function questions(graph, plan) {
  const values = new Map();
  for (const event of plan) {
    if (event.action === "restart") values.clear();
    if (event.action === "enter") values.set(event.target, event.value);
  }
  const last = plan.at(-1),
    step = graph.steps.find((s) => s.id === last.target);
  const left = graph.steps.filter((s) => values.get(s.id) !== s.expected);
  const number = graph.steps[7];
  return [
    [
      "What did I just do?",
      "You entered " + last.value + " for " + step.label + ".",
    ],
    [
      "What is left?",
      left.length
        ? left.length + " field remains. Next is " + left[0].label + "."
        : "All " + graph.steps.length + " fields match the source.",
    ],
    [
      "Where did " + number.expected + " come from?",
      number.expected +
        " matches " +
        number.label +
        " on " +
        graph.document.toLowerCase() +
        " " +
        graph.ref +
        ".",
    ],
  ];
}
