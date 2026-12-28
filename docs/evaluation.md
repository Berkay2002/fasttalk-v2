# Reproducing the FastTalk workflow experiments

## Scope and ground truth

The actor runs the same two fourteen-field drafts as the interactive workspace. Each graph has a correct trace, three omissions, a swapped pair, three wrong values, an overwrite, a pause and an abandoned draft followed by a restart. A restart is a negative example for intervention. An omission becomes observable at the first dependent entry. The actor defines ground truth independently of the ledger in [scenarios.mjs](../app/lab/scenarios.mjs).

Runs vary logical event spacing and replacement values. They reuse the same documents, profile shapes and question templates. Session count measures repeatability across browser runs. It does not represent that many independent tasks or people. The actor advances the browser clock for the stall. Other intervals are timestamps on the trace, so the suite runs faster than real time.

Shipment registration is the calibration workflow. For recall targets of 50%, 80% and 95%, the evaluator selects the confidence threshold with the highest precision among those reaching the target on calibration, breaking ties in favor of the higher threshold. It then reports achieved precision **and** recall on equipment returns. A null point means the calibration target was unreachable. The instrumented path has confidence one, so its points coincide.

Every positive window starts at the annotated event and lasts 650 ms. At most one intervention can match each window. Precision divides matched interventions by all interventions. Recall divides matches by windows. Extra calls count toward unnecessary interruptions per session. A system that never speaks has undefined precision. Timing error is mean elapsed time from the opening of a matched window to a decision, measured before speech. Late observations are dropped. Event accuracy requires the correct action, field and value within budget. The three end-of-session questions use exact string matching, which penalizes alternative wording. They bypass speech recognition.

## Measurements

- [Accessibility suite](benchmarks/accessibility.json) covers 1,100 evaluation sessions after 1,100 calibration sessions. The graph policy matched 900 of 900 intervention windows and 3,300 of 3,300 scripted answers. The always-speaking policy uses the same answer function. Its 15,700 calls included 14,800 unnecessary interruptions. These are fixture-level regression results.
- [First screenshot run](benchmarks/vision-first.json) covers eleven evaluation sessions, nine windows and 157 frames, plus the same number of calibration sessions. The pixel path recovered 80.89% of evaluation events within budget. It matched three windows in thirteen calls. The single-prompt vision baseline matched two windows in nine calls, with 120 of 157 decisions arriving late. It received up to two recent screenshots cropped to remove Jarvis, the elapsed time and a brief decision instruction. Its answers failed exact matching. No screenshots went to a remote service.
- [Exploratory reread](benchmarks/vision-reread.json) reuses the same screenshots and baseline outputs. High-confidence OCR mistook FX6 for FXé and 104 for 184. The revised parser requests a second transcription of mismatches from pixels alone. It recovered all 157 events on this replay, with nine correct interventions and no extras. This change followed inspection of the evaluation workflow. A new workflow is needed to validate generalization.
- [Kokoro onset](benchmarks/kokoro.json) covers 36 CPU syntheses on Windows, four worker threads and voice 10. From policy input to estimated first non-silent PCM, p50 was 2,354 ms and p95 was 2,759 ms. A [whole-utterance run](benchmarks/kokoro-whole.json) is included for context. The current desktop path submits the first sentence separately. The harness measures only that first request, accounting for leading silence at 24 kHz. Neither run measures the speaker, room, ASR or a human’s perception of the first word.

The live desktop session log estimates onset from the audio callback’s first buffer above 0.001 amplitude, polled at 10 ms intervals. Browser mode uses the speech synthesis start event. These are distinct from observer timings. Text-only sessions have no voice samples.

## Browser suite

Run from `app` in PowerShell with Node 24, dependencies installed and Playwright Chromium available.

```powershell
npm run build
$env:RUNS = "100"
$env:JOBS = "6"
npm run corpus
npm run evaluate
```

The default target is an ephemeral preview of the production build. To use the Compose sites, set `SITE=dispatch` and `SITE_URL=http://127.0.0.1:8131` for one run and `SITE=studio` and `SITE_URL=http://127.0.0.1:8132` for another. Use the same empty output directory for the pair. The evaluator reads every session JSON there.

## Screenshots and vision baseline

Use a fresh shell in `app`. The default image path reads a 1100 × 760 Chromium viewport at device scale one. Evidence captures one frame after each scripted action. The independent live recorder samples periodically and may miss rapid edits. Input is restricted to the fixture tab. The receipt crop and label vocabulary are specific to these sites.

```powershell
$env:CORPUS = "../.cache/evidence"
$env:EVIDENCE = "1"
$env:JOBS = "1"
npm run corpus
$env:VLM_URL = "http://127.0.0.1:18327/v1/chat/completions"
npm run vision
npm run evaluate
```

The vision endpoint must already be running on loopback. Omitting `VLM_URL` runs OCR only and excludes the model baseline. The measured run used the FastTalk llama.cpp worker on an RTX 3090 with [Qwen3-VL-2B-Instruct GGUF](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/52d6c8ffea26cc873ac5ad116f8631268d7eb503), Q4_K_M weights, Q8_0 projector, context 8192, one slot and temperature zero. For the original policy set `FIRST_PASS=1`. Clear that variable and set `REUSE_BASELINE=1` to reuse baseline outputs while evaluating the reread on identical evidence. Use the same endpoint and corpus for both.

The accessibility latency covers reading the ARIA status. Pixel and single-prompt timings include the recorded frame capture cost and parsing or inference. These measurements exclude time waiting for the next periodic sample. Scores on the two observation paths use the same event deadlines. The pixel fallback uses a fixed confidence of 0.88, a heuristic that has not been calibrated on human data.

## Voice and human sessions

With FastTalk’s Kokoro worker serving the pinned model on port 18328, run `npm run voice` from `app`. Use `KOKORO_PORT` to select an existing worker or `WHOLE=1` to send both sentences. Generated traces, screenshots and measurements live under the ignored `.cache` directory.

For an opt-in session, run `npm run record` from `app` after the production build. Use fictional draft values only. This opens a fresh fixture tab and stores screenshots and a frame log until it closes. Use **Session log → Export JSON** for the assistant history. Screenshots may include typed questions. The recorder saves no raw microphone audio. Annotate intervention windows independently before scoring human sessions. No human sessions are included in these reports.
