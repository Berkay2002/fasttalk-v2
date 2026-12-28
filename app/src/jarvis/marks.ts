// The marks beside a long chat: one for each of your messages.
export type Mark = { id: string; ask: string; answer: string };
const plain = (text: string) =>
  text
    .slice(0, 600)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/```\w*|[*`#>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
export function marks(
  turns: { id: string | number; who: string; text: string }[],
): Mark[] {
  const all: Mark[] = [];
  for (const t of turns)
    if (t.who === "You")
      all.push({ id: String(t.id), ask: plain(t.text), answer: "" });
    // The last answer of a turn is the one that counts.
    else if (t.who === "Jarvis" && all.length)
      all[all.length - 1].answer = plain(t.text);
  return all;
}
// Where a message goes when there is only room for some of the marks.
export const share = (at: number, of: number, room: number) =>
  room >= of ? at : Math.round((at / (of - 1)) * (room - 1));
// A turn lasts from your message to your next one, so a long answer keeps its
// mark lit. `now` is the message that Previous and Next count from.
export function seen(tops: number[], top: number, bottom: number) {
  const lit = tops.flatMap((t, i) =>
    t < bottom && (tops[i + 1] ?? Infinity) > top ? [i] : [],
  );
  const next = tops.findIndex((t) => t >= top + gap - 1 && t < bottom);
  return {
    from: lit[0] ?? -1,
    to: lit.at(-1) ?? -1,
    now: next >= 0 ? next : tops.filter((t) => t < top + gap).length - 1,
  };
}
export const gap = 24; // Left above a message you jump to.
