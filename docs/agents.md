# Bring your agent to FastTalk

Use the voice and text interface with local chat, Claude Code, Codex or Hermes. The project determines which folder and agent to open. Screen interpretation, computer control, personal knowledge and speech can come from different components. You can run FastTalk without an agent, an external memory service or HQ.

## Choose a setup

- **Already use Hermes?** Keep your Hermes provider, model, tools and memory. FastTalk launches [Hermes ACP](https://hermesagent.com/docs/user-guide/features/acp) with your environment. It does not configure a new inference endpoint. The Hermes ACP toolset can differ from its terminal toolset. Use **Agent controls** and try `/tools` or `/model` when advertised. The local model in the lab below is one isolated test configuration.
- **Already use Claude Code or Codex?** Choose your usual project directory so the runtime can find project instructions. Configure supported authentication with the upstream runtime. Availability of a CLI, account or subscription alone does not establish access to a model or feature. See [Claude usage terms](https://code.claude.com/docs/en/legal-and-compliance) and [Codex adapter authentication](https://github.com/agentclientprotocol/codex-acp/blob/main/docs/authentication.md).
- **Prefer local?** Use the [Windows kit](desktop.md) with the bundled model, voice and encrypted project notebook. Enable [other providers](providers.md) independently. The built-in chat model has no general shell or coding agent.

For an installed kit, put `hermes-acp.exe` or `hermes.exe` with ACP support on PATH. Alternatively set `FASTTALK_HERMES_ACP` to an absolute executable path before launching. For the other agents install Node.js 22.13+ and the relevant upstream adapter. Run only the commands you need.

```powershell
npm install -g @agentclientprotocol/claude-agent-acp@0.120.1
npm install -g @agentclientprotocol/codex-acp@2.18.0
```

FastTalk checks `FASTTALK_ADAPTER_PREFIX`, then `NPM_CONFIG_PREFIX`, then the Windows user npm directory. It respects `CLAUDE_CODE_EXECUTABLE` and `CODEX_PATH`, otherwise looks for the native CLIs on PATH. Restart after changing the environment.

### Separate developer preview

From a [prepared Windows checkout](desktop.md) with the model cache, workers and frontend dependencies installed, run the following in PowerShell 7. The preview has its own app identifier and notebook. It uses your normal agent profiles when you choose an agent. The launcher prefers a secondary screen.

```powershell
# Optional if you lack a Hermes installation. Requires Git and uv.
./scripts/Prepare-Hermes.ps1
./scripts/Start-AgentPreview.ps1 -Build -CheckOnly
./scripts/Start-AgentPreview.ps1
```

The optional setup exports pinned Hermes revision `f1e2b102fa7e955008cf4bf2fa33eccaf80a692e` to an isolated source directory and installs its frozen dependencies with Python 3.14. A new clone tracks upstream HEAD. Fast-forwarding the reference checkout leaves the running version alone. Pass `-Revision` with a full commit ID to test an upgrade after closing the preview. The preview uses this runtime only when a configured or installed Hermes is absent. The preview build installs pinned Claude and Codex adapters under `.cache/agent-preview` without bundled CLIs and checks protocol initialization. Use the launcher to supply the adapter paths.

## Try it

1. Click the logo and model in the message box and pick an agent by its logo, or open **Settings → Agents** and choose who answers in the project. A project works in its own folder under `FastTalk` in your home folder until you choose another one in the thread details. Discovery checks for an adapter. Authentication and actual tool access depend on the session.
2. Keep **Agent memory only** for an existing setup. To attach extra context, choose matching project notes or a configured Hindsight bank. Up to three results go to the agent per eligible question. Slash commands skip retrieval. A recall failure is reported and the agent continues with its own memory. Agent answers are excluded from FastTalk’s optional saved chats.
3. Choose who answers **Questions about your screen**. The default uses your separate vision provider while sharing. The other options route questions to the agent with screen text, or with a current JPEG if the agent advertises image input. Image capability is session metadata. An individual model may still reject an image. The source line shows the actual route. Agent turns do not use the separate API provider's per-request confirmation dialog.
4. Choose who handles **Opening, searching and filling**. FastTalk can handle supported requests such as “Fill City with Stockholm” through Windows and ask for confirmation. Choose agent tools to hand open, navigation, search and fill requests to your agent instead. With a separate screen provider these requests send no screen evidence. Focus, highlights and local watches stay in FastTalk. Other free-form agent requests can invoke any tools permitted by that runtime, including tools that change files or contact services.
5. Start talking, type or enable the microphone. The model in the message box opens its models and effort, and the ones you pick stay for that agent’s next conversations. The bar below them has its permissions, and **All settings** has everything else it advertises. Type **/** to choose a command, then press Send to execute it. A model change applies according to the agent’s session settings.

   In the message box, `/` lists commands, `@` your chats, notes and the project folder’s files, `#` its pull requests and `$` the agent’s skills. Any other currency sign works like `$`. `#` asks GitHub through its `gh` command, which has to be installed and signed in. Skills inside Claude plugins aren’t listed, but you can still type their names after `/`.
6. Share a window or follow the foreground. With agent screen input, a question can include the current view and up to three earlier text observations from the last 30 minutes. The local observer holds at most 24 text observations. It filters some sensitive text, but cannot detect every secret. **Pause watching** stops new observations. It preserves the agent session, previous evidence and project knowledge. Local proactive interpretation runs separately and does not prompt the agent autonomously.
7. For long requests, choose **Run in background**. Local questions can continue while one agent turn runs. The result appears silently with a source label. Permission prompts still need attention. Use **Cancel background task** to interrupt just that turn. Background work lasts while the session is open, including in the tray. **Stop watching** or **End conversation** closes the adapter process tree. It cannot undo completed actions or cancel work delegated to external services.
8. Choose **Agents** in the thread details to see who you can talk to in this thread. Opening a chat that belongs to another agent pauses watching, so that agent sees the window only after you resume. The project default in settings is separate from the current thread. Stopping closes the live sessions. The agent determines what it persists.

## Switch sessions in one thread

1. Choose an existing session or **New agent session**. Pick a runtime and folder. You can have local chat, four live agent conversations and a separate task agent. Two conversations can use the same runtime. They have separate turn histories and controls but can share the agent's account, project files and long-term memory.
2. To continue a previous conversation, choose **Browse saved sessions**. FastTalk asks the selected adapter for sessions in this folder and skips conversations already open in the thread. Pick a title to resume it. A session must be available to the active profile through both ACP `session/list` and `session/load`. The picker reports missing support. It does not import logs from disk, switch account credentials or guarantee access to every CLI conversation.
3. By default switching sends no FastTalk transcript. To bring a recent decision along, expand **Review**, check **Include recent chat with the next question**, then **Switch session**. Use **Remove context** to discard queued excerpts. Only a question routed to this conversation uses the queue. Separate screen providers, task agents and slash commands skip it. For local chat, pause sharing to use the queue.
4. Switch back to the original session to continue with its own tools and context. Only missed exchanges since the last handoff or separate switch are offered. Close inactive sessions with **×** to free their processes. Wait for a foreground response to finish or interrupt it before switching. An independent delegated task can keep running.

The visible thread lasts until Stop and displays the last 40 entries. The optional handoff considers 20 completed exchanges, prioritizes the oldest eligible request and recent replies, and caps the serialized excerpts at about 4 KB. Each question and reply is limited to 350 and 800 characters respectively. Check the preview for missing constraints and private details. The queue skips known sensitive patterns, screen turns, delegated tasks, explicit knowledge lookups and failed tools. Text replies can still quote files or personal information. Forwarding an excerpt may send it to a different service under that agent’s settings.

The distinction between FastTalk’s thread and native sessions follows [T3 Code’s portable handoffs](https://github.com/pingdotgg/t3code/blob/cc4b68b989189cb27747ac3a9c9bf303d726fd5f/docs/user/portable-handoffs.md) and [provider switching](https://github.com/pingdotgg/t3code/blob/cc4b68b989189cb27747ac3a9c9bf303d726fd5f/apps/server/src/orchestration-v2/Orchestrator.ts#L3598-L3655). The [thread state](../app/src/jarvis/thread.ts) lives in FastTalk and uses the existing ACP connection directly. T3 Code is a design reference only.

## Talk to one agent while another works

Choose a **Task agent** under **Settings → Agents**. Pick a working folder and leave **What the task agent sees** on **Request only** unless the task needs the current view. Example combinations include local chat with Hermes as the executor, or Claude Code for conversation with Codex handling project tasks. Each role has a separate session even if both use the same runtime. They can still use the same underlying agent profile and files.

- Type a request and click **Delegate to Hermes** or say “Delegate, find the shipment reference in inventory.txt.” The name on the button follows your chosen agent. The task runs while you continue to talk, and its result appears silently with a **Task** label. Use **Task controls** to inspect the task agent's own models, settings and commands. A selected slash command becomes a draft.
- FastTalk forwards the request without the conversation, notebook or Hindsight results. Only the task agent’s own memory is available by default. Screen text or images can be enabled separately. The task result stays out of the conversation model’s prompts. A follow-up beginning with “Delegate” goes to the same task session.
- The task agent can handle recognized Windows action requests while sharing if you enable the matching checkbox. This overrides the conversation agent’s action selection. Its permissions apply. This route cannot guarantee an agent actually has computer control. If a task is busy or unavailable, FastTalk reports it instead of resending the request elsewhere.
- Use **Cancel delegated task** or say “Cancel the task.” The conversation remains active. **Run in background** is a separate control for moving the current conversation turn into the background. Ending the session closes both connections. Tasks do not survive a full application exit.

## What was verified

| Capability | Local | Hermes | Claude Code | Codex |
| --- | --- | --- | --- | --- |
| Real runtime | Bundled Qwen3-VL 2B | Hermes ACP with a custom loopback model | Claude adapter 0.120.1 with native CLI and loopback inference | Codex adapter 2.18.0 with App Server and loopback inference |
| One live thread | Recalled the package color | Combined original destination and new color on return | Recalled destination from Hermes | Recalled time from Claude |
| Saved conversation after closing the adapter, with handoff off | No native agent archive | Recalled destination | Recalled pickup time | Recalled package color |
| Project context | Project notes survived reload | AGENTS.md and native USER.md preference | CLAUDE.md project answer | AGENTS.md project answer |
| Tools | Real Chrome City field filled through Windows UI Automation | Correct randomized inventory reference via file tool | Successful direct read. Also missed a read in the combined desktop run despite full access | Correct reference in one full-access run. Misses include an invented value and a separate auto-review denial |
| Permission modes in the lab | Native field confirmation | Session edit policy selected for chat and tasks | Bypass permissions selected | Full access selected |
| Session controls observed | Local settings | Model, edit policy, reasoning effort and 14 commands. Changed effort and queried /tools | Model, effort, mode, ultracode and 35 commands | Model, mode, collaboration mode and 35 commands |
| Background and foreground | Local recall while agent busy | Real Windows handoff tested | Real Windows background reply | Real Windows background reply |
| Independent task session | Windows fixture routed tasks with local chat | Real Hermes memory recall alongside both other agents | Real project answer while Hermes ran | Real project answer while Hermes ran |
| Screen evidence | Paused semantic search found an appointment in a prior Chrome view | Real text-only comparison and image color check | Real text-only comparison and image color check | Real text-only comparison and image color check |
| Cloud account, third-party plugins and general computer use | No account needed | Unverified | Unverified | Unverified |

All three runtimes used generated test projects and clean profiles with the same local Qwen model. These checks cover protocol behavior and tools. Cloud model quality, authenticated subscriptions and private account data remain untested. The agents can report different results on different runs.

Full access alone did not make file reads reliable. The Windows lab generates a new shipment code in an inventory file. Earlier runs included a command printed as prose, an automated denial and a successful Codex read. In two later full-access checks Hermes read the file both times. Claude Code needed one explicit follow-up in the first run and completed a search and read on its first try in the second. Codex reported the file missing in one run and invented a reference in the other. The latter run’s local model supplied an invalid argument combination on three calls, including the follow-up. Codex rejected those calls before execution and the adapter reported no tool activity.

FastTalk displays a warning when ACP reports a failed tool call. Under a reply, **Agent reported** summarizes the tool categories and outcomes sent by the runtime. An unconfirmed entry received no final status. An absent summary means FastTalk received no tool activity for that turn. A completed call can still return the wrong result. The summary stays out of speech and handoffs. It cannot detect every unreported failure or invented result.

When an adapter supplies structured notices through ACP, FastTalk shows them as activity and keeps them out of spoken answers and optional handoffs. The Codex adapter reported missing model metadata for the loopback model. An identical repeated warning appears once, and errors remain visible.

## Why these dependencies

FastTalk keeps the [capability choices](../app/src/jarvis/capabilities.ts) separate from the [ACP client](../app/src/jarvis/agent.ts) and [Windows transport](../app/src-tauri/src/desktop/acp.rs). Use the [ACP protocol](https://agentclientprotocol.com/protocol/v1/prompt-turn) for agent turns. Use upstream agent configuration for skills, [MCP tools](https://modelcontextprotocol.io/docs/learn/architecture), memory and plugins. Use direct inference APIs when only a model is wanted. A native bridge is justified when a required feature is demonstrably missing or too slow through ACP.

| Component | Maintenance decision |
| --- | --- |
| [Claude adapter](https://github.com/agentclientprotocol/claude-agent-acp) and [Codex adapter](https://github.com/agentclientprotocol/codex-acp) | Both reference trees had commits dated Dec 26, 2026 and Apache-2.0 license files. They already wrap the Agent SDK and App Server respectively. Pin and test adapters separately from the CLIs. Check auth and provider terms separately. The main risks are version skew, permissions and changing command schemas. |
| [Hermes](https://github.com/NousResearch/hermes-agent) | MIT reference tree, active Dec 27, 2026. Prefer its installed ACP executable to embedding Python or operating a gateway. Its own runtime manages gateway and profile behavior. Recheck toolsets and project context after upgrades. |
| [OpenClaw](https://github.com/openclaw/openclaw) and [acpx](https://github.com/openclaw/acpx) | Active MIT reference trees in the same week. Session and provider design references only. Adding another runtime to proxy the same ACP calls would add a second configuration and update path. |
| Windows capture, speech, actions and memory | Keep the local observer, speech loop and narrow Windows actions for low latency and offline use. Delegate general execution to the selected agent. Use the existing encrypted notebook for local use, and query an optional Hindsight server without running or migrating its database. |

For the next dependency upgrade, change one component at a time. Repeat initialization, session controls, file access, cancellation and profile tests. A successful handshake alone says nothing about tool availability. Keep provider-specific launch changes in the transport. If an adapter breaks, local chat and independent screen providers remain available.

## Reproduce the checks

Use a prepared checkout with both monitors connected. The Windows tests use an isolated application identifier and overwrite only its synthetic test notebook. The browser fixture checks the display before continuing. Use the compiled test binary, never the running installed app.

**Development permissions.** The real-agent lab runs against generated projects with the broadest session modes exposed by the test adapters. It chooses Claude Code’s `bypassPermissions`, Codex’s `agent-full-access` and Hermes’s session edit policy with `HERMES_YOLO_MODE` in the test child environment. The lab checks the selected value before sending questions. Hermes still uses the configured ACP file toolset. These settings apply only to the generated development sessions. They leave the installed app defaults and user profiles unchanged and do not elevate Windows privileges. A generated working folder does not restrict host file or network access. Use controlled inputs. Add `--permissions` to leave runtime approval settings at their defaults. The separate `windows-agent.mjs` fixture tests permission prompts, simultaneous requests and cancellation.

```powershell
npm --prefix app test
npm --prefix app run build
cargo test --locked -p fasttalk-app --lib --features custom-protocol
$env:TAURI_CONFIG = '{"identifier":"com.fasttalk.harnesscheck"}'
cargo build --locked -p fasttalk-app --bin fasttalk-app --features custom-protocol
Remove-Item Env:TAURI_CONFIG
Set-Location app
$env:FASTTALK_REQUIRE_SECONDARY = '1'
$env:CODEX_PATH = (Get-Command codex.exe).Source
$env:CLAUDE_CODE_EXECUTABLE = (Get-Command claude.exe).Source
node lab/agent-local.mjs hermes
node lab/agent-local.mjs codex
node lab/agent-local.mjs claude
node lab/agent-local.mjs hermes --desktop --switch --tools
node lab/agent-local.mjs hermes --desktop --screen
node lab/agent-local.mjs hermes --desktop --screen --ocr
node lab/agent-local.mjs hermes --desktop --thread --saved
node lab/windows-agent.mjs
node lab/windows-app.mjs
$env:FASTTALK_MEASURE = '1'
node lab/windows-app.mjs
$env:FASTTALK_MEASURE = 'initiative'
node lab/windows-app.mjs
Remove-Item Env:FASTTALK_MEASURE
```

The `--screen` check shares an offline Chrome print request, pauses, then shares a Windows worksheet. Each agent sees the worksheet and a recent Chrome reading. A new random quantity in each app tests whether the agent can keep the sources straight. A randomly colored rectangle tests a detail that OCR cannot supply. Add `--ocr` to require text-only routing and skip the color question. After switching to local chat with capture paused, the lab asks about a car repair using different wording from the original appointment. See the [graded results and timing](benchmarks/desktop.md#agent-screen-questions). The lab writes `screen.json` and a screenshot in the run folder printed on startup. It counts only answers with the expected content, source excerpts and requested route.

The `--thread` run checks seven replies from Hermes → Claude Code → Codex → the original Hermes session → local chat. Add `--saved` to close each agent connection and reopen the saved session from its own archive without transferring any chat. The three follow-up answers must match facts introduced only in conversation. On Windows, all seven live checks and all three restores passed with isolated profiles and loopback inference. Codex warned about missing model metadata. These checks cover one profile per runtime.

The direct probes need the preview adapters, native CLIs, local Hermes setup and enough GPU memory for a 65,536-token test server. The isolated Hermes profile enables file tools and disables MCP. The Windows fixture uses simulated agent replies for deterministic permission, switch, interruption, cancellation and attachment tests against real windows. The separate `--switch` run uses the three actual agents through Windows and returns to local chat. It checks project answers, background responses, a concurrent Hermes memory task during each other agent's session and a separate local notebook. Add `--tools` to include the stricter Claude and Codex file checks. The expected shipment reference is randomly generated for each project and appears only in the file. The Windows lab now requires both the reference in the answer and a completed read or execution event. A missed answer can trigger one explicit follow-up using the native tool arguments. Reported failures and denied permissions skip the retry. Results and limitations are in the [desktop measurements](benchmarks/desktop.md).
