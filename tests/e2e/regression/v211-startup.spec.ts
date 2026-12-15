import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import type { AppConfig } from "../../../src/types";

type Control = {
  invokeCalls: Array<{ command: string }>;
  currentConfig(): AppConfig;
  updateConfig(config: AppConfig): void;
};
type QaWindow = Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control };

const count = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === name,
      ).length,
    name,
  );

test("home reads sessions once, then loads the review on demand and backs up once per setting", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await expect(page.locator(".doNowContent")).toBeVisible();
  await page.clock.runFor(1700);
  expect(await count(page, "load_do_now_candidates")).toBe(1);
  expect(await count(page, "load_today_session_total")).toBe(0);
  expect(await count(page, "load_weekly_review")).toBe(0);
  expect(await count(page, "load_session_entries")).toBe(0);
  expect(await count(page, "run_daily_backup")).toBe(1);
  for (const changed of [false, true]) {
    const reads = await count(page, "load_do_now_candidates");
    await page.evaluate((changed) => {
      const qa = (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__;
      const config = structuredClone(qa.currentConfig());
      if (changed) config.settings.backupKeep++;
      qa.updateConfig(config);
    }, changed);
    // The config event is async. Wait for the same render that schedules the
    // backup before advancing its animation frames and fallback timer.
    await expect.poll(() => count(page, "load_do_now_candidates")).toBeGreaterThan(reads);
    await page.clock.runFor(2000);
    expect(await count(page, "run_daily_backup")).toBe(changed ? 2 : 1);
  }
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  await expect(page.locator(".recordsView")).toBeVisible();
  await expect.poll(() => count(page, "load_weekly_review")).toBe(1);
  expect(await count(page, "load_session_entries")).toBeGreaterThan(0);
});

test("daily backup errors appear after home is mounted and do not block it", async ({ page }) => {
  await installTauriMock(page, createPublicFixture(), "main", null, {
    dailyBackupFailure: "mock backup folder unavailable",
  });
  await page.goto("/");
  await expect(page.locator(".toast").filter({ hasText: "バックアップできません" })).toContainText(
    "mock backup folder unavailable",
  );
  await expect(page.locator(".doNowContent")).toBeVisible();
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  await expect(page.locator(".recordsView")).toBeVisible();
});

test("read-only mode does not schedule a daily backup", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, createPublicFixture(), "main", null, { saveBlocked: true });
  await page.goto("/");
  await expect(page.locator(".appShell--dashboard")).toBeVisible();
  await page.clock.runFor(2000);
  expect(await count(page, "run_daily_backup")).toBe(0);
});

test("a slow first candidate keeps the landscape in place without showing empty instructions", async ({
  page,
}) => {
  const now = new Date(FIXTURE_NOW).getTime();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await installTauriMock(page, createPublicFixture(), "main", null, { homeCandidateDelay: 1000 });
  await page.goto("/");
  const card = page.locator(".doNowBand");
  await expect(card.locator('[aria-busy="true"]')).toBeVisible();
  await expect(card.locator(".doNowEmpty")).toHaveCount(0);
  await expect.poll(() => count(page, "load_do_now_candidates")).toBe(1);
  await page.clock.runFor(1200);
  await expect(card.locator(".doNowContent--active")).toBeVisible();
  await expect(card.locator('[aria-busy="true"]')).toHaveCount(0);
});
