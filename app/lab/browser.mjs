import { chromium } from "playwright";
import { preview } from "vite";

export async function inBrowser(run, options = {}) {
  let server, browser;
  try {
    if (!process.env.SITE_URL)
      server = await preview({
        preview: { host: "127.0.0.1", port: 0, strictPort: false },
      });
    browser = await chromium.launch(options);
    const base =
      process.env.SITE_URL ??
      "http://127.0.0.1:" + server.httpServer.address().port;
    await run(browser, base);
  } finally {
    await browser?.close();
    await server?.close();
  }
}
