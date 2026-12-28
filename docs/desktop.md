# FastTalk Desktop for Windows

## Use the companion

Launch with --secondary to open on the first non-primary monitor when available. Expanding the orb keeps FastTalk on its current display. The Windows test uses the secondary display automatically.

Open **FastTalk Desktop** from the Start menu or desktop. The picker enumerates visible window titles. Screen capture and the microphone start off.

1. Choose one window in the thread details at the top right and press **Start watching** there. You can cover the window with another app. Minimizing it pauses capture. A pinned browser window includes changes of tab.
2. Check the preview and the time of the last change. Click **Watching** at the top for **Pause watching**, **Small window on top** and **Stop watching**. The small window has the same menu, with **Floating button** for just voice, expand and stop. **Hide in the tray**, in the command menu (**Ctrl + K**), keeps the current session active. Click the tray icon to restore the window, or right-click it to stop capture or quit. **Expand** brings the preview back.
3. Type a question or enable the microphone for English speech recognition and spoken replies. The first turn can take several seconds while the workers load. Interrupt a reply by speaking or pressing the square button. Use headphones to limit echo.
4. Choose **Stop watching** to end the session and stop the native workers. The global shortcut **Ctrl + Alt + Shift + X** works when registered. If another program owns the shortcut, FastTalk shows a warning. Turning off the microphone alone leaves vision running.

Open [Thread sessions](agents.md#switch-sessions-in-one-thread) with **Agents** in the thread details. Screens and voice stay available when you switch. The separate task agent can continue to work.

Try “How many trees were in the earlier order?” after switching apps or pausing capture. Expand **Screen sources** to see earlier text supplied to local vision, or the current and earlier text supplied to an agent. The app, title and capture time identify the source. These excerpts show what the model received. They can contain OCR mistakes and do not prove the answer was correct. Agent screenshots are kept out of this transcript view. FastTalk keeps up to 24 recent text observations in memory for up to 30 minutes of recall and selects at most three for a question. Pausing discards the live view. Previous evidence in the conversation remains until Stop.

You can ask local chat about a recently observed detail in your own words. For example, “When is my car repair?” can match a line about a vehicle mechanic. The desktop uses its existing on-device embedding model to rank recent text lines. Strong word matches can still work if the model is missing. This automatic lookup stays local. It does not attach earlier text to a paused agent, call the notebook's remote embedding provider or populate the agent’s long-term memory.

**Follow the front window** can see any eligible app you switch to. When FastTalk itself has focus it holds the last view so you can type about it. Prefer pinning a specific window when working near sensitive content.

| Try saying or typing | What happens |
| --- | --- |
| “What changed?” | By default, the local vision model receives the two most recent distinct views when available. They may be from different apps in follow mode. |
| “Where did 8427 come from?” | A local lookup gives the earliest retained OCR sighting and time. It cannot establish where a person copied a number from. |
| “Which window was I in before?” | The previous observed window title and app come from session history. A changed tab title counts as a new view. |
| “Watch for Approved” | A one-time alert looks for a transition from absent to visible on a line of OCR text. |
| “Highlight Settings” | The preview marks the best matching line. **Show** requests focus and a three-second outline. **Not now** dismisses it. If Windows refuses focus, the preview keeps the marker. |
| “Focus this window” | A separate confirmation is required to bring the observed window forward. |
| “Remember that release is Friday” | Saves an explicit dated note in the selected project. |
| “What do you remember about release?” | Searches that project, showing dates and sources. |
| “Open Calculator” | Offers to launch Calculator. Notepad and File Explorer are also supported. |
| “Go to Downloads” | Offers to open Downloads, Documents or Desktop in Explorer. |
| “Search files for invoice” | Offers a filename search in Documents, up to 5,000 entries, five subfolder levels and eight results. No file contents are read. |
| “Fill City with Stockholm” | Offers to fill a single empty, enabled, non-password edit control named City. It checks the view, requires a unique accessible match and reads the value back. The target app may auto-save. |
| “Stop watching” | Ends capture, voice and the live session. |

Turn on **Alert me to new build, test or deployment failures** to hear about newly visible English status lines such as “Build failed” and “Tests failed”. The rule checks successive observations of the same window and title. It suppresses repeated alerts for a minute and yields to questions, speech and pending confirmations. It can miss transient or differently worded messages. It cannot infer the steps of an unknown application. The [workflow lab](evaluation.md) tests graph-based decisions separately.

## Follow a goal across apps

With **Local vision** enabled, turn on **Offer help across apps** for this session. Use foreground following or pause, refresh the list of sources, select another window and resume. Ask “What am I trying to accomplish?” to hear the inferred goal and evidence from recent apps. Open **Likely task** to see the observations behind it.

FastTalk uses a sequence of up to twelve observations and shares up to five recent summaries with the built-in model. A related view can continue a goal across applications. A new unrelated goal or 30 minutes without a fresh observation ends that chain. Stop clears the session. Visual goal summaries remain in memory.

When two related apps show conflicting numbers under the same label and unit, FastTalk can offer to compare them. It can also ask about an obstacle the model identifies and quotes from a visible line. These are hypotheses. An intentional edit can look like a discrepancy. Suggestions wait for a quiet moment, repeat at most once per issue within a goal, and have a two-minute cooldown. They never perform an action. Say “Compare them” for details or “No thanks” to reduce future suggestions.

## Recognize tasks

As you work, open **Likely task** or **Recent tasks** below the preview. Ask “What task am I working on?”, “What did I switch from?” or “Summarize my session”. The timeline keeps the last 12 recognized tasks in the session. It shows the last matching phrase, window title, apps and start time. Switch on **Settings → Memory → Save activity** to include inferred labels with saved window changes.

**Local vision** is enabled during capture by default. The bundled model reads a changed view after a short settling period, at most once every ten seconds. It receives up to five recent observations for the active goal. A suggested label must cite text found in the current title or OCR. This checks the quote, not the inferred intent. Screens with detected sensitive fields skip background inference. The model runs locally even when a different question provider is selected. It may increase GPU use and question latency. Turn off Local vision for rules alone. Switching modes clears the task timeline.

Fallback rules cover work like reviewing code, editing photos, preparing releases and handling invoices. A title match has extra weight. A shared ticket such as `APP-104` can link observations across apps in foreground mode. Without a ticket, adjacent observations of the same task type are grouped. A gap of 15 minutes between observations starts a new group. This can merge unrelated work or miss ambiguous views. It cannot verify completion.

Add your own under **Settings → Suggestions**. Each line has a task and up to eight words or phrases with commas between. They save as you type, and a new match takes effect on the next changed view. Remove them all to use only the defaults. They are matched as plain text and cannot run commands.

| Task | Words on screen |
| --- | --- |
| Photo delivery | export catalog, send gallery |
| Account reconciliation | ledger balance, match transactions |

## Track a checklist

Start watching a window, choose **Checklist**, name the task and enter one expected line per step. For example, a release checklist could use the following three lines.

```text
Check design | Design accepted
Run tests | Tests passed
Publish | Deployment complete
```

- **Read text** shows the lines Windows recognized in the latest capture. Select a line to locate it in the preview. Use a distinct status line for each step. A standalone phrase can serve as both label and match.
- Enter up to 16 steps. Select **Save this checklist** to keep the template in the current project's encrypted notebook. Progress, evidence and manual marks are session-only. Open a saved template to edit or reuse it. Saving with the same name replaces that project's template.
- Choose **Start checklist**. The first readable view is a baseline. Each newly appearing whole line can complete one step, ignoring case and punctuation. This works best with stable status messages. A transient banner can disappear between captures, and a match only establishes that text appeared.
- Ask “What’s left?” or “What was my last step?” for a local answer. Open **Checklist** to inspect the time, application and title of each observation. **Mark done** records your confirmation. **Reopen** undoes a match without changing the other app.
- If a later confirmation appears first, FastTalk asks about the earliest gap once. When you are typing or speaking, it puts the question in Activity silently. Choose **Not yet** or say “Mark the current step done”. A later observation can close a gap. A checklist never runs desktop actions.

## Pause or use memory alone

**Pause watching** stops the observer, clears the preview and drops an outstanding action proposal. The conversation, local session history, checklist, alerts and microphone setting remain. Use **Resume watching** to return to the same source or choose a new one while paused. The first readable view is again a baseline for checklist matches. Pausing cannot recall information already sent to a provider. Use **Stop watching** to end voice and the session.

Write or turn on the microphone with **No window** chosen to talk without capturing a window. General chat starts the bundled model on demand and uses text only. Pick a source and choose **Share window** to add live context to the same conversation. Screen-free chat defaults to local. The [agent settings](agents.md) can route a project’s conversations to Claude Code, Codex or Hermes. Sharing or pausing a window keeps that agent connected. Choose whether screen questions go to a separate vision provider or the agent.

Say “My goal is to plan a greenhouse” to set a session priority. Ask “What is my goal?” to recall it. “Clear my goal” removes the priority and resets inferred tasks. Earlier turns remain in the conversation until Stop. The local model receives a bounded selection of recent dialogue, related project memories and tentative observations. Pausing ends live observation but keeps this context. Saved chat is opt-in.

 Try “Show my notes”, “Remember that release is Friday”, “What do you remember about release?” or “Where did we leave off?”. The last question uses saved conversations and activity, which are opt-in. You can also use a manual checklist. Window actions and free-form vision questions require a shared view. As in a normal session, an explicitly linked Hindsight bank can receive memory searches.

## Settings and memory

Open **Settings** at the bottom of the sidebar. Choose a project before starting. Startup, the microphone, history collection and optional services are off by default. **Start at sign-in** opens FastTalk hidden and registers this copy of FastTalk for the current Windows user.

- **Open mic** accepts each utterance. **Push to talk** starts with muted input and unmutes while you hold **Ctrl + Alt + Space** in any app. **Wake phrase** runs local recognition continuously while enabled. Say “Jarvis, what changed?” in one utterance. This is a transcript filter, so recognition errors can trigger or miss requests. It is not a low-power hardware wake detector.
- **Proactive help** under **Settings → Suggestions** watches for persistent error messages and missing required inputs, with a shorter delay for a repeated problem or recent return to a task. It stays silent during normal inactivity. The detector uses English text patterns and cooldowns. It cannot reliably establish whether someone is stuck.
- **Suggest less often** or a prompt reply of “No thanks” quiets a suggestion category for this project and app. The cooldown grows from one hour to one day to one week. The notebook keeps the app name, category, count and expiry. **Unmute** under **Settings → Suggestions** restores the category. Requested phrase watches, explicit failure alerts and checklist questions have their own rules.
- **Markdown file** under **Settings → Memory** reads one local UTF-8 Markdown file up to 64 KB. Select a paragraph or list item and choose **Save excerpt** to copy it and the file name into the current project. Excerpts over 650 characters, front matter, fenced code and likely sensitive text are skipped. Review the preview for private information. Changes to the original file do not sync.
- **Keep chats after you quit** saves the chats in the sidebar in the same encrypted notebook. It is off by default. Messages that look like they hold a password or code are left out, and so are images, screen text and file changes. The oldest chats go first when space runs out. When you continue a saved chat, an agent gets back only its own earlier answers, and none that came from the screen, notes or tools.
- **Memory** keeps explicit notes separate from optional saved free-form questions, model answers and app changes. Notes such as “Release = Monday” supersede the earlier value for the same key. The earlier version remains searchable with “previously”. Search, edit or forget individual items in settings. End the session before switching projects or erasing the notebook.
- The notebook uses Windows DPAPI in `%LOCALAPPDATA%\com.fasttalk.app\companion.dpapi`. It retains up to 80 current notes, 20 older versions, 70 conversations and 60 window changes across projects. Search combines local English embeddings, keyword rarity, identifier matches and recency. A missing model falls back to keyword search. Response preferences are global. The built-in vision model can receive a few relevant entries. Treat saved titles and chat as potentially sensitive. Erasing memory does not revoke startup or delete data held by external services.
- [Provider settings](providers.md) cover local inference, remote APIs, Codex CLI, embedding services, Piper and Hindsight.

## Project agents

See the [agent guide](agents.md) for Claude Code, Codex and Hermes. The built-in action and storage limits below cover FastTalk's own tools. Connected agents have their own permissions, network access and retention settings. Pausing capture keeps the agent session and any previous evidence it received. Stop closes the adapter. Agent tools may continue work outside FastTalk if the agent delegated it to another service.

## Data and limits

- Windows Graphics Capture targets a window handle and process. The observer samples roughly once a second, encodes a JPEG up to 1440 pixels on its longest side and uses Windows OCR at source resolution. Protected, minimized and some private windows pause capture. Title and process filters are best effort. Visible secrets and notifications may still appear. Stop before opening sensitive material.
- The session holds the latest and previous distinct image, up to 40 conversation and activity entries, 30 window changes and 500 numeric sightings in memory. Stopping clears live history. Explicitly saved notes and opt-in history survive Stop. FastTalk does not intentionally archive desktop screenshots or raw microphone recordings. The test scripts below separately save images of their isolated test window.
- Local inference uses loopback workers. Free-form answers can misread text or infer the wrong thing. The local vision model has no desktop tools. Focus and highlight are explicit commands, checked against the selected window and current observation. Among the built-in actions, only the confirmed fill command can change another app’s field. It uses Windows UI Automation without sending keys or a submit action.
- Install Windows OCR support for your display language. If the preview reports zero lines on legible text, visual questions may still work but label matching, numeric recall and alerts need OCR. The installed speech profile is English.

## Offline Windows kit

Keep `FastTalk-Setup.exe` and `FastTalk.payload` together and run setup. The unsigned kit includes local model files and workers. It validates the payload before writing files. Use Windows 11 with WebView2, compatible NVIDIA drivers and about 4 GB free in addition to the download. The Visual C++ prerequisite may require administrator approval. Quit FastTalk before updating. Uninstall through Windows Installed apps. Shared model files and personal settings remain in local app data.

## Build and install

Use Windows 11 x64, PowerShell 7, WebView2, Node 24, Rust MSVC and the FastTalk NVIDIA build environment. See the [native toolchain and pinned sources](../config/feasibility.json). The original target uses CUDA 13.3 and an RTX 3090. Other hardware profiles have not been validated.

From the repository root, prepare the native workers once if the ignored `runtime` directory is missing.

```powershell
./scripts/Initialize-NativeSources.ps1
./scripts/Build-NativeRuntimes.ps1
```

Close any running copy before updating. The following command verifies the model assets, builds the frontend and release executable, then installs for the current user without enabling autostart.

```powershell
./scripts/Prepare-Desktop.ps1 -Install
```

To build a local offline kit from the compiled release, run `./scripts/Build-DesktopKit.ps1` with the Tauri NSIS tools installed. The kit is written under `artifacts/release/FastTalk-Desktop`. Review all model and binary redistribution terms before publishing.

The program lives under `%LOCALAPPDATA%\Programs\FastTalk Desktop` and models under `%LOCALAPPDATA%\com.fasttalk.app\.cache`. Downloads are cached again in the checkout for development. The local build is unsigned. The [original signed release process](../app/README.md) is separate. See [model notices](../MODEL-LICENSES.md).

For a prepared developer checkout, omit `-Install` to populate only the checkout model cache. Run `npm ci` and `npm run tauri dev` from `app`. The unmodified conversation profiles require their own additional models.

## Check the real application

Close FastTalk first to free the worker ports. These checks use an isolated Chrome profile and a visible test window. The packaged test attaches only to the WebView2 process it launches. It starts the local speech workers without opening audio devices.

```powershell
cargo test --locked -p fasttalk-app --lib --features custom-protocol
cd app
npm test
node lab/desktop-check.mjs
node lab/windows-app.mjs "$env:LOCALAPPDATA/Programs/FastTalk Desktop/FastTalk.exe"
```

The independent speech fixture check requires the pinned NeMo-Speech.cpp source tree and its JFK test clip. From the repository root, run `cargo test --locked -p fasttalk-app --lib --features custom-protocol desktop_voice_loop -- --ignored`. It checks transcription and synthesized audio samples. Live room acoustics, the default audio devices and end-to-end voice latency require separate validation.
