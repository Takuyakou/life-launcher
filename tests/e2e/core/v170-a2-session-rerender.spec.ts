import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A2: the two session dialogs keep the draft being typed (ManualSessionDialogHost /
// SessionEditDialogHost). Typing in them must not re-render the dashboard (DashboardApp) or the
// dialog layer (DashboardModals); only the dialog does.
// Same probe as v165-pr27-rerender: installed before the app loads, counts only when present.

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: Record<string, number> };

const renderCounts = (page: Page) =>
  page.evaluate(() => ({ ...(window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ }));

/** Waits until every CSS animation / transition that has an end has finished. */
async function waitForAnimations(page: Page) {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => null)));
  });
}

async function openApp(page: Page) {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const records = page.locator(".recordsView");
  await expect(records).toBeVisible();
  await records.getByRole("tab", { name: "すべての記録" }).click();
}

async function typeAndCount(page: Page, field: Locator, host: string, text: string) {
  await field.click();
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);

  const before = await renderCounts(page);
  await field.pressSequentially(text);
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const after = await renderCounts(page);

  expect(after[host] ?? 0).toBeGreaterThan(before[host] ?? 0);
  for (const name of ["DashboardApp", "DashboardModals"]) {
    expect(after[name] ?? 0, `${name} re-rendered while typing in ${host}`).toBe(before[name] ?? 0);
  }
}

test("V170-A2 typing in 実行記録を追加 re-renders only the dialog, and 追加 saves what was typed", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(".recordsView").getByRole("button", { name: "実行記録を追加" }).click();
  const dialog = page.getByRole("dialog", { name: "実行記録を追加" });
  const note = dialog.getByRole("textbox", { name: "実行内容" });
  await typeAndCount(page, note, "ManualSessionDialogHost", "A2 manual note");
  await expect(note).toHaveValue("A2 manual note");

  await dialog.getByRole("button", { name: "追加" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("実行記録を追加しました")).toBeVisible();
});

test("V170-A2 typing in 実行記録を編集 re-renders only the dialog, and キャンセル keeps the row", async ({
  page,
}) => {
  await openApp(page);
  const records = page.locator(".recordsView");
  const row = records.locator(".recordsCompactRow").first();
  await row.focus();
  await row.press("Shift+F10");
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "実行記録を編集" });
  const note = dialog.getByRole("textbox", { name: "実行内容" });
  await note.fill("");
  await typeAndCount(page, note, "SessionEditDialogHost", "A2 edit note");
  await expect(note).toHaveValue("A2 edit note");

  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(records.getByText("A2 edit note")).toHaveCount(0);
});
