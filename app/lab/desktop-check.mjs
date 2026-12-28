import { chromium } from "playwright";
import { execFileSync } from "node:child_process";

// A real external window in an isolated profile. No DOM data reaches FastTalk.
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
  args: ["--window-size=920,640"],
});
try {
  const page = await browser.newPage({ viewport: null, offline: true });
  await page.setContent(
    "<title>FastTalk-Window-Check</title><body style='font:32px Segoe UI;padding:42px'>Design review<br>Project number 8427<br>Ready for review</body>",
  );
  await page.bringToFront();
  await page.waitForTimeout(900);
  execFileSync(
    "cargo",
    [
      "test",
      "-p",
      "fasttalk-app",
      "--lib",
      "--features",
      "custom-protocol",
      "desktop::tests::live_window",
      "--",
      "--ignored",
      "--nocapture",
    ],
    { stdio: "inherit", windowsHide: true, timeout: 105000 },
  );
} finally {
  await browser.close();
}
