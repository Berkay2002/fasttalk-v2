import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Controls } from "./capabilities";
import { errorMessage } from "../bridge";

export function AgentPanel({
  name,
  state,
  connect,
  change,
  command,
  close,
}: {
  name: string;
  state: Controls | null;
  connect: () => Promise<void>;
  change: (id: string, value: string | boolean) => Promise<void>;
  command: (text: string) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [query, setQuery] = useState("");
  const [initial] = useState(() => connect);
  async function perform(task: () => Promise<void>) {
    setPending(true);
    setProblem("");
    try {
      await task();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    ref.current?.showModal();
    void perform(initial);
  }, [initial]);
  return (
    <dialog className="agent-settings" ref={ref} onCancel={close}>
      <header>
        <h2>{name}</h2>
        <button
          className="quiet icon"
          aria-label="Close agent controls"
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="agent-body">
        {problem && <p role="alert">{problem}</p>}
        {!state && pending && <p>Loading available models and tools…</p>}
        {state && (
          <>
            <small>
              {state.image ? "Reads images and text" : "Reads text only"}
            </small>
            {!state.options.length && (
              <p>This agent has no session settings to display.</p>
            )}
            {state.options.map((o) => (
              <label key={o.id}>
                <strong>{o.name}</strong>
                {o.choices ? (
                  <select
                    aria-label={o.name}
                    disabled={pending}
                    value={String(o.value)}
                    onChange={(e) => {
                      const value = e.target.value;
                      void perform(() => change(o.id, value));
                    }}
                  >
                    {!o.choices.some((c) => c.id === o.value) && (
                      <option value={String(o.value)}>
                        {String(o.value) || "Default"}
                      </option>
                    )}
                    {o.choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.group ? c.group + " · " : ""}
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="checkbox"
                    className="switch"
                    disabled={pending}
                    checked={o.value === true}
                    onChange={(e) => {
                      const value = e.target.checked;
                      void perform(() => change(o.id, value));
                    }}
                  />
                )}
                {o.description && <small>{o.description}</small>}
              </label>
            ))}
            {!!state.commands.length && (
              <>
                <h3>Agent commands</h3>
                <input
                  aria-label="Filter commands"
                  placeholder="Find a command…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {state.commands
                  .filter((c) =>
                    (c.name + " " + c.description)
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                  )
                  .map((c) => (
                    <button
                      className="quiet"
                      key={c.name}
                      disabled={pending}
                      onClick={() =>
                        command(
                          "/" +
                            (c.name.startsWith("/")
                              ? c.name.slice(1)
                              : c.name) +
                            " ",
                        )
                      }
                    >
                      <strong>/{c.name}</strong>
                      <small>{c.description}</small>
                    </button>
                  ))}
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
