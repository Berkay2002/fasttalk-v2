// Photographs every state of the desktop UI against the mock backend and fails
// on console errors, sideways scrolling or text that is cut off without a sign.
// node lab/ui.mjs [chromium|webkit] [dark|light] [windows|macos|linux]
import {
  begin,
  control,
  details,
  sessions,
  source,
  stop,
} from "./controls.mjs";
import { createServer } from "vite";
import * as playwright from "playwright";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const [browserName = "chromium", scheme = "dark", os = "linux"] =
  process.argv.slice(2);
const agents = {
  windows: "Windows NT 10.0; Win64; x64",
  macos: "Macintosh; Intel Mac OS X 10_15_7",
  linux: "X11; Linux x86_64",
};
const out = "../.cache/ui/" + [browserName, scheme, os].join("-") + "/";
await mkdir(out, { recursive: true });
const server = await createServer({
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
await server.listen();
const mod = os === "macos" ? "Meta" : "Control";
const base = server.resolvedUrls.local[0];
const browser = await playwright[browserName].launch();
const problems = [];
const only = process.env.ONLY;

const scenes = [];
const scene = (...args) => void scenes.push(args);
async function photograph(
  name,
  { width = 1280, height = 820, query = "" },
  act,
) {
  if (only && !name.includes(only)) return;
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (" + agents[os] + ") AppleWebKit/537.36",
  });
  // The one-time message about keeping chats would be on every picture.
  await context.addInitScript(() => {
    localStorage["fasttalk.look"] ??= '{"told":true}';
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(name + ": " + m.text());
  });
  page.on("pageerror", (e) => problems.push(name + ": " + e.message));
  try {
    await page.goto(base + "?mock=desktop" + query);
    await page.locator(".composer").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await act({
      page,
      button: (label) => page.getByRole("button", { name: label, exact: true }),
      async shot(suffix = "") {
        await page.waitForTimeout(350);
        await page.screenshot({ path: out + name + suffix + ".png" });
        const wide = await page.evaluate(() =>
          [...document.querySelectorAll("body, body *")]
            .filter((el) => {
              const css = getComputedStyle(el);
              const box = el.getBoundingClientRect();
              if (!box.width || css.visibility === "hidden") return false;
              if (el.matches("pre *, .lines, .lines *, .sr")) return false; // scrolls inside its box
              const spills =
                el.scrollWidth > el.clientWidth + 1 &&
                css.display !== "inline" &&
                css.textOverflow !== "ellipsis" &&
                css.maskImage === "none" && // fades out instead
                !el.matches(
                  "input, textarea, select, option, pre, svg, svg *",
                ) &&
                css.overflowX !== "visible";
              // A row that is too long pushes its last buttons out of the window.
              const bar = el.closest(".bar")?.getBoundingClientRect();
              if (bar && box.right > bar.right + 1) return true;
              return spills || box.right > innerWidth + 1 || box.left < -1;
            })
            .map(
              (el) => el.tagName + "." + (el.className.baseVal ?? el.className),
            ),
        );
        if (await page.evaluate(() => scrollY || document.body.scrollTop))
          problems.push(name + suffix + " scrolls the whole window");
        if (wide.length)
          problems.push(name + suffix + " overflows: " + [...new Set(wide)]);
      },
    });
  } catch (e) {
    problems.push(name + ": " + e.message.split("\n").slice(0, 4).join(" "));
    await page.screenshot({ path: out + name + "-failed.png" });
  }
  await context.close();
}

async function watch({ page, button }) {
  await (await source(page, "Capture")).selectOption("1");
  await button("Start watching").click();
  await page.locator(".photo img").waitFor();
}
const ask = async (page, text) => {
  await page.getByLabel("Ask Jarvis").fill(text);
  await page.getByLabel("Ask Jarvis").press("Enter");
};

scene("start", {}, ({ shot }) => shot());
scene("start-agent", { query: "&agent=claude" }, ({ shot }) => shot());
scene("start-group", {}, async ({ page, shot }) => {
  await (await source(page, "Capture")).selectOption("group");
  await page.locator(".window-set input").first().check();
  await shot();
});
scene("chat", {}, async ({ page, shot }) => {
  // Typed before a conversation exists: it starts one and is answered in it.
  await ask(page, "What is left before the release?");
  await page.locator(".turn.Jarvis").waitFor();
  await ask(page, "My goal is to finish the release notes");
  await page.locator(".goal").waitFor();
  await shot();
});
scene("watch", {}, async (s) => {
  await watch(s);
  await ask(s.page, "What is on my screen?");
  await s.shot("-thinking");
  await s.page.locator(".turn.Jarvis").waitFor();
  await ask(s.page, "Find tag and publish");
  await s.page.locator(".offer .primary").waitFor();
  await s.page.locator(".photo i").waitFor();
  await s.shot();
  await s.page.locator(".live").click();
  await s.shot("-controls");
  await s.page.keyboard.press("Escape");
  await s.button("Read text").click();
  await s.shot("-text");
  await s.button("Checklist").click();
  await s.shot("-checklists");
  await s.page.locator(".saved-lists button").first().click();
  await s.button("Start checklist").click();
  await s.button("Checklist").click();
  await s.shot("-checklist");
});
scene("agent", { query: "&agent=claude" }, async ({ page, button, shot }) => {
  await ask(page, "What is left?");
  await page.getByText("Two steps are left").waitFor();
  await shot();
  await ask(page, "Update the changelog");
  await page.locator(".offer").waitFor();
  await shot("-permission");
  assert.equal(await page.locator(".offer .primary").count(), 1);
  await page.locator(".offer .primary").click();
  await button("Agent controls").click();
  await page
    .getByRole("menuitemradio", { name: "Opus 5.6", exact: true })
    .waitFor();
  await shot("-picker");
  // Permissions sit in the same card, and the message field stays free of them.
  assert.equal(await page.locator(".composer .rights").count(), 0);
  const rights = page.locator(".foot-bar .rights");
  const before = await rights.innerText();
  await rights.click();
  await shot("-rights");
  await page.locator(".menu-card [aria-checked=false]").first().click();
  await rights.filter({ hasNotText: before.trim() }).waitFor();
  // Typing finds a model.
  await page.getByLabel("Search models").pressSequentially("son");
  assert.equal(await page.locator(".models [role=menuitemradio]").count(), 1);
  await page.getByLabel("Search models").fill("");
  // What you pick shows at once, and the next chat starts with it.
  await page.getByRole("menuitemradio", { name: "Sonnet 5.6" }).click();
  await page.getByRole("menuitemradio", { name: "Extra high" }).click();
  const label = page.locator(".agent-open");
  await label.filter({ hasText: "Sonnet 5.6Extra high" }).waitFor();
  await page.reload();
  await label.filter({ hasText: "Sonnet 5.6Extra high" }).waitFor();
  await label.click();
  await page
    .getByRole("menuitemradio", { name: "Opus 5.6", exact: true })
    .click();
  await page.getByRole("menuitemradio", { name: "High", exact: true }).click();
  await shot("-again");
  await ask(page, "What is left?");
  await page.getByText("Two steps are left").waitFor();
  await label.filter({ hasText: "Opus 5.6High" }).waitFor();
  await button("Agent controls").click();
  await page.getByRole("menuitem", { name: "All settings…" }).click();
  await page.getByLabel("Model", { exact: true }).waitFor();
  await shot("-controls");
  await button("Close agent controls").click();
  await sessions(page);
  await shot("-sessions");
  await button("Close sessions").click();
  await page.locator(".meter").waitFor();
  await button("Agent controls").click();
  // Another agent joins the chat straight from the menu.
  await page.getByRole("menuitemradio", { name: "Codex" }).click();
  await button("Switch session").click();
  await page.getByText("Switched to Codex").waitFor();
  await sessions(page);
  await button("New agent session").click();
  await shot("-new");
});
// Someone new, in a project without a folder: every provider by name, its models
// at once, and a message that can be sent.
scene("fresh", {}, async ({ page, button, shot }) => {
  await button("New chat in General").click();
  await button("Agent controls").click();
  const item = (name) => page.getByRole("menuitemradio", { name, exact: true });
  for (const name of ["Codex", "Hermes", "Claude Code"])
    assert.ok(await item(name).isVisible());
  await shot("-providers");
  await item("Hermes").click();
  await page.getByText("Hermes is not installed").waitFor();
  await shot("-missing");
  await item("Claude Code").click();
  await item("Fable 5.2").click();
  const cut = await page
    .locator(".picker .agents span")
    .evaluateAll((all) => all.some((el) => el.scrollWidth > el.clientWidth));
  assert.ok(!cut, "a provider's name is cut off");
  await shot("-models");
  await page.keyboard.press("Escape");
  await page.locator(".agent-open", { hasText: "Fable 5.2" }).waitFor();
  await page.locator(".details", { hasText: "General" }).waitFor();
  await ask(page, "What is left?");
  await page.getByText("Two steps are left").waitFor();
});
// What the pictures cannot show: a question asked before there is a view.
scene("rail", { query: "&agent=claude" }, async ({ page, shot }) => {
  for (let i = 1; i <= 7; i++) {
    await ask(page, "What is left? " + i);
    await page
      .getByText("Two steps are left")
      .nth(i - 1)
      .waitFor();
  }
  const marks = page.locator(".rail .marks");
  assert.equal(await marks.locator("i").count(), 7);
  await shot();
  const box = await marks.boundingBox();
  await page.mouse.move(box.x + 4, box.y + box.height / 3);
  await page.locator(".peek", { hasText: "What is left? 3" }).waitFor();
  await shot("-peek");
  await page.mouse.click(box.x + 4, box.y);
  await page.waitForFunction(
    () => document.querySelector(".turns").scrollTop < 40,
  );
  assert.equal(await marks.locator("i").first().getAttribute("class"), "on");
  await page.getByRole("button", { name: "Next message" }).click();
  await page.waitForFunction(
    () => document.querySelector(".turns").scrollTop > 40,
  );
  // Reading a little further up while an answer comes in stays where you are.
  await ask(page, "Write a release script");
  await page.locator(".working").waitFor();
  const at = await page.locator(".turns").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    return new Promise((done) =>
      setTimeout(() => done((el.scrollTop -= 40)), 100),
    );
  });
  await page.locator(".edits").waitFor();
  assert.equal(await page.locator(".turns").evaluate((el) => el.scrollTop), at);
});
scene("waiting", {}, async ({ page, button, shot }) => {
  const field = page.getByLabel("Ask Jarvis");
  const picker = page.locator(
    "[aria-label='Capture source'], [aria-label='Resume source']",
  );
  await begin(page);
  await stop(page);
  await source(page, "Capture");
  await picker.selectOption("follow");
  await ask(page, "What is on my screen?");
  await page.getByText("Waiting for a view", { exact: true }).first().waitFor();
  assert.equal(await field.inputValue(), "");
  await field.fill("Another thought");
  await shot();
  await page.locator(".turn.Jarvis").waitFor();
  assert.equal(await page.locator(".turn.You").count(), 1);
  assert.equal(await field.inputValue(), "Another thought");
  await stop(page);
  await source(page, "Capture");
  await page.waitForTimeout(300);
  assert.equal(await picker.inputValue(), "");
  // The microphone alone must not start watching the last window again.
  await button("Start microphone").click();
  await page.locator(".hearing").waitFor();
  assert.equal(await page.locator(".photo img").count(), 0);
  await button("Stop microphone").click();
  await stop(page);
  await source(page, "Capture");
  await page.waitForTimeout(300);
  // The chat stays readable after Stop. Start a new one for the next part.
  assert.equal(await page.locator(".turn.You").count(), 1);
  await button("New chat").click();
  await field.fill("");
  await picker.selectOption("follow");
  await ask(page, "What is this?");
  await page.getByText("Waiting for a view", { exact: true }).first().waitFor();
  await control(page, "Pause watching");
  await page.locator(".live", { hasText: "Capture paused" }).waitFor();
  // On a slow computer the view can win. The question is in one place either way.
  const asked = await page.locator(".turn.You").count();
  assert.equal(await field.inputValue(), asked ? "" : "What is this?");
});
// A whole job: plan, steps, a waiting message, file changes, and the chat list.
scene("work", { query: "&agent=claude" }, async ({ page, button, shot }) => {
  const field = page.getByLabel("Ask Jarvis");
  await ask(page, "Write a release script");
  await page.locator(".plan .strip").click();
  await page.getByText("Edit package.json").waitFor();
  await shot("-plan");
  await ask(page, "What is left?");
  await field.fill("/re");
  await page.getByRole("option", { name: "/review" }).waitFor();
  await shot("-working");
  await field.fill("");
  await page.locator(".edits").waitFor();
  assert.equal(await page.locator(".turn.You").count(), 2);
  await page.getByText("Two steps are left").waitFor();
  assert.equal(await page.locator(".queue").count(), 0);
  await page.locator(".edits").click();
  await page.locator(".worked summary").first().click();
  await shot("-changes");
  assert.equal(await page.locator(".changes .diff").count(), 2);
  await button("Full view").click();
  await shot("-full");
  await button("Full view").click();
  // Interrupting keeps what was done, and what was waiting.
  await ask(page, "Improve the release script");
  await page.getByText("Read package.json").first().waitFor();
  await ask(page, "Then what is left?");
  await field.press("Escape");
  await page.getByText("You stopped it").waitFor();
  assert.equal(await page.locator(".queue .strip").count(), 2);
  await shot("-stopped");
  await button("Continue").click();
  await page.getByText("Two steps are left").nth(1).waitFor();
});
// What / @ # $ and € offer, and what choosing one leaves in the message.
scene("signs", { query: "&agent=claude" }, async ({ page, shot }) => {
  const field = page.getByLabel("Ask Jarvis");
  const list = page.getByRole("listbox", { name: "Suggestions" });
  const type = async (text, first) => {
    await field.fill("");
    await field.pressSequentially(text);
    await list.getByRole("option", { name: first }).first().waitFor();
  };
  await type("/", "Goal");
  await shot("-commands");
  await type("Look at @compos", "Composer.tsx");
  await shot("-files");
  await field.press("Tab");
  assert.equal(
    await field.inputValue(),
    "Look at @app/src/jarvis/Composer.tsx ",
  );
  assert.equal(await list.count(), 0);
  await type("Review #", "#31");
  await shot("-pulls");
  await field.press("ArrowDown");
  await field.press("Enter");
  assert.equal(await field.inputValue(), "Review #30 ");
  for (const sign of ["$", "€"]) await type("Use " + sign, "release");
  await shot("-skills");
  // In the middle of a message, the caret stays behind what was put in.
  await field.fill("Use  on this");
  await field.evaluate((el) => el.setSelectionRange(4, 4));
  await field.pressSequentially("$rel");
  await list.getByRole("option", { name: "release" }).waitFor();
  await field.press("Enter");
  await field.pressSequentially("now ");
  assert.equal(await field.inputValue(), "Use $release now on this");
  await field.fill("It costs $5");
  assert.equal(await list.count(), 0);
  await field.fill("");
  await field.pressSequentially("$zzz");
  await page.getByText("No matching skills").waitFor();
  await shot("-none");
  await field.press("Escape");
  assert.equal(await page.locator(".suggest").count(), 0);
});
// Many models with long ids: short names, one contained list, opened at yours.
scene("models", { query: "&agent=hermes" }, async ({ page, button, shot }) => {
  await ask(page, "What is left?");
  await page.locator(".turn.Jarvis").waitFor();
  assert.match(await button("Agent controls").innerText(), /^Qwen3.5-9B/);
  await button("Agent controls").click();
  const mine = page.locator(".models [aria-checked=true]");
  await mine.waitFor();
  await page.waitForTimeout(200);
  const inside = await mine.evaluate((el) => {
    const row = el.getBoundingClientRect();
    const list = el.closest(".models").getBoundingClientRect();
    return row.top >= list.top && row.bottom <= list.bottom;
  });
  assert.ok(inside, "the model in use is out of sight");
  assert.ok((await page.locator(".menu").boundingBox()).height < 340);
  await shot();
  await page.getByLabel("Search models").fill("opus-4-5");
  await page.locator(".models button", { hasText: "Opus 4.5" }).waitFor();
  assert.equal(await page.locator(".models button").count(), 1);
});
// A long chat, then a new short one: the marks beside it must not look for
// messages that are gone. Also: a question over the field hides nothing.
scene("after", { query: "&agent=claude" }, async ({ page, button }) => {
  for (let i = 1; i <= 6; i++) {
    await ask(page, "What is left? " + i);
    await page
      .getByText("Two steps are left")
      .nth(i - 1)
      .waitFor();
  }
  const chat = page.locator(".turns");
  const rest = () =>
    chat.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  assert.ok((await rest()) <= 1, "it stopped following");
  await ask(page, "Update the changelog");
  await page.locator(".offer").waitFor();
  await page.waitForTimeout(200);
  assert.ok((await rest()) <= 1, "the question covers the chat");
  await page.locator(".offer .primary").click();
  await page.locator(".offer").waitFor({ state: "detached" });
  await page.waitForTimeout(1500);
  assert.ok((await rest()) <= 1, "it stopped following when the steps folded");
  await button("New chat").click();
  for (let i = 1; i <= 2; i++) {
    await ask(page, "What is left? " + i);
    await page
      .getByText("Two steps are left")
      .nth(i - 1)
      .waitFor();
  }
  await page.locator(".rail").waitFor();
  assert.equal(await page.locator(".fault").count(), 0);
});
scene("chats", { query: "&agent=claude" }, async ({ page, button, shot }) => {
  const rows = page.locator(".chat:not(.project) .item > span");
  await rows.first().waitFor();
  const count = await rows.count();
  await ask(page, "What is left?");
  await page.locator(".turn.Jarvis").waitFor();
  assert.equal(await rows.count(), count + 1);
  // Another chat and back: the messages are still there and go on.
  await page.locator(".chat .item", { hasText: "changelog" }).click();
  await page.getByText("Here is what I found").waitFor();
  assert.equal(await page.locator(".turn.You").count(), 1);
  await page.keyboard.press(mod + "+[");
  await page.getByText("Two steps are left").waitFor();
  await ask(page, "What is left now?");
  await page.locator(".turn.Jarvis").nth(1).waitFor();
  assert.equal(await rows.count(), count + 1);
  await page.keyboard.press(mod + "+Alt+r");
  await page.getByLabel("Rename chat").last().fill("Release");
  await page.keyboard.press("Enter");
  await rows.getByText("Release", { exact: true }).waitFor();
  await page.keyboard.press(mod + "+f");
  await page.getByLabel("Find in chat").last().fill("version");
  await page.locator(".find-bar").getByText("/ 2").waitFor();
  await shot("-find");
  await page.keyboard.press("Escape");
  await page.keyboard.press(mod + "+k");
  await shot("-menu");
  await page.keyboard.type("changelog");
  await page.getByRole("option").first().waitFor();
  await shot("-search");
  await page.keyboard.press("Enter");
  await page.getByText("Here is what I found").waitFor();
  await page
    .locator(".chat .item", { hasText: "Release" })
    .first()
    .click({ button: "right" });
  await shot("-context");
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await button("Undo").waitFor();
  assert.equal(await rows.count(), count);
  await button("Undo").click();
  assert.equal(await rows.count(), count + 1);
  await button("Back").hover();
  await page.locator(".tip kbd").waitFor();
  await shot("-tip");
});
scene("voice", {}, async ({ page, button, shot }) => {
  await button("Start microphone").click();
  await page.locator(".hearing").waitFor();
  await shot();
});
scene(
  "settings",
  { query: "&agent=claude" },
  async ({ page, button, shot }) => {
    const go = (name) =>
      page
        .getByRole("navigation")
        .getByRole("button", { name, exact: true })
        .click();
    const pages = page.locator(".pages section:visible");
    await button("Settings and memory").click();
    await shot();
    for (const name of [
      "Appearance",
      "Shortcuts",
      "Voice",
      "Agents",
      "Suggestions",
      "Memory",
      "Chats",
      "This computer",
    ]) {
      await go(name);
      assert.equal(await pages.count(), 1);
      await pages.getByRole("heading", { name, exact: true }).waitFor();
      await shot("-" + name.toLowerCase().replaceAll(" ", "-"));
    }
    // No group shares its name with a control, or a label finds two things.
    const shared = await page.locator(".pages").evaluate((el) => {
      const names = (of) =>
        [...el.querySelectorAll(of)].map((e) => e.getAttribute("aria-label"));
      const groups = names(".group[aria-label]");
      return names("[aria-label]:not(.group)").filter((n) =>
        groups.includes(n),
      );
    });
    assert.deepEqual(shared, []);
    // The theme you change is the one on screen, and the other side follows.
    await go("Appearance");
    await page.getByLabel("Color mode").getByLabel("Light").click();
    await page.getByLabel("Accent", { exact: true }).fill("#aa3366");
    await page.getByLabel("Color mode").getByLabel("Dark").click();
    assert.notEqual(
      await page.getByLabel("Accent", { exact: true }).inputValue(),
      "#aa3366",
    );
    await page.getByLabel("Theme", { exact: true }).selectOption("Nord");
    await page.getByLabel("Color mode").getByLabel("Light").click();
    assert.equal(
      await page.getByLabel("Accent", { exact: true }).inputValue(),
      "#aa3366",
      "a preset replaced a theme of your own",
    );
    await page.getByLabel("Color mode").getByLabel("System").click();
    // A search looks through every page, and into what is folded.
    await page.getByLabel("Search settings").fill("wrap code");
    await page.getByLabel("Wrap code").waitFor();
    await shot("-advanced");
    const search = page.getByLabel("Search settings");
    await search.fill("piper");
    await page.getByLabel("Piper voice").waitFor();
    assert.equal(await pages.count(), 1);
    await search.fill("project");
    await shot("-search");
    await search.fill("nothing like this");
    await page.getByText("No matching settings").waitFor();
    // Escape ends the search, closes a menu, and only then the settings.
    await page.keyboard.press("Escape");
    assert.equal(await search.inputValue(), "");
    await go("Agents");
    await page.getByLabel("Conversation agent").click();
    await page.getByRole("menuitemradio", { name: "Codex" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".menu").waitFor({ state: "detached" });
    // Every field of a model of your own.
    await page.getByLabel("Inference provider").selectOption("chat");
    await button("Test provider").scrollIntoViewIfNeeded();
    await shot("-provider");
    // An agent that looks for itself needs no other model.
    await page.getByLabel("Screen questions").selectOption("auto");
    assert.equal(await page.getByLabel("Inference provider").count(), 0);
    await page.setViewportSize({ width: 860, height: 620 });
    await shot("-small");
    await page.setViewportSize({ width: 1280, height: 820 });
    // A task of your own saves as you type, and is there the next time.
    await go("Suggestions");
    await page.getByLabel("Task name").last().fill("Photo delivery");
    await page.getByLabel("Words on screen").first().fill("cat");
    await page.getByLabel("Task name").last().click();
    await page.getByRole("alert").waitFor();
    await shot("-task-problem");
    await page.getByLabel("Words on screen").first().fill("export catalog");
    assert.equal(await page.getByRole("alert").count(), 0);
    // A forgotten note can be brought back.
    await go("Memory");
    const notes = page.locator(".pages article");
    const all = await notes.allTextContents();
    await button("Delete memory").first().click();
    assert.equal(await notes.count(), all.length - 1);
    await button("Undo").click();
    assert.deepEqual(await notes.allTextContents(), all);
    await button("Erase FastTalk memory").click();
    await shot("-erase");
    await page.keyboard.press("Escape");
    await page.locator("dialog[open]").waitFor({ state: "detached" });
    await go("Shortcuts");
    await page.getByText("Search chats", { exact: true }).hover();
    await shot("-shortcut-row");
    await page.keyboard.press("Escape");
    await page.locator(".composer").waitFor();
    await button("Settings and memory").click();
    await go("Suggestions");
    assert.equal(
      await page.getByLabel("Task name").first().inputValue(),
      "Photo delivery",
    );
  },
);
scene(
  "worst",
  { width: 1100, height: 760, query: "&worst&agent=claude" },
  async (s) => {
    await s.shot("-start");
    await watch(s);
    await ask(s.page, "My goal is to " + "finish everything ".repeat(6));
    await ask(s.page, "What is on my screen? " + "W".repeat(200));
    await s.page.locator(".turn.Jarvis pre").waitFor();
    await s.button("Checklist").click();
    await s.page.locator(".saved-lists button").first().click();
    await s.button("Start checklist").click();
    await s.button("Checklist").click();
    await s.shot();
    await s.button("Settings and memory").click();
    await s.page
      .getByRole("navigation")
      .getByRole("button", { name: "Memory", exact: true })
      .click();
    await s.shot("-memory");
    // What a running conversation locks says why.
    await s.page
      .getByRole("navigation")
      .getByRole("button", { name: "Agents", exact: true })
      .click();
    await s.page
      .getByText("Stop the conversation to change these")
      .first()
      .waitFor();
    await s.shot("-locked");
  },
);
scene("tasks", {}, async (s) => {
  await watch(s);
  await s.page.locator(".task-link", { hasText: "Likely task" }).click();
  await s.shot();
});
scene("setup", {}, async ({ page, button, shot }) => {
  await button("Workflow lab").click();
  await button("Voice settings").click();
  await shot("-dialog");
  await button("Local setup").click();
  await page.getByText("Model versions and licenses").waitFor();
  await shot();
  await button("Prepare FastTalk").click();
  await button("Stop local services").waitFor();
  await button("Start conversation").click();
  await page.locator(".message-assistant").waitFor();
  await shot("-ready");
});
scene("lab", {}, async ({ page, shot }) => {
  await page.getByRole("button", { name: "Workflow lab" }).click();
  await shot();
  for (const label of ["Order number", "Recipient"])
    await page.getByTitle("Enter " + label, { exact: true }).click();
  await page.getByText("What’s left?").click();
  await page.locator(".line.Jarvis").waitFor();
  await shot("-asked");
  await page.getByText("Session log").click();
  await shot("-log");
});
for (const [name, size] of [
  ["middle", { width: 1100, height: 760 }],
  ["small", { width: 860, height: 620 }],
])
  scene(name, size, async (s) => {
    await s.shot("-start");
    // A picked window is watched from the next message, so it is never out of sight.
    await (await source(s.page, "Capture")).selectOption("follow");
    const picked = s.page.getByRole("button", { name: "Picked: Follow" });
    if (await s.page.locator(".details.over").count())
      await s.page.locator(".composer textarea").click();
    else await s.button("Thread details").click();
    await picked.waitFor();
    await s.shot("-picked");
    await picked.click();
    await s.page.locator(".details").waitFor();
    await watch(s);
    await ask(s.page, "What is on my screen?");
    await s.page.locator(".turn.Jarvis").waitFor();
    await s.shot();
    await details(s.page);
    await s.shot("-details");
    await s.page.locator(".turns").click({ position: { x: 5, y: 5 } });
    assert.equal(await s.page.locator(".details").count(), 0);
    if (name === "small") {
      await s.button("Show sidebar").click();
      await s.shot("-sidebar");
    }
  });
scene("mini", {}, async (s) => {
  await watch(s);
  await ask(s.page, "What is on my screen?");
  await s.page.locator(".turn.Jarvis").waitFor();
  await control(s.page, "Small window on top");
  await s.page.setViewportSize({ width: 385, height: 540 });
  await s.shot();
  await s.page.setViewportSize({ width: 206, height: 180 });
  await control(s.page, "Floating button");
  await s.shot("-orb");
});

// WebKit draws on the processor here, and leaves pages blank when many share it.
await Promise.all(
  Array.from({ length: browserName === "webkit" ? 4 : 12 }, async () => {
    while (scenes.length) await photograph(...scenes.shift());
  }),
);
await browser.close();
await server.close();
assert.deepEqual(problems, []);
console.log("UI looks whole. Pictures are in " + out);
