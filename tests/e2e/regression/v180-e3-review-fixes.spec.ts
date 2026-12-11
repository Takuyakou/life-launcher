import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// v1.8.0 E3: the screen-side fixes from the adversarial review (2026-12-11).

async function open(page: Page) {
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".topSearchButton")).toBeVisible();
}

const palette = (page: Page) => page.getByRole("dialog", { name: "検索" });
const input = (page: Page) => palette(page).getByRole("combobox");

test("E3 H-18 Enter with nothing found runs nothing (not the item found before)", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Control+f");
  await input(page).fill("サンプル");
  await expect(palette(page).getByRole("option").first()).toBeVisible();
  await input(page).fill("該当しない言葉zzzz");
  await expect(palette(page).getByRole("option")).toHaveCount(0);
  const clock = page.locator(".timerDock .timerClock");
  const before = await clock.textContent();
  await page.keyboard.press("Enter");
  await page.clock.runFor(500);
  // The palette stays and no timer started.
  await expect(palette(page)).toBeVisible();
  await expect(clock).toHaveText(before ?? "");
  await expect(page.locator(".timerDock").getByRole("button", { name: "一時停止" })).toHaveCount(0);
});

test("E3 M-8 Escape that ends a Japanese conversion does not close the settings", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "設定" }).first().click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
    );
  });
  await expect(dialog).toBeVisible();
});
