// The menu that holds pause, stop and the window sizes. Compact windows have no title.
export async function control(page, name) {
  await page.locator("[aria-label='Chat menu'], .live").first().click();
  await page.getByRole("menuitem", { name: new RegExp("^" + name) }).click();
}
export const stop = (page) => control(page, "(Stop watching|End conversation)");
export async function sessions(page) {
  await page.getByRole("button", { name: "Agent controls" }).click();
  await page.getByRole("menuitem", { name: "Agents in this chat" }).click();
  await page.locator(".menu").waitFor({ state: "detached" });
}
// Sending the first message starts it too. This is for when nothing is asked yet.
export async function begin(page) {
  const mac = await page.evaluate(() => navigator.userAgent.includes("Mac"));
  await page.keyboard.press(mac ? "Meta+K" : "Control+K");
  await page.keyboard.type("Start conversation");
  await page.keyboard.press("Enter");
  await page.getByLabel("Resume source").waitFor();
}
// The list of windows is read again when you reach for it.
export async function refresh(page) {
  const picker = page.locator(
    "[aria-label='Capture source'], [aria-label='Resume source']",
  );
  await picker.blur();
  await picker.focus();
}
