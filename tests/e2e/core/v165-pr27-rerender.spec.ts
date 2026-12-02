import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V165 PR 2.7: the one-second timer tick no longer goes through React state in the dashboard. The
// clock parts subscribe on their own, and the expiry controller listens to the same store, so the
// dashboard itself (victory band, Next Steps, wishlist, dialogs) must not re-render while a timer
// runs.
//
// The probe is installed by the test before the app loads and counts renders only when it exists.

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: Record<string, number> };

const renderCounts = (page: Page) =>
  page.evaluate(() => ({ ...(window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ }));

async function prepare(page: Page) {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  // Start a countdown from Do Now and let the start's own follow-up work land: the start toast
  // (4 seconds) and its exit are unrelated to the tick, so the measurement starts after them.
  await page.locator(".doNowStartPrimary").click();
  const dock = page.locator(".timerDock");
  const clock = dock.locator(".timerClock");
  await expect(clock).toHaveText(/^\d{2}:\d{2}$/);
  // The start toast lives 4 seconds plus its exit; advance the clock past it before measuring.
  await page.clock.runFor(5_000);
  await expect(page.locator(".toast")).toHaveCount(0);
  return { dock, clock };
}

test("V165-PR2.7 the timer tick moves the clock without re-rendering the dashboard", async ({
  page,
}) => {
  const { clock } = await prepare(page);

  const before = await renderCounts(page);
  const clockBefore = await clock.innerText();
  // Let the tick store run for a few seconds; the clock must move...
  await page.clock.runFor(3_500);
  await expect.poll(async () => clock.innerText()).not.toBe(clockBefore);
  // ...while none of these re-render.
  const after = await renderCounts(page);
  for (const name of [
    "DashboardApp",
    "MainHeaderVictoryBand",
    "NextStepsSection",
    "WishlistSection",
  ]) {
    expect(after[name] ?? 0, `${name} re-rendered during the timer tick`).toBe(before[name] ?? 0);
  }
});

test("V165-PR2.7 the top window line also follows the tick without a dashboard render", async ({
  page,
}) => {
  await prepare(page);
  const line = page.locator(".windowTimerLineFill");
  await expect(line).toHaveCount(1);
  const before = await renderCounts(page);
  const widthBefore = await line.evaluate((element) => (element as HTMLElement).style.width);
  await page.clock.runFor(3_000);
  await expect
    .poll(() => line.evaluate((element) => (element as HTMLElement).style.width))
    .not.toBe(widthBefore);
  const after = await renderCounts(page);
  expect(after.DashboardApp ?? 0).toBe(before.DashboardApp ?? 0);
});
