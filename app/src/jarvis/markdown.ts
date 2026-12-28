import { sensitive } from "./memory.ts";

export function excerpts(name: string, raw: string) {
  if (
    !/\.(?:md|markdown)$/i.test(name) ||
    sensitive(name) ||
    raw.length > 65536 ||
    raw.includes("\0")
  )
    throw Error(
      "Choose a Markdown note up to 64 KB without sensitive details.",
    );
  const lines = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const parts: string[] = [];
  let metadata = lines[0]?.trim() === "---";
  let fence = "";
  let paragraph: string[] = [];
  function finish() {
    const value = paragraph.join(" ").trim();
    paragraph = [];
    if (
      value &&
      value.length <= 650 &&
      !sensitive(value) &&
      !parts.includes(value)
    )
      parts.push(value);
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (metadata) {
      if (i > 0 && /^(?:---|\.\.\.)$/.test(line)) metadata = false;
      continue;
    }
    if (fence) {
      if (
        line.startsWith(fence) &&
        !line.slice(fence.length).replaceAll(fence[0], "").trim()
      )
        fence = "";
      continue;
    }
    const block = line.match(/^(~{3,}|\x60{3,})/)?.[1];
    if (block) {
      finish();
      fence = block;
      continue;
    }
    if (!line || /^#{1,6}\s/.test(line)) {
      finish();
      continue;
    }
    if (/^[-*+]\s/.test(line)) finish();
    paragraph.push(line.replace(/^[-*+]\s+(?:\[[xX ]\]\s+)?/, ""));
  }
  finish();
  if (!parts.length)
    throw Error("No suitable paragraphs. Try a short note with plain text.");
  return parts;
}
