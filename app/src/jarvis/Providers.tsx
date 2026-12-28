import { useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../bridge";
import { providers } from "./capabilities";
import { type Book, type Provider } from "./memory.ts";
import { Group, Row, Switch } from "./Settings";

type Part = { book: Book; update: (v: Partial<Book>) => void };

// Asks a service whether it answers, and says so under its row.
function useCheck() {
  const [status, setStatus] = useState("");
  return {
    status,
    clear: () => setStatus(""),
    async check(ask: () => Promise<string>) {
      setStatus("Checking…");
      setStatus(await ask().catch(errorMessage));
    },
  };
}
const probe = (provider: string, setting = "") =>
  invoke<string>("desktop_probe", { provider, setting });

export function ScreenModel({
  book,
  update,
  token,
  setToken,
  children,
  unused,
}: Part & {
  token: string;
  setToken: (s: string) => void;
  children: ReactNode;
  unused: boolean; // The agent looks for itself.
}) {
  const { status, clear, check } = useCheck();
  const p = book.provider;
  const external = p.kind !== "builtin";
  const api = external && !["ollama", "codex"].includes(p.kind);
  function change(next: Provider) {
    if (next.preset !== p.preset || next.base !== p.base) setToken("");
    update({ provider: next });
    clear();
  }
  return (
    <Group title="Questions about your screen">
      {children}
      {!unused && (
        <>
          <Row
            label="Model"
            tip={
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
                readOnly={
                  !["chat", "responses", "anthropic"].includes(p.preset)
                }
                placeholder="https://host/v1"
                onChange={(e) => change({ ...p, base: e.target.value.trim() })}
              />
            </Row>
          )}
          {external && p.kind !== "codex" && (
            <Row label="Model ID">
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
            <Row label="API key" tip="Forgotten when you close FastTalk.">
              <input
                type="password"
                autoComplete="off"
                aria-label="Session API key"
                placeholder="For this session"
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  clear();
                }}
              />
            </Row>
          )}
          {external && (
            <Row label="Connection" hint={status}>
              <button
                type="button"
                aria-label="Test provider"
                onClick={() =>
                  void check(() =>
                    p.kind === "ollama"
                      ? probe("ollama", p.model)
                      : invoke<string>("desktop_provider_test", {
                          provider: { ...p, token },
                        }),
                  )
                }
              >
                Test
              </button>
            </Row>
          )}
        </>
      )}
    </Group>
  );
}

export function MemorySearch({ book, update }: Part) {
  const { status, clear, check } = useCheck();
  const embedding = book.embeddings.find((e) => e.project === book.project);
  const change = (kind: string, model: string) => {
    const entries = book.embeddings.filter((e) => e.project !== book.project);
    if (kind === "ollama" || kind === "lmstudio")
      entries.push({ project: book.project, kind, model });
    update({ embeddings: entries });
    clear();
  };
  return (
    <>
      <Row
        label="Finds notes by meaning"
        tip={
          embedding
            ? "Asks before it sends your search and this project’s notes to the service."
            : "Included. Works offline."
        }
      >
        <select
          aria-label="Embedding provider"
          value={embedding?.kind ?? "builtin"}
          onChange={(e) => change(e.target.value, "")}
        >
          <option value="builtin">FastTalk · Potion 8M</option>
          <option value="ollama">Ollama · port 11434</option>
          <option value="lmstudio">LM Studio · port 1234</option>
        </select>
      </Row>
      {embedding && (
        <Row label="Model" hint={status}>
          <span className="pair">
            <button
              type="button"
              aria-label="Test embedding model"
              disabled={!embedding.model.trim()}
              onClick={() =>
                void check(async () => {
                  const scores = await invoke<number[]>("desktop_similarity", {
                    provider: embedding.kind,
                    model: embedding.model,
                    query: "car",
                    items: ["vehicle"],
                    key: null,
                  });
                  return scores.length === 1
                    ? "Embedding model ready"
                    : "Invalid response";
                })
              }
            >
              Test
            </button>
            <input
              aria-label="Embedding model"
              placeholder="Installed model ID"
              maxLength={120}
              value={embedding.model}
              onChange={(e) => change(embedding.kind, e.target.value)}
            />
          </span>
        </Row>
      )}
    </>
  );
}

export function Hindsight({ book, update }: Part) {
  const { status, clear, check } = useCheck();
  const bank = book.banks.find((b) => b.project === book.project)?.id ?? "";
  return (
    <Row
      label="Hindsight bank"
      hint={status}
      tip="“What do you remember about…” then also searches this bank on port 8888. FastTalk never writes to it."
    >
      <span className="pair">
        {bank && (
          <button
            type="button"
            aria-label="Test Hindsight"
            onClick={() => void check(() => probe("hindsight", bank))}
          >
            Test
          </button>
        )}
        <input
          placeholder="Bank ID"
          aria-label="Hindsight bank ID"
          maxLength={60}
          value={bank}
          onChange={(e) => {
            clear();
            update({
              banks: [
                ...book.banks.filter((b) => b.project !== book.project),
                { project: book.project, id: e.target.value.trim() },
              ],
            });
          }}
        />
      </span>
    </Row>
  );
}

export function Piper({ book, update }: Part) {
  const { status, clear, check } = useCheck();
  return (
    <Row
      label="Speak with your own Piper"
      hint={status}
      tip="Uses the Piper service on port 5000, and the built-in voice when it’s down."
    >
      <span className="pair">
        {book.piper && (
          <button
            type="button"
            aria-label="Test Piper"
            onClick={() => void check(() => probe("piper"))}
          >
            Test
          </button>
        )}
        <Switch
          label="Speak with your own Piper"
          on={book.piper}
          set={(piper) => {
            clear();
            update({ piper });
          }}
        />
      </span>
    </Row>
  );
}
