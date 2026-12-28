import type { Workspace } from "./capabilities.ts";
import { sensitive } from "./memory.ts";

export type Message = {
  id: string;
  who: "You" | "Jarvis" | "Activity";
  text: string;
  at: number;
  source?: string;
  view?: string; // Set when it was said about something on screen.
  // The agent that gave this answer, or "local". Only set when the answer used
  // no screen, memory or tool, so it may go back to that agent later.
  by?: string;
};
export type Chat = {
  id: string;
  project: string;
  title: string;
  at: number;
  created: number;
  pinned?: boolean;
  archived?: boolean;
  unread?: boolean;
  workspace?: Workspace; // Who answered last. None is local chat.
  sessionId?: string; // That agent's own copy, to continue where it was.
  turns: Message[];
};

export function titleOf(text: string) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60
    ? line.slice(0, 59).trimEnd() + "…"
    : line || "New chat";
}
// A name made from the first question gives nothing away that is not kept.
export const nameFrom = (question: string) =>
  sensitive(question) ? "Chat" : titleOf(question);
const nameOf = (chat: Chat) =>
  sensitive(chat.title) ||
  chat.turns.some((t) => sensitive(t.text) && titleOf(t.text) === chat.title)
    ? "Chat"
    : chat.title;
export function change(chats: Chat[], id: string, patch: Partial<Chat>) {
  return chats.map((c) => (c.id === id ? { ...c, ...patch } : c));
}
export function order(chats: Chat[], sort: "at" | "created") {
  return [...chats].sort((a, b) => b[sort] - a[sort]);
}
export function searchChats(chats: Chat[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return order(chats, "at").flatMap((chat) => {
    const title = chat.title.toLowerCase();
    if (words.every((w) => title.includes(w))) return [{ chat, snippet: "" }];
    const turn = chat.turns.find(
      (t) =>
        t.who !== "Activity" &&
        words.every((w) => (title + " " + t.text.toLowerCase()).includes(w)),
    );
    if (!turn) return [];
    const at = Math.max(0, turn.text.toLowerCase().indexOf(words[0]) - 24);
    return [
      {
        chat,
        snippet:
          (at ? "…" : "") + turn.text.slice(at, at + 90).replace(/\s+/g, " "),
      },
    ];
  });
}
// The notebook file holds 512 KB. Chats get under half, so they can never push
// notes out. Pinned chats stay longest, then the newest.
export const room = 220_000;
export function storable(chats: Chat[], limit = room): Chat[] {
  let left = limit;
  const size = new TextEncoder();
  const kept = new Set<string>();
  const slim = new Map<string, Chat>();
  for (const chat of [...chats].sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at,
  )) {
    const turns = chat.turns
      .filter((t) => !sensitive(t.text))
      .slice(-60)
      .map(({ id, who, text, at, source, view, by }) => ({
        id,
        who,
        text: text.slice(0, 8000),
        at,
        source: source?.slice(0, 200),
        view: view && "earlier",
        by,
      }));
    if (!turns.some((t) => t.who === "You")) continue;
    const item = {
      ...chat,
      title: nameOf(chat),
      turns,
    };
    const bytes = size.encode(JSON.stringify(item)).length;
    if (bytes > left) continue;
    left -= bytes;
    kept.add(chat.id);
    slim.set(chat.id, item);
  }
  return chats.filter((c) => kept.has(c.id)).map((c) => slim.get(c.id)!);
}
export function asMarkdown(chat: Pick<Chat, "title" | "turns">) {
  return (
    "# " +
    chat.title +
    "\n\n" +
    chat.turns
      .filter((t) => t.who !== "Activity")
      .map(
        (t) => (t.who === "You" ? "**You**" : "**FastTalk**") + "\n\n" + t.text,
      )
      .join("\n\n") +
    "\n"
  );
}
// What may be told to an agent again. The rest came from the screen, notes or tools.
export const exchanges = (turns: Message[]) =>
  turns.flatMap((t, i) => {
    const answer = turns.slice(i + 1).find((n) => n.who !== "Activity");
    return t.who === "You" && answer?.who === "Jarvis" && answer.by
      ? [{ question: t.text, answer: answer.text, by: answer.by }]
      : [];
  });
export function ago(at: number, now = Date.now()) {
  const m = Math.floor((now - at) / 60000);
  if (m < 1) return "now";
  if (m < 60) return m + "m";
  if (m < 1440) return Math.floor(m / 60) + "h";
  if (m < 10080) return Math.floor(m / 1440) + "d";
  return Math.floor(m / 10080) + "w";
}
