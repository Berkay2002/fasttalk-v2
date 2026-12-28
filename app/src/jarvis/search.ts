import { candidates, recall, sensitive, type Book } from "./memory.ts";

type Similarity = (params: {
  provider: string;
  model: string;
  items: string[];
  query: string;
  key?: string;
}) => Promise<number[]>;
export async function search(
  book: Book,
  query: string,
  score: Similarity,
  session?: string,
) {
  const { pool, keywords } = candidates(book, query);
  const plain = () => ({
    rows: recall(book, query, 3),
    source: "Keyword",
    warning: "",
  });
  if (!keywords.length || !pool.length || sensitive(query)) return plain();
  const add = session
    ? book.embeddings.find((e) => e.project === book.project)
    : undefined;
  const items = pool.map((e) => e.text);
  const ask = async (provider: string, model: string, key?: string) => {
    const scores = await score({
      provider,
      model,
      key,
      items,
      query: keywords.join(" "),
    });
    if (
      scores.length !== items.length ||
      scores.some((s) => !Number.isFinite(s) || Math.abs(s) > 1)
    )
      throw Error("Invalid similarity scores");
    const weights = new Map(pool.map((e, i) => [e.id, scores[i]]));
    return recall(book, query, 3, Date.now(), weights);
  };
  let warning = "";
  if (add && !pool.some((e) => sensitive(e.text))) {
    try {
      return {
        rows: await ask(add.kind, add.model, session),
        source: add.kind === "ollama" ? "Ollama" : "LM Studio",
        warning,
      };
    } catch {
      warning =
        "Optional search cancelled or unavailable. Using built-in search.";
    }
  }
  try {
    return { rows: await ask("builtin", ""), source: "FastTalk", warning };
  } catch {
    return {
      ...plain(),
      warning: "Embedding model unavailable. Using keyword search.",
    };
  }
}
