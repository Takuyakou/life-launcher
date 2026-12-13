import { expect, test } from "@playwright/test";
import { createFullTodayFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// A comparison for local QA, not a threshold. Use one worker on an idle machine.
// Renderer task time excludes GPU work. JS heap excludes canvas backing stores.
for (const scene of [3, 0]) {
  test(`@manual scenery cost, ${scene === 3 ? "plain" : "mountains"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.addInitScript((scene) => {
      localStorage.setItem("life-launcher-v2-display-v1", JSON.stringify({ scene, randomScene: false }));
    }, scene);
    await installTauriMock(page, createFullTodayFixture(), "main");
    const session = await page.context().newCDPSession(page);
    await session.send("Performance.enable");
    const metrics = async () =>
      Object.fromEntries(
        (await session.send("Performance.getMetrics")).metrics.map(({ name, value }) => [
          name,
          value,
        ]),
      );
    await page.goto("/");
    await expect(page.locator(".sceneChip")).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
    const art = page.locator(".launchDeck .landscape");
    const motions = () => art.evaluate((el) => el.getAnimations({ subtree: true }).length);
    if (scene === 0) await expect.poll(motions).toBeGreaterThan(0);
    else await expect(art).toHaveCount(0);
    await page.waitForFunction(
      () => performance.getEntriesByName("first-contentful-paint").length > 0,
    );
    const paint = await page.evaluate(
      () => performance.getEntriesByName("first-contentful-paint")[0].startTime,
    );
    const sample = async () => {
      await session.send("HeapProfiler.collectGarbage");
      const start = await metrics();
      // Use CDP's monotonic clock to sample a full two seconds of renderer work.
      await expect
        .poll(async () => (await metrics()).Timestamp - start.Timestamp, { intervals: [500] })
        .toBeGreaterThanOrEqual(2);
      const end = await metrics();
      return {
        taskMsPerSec: Math.round(
          (1000 * (end.TaskDuration - start.TaskDuration)) / (end.Timestamp - start.Timestamp),
        ),
        heapMiB: +(start.JSHeapUsedSize / 1048576).toFixed(2),
      };
    };
    const visible = await sample();
    // Exercise the app's listener without claiming to minimize a native WebView.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (scene === 0) await expect.poll(motions).toBe(0);
    const hidden = await sample();
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (scene === 0) {
      await expect.poll(motions).toBeGreaterThan(0);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect.poll(motions).toBe(0);
    }
    console.log(JSON.stringify({ scene, paintMs: Math.round(paint), visible, hidden }));
  });
}
