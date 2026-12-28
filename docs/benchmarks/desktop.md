# Windows desktop measurements

These are small, repeatable integration checks on one Windows machine. They use actual Chrome windows, Windows capture and local inference. The inputs and expected answers are scripted. The results describe these examples only. See the [reproduction commands](../agents.md#reproduce-the-checks) and [capability matrix](../agents.md#what-was-verified).

## Spoken questions

Five changing Chrome pages showed a quantity and a color. For each page the lab synthesized two questions with Kokoro and streamed audio to Parakeet at real-time speed. It submitted the transcript through the desktop UI and streamed the answer back through Kokoro. A correct answer contains the expected value as a whole word. In the revised run each answer was exactly the expected value.

| Run | Correct | Recognition final p50 / p95 | First audio p50 / p95 | Working set before → after |
| --- | ---: | ---: | ---: | ---: |
| [Original](desktop-speech-before.json) | 8/10 | 111 / 121 ms | 5,191 / 5,538 ms | 2,533 → 3,321 MiB |
| [Current view separated from history](desktop-speech.json) | 10/10 | 105 / 118 ms | 2,225 / 2,573 ms | 2,530 → 3,838 MiB |

Two stale quantities in the first run motivated separating older turns from the current view. The second run also produced shorter answers. The measurements cannot isolate the cause of the speed difference. Latency starts when the test commits the question and ends at the first non-silent PCM, including UI automation. This excludes hardware input, end-of-turn detection and audible playback. The working set includes FastTalk and direct model workers, excluding WebView2 and GPU memory. The increase needs longer testing before any claim about steady-state memory.

## Agent screen questions

[Four runs with randomized content](desktop-agent-screen.json) used FastTalk on the secondary monitor with an offline Chrome print request and a native Windows worksheet. Capture paused between applications. Hermes, Claude Code and Codex each received the same two-window comparison in a separate session. The input included recent Chrome text and current worksheet text. Image runs also included a current screenshot. In each run the last question went to local chat with capture paused. It asked about a car repair using the earlier wording “Vehicle mechanic on [day]” as the source.

| Check | Correct with source | Time to inspect completed reply |
| --- | ---: | ---: |
| Compare both quantities with an image and text | 5/6 | 1.88–3.97 s |
| Identify a rectangle by color from the image | 6/6 | 0.86–1.89 s |
| Compare both quantities with text alone | 6/6 | 1.36–2.41 s |
| Recall the day from earlier Chrome text while paused | 4/4 | 2.39–2.40 s |

All 22 replies showed the expected sources and routes. In one image run the Claude Code session mentioned both 33 and 88 but concluded with 88 twice. That counts as a miss. The scorer checks the first distinct values and the final values in order, rejects extra candidates and reads only the answer body. A separate check inspects the rendered source excerpts. This is a narrow extraction test. It can reject correct paraphrases and cannot evaluate general understanding.

All three real agent runtimes used isolated profiles, broad development permissions and the same local Qwen3-VL 2B model. These are typed prompts, generated inputs and connected sessions. Times include UI automation from submission through inspection. They exclude connection setup and speech. The four runs cover two examples per input mode. They do not measure cloud subscriptions or unscripted human work.

Earlier development runs included attempts to search for Chrome logs, loss of a capture target and an answer that ignored an available appointment. Those runs preceded changes to the evidence instructions and paused recall. The table covers the subsequent two runs per mode, rescored consistently. To reproduce it, pass each completed run's `screen.json` path once to `node app/lab/agent-report.mjs` from the repository root. The report excludes raw replies, screenshots and machine paths.

## When to offer help

Each of three Chrome documents appeared in two separate sessions with a matching or changed value in a native WinForms worksheet. Capture paused between apps. No checklist, explicit goal, watch phrase or application-specific script ran inside the assistant. The local model proposed an activity, the tracker checked its evidence and a deterministic comparison checked labeled numbers and units. A hit required the label and both values within 20 seconds of the destination preview. Each additional offer counted as unnecessary.

| Run | Hits / opportunities | Offers | Precision | Recall | Unnecessary per session |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Combined conversation and observer instructions](desktop-initiative-before.json) | 2/3 | 2 | 100% | 67% | 0 |
| [Dedicated structured observer output](desktop-initiative.json) | 3/3 | 3 | 100% | 100% | 0 |

The revised run displayed each offer once. Planting distance took 6.96 seconds, paper weight 7.49 seconds and guest capacity 7.97 seconds. The matching controls remained quiet. These are screen-to-offer times, excluding speech. There is one fixed policy and three positive cases. This cannot establish precision at calibrated recall levels, performance on unstructured human activity or an interruption rate over a full workday. The separate workflow lab has different inputs and evaluation criteria.
