import { PNG } from "pngjs";
import { createWorker, PSM } from "tesseract.js";
import eng from "@tesseract.js-data/eng";
import { begin, observe, current, idleMs } from "../src/jarvis/ledger.ts";

export function crop(buffer, x, y, width, height, scale = 1) {
  const frame = PNG.sync.read(buffer);
  if (frame.width !== 1100 || frame.height !== 760)
    throw Error("Expected a 1100×760 frame at device scale 1");
  const out = new PNG({ width: width * scale, height: height * scale });
  for (let j = 0; j < out.height; j++)
    for (let i = 0; i < out.width; i++) {
      const k =
        ((y + Math.floor(j / scale)) * frame.width +
          x +
          Math.floor(i / scale)) *
        4;
      out.data.writeUInt32LE(
        frame.data.readUInt32LE(k),
        (j * out.width + i) * 4,
      );
    }
  return PNG.sync.write(out);
}

export async function infer(images, prompt, tokens) {
  const endpoint = new URL(process.env.VLM_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname))
    throw Error("Use a local vision endpoint");
  const response = await fetch(endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.VLM_MODEL ?? "local",
      temperature: 0,
      max_tokens: tokens,
      messages: [
        {
          role: "user",
          content: [
            ...images.map((buffer) => ({
              type: "image_url",
              image_url: {
                url: "data:image/png;base64," + buffer.toString("base64"),
              },
            })),
            { type: "text", text: prompt },
          ],
        },
      ],
    }),
  });
  if (!response.ok) throw Error(await response.text());
  return (await response.json()).choices[0].message.content.trim();
}

export async function parser() {
  const worker = await createWorker("eng", 1, {
    langPath: eng.langPath,
    cacheMethod: "none",
  });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  return {
    close: () => worker.terminate(),
    read: async (buffer) => {
      const strip = crop(buffer, 48, 677, 603, 32, 3);
      const { data } = await worker.recognize(strip);
      return {
        strip,
        line: data.text.trim(),
        confidence: data.confidence / 100,
      };
    },
  };
}

// No DOM handles, actor labels or truth values enter this observer.
export function observer(graph, ocr) {
  let ledger = begin(graph),
    previous = "",
    changedAt = 0,
    idle = false;
  return async function sample(buffer, at, evidence) {
    let { strip, line, confidence } = await ocr.read(buffer);
    let path = "ocr";
    function decode(text) {
      if (/^Draft restarted\.?$/i.test(text))
        return { action: "restart", target: "", value: "" };
      const [label, value] = text.split(/\s*=\s*/);
      const field = graph.steps.find(
        (s) => s.label.toLowerCase() === label.toLowerCase(),
      );
      if (field && value) return { action: "enter", target: field.id, value };
    }
    let parsed = decode(line);
    // High OCR confidence is insufficient when the reading would trigger an
    // intervention. The second reader sees only the pixels, never the expected value.
    const mismatch =
      parsed?.action === "enter" &&
      graph.steps.find((s) => s.id === parsed.target)?.expected !==
        parsed.value;
    const reread = mismatch && process.env.FIRST_PASS !== "1";
    if (process.env.VLM_URL && (!parsed || confidence < 0.85 || reread)) {
      line = await infer(
        [strip],
        "Transcribe the single line exactly, including case, hyphens and =. Return only the line.",
        32,
      );
      parsed = decode(line);
      confidence = 0.88;
      path = "vision";
    }
    if (!parsed) return { line, path, event: null };
    const key = JSON.stringify(parsed);
    if (previous === key) {
      if (idle || at - changedAt < idleMs || !current(ledger))
        return { line, path, event: null };
      parsed = { action: "idle", target: current(ledger).id, value: "" };
      idle = true;
    } else {
      previous = key;
      changedAt = at;
      idle = false;
    }
    const event = { ...parsed, confidence, at, evidence, path: "pixels" };
    ledger = observe(ledger, event);
    return {
      line,
      path,
      event,
      step: current(ledger)?.id ?? null,
      decision: ledger.entries.at(-1).decision,
    };
  };
}
