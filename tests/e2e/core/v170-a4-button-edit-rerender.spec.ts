import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A4: ボタン編集 keeps the draft being edited (ButtonEditHost). Typing in it must not re-render
// the dashboard (DashboardApp) or the dialog layer (DashboardModals); only the dialog does. Escape
// still asks before throwing the change away, and 保存 saves what was typed.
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

test("V170-A4 typing in ボタン編集 re-renders only the dialog; Escape asks, 保存 saves", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(".quickButton").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  const label = dialog.getByRole("textbox", { name: "ラベル" });
  await label.fill("");
  await typeAndCount(page, label, "ButtonEditHost", "A4 label");
  await expect(label).toHaveValue("A4 label");

  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "戻る" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(label).toHaveValue("A4 label");

  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("A4 label を保存しました")).toBeVisible();
  await expect(page.locator(".sidebar").getByRole("button", { name: /A4 label/ })).toBeVisible();
});
