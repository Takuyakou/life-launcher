import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// Hold only the JS entry so this exercises the built HTML and its CSP before React starts.
async function holdEntry(page: Page, path = "/") {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await page.waitForFunction(() => document.readyState !== "loading", undefined, { polling: 50 });
  return release;
}

for (const [time, sky] of [
  ["04:29", "midnight"], ["04:30", "dawn"], ["08:00", "morning"],
  ["15:00", "day"], ["16:30", "evening"], ["19:00", "night"],
] as const) {
  test(`startup at ${time} uses ${sky} before JS loads and clears on home`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(`2026-12-18T${time}:00+09:00`));
    await installTauriMock(page, createPublicFixture());
    const release = await holdEntry(page);
    const launch = page.locator("#launch");
    try {
      await expect(launch).toHaveAttribute("data-sky", sky);
      await expect(launch).toHaveCSS("pointer-events", "none");
      const night = sky === "night" || sky === "midnight";
      await expect(launch.locator("path.launch-night")).toBeVisible({ visible: night });
      await expect(launch.locator("circle.launch-day")).toBeVisible({ visible: !night });
      await expect(page.locator("#root")).toBeEmpty();
    } finally {
      release();
    }
    await expect(page.locator(".appShell--dashboard")).toBeVisible();
    await expect(launch).toHaveCount(0);
  });
}

test("fast startup discards the scene before the delay and never brings it back", async ({ page }) => {
  const now = Date.parse("2026-12-18T12:00:00+09:00");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await installTauriMock(page, createPublicFixture());
  await page.goto("/");
  await expect(page.locator(".appShell--dashboard")).toBeVisible();
  await expect(page.locator("#launch")).toHaveCount(0);
  await page.clock.runFor(500);
  await expect(page.locator("#launch")).toHaveCount(0);
});

for (const motion of ["system", "app"]) {
  test(`startup respects pinned night and reduced motion from ${motion}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-18T12:00:00+09:00"));
    await page.emulateMedia({ reducedMotion: motion === "system" ? "reduce" : "no-preference" });
    await page.addInitScript((moving) => localStorage.setItem("life-launcher-v2-display-v1",
      JSON.stringify({ period: 5, moving })), motion !== "app");
    await installTauriMock(page, createPublicFixture());
    const release = await holdEntry(page);
    try {
      const launch = page.locator("#launch");
      await expect(launch).toHaveAttribute("data-sky", "night");
      expect(await launch.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
    } finally {
      release();
    }
    await expect(page.locator("#launch")).toHaveCount(0);
  });
}

for (const view of ["dictionary", "instruction", "mini"]) {
  test(`no startup scene in ${view}`, async ({ page }) => {
    await installTauriMock(page, createPublicFixture(), view);
    const release = await holdEntry(page, "/?view=" + view);
    try {
      await expect(page.locator("#launch")).toHaveCount(0);
    } finally {
      release();
    }
  });
}
