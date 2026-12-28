import { handoffText, Thread, type Slot } from "./thread";
import { ThreadPanel } from "./ThreadPanel";
import { Permission, TaskBar, useExecutor } from "./Executor";
import { AgentPanel } from "./AgentPanel";
import {
  agents,
  capabilities,
  chooseWorkspace,
  delegatedRequest,
  type AgentId,
  type Option,
  tuned,
  isDefault,
  defaultName,
  withPicks,
  makerOf,
  modelLabel,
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
import { ChecklistPanel } from "./ChecklistPanel";
import { open } from "@tauri-apps/plugin-dialog";
import { keys, useSupport } from "../platform";
import { Sidebar } from "./Sidebar";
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
import { Notebook, sections, useNotebook } from "./Notebook";
import {
  changeProject,
  command,
  askTo,
  description,
  contextFor,
  type HelpKind,
  removeProject,
  renameProject,
  retain,
  sensitive,
  type Tool,
} from "./memory.ts";
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  asMarkdown,
  change,
  exchanges,
  order,
  searchChats,
  nameFrom,
  titleOf,
  type Chat,
} from "./chats";
import { Message, Answer, type Acts, type Turn } from "./Message";
import { Rail } from "./Rail";
import { Logo } from "./Logo";
import { Composer, type Suggestion } from "./Composer";
import { textFile, type Attachment } from "./attachments";
import { CommandMenu, type Entry } from "./CommandMenu";
import { ChangesPanel, Tally } from "./Changes";
import { withSkills, type Sign } from "./lookup";
import { useLookup } from "./useLookup";
import { Context, Details, Line, Pick } from "./Details";
import { Find } from "./Find";
import { Plan, Working } from "./WorkSteps";
import { diff, files as changedFiles, noWork, tally, type Work } from "./work";
import { Resizer } from "../components/Resizer";
import {
  askFor,
  copy,
  openMenu,
  toast,
  updateMenu,
  type Item,
  type Picker,
} from "../components/Overlay";
import { defaults, getPrefs, scheme, setPrefs, usePrefs } from "../prefs";
import { keysOf, type Command } from "../shortcuts";
import { os } from "../platform";
import { useShortcuts } from "../useShortcuts";
import "./chat.css";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AArrowDown,
  AArrowUp,
  ALargeSmall,
  AppWindow,
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Bookmark,
  Bot,
  ListPlus,
  Lock,
  LockOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleStop,
  Code,
  Copy,
  CornerDownRight,
  CornerUpRight,
  EyeOff,
  FileDiff,
  FlaskConical,
  Folder,
  FolderCode,
  Forward,
  GitBranch,
  History,
  Image,
  Keyboard,
  ListChecks,
  Maximize2,
  MessageCircle,
  MessageCircleMore,
  Mic,
  Minimize2,
  Monitor,
  NotebookText,
  PanelLeft,
  PanelRight,
  SquareMenu,
  Paperclip,
  PenLine,
  Pause,
  Pencil,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Plus,
  ScanText,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  SquarePen,
  SquareSlash,
  SunMoon,
  Target as TargetIcon,
  TextAlignStart,
  TextCursorInput,
  TextQuote,
  TextSearch,
  Trash2,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from "lucide-react";
import { errorMessage } from "../bridge";
import { useVoice } from "./voice";
import { Orb, type OrbState } from "./Orb";
import {
  DesktopLedger,
  checkWatch,
  findLabel,
  locateRequest,
  type Frame,
  type Target,
} from "./desktopPolicy.ts";
import { gap } from "./checklist.ts";
import "./desktop.css";

type Said = Omit<Turn, "id" | "at">;
type Waiting = { id: string; text: string; files: Attachment[] };
type Proposal = { target: Target; line?: string; tool?: Tool; seq?: number };
const initial = "Select a window";
const narrow = matchMedia("(max-width: 1040px)");
export default function Desktop({ workflows }: { workflows: () => void }) {
  const { book, setBook, problem, loaded, saving } = useNotebook();
  const [objective, setObjective] = useState("");
  const [screenOff, setScreenOff] = useState(false);
  const [paused, setPaused] = useState(false);
  const thread = useRef<Thread | null>(null);
  const [switching, setSwitching] = useState<boolean | "add" | Slot>(false);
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
  const [work, setWorkNow] = useState<Work>(noWork);
  const working = useRef<Work>(noWork);
  const shownWork = useDeferredValue(work);
  function setWork(next: Work) {
    working.current = next;
    setWorkNow(next);
  }
  const began = useRef(0);
  const [agentOptions, setAgentOptions] = useState<Controls | null>(null);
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
      (next) => {
        if (agent.current === client) setWork(next);
      },
    );
    return client;
  }
  // An earlier chat goes on in the agent's own copy of it when that still exists.
  const resume = useRef<{ agent: AgentId; cwd: string; id: string } | null>(
    null,
  );
  async function connected() {
    const client = getAgent();
    const from = resume.current;
    resume.current = null;
    if (
      from &&
      !client.sessionId &&
      from.agent === workspace?.agent &&
      from.cwd === workspace.cwd
    ) {
      const owner = thread.current?.active;
      try {
        await client.load(from.id);
        if (owner) thread.current?.delivered(owner);
      } catch {
        // It gets the text of the chat with the next question instead.
      }
      if (agent.current !== client) throw Error("Interrupted");
    }
    if (!client.sessionId && workspace) {
      await client.inspect();
      await prepare(client, workspace.agent);
      if (agent.current !== client) throw Error("Interrupted");
    }
    return client;
  }
  // A new session starts with the model and effort you last picked for this agent.
  async function prepare(client: AgentSession, id: AgentId) {
    const offered = () =>
      tuned(
        thread.current?.slots.find((s) => s.client === client)?.options
          ?.options,
      );
    const picked = getPrefs().models[id]?.picked ?? {};
    // The model first, because it decides which efforts there are.
    for (const category of ["model", "thought_level"]) {
      const o = offered().find((o) => o.category === category);
      const to = o && picked[o.id];
      if (!to || to === o.value || !o.choices!.some((c) => c.id === to))
        continue;
      try {
        await client.configure(o.id, to);
      } catch {
        // It keeps its own choice, and the message field shows which.
      }
    }
    if (offered().length)
      setPrefs({
        models: {
          ...getPrefs().models,
          [id]: { options: offered(), picked },
        },
      });
  }
  // Before the first message, a short session tells which models an agent has.
  const learning = useRef("");
  const [unknown, setUnknown] = useState<Partial<Record<AgentId, string>>>({});
  async function learn() {
    const id = workspace?.agent;
    if (!id || !workspace.cwd || active || learning.current === id) return;
    if (getPrefs().models[id]) return;
    learning.current = id;
    setUnknown((old) => ({ ...old, [id]: undefined }));
    const nothing = () => {};
    let options: Option[] = [];
    const client = openAgent(
      "",
      workspace,
      nothing,
      nothing,
      (v) => (options = tuned(v.options)),
      nothing,
    );
    let problem = ""; // It answered, and leaves nothing to choose.
    try {
      await client.inspect();
    } catch (e) {
      problem = errorMessage(e);
    }
    client.close();
    if (learning.current === id) learning.current = "";
    if (!options.length) setUnknown((old) => ({ ...old, [id]: problem }));
    else if (!getPrefs().models[id])
      setPrefs({
        models: { ...getPrefs().models, [id]: { options, picked: {} } },
      });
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
      await (await connected()).inspect();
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
    setWork(noWork);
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
  const [compact, setCompact] = useState(false);
  const editing = panel && !run && !compact;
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
  const [settings, setSettings] = useState<string | false>(false);
  const [nav, setNav] = useState(!narrow.matches);
  const [side, setSide] = useState(true);
  // The details card sits beside the chat when both fit.
  const middle = useRef<HTMLElement>(null);
  const [roomy, setRoomy] = useState(true);
  const [popped, setPopped] = useState(false);
  const { features, missing } = useSupport();
  const [queued, setQueued] = useState(""); // Asked before there is a view.
  // Taken once: it is either asked or given back, also when both come together.
  const waiting = useRef<{ text: string; files: Attachment[] } | null>(null);
  const [queue, setQueue] = useState<Waiting[]>([]); // Asked while it works.
  const [held, setHeldQueue] = useState(false); // You stopped it, so they wait.
  const [attached, setAttached] = useState<Attachment[]>([]);
  const prefs = usePrefs();
  const [chatId, setChatId] = useState("");
  const chatNow = useRef("");
  const drafts = useRef(new Map<string, string>());
  const trail = useRef({ list: [""], at: 0 });
  const [menu, setMenu] = useState<"all" | "chats" | false>(false);
  const [finding, setFinding] = useState(false);
  const [away, setAway] = useState(false); // Scrolled up, so don't follow.
  const reading = useRef(false); // The same, for what happens between two draws.
  const height = useRef(0); // Where it was scrolled to,
  const floor = useRef(0); // and where the end was then.
  const leave = (up: boolean) => {
    reading.current = up;
    setAway(up);
  };
  const follow = () => {
    height.current = 0;
    leave(false);
  };
  const stick = () => {
    const el = chat.current;
    if (!el || reading.current) return;
    const end = el.scrollHeight - el.clientHeight;
    // You can have scrolled up since the last event that said where it is. When the
    // chat got shorter, as when steps fold, it moved by itself.
    if (el.scrollTop < height.current && end >= floor.current) return;
    el.scrollTop = el.scrollHeight;
    height.current = el.scrollTop;
    floor.current = end;
  };
  const [quote, setQuote] = useState<{ x: number; y: number; text: string }>();
  const [zoom, setZoom] = useState(false);
  const [full, setFull] = useState(false);
  const [changes, setChanges] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const [token, setToken] = useState("");
  const [orb, setOrb] = useState(false);
  const [pushing, setPushing] = useState(false); // The talk key is down.
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const readyToWatch = target === "group" ? selected.length >= 2 : !!target;
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shortcut, setShortcut] = useState(false);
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
            ? pushing
              ? "Listening"
              : "Hold " + keys("Ctrl + Alt + Space")
            : book.mode === "wake"
              ? "Say “Jarvis, …”"
              : "Listening"
          : "Microphone off";
  async function refresh() {
    try {
      const list = await invoke<Target[]>("desktop_windows");
      setTargets(list);
      setSelected((ids) => ids.filter((id) => list.some((t) => t.id === id)));
      setTarget((old) =>
        old === "group" || old === "follow" || list.some((t) => t.id === old)
          ? old
          : "",
      );
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  function append(turn: Said) {
    const f = lastFrame.current;
    const view = f ? session.current + "-" + f.seq : undefined;
    const owner = thread.current?.active.id;
    const id = crypto.randomUUID();
    if (turn.who === "You") follow();
    setHistory((old) => [
      ...old.slice(-199),
      { ...turn, view, owner, id, at: Date.now() },
    ]);
  }
  function reply(
    text: string,
    f: Pick<Frame, "at" | "target"> | null,
    at: number,
    source?: string,
    evidence?: Reading[],
    done?: Pick<Turn, "steps" | "ms" | "by">,
  ) {
    append({
      ...done,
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
      !editing &&
      !pushing &&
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
      pushing ||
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
    pushing,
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
      pushing ||
      proposal ||
      settings ||
      editing ||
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
    pushing,
    proposal,
    settings,
    editing,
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
      editing ||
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
      pushing ||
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
    editing,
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
    pushing,
    status,
    voice.enabled,
    book.piper,
  ]);
  useEffect(() => {
    // A Mac asks for Screen Recording here, which can wait until you reach for the list.
    if (os !== "macos") void refresh();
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
      listen<boolean>("desktop-push", ({ payload }) => setPushing(payload)),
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
  useEffect(stick, [
    history,
    thinking,
    proposal,
    progress,
    shownWork,
    settings,
    chatId,
  ]);
  // A question above the message field takes room from the chat.
  useEffect(() => {
    if (!chat.current) return;
    const room = new ResizeObserver(stick);
    room.observe(chat.current);
    return () => room.disconnect();
  }, [settings]);
  // The chat list follows the conversation. A chat exists once you have asked.
  useEffect(() => {
    const last = history.at(-1);
    const first = history.find((t) => t.who === "You");
    if (!last || !first) return;
    if (!chatNow.current) {
      chatNow.current = crypto.randomUUID();
      setChatId(chatNow.current);
      trail.current.list[trail.current.at] = chatNow.current;
    }
    const id = chatNow.current;
    const owner = thread.current?.active;
    setBook((b) => {
      const old = b.chats.find((c) => c.id === id);
      if (old && old.turns.at(-1)?.id === last.id) return b;
      const same = old?.workspace?.agent === owner?.workspace?.agent;
      const next: Chat = {
        ...old,
        id,
        project: old?.project ?? b.project,
        title: old?.title ?? nameFrom(first.text),
        created: old?.created ?? first.at,
        at: last.at,
        unread: last.who === "Jarvis" && !document.hasFocus(),
        workspace: owner?.workspace,
        sessionId:
          owner?.client?.sessionId || (same ? old?.sessionId : undefined),
        turns: history,
      };
      return {
        ...b,
        chats: old
          ? b.chats.map((c) => (c === old ? next : c))
          : [next, ...b.chats],
      };
    });
    if (last.who === "Jarvis") alertUser();
  }, [history]);
  function alertUser() {
    if (prefs.attention && !document.hasFocus())
      getCurrentWindow()
        .requestUserAttention(2)
        .catch(() => {}); // Only a nicety, and some desktops have none.
  }
  useEffect(() => {
    if (approval || task.approval) alertUser();
  }, [approval, task.approval]);
  const setChat = (id: string, patch: Partial<Chat>) =>
    setBook((b) => ({ ...b, chats: change(b.chats, id, patch) }));
  useEffect(() => {
    const read = () =>
      setBook((b) =>
        b.chats.some((c) => c.id === chatNow.current && c.unread)
          ? { ...b, chats: change(b.chats, chatNow.current, { unread: false }) }
          : b,
      );
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);
  // Messages that waited for the agent go one at a time, in order.
  useEffect(() => {
    if (!queue.length) return void (held && setHeldQueue(false));
    if (
      held ||
      thinking ||
      background ||
      busy ||
      approval ||
      switching ||
      inspectAgent ||
      inspectTask ||
      !active ||
      !(screenOff || frame)
    )
      return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void ask(next.text, next.files);
  }, [
    queue,
    held,
    thinking,
    background,
    busy,
    approval,
    switching,
    inspectAgent,
    inspectTask,
    active,
    screenOff,
    frame,
  ]);
  useEffect(() => {
    const fit = () => setNav(!narrow.matches);
    narrow.addEventListener("change", fit);
    return () => narrow.removeEventListener("change", fit);
  }, []);
  useLayoutEffect(() => {
    const el = middle.current;
    if (!el) return;
    const size = new ResizeObserver(() => {
      setRoomy(el.clientWidth >= 860);
      if (el.clientWidth >= 860) setPopped(false);
    });
    size.observe(el);
    return () => size.disconnect();
  }, [!!settings, orb]);
  // The first question can be typed before a conversation exists.
  useEffect(() => {
    if (!queued || !active || busy || !(screenOff || frame)) return;
    const next = waiting.current;
    waiting.current = null;
    setQueued("");
    if (next) void ask(next.text, next.files);
  }, [queued, active, busy, screenOff, frame]);
  const usable = loaded || !!problem; // Unreadable memory must not lock the rest.
  useEffect(() => {
    if (usable) field.current?.focus();
  }, [usable]);
  useEffect(() => {
    if (voice.partial && thinking) {
      if (agentTurn.current) agent.current?.interrupt();
      agentTurn.current = false;
      setProgress("");
      revision.current++;
      setThinking(false);
    }
  }, [voice.partial, thinking]);
  // The view it asked about will not come: hand the words back.
  function unqueue() {
    const back = waiting.current;
    waiting.current = null;
    setQueued("");
    if (!back) return;
    setQuestion((v) => [back.text, v].filter(Boolean).join(" "));
    if (back.files.length)
      setAttached((now) => [...back.files, ...now].slice(0, 10));
  }
  async function start(memoryOnly = false) {
    if ((memoryOnly ? !loaded && !session.current : !readyToWatch) || busy)
      return;
    const replaces = session.current;
    if (memoryOnly && replaces) unqueue();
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
        target:
          memoryOnly || target === "follow"
            ? null
            : target === "group"
              ? selected
              : target,
        deferVision: !!plan.screenAgent || book.provider.kind !== "builtin",
      });
      if (session.current !== key) return;
      setShortcut(available);
      setScreenOff(memoryOnly);
      setPaused(!!replaces && memoryOnly);
      if (!replaces) {
        thread.current = new Thread(workspace);
        const partly = thread.current.restore(
          exchanges(history),
          "Earlier in this chat",
        );
        if (partly)
          append({
            who: "Activity",
            text:
              plan.conversation +
              " doesn’t see what you said to others here before",
          });
        setHistory((old) => old.map((t) => ({ ...t, owner: 1 })));
      }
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
    const last = thread.current?.active;
    if (last?.workspace && last.client?.sessionId)
      resume.current = { ...last.workspace, id: last.client.sessionId };
    setQueue([]);
    thread.current?.close();
    thread.current = null;
    setSwitching(false);
    unqueue();
    setTarget("");
    setSelected([]);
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
    setFull(false);
    updateRun(null);
    setGoalHelp(false);
    quietUntil.current = 0;
    setWarnings(false);
    setPushing(false);
    setSettings(false);
    setBusy(true);
    setActive(false);
    setThinking(false);
    setFrame(null);
    setProposal(null);
    setPreviewLabel("");
    setWatch("");
    setPhrase("");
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
      if (os !== "macos") void refresh();
    }
  }
  function cancel() {
    if (agentTurn.current) {
      agent.current?.interrupt();
      const { text, steps } = working.current;
      // Keep what it had written and changed when you stopped it.
      if (text || steps.length)
        append({
          who: "Jarvis",
          text: text || "Stopped before an answer.",
          source: plan.conversation + " · You stopped it",
          steps,
          ms: Date.now() - began.current,
        });
    }
    if (queue.length) setHeldQueue(true);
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
  async function ask(input: string, files: Attachment[] = []) {
    let q = input.trim();
    // Speech and queued questions leave a different draft alone.
    const clearDraft = () => setQuestion((v) => (v === input ? "" : v));
    const f = lastFrame.current,
      key = session.current;
    if (!q || !key || busy || switching || inspectAgent || inspectTask) return;
    quietUntil.current = Date.now() + 15000;
    if (
      /^(?:stop|cancel) (?:the )?(?:delegated |agent )?task[.!]?$/i.test(q) &&
      task.request
    ) {
      clearDraft();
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
      clearDraft();
      cancelBackground();
      return;
    }
    ledger.current.silence();
    if (/^(stop|cancel|quiet|never mind)[.!]?$/i.test(q)) {
      cancel();
      setProposal(null);
      clearDraft();
      return;
    }
    if (/^(stop watching|end session)[.!]?$/i.test(q)) {
      void end();
      return;
    }
    clearDraft();
    setIssue("");
    setProposal(null);
    setReadText(false);
    setPreviewLabel("");
    if (voice.speaking) voice.interrupt();
    const id = ++revision.current,
      at = Date.now();
    setThinking(false);
    append({ who: "You", text: q, files: files.map((f) => f.name) });
    if (agentTurn.current) {
      agent.current?.interrupt();
      agentTurn.current = false;
      setProgress("");
    }
    // Files only mean something to an agent, never to FastTalk's own commands.
    const request = files.length ? { kind: "talk" as const } : intent(q);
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
    if (f && !files.length) {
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
    if (route && (files.length || screenOff || tool || !fasttalkCommand)) {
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
      turn.files = files;
      setThinking(true);
      setWork({ ...noWork, plan: working.current.plan });
      began.current = Date.now();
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
        const client = await connected();
        if (!live()) return;
        if (!q.startsWith("/") && owner?.pending.length)
          turn.handoff = owner.pending;
        if (owner?.workspace && /\p{Sc}[\p{L}_]/u.test(q))
          Object.assign(
            turn,
            withSkills(owner.workspace.agent, q, await lookup.skills()),
          );
        if (!live()) return;
        const answer = await client.ask(turn);
        if (live()) {
          if (owner && turn.handoff) thread.current?.delivered(owner);
          const by =
            !turn.knowledge && !turn.evidence && !answer.failedTool && !tool
              ? owner?.workspace?.agent
              : undefined;
          if (by) thread.current?.record(q, answer.text);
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
              steps: answer.steps,
              ms: Date.now() - at,
              by,
            });
          } else
            reply(message, null, at, attribution, evidence, {
              steps: answer.steps,
              ms: Date.now() - at,
              by,
            });
        }
      } catch (e) {
        if (live()) {
          setHeldQueue(true);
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
          ? "Found “" + label + "”"
          : "Ready to switch to " + f.target.app,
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
        const plain = !workspace && !f && !readings.length;
        if (plain && slot && handoff?.length) thread.current?.delivered(slot);
        const by = plain && !memory.rows.length ? "local" : undefined;
        if (by) thread.current?.record(q, text);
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
          { by },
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
  const needsFolder = !!workspace && !workspace.cwd;
  async function chooseFolder(agent: AgentId) {
    try {
      const cwd = await open({
        directory: true,
        multiple: false,
        title: "Select agent project folder",
      });
      if (cwd)
        setBook((b) => ({
          ...b,
          workspaces: chooseWorkspace(b, agent, { cwd }),
        }));
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  function chooseAgent(id: AgentId | "") {
    const workspaces = chooseWorkspace(book, id);
    resume.current = null;
    setIssue("");
    setBook((b) => ({ ...b, workspaces }));
  }
  // Without a folder of its own a project gets one, so you can write at once.
  useEffect(() => {
    if (!loaded || !needsFolder) return;
    const { project, agent } = workspace;
    invoke<string>("desktop_folder", { project })
      .then((cwd) =>
        setBook((b) =>
          b.project === project
            ? { ...b, workspaces: chooseWorkspace(b, agent, { cwd }) }
            : b,
        ),
      )
      .catch((e) => setIssue(errorMessage(e)));
  }, [loaded, needsFolder, workspace?.project, workspace?.agent]);
  useEffect(() => {
    if (loaded) void learn();
  }, [loaded, active, workspace?.agent, workspace?.cwd]);
  // Talk to another agent in the same chat.
  async function addAgent(id: AgentId) {
    const live = thread.current;
    if (!live) return;
    try {
      const next = chooseWorkspace(book, id).at(-1)!;
      const cwd =
        next.cwd ||
        (await invoke<string>("desktop_folder", { project: book.project }));
      if (thread.current === live) pickSession(live.add({ ...next, cwd }));
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  async function submit(other = false, again?: string) {
    const files = again ? [] : attached;
    const text =
      again ?? (question.trim() || (files.length ? "Look at this." : ""));
    if (!text || needsFolder || queued) return;
    const clear = () => {
      if (again) return;
      setQuestion("");
      setAttached([]);
    };
    if (active) {
      if (thinking && (prefs.followUp === "queue") !== other) {
        clear();
        setQueue((q) => [...q, { id: crypto.randomUUID(), text, files }]);
        return;
      }
      setAttached([]);
      return ask(text, files);
    }
    waiting.current = { text, files };
    setQueued(text);
    clear();
    await start(!readyToWatch);
    if (session.current) return;
    unqueue();
  }
  async function microphone() {
    try {
      if (!session.current) await start(!readyToWatch);
      if (session.current) await voice.toggleMic();
    } catch (e) {
      setIssue(errorMessage(e));
    }
  }
  // Chats
  const chats = book.chats;
  const thisChat = chats.find((c) => c.id === chatId);
  const locked =
    busy || voice.busy || thinking || background || !!approval || !!queued;
  function lockedToast() {
    toast(
      approval
        ? plan.conversation + " needs an answer first"
        : "Wait for the answer, or stop it first",
    );
  }
  async function openChat(chat?: Chat, project = book.project, step = 0) {
    setSettings(false);
    if (narrow.matches) setNav(false);
    if (chat && chat.id === chatId) {
      setChat(chat.id, { unread: false });
      field.current?.focus();
      return;
    }
    if (locked) return lockedToast();
    const to = chat?.project ?? project;
    drafts.current.set(chatNow.current, question);
    // A project has its own agents and memory, so its sharing starts over too.
    if (session.current && to !== book.project) await end();
    voice.interrupt();
    // Another agent, or one with other rights, must not start seeing the window
    // because you opened its chat. Resume watching to let it.
    const theirs = chat?.workspace;
    if (
      session.current &&
      !screenOff &&
      theirs &&
      (theirs.agent !== slot?.workspace?.agent ||
        theirs.screen !== slot?.workspace?.screen)
    ) {
      await start(true);
      observations.current = new Observations();
      tasks.current = new ActivityTracker();
      toast("Paused watching. " + agents[theirs.agent].name + " answers here.");
    }
    if (session.current) {
      disconnectAgent();
      thread.current?.close();
      thread.current = new Thread(chat ? chat.workspace : slot?.workspace);
      if (chat)
        thread.current.restore(exchanges(chat.turns), "Earlier in this chat");
    }
    revision.current++;
    resume.current =
      chat?.workspace && chat.sessionId
        ? { ...chat.workspace, id: chat.sessionId }
        : null;
    setBook((b) => {
      const next = changeProject(b, to);
      return chat
        ? {
            ...next,
            chats: change(b.chats, chat.id, { unread: false }),
            workspaces: chooseWorkspace(
              next,
              chat.workspace?.agent ?? "",
              chat.workspace && {
                cwd: chat.workspace.cwd,
                screen: chat.workspace.screen,
                actions: chat.workspace.actions,
                knowledge: chat.workspace.knowledge,
              },
            ),
          }
        : next;
    });
    const id = chat?.id ?? "";
    if (step) trail.current.at += step;
    else {
      const { list, at } = trail.current;
      if (list[at] !== id)
        trail.current = { list: [...list.slice(0, at + 1), id], at: at + 1 };
    }
    chatNow.current = id;
    setChatId(id);
    setHistory((chat?.turns ?? []).map((t) => ({ ...t, owner: 1 })));
    setWork(noWork);
    setQueue([]);
    setAttached([]);
    setQuestion(drafts.current.get(id) ?? "");
    setObjective("");
    setIssue("");
    setProposal(null);
    setPreviewLabel("");
    setFinding(false);
    follow();
    setQuote(undefined);
    setChanges(false);
    if (!session.current) setFull(false);
    field.current?.focus();
  }
  const stepTo = (step: number) => {
    const { list, at } = trail.current;
    for (let i = at + step; i >= 0 && i < list.length; i += step) {
      const chat = chats.find((c) => c.id === list[i]);
      if (!list[i] || (chat && !chat.archived))
        return () => void openChat(chat, undefined, i - at);
    }
  };
  function archive(chat: Chat) {
    if (chat.id === chatId && locked) return lockedToast();
    setChat(chat.id, { archived: true, pinned: false });
    if (chat.id === chatId) void openChat();
    toast("Chat archived", () =>
      setChat(chat.id, { archived: false, pinned: chat.pinned }),
    );
  }
  async function erase(chat: Chat) {
    if (chat.id === chatId && locked) return lockedToast();
    const yes = await askFor({
      title: "Delete this chat?",
      body: "“" + chat.title + "” is removed from FastTalk for good.",
      action: "Delete",
      danger: true,
    });
    if (!yes) return;
    setBook((b) => ({ ...b, chats: b.chats.filter((c) => c.id !== chat.id) }));
    if (chat.id !== chatId) return;
    chatNow.current = "";
    setHistory([]);
    void openChat();
  }
  async function rename(chat: Chat) {
    const title = await askFor({
      title: "Rename chat",
      value: chat.title,
      action: "Rename",
    });
    if (title) setChat(chat.id, { title });
  }
  function branch(chat: Chat, until?: string) {
    if (locked) return lockedToast();
    const end = chat.turns.findIndex((t) => t.id === until);
    const at = Date.now();
    const copyOf: Chat = {
      ...chat,
      id: crypto.randomUUID(),
      title: titleOf(chat.title) + " (2)",
      at,
      created: at,
      pinned: false,
      sessionId: undefined, // The agent's own copy belongs to the first chat.
      turns: until ? chat.turns.slice(0, end + 1) : chat.turns,
    };
    setBook((b) => ({ ...b, chats: [copyOf, ...b.chats] }));
    void openChat(copyOf);
    toast("Branched into a new chat");
  }
  function keepChats(on: boolean) {
    setBook((b) => ({ ...b, keepChats: on }));
    toast(
      on
        ? "Chats will be kept, encrypted on this computer"
        : "Chats will go away when you quit",
    );
  }
  // Said once, when there is something to lose.
  useEffect(() => {
    if (!loaded || !chatId || book.keepChats || prefs.told) return;
    setPrefs({ told: true });
    toast("Chats go away when you quit", () => keepChats(true), "Keep chats");
  }, [loaded, chatId]);
  const chatMenu = (chat: Chat): Item[] => [
    {
      label: chat.pinned ? "Unpin" : "Pin",
      icon: chat.pinned ? <PinOff /> : <Pin />,
      keys: chat.id === chatId ? keyOf("pin") : undefined,
      run: () => setChat(chat.id, { pinned: !chat.pinned }),
    },
    {
      label: "Rename",
      icon: <Pencil />,
      keys: chat.id === chatId ? keyOf("rename") : undefined,
      run: () => void rename(chat),
    },
    {
      label: chat.unread ? "Mark as read" : "Mark as unread",
      icon: <MessageCircleMore />,
      run: () => setChat(chat.id, { unread: !chat.unread }),
    },
    {
      label: "Branch",
      icon: <GitBranch />,
      run: () => branch(chat),
    },
    {
      label: "Copy as Markdown",
      icon: <Copy />,
      run: () => copy(asMarkdown(chat), "Chat copied"),
    },
    "-",
    {
      label: "Archive",
      icon: <Archive />,
      keys: chat.id === chatId ? keyOf("archive") : undefined,
      run: () => archive(chat),
    },
    {
      label: "Delete",
      icon: <Trash2 />,
      danger: true,
      run: () => void erase(chat),
    },
  ];
  async function dropProject(name: string) {
    if (session.current && name === book.project)
      return toast("Stop the conversation first");
    const yes = await askFor({
      title: "Remove " + name + "?",
      body: "Its chats, notes and checklists are deleted. The files in its folder stay.",
      action: "Remove",
      danger: true,
    });
    if (!yes) return;
    if (name === book.project) await openChat();
    setBook((b) => removeProject(b, name));
  }
  // Who answers, with which model and how hard it thinks. The same before and
  // during a conversation: what you pick stays for that agent's next chats.
  const tuning = agentOptions
    ? tuned(agentOptions.options)
    : withPicks(prefs.models[workspace?.agent ?? ""]);
  const picking = useRef<{ at: Element; problem?: string } | null>(null);
  useEffect(() => {
    if (picking.current) updateMenu(picking.current.at, agentItems);
  });
  function agentItems(): Picker {
    const slots = thread.current?.slots;
    const wait = locked && "Wait for the answer, or stop it first";
    const options = agentOptions?.options ?? tuning;
    const rows = (o: Option, stay = false): Item[] =>
      o.choices!.flatMap((c, i, all): Item[] => {
        const usual = isDefault(c.name);
        const row = {
          label: usual ? "Default" : c.name,
          hint: usual && c.description ? defaultName(c.description) : undefined,
          tip: c.full,
          icon: o.category === "model" && (
            <Logo of={makerOf(c) ?? workspace?.agent} />
          ),
          on: c.id === o.value,
          off: wait,
          stay,
          run: () => void configure(o.id, c.id),
        };
        // Whose models they are, when there is more than one of them.
        return c.group &&
          c.group !== all[i - 1]?.group &&
          all.some((other) => other.group !== c.group)
          ? [{ heading: c.group }, row]
          : [row];
      });
    const model = options.find((o) => o.category === "model" && o.choices);
    const note = picking.current?.problem;
    const rights =
      active && external
        ? options.find((o) => o.category === "mode" && o.choices)
        : undefined;
    return {
      // Everyone you can talk to, in one order, with your extra sessions among them.
      agents: (["", ...Object.keys(agents)] as (AgentId | "")[]).flatMap(
        (id): Item[] => {
          const here = slots?.filter((s) => (s.workspace?.agent ?? "") === id);
          const icon = <Logo of={id} />;
          if (here?.length)
            return here.map((next) => ({
              label: next.workspace ? next.name : local,
              tip: next.disconnected ? "Disconnected" : next.savedTitle,
              icon,
              on: next === slot,
              off: next !== slot && (next.disconnected || wait),
              run: () => next !== slot && pickSession(next),
            }));
          const now = !slots && id === (workspace?.agent ?? "");
          return [
            {
              label: id ? agents[id].name : local,
              icon,
              on: now,
              off: (!loaded && "Memory is still loading") || wait,
              stay: !slots,
              run: () =>
                slots ? id && void addAgent(id) : !now && chooseAgent(id),
            },
          ];
        },
      ),
      models: workspace
        ? [
            ...(model
              ? rows(model, true)
              : [
                  { heading: plan.conversation },
                  {
                    label:
                      note ||
                      (unknown[workspace.agent]
                        ? "No models found"
                        : options.length || unknown[workspace.agent] === ""
                          ? "Chooses its own model"
                          : "Loading models…"),
                    hint: unknown[workspace.agent],
                    off: true,
                  },
                ]),
          ]
        : [
            { heading: "On this computer" },
            { label: local, icon: <Logo />, on: true, run: () => {} },
          ],
      effort: options
        .filter((o) => o.choices && o !== model && o.category !== "mode")
        .sort(
          (a, b) =>
            Number(b.category === "thought_level") -
            Number(a.category === "thought_level"),
        )
        .flatMap((o, i) => [
          ...(i ? ["-" as const] : []),
          o.category === "thought_level"
            ? { heading: "Reasoning", hint: modelLabel(options).model }
            : { heading: o.name },
          ...rows(o),
        ]),
      search: !!model,
      rights: rights && {
        label:
          rights.choices!.find((c) => c.id === rights.value)?.name ??
          rights.name,
        tip: rights.name,
        icon: rightsIcon(String(rights.value)),
        items: [{ heading: rights.name }, ...rows(rights, true)],
      },
      foot: [
        active && external
          ? {
              label: "All settings…",
              icon: <SlidersHorizontal />,
              off: wait,
              run: () => setInspectAgent(true),
            }
          : {
              label: "Agent settings…",
              icon: <SlidersHorizontal />,
              run: () => setSettings("agents"),
            },
      ],
    };
  }
  async function configure(id: string, value: string | boolean) {
    const agent = workspace?.agent;
    try {
      if (agentOptions) await getAgent().configure(id, value);
    } catch (e) {
      return toast(errorMessage(e));
    }
    if (!agent || typeof value !== "string" || !tuning.some((o) => o.id === id))
      return;
    const all = getPrefs().models;
    const now = thread.current?.active.options;
    setPrefs({
      models: {
        ...all,
        [agent]: {
          options: now ? tuned(now.options) : tuning,
          picked: { ...all[agent]?.picked, [id]: value },
        },
      },
    });
  }
  function pickAgent(at: Element) {
    picking.current = { at };
    openMenu(at, agentItems(), true);
    void learn();
    if (active && external && !agentOptions && !locked)
      inspect().catch((e) => {
        setIssue(plan.conversation + " · " + errorMessage(e));
        picking.current = { at, problem: "Couldn’t load models" };
      });
  }
  // Only ask when there is recent chat worth bringing along.
  // While sharing, also say where the screen will go.
  const pickSession = (next: Slot) =>
    thread.current?.missed(next).length ||
    (active &&
      !screenOff &&
      (next.workspace?.screen ?? "provider") !== "provider")
      ? setSwitching(next)
      : switchSession(next, false);

  // Everything you can do, for the command menu, shortcuts and their settings.
  const list = order(
    chats.filter((c) => !c.archived),
    prefs.sort,
  );
  const inOrder =
    prefs.group === "list"
      ? [...list.filter((c) => c.pinned), ...list.filter((c) => !c.pinned)]
      : [
          ...list.filter((c) => c.pinned),
          ...book.projects.flatMap((p) =>
            prefs.closed.includes(p)
              ? []
              : list.filter((c) => !c.pinned && c.project === p),
          ),
        ];
  const beside = (step: number) => {
    const i = inOrder.findIndex((c) => c.id === chatId);
    const next =
      inOrder[i < 0 ? (step > 0 ? 0 : inOrder.length - 1) : i + step];
    if (next) void openChat(next);
  };
  const noChat = !thisChat && "Nothing has been said in this chat yet";
  const idle = !active && "Nothing is running";
  const go = (section: string) => setSettings(section);
  const resize = (by: number) =>
    setPrefs({
      size: by ? Math.min(20, Math.max(11, prefs.size + by)) : defaults.size,
    });
  const attach = useRef<() => void>(() => {});
  const noFiles =
    external || (!active && workspace)
      ? ""
      : "The local model can’t read files. Choose an agent first.";
  const changed = useMemo(() => {
    const list = changedFiles(history.flatMap((t) => t.steps ?? []));
    const lines = list.flatMap((f) =>
      f.parts.flatMap((p) => diff(p.old, p.text)),
    );
    return { count: list.length, ...tally(lines) };
  }, [history]);
  const canChange = changed.count;
  const commands: Command[] = [
    [
      "new",
      "New chat",
      "Chats",
      ["Mod+N", "Mod+Shift+O"],
      () => void openChat(),
    ],
    ["search", "Search chats", "Chats", ["Mod+G"], () => setMenu("chats")],
    [
      "find",
      "Find in chat",
      "Chats",
      ["Mod+F"],
      () => {
        setSettings(false);
        setFinding(true);
      },
      noChat,
    ],
    ["previous", "Previous chat", "Chats", ["Mod+Shift+["], () => beside(-1)],
    ["next", "Next chat", "Chats", ["Mod+Shift+]"], () => beside(1)],
    [
      "pin",
      thisChat?.pinned ? "Unpin chat" : "Pin chat",
      "Chats",
      ["Mod+Alt+P"],
      () => setChat(chatId, { pinned: !thisChat!.pinned }),
      noChat,
    ],
    [
      "rename",
      "Rename chat",
      "Chats",
      ["Mod+Alt+R"],
      () => void rename(thisChat!),
      noChat,
    ],
    ["branch", "Branch chat", "Chats", [], () => branch(thisChat!), noChat],
    [
      "archive",
      "Archive chat",
      "Chats",
      ["Mod+Shift+A"],
      () => archive(thisChat!),
      noChat,
    ],
    ["delete", "Delete chat", "Chats", [], () => void erase(thisChat!), noChat],
    [
      "markdown",
      "Copy chat as Markdown",
      "Chats",
      ["Mod+Alt+C"],
      () => copy(asMarkdown(thisChat!), "Chat copied"),
      noChat,
    ],
    [
      "code",
      "Copy last code block",
      "Chats",
      ["Mod+Shift+C"],
      () => {
        const code = history
          .findLast((t) => t.who === "Jarvis" && t.text.includes("```"))
          ?.text.match(/```[^\n]*\n([\s\S]*?)\n?```/g)
          ?.at(-1);
        if (code)
          copy(code.replace(/^```[^\n]*\n|\n?```$/g, ""), "Code copied");
        else toast("No code in this chat");
      },
    ],
    [
      "menu",
      "Command menu",
      "Go to",
      ["Mod+K", "Mod+Shift+P"],
      () => setMenu("all"),
    ],
    [
      "back",
      "Back",
      "Go to",
      ["Mod+[", "Alt+ArrowLeft"],
      () => stepTo(-1)?.(),
      !stepTo(-1),
    ],
    [
      "forward",
      "Forward",
      "Go to",
      ["Mod+]", "Alt+ArrowRight"],
      () => stepTo(1)?.(),
      !stepTo(1),
    ],
    ["settings", "Settings", "Go to", ["Mod+,"], () => go("general"), !loaded],
    [
      "keys",
      "Keyboard shortcuts",
      "Go to",
      ["Mod+/"],
      () => go("shortcuts"),
      !loaded,
    ],
    ["memory", "Memory", "Go to", [], () => go("memory"), !loaded],
    [
      "lab",
      "Workflow lab",
      "Go to",
      [],
      workflows,
      (active || busy || voice.busy) && "Stop the conversation first",
    ],
    [
      "sidebar",
      nav ? "Hide sidebar" : "Show sidebar",
      "View",
      ["Mod+B"],
      () => setNav(!nav),
    ],
    [
      "side",
      "Toggle side panel",
      "View",
      ["Mod+Alt+B"],
      () => toggleSide(),
      !active && !canChange && "Opens while a conversation is running",
    ],
    [
      "details",
      "Toggle thread details",
      "View",
      ["Mod+Shift+B"],
      () => toggleDetails(),
    ],
    [
      "changes",
      "Show file changes",
      "View",
      ["Mod+Shift+G"],
      () => show("changes"),
      !canChange && "No file changes reported",
    ],
    [
      "mini",
      compact ? "Full window" : "Small window on top",
      "View",
      ["Mod+Alt+M"],
      () => void size(!compact),
      idle,
    ],
    [
      "hide",
      os === "macos" ? "Hide in the menu bar" : "Hide in the tray",
      "View",
      [],
      () => void invoke("desktop_hide").catch((e) => setIssue(errorMessage(e))),
    ],
    [
      "theme",
      scheme() === "dark" ? "Switch to light" : "Switch to dark",
      "View",
      [],
      () => setPrefs({ mode: scheme() === "dark" ? "light" : "dark" }),
    ],
    ["bigger", "Larger text", "View", ["Mod+="], () => resize(1)],
    ["smaller", "Smaller text", "View", ["Mod+-"], () => resize(-1)],
    ["normal", "Normal text size", "View", ["Mod+0"], () => resize(0)],
    [
      "write",
      "Write a message",
      "Conversation",
      ["Mod+L"],
      () => {
        setSettings(false);
        requestAnimationFrame(() => field.current?.focus());
      },
    ],
    [
      "start",
      "Start conversation",
      "Conversation",
      [],
      () => void start(true),
      active
        ? "It has already started"
        : needsFolder && "Choose a folder first",
    ],
    [
      "attach",
      "Attach files",
      "Conversation",
      ["Mod+U"],
      () => attach.current(),
      noFiles,
    ],
    [
      "agent",
      "Choose agent and model",
      "Conversation",
      ["Mod+Shift+M"],
      () => {
        const at = document.querySelector(".agent-open");
        if (at) pickAgent(at);
      },
    ],
    [
      "mic",
      voice.listening ? "Stop microphone" : "Start microphone",
      "Conversation",
      ["Mod+Shift+D"],
      () => void microphone(),
      missing("voice") || needsFolder || busy || voice.busy,
    ],
    [
      "pause",
      paused ? "Resume watching" : "Pause watching",
      "Conversation",
      ["Mod+Alt+S"],
      () => void start(!paused),
      !(active && (!screenOff || paused)) && "Nothing is being watched",
    ],
    [
      "stop",
      "Stop everything",
      "Conversation",
      ["Mod+Alt+X"],
      () => void end(),
      idle,
    ],
    ...Array.from({ length: 9 }, (_, i) => [
      "chat" + (i + 1),
      "Go to chat " + (i + 1),
      "Chats",
      ["Mod+" + (i + 1)],
      () => inOrder[i] && void openChat(inOrder[i]),
      false,
      true,
    ]),
  ].map((row) => {
    const [id, title, group, keys, run, off, hidden] = row as [
      string,
      string,
      string,
      string[],
      () => void,
      (string | boolean)?,
      boolean?,
    ];
    return { id, title, group, keys, run, off, hidden };
  });
  const keyOf = (id: string) => {
    const c = commands.find((c) => c.id === id);
    return c && keysOf(c, prefs.keys)[0];
  };
  const tip = (id: string, text: string) => {
    const combo = keyOf(id);
    return combo ? text + "\t" + combo : text;
  };
  useShortcuts(commands);
  function findAll(query: string, tab: string): Entry[] {
    const q = query.toLowerCase();
    const talks = searchChats(chats, query).map(({ chat, snippet }) => ({
      id: "chat-" + chat.id,
      group: "Chats",
      label: chat.title,
      hint: snippet || chat.project + (chat.archived ? " · Archived" : ""),
      icon: chat.archived ? <Archive /> : <MessageCircle />,
      run: () => void openChat(chat),
    }));
    const act = commands
      .filter((c) => !c.hidden && c.id !== "menu")
      .filter((c) => c.title.toLowerCase().includes(q) && (q || !c.off))
      .sort(
        (a, b) =>
          Number(b.title.toLowerCase().startsWith(q)) -
          Number(a.title.toLowerCase().startsWith(q)),
      )
      .map((c) => {
        const Icon = commandIcons[c.id] ?? ChevronRight;
        return {
          id: c.id,
          group: "Actions",
          label: c.title,
          icon: <Icon />,
          keys: keyOf(c.id),
          off: c.off,
          run: c.run,
        };
      });
    const pages = sections
      .filter(([, name]) => name.toLowerCase().includes(q))
      .map(([id, name, Icon]) => ({
        id: "settings-" + id,
        group: "Settings",
        label: name,
        icon: <Icon />,
        run: () => go(id),
      }));
    const notes = book.entries
      .filter(
        (e) =>
          e.kind === "note" && !e.until && e.text.toLowerCase().includes(q),
      )
      .map((e) => ({
        id: "note-" + e.id,
        group: "Notes",
        label: e.text,
        hint: e.project,
        icon: <NotebookText />,
        run: () => copy(e.text, "Note copied"),
      }));
    if (tab === "Chats") return talks.slice(0, 50);
    if (tab === "Actions") return act;
    if (tab === "Settings") return pages;
    if (tab === "Notes") return notes.slice(0, 50);
    if (!q) {
      const quick = ["new", "agent", "settings"];
      return [
        ...act.filter((a) => quick.includes(a.id)),
        ...talks.slice(0, 5),
        ...act
          .filter((a) => !quick.includes(a.id))
          .map((a) => ({ ...a, group: "More actions" })),
      ];
    }
    return [
      ...act.slice(0, 6),
      ...talks.slice(0, 8),
      ...book.projects
        .filter((p) => p.toLowerCase().includes(q))
        .map((p) => ({
          id: "project-" + p,
          group: "Projects",
          label: "New chat in " + p,
          icon: <Folder />,
          run: () => void openChat(undefined, p),
        })),
      ...pages,
      ...notes.slice(0, 5),
    ];
  }
  const slash: Suggestion[] = [
    ...(agentOptions?.commands ?? []).map((c) => ({
      label: "/" + c.name.replace(/^\//, ""),
      hint: c.description,
      icon: <SquareSlash />,
      insert: "/" + c.name.replace(/^\//, "") + " ",
    })),
    ...[
      {
        label: "Goal",
        hint: "Say what you want to get done",
        icon: <TargetIcon />,
        insert: "My goal is to ",
      },
      {
        label: "Remember",
        hint: "Save a note in this project",
        icon: <Bookmark />,
        insert: "Remember that ",
      },
      {
        label: "Notes",
        hint: "Show this project’s notes",
        icon: <NotebookText />,
        insert: "Show my notes",
      },
      {
        label: "Recap",
        hint: "See where you left off",
        icon: <History />,
        insert: "Where did we leave off?",
      },
      ...(active && !screenOff
        ? [
            {
              label: "Watch for",
              hint: "Tell you when text shows up",
              icon: <Bell />,
              insert: "Watch for ",
            },
          ]
        : []),
      ...(plan.executor
        ? [
            {
              label: "Delegate",
              hint: "Give a task to " + plan.taskName,
              icon: <Forward />,
              insert: "Delegate ",
            },
          ]
        : []),
      {
        label: "New chat",
        hint: "Start over in this project",
        icon: <SquarePen />,
        run: () => void openChat(),
      },
      {
        label: "Model",
        hint: "Choose who answers, and how",
        icon: <Bot />,
        run: () => commands.find((c) => c.id === "agent")!.run(),
      },
    ],
  ];
  const mentions: Suggestion[] = noFiles
    ? []
    : [
        ...book.entries
          .filter(
            (e) => e.project === book.project && e.kind === "note" && !e.until,
          )
          .map((e) => ({
            label: titleOf(e.text),
            hint: "Note",
            icon: <NotebookText />,
            run: () =>
              setAttached((old) => [...old, textFile(titleOf(e.text), e.text)]),
          })),
        ...order(chats, "at")
          .filter((c) => c.id !== chatId)
          .map((c) => ({
            label: c.title,
            hint: c.project,
            icon: <MessageCircle />,
            run: () =>
              setAttached((old) => [...old, textFile(c.title, asMarkdown(c))]),
          })),
      ];
  const actsNow = useRef({} as Acts);
  actsNow.current = {
    edit: (t) => {
      setQuestion(t.text);
      field.current?.focus();
    },
    again: (t) => void submit(false, t.text),
    branch: (t) => thisChat && branch(thisChat, t.id),
    remember: (t) => {
      const next = retain(book, "note", t.text, "Saved from a chat");
      if (next !== book) setBook(next);
      toast(
        next === book
          ? "Couldn’t save that note"
          : t.text.length > 650
            ? "Saved the first part as a note"
            : "Saved as a note",
      );
    },
    speak: (t) => voice.speak(t.text.slice(0, 1200), Date.now()),
    changes: () => show("changes"),
  };
  // One set of handlers for all messages, so typing doesn't draw them again.
  const acts = useMemo<Acts>(
    () => ({
      edit: (t) => actsNow.current.edit(t),
      again: (t) => actsNow.current.again(t),
      branch: (t) => actsNow.current.branch(t),
      remember: (t) => actsNow.current.remember(t),
      speak: voice.enabled ? (t) => actsNow.current.speak!(t) : undefined,
      changes: () => actsNow.current.changes(),
    }),
    [voice.enabled],
  );
  const changeSteps = useMemo(
    () => history.flatMap((t) => (t.steps?.length ? [t.steps] : [])),
    [history],
  );
  const past = useMemo(
    () => history.flatMap((t) => (t.who === "You" ? [t.text] : [])).reverse(),
    [history],
  );
  // The local model reads a short question. Agents take whole documents.
  const limit = noFiles ? 350 : 20000;
  const talksTo = active ? external : workspace;
  const lookup = useLookup(talksTo);
  const matching = (list: Suggestion[], query: string) => {
    const q = query.toLowerCase();
    const named = (s: Suggestion) => s.label.toLowerCase().includes(q);
    return list
      .filter((s) => named(s) || s.hint?.toLowerCase().includes(q))
      .sort((a, b) => Number(named(b)) - Number(named(a)));
  };
  const offer = (sign: Sign, query: string) =>
    sign === "/"
      ? matching(slash, query)
      : sign === "@"
        ? [
            // A few of these, so the files stay in sight.
            ...matching(mentions, query).slice(0, talksTo?.cwd ? 5 : 40),
            ...lookup.suggest(sign, query),
          ]
        : lookup.suggest(sign, query);
  const { model: modelName, effort } = modelLabel(talksTo ? tuning : []);
  const addItems = (): Item[] => [
    {
      label: "Attach files or pictures",
      icon: <Paperclip />,
      keys: keyOf("attach"),
      off: noFiles,
      run: () => attach.current(),
    },
    ...(watching
      ? [
          {
            label: "Summarize the window",
            icon: <TextAlignStart />,
            off: !ready && "Waiting for a view",
            run: () => void ask("What is on my screen?"),
          },
          {
            label: "Bring the window forward",
            icon: <AppWindow />,
            off: !ready && "Waiting for a view",
            run: () => void ask("Focus this window"),
          },
        ]
      : []),
    {
      label: "Files, notes and earlier chats",
      icon: <NotebookText />,
      hint: "Or type @",
      off: noFiles,
      run: () => {
        setQuestion((v) => (v && !/\s$/.test(v) ? v + " @" : v + "@"));
        field.current?.focus();
      },
    },
    {
      label: "Commands",
      icon: <SquareSlash />,
      hint: "Or type /",
      off: !!question && "Clear the message first",
      run: () => {
        setQuestion("/");
        field.current?.focus();
      },
    },
  ];
  const orbState: OrbState = voice.speaking
    ? "speaking"
    : thinking || background
      ? "thinking"
      : voice.listening
        ? "listening"
        : "idle";
  const watching = active && !screenOff;
  type Tab = [
    "screen" | "changes" | "tasks" | "checklist",
    string,
    LucideIcon,
    ReactNode?,
  ];
  const tabs = [
    watching && ["screen", "Screen", Monitor],
    !!canChange && ["changes", "Changes", FileDiff, canChange],
    active && ["tasks", "Activity", History],
    active &&
      loaded && [
        "checklist",
        "Checklist",
        ListChecks,
        run && run.proofs.filter(Boolean).length + "/" + run.proofs.length,
      ],
  ].filter(Boolean) as Tab[];
  const view = changes
    ? "changes"
    : timeline
      ? "tasks"
      : panel
        ? "checklist"
        : "screen";
  const showSide =
    !compact &&
    (view === "changes" ||
      (active && (view !== "screen" || (watching && side))));
  function show(next: "screen" | "tasks" | "checklist" | "changes") {
    setChanges(next === "changes");
    setTimeline(next === "tasks");
    setPanel(next === "checklist");
    if (next === "screen") setSide(true);
  }
  function hideSide() {
    show("screen");
    setSide(false);
    setFull(false);
  }
  const toggleSide = () =>
    showSide
      ? hideSide()
      : show(watching ? "screen" : canChange ? "changes" : "tasks");
  const noCapture = missing("capture");
  const noVoice = missing("voice");
  const next = run ? nextStep(run) : -1;
  const route = [
    workspace && plan.screenAgent && (target || watching)
      ? plan.conversation +
        (plan.screen === "auto"
          ? " gets the window’s image and text."
          : " gets the window’s text.")
      : "",
    (target || watching) && !plan.screenAgent && plan.vision !== "Local vision"
      ? "Screen questions go to " + plan.vision + "."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  // Said where you choose the window, so it is there when it matters.
  const notice =
    (target && !watching
      ? (target === "follow"
          ? "Reads every window you switch to, private ones included."
          : target === "group"
            ? "Reads the front window of the ones you pick, new tabs included."
            : "Reads everything visible in that window, new tabs included.") +
        " "
      : "") + route;
  const sourceLabel = active ? "Resume source" : "Capture source";
  const noWindow = noCapture ? "No screen sharing" : "No window";
  const shown = targets.find((t) => t.id === target);
  const targetName = shown
    ? shown.app + " · " + shown.title
    : ({ follow: "Follow the front window", group: "Follow selected windows" }[
        target
      ] ?? noWindow);
  const canPick = !active || screenOff;
  const toggleDetails = () =>
    roomy ? setPrefs({ details: !prefs.details }) : setPopped(!popped);
  const showDetails = !compact && (roomy ? prefs.details : popped);
  const slots = thread.current?.slots;
  const details = showDetails && (
    <Details over={!roomy} close={() => setPopped(false)}>
      <section aria-label="Window">
        {canPick ? (
          <Pick
            icon={<AppWindow />}
            label={targetName}
            tip={noCapture || notice}
          >
            <select
              aria-label={sourceLabel}
              value={target}
              disabled={busy || !!noCapture}
              onPointerEnter={() => void refresh()}
              onFocus={() => void refresh()}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">{noWindow}</option>
              <option value="follow">Follow the front window</option>
              {features.some((f) => f.id === "group") && (
                <option value="group">Follow selected windows</option>
              )}
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.app} · {t.title}
                </option>
              ))}
            </select>
          </Pick>
        ) : (
          <Line
            icon={<AppWindow />}
            label={frame?.target.title ?? targetName}
            tip={route || undefined}
            onClick={() => show("screen")}
          />
        )}
        {canPick && target === "group" && (
          <div
            className="window-set"
            role="group"
            aria-label="Windows to follow"
          >
            {targets.map((t) => (
              <label key={t.id} title={t.app + " · " + t.title}>
                <input
                  type="checkbox"
                  checked={selected.includes(t.id)}
                  disabled={busy}
                  onChange={() =>
                    setSelected((ids) =>
                      ids.includes(t.id)
                        ? ids.filter((id) => id !== t.id)
                        : [...ids, t.id],
                    )
                  }
                />
                <span>{t.title}</span>
              </label>
            ))}
          </div>
        )}
        {watching ? (
          <Line
            icon={<Pause />}
            label="Pause watching"
            off={busy}
            onClick={() => void start(true)}
          />
        ) : (
          target && (
            <Line
              icon={<Play />}
              label={
                paused
                  ? "Resume watching"
                  : active
                    ? "Share window"
                    : "Start watching"
              }
              tip={
                readyToWatch ? notice || undefined : "Pick at least two windows"
              }
              off={busy || !readyToWatch}
              onClick={() => void start(false)}
            />
          )
        )}
      </section>
      <section aria-label="Project">
        <Pick icon={<Folder />} label={book.project} tip="Project">
          <select
            aria-label="Current project"
            value={book.project}
            disabled={active || busy || voice.busy || !loaded}
            onChange={(e) => setBook((b) => changeProject(b, e.target.value))}
          >
            {book.projects.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Pick>
        {workspace && (
          <Line
            icon={<FolderCode />}
            label={
              workspace.cwd.split(/[/\\]/).filter(Boolean).at(-1) ??
              "Choose folder…"
            }
            tip={
              active
                ? workspace.cwd + " · A new chat can use another folder"
                : workspace.cwd || "Where " + plan.conversation + " works"
            }
            off={active || !loaded}
            onClick={() => void chooseFolder(workspace.agent)}
          />
        )}
        {!!canChange && (
          <Line
            icon={<FileDiff />}
            label="Changes"
            value={<Tally {...changed} />}
            onClick={() => show("changes")}
          />
        )}
      </section>
      {slots && (
        <section aria-label="Agents">
          <Line
            icon={<Bot />}
            label="Agents"
            value={slots.length}
            off={locked}
            onClick={() => {
              setPopped(false);
              setSwitching(true);
            }}
          />
        </section>
      )}
      {external && agentOptions?.usage && (
        <section aria-label="Context">
          <Context {...agentOptions.usage} />
        </section>
      )}
    </Details>
  );
  // Everything that is running, behind the one thing that shows it runs.
  const sessionItems = (resize = true): Item[] => [
    ...(!screenOff || paused
      ? [
          {
            label: paused ? "Resume watching" : "Pause watching",
            icon: paused ? <Play /> : <Pause />,
            keys: keyOf("pause"),
            off:
              busy || (paused && !readyToWatch && "Choose a window to watch"),
            run: () => void start(!paused),
          },
        ]
      : []),
    ...(resize
      ? [
          {
            label: compact ? "Full window" : "Small window on top",
            icon: compact ? <Maximize2 /> : <PictureInPicture2 />,
            keys: keyOf("mini"),
            run: () => void size(!compact),
          },
        ]
      : []),
    ...(resize && compact
      ? [
          {
            label: "Floating button",
            icon: <Minimize2 />,
            run: () => void size(true, true),
          },
        ]
      : []),
    {
      label: watching || paused ? "Stop watching" : "End conversation",
      icon: <CircleStop />,
      keys: shortcut ? "Ctrl+Alt+Shift+X" : keyOf("stop"),
      run: () => void end(),
    },
  ];
  const label =
    status === "Screen off"
      ? external
        ? plan.conversation
        : "In conversation"
      : status;
  const live = (resize = true) => (
    <button
      className={"quiet live" + (status === "Watching" ? " on" : "")}
      title={
        [frame?.target.title, route].filter(Boolean).join(" · ") || undefined
      }
      aria-label={label}
      aria-haspopup="menu"
      onClick={(e) => openMenu(e.currentTarget, sessionItems(resize))}
    >
      <i />
      <span>
        {label}
        {watching && target === "group"
          ? " · " + selected.length + " windows"
          : ""}
      </span>
    </button>
  );
  const asking =
    proposal &&
    (proposal.tool
      ? askTo(proposal.tool, proposal.target.title)
      : proposal.line
        ? {
            title: "Show this line in " + proposal.target.app + "?",
            detail: frame?.lines[lineIndex]?.text ?? proposal.line,
            act: "Show",
          }
        : {
            title: "Switch to " + proposal.target.app + "?",
            detail: proposal.target.title,
            act: "Switch",
          });
  const micButton = (
    <button
      type="button"
      className={"icon " + (voice.listening ? "hot" : "quiet")}
      title={
        noVoice || (voice.listening ? "Stop microphone" : "Start microphone")
      }
      aria-label={voice.listening ? "Stop microphone" : "Start microphone"}
      disabled={busy || voice.busy || !usable || needsFolder || !!noVoice}
      onClick={() => void microphone()}
    >
      <Mic />
    </button>
  );
  if (orb && active)
    return (
      <main className="desk floating" data-tauri-drag-region>
        <button
          className="quiet"
          aria-label="Expand orb"
          title="Open FastTalk"
          onClick={() => void size(false)}
        >
          <Orb state={orbState} />
        </button>
        <small data-tauri-drag-region>{voiceState}</small>
        <div>
          {micButton}
          <button
            className="quiet icon"
            title="Expand"
            aria-label="Expand"
            onClick={() => void size(false)}
          >
            <Maximize2 />
          </button>
          <button
            className="quiet icon danger"
            title="Stop"
            aria-label="Stop"
            onClick={() => void end()}
          >
            <Square fill="currentColor" />
          </button>
        </div>
      </main>
    );
  const palette: ReactNode = menu && (
    <CommandMenu
      key={menu}
      find={findAll}
      tabs={["All", "Chats", "Actions", "Settings", "Notes"]}
      start={menu === "chats" ? "Chats" : "All"}
      close={() => {
        setMenu(false);
        field.current?.focus();
      }}
    />
  );
  if (settings)
    return (
      <>
        {palette}
        <Notebook
          key={settings}
          commands={commands}
          erase={(chat) => void erase(chat)}
          section={settings}
          features={features}
          book={book}
          setBook={setBook}
          token={token}
          setToken={setToken}
          onClose={() => setSettings(false)}
          live={voice.busy || voice.listening}
          session={
            active && (
              <div className="tools">
                {approval || task.approval ? (
                  <button onClick={() => setSettings(false)}>
                    {approval ? plan.conversation : task.name} needs an answer
                  </button>
                ) : (
                  live(false)
                )}
              </div>
            )
          }
          locked={active}
          saving={saving}
          problem={problem}
          metrics={voice.timings.current}
        />
      </>
    );
  return (
    <main className={"desk" + (compact ? " mini" : "")}>
      {palette}
      {zoom && frame && (
        <Zoom
          src={"data:image/jpeg;base64," + frame.image}
          title={frame.target.title}
          close={() => setZoom(false)}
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
          initial={switching === true ? undefined : switching}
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
          change={configure}
          command={(v) => {
            setQuestion(v);
            setInspectAgent(false);
          }}
          close={() => setInspectAgent(false)}
        />
      )}
      {nav && !compact && (
        <Sidebar
          project={book.project}
          projects={book.projects}
          chats={chats}
          current={chatId}
          state={
            approval || task.approval
              ? "waiting"
              : thinking || background
                ? "working"
                : ""
          }
          loaded={loaded}
          kept={book.keepChats}
          keep={keepChats}
          menu={chatMenu}
          pin={(c) => setChat(c.id, { pinned: !c.pinned })}
          archive={archive}
          open={(c) => void openChat(c)}
          create={(project) => void openChat(undefined, project)}
          add={(name) => {
            if (book.projects.length < 24) void openChat(undefined, name);
          }}
          rename={(from, to) => {
            if (session.current && from === book.project)
              return toast("Stop the conversation first");
            const next = renameProject(book, from, to);
            if (next === book)
              toast("There is already a project with that name");
            else setBook(next);
          }}
          remove={(name) => void dropProject(name)}
          search={() => setMenu("all")}
          back={stepTo(-1)}
          forward={stepTo(1)}
          settings={(section) => setSettings(section ?? "general")}
          workflows={active || busy || voice.busy ? undefined : workflows}
          tip={tip}
          close={() => setNav(false)}
        />
      )}
      <section
        ref={middle}
        className={"companion" + (details && roomy ? " beside" : "")}
        onClick={() => narrow.matches && nav && setNav(false)}
      >
        <header className="bar" data-tauri-drag-region>
          {!nav && !compact && (
            <button
              className="quiet icon"
              title={tip("sidebar", "Show sidebar")}
              aria-label="Show sidebar"
              onClick={() => setNav(true)}
            >
              <PanelLeft />
            </button>
          )}
          {compact && <Orb state={orbState} />}
          {!compact && (
            <div className="crumbs" data-tauri-drag-region>
              {(thisChat || active) && (
                <button
                  className="quiet"
                  title={
                    thisChat && thisChat.title.length > 40
                      ? thisChat.title
                      : undefined
                  }
                  aria-label="Chat menu"
                  onClick={(e) =>
                    openMenu(e.currentTarget, [
                      ...(active ? sessionItems() : []),
                      ...(active && thisChat ? ["-" as const] : []),
                      ...(thisChat ? chatMenu(thisChat) : []),
                    ])
                  }
                >
                  <span>{thisChat?.title ?? "New chat"}</span>
                  <ChevronDown />
                </button>
              )}
              {!nav && <span data-tauri-drag-region>{book.project}</span>}
            </div>
          )}
          <div className="tools">
            {/* The next message starts watching it, so it shows without the card too. */}
            {!active && target && !showDetails ? (
              <button
                className="quiet live"
                title={notice}
                aria-label={"Picked: " + targetName}
                onClick={compact ? undefined : toggleDetails}
              >
                <i />
                <span>{targetName}</span>
              </button>
            ) : (
              (watching || paused || compact) && live()
            )}
            {compact ? (
              <button
                className="quiet icon"
                title={tip("mini", "Full window")}
                aria-label="Expand"
                onClick={() => void size(false)}
              >
                <Maximize2 />
              </button>
            ) : (
              <button
                className="quiet icon details-open"
                title={tip("details", "Thread details")}
                aria-label="Thread details"
                aria-pressed={showDetails}
                onClick={toggleDetails}
              >
                <SquareMenu />
              </button>
            )}
            {!compact && (active || !!canChange) && (
              <button
                className="quiet icon"
                title={tip(
                  "side",
                  showSide ? "Hide side panel" : "Show side panel",
                )}
                aria-label="Side panel"
                aria-pressed={showSide}
                onClick={toggleSide}
              >
                <PanelRight />
              </button>
            )}
          </div>
        </header>
        <div className="thread">
          {details}
          {finding && (
            <Find
              inside={chat}
              changed={history}
              close={() => {
                setFinding(false);
                field.current?.focus();
              }}
            />
          )}
          <div
            className="turns"
            aria-live="polite"
            ref={chat}
            onScroll={(e) => {
              const box = e.currentTarget;
              // Moving up means reading, so an answer must not pull it back down.
              const end = box.scrollHeight - box.clientHeight;
              const up = box.scrollTop < height.current && end >= floor.current;
              height.current = box.scrollTop;
              floor.current = end;
              const left = end - box.scrollTop;
              // Text can also have grown since it was moved to the end.
              if (up) leave(left > 1);
              else if (left <= 60) leave(false);
              setQuote(undefined);
            }}
            onPointerDown={() => setQuote(undefined)}
            onPointerUp={() =>
              // The selection is only final once this event is over.
              setTimeout(() => {
                const chosen = getSelection();
                const text = chosen?.toString().trim();
                if (!text || !chosen!.rangeCount) return;
                const range = chosen!.getRangeAt(0);
                const from = range.commonAncestorContainer;
                const el = from instanceof Element ? from : from.parentElement;
                if (!el?.closest(".turns")) return;
                const box = range.getBoundingClientRect();
                setQuote({
                  x: Math.max(70, box.left + box.width / 2),
                  y: Math.max(56, box.top),
                  text,
                });
              })
            }
          >
            {!history.length && !queued && (
              <div className="greeting">
                <Orb state={orbState} />
                <h1>
                  {active
                    ? screenOff
                      ? "Talk to " + (external ? plan.conversation : "FastTalk")
                      : "Ask about your window"
                    : "What are you working on?"}
                </h1>
                {!compact && screenOff === active && (
                  <div className="suggestions">
                    {(external || (!active && workspace)
                      ? ["Summarize this project", "What should I do next?"]
                      : ["Where did we leave off?", "Show my notes"]
                    ).map((text) => (
                      <button
                        key={text}
                        className="quiet"
                        onClick={() => setQuestion(text)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {history.map((t, i) => (
              <Message key={t.id} turn={t} acts={acts}>
                {t.help &&
                i === history.length - 1 &&
                frame?.target.id === t.help.id &&
                frame.target.title === t.help.title ? (
                  <button className="quiet" onClick={() => quiet(t.help!)}>
                    Suggest less often
                  </button>
                ) : undefined}
              </Message>
            ))}
            {queued && (
              <>
                <div className="turn You">{queued}</div>
                <div className="working">
                  <small className="shimmer">
                    {active ? "Waiting for a view" : "Starting…"}
                  </small>
                </div>
              </>
            )}
            {thinking && agentTurn.current && (
              <>
                <Working work={shownWork}>
                  {!approval && (
                    <button className="quiet" onClick={detach}>
                      Run in background
                    </button>
                  )}
                </Working>
                {shownWork.text && (
                  <div className="turn writing">
                    <Answer text={shownWork.text} />
                  </div>
                )}
              </>
            )}
            {thinking && !agentTurn.current && (
              <div className="working">
                <small className="shimmer">
                  {screenOff ? "Thinking…" : "Checking the captured view…"}
                </small>
              </div>
            )}
          </div>
          {!compact && <Rail turns={history} inside={chat} />}
          {away && (
            <button
              className="to-end"
              title="Latest"
              aria-label="Scroll to the latest message"
              onClick={() => {
                follow();
                chat.current?.scrollTo({ top: chat.current.scrollHeight });
              }}
            >
              <ArrowDown />
            </button>
          )}
          {quote && (
            <button
              className="quote"
              style={{ left: quote.x, top: quote.y }}
              onClick={() => {
                const lines = quote.text
                  .slice(0, limit - 60)
                  .replace(/^/gm, "> ");
                setQuestion((v) => (v ? v + "\n" : "") + lines + "\n\n");
                setQuote(undefined);
                getSelection()?.empty();
                field.current?.focus();
              }}
            >
              <TextQuote />
              Add to chat
            </button>
          )}
        </div>
        <div className="dock">
          <div className="cards">
            {approval && (
              <Permission approval={approval} name={plan.conversation} />
            )}
            {task.approval && (
              <Permission
                approval={task.approval}
                name={"Task · " + task.name}
              />
            )}
            {run && run.pending !== undefined && !proposal && (
              <div className="offer" role="group" aria-label="Question">
                <span>
                  Is this step done?
                  <small>
                    {run.list.steps[run.pending].label} · I can’t see any sign
                    of it
                  </small>
                </span>
                <div>
                  <button
                    className="quiet"
                    onClick={() => updateRun(acknowledge(run))}
                  >
                    Not yet
                  </button>
                  <button
                    className="primary"
                    onClick={() => mark(run.pending!)}
                  >
                    Mark done
                  </button>
                </div>
              </div>
            )}
            {asking && proposal && (
              <div className="offer" role="group" aria-label="Question">
                <span>
                  {asking.title}
                  {asking.detail && <small>{asking.detail}</small>}
                </span>
                <div>
                  <button
                    className="quiet"
                    onClick={() => {
                      setProposal(null);
                      append({
                        who: "Activity",
                        text: "Dismissed. No action taken.",
                      });
                    }}
                  >
                    Not now
                  </button>
                  <button
                    className="primary"
                    disabled={!!proposal.line && lineIndex < 0}
                    onClick={() => void confirm()}
                  >
                    {asking.act}
                  </button>
                </div>
              </div>
            )}
            {(issue || voice.error || problem) && (
              <p role="alert">{issue || voice.error || problem}</p>
            )}
          </div>
          <div className="tray">
            {!compact &&
              (thinking || background) &&
              shownWork.plan.some((p) => p.status !== "completed") && (
                <Plan plan={shownWork.plan} />
              )}
            {!!queue.length && (
              <div className="queue">
                {held && (
                  <div className="strip">
                    <span>Waiting, because you stopped the answer</span>
                    <button
                      className="quiet"
                      onClick={() => setHeldQueue(false)}
                    >
                      Continue
                    </button>
                  </div>
                )}
                {queue.map((w) => (
                  <div className="strip" key={w.id}>
                    <CornerDownRight />
                    <span title={w.text}>{w.text}</span>
                    <button
                      className="quiet"
                      title="Send it now and interrupt"
                      disabled={!!approval}
                      onClick={() => {
                        setQueue((q) => q.filter((o) => o !== w));
                        void ask(w.text, w.files);
                      }}
                    >
                      Steer
                    </button>
                    <button
                      className="quiet icon"
                      title="Edit"
                      aria-label="Edit queued message"
                      onClick={() => {
                        setQueue((q) => q.filter((o) => o !== w));
                        setQuestion((v) =>
                          [w.text, v].filter(Boolean).join(" "),
                        );
                        setAttached((old) => [...w.files, ...old].slice(0, 10));
                        field.current?.focus();
                      }}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="quiet icon"
                      title="Remove"
                      aria-label="Remove queued message"
                      onClick={() => setQueue((q) => q.filter((o) => o !== w))}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {objective && (
              <div className="strip goal" title={objective}>
                <span>
                  <b>Goal</b> {objective}
                </span>
                <button
                  className="quiet icon"
                  title="Clear goal"
                  aria-label="Clear goal"
                  onClick={() => void ask("Clear my goal")}
                >
                  <X />
                </button>
              </div>
            )}
            {background && (
              <div className="strip">
                <span>
                  <b>{plan.conversation}</b> is working in the background
                </span>
                <button
                  className="quiet"
                  aria-label="Cancel background task"
                  onClick={cancelBackground}
                >
                  Cancel
                </button>
              </div>
            )}
            {!!slot?.pending.length && !thinking && !background && (
              <div className="strip">
                <span>
                  {slot.pending.length}{" "}
                  {slot.pending.length === 1 ? "exchange goes" : "exchanges go"}{" "}
                  to {slot.name} with your next question
                </span>
                <button
                  className="quiet"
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
            {active && (
              <TaskBar
                task={task}
                inspect={() => setInspectTask(true)}
                delegate={() =>
                  delegate(delegatedRequest(question) ?? question)
                }
                ready={!busy && !!question.trim()}
              />
            )}
            {run && run.pending === undefined && view !== "checklist" && (
              <div className="strip">
                <span>
                  <b>
                    {run.proofs.filter(Boolean).length}/{run.proofs.length}
                  </b>{" "}
                  {next < 0 ? "Checklist complete" : run.list.steps[next].label}
                </span>
                {!compact && (
                  <button className="quiet" onClick={() => show("checklist")}>
                    Open checklist
                  </button>
                )}
              </div>
            )}
          </div>
          <Composer
            field={field}
            value={question}
            set={setQuestion}
            submit={(other) => void submit(other)}
            stop={cancel}
            working={thinking || voice.speaking}
            disabled={!usable}
            limit={limit}
            suggest={offer}
            look={lookup.look}
            empty={lookup.empty}
            files={attached}
            setFiles={setAttached}
            noFiles={noFiles}
            past={past}
            placeholder={
              noFiles
                ? "Ask anything. / commands"
                : "Ask anything. @ files, $ skills, / commands"
            }
            top={
              (voice.listening || voice.busy) && (
                <div className="hearing">
                  <Orb state={voice.speaking ? "speaking" : "listening"} />
                  <span>{voice.partial || voiceState}</span>
                </div>
              )
            }
            left={(choose) => {
              attach.current = choose;
              return (
                !compact &&
                (watching ? (
                  <button
                    type="button"
                    className="quiet icon"
                    title="Add files and more"
                    aria-label="Add files and more"
                    onClick={(e) =>
                      openMenu(e.currentTarget.closest(".composer")!, [
                        { heading: "Add" },
                        ...addItems(),
                      ])
                    }
                  >
                    <Plus />
                  </button>
                ) : (
                  // The local model has no use for files.
                  !noFiles && (
                    <button
                      type="button"
                      className="quiet icon"
                      title={tip("attach", "Add files")}
                      aria-label="Add files"
                      onClick={choose}
                    >
                      <Paperclip />
                    </button>
                  )
                ))
              );
            }}
          >
            <i />
            {!compact && (
              <button
                type="button"
                className="quiet agent-open"
                aria-label="Agent controls"
                title={tip(
                  "agent",
                  (talksTo ? plan.conversation : "On this computer") +
                    " · Choose model",
                )}
                onClick={(e) => pickAgent(e.currentTarget)}
              >
                <Logo of={talksTo?.agent} />
                <span>{talksTo ? modelName || plan.conversation : local}</span>
                {effort && <small>{effort}</small>}
              </button>
            )}
            {voice.listening && (
              <button
                type="button"
                className="quiet icon"
                title={voice.enabled ? "Mute replies" : "Speak replies"}
                aria-label={voice.enabled ? "Mute replies" : "Speak replies"}
                onClick={voice.toggleSound}
              >
                {voice.enabled ? <Volume2 /> : <VolumeX />}
              </button>
            )}
            {micButton}
            {(thinking || voice.speaking) && !question && !attached.length ? (
              <button
                className="stop send"
                aria-label="Interrupt"
                title={"Stop\tEscape"}
                type="button"
                onClick={cancel}
              >
                <Square fill="currentColor" />
              </button>
            ) : (
              <button
                className="primary send"
                aria-label="Send"
                title={
                  (thinking
                    ? prefs.followUp === "queue"
                      ? "Queue"
                      : "Steer"
                    : "Send") +
                  (prefs.send === "mod" ? "\tMod+Enter" : "\tEnter")
                }
                disabled={
                  busy ||
                  !!queued ||
                  needsFolder ||
                  (!question.trim() && !attached.length) ||
                  (!active && !target && !loaded)
                }
              >
                {!thinking ? (
                  <ArrowUp />
                ) : prefs.followUp === "queue" ? (
                  <ListPlus />
                ) : (
                  <CornerUpRight />
                )}
              </button>
            )}
          </Composer>
        </div>
      </section>
      {showSide && (
        <aside
          className={"side" + (full ? " full" : "")}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            if (full) setFull(false);
            else if (watching && view !== "screen") show("screen");
            else hideSide();
          }}
        >
          {!full && (
            <Resizer panel="side" label="Side panel width" close={hideSide} />
          )}
          <header className="bar tabs" data-tauri-drag-region>
            {tabs.map(([id, name, Icon, badge]) => (
              <button
                key={id}
                className={
                  "quiet" +
                  (id === "checklist" && run && gap(run) >= 0 ? " needs" : "")
                }
                title={view === id ? undefined : name}
                aria-label={name}
                aria-pressed={view === id}
                onClick={() => show(id)}
              >
                <Icon />
                {view === id && name}
                {badge && <small>{badge}</small>}
              </button>
            ))}
            <i />
            <button
              className="quiet icon"
              title={full ? "Back beside the chat" : "Full view"}
              aria-label="Full view"
              aria-pressed={full}
              onClick={() => setFull(!full)}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </button>
          </header>
          <div className="pane">
            {view === "changes" ? (
              <ChangesPanel turns={changeSteps} />
            ) : view === "tasks" ? (
              <TaskPanel tracker={tasks.current} />
            ) : view === "checklist" ? (
              <ChecklistPanel
                book={book}
                run={run}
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
            ) : (
              <>
                <div className="screen">
                  {frame && readText ? (
                    <section className="read-view" aria-label="Recognized text">
                      {!frame.lines.length && (
                        <small>
                          {missing("text") || "No text in this view"}
                        </small>
                      )}
                      {frame.lines.map((line, i) => (
                        <button
                          className="quiet"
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
                        onClick={() => setZoom(true)}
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
                    <small>Waiting for a view</small>
                  )}
                  {frame && !readText && (
                    <button
                      className="icon over"
                      title="Enlarge"
                      aria-label="Enlarge picture"
                      onClick={() => setZoom(true)}
                    >
                      <Maximize2 />
                    </button>
                  )}
                </div>
                {frame && (
                  <div className="seen">
                    <p title={frame.target.title}>{frame.target.title}</p>
                    <small>
                      {frame.target.app} ·{" "}
                      {new Date(frame.at).toLocaleTimeString()}
                    </small>
                  </div>
                )}
                <div className="lines-list">
                  <button
                    className="quiet line task-link"
                    onClick={() => show("tasks")}
                  >
                    <History />
                    <span>
                      {frame && tasks.current.current
                        ? activityLabel(tasks.current.current)
                        : readingTask
                          ? "Reading task…"
                          : "Recent tasks"}
                    </span>
                    {frame && tasks.current.current && (
                      <small>Likely task</small>
                    )}
                    <ChevronRight />
                  </button>
                  {frame && (
                    <button
                      className="quiet line"
                      aria-label={readText ? "Preview" : "Read text"}
                      onClick={() => setReadText(!readText)}
                    >
                      {readText ? <Image /> : <ScanText />}
                      <span>{readText ? "Preview" : "Read text"}</span>
                      <small>
                        {frame.lines.length}{" "}
                        {frame.lines.length === 1 ? "line" : "lines"}
                      </small>
                      <ChevronRight />
                    </button>
                  )}
                  <form
                    className={"line" + (watch ? " set" : "")}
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
                      placeholder="Tell me when this text shows up…"
                      disabled={!!watch}
                      value={phrase}
                      onChange={(e) => setPhrase(e.target.value)}
                    />
                    {(watch || phrase.trim().length > 1) && (
                      <button disabled={!watch && !frame}>
                        {watch ? "Cancel alert" : "Watch once"}
                      </button>
                    )}
                  </form>
                </div>
                <h3>While it watches</h3>
                <div className="lines-list">
                  <label className="line">
                    <span>Local vision</span>
                    <input
                      type="checkbox"
                      className="switch"
                      aria-label="Local vision"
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
                  </label>
                  {visionTasks && (
                    <label className="line">
                      <span>Offer help across apps</span>
                      <input
                        type="checkbox"
                        className="switch"
                        checked={goalHelp}
                        onChange={(e) => setGoalHelp(e.target.checked)}
                      />
                    </label>
                  )}
                  <label className="line">
                    <span>Alert me when a build, test or deployment fails</span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={warnings}
                      onChange={(event) => setWarnings(event.target.checked)}
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </aside>
      )}
    </main>
  );
}

const commandIcons: Record<string, LucideIcon> = {
  new: SquarePen,
  search: Search,
  find: TextSearch,
  previous: ChevronUp,
  next: ChevronDown,
  pin: Pin,
  rename: Pencil,
  branch: GitBranch,
  archive: Archive,
  delete: Trash2,
  markdown: Copy,
  code: Code,
  back: ChevronLeft,
  forward: ChevronRight,
  settings: Settings,
  keys: Keyboard,
  memory: NotebookText,
  lab: FlaskConical,
  sidebar: PanelLeft,
  side: PanelRight,
  changes: FileDiff,
  details: SquareMenu,
  mini: PictureInPicture2,
  hide: EyeOff,
  theme: SunMoon,
  bigger: AArrowUp,
  smaller: AArrowDown,
  normal: ALargeSmall,
  write: TextCursorInput,
  attach: Paperclip,
  start: MessageCircle,
  agent: Bot,
  mic: Mic,
  pause: Pause,
  stop: CircleStop,
};

// The picture on its own, as large as the window allows.
function Zoom({
  src,
  title,
  close,
}: {
  src: string;
  title: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog
      className="zoom"
      ref={ref}
      aria-label={title}
      onClose={close}
      onClick={() => ref.current!.close()}
    >
      <img alt={title} src={src} />
    </dialog>
  );
}
// How free an agent is, by what it calls its modes.
const rightsIcon = (mode: string) =>
  /bypass|full|yolo|never/i.test(mode) ? (
    <LockOpen />
  ) : /edit|auto/i.test(mode) ? (
    <PenLine />
  ) : (
    <Lock />
  );
// The model on this computer.
const local = "Qwen3-VL";
