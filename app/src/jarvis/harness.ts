import { command, sensitive } from "./memory.ts";
import { locateRequest } from "./desktopPolicy.ts";

type Turn = { who: string; text: string };
export function intent(q: string) {
  const goal = q.match(
    /^(?:my goal is(?: to)?|set (?:my |the )?goal to|i(?:'m| am) trying to)\s+(.+?)\s*[.!]?$/i,
  )?.[1];
  if (goal)
    return sensitive(goal) || goal.length > 200
      ? { kind: "invalid" as const }
      : { kind: "goal" as const, goal };
  if (/^(?:clear|forget|remove) (?:my |the )?goal[.!]?$/i.test(q))
    return { kind: "clear" as const };
  if (
    /^(?:what(?:'s| is) my goal|what am i trying to (?:do|accomplish))[.?!]?$/i.test(
      q,
    )
  )
    return { kind: "recap" as const };
  if (
    command(q) ||
    locateRequest(q) ||
    /^(?:watch for|tell me when you see|alert me when you see|focus this window|what(?:'s| is) on my screen|what do you see on my screen)\b/i.test(
      q,
    )
  )
    return { kind: "desktop" as const };
  return { kind: "talk" as const };
}
export function sessionContext(
  goal: string,
  observations: string,
  history: Turn[],
  memory: string,
) {
  const chat = history
    .filter((t) => !sensitive(t.text) && t.who !== "Activity")
    .slice(-10)
    .map((t) => t.who + ": " + t.text.slice(0, 320))
    .join("\n");
  const context = [
    goal && "User's stated goal (takes precedence over guesses): " + goal,
    observations &&
      "Earlier observations, possibly outdated: " + observations.slice(-490),
    memory.slice(0, 500),
    "Recent dialogue:\n" + chat.slice(-1250),
  ]
    .filter(Boolean)
    .join("\n");
  // The native boundary limits UTF-8 bytes.
  return new TextEncoder().encode(context).length < 4000
    ? context
    : new TextDecoder().decode(
        new TextEncoder().encode(context).slice(0, 3980),
      );
}
