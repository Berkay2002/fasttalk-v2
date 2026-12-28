import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Download,
  FileText,
  History,
  LayoutGrid,
  Mic,
  Play,
  RotateCcw,
  Settings,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { graphs, dispatch, studio, type Graph } from "./graphs.ts";
import {
  answer,
  begin,
  current,
  idleMs,
  observation,
  observe,
  remaining,
  resolve,
  type Ledger,
  type Observation,
} from "./ledger.ts";
import { desktop, useVoice } from "./voice";
import { Orb } from "./Orb";
import "./workspace.css";

const prompts = [
  "What did I just do?",
  "What’s left?",
  "Where did that come from?",
];
const fixed =
  import.meta.env.VITE_SITE ?? new URLSearchParams(location.search).get("site");
const initial = fixed === "studio" ? studio : dispatch;
const pad = (n: number) => String(n).padStart(2, "0");
type Line = { role: "You" | "Jarvis"; text: string; at: number };
function download(data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "fasttalk-" + Date.now() + ".json";
  a.click();
  URL.revokeObjectURL(url);
}
function report(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const percentile = (p: number) =>
    sorted[Math.ceil(p * sorted.length) - 1] ?? null;
  return { samples: times, p50: percentile(0.5), p95: percentile(0.95) };
}
export default function Workspace({
  setup,
  hidden,
  back,
}: {
  back?: () => void;
  setup: () => void;
  hidden: boolean;
}) {
  const [ledger, setLedger] = useState(() => begin(initial));
  const [lines, setLines] = useState<Line[]>([]);
  const [tab, setTab] = useState<"work" | "log">("work");
  const [index, setIndex] = useState(0);
  const [value, setValue] = useState("");
  const [question, setQuestion] = useState("");
  const [demo, setDemo] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<"demo" | "reset" | Graph | null>(null);
  const [help, setHelp] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const { graph, entries, values, pending } = ledger;
  const steps = graph.steps;
  const step = steps[index];
  const left = remaining(ledger);
  const count = steps.length - left.length;
  const last = entries.findLast(
    (e) => e.event.action === "enter" || e.event.action === "restart",
  );
  const receipt = last?.event.action === "enter" ? last.event : null;
  const active = demo !== null;
  const voice = useVoice(ask, () => {
    setHelp(false);
    setup();
  });
  const timing = report(voice.timings.current);
  function say(text: string, at: number, q?: string) {
    setLines((old) => [
      ...old,
      ...(q ? [{ role: "You" as const, text: q, at }] : []),
      { role: "Jarvis", text, at },
    ]);
    voice.speak(text, at);
  }
  function ask(q: string) {
    if (!q.trim()) return;
    const at = Date.now();
    say(answer(ledger, q), at, q.trim());
    setQuestion("");
  }
  function update(next: Ledger) {
    setLedger(next);
    const item = next.entries.at(-1);
    if (next.entries.length > entries.length && item?.text)
      say(item.text, item.event.at);
  }
  function choose(i: number) {
    setIndex(i);
    setValue(values[steps[i].id] ?? "");
  }
  function submit(i: number, text: string) {
    if (!text.trim()) return;
    const next = observe(ledger, observation(steps[i].id, text.trim()));
    update(next);
    const nextStep = current(next);
    setIndex(nextStep ? steps.indexOf(nextStep) : i);
    setValue(nextStep ? (next.values[nextStep.id] ?? "") : text);
  }
  function reset(kind: "demo" | "reset" | Graph) {
    voice.interrupt();
    if (kind !== "reset") voice.timings.current = [];
    const fresh =
      kind === "reset" && entries.length
        ? observe(ledger, { ...observation("", ""), action: "restart" })
        : begin(typeof kind === "object" ? kind : graph);
    setLedger(fresh);
    setIndex(0);
    setValue("");
    setQuestion("");
    setLines([]);
    setConfirm(null);
    setDemo(kind === "demo" ? 0 : null);
  }
  function request(kind: "demo" | "reset" | Graph) {
    if (entries.length || lines.length) setConfirm(kind);
    else reset(kind);
  }
  function decide(yes: boolean) {
    if (!pending) return;
    voice.interrupt();
    const next = resolve(ledger, pending.id, yes);
    update(next);
    const field = current(next);
    if (field) {
      setIndex(steps.indexOf(field));
      setValue(next.values[field.id] ?? "");
    } else setValue(next.values[step.id] ?? "");
  }
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [lines, tab, pending]);
  useEffect(() => {
    if (
      hidden ||
      active ||
      pending ||
      !receipt ||
      !left.length ||
      tab !== "work" ||
      ledger.warned.includes("idle")
    )
      return;
    const timer = setTimeout(() => {
      if (
        document.visibilityState === "visible" &&
        !value &&
        !question &&
        !confirm &&
        !help
      ) {
        const event: Observation = {
          ...observation(step.id, ""),
          action: "idle",
        };
        update(observe(ledger, event));
      }
    }, idleMs);
    return () => clearTimeout(timer);
  }, [
    ledger,
    active,
    index,
    tab,
    value,
    question,
    confirm,
    help,
    hidden,
    lines,
  ]);
  useEffect(() => {
    if (
      hidden ||
      help ||
      tab !== "work" ||
      demo === null ||
      voice.speaking ||
      confirm
    )
      return;
    const timer = setTimeout(
      () => {
        if (demo === 4) ask(prompts[0]);
        else if (demo === 9) ask(prompts[2]);
        else if (demo === 14) choose(13);
        else {
          const i =
            demo === 15 ? 13 : demo - (demo > 4 ? 1 : 0) - (demo > 9 ? 1 : 0);
          submit(i, steps[i].expected);
        }
        setDemo(demo === 15 ? null : demo + 1);
      },
      demo === 5 || demo === 10 ? 2300 : 850,
    );
    return () => clearTimeout(timer);
  }, [demo, voice.speaking, confirm, hidden, help, tab]);
  const selected = steps.find((s) => s.id === pending?.field);
  const state = voice.speaking
    ? "Speaking"
    : voice.listening
      ? "Listening"
      : pending
        ? "Waiting for you"
        : !left.length
          ? "Draft complete"
          : "Observing";
  const exportLog = () => download({ ledger, lines, voiceStartMs: timing });
  return (
    <div className="ft">
      <header className="bar" data-tauri-drag-region>
        {back ? (
          <button className="quiet" onClick={back}>
            <ArrowLeft />
            Desktop
          </button>
        ) : (
          <>
            <Orb state="idle" />
            <strong data-tauri-drag-region>FastTalk</strong>
          </>
        )}
        <nav>
          <button
            className="quiet"
            aria-pressed={tab === "work"}
            onClick={() => setTab("work")}
          >
            <LayoutGrid />
            Workspace
          </button>
          <button
            className="quiet"
            aria-pressed={tab === "log"}
            onClick={() => setTab("log")}
          >
            <History />
            Session log
          </button>
        </nav>
        <button
          className="quiet"
          aria-label="Voice settings"
          onClick={() => setHelp(true)}
        >
          <Settings />
          <span>Voice settings</span>
        </button>
      </header>
      <main>
        <div className="heading">
          <h1>{graph.goal}</h1>
          {tab === "work" ? (
            <>
              {!fixed && (
                <select
                  aria-label="Workflow"
                  disabled={active}
                  value={graph.id}
                  onChange={(e) =>
                    request(graphs.find((g) => g.id === e.target.value)!)
                  }
                >
                  {graphs.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.goal}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="quiet icon"
                aria-label="Restart draft"
                title="Restart draft"
                disabled={active}
                onClick={() => request("reset")}
              >
                <RotateCcw />
              </button>
              <button
                className="primary"
                onClick={() => (active ? setDemo(null) : request("demo"))}
              >
                {active ? (
                  <Square fill="currentColor" />
                ) : (
                  <Play fill="currentColor" />
                )}
                {active ? "Stop demo" : "Run demo"}
              </button>
            </>
          ) : (
            <button onClick={exportLog}>
              <Download />
              Export JSON
            </button>
          )}
        </div>
        {tab === "log" ? (
          <section className="log card">
            <div className="metrics">
              {[
                ["Observed events", entries.length],
                [
                  "Stayed quiet",
                  entries.filter((e) => e.decision === "quiet").length,
                ],
                ["Interventions", entries.filter((e) => e.text).length],
                [
                  "Voice onset · p50 / p95",
                  timing.p50 === null
                    ? "—"
                    : timing.p50 + " / " + timing.p95 + " ms",
                ],
              ].map(([label, n]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{n}</strong>
                </div>
              ))}
            </div>
            <h2>Decision history</h2>
            {!entries.length && (
              <p>No events yet. Enter a field or run the demo to begin.</p>
            )}
            {entries.map(({ event, decision, reason, text }, i) => (
              <div className="logrow" key={i}>
                <time>{new Date(event.at).toLocaleTimeString()}</time>
                <b>
                  {steps.find((s) => s.id === event.target)?.label ??
                    event.action}{" "}
                  {event.value}
                </b>
                <em>{decision}</em>
                <span>{text ?? reason}</span>
              </div>
            ))}
            {!!ledger.audit.length && (
              <>
                <h2>Field changes</h2>
                {ledger.audit.map(({ proposal, status, at }, i) => (
                  <div className="logrow" key={i}>
                    <time>{new Date(at).toLocaleTimeString()}</time>
                    <b>
                      {proposal.field} · {proposal.value}
                    </b>
                    <em>#{proposal.id}</em>
                    <span>{status}</span>
                  </div>
                ))}
              </>
            )}
            {!!lines.length && (
              <>
                <h2>Conversation</h2>
                {lines.map((l, i) => (
                  <p key={i}>
                    <b>{l.role}</b> {l.text}
                  </p>
                ))}
              </>
            )}
          </section>
        ) : (
          <div className="panels">
            <section className="card work">
              <div className="sectionbar">
                <FileText />
                <b>Source document</b>
                <span>{graph.ref}</span>
              </div>
              <div className="surface">
                <article
                  className={"paper " + graph.id}
                  aria-label={graph.document}
                >
                  <header>
                    <strong>
                      <svg
                        width="26"
                        height="24"
                        viewBox="0 0 26 24"
                        fill="currentColor"
                      >
                        <path d="M0 22 9 2h7L7 22zm10 0 9-20h7l-9 20z" />
                      </svg>
                      {graph.company}
                    </strong>
                    <div>
                      {graph.document}
                      <small>{graph.ref}</small>
                    </div>
                  </header>
                  <div className="fields">
                    {steps.map((s, i) => (
                      <button
                        key={s.id}
                        disabled={active}
                        onClick={() => submit(i, s.expected)}
                        className={
                          (i === index && left.length ? "chosen " : "") +
                          (values[s.id] === s.expected
                            ? "done"
                            : values[s.id]
                              ? "wrong"
                              : "")
                        }
                        title={"Enter " + s.label}
                      >
                        <span>{s.label}</span>
                        <b>{s.expected}</b>
                        {values[s.id] === s.expected && <Check />}
                      </button>
                    ))}
                  </div>
                  <footer>
                    <span className="barcode" />
                    <small>{graph.ref} &nbsp; / &nbsp; 01</small>
                  </footer>
                </article>
              </div>
              <div className="entry">
                <div className="progressline">
                  <b>{left.length ? "Draft record" : "All fields verified"}</b>
                  <span>
                    {count} / {steps.length} fields
                  </span>
                </div>
                <div className="progress">
                  {steps.map((s) => (
                    <i
                      key={s.id}
                      className={
                        values[s.id] === s.expected
                          ? "filled"
                          : values[s.id]
                            ? "bad"
                            : ""
                      }
                    />
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit(index, value);
                  }}
                >
                  <select
                    aria-label="Draft field"
                    disabled={active}
                    value={index}
                    onChange={(e) => choose(Number(e.target.value))}
                  >
                    {steps.map((s, i) => (
                      <option key={s.id} value={i}>
                        {pad(i + 1)} {s.label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Field value"
                    maxLength={54}
                    disabled={active}
                    placeholder="Enter value"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                  <button
                    className="primary icon"
                    disabled={!value.trim() || active}
                    aria-label="Save field"
                  >
                    <Check />
                  </button>
                  <button
                    type="button"
                    disabled={active}
                    onClick={() => choose((index + 1) % steps.length)}
                  >
                    <SkipForward />
                    Skip
                  </button>
                </form>
                <output aria-label="Last entry">
                  {receipt
                    ? steps.find((s) => s.id === receipt.target)?.label +
                      " = " +
                      receipt.value
                    : entries.length
                      ? "Draft restarted"
                      : "Click a source row to enter its value, or type it above."}
                </output>
              </div>
            </section>
            <aside className="card jarvis">
              <div className="sectionbar">
                <b>Jarvis</b>
                <small>{state}</small>
                <button
                  className="quiet icon"
                  aria-label={voice.enabled ? "Mute voice" : "Enable voice"}
                  title={voice.enabled ? "Mute voice" : "Enable voice"}
                  onClick={voice.toggleSound}
                >
                  {voice.enabled ? <Volume2 /> : <VolumeX />}
                </button>
              </div>
              <div className="orbwrap">
                <Orb
                  state={
                    voice.speaking
                      ? "speaking"
                      : voice.listening
                        ? "listening"
                        : "idle"
                  }
                />
              </div>
              <div
                className={"dialogue" + (lines.length ? " hasLines" : "")}
                ref={scroll}
                aria-live="polite"
              >
                {!lines.length ? (
                  <div className="empty">
                    <h2>
                      {!left.length ? "Draft complete" : "Watching your draft"}
                    </h2>
                    <p>
                      {!left.length
                        ? "All fields match the source."
                        : "I’ll stay quiet unless something looks off. Ask me about any step."}
                    </p>
                  </div>
                ) : (
                  lines.map((l, i) => (
                    <div className={"line " + l.role} key={i}>
                      {l.text}
                    </div>
                  ))
                )}
                {pending && (
                  <div className="offer">
                    <span>
                      {selected?.label} → {pending.value}
                    </span>
                    <div>
                      <button className="quiet" onClick={() => decide(false)}>
                        Not now
                      </button>
                      <button className="primary" onClick={() => decide(true)}>
                        Fill in
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="ask">
                {voice.error && <p role="alert">{voice.error}</p>}
                <div className="prompts">
                  {prompts.map((q) => (
                    <button key={q} onClick={() => ask(q)}>
                      {q}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask(question);
                  }}
                >
                  <button
                    type="button"
                    aria-label={
                      voice.listening ? "Stop microphone" : "Start microphone"
                    }
                    title={
                      desktop
                        ? "Local voice"
                        : "Browser recognition may send audio to the browser provider"
                    }
                    disabled={voice.busy}
                    className={"icon " + (voice.listening ? "hot" : "quiet")}
                    onClick={() => void voice.toggleMic()}
                  >
                    <Mic />
                  </button>
                  <input
                    aria-label="Ask Jarvis"
                    maxLength={200}
                    value={question}
                    placeholder={
                      voice.partial ||
                      (voice.listening ? "Listening…" : "Ask Jarvis…")
                    }
                    onChange={(e) => setQuestion(e.target.value)}
                  />
                  {voice.speaking && !question ? (
                    <button
                      className="primary icon"
                      aria-label="Interrupt speech"
                      type="button"
                      onClick={voice.interrupt}
                    >
                      <Square fill="currentColor" />
                    </button>
                  ) : (
                    <button
                      className="primary icon"
                      aria-label="Send question"
                      disabled={!question.trim()}
                    >
                      <ArrowUp />
                    </button>
                  )}
                </form>
              </div>
            </aside>
          </div>
        )}
      </main>
      {(help || confirm) && (
        <dialog
          aria-label={help ? "Voice settings" : "Start over"}
          ref={(dialog) => {
            if (dialog && !dialog.open) dialog.showModal();
          }}
          onClose={() => {
            setHelp(false);
            setConfirm(null);
          }}
        >
          <form method="dialog">
            <h2>{help ? "Voice settings" : "Start a new draft?"}</h2>
            <button className="quiet icon" aria-label="Close">
              <X />
            </button>
          </form>
          {help ? (
            <>
              <p>
                {desktop
                  ? "Speech runs on this computer. Set up the models and audio first, then turn on the microphone here."
                  : "Your browser may send what you say to its speech provider. The FastTalk desktop app keeps speech on your computer."}
              </p>
              <p>
                Jarvis sees only the draft on this page. The session log is gone
                when you close it, unless you export it.
              </p>
              <footer>
                <button
                  onClick={() => {
                    setHelp(false);
                    voice.toggleSound();
                  }}
                >
                  {voice.enabled ? "Mute voice" : "Enable voice"}
                </button>
                {desktop && (
                  <button
                    className="primary"
                    onClick={async () => {
                      await voice.stop();
                      setHelp(false);
                      setup();
                    }}
                  >
                    Local setup
                  </button>
                )}
              </footer>
            </>
          ) : (
            <>
              <p>
                {confirm === "reset"
                  ? "This clears the fields and conversation. The restart stays in the decision history."
                  : "This replaces the current draft, conversation and session log."}
              </p>
              <footer>
                <button onClick={exportLog}>Export first</button>
                <button className="primary" onClick={() => reset(confirm!)}>
                  Start new draft
                </button>
              </footer>
            </>
          )}
        </dialog>
      )}
    </div>
  );
}
