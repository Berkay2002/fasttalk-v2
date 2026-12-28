// Colours for code in answers. shortcut: one set of rules for every language,
// so rare syntax stays plain; use a real highlighter if FastTalk ever shows files.
const words =
  "abstract as async await bool boolean break case catch char class const continue def default defer del do done double echo elif else end enum except export extends extern false fi final finally float fn for foreach from func function go if impl implements import in int interface is lambda let long loop match mod move mut namespace new nil None not null number of or package pass private protected pub public raise readonly ref return select self Self short static str string struct super switch then this throw throws trait true True False try type typeof undefined union unsafe use using var void when where while with yield and SELECT FROM WHERE INSERT INTO UPDATE DELETE JOIN ORDER BY GROUP CREATE TABLE VALUES SET AND OR NOT NULL";
const known = new Set(words.split(" "));
const hash =
  /^(sh|bash|zsh|shell|console|py|python|rb|ruby|ya?ml|toml|ini|conf|dockerfile|make|makefile|perl|r|ps1|powershell|nix|elixir)$/i;
export type Piece = {
  text: string;
  kind: "" | "note" | "string" | "number" | "word";
};
export function colour(code: string, language: string): Piece[] {
  if (/^(text|txt|plain|log|output|md|markdown)?$/i.test(language))
    return [{ text: code, kind: "" }];
  const note = hash.test(language)
    ? "#.*"
    : /^(sql|lua|haskell|hs)$/i.test(language)
      ? "--.*"
      : /^(html|xml|svg|vue)$/i.test(language)
        ? "<!--[\\s\\S]*?-->"
        : "//.*|/\\*[\\s\\S]*?\\*/";
  const rule = new RegExp(
    "(" +
      note +
      ")|(\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`)|(?<![\\w.])(0x[\\da-f]+|\\d[\\d_.]*)\\b|([A-Za-z_$][\\w$]*)",
    "gi",
  );
  const out: Piece[] = [];
  const add = (text: string, kind: Piece["kind"]) => {
    if (!text) return;
    const last = out.at(-1);
    if (last?.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  let at = 0;
  for (const m of code.matchAll(rule)) {
    add(code.slice(at, m.index), "");
    add(
      m[0],
      m[1]
        ? "note"
        : m[2]
          ? "string"
          : m[3]
            ? "number"
            : known.has(m[4])
              ? "word"
              : "",
    );
    at = m.index + m[0].length;
  }
  add(code.slice(at), "");
  return out;
}
