import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A1: the search window keeps its own state (SearchPaletteHost). Typing in it must not
// re-render the dashboard (DashboardApp) or the dialog layer (DashboardModals); only the host does.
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

test("V170-A1 typing in the search window re-renders only the search host", async ({ page }) => {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();

  await page.keyboard.press("Control+f");
  const palette = page.getByRole("dialog", { name: "検索" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  // Let the open settle (the instruction list it asks for, the open motion) before measuring.
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);

  const before = await renderCounts(page);
  await input.pressSequentially("abcdefghij");
  await expect(input).toHaveValue("abcdefghij");
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const after = await renderCounts(page);

  expect(after.SearchPaletteHost ?? 0).toBeGreaterThan(before.SearchPaletteHost ?? 0);
  for (const name of ["DashboardApp", "DashboardModals"]) {
    expect(after[name] ?? 0, `${name} re-rendered while typing in the search window`).toBe(
      before[name] ?? 0,
    );
  }

  // The window still behaves: Escape closes it.
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
});
