import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A3: the drop register / Button Builder keeps what is typed and picked (DropRegisterHost).
// Typing in it must not re-render the dashboard (DashboardApp) or the dialog layer
// (DashboardModals); only the dialog does. The label suggestion and 追加 still work.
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

test("V170-A3 typing in the Button Builder re-renders only the dialog, and 追加 adds the button", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ボタンを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "Button Builder" });
  const source = dialog.getByRole("textbox", { name: "ファイル", exact: true });
  await typeAndCount(page, source, "DropRegisterHost", "X:\\notes\\a3-plan.txt");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("a3-plan");

  await dialog.getByRole("button", { name: "追加", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("a3-plan を登録しました")).toBeVisible();
  await expect(page.locator(".sidebar").getByRole("button", { name: /a3-plan/ })).toBeVisible();
});
