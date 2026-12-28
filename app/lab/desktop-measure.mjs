import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { said } from "./turn.mjs";

// Use FastTalk's local workers without playing audio or recording a person's voice.
async function speech(input) {
  const at = performance.now();
  const response = await fetch("http://127.0.0.1:18082/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input, voice: "10", response_format: "pcm" }),
    signal: AbortSignal.timeout(30000),
  });
  assert(response.ok);
  assert.equal(Number(response.headers.get("x-sample-rate")), 24000);
  const chunks = [];
  let bytes = 0,
    first,
    onset;
  for await (const chunk of response.body) {
    const time = performance.now() - at;
    first ??= time;
    const pcm = Buffer.from(chunk);
    for (let i = bytes % 2; onset === undefined && i + 1 < pcm.length; i += 2) {
      if (Math.abs(pcm.readInt16LE(i)) > 32)
        onset = Math.max(time, first + (bytes + i) / 48);
    }
    bytes += chunk.length;
    chunks.push(pcm);
  }
  assert(onset !== undefined);
  return { onset, pcm: Buffer.concat(chunks) };
}
async function transcribe(question) {
  const { pcm } = await speech(question);
  const audio = Buffer.alloc(Math.floor(pcm.length / 6) * 4);
  for (let i = 0; i < audio.length / 2; i++) {
    const j = Math.floor(i * 1.5) * 2;
    audio.writeInt16LE(
      i % 2
        ? Math.round((pcm.readInt16LE(j) + pcm.readInt16LE(j + 2)) / 2)
        : pcm.readInt16LE(j),
      2 * i,
    );
  }
  const socket = new WebSocket("ws://127.0.0.1:18081/v1/realtime");
  let committed,
    transcript = "";
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Recognition timed out")),
      30000,
    );
    socket.onerror = (error) => {
      clearTimeout(timer);
      reject(Error("Speech worker disconnected " + error.message));
    };
    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "conversation.item.input_audio_transcription.completed")
        transcript = msg.transcript.trim();
      if (msg.type === "input_audio_buffer.committed") {
        clearTimeout(timer);
        resolve({ transcript, committed });
      }
    };
    socket.onopen = async () => {
      socket.send(
        JSON.stringify({
          type: "session.update",
          session: {
            sample_rate: 16000,
            language: "en-US",
            automatic_punctuation: true,
            word_timestamps: false,
            speaker_diarization: false,
          },
        }),
      );
      for (let i = 0; i < audio.length; i += 3200) {
        socket.send(audio.subarray(i, i + 3200));
        await delay(Math.min(100, (audio.length - i) / 32));
      }
      committed = performance.now();
      socket.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
    };
  });
  try {
    return await result;
  } finally {
    socket.close();
  }
}

const summary = (values) => {
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = (p) => sorted[Math.ceil(p * sorted.length) - 1];
  return { count: sorted.length, p50: percentile(0.5), p95: percentile(0.95) };
};

export async function desktopMeasurement(page, sample, ask, pid) {
  await ensureSpeech(page);
  const answers = [];
  const scan = async () => {
    const mib = Number(
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `$children=Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${pid} -and $_.Name -in @('llama-server.exe','nemo-speech.exe','kokoro-worker.exe') }; $all=@(${pid})+@($children|ForEach-Object {$_.ProcessId}); [math]::Round(((Get-Process -Id $all|Measure-Object -Property WorkingSet64 -Sum).Sum/1MB))`,
        ],
        { windowsHide: true, encoding: "utf8" },
      ).trim(),
    );
    return mib;
  };
  const before = await scan();
  for (const [site, color, quantity] of [
    ["Maple", "Blue", 14],
    ["Cedar", "Green", 26],
    ["Willow", "Yellow", 37],
    ["Birch", "Red", 41],
    ["Pine", "Purple", 52],
  ]) {
    await sample.setContent(
      `<title>FastTalk-Window-Check</title><main style="font:38px Segoe UI;padding:42px"><h2>${site} nursery</h2>Crates: ${quantity}<p>Label color: ${color}</p></main>`,
    );
    await page.getByText("Read text", { exact: true }).click();
    await page
      .getByLabel("Recognized text")
      .getByText(new RegExp(site, "i"))
      .first()
      .waitFor();
    await page.getByText("Preview", { exact: true }).click();
    for (const [question, expected] of [
      ["How many crates are shown?", String(quantity)],
      ["What is the label color?", color],
    ]) {
      const { transcript, committed } = await transcribe(question);
      assert(transcript);
      const asrMs = Math.round(performance.now() - committed);
      const messages = page.locator(".turn.Jarvis");
      const next = messages.nth(await messages.count());
      await ask(transcript);
      await next.waitFor({ timeout: 45000 });
      const answer = await next.evaluate(said);
      const responseMs = Math.round(performance.now() - committed);
      const { onset } = await speech(answer.slice(0, 320));
      const passed = new RegExp("\\b" + expected + "\\b", "i").test(answer);
      answers.push({
        question,
        transcript,
        expected,
        answer,
        passed,
        asrMs,
        responseMs,
        firstAudioMs: Math.round(responseMs + onset),
      });
      console.log("Spoken", transcript, answer, passed);
    }
  }
  const score = {
    method:
      "Synthetic local speech streamed at real time to Parakeet. Recognized text submitted to the desktop UI, answer rendered by Kokoro. Commit to first non-silent PCM including UI automation. No hardware microphone, end-of-turn detection or speaker playback.",
    workingSetMiB: {
      before,
      after: await scan(),
      scope:
        "FastTalk and direct local model worker processes, excluding WebView2 and GPU memory",
    },
    answerAccuracy: answers.filter((a) => a.passed).length / answers.length,
    firstAudioMs: summary(answers.map((a) => a.firstAudioMs)),
    asrFinalMs: summary(answers.map((a) => a.asrMs)),
    answers,
  };
  await writeFile(
    "../.cache/desktop-measure.json",
    JSON.stringify(score, null, 2) + "\n",
  );
  console.log(
    "Voice benchmark",
    score.answerAccuracy,
    score.firstAudioMs,
    score.workingSetMiB,
  );
}

export async function ensureSpeech(page) {
  await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("desktop_voice"));
  const until = Date.now() + 65000;
  while (Date.now() < until) {
    const status = await page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("runtime_status"),
    );
    const states = [status.speech?.state, status.kokoro?.state];
    if (states.every((s) => s === "ready")) return;
    if (states.includes("failed")) throw Error("Worker failed " + states);
    await delay(250);
  }
  throw Error("Speech services did not become ready");
}
