// What the signs in the message field stand for, as in T3 Code (its composerTrigger.ts,
// MIT, see THIRD-PARTY-NOTICES.md): / commands, @ files and chats, # pull requests,
// and any currency sign for skills, because $ is far away on many keyboards.
export type Sign = "/" | "@" | "#" | "$";
export type Trigger = { sign: Sign; query: string; from: number };
const number = "\\p{Nd}[\\p{Nd}.,]*(?![\\p{Nd}.,])(?:[kK]|[mMbBtT]n?)?";
// $5, €9.99, $10k, $5-10 and $20/month are money, not skills.
const money = new RegExp(
  `^[.,]?${number}(?:[-–]\\p{Sc}?(?:${number})?)?(?:\\+|%)?(?:/[^/]*)*[.,;:!?)\\]"'”’]*$`,
  "u",
);
export function trigger(text: string, caret: number): Trigger | undefined {
  const word = text.slice(0, caret).match(/\S*$/)![0];
  const from = caret - word.length;
  if (word.startsWith("/")) {
    // Commands open a message, and a second slash makes it a path.
    const rest = text.slice(from + 1).match(/^\S*/)![0];
    if (text.slice(0, from).trim() || /[/\\]/.test(rest)) return;
    return { sign: "/", query: word.slice(1), from };
  }
  const open = word.match(/^\(?([@#]|\p{Sc})(\S*)$/u);
  if (!open) return;
  const [, first, query] = open;
  const start = caret - query.length - first.length;
  if (first === "#")
    return /^[\p{L}\p{N}_-]*$/u.test(query)
      ? { sign: "#", query, from: start }
      : undefined;
  if (first === "@") return { sign: "@", query, from: start };
  return money.test(query) ? undefined : { sign: "$", query, from: start };
}

// The best matches first: how the name starts, then the name, then the folder.
export function findFiles(files: string[], query: string, most = 40) {
  const q = query.toLowerCase();
  const all = new Map<string, "file" | "folder">();
  for (const path of files) {
    for (let i = path.indexOf("/"); i > 0; i = path.indexOf("/", i + 1))
      all.set(path.slice(0, i), "folder");
    all.set(path, "file");
  }
  return [...all]
    .flatMap(([path, kind]) => {
      const low = path.toLowerCase();
      const cut = path.lastIndexOf("/") + 1;
      const name = low.slice(cut);
      const rank = name.startsWith(q)
        ? 0
        : name.includes(q)
          ? 1
          : low.includes(q)
            ? 2
            : 3;
      return rank < 3
        ? [
            {
              path,
              kind,
              name: path.slice(cut),
              folder: path.slice(0, Math.max(0, cut - 1)),
              rank,
              depth: path.split("/").length,
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank || a.depth - b.depth || a.path.localeCompare(b.path),
    )
    .slice(0, most);
}
// A space would end the mention.
export const mention = (path: string) =>
  /\s/.test(path) ? `@"${path}" ` : `@${path} `;

// Codex knows $name itself. Claude runs a skill only when /name opens a text of its
// own, so what stood before it goes ahead. Hermes looks a skill up when you name it.
export function withSkills(
  agent: string,
  question: string,
  names: string[],
): { question: string; lead?: string } {
  const used = [
    ...question.matchAll(
      /(?<=^|[\s(])\p{Sc}([\p{L}\p{N}_:.-]*[\p{L}\p{N}_])/gu,
    ),
  ].filter((m) => names.includes(m[1]));
  const last = used.at(-1);
  if (!last) return { question };
  const spelled = (say: (name: string) => string) =>
    used.reduceRight(
      (text, m) =>
        text.slice(0, m.index) + say(m[1]) + text.slice(m.index + m[0].length),
      question,
    );
  if (agent === "codex") return { question: spelled((name) => "$" + name) };
  if (agent !== "claude")
    return { question: spelled((name) => `the “${name}” skill`) };
  const rest = question.slice(last.index + last[0].length);
  return {
    question: `/${last[1]}${/^\S/.test(rest) ? " " : ""}${rest}`.trimEnd(),
    ...(question.slice(0, last.index).trim() && {
      lead: spelled((name) => "/" + name),
    }),
  };
}
