import { build } from "vite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { chromium } from "playwright";
import assert from "node:assert/strict";

// Bundle all fonts, assets and dynamic imports so a reviewer can open the demo offline.
const { output } = await build({
  build: {
    write: false,
    assetsInlineLimit: Infinity,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const js = output.find((item) => item.type === "chunk" && item.isEntry);
const css = output.find((item) => item.fileName.endsWith(".css"));
const template = await readFile(
  fileURLToPath(new URL("../index.html", import.meta.url)),
  "utf8",
);
const html = template
  .replace("</head>", () => "<style>" + css.source + "</style></head>")
  .replace(
    '<script type="module" src="/src/main.tsx"></script>',
    () =>
      '<script type="module">' +
      js.code.replace(/<\/script/gi, "<\\/script") +
      "</script>",
  );
const dir = resolve("../.cache");
await mkdir(dir, { recursive: true });
const file = resolve(dir, "FastTalk.html");
await writeFile(file, html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto(pathToFileURL(file).href);
  await page.getByTitle("Enter Order number").click();
  await page.getByText("What did I just do?").click();
  await page.getByText("You entered PO-3816 for Order number.").waitFor();
  assert.deepEqual(errors, []);
  console.log("Offline demo verified", file);
} finally {
  await browser.close();
}
