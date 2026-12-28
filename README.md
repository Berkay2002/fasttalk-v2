# FastTalk Desktop

FastTalk is a standalone, local-first voice assistant for Windows. Pick a window and keep working. Ask what changed, find a label, or have Jarvis tell you when a build fails. You can interrupt a spoken answer and continue by typing.

![FastTalk answering a question about a window and offering a highlight, with sample data](docs/desktop.png)

## One conversation across your desktop

Start with a question or say “My goal is to deliver a photo portfolio.” Work out a plan together. Share a window when you want feedback on what you see. Pause sharing to continue without new screen evidence. Jarvis keeps the goal and recent conversation through those transitions. Say “Clear my goal” to remove the priority or choose **Stop watching** to end the session.

Every chat stays in the sidebar, sorted by project. Pin, rename, branch, archive or search them. They go away when you quit unless you turn on **Keep chats after you quit**.

Click the logo and model in the message box to [switch sessions in one thread](docs/agents.md#switch-sessions-in-one-thread). Move between the local model, Claude Code, Codex and Hermes, reopen a saved conversation, or delegate work to a second agent. You choose whether to include recent exchanges. You can keep screen questions local while talking to your usual agent, or send selected screen evidence to that agent. Windows actions built into FastTalk require confirmation. Agent tools follow the agent’s own permissions.

## Use it on your desktop

[Build and install FastTalk Desktop](docs/desktop.md) on a Windows machine with an NVIDIA GPU. It also runs on Linux and builds for macOS. [Platforms](docs/platforms.md) lists what works where. Launch **FastTalk Desktop**, pick a window in the thread details at the top right and choose **Start watching**. Click **Watching** at the top to pause, stop or shrink it to a small window beside your work. The microphone is a separate opt-in. **Ctrl + Alt + Shift + X** stops everything from any app.

- Ask “What does this error mean?” for a local vision answer about the selected window.
- Ask “Where did 8427 come from?” for the earliest retained sighting, with the window title and time.
- Say “Watch for Approved” for a one-time alert, or enable build, test and deployment failure alerts.
- Ask “Highlight Settings” to see the match in the preview. Choose **Show** to bring the window forward with a brief outline around it.

Windows Graphics Capture supplies the images. Windows OCR reads visible text. Qwen3-VL handles free-form questions locally. Parakeet recognizes speech and Kokoro reads answers aloud. FastTalk has no general-purpose mouse, keyboard or shell tool.

## Follow work across apps

FastTalk uses local vision to infer the goal behind a shared view and relate it to recent tasks. Each accepted inference cites a phrase from the window. Built-in and project rules provide a fallback. Switch from reviewing a release to processing an invoice and ask “What did I switch from?” Open **Recent tasks** to see the matching phrase, apps and time. You can [teach it your own phrases](docs/desktop.md#recognize-tasks) per project. Inferred tasks never trigger actions.

![Task recognition and recent activity in FastTalk Desktop](docs/desktop-tasks.png)

Turn on **Offer help across apps** to catch possible discrepancies between related windows. Ask “What am I trying to accomplish?” for the working goal and the supporting observations. The [goal tracking guide](docs/desktop.md#follow-a-goal-across-apps) explains when FastTalk will offer help.

## Follow a real task

Choose **Checklist** while watching a window. Enter the status lines you expect to see, then ask “What’s left?” as you work. If “Deployment complete” appears before FastTalk sees “Tests passed”, it asks once about the gap. You can check the source and time of a match or reopen a mistaken step.

![A release checklist beside the conversation, with sample data](docs/desktop-checklist.png)

**Pause watching** clears the preview and pending desktop action while preserving your conversation and checklist. To talk without sharing a window, leave the picker on **No window** and write. See the [desktop guide](docs/desktop.md#track-a-checklist) for a checklist you can adapt.

## Make it yours

The [agent guide and capability matrix](docs/agents.md) cover setup, available tools and what was tested. Hermes uses its own configured provider. In a conversation, click the model in the message box for its models, effort, permissions and settings. The thread details at the top right hold the window, folder, agents and how full the agent’s context is. Type **/** for its commands. Files it changes show up under **Changes** beside the chat. Choose a separate **Task agent** to keep talking while it works. For example, say “Delegate, check the project instructions” to Hermes while chatting with Claude Code. Each agent uses its own settings and permissions.

**Settings** holds voice controls, saved memory and [provider settings](docs/providers.md). Choose open mic, push to talk or a wake phrase. Keep FastTalk in the system tray or shrink it to a floating button. Press **Ctrl + K** to find any chat, action, setting or note. Colors, fonts and shortcuts are yours to change. Startup, saved chat and window history are opt-in.

To the local model, say “Remember that release is Friday” to save a project note. Ask “Where did we leave off?” to recover recent saved context. Try “Open Notepad”, “Search files for invoice” or “Fill City with Stockholm”. Built-in actions require confirmation. FastTalk checks empty fields through Windows accessibility and never sends a submit command.

The built-in models and memory run without an external account. Search by meaning offline, preview Markdown notes and opt into Ollama or LM Studio embeddings, Piper speech or Hindsight recall independently. If you enable proactive help, **Suggest less often** adapts future suggestions for that app and project.

![Settings for voice, projects and local memory](docs/settings.png)

## Workflow lab

The **Workflow lab** is a separate, reproducible environment for measuring when an assistant should intervene. It follows drafts through known dependencies, answers from a step ledger and waits for evidence before interrupting.

![The workflow lab answering what is left of a shipment registration](docs/fasttalk.png)

### Run the browser version

Use Node 24 and run the following from the repository root.

```sh
cd app
npm ci
npm run dev
```

Open [the workspace](http://localhost:1420) and choose **Run demo**. Audio starts off. The replay enters twelve correct fields, asks two scripted questions, skips the seal number and records who packed the shipment. Jarvis asks once. Choose **Confirm fill** or **Dismiss**, then inspect **Session log** to see each decision.

For a live run, click rows on the packing slip or type values into the draft. Ask “What did I just do?”, “What’s left?” or “Where did 126 come from?” after entering the weight. Use **Skip** on the seal number and then enter the final field. Skipping alone leaves room to come back. Committing a dependent field provides the evidence for a question.

Switch workflows from the title to try a camera rental return. Both source documents use fictional data. Nothing is submitted to an external system.

For a portable demo, run `npx playwright install chromium` and `npm run standalone` from `app`. This builds and verifies a single offline file at `.cache/FastTalk.html` in the repository root. Typed questions and the replay work offline. Voice availability depends on the browser.

### How the workflow lab works

- **Observation.** The workspace emits typed edits. The Playwright lab independently reads the accessible last-entry status or samples rendered pixels. The pixel reader uses Tesseract and an optional local vision model to check uncertain readings and mismatches.
- **Grounding.** Each [workflow graph](app/src/jarvis/graphs.ts) defines fourteen fields, source values, prerequisites, permitted parallel steps and ten mistake profiles. The [ledger](app/src/jarvis/ledger.ts) tracks the draft, deviations, outstanding proposal and action history. Three question families use deterministic answers and decline unverified provenance.
- **Timing.** Correct work, uncertain observations and repeated warnings stay quiet. A missing dependency triggers a question. A mismatched value triggers an offer. After 45 seconds without progress, Jarvis can suggest the next field once.
- **Acting.** The only tool fills one draft field with its source value. Confirmation belongs to the displayed proposal. A new accepted edit expires the offer. Voice and typed “yes” cannot execute it.
- **Speech.** The Tauri desktop mode routes streaming ASR through the ledger and streams the reply through FastTalk’s Magpie or Kokoro backend. Speaking over playback uses FastTalk’s existing interruption detector. The original conversation mode is available in **Voice settings → Local setup & conversation**.

The browser demo works without model downloads. Its microphone uses browser speech recognition where supported, which can send audio to the browser provider. The desktop path uses local models. Follow the [desktop build notes](app/README.md) for native prerequisites. Prepare the services, return to the workspace and start the microphone. The current native profile still starts the language model even though workflow replies bypass it.

### What was measured

The scripted suite exercises two workflows across 2,200 Chromium sessions. The screenshot experiment uses a smaller set of 22 sessions. A high-confidence OCR error caused false interruptions on the rental workflow. Asking a second reader to transcribe potential mismatches fixed those examples on replay. The [evaluation notes and raw reports](docs/evaluation.md) separate first-pass results from that follow-up.

These benchmark results apply only to the controlled workflows. The Windows companion uses a separate capture path and supports user-defined linear checklists. It does not infer a workflow graph from an arbitrary application. Human sessions, general desktop accuracy and end-to-end microphone accuracy remain unmeasured.

## Run the checks

```sh
cd app
npm test
npx playwright install chromium
npm run test:demo
npm run test:ui
npm run corpus
npm run evaluate
```

To serve the two fixed fixtures separately, run `docker compose up --build` at the repository root. Open [shipment registration](http://127.0.0.1:8131) or [equipment returns](http://127.0.0.1:8132). Each image locks the workflow at build time.
