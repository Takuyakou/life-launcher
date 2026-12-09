import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A6: 設定 keeps the draft being edited (SettingsHost). Typing in it must not re-render the
// dashboard (DashboardApp) or the dialog layer (DashboardModals); only the dialog does. The save
// button follows the change, Escape still asks before throwing it away, and 保存 saves it.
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

test("V170-A6 typing in 設定 re-renders only the dialog; Escape asks, 保存 saves", async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  const dayStart = settings.getByRole("spinbutton", { name: "日付切替時刻" });
  const before = await dayStart.inputValue();
  const next = before === "5" ? "6" : "5";
  await dayStart.fill("");
  await typeAndCount(page, dayStart, "SettingsHost", next);
  await expect(dayStart).toHaveValue(next);

  // Escape inside the number field is handled by the field itself, so leave the field first.
  await settings.getByRole("heading", { name: "設定", exact: true }).click();
  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "戻る" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(dayStart).toHaveValue(next);

  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(settings).toHaveCount(0);
  await expect(page.getByText("設定を保存しました")).toBeVisible();
  const saved = await page.evaluate(
    () =>
      (
        window as Window & {
          __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => { settings: { dayStartHour: number } } };
        }
      ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig().settings.dayStartHour,
  );
  expect(String(saved)).toBe(next);
});
