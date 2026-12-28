import { handoffText, Thread, type Slot } from "./thread";
import { ThreadPanel } from "./ThreadPanel";
import { Permission, TaskBar, useExecutor } from "./Executor";
import { AgentPanel } from "./AgentPanel";
import {
  capabilities,
  delegatedRequest,
  agentMessage,
  type Controls,
  type AgentSession,
  type Approval,
} from "./capabilities";
import {
  Observations,
  asksAboutHistory,
  sources,
  extraKnowledge,
  type Reading,
} from "./evidence";
import { openAgent } from "./agentTransport";
import { intent, sessionContext } from "./harness.ts";
import { ActivityTracker, activityLabel, dismiss, muted } from "./activity.ts";
import { TaskPanel } from "./TaskPanel";
import { search } from "./search.ts";
import { History } from "lucide-react";
import { ChecklistPanel, ProgressButton } from "./ChecklistPanel";
import {
  begin,
  observeSteps,
  reopen,
  complete,
  questionForGap,
  acknowledge,
  checklistAnswer,
  nextStep,
  type Run,
} from "./checklist.ts";
import { BookOpen, EyeOff, Pause, Play } from "lucide-react";
import { Notebook, useNotebook } from "./Notebook";
import {
  command,
  description,
  contextFor,
  type HelpKind,
  retain,
  sensitive,
  type Tool,
} from "./memory.ts";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AppWindow,
  Settings2,
  Circle,
  PanelBottomClose,
  ArrowUp,
  AudioLines,
  Bell,
  Check,
  ChevronDown,
  Expand,
  Eye,
  Focus,
  Keyboard,
  LockKeyhole,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  RefreshCw,
  ScanLine,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { errorMessage } from "../bridge";
import { useVoice } from "./voice";
import { Orb } from "./Orb";
import {
  DesktopLedger,
  checkWatch,
  findLabel,
  locateRequest,
  type Frame,
  type Target,
} from "./desktopPolicy.ts";
import "./desktop.css";

type Turn = {
  owner?: number;
  delegated?: boolean;
  evidence?: Reading[];
  who: "You" | "Jarvis" | "Activity";
  view?: string;
  text: string;
  source?: string;
  help?: { app: string; kind: HelpKind; id: string; title: string; at: number };
};
type Proposal = { target: Target; line?: string; tool?: Tool; seq?: number };
const initial = "Select a window";
export default function Desktop({ workflows }: { workflows: () => void }) {
  const { book, setBook, problem, loaded, saving } = useNotebook();
  const [objective, setObjective] = useState("");
  const [screenOff, setScreenOff] = useState(false);
  const [paused, setPaused] = useState(false);
  const thread = useRef<Thread | null>(null);
  const [switching, setSwitching] = useState(false);
  const slot = thread.current?.active;
  const plan = capabilities(book, slot ? (slot.workspace ?? null) : undefined);
  if (slot) plan.conversation = slot.name;
  const { workspace } = plan;
  const backgroundId = useRef<number | null>(null);
  const [background, setBackground] = useState(false);
  const external = background
    ? undefined
    : screenOff
      ? workspace
      : plan.screenAgent;
  const observations = useRef(new Observations());
  const agent = useRef<AgentSession | null>(null);
  const agentTurn = useRef(false);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [progress, setProgress] = useState("");
  const [agentOptions, setAgentOptions] = useState<Controls | null>(null);
  const model = agentOptions?.options.find((o) => o.category === "model");
  const [inspectTask, setInspectTask] = useState(false);
  const [inspectAgent, setInspectAgent] = useState(false);
  function getAgent() {
    if (!workspace || !session.current)
      throw Error("Start a conversation first.");
    if (agent.current) return agent.current;
    const owner = thread.current?.active;
    if (!owner) throw Error("Session ended.");
    if (owner.disconnected)
      throw Error(
        "Session disconnected. Reopen it from saved sessions or choose a new one.",
      );
    const client = createClient(workspace);
    agent.current = client;
    owner.client = client;
    return client;
  }
  function createClient(workspace: NonNullable<Slot["workspace"]>) {
    if (!session.current) throw Error("Session ended.");
    const client = openAgent(
      session.current,
      workspace,
      (v) => {
        if (agent.current === client) setApproval(v);
      },
      (v) => {
        if (agent.current === client) setProgress(v);
      },
      (v) => {
        const owner = thread.current?.slots.find((s) => s.client === client);
        if (owner) owner.options = v;
        if (agent.current === client) setAgentOptions(v);
      },
      (text) => {
        const owner = thread.current?.slots.find((s) => s.client === client);
        if (owner) append({ who: "Activity", text, source: owner.name });
      },
    );
    return client;
  }
  function switchSession(next: Slot, transfer: boolean) {
    const live = thread.current;
    if (!live || busy || thinking || approval || background) return;
    voice.interrupt();
    live.switchTo(next, transfer);
    agent.current = next.client ?? null;
    setAgentOptions(next.options ?? null);
    setProgress("");
    setIssue("");
    setSwitching(false);
    append({
      who: "Activity",
      text:
        "Switched to " +
        next.name +
        (next.pending.length
          ? " · " + next.pending.length + " chat exchanges queued"
          : " · Separate context"),
    });
  }
  async function inspect() {
    try {
      await getAgent().inspect();
    } catch (e) {
      disconnectAgent();
      throw e;
    }
  }
  function finishBackground() {
    backgroundId.current = null;
    setBackground(false);
    setProgress("");
  }
  function detach() {
    if (!agentTurn.current || backgroundId.current !== null) return;
    backgroundId.current = revision.current++;
    agentTurn.current = false;
    setBackground(true);
    setThinking(false);
  }
  function cancelBackground() {
    if (backgroundId.current === null) return;
    agent.current?.interrupt();
    finishBackground();
    append({
      who: "Activity",
      text: plan.conversation + " · Background cancellation requested.",
    });
  }
  function disconnectAgent() {
    finishBackground();
    setAgentOptions(null);
    agentTurn.current = false;
    agent.current?.close();
    if (thread.current) {
      if (thread.current.active.client?.sessionId)
        thread.current.active.disconnected = true;
      thread.current.active.client = undefined;
      thread.current.active.options = undefined;
    }
    agent.current = null;
    setApproval(null);
    setProgress("");
  }
  const [readText, setReadText] = useState(false);
  const [goalHelp, setGoalHelp] = useState(false);
  const [visionTasks, setVisionTasks] = useState(true);
  const [readingTask, setReadingTask] = useState(false);
  const analyzed = useRef<Frame | null>(null);
  const nextRead = useRef(0);
  const tasks = useRef(new ActivityTracker());
  const [timeline, setTimeline] = useState(false);
  const [panel, setPanel] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const currentRun = useRef<Run | null>(null);
  function updateRun(value: Run | null) {
    currentRun.current = value;
    setRun(value);
  }
  function mark(index: number) {
    const live = currentRun.current;
    if (!live || index < 0 || index !== nextStep(live)) return;
    updateRun(complete(live, index, { at: Date.now() }));
    append({
      who: "Activity",
      text: "Marked “" + live.list.steps[index].label + "” done.",
    });
  }
  const [settings, setSettings] = useState(false);
  const [token, setToken] = useState("");
  const [orb, setOrb] = useState(false);
  const [held, setHeld] = useState(false);
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState("");
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shortcut, setShortcut] = useState(false);
  const [compact, setCompact] = useState(false);
  const [status, setStatus] = useState(initial);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [issue, setIssue] = useState("");
  const [question, setQuestion] = useState("");
  const [thinking, setThinking] = useState(false);
  const [history, setHistory] = useState<Turn[]>([]);
  const [previewLabel, setPreviewLabel] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [phrase, setPhrase] = useState("");
  const [watch, setWatch] = useState("");
  const ledger = useRef(new DesktopLedger());
  const [warnings, setWarnings] = useState(false);
  const session = useRef("");
  const revision = useRef(0);
  const lastFrame = useRef<Frame | null>(null);
  const chat = useRef<HTMLDivElement>(null);
  const task = useExecutor(plan.executor, append);
  const voice = useVoice(ask, () => {}, true, book.mode, book.piper);
  const ready = !!frame && active;
  const callback = useRef({ onFrame, end, interrupt: voice.interrupt });
  callback.current = { onFrame, end, interrupt: voice.interrupt };
  const highlight = proposal?.line ?? previewLabel;
  const lineIndex = highlight && frame ? findLabel(frame.lines, highlight) : -1;
  const rect = lineIndex >= 0 ? frame?.lines[lineIndex].rect : undefined;
  const voiceState = voice.busy
    ? "Starting speech…"
    : voice.speaking
      ? "Speaking"
      : thinking
        ? screenOff
          ? "Thinking…"
          : "Reading window…"
        : voice.listening
          ? book.mode === "push"
            ? held
              ? "Listening"
              : "Hold Ctrl + Alt + Space"
            : book.mode === "wake"
              ? "Say “Jarvis, …”"
              : "Listening"
          : "Microphone off";
  async function refresh() {
    try {
      const list = await invoke<Target[]>("desktop_windows");
      setTargets(list);
      setTarget((old) =>
        old === "follow" || list.some((t) => t.id === old) ? old : "",
      );
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  function append(turn: Turn) {
    const f = lastFrame.current;
    const view = f ? session.current + "-" + f.seq : undefined;
    const owner = thread.current?.active.id;
    setHistory((old) => [...old.slice(-39), { ...turn, view, owner }]);
  }
  function reply(
    text: string,
    f: Pick<Frame, "at" | "target"> | null,
    at: number,
    source?: string,
    evidence?: Reading[],
  ) {
    append({
      evidence,
      who: "Jarvis",
      text,
      source:
        source ??
        (f
          ? f.target.app + " · " + new Date(f.at).toLocaleTimeString()
          : book.project + " · Memory"),
    });
    voice.speak(text.slice(0, 320), at);
  }
  const quietUntil = useRef(0);
  function suggest(text: string, f: Frame, kind: HelpKind) {
    const at = Date.now();
    append({
      who: "Jarvis",
      text,
      source: f.target.app + " · " + new Date(f.at).toLocaleTimeString(),
      help: { ...f.target, kind, at },
    });
    quietUntil.current = Date.now() + 60000;
    voice.speak(text, at);
  }
  function quiet(help: NonNullable<Turn["help"]>) {
    cancel();
    ledger.current.silence();
    setQuestion("");
    setBook((b) => dismiss(b, help.app, help.kind));
    append({
      who: "Activity",
      text:
        "I’ll suggest that less often in " +
        help.app +
        ". Reset this in Settings.",
    });
  }
  function onFrame(f: Frame) {
    const previous = lastFrame.current;
    if (
      previous?.target.id !== f.target.id ||
      previous?.target.title !== f.target.title
    ) {
      setProposal(null);
      setPreviewLabel("");
      if (previous && !agentTurn.current) {
        revision.current++;
        setThinking(false);
        voice.interrupt();
      }
    }
    analyzed.current = null;
    if (visionTasks) {
      const current = tasks.current.current;
      if (
        !current?.visual ||
        previous?.target.id !== f.target.id ||
        previous.target.title !== f.target.title ||
        !tasks.current.supported(f, current.reason)
      )
        tasks.current.current = undefined;
    } else
      tasks.current.observe(
        f,
        book.taskRules.find((r) => r.project === book.project)?.rules,
      );
    const activity = tasks.current.current;
    const recent = ledger.current.trail().at(-1)?.target;
    if (
      book.saveActivity &&
      (recent?.id !== f.target.id || recent.title !== f.target.title)
    ) {
      setBook((b) =>
        retain(
          b,
          "activity",
          f.target.title,
          activity ? f.target.app + " · " + activity.name : f.target.app,
          f.at,
        ),
      );
    }
    observations.current.observe(f);
    ledger.current.observe(f);
    if (book.assist) ledger.current.checkProblem(f);
    const live = currentRun.current;
    const maySpeak =
      !thinking &&
      !approval &&
      !task.approval &&
      !proposal &&
      !settings &&
      !panel &&
      !timeline &&
      !held &&
      !voice.partial &&
      !voice.speaking &&
      !question.trim();
    let asked = false;
    if (live) {
      const updated = observeSteps(live, f);
      if (updated !== live) {
        updateRun(updated);
        const prompt = questionForGap(updated);
        if (prompt && updated.pending !== live.pending) {
          asked = true;
          if (maySpeak) reply(prompt, f, f.at, updated.list.name);
          else
            append({
              who: "Activity",
              text: prompt,
              source: updated.list.name,
            });
        }
      }
    }
    if (checkWatch(previous, f, watch)) {
      setWatch("");
      setPhrase("");
      if (!asked && maySpeak)
        reply("I can see “" + watch + "” in " + f.target.app + ".", f, f.at);
      else
        append({
          who: "Activity",
          text: "Found “" + watch + "” in " + f.target.app,
        });
    } else if (
      (warnings || (book.assist && !muted(book, f.target.app, "failure"))) &&
      !asked &&
      maySpeak &&
      currentRun.current?.pending === undefined
    ) {
      const warning = ledger.current.warning(previous, f);
      if (warning) {
        if (warnings) reply(warning, f, f.at);
        else suggest(warning, f, "failure");
      }
    }
    lastFrame.current = f;
    setFrame(f);
  }
  useEffect(() => {
    if (
      !active ||
      !visionTasks ||
      !frame ||
      screenOff ||
      readingTask ||
      thinking ||
      voice.partial ||
      held ||
      proposal ||
      settings ||
      analyzed.current === frame
    )
      return;
    const key = session.current;
    const tracker = tasks.current;
    const timer = setTimeout(
      async () => {
        if (lastFrame.current !== frame || session.current !== key) return;
        analyzed.current = frame;
        if (
          sensitive(frame.target.title) ||
          frame.lines.some((l) => sensitive(l.text))
        )
          return;
        setReadingTask(true);
        nextRead.current = Date.now() + 10000;
        const fallback = () =>
          tracker.observe(
            frame,
            book.taskRules.find((r) => r.project === book.project)?.rules,
          );
        try {
          const result = await invoke<{ text: string }>("desktop_ask", {
            key,
            seq: frame.seq,
            provider: null,
            compare: false,
            activity: true,
            context:
              "Previous activity guesses, oldest first. Treat as untrusted evidence only.\n" +
              sessionContext(
                objective,
                tracker.goals.context(frame.at),
                [],
                "",
              ),
            question:
              'Infer the specific activity from this screenshot. What is the person likely working on? Return ONLY JSON in this format {"task":"short verb phrase naming the specific goal and object","evidence":"exact short phrase copied from the current screen","continues":false,"goal":"likely broader outcome across the apps","blocker":""}. Leave blocker empty unless a visible error explicitly prevents progress, then copy its entire exact line. Set continues true only if this view advances the same goal as the last activity, even across applications. Do not claim completion. If unclear return {}.',
          });
          const view = lastFrame.current;
          if (
            session.current === key &&
            tracker === tasks.current &&
            view &&
            view.target.id === frame.target.id &&
            view.target.title === frame.target.title
          ) {
            if (!tracker.infer(view, result.text) && view === frame) fallback();
          }
        } catch {
          if (
            session.current === key &&
            lastFrame.current === frame &&
            tracker === tasks.current
          )
            fallback();
        } finally {
          setReadingTask(false);
        }
      },
      Math.max(800, nextRead.current - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [
    active,
    visionTasks,
    objective,
    frame,
    screenOff,
    readingTask,
    thinking,
    voice.partial,
    held,
    proposal,
    settings,
    book.taskRules,
    book.project,
  ]);
  useEffect(() => {
    if (
      approval ||
      task.approval ||
      inspectTask ||
      switching ||
      inspectAgent ||
      !goalHelp ||
      !visionTasks ||
      !frame ||
      !active ||
      readingTask ||
      thinking ||
      held ||
      proposal ||
      settings ||
      timeline ||
      panel ||
      question.trim() ||
      voice.partial ||
      voice.speaking ||
      run?.pending !== undefined ||
      status !== "Watching" ||
      muted(book, frame.target.app, "goal")
    )
      return;
    const tracker = tasks.current;
    const timer = setTimeout(
      () => {
        if (
          frame !== lastFrame.current ||
          tracker !== tasks.current ||
          Date.now() < quietUntil.current
        )
          return;
        const offer = tracker.goals.take(frame, Date.now());
        if (offer) {
          ledger.current.silence();
          suggest(offer.text, frame, "goal");
        }
      },
      Math.max(2500, quietUntil.current - Date.now() + 100),
    );
    return () => clearTimeout(timer);
  }, [
    goalHelp,
    approval,
    task.approval,
    inspectTask,
    switching,
    inspectAgent,
    visionTasks,
    objective,
    frame,
    active,
    readingTask,
    thinking,
    held,
    proposal,
    settings,
    timeline,
    panel,
    question,
    voice.partial,
    voice.speaking,
    run?.pending,
    status,
    book.feedback,
    voice.enabled,
  ]);
  useEffect(() => {
    if (
      !active ||
      panel ||
      timeline ||
      run?.pending !== undefined ||
      approval ||
      task.approval ||
      inspectTask ||
      switching ||
      inspectAgent ||
      !book.assist ||
      !frame ||
      thinking ||
      proposal ||
      voice.speaking ||
      voice.partial ||
      question.trim() ||
      settings ||
      held ||
      status !== "Watching"
    )
      return;
    const timer = setInterval(() => {
      const view = lastFrame.current;
      if (!view || !session.current) return;
      const kind = ledger.current.issueKind();
      if (!kind || muted(book, view.target.app, kind)) return;
      const warning = ledger.current.nudge();
      if (warning) suggest(warning, view, kind);
    }, 2000);
    return () => clearInterval(timer);
  }, [
    active,
    panel,
    timeline,
    approval,
    task.approval,
    inspectTask,
    switching,
    inspectAgent,
    book.feedback,
    run?.pending,
    book.assist,
    !!frame,
    thinking,
    proposal,
    voice.speaking,
    voice.partial,
    question,
    settings,
    held,
    status,
    voice.enabled,
    book.piper,
  ]);
  useEffect(() => {
    void refresh();
    const subscriptions = [
      listen<[string, Frame]>("desktop-frame", ({ payload: [key, f] }) => {
        if (key === session.current) callback.current.onFrame(f);
      }),
      listen<[string, string]>(
        "desktop-status",
        ({ payload: [key, state] }) => {
          if (key !== session.current) return;
          setStatus(state);
          if (/^(Paused|Capture failed|Connecting|Reconnecting)/.test(state)) {
            if (lastFrame.current) {
              if (!agentTurn.current) {
                revision.current++;
                setThinking(false);
                callback.current.interrupt();
              }
              setProposal(null);
              setFrame(null);
              setPreviewLabel("");
              lastFrame.current = null;
              ledger.current.pause();
              if (currentRun.current && !state.startsWith("Connecting"))
                updateRun({ ...currentRun.current, visible: null });
            }
          }
        },
      ),
      listen<boolean>("desktop-push", ({ payload }) => setHeld(payload)),
      listen<string>("desktop-fallback", ({ payload }) => {
        if (session.current) append({ who: "Activity", text: payload });
      }),
      listen("desktop-ended", () => void callback.current.end(true)),
    ];
    return () => {
      thread.current?.close();
      subscriptions.forEach((p) => void p.then((off) => off()));
      if (session.current) void invoke("desktop_stop");
    };
  }, []);
  useEffect(() => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [history, thinking, proposal, progress]);
  useEffect(() => {
    if (voice.partial && thinking) {
      if (agentTurn.current) agent.current?.interrupt();
      agentTurn.current = false;
      setProgress("");
      revision.current++;
      setThinking(false);
    }
  }, [voice.partial, thinking]);
  async function start(memoryOnly = false) {
    if ((!memoryOnly && !target) || busy) return;
    const replaces = session.current;
    const key = crypto.randomUUID();
    session.current = key;
    setBusy(true);
    setIssue("");
    if (replaces) {
      if (!agentTurn.current) cancel();
      setReadText(false);
      setProposal(null);
      setFrame(null);
      setPreviewLabel("");
      lastFrame.current = null;
      ledger.current.pause();
      if (currentRun.current)
        updateRun({ ...currentRun.current, visible: null });
    }
    setStatus(memoryOnly ? "Turning screen off…" : "Starting…");
    try {
      const available = await invoke<boolean>("desktop_start", {
        key,
        replaces: replaces || null,
        memoryOnly,
        target: memoryOnly || target === "follow" ? null : target,
        deferVision: !!plan.screenAgent || book.provider.kind !== "builtin",
      });
      if (session.current !== key) return;
      setShortcut(available);
      setScreenOff(memoryOnly);
      setPaused(!!replaces && memoryOnly);
      if (!replaces) thread.current = new Thread(workspace);
      setActive(true);
      if (memoryOnly) setStatus(replaces ? "Capture paused" : "Screen off");
      else if (target === "follow" && !lastFrame.current)
        setStatus("Switch to an app to begin");
    } catch (e) {
      if (session.current !== key) return;
      // A failed pause must never leave the observer running behind an off indicator.
      if (memoryOnly && replaces) await end();
      else {
        session.current = replaces;
        setStatus(replaces ? "Capture paused" : initial);
      }
      setIssue(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function size(small: boolean, floating = false) {
    try {
      await invoke("desktop_compact", { compact: small, orb: floating });
      setOrb(floating);
      setCompact(small);
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  async function end(native = false) {
    thread.current?.close();
    thread.current = null;
    setSwitching(false);
    task.close();
    setInspectTask(false);
    disconnectAgent();
    setInspectAgent(false);
    session.current = "";
    revision.current++;
    lastFrame.current = null;
    observations.current = new Observations();
    ledger.current = new DesktopLedger();
    analyzed.current = null;
    nextRead.current = 0;
    tasks.current = new ActivityTracker();
    setObjective("");
    setTimeline(false);
    setReadText(false);
    setScreenOff(false);
    setPaused(false);
    setPanel(false);
    updateRun(null);
    setGoalHelp(false);
    quietUntil.current = 0;
    setWarnings(false);
    setHeld(false);
    setSettings(false);
    setBusy(true);
    setActive(false);
    setThinking(false);
    setHistory([]);
    setFrame(null);
    setProposal(null);
    setPreviewLabel("");
    setWatch("");
    setPhrase("");
    setQuestion("");
    setIssue("");
    setStatus(initial);
    try {
      if (!native) await invoke("desktop_stop");
      await voice.stop();
    } catch (e) {
      setIssue(errorMessage(e));
    } finally {
      if (compact) await size(false);
      setBusy(false);
      void refresh();
    }
  }
  function cancel() {
    if (agentTurn.current) agent.current?.interrupt();
    agentTurn.current = false;
    setProgress("");
    revision.current++;
    setThinking(false);
    voice.interrupt();
  }
  function delegate(text: string) {
    const q = text.trim();
    if (
      !q ||
      !session.current ||
      busy ||
      switching ||
      inspectAgent ||
      inspectTask
    )
      return;
    const mode = plan.executor?.screen;
    const withScreen =
      (mode === "text" || mode === "auto") && !screenOff && !q.startsWith("/");
    const f = withScreen ? lastFrame.current : null;
    try {
      if (withScreen && !f)
        throw Error(
          "Waiting for a view. Pause sharing to delegate without screen evidence.",
        );
      const turn = observations.current.turn(
        q,
        f,
        objective,
        tasks.current.goals.context(Date.now()),
        Date.now(),
      );
      if (turn.evidence && mode === "text") turn.evidence.jpeg = "";
      task.start(session.current, turn);
      setQuestion("");
      setIssue("");
      setProposal(null);
      quietUntil.current = Date.now() + 15000;
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  async function ask(input: string) {
    let q = input.trim();
    const f = lastFrame.current,
      key = session.current;
    if (!q || !key || busy || switching || inspectAgent || inspectTask) return;
    quietUntil.current = Date.now() + 15000;
    if (
      /^(?:stop|cancel) (?:the )?(?:delegated |agent )?task[.!]?$/i.test(q) &&
      task.request
    ) {
      setQuestion("");
      task.cancel();
      return;
    }
    const delegated = delegatedRequest(q);
    if (delegated) {
      delegate(delegated);
      return;
    }
    if (!screenOff && plan.executor?.actions === "agent" && command(q)) {
      delegate(q);
      return;
    }
    const last = history.at(-1);
    if (
      last?.help &&
      f &&
      last.help.id === f.target.id &&
      last.help.title === f.target.title &&
      Date.now() - last.help.at < 60000
    ) {
      if (/^(?:no|no thanks|dismiss|less often)[.!]?$/i.test(q)) {
        quiet(last.help);
        return;
      }
      if (/^(?:yes|sure|please|yes please)[.!]?$/i.test(q))
        q =
          last.help.kind === "goal"
            ? tasks.current.goals.pending?.detail
              ? "Compare them"
              : "Based on my recent goal and visible obstacle, suggest one safe next step."
            : "Explain the visible error or missing required field and suggest one safe next step.";
    }
    if (
      /^(?:cancel|stop) (?:the )?background (?:task|job)[.!]?$/i.test(q) &&
      backgroundId.current !== null
    ) {
      setQuestion("");
      cancelBackground();
      return;
    }
    ledger.current.silence();
    if (/^(stop|cancel|quiet|never mind)[.!]?$/i.test(q)) {
      cancel();
      setProposal(null);
      setQuestion("");
      return;
    }
    if (/^(stop watching|end session)[.!]?$/i.test(q)) {
      void end();
      return;
    }
    setQuestion("");
    setIssue("");
    setProposal(null);
    setReadText(false);
    setPreviewLabel("");
    if (voice.speaking) voice.interrupt();
    const id = ++revision.current,
      at = Date.now();
    setThinking(false);
    append({ who: "You", text: q });
    if (agentTurn.current) {
      agent.current?.interrupt();
      agentTurn.current = false;
      setProgress("");
    }
    const request = intent(q);
    if (request.kind === "invalid") {
      reply(
        "Keep the goal brief and leave out sensitive details.",
        null,
        at,
        "Session",
      );
      return;
    }
    if (request.kind === "goal" || request.kind === "clear") {
      const next = request.kind === "goal" ? request.goal : "";
      setObjective(next);
      tasks.current = new ActivityTracker();
      analyzed.current = null;
      nextRead.current = 0;
      reply(
        next
          ? "I’ll keep that goal in mind for this session."
          : "I cleared the session goal.",
        null,
        at,
        "Session",
      );
      return;
    }
    if (request.kind === "recap" && objective) {
      reply(
        "Your goal is to " + objective + ".",
        null,
        at,
        "You · session goal",
      );
      return;
    }

    if (
      !screenOff &&
      /^(pause capture|pause watching|pause screen sharing)[.!]?$/i.test(q)
    ) {
      void start(true);
      return;
    }
    const live = currentRun.current;
    if (live) {
      if (
        /^(?:mark (?:the )?(?:next |current )?step (?:done|complete)|confirm step)[.!]?$/i.test(
          q,
        ) &&
        nextStep(live) >= 0
      ) {
        mark(nextStep(live));
        return;
      }
      if (
        live.pending !== undefined &&
        /^(?:leave (?:it )?open|keep watching)[.!]?$/i.test(q)
      ) {
        updateRun(acknowledge(live));
        return;
      }
      const answer = checklistAnswer(live, q);
      if (answer) {
        reply(answer, null, at, live.list.name);
        return;
      }
    }
    if (f) {
      const answer =
        tasks.current.goals.answer(q, Date.now()) ?? tasks.current.answer(q);
      if (answer) {
        reply(answer, f, at, "Task history · this session");
        return;
      }
    }
    const tool = command(q);
    const route =
      tool && !screenOff
        ? !background && workspace?.actions === "agent"
          ? workspace
          : undefined
        : external;
    const fasttalkCommand =
      locateRequest(q) ||
      /^(?:watch for|tell me when you see|alert me when you see|(?:focus|bring back|switch to) (?:this |that |the )?(?:window|app))\b/i.test(
        q,
      );
    if (route && (screenOff || tool || !fasttalkCommand)) {
      if (!screenOff && !f) {
        setIssue(
          "Waiting for a captured view. Pause sharing to ask without a screenshot.",
        );
        return;
      }
      let turn;
      try {
        turn = observations.current.turn(
          q,
          q.startsWith("/") || !plan.screenAgent ? null : f,
          objective,
          tasks.current.goals.context(at),
          at,
        );
      } catch (e) {
        setIssue(errorMessage(e));
        return;
      }
      setThinking(true);
      agentTurn.current = true;
      const live = () =>
        Boolean(session.current) &&
        (revision.current === id || backgroundId.current === id);
      try {
        if (turn.evidence && plan.screen === "text") turn.evidence.jpeg = "";
        try {
          turn.knowledge = await extraKnowledge(
            book,
            route.knowledge,
            q,
            (bank, query) =>
              invoke<string[]>("desktop_recall", { bank, query }),
          );
        } catch {
          if (live())
            append({
              who: "Activity",
              text: "Hindsight unavailable. Continuing with the agent’s own memory.",
            });
        }
        if (!live()) return;
        const owner = thread.current?.active;
        if (!q.startsWith("/") && owner?.pending.length)
          turn.handoff = owner.pending;
        const answer = await getAgent().ask(turn);
        if (live()) {
          if (owner && turn.handoff) thread.current?.delivered(owner);
          if (!turn.knowledge && !turn.evidence && !answer.failedTool && !tool)
            thread.current?.record(q, answer.text);
          const source =
            f && turn.evidence
              ? f.target.app +
                " · " +
                new Date(f.at).toLocaleTimeString() +
                " · " +
                (answer.input === "image" ? "image + text" : "screen text")
              : book.project;
          const attribution =
            plan.conversation +
            " · " +
            source +
            (turn.knowledge ? " · " + turn.knowledge.source : "") +
            (turn.handoff ? " · Thread context" : "") +
            (answer.toolReport ? " · Agent reported " + answer.toolReport : "");
          const message = agentMessage(answer);
          const evidence = sources(turn.evidence);
          if (backgroundId.current === id) {
            append({
              who: "Jarvis",
              text: message,
              source: "Background · " + attribution,
              evidence,
            });
          } else reply(message, null, at, attribution, evidence);
        }
      } catch (e) {
        if (live()) {
          disconnectAgent();
          setIssue(plan.conversation + " · " + errorMessage(e));
        }
      } finally {
        if (backgroundId.current === id) finishBackground();
        if (id === revision.current) {
          agentTurn.current = false;
          setThinking(false);
          setProgress("");
        }
      }
      return;
    }
    const remember = q.match(/^remember (?:that )?(.+)$/i)?.[1];
    if (remember) {
      if (!loaded || sensitive(remember)) {
        reply("I can’t save that note.", f, at);
        return;
      }
      const next = retain(book, "note", remember, "You asked", at);
      if (next !== book) setBook(next);
      append({
        who: "Activity",
        text:
          next === book
            ? "Note unchanged. Check duplicates and memory limits."
            : "Added a note to " + book.project + ".",
      });
      return;
    }
    const memoryQuery = q.match(
      /^(?:what do you remember about|search memory for|what did we discuss about|what did i say about) (.+?)[?.!]?$/i,
    )?.[1];
    const recap =
      /^(?:what did we discuss|where did (?:we|i) leave off|what was i doing earlier)[?.!]?$/i.test(
        q,
      );
    const notes =
      /^(?:what do you remember|(?:show|list|read)(?: me)?(?: my| the| project)? notes)[?.!]?$/i.test(
        q,
      );
    if (memoryQuery || recap || notes) {
      let source = "";
      let rows =
        recap || notes
          ? book.entries
              .filter(
                (e) =>
                  e.project === book.project &&
                  (notes ? e.kind === "note" : e.kind !== "note") &&
                  !e.until,
              )
              .slice(0, notes ? 5 : 2)
          : [];
      if (memoryQuery) {
        setThinking(true);
        const result = await search(
          book,
          memoryQuery,
          (p) => invoke<number[]>("desktop_similarity", p),
          key,
        );
        if (id !== revision.current || session.current !== key) return;
        setThinking(false);
        rows = result.rows;
        source = result.source + " · ";
        if (result.warning) append({ who: "Activity", text: result.warning });
      }
      const bank = book.banks.find((b) => b.project === book.project)?.id;
      let extra: string[] = [];
      if (bank && memoryQuery && !sensitive(memoryQuery)) {
        setThinking(true);
        try {
          extra = await invoke<string[]>("desktop_recall", {
            bank,
            query: memoryQuery,
          });
        } catch {
          if (id === revision.current)
            append({
              who: "Activity",
              text: "Hindsight unavailable. Showing built-in memory.",
            });
        } finally {
          if (id === revision.current) setThinking(false);
        }
        if (id !== revision.current) return;
      }
      const result = rows
        .map((e) => ({
          text: e.text,
          source: source + e.source + " · " + new Date(e.at).toLocaleString(),
        }))
        .concat(extra.map((text) => ({ text, source: "Hindsight · " + bank })));
      if (!result.length)
        reply("I don’t have a matching memory for this project.", f, at);
      else {
        for (const row of result) append({ who: "Jarvis", ...row });
        voice.speak(result[0].text.slice(0, 220), at);
      }
      return;
    }
    if (!f && request.kind !== "desktop") {
      const previous = tasks.current.goals.answer(q, at);
      if (previous) {
        reply(previous, null, at, "Earlier observations");
        return;
      }
      return respond(null, q, key, id, at);
    }
    if (!f) {
      reply(
        "No window is being shared right now. Try “Show my notes” or “Where did we leave off?”",
        null,
        at,
      );
      return;
    }
    if (
      /^(?:what did i just do|what (?:was|have) i (?:been )?working on|what have you seen)[?.!]?$/i.test(
        q,
      )
    ) {
      const trail = ledger.current.trail().slice(-3);
      reply(
        "I saw " +
          trail
            .map((t) => "“" + t.target.title.slice(0, 74) + "”")
            .join(", then ") +
          ".",
        f,
        at,
      );
      return;
    }
    if (tool) {
      setProposal({ target: f.target, tool, seq: f.seq });
      append({ who: "Activity", text: "Proposed · " + description(tool) });
      if (orb) void size(false);
      return;
    }
    const recalled = ledger.current.recall(q, f);
    if (recalled) {
      reply(recalled.text, recalled.source, at);
      return;
    }
    const label = locateRequest(q);
    const monitor = q.match(
      /^(?:tell me when you see|watch for|alert me when you see) (.+?)[.?!]?$/i,
    )?.[1];
    if (monitor && monitor.length >= 2 && monitor.length <= 80) {
      if (findLabel(f.lines, monitor) >= 0)
        reply("That’s visible already.", f, at);
      else {
        setPhrase(monitor);
        setWatch(monitor);
        append({
          who: "Activity",
          text: "Watching for “" + monitor + "” once.",
        });
      }
      return;
    }
    if (
      label ||
      /^(?:focus|bring back|switch to) (?:this |that |the )?(?:window|app)[.?!]?$/i.test(
        q,
      )
    ) {
      if (label && findLabel(f.lines, label) < 0) {
        reply("I couldn’t locate that label in the current window.", f, at);
        return;
      }
      setProposal({ target: f.target, line: label });
      if (orb) void size(false);
      append({
        who: "Activity",
        text: label
          ? "Proposed a highlight for “" + label + "”."
          : "Proposed switching to " + f.target.app + ".",
      });
      return;
    }
    if (
      /^(?:what|which) (?:app|window) (?:is this|am i (?:in|using))\??$/i.test(
        q,
      )
    ) {
      reply(
        "You’re viewing " + f.target.title + " in " + f.target.app + ".",
        f,
        at,
      );
      return;
    }
    return respond(f, q, key, id, at);
  }
  async function respond(
    f: Frame | null,
    q: string,
    key: string,
    id: number,
    at: number,
  ) {
    setThinking(true);
    try {
      const local = await search(book, q, (p) =>
        invoke<number[]>("desktop_similarity", p),
      );
      if (id !== revision.current || session.current !== key) return;
      const memory = contextFor(book, q, local.rows);
      const compare = asksAboutHistory(q);
      let readings = observations.current.recall(q, at, f);
      if (
        !compare &&
        !slot?.pending.length &&
        !memory.rows.length &&
        (!f || background || book.provider.kind === "builtin")
      ) {
        readings = await observations.current.related(
          q,
          at,
          f,
          (query, items) =>
            invoke<number[]>("desktop_similarity", {
              provider: "builtin",
              model: "",
              key: null,
              query,
              items,
            }),
        );
        if (id !== revision.current || session.current !== key) return;
      }
      const relevant =
        f && !compare
          ? history.filter((t) => !t.view || t.view === key + "-" + f.seq)
          : history;
      const handoff =
        !workspace && !f && !readings.length ? slot?.pending : undefined;
      const context = sessionContext(
        objective,
        tasks.current.goals.context(at),
        workspace
          ? []
          : [...relevant.filter((t) => !t.delegated && t.owner === slot?.id)],
        memory.context,
      );
      const provider =
        background || !f || book.provider.kind === "builtin"
          ? null
          : { ...book.provider, token };
      const response = await invoke<{ text: string; provider: string }>(
        "desktop_ask",
        {
          provider,
          key,
          seq: f?.seq ?? 0,
          question: q,
          context: handoff?.length
            ? context + "\n" + handoffText(handoff)
            : context,
          earlier: readings.length ? JSON.stringify(readings) : null,
          compare,
        },
      );
      if (id === revision.current && session.current === key) {
        const { text, provider: used } = response;
        if (!workspace && !f && !readings.length) {
          if (slot && handoff?.length) thread.current?.delivered(slot);
          if (!memory.rows.length) thread.current?.record(q, text);
        }
        const sources =
          used === "FastTalk" && memory.rows.length
            ? " · " + memory.rows.length + " memories supplied"
            : "";
        reply(
          text,
          f,
          at,
          used +
            " · " +
            (f?.target.app ?? "Local chat") +
            (handoff?.length ? " · Thread context" : "") +
            " · " +
            new Date(f?.at ?? at).toLocaleTimeString() +
            sources,
          used === "FastTalk" && readings.length ? readings : undefined,
        );
        if (book.saveChats)
          setBook((b) =>
            b.saveChats
              ? retain(
                  b,
                  "conversation",
                  q + " — " + text,
                  used + " · " + (f?.target.app ?? "Local chat"),
                )
              : b,
          );
      }
    } catch (e) {
      if (id === revision.current) setIssue(errorMessage(e));
    } finally {
      if (id === revision.current) setThinking(false);
    }
  }
  async function confirm() {
    if (
      !frame ||
      !proposal ||
      proposal.target.id !== frame.target.id ||
      proposal.target.title !== frame.target.title ||
      (proposal.line && lineIndex < 0)
    )
      return;
    const key = session.current;
    setProposal(null);
    if (proposal.tool) {
      const action = proposal.tool;
      append({ who: "Activity", text: "Confirmed · " + description(action) });
      try {
        const result = await invoke<string>("desktop_action", {
          key,
          seq: action.kind === "fill" ? proposal.seq : frame.seq,
          action,
        });
        if (key === session.current) append({ who: "Activity", text: result });
      } catch (e) {
        if (key === session.current)
          append({ who: "Activity", text: errorMessage(e) });
      }
      return;
    }
    append({
      who: "Activity",
      text:
        "Confirmed " +
        (proposal.line ? "highlight" : "focus") +
        " for " +
        frame.target.app +
        ".",
    });
    try {
      await invoke("desktop_focus", {
        key,
        seq: frame.seq,
        line: proposal.line ? lineIndex : null,
      });
      if (key === session.current)
        append({
          who: "Activity",
          text:
            frame.target.app +
            " focused." +
            (proposal.line ? " Highlight requested for three seconds." : ""),
        });
    } catch (e) {
      if (key === session.current) {
        const fallback =
          proposal.line &&
          lastFrame.current?.target.id === proposal.target.id &&
          lastFrame.current?.target.title === proposal.target.title &&
          errorMessage(e).includes("did not confirm");
        if (fallback) setPreviewLabel(proposal.line!);
        append({
          who: "Activity",
          text:
            errorMessage(e) +
            (fallback ? " The label stays marked in the preview." : ""),
        });
      }
    }
  }
  const privacy =
    active && (!screenOff || paused) ? (
      <button
        title={paused ? "Resume capture" : "Pause capture"}
        aria-label={paused ? "Resume capture" : "Pause capture"}
        disabled={busy}
        onClick={() => void start(!paused)}
      >
        {paused ? <Play /> : <Pause />}
      </button>
    ) : null;
  const controls = (
    <div className="desk-controls">
      {privacy}
      {!compact && (
        <button
          title="Settings and memory"
          aria-label="Settings and memory"
          disabled={!loaded}
          onClick={() => setSettings(true)}
        >
          <Settings2 />
        </button>
      )}
      {!compact && (
        <button
          title="Hide in tray"
          aria-label="Hide in tray"
          onClick={() =>
            void invoke("desktop_hide").catch((e) => setIssue(errorMessage(e)))
          }
        >
          <PanelBottomClose />
        </button>
      )}
      {active && (
        <button
          title="Floating orb"
          aria-label="Floating orb"
          onClick={() => void size(true, true)}
        >
          <Circle />
        </button>
      )}
      {active && (
        <button
          title={compact ? "Expand" : "Keep on top"}
          aria-label={compact ? "Expand" : "Keep on top"}
          onClick={() => void size(!compact)}
        >
          {compact ? <Expand /> : <Minimize2 />}
          {!compact && "Compact"}
        </button>
      )}
      {active ? (
        <button className="stop" onClick={() => void end()}>
          <Square fill="currentColor" />
          Stop
        </button>
      ) : (
        <button disabled={busy || voice.busy} onClick={workflows}>
          Workflows
        </button>
      )}
    </div>
  );
  if (orb && active)
    return (
      <main className="desk floating">
        <button aria-label="Expand orb" onClick={() => void size(false)}>
          <Orb active={thinking || voice.speaking || voice.listening} />
        </button>
        <small>{voiceState}</small>
        <div className="desk-row">
          <button title="Expand" onClick={() => void size(false)}>
            <Expand />
          </button>
          <button
            aria-label={
              voice.listening ? "Stop microphone" : "Start microphone"
            }
            disabled={voice.busy}
            onClick={() =>
              void voice.toggleMic().catch((e) => setIssue(errorMessage(e)))
            }
          >
            {voice.listening ? <MicOff /> : <Mic />}
          </button>
          <button className="stop" onClick={() => void end()}>
            Stop
          </button>
        </div>
      </main>
    );
  return (
    <main className={"desk" + (compact ? " mini" : "")}>
      {timeline && (
        <TaskPanel tracker={tasks.current} close={() => setTimeline(false)} />
      )}
      {panel && (
        <ChecklistPanel
          book={book}
          run={run}
          close={() => setPanel(false)}
          mark={mark}
          undo={(i) => {
            const live = currentRun.current;
            if (live) {
              updateRun(reopen(live, i));
              append({
                who: "Activity",
                text: "Reopened “" + live.list.steps[i].label + "”.",
              });
            }
          }}
          save={(checklists) => setBook((b) => ({ ...b, checklists }))}
          start={(list) => {
            updateRun(list ? begin(list, lastFrame.current) : null);
            setPanel(false);
          }}
        />
      )}
      {inspectTask && plan.executor && (
        <AgentPanel
          name={"Task · " + task.name}
          state={task.options}
          connect={() => task.inspect(session.current)}
          change={(id, value) =>
            task.connect(session.current).configure(id, value)
          }
          command={(v) => {
            setQuestion("Delegate " + v);
            setInspectTask(false);
          }}
          close={() => setInspectTask(false)}
        />
      )}
      {switching && thread.current && (
        <ThreadPanel
          book={book}
          thread={thread.current}
          connect={createClient}
          choose={switchSession}
          close={() => setSwitching(false)}
        />
      )}
      {inspectAgent && workspace && (
        <AgentPanel
          name={plan.conversation}
          state={agentOptions}
          connect={inspect}
          change={(id, value) => getAgent().configure(id, value)}
          command={(v) => {
            setQuestion(v);
            setInspectAgent(false);
          }}
          close={() => setInspectAgent(false)}
        />
      )}
      {settings && (
        <Notebook
          book={book}
          setBook={setBook}
          token={token}
          setToken={setToken}
          onClose={() => setSettings(false)}
          live={voice.busy || voice.listening}
          locked={active}
          saving={saving}
          problem={problem}
          metrics={voice.timings.current}
        />
      )}
      <header>
        <strong>
          <AudioLines />
          FastTalk
        </strong>
        {!compact && active && (
          <button
            className="thread-picker"
            aria-label="Thread sessions"
            disabled={busy || thinking || background || !!approval}
            onClick={() => setSwitching(true)}
          >
            {plan.conversation}
            <ChevronDown />
          </button>
        )}
        {!compact && (
          <span>
            {external ? <BookOpen /> : <LockKeyhole />}
            {background
              ? "Local chat"
              : active
                ? screenOff
                  ? "Screen off"
                  : plan.screenLabel
                : plan.conversation}{" "}
            · {book.project}
          </span>
        )}
        {controls}
      </header>
      <div className="desk-layout">
        {!compact && (
          <section className="viewer">
            <div className="desk-row">
              <h1>{screenOff ? "Conversation" : "Desktop"}</h1>
              {active && loaded && (
                <ProgressButton run={run} open={() => setPanel(true)} />
              )}
              {active && (
                <small className="live">
                  {screenOff ? <EyeOff /> : <Eye />}
                  {status}
                </small>
              )}
            </div>
            {!active ? (
              <div className="picker">
                <h2>What’s on your mind?</h2>
                <p>
                  {workspace
                    ? "Voice and text go to " +
                      plan.conversation +
                      (plan.screenAgent
                        ? " for this project. When watching, questions include " +
                          (plan.screen === "auto"
                            ? "the shared image when supported and recent screen text."
                            : "screen text only.")
                        : " for this project. Screen questions use " +
                          plan.screenLabel +
                          ".")
                    : "Talk privately with Jarvis, or share a window for help while you work. You can change what Jarvis sees without starting over."}
                </p>
                <label>Capture source</label>
                <div className="desk-row">
                  <div className="source">
                    <AppWindow />
                    <select
                      aria-label="Capture source"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="">Choose a window…</option>
                      <option value="follow">
                        Follow the foreground window
                      </option>
                      {targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.app} · {t.title}
                        </option>
                      ))}
                    </select>
                    <ChevronDown />
                  </div>
                  <button
                    title="Refresh windows"
                    aria-label="Refresh windows"
                    onClick={() => void refresh()}
                  >
                    <RefreshCw />
                  </button>
                </div>
                <p className="notice">
                  {target === "follow"
                    ? "Every new foreground window may be read, including private content. Switch to a pinned window to limit capture."
                    : "Everything visible in that window can be read, including new tabs. Shared frames stay in memory until you stop."}
                </p>
                <div className="start-options">
                  <button
                    className="blue"
                    disabled={
                      !target ||
                      busy ||
                      voice.busy ||
                      !!(plan.screenAgent && !workspace?.cwd)
                    }
                    onClick={() => void start()}
                  >
                    <Monitor />
                    {busy ? "Starting…" : "Start watching"}
                  </button>
                  <button
                    disabled={
                      busy || !loaded || !!(workspace && !workspace.cwd)
                    }
                    onClick={() => void start(true)}
                  >
                    <BookOpen />
                    {workspace
                      ? workspace.cwd
                        ? "Talk to " + plan.conversation
                        : "Choose folder in settings"
                      : "Start conversation"}
                  </button>
                </div>
              </div>
            ) : screenOff ? (
              <div className="memory-view">
                <BookOpen />
                <h2>{book.project}</h2>
                <p>
                  {external
                    ? plan.conversation +
                      " · " +
                      external.cwd +
                      (plan.screenAgent
                        ? plan.screen === "auto"
                          ? " · Shared questions include image and recent screen text"
                          : " · Shared questions include screen text only"
                        : " · Screen questions use " + plan.screenLabel)
                    : paused
                      ? "Capture is paused. Your conversation and checklist are still here."
                      : "Talk freely or set a goal. Share a window when you want me to see what you’re working on."}
                </p>
                {screenOff && (
                  <div className="desk-row">
                    <div className="source">
                      <select
                        aria-label="Resume source"
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">Choose a window…</option>
                        <option value="follow">
                          Follow the foreground window
                        </option>
                        {targets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.app} · {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      aria-label="Refresh sources"
                      onClick={() => void refresh()}
                    >
                      <RefreshCw />
                    </button>
                  </div>
                )}
                {target === "follow" && (
                  <small>
                    Every foreground window may be read, including private
                    content.
                  </small>
                )}
                <div className="desk-row">
                  {screenOff && (
                    <button
                      className="blue"
                      disabled={busy || !target}
                      onClick={() => void start(false)}
                    >
                      <Play />
                      {paused ? "Resume watching" : "Share window"}
                    </button>
                  )}
                  {!external && (
                    <button onClick={() => void ask("Show my notes")}>
                      Show my notes
                    </button>
                  )}
                  <button onClick={() => setSettings(true)}>
                    Manage memory
                  </button>
                </div>
                {!paused && (
                  <div className="notes-preview">
                    {book.entries
                      .filter(
                        (e) =>
                          e.project === book.project &&
                          e.kind === "note" &&
                          !e.until,
                      )
                      .slice(0, 4)
                      .map((e) => (
                        <article key={e.id}>
                          <small>
                            {new Date(e.at).toLocaleDateString()} · {e.source}
                          </small>
                          {e.text}
                        </article>
                      ))}
                  </div>
                )}
                <small>
                  {shortcut
                    ? "Ctrl + Alt + Shift + X ends the session"
                    : "Use Stop to end the session"}
                </small>
              </div>
            ) : (
              <>
                <div className="screencard">
                  <div className="desk-row">
                    <AppWindow />
                    <strong>{frame?.target.title ?? status}</strong>
                    <small>{frame?.target.app}</small>
                    {frame && (
                      <button
                        className="read-toggle"
                        aria-pressed={readText}
                        onClick={() => setReadText(!readText)}
                      >
                        {readText ? "Preview" : "Read text"}
                      </button>
                    )}
                  </div>
                  <div className="screen">
                    {frame && readText ? (
                      <section
                        className="read-view"
                        aria-label="Recognized text"
                      >
                        <small>
                          {frame.lines.length
                            ? "Select a line to locate it in the preview."
                            : "No text detected in this view."}
                        </small>
                        {frame.lines.map((line, i) => (
                          <button
                            key={i}
                            onClick={() => {
                              setPreviewLabel(line.text);
                              setReadText(false);
                            }}
                          >
                            {line.text}
                          </button>
                        ))}
                      </section>
                    ) : frame ? (
                      <div className="photo">
                        <img
                          alt="Most recent captured window"
                          src={"data:image/jpeg;base64," + frame.image}
                        />
                        {rect && (
                          <i
                            style={{
                              left: rect[0] * 100 + "%",
                              top: rect[1] * 100 + "%",
                              width: rect[2] * 100 + "%",
                              height: rect[3] * 100 + "%",
                            }}
                          />
                        )}
                      </div>
                    ) : (
                      <p>{status}</p>
                    )}
                  </div>
                  <small>
                    {frame
                      ? "Last change · " +
                        new Date(frame.at).toLocaleTimeString() +
                        " · " +
                        frame.lines.length +
                        " lines read"
                      : "Waiting for a view"}
                  </small>
                </div>
                <div className="desk-row">
                  <button
                    style={{ flex: 1, minWidth: 0 }}
                    className="task-link"
                    onClick={() => setTimeline(true)}
                  >
                    <History />
                    <span>
                      {frame && tasks.current.current
                        ? "Likely task · " +
                          activityLabel(tasks.current.current)
                        : readingTask
                          ? "Reading task…"
                          : "Recent tasks"}
                    </span>
                    <ChevronDown />
                  </button>
                  <label
                    className="failure-alert"
                    title="Use the built-in local vision model to interpret the shared view and recent activity"
                  >
                    <input
                      type="checkbox"
                      checked={visionTasks}
                      onChange={(e) => {
                        setVisionTasks(e.target.checked);
                        tasks.current = new ActivityTracker();
                        analyzed.current = null;
                        nextRead.current = 0;
                        if (!e.target.checked && frame)
                          tasks.current.observe(
                            frame,
                            book.taskRules.find(
                              (r) => r.project === book.project,
                            )?.rules,
                          );
                      }}
                    />
                    Local vision
                  </label>
                </div>
                {visionTasks && (
                  <label className="failure-alert">
                    <input
                      type="checkbox"
                      checked={goalHelp}
                      onChange={(e) => setGoalHelp(e.target.checked)}
                    />
                    Offer help across apps
                  </label>
                )}
                <form
                  className="watch"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!watch && phrase.trim().length < 2) return;
                    setWatch(watch ? "" : phrase.trim());
                  }}
                >
                  <Bell />
                  <input
                    maxLength={80}
                    aria-label="Watch phrase"
                    placeholder="Tell me when this text appears…"
                    disabled={!!watch}
                    value={phrase}
                    onChange={(e) => setPhrase(e.target.value)}
                  />
                  <button
                    disabled={!watch && (!frame || phrase.trim().length < 2)}
                  >
                    {watch ? "Cancel alert" : "Watch once"}
                  </button>
                </form>
                <label className="failure-alert">
                  <input
                    type="checkbox"
                    checked={warnings}
                    onChange={(event) => setWarnings(event.target.checked)}
                  />
                  Alert me to new build, test or deployment failures
                </label>
                <div className="keyline">
                  <Keyboard />
                  {shortcut
                    ? "Ctrl + Alt + Shift + X stops capture and voice"
                    : "Use Stop to end the session · shortcut unavailable"}
                </div>
              </>
            )}
          </section>
        )}
        <section className="companion">
          <div className="desk-row">
            <h2>Jarvis</h2>
            {active && external && !compact && (
              <button
                className="agent-open"
                aria-label="Agent controls"
                title="Agent models, settings and commands"
                disabled={thinking || busy}
                onClick={() => setInspectAgent(true)}
              >
                <span>
                  {model?.choices?.find((c) => c.id === model.value)?.name ??
                    plan.conversation}
                </span>
                <ChevronDown />
              </button>
            )}
            <small>{voiceState}</small>
            {voice.listening && (
              <button
                title={voice.enabled ? "Mute replies" : "Speak replies"}
                onClick={voice.toggleSound}
              >
                {voice.enabled ? <Volume2 /> : <VolumeX />}
              </button>
            )}
          </div>
          {compact && (
            <small className="live">
              <Eye />
              {status} · {frame?.target.app}
            </small>
          )}
          <Orb active={voice.listening || voice.speaking || thinking} />
          {objective && (
            <button
              className="task-link"
              title={objective}
              onClick={() => void ask("Clear my goal")}
            >
              <span>Goal · {objective}</span>
              <X />
              Clear
            </button>
          )}
          <div className="turns" aria-live="polite" ref={chat}>
            {!history.length && (
              <div className="greeting">
                <h2>
                  {screenOff
                    ? external
                      ? "Talk to " + plan.conversation
                      : "Ask about " + book.project
                    : active
                      ? "Ask about your window"
                      : "Ready when you are"}
                </h2>
                <p>
                  {screenOff
                    ? external
                      ? "Ask by voice or text. Your agent can use tools in this project. You can share or pause a window without ending the conversation."
                      : "Try “My goal is to launch a photography site” and then “Help me plan the first week.”"
                    : active
                      ? "Try “What’s changed?” or “Highlight Settings”."
                      : "Start a conversation or share a window. Your microphone stays off until you turn it on."}
                </p>
              </div>
            )}
            {history.map((t, i) => (
              <div key={i} className={"turn " + t.who}>
                {t.text}
                {t.source && <small>{t.source}</small>}
                {t.evidence && (
                  <details className="prior-evidence">
                    <summary>Screen sources · {t.evidence.length}</summary>
                    {t.evidence.map((r, j) => (
                      <section key={j}>
                        <b>
                          {r.app} · {new Date(r.at).toLocaleTimeString()}
                        </b>
                        <small>{r.title}</small>
                        <p>{r.text}</p>
                      </section>
                    ))}
                  </details>
                )}
                {t.help &&
                  i === history.length - 1 &&
                  frame?.target.id === t.help.id &&
                  frame.target.title === t.help.title && (
                    <button
                      className="less-often"
                      onClick={() => quiet(t.help!)}
                    >
                      Suggest less often
                    </button>
                  )}
              </div>
            ))}
            {thinking && (
              <small>
                {(agentTurn.current && progress) ||
                  (screenOff ? "Thinking…" : "Checking the captured view…")}
              </small>
            )}
          </div>
          {thinking && agentTurn.current && !approval && (
            <div className="shortcuts">
              <button onClick={detach}>Run in background</button>
            </div>
          )}
          {background && (
            <div className="offer">
              <span>
                {plan.conversation} in background · Questions use local chat
              </span>
              <button onClick={cancelBackground}>Cancel background task</button>
            </div>
          )}
          {!!slot?.pending.length && !thinking && !background && (
            <div className="offer">
              <span>
                {slot.pending.length}{" "}
                {slot.pending.length === 1 ? "exchange" : "exchanges"} queued
                for {slot.name}
              </span>
              <button
                onClick={() => {
                  thread.current?.delivered(slot);
                  append({
                    who: "Activity",
                    text: "Removed queued chat for " + slot.name + ".",
                  });
                }}
              >
                Remove context
              </button>
            </div>
          )}
          {approval && (
            <Permission approval={approval} name={plan.conversation} />
          )}
          {active && (
            <TaskBar
              task={task}
              inspect={() => setInspectTask(true)}
              delegate={() => delegate(delegatedRequest(question) ?? question)}
              ready={!busy && !!question.trim()}
            />
          )}
          {run && run.pending !== undefined && !proposal && (
            <div className="offer">
              <span>
                Missing confirmation · {run.list.steps[run.pending].label}
              </span>
              <div className="desk-row">
                <button onClick={() => mark(run.pending!)}>
                  <Check />
                  Mark done
                </button>
                <button onClick={() => updateRun(acknowledge(run))}>
                  Leave open
                </button>
              </div>
            </div>
          )}
          {proposal && (
            <div className="offer">
              <span>
                {proposal.tool
                  ? description(proposal.tool) +
                    (proposal.tool.kind === "fill"
                      ? " in " + proposal.target.title + " (may auto-save)"
                      : "")
                  : proposal.line
                    ? "Focus and highlight “" + proposal.line + "”"
                    : "Focus " + proposal.target.app}
                ?
              </span>
              <div className="desk-row">
                <button
                  disabled={!!proposal.line && lineIndex < 0}
                  onClick={() => void confirm()}
                >
                  <Check />
                  Confirm
                </button>
                <button
                  onClick={() => {
                    setProposal(null);
                    append({
                      who: "Activity",
                      text: "Dismissed. No action taken.",
                    });
                  }}
                >
                  <X />
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {(issue || voice.error || problem) && (
            <p role="alert">{issue || voice.error || problem}</p>
          )}
          {active && !compact && screenOff && !external && (
            <div className="shortcuts">
              <button onClick={() => void ask("Where did we leave off?")}>
                Where did we leave off?
              </button>
            </div>
          )}
          {active && !compact && !screenOff && run?.pending === undefined && (
            <div className="shortcuts">
              <button
                disabled={!ready}
                onClick={() => void ask("What is on my screen?")}
              >
                <ScanLine />
                Summarize
              </button>
              <button
                disabled={!ready}
                onClick={() => void ask("Focus this window")}
              >
                <Focus />
                Focus
              </button>
            </div>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
          >
            <button
              type="button"
              className={voice.listening ? "hot" : ""}
              title={voice.listening ? "Stop microphone" : "Start microphone"}
              aria-label={
                voice.listening ? "Stop microphone" : "Start microphone"
              }
              disabled={!active || voice.busy}
              onClick={() =>
                void voice.toggleMic().catch((e) => setIssue(errorMessage(e)))
              }
            >
              {voice.listening ? <MicOff /> : <Mic />}
            </button>
            <input
              disabled={!active}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={350}
              aria-label="Ask Jarvis"
              placeholder={
                voice.partial ||
                (external ? "Ask " + plan.conversation + "…" : "Ask Jarvis…")
              }
            />
            {(thinking || voice.speaking) && !question ? (
              <button aria-label="Interrupt" type="button" onClick={cancel}>
                <Square />
              </button>
            ) : (
              <button
                className="blue"
                aria-label="Send"
                disabled={busy || !active || !question.trim()}
              >
                <ArrowUp />
              </button>
            )}
          </form>
        </section>
      </div>
    </main>
  );
}
