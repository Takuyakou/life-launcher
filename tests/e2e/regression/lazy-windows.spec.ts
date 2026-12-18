import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

async function holdDialog(page: Page, chunk: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/assets/" + chunk + "-*.js", async (route) => {
    await gate;
    await route.continue();
  });
  const dialogs: string[] = [];
  page.on("request", (request) => {
    if (/\/assets\/\w+Dialog-.*\.js$/.test(request.url())) dialogs.push(request.url());
  });
  await installTauriMock(page, createPublicFixture());
  await page.goto("/");
  await expect(page.locator(".doNowBand")).toBeVisible();
  expect(dialogs).toEqual([]);
  return release;
}

test("a delayed settings dialog traps keys, takes focus when ready and returns it on Escape", async ({ page }) => {
  const release = await holdDialog(page, "SettingsDialog");
  const opener = page.getByRole("button", { name: "設定を開く" });
  try {
    await opener.click();
    await expect(page.locator("[data-dialog-pending]")).toBeAttached();
    await page.keyboard.press("Tab");
    await page.keyboard.press("ArrowRight");
    await expect(opener).toBeFocused();
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: "設定を閉じる" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".settingsDialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("cancelling a delayed guide leaves Settings and its opener intact", async ({ page }) => {
  const release = await holdDialog(page, "HelpGuideDialog");
  const settings = page.getByRole("button", { name: "設定を開く" });
  const guide = page.getByRole("button", { name: "使い方を開く" });
  try {
    await settings.click();
    await guide.click();
    await expect(page.locator("[data-dialog-pending]")).toBeAttached();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-dialog-pending]")).toHaveCount(0);
    await expect(guide).toBeFocused();
  } finally {
    release();
  }
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "使い方", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(guide).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
});

test("Escape cancels an unloaded import without a late opening or lost focus", async ({ page }) => {
  const release = await holdDialog(page, "ImportDialog");
  const opener = page.getByRole("button", { name: "まとめて取り込む", exact: true });
  const loaded = page.waitForResponse("**/assets/ImportDialog-*.js");
  try {
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-dialog-pending]")).toBeAttached();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-dialog-pending]")).toHaveCount(0);
  } finally {
    release();
  }
  await (await loaded).finished();
  await expect(opener).toBeFocused();
  await expect(page.locator(".importDialog")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".importDialog textarea").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".importDialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});

for (const [view, label, selector] of [
  ["dictionary", "dictionary", ".dictionaryWindowContent"],
  ["instruction", "life-launcher-instruction", ".instructionShell"],
] as const) {
  test(view + " opens without the dashboard or the other window", async ({ page }) => {
    const scripts: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "script") scripts.push(new URL(request.url()).pathname);
    });
    await installTauriMock(page, createPublicFixture(), label);
    await page.goto("/?view=" + view);
    await expect(page.locator(selector)).toBeVisible();
    const other = view === "dictionary" ? "InstructionViewer" : "DictionaryWindow";
    expect(scripts.filter((url) => /^\/assets\/(App|app-core)-/.test(url) || url.includes("/" + other + "-"))).toEqual([]);
  });
}
