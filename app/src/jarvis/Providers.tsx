import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../bridge";
import { type Book, type Provider } from "./memory.ts";
import { Group, Row } from "./Settings";

const providers: Record<string, [string, string, string, string]> = {
  builtin: ["FastTalk · Qwen3-VL", "builtin", "", ""],
  ollama: ["Ollama · local", "ollama", "", ""],
  studio: ["LM Studio · local", "chat", "http://127.0.0.1:1234/v1", ""],
  codex: ["Codex CLI · signed in", "codex", "", ""],
  openai: ["OpenAI API", "responses", "https://api.openai.com/v1", ""],
  claude: ["Claude API", "anthropic", "https://api.anthropic.com/v1", ""],
  gemini: [
    "Gemini API",
    "chat",
    "https://generativelanguage.googleapis.com/v1beta/openai",
    "",
  ],
  grok: ["Grok API", "chat", "https://api.x.ai/v1", ""],
  chat: ["OpenAI-compatible · Chat", "chat", "http://127.0.0.1:8080/v1", ""],
  responses: ["OpenAI-compatible · Responses", "responses", "", ""],
  anthropic: ["Anthropic-compatible", "anthropic", "", ""],
};
export function Providers({
  book,
  update,
  token,
  setToken,
}: {
  book: Book;
  update: (v: Partial<Book>) => void;
  token: string;
  setToken: (s: string) => void;
}) {
  const [status, setStatus] = useState<Record<string, string>>({});
  const p = book.provider;
  const external = p.kind !== "builtin";
  const api = external && !["ollama", "codex"].includes(p.kind);
  function change(next: Provider) {
    if (next.preset !== p.preset || next.base !== p.base) setToken("");
    update({ provider: next });
    setStatus({});
  }
  async function check(provider: string, setting = "") {
    const mark = (text: string) =>
      setStatus((s) => ({ ...s, [provider]: text }));
    mark("Checking…");
    try {
      mark(
        provider === "model"
          ? await invoke<string>("desktop_provider_test", {
              provider: { ...p, token },
            })
          : await invoke<string>("desktop_probe", { provider, setting }),
      );
    } catch (e) {
      mark(errorMessage(e));
    }
  }
  const embedding = book.embeddings.find((e) => e.project === book.project);
  const changeEmbedding = (kind: string, model: string) => {
    const entries = book.embeddings.filter((e) => e.project !== book.project);
    if (kind === "ollama" || kind === "lmstudio")
      entries.push({ project: book.project, kind, model });
    update({ embeddings: entries });
    setStatus({});
  };
  const bank = book.banks.find((b) => b.project === book.project)?.id ?? "";
  return (
    <>
      <Group title="Screen questions">
        <Row
          label="Which model looks at your screen"
          hint={
            !external
              ? "Included. Runs on this computer, no account needed."
              : p.kind === "codex"
                ? "Uses your Codex sign-in. Asks before it sends screen text."
                : p.kind === "ollama"
                  ? "Sends images to your own Ollama on this computer."
                  : "Asks before it sends a window image. Your provider may charge for it."
          }
        >
          <select
            aria-label="Inference provider"
            value={p.preset}
            onChange={(e) => {
              const preset = e.target.value;
              const [, kind, base, model] = providers[preset];
              change({ preset, kind, base, model });
            }}
          >
            {Object.entries(providers).map(([id, [label]]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        {api && (
          <Row label="Address">
            <input
              type="url"
              aria-label="API base URL"
              value={p.base}
              readOnly={!["chat", "responses", "anthropic"].includes(p.preset)}
              placeholder="https://host/v1"
              onChange={(e) => change({ ...p, base: e.target.value.trim() })}
            />
          </Row>
        )}
        {external && p.kind !== "codex" && (
          <Row label="Model">
            <input
              aria-label="Model ID"
              value={p.model}
              maxLength={150}
              onChange={(e) => change({ ...p, model: e.target.value })}
              placeholder="Vision model ID"
            />
          </Row>
        )}
        {api && (
          <Row label="API key" hint="Forgotten when you close FastTalk.">
            <input
              type="password"
              autoComplete="off"
              aria-label="Session API key"
              placeholder="For this session"
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setStatus({});
              }}
            />
          </Row>
        )}
        {external && (
          <Row
            label="Check the connection"
            hint={status.model || status.ollama}
          >
            <button
              onClick={() =>
                void check(p.kind === "ollama" ? "ollama" : "model", p.model)
              }
            >
              Test provider
            </button>
          </Row>
        )}
      </Group>
      <Group title={"Memory search in " + book.project}>
        <Row
          label="Finds notes by meaning"
          hint={
            embedding
              ? "Asks before it sends your search and this project’s notes to the service."
              : "Included. Works offline."
          }
        >
          <select
            aria-label="Embedding provider"
            value={embedding?.kind ?? "builtin"}
            onChange={(e) => changeEmbedding(e.target.value, "")}
          >
            <option value="builtin">FastTalk · Potion 8M</option>
            <option value="ollama">Ollama · port 11434</option>
            <option value="lmstudio">LM Studio · port 1234</option>
          </select>
        </Row>
        {embedding && (
          <Row label="Model">
            <input
              aria-label="Embedding model"
              placeholder="Installed model ID"
              maxLength={120}
              value={embedding.model}
              onChange={(e) => changeEmbedding(embedding.kind, e.target.value)}
            />
          </Row>
        )}
        <Row label="Check that it works" hint={status.embed}>
          <button
            disabled={embedding && !embedding.model.trim()}
            onClick={async () => {
              setStatus((s) => ({ ...s, embed: "Checking…" }));
              try {
                const scores = await invoke<number[]>("desktop_similarity", {
                  provider: embedding?.kind ?? "builtin",
                  model: embedding?.model ?? "",
                  query: "car",
                  items: ["vehicle"],
                  key: null,
                });
                setStatus((s) => ({
                  ...s,
                  embed:
                    scores.length === 1
                      ? "Embedding model ready"
                      : "Invalid response",
                }));
              } catch (e) {
                setStatus((s) => ({ ...s, embed: errorMessage(e) }));
              }
            }}
          >
            Test embedding model
          </button>
        </Row>
      </Group>
      <Group title="Your own local services">
        <Row
          label="Piper voice"
          hint={
            book.piper
              ? status.piper ||
                "Speaks replies through port 5000, or Kokoro if it’s down."
              : "Speaks replies through Piper on port 5000."
          }
        >
          <input
            type="checkbox"
            className="switch"
            checked={book.piper}
            onChange={(e) => update({ piper: e.target.checked })}
          />
        </Row>
        {book.piper && (
          <Row label="Check Piper">
            <button onClick={() => void check("piper")}>Test Piper</button>
          </Row>
        )}
        <Row
          label="Hindsight bank"
          hint={
            status.hindsight ||
            "“What do you remember about…” then also searches this bank on port 8888. FastTalk never writes to it."
          }
        >
          <input
            placeholder="Bank ID"
            aria-label="Hindsight bank ID"
            maxLength={60}
            value={bank}
            onChange={(e) => {
              setStatus({});
              update({
                banks: [
                  ...book.banks.filter((b) => b.project !== book.project),
                  { project: book.project, id: e.target.value.trim() },
                ],
              });
            }}
          />
        </Row>
        {bank && (
          <Row label="Check Hindsight">
            <button onClick={() => void check("hindsight", bank)}>
              Test Hindsight
            </button>
          </Row>
        )}
      </Group>
    </>
  );
}
