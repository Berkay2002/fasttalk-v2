import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../bridge";
import { type Book, type Provider } from "./memory.ts";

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
      <h3>Inference</h3>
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
      {api && (
        <input
          type="url"
          aria-label="API base URL"
          value={p.base}
          readOnly={!["chat", "responses", "anthropic"].includes(p.preset)}
          placeholder="https://host/v1"
          onChange={(e) => change({ ...p, base: e.target.value.trim() })}
        />
      )}
      {external && p.kind !== "codex" && (
        <input
          aria-label="Model ID"
          value={p.model}
          maxLength={150}
          onChange={(e) => change({ ...p, model: e.target.value })}
          placeholder="Vision model ID"
        />
      )}
      {api && (
        <input
          type="password"
          autoComplete="off"
          aria-label="Session API key"
          placeholder="API key · session only"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            setStatus({});
          }}
        />
      )}
      <small>
        {!external
          ? "Included local vision. No service account required."
          : p.kind === "codex"
            ? "Uses your installed Codex CLI login. Approve sending OCR text with each question."
            : p.kind === "ollama"
              ? "Shares images with an installed local vision model on port 11434."
              : "Each question requires approval to send window images. Testing sends a short text request only. API billing may apply."}
      </small>
      {external && (
        <>
          <button
            onClick={() =>
              void check(p.kind === "ollama" ? "ollama" : "model", p.model)
            }
          >
            Test provider
          </button>
          <small>{status.model || status.ollama}</small>
        </>
      )}
      <h3>Memory search · {book.project}</h3>
      <select
        aria-label="Embedding provider"
        value={embedding?.kind ?? "builtin"}
        onChange={(e) => changeEmbedding(e.target.value, "")}
      >
        <option value="builtin">FastTalk · Potion 8M · offline</option>
        <option value="ollama">Ollama · port 11434</option>
        <option value="lmstudio">LM Studio · port 1234</option>
      </select>
      {embedding ? (
        <>
          <input
            aria-label="Embedding model"
            placeholder="Installed embedding model ID"
            maxLength={120}
            value={embedding.model}
            onChange={(e) => changeEmbedding(embedding.kind, e.target.value)}
          />
          <small>
            Only explicit memory searches use this service. You’ll be asked
            before sending your query and matching project’s saved texts. Cancel
            to stay offline.
          </small>
        </>
      ) : (
        <small>
          Search by meaning and exact terms inside FastTalk. No service is
          required.
        </small>
      )}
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
      <small>{status.embed}</small>
      <h3>Optional local services</h3>
      <label>
        <input
          type="checkbox"
          checked={book.piper}
          onChange={(e) => update({ piper: e.target.checked })}
        />
        Piper voice · port 5000
      </label>
      {book.piper && (
        <>
          <small>Spoken replies go to Piper. Kokoro is the fallback.</small>
          <button onClick={() => void check("piper")}>Test Piper</button>
          <small>{status.piper}</small>
        </>
      )}
      <input
        placeholder="Hindsight bank ID · optional"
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
      <small>
        Enter a bank for this project to include local Hindsight in “What do you
        remember about…” searches. Enabling additional agent knowledge also
        sends each agent question to port 8888. No writes.
      </small>
      {bank && (
        <>
          <button onClick={() => void check("hindsight", bank)}>
            Test Hindsight
          </button>
          <small>{status.hindsight}</small>
        </>
      )}
    </>
  );
}
