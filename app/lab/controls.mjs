// Settings, at one of its pages.
export async function settings(page, name) {
  await page
    .getByRole("button", { name: "Settings and memory", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name, exact: true })
    .click();
}
// The menu that holds pause, stop and the window sizes. Compact windows have no title.
export async function control(page, name) {
  await page.locator("[aria-label='Chat menu'], .live").first().click();
  await page.getByRole("menuitem", { name: new RegExp("^" + name) }).click();
}
export const stop = (page) => control(page, "(Stop watching|End conversation)");
export async function sessions(page) {
  await details(page);
  await page.locator(".details [aria-label=Agents] button").click();
}
// The card with the window, project and agents. It hides when there is little room.
export async function details(page) {
  const card = page.locator(".details");
  for (let i = 0; i < 20 && !(await card.isVisible()); i++) {
    await page.getByRole("button", { name: "Thread details" }).click();
    await page.waitForTimeout(150);
  }
}
// The list of windows: "Capture" before a conversation, "Resume" in one.
export async function source(page, kind) {
  const picker = page.getByLabel(kind + " source");
  for (let i = 0; i < 60 && !(await picker.isVisible()); i++) {
    if (!i || i % 5 === 0) await details(page);
    await page.waitForTimeout(100);
  }
  await picker.waitFor();
  await picker.hover(); // A Mac reads the list first when you reach for it.
  return picker;
}
// Sending the first message starts it too. This is for when nothing is asked yet.
export async function begin(page) {
  const mac = await page.evaluate(() => navigator.userAgent.includes("Mac"));
  await page.keyboard.press(mac ? "Meta+K" : "Control+K");
  await page.keyboard.type("Start conversation");
  await page.keyboard.press("Enter");
  await source(page, "Resume");
}
// The list of windows is read again when you reach for it.
export async function refresh(page) {
  await details(page);
  const picker = page.locator(
    "[aria-label='Capture source'], [aria-label='Resume source']",
  );
  await picker.blur();
  await picker.focus();
}
