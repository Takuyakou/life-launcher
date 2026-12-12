import { test, expect, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

async function open(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await page.setViewportSize({ width: 1366, height: 768 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await expect(page.locator(".sceneChip")).toBeVisible();
}
test("all scenery/time combinations, restoration, independent timer and dimming", async ({
  page,
}) => {
  await open(page);
  const button = page.locator(".sceneChip");
  await button.click();
  const art = page.locator(".launchDeck .landscape");
  for (let scene = 0; scene < 4; scene++) {
    await page.locator(".sceneChoices button").nth(scene).click();
    for (let time = 0; time < 7; time++) {
      await page.locator(".timeChoices button").nth(time).click();
      if (process.env.SCENERY_SHOTS) {
        await page.keyboard.press("Escape");
        await page.locator(".launchDeck").screenshot({
          path: `${process.env.SCENERY_SHOTS}/${time}-${scene}.png`,
          animations: "disabled",
        });
        await button.click();
      }
      if (scene === 3) await expect(art).toHaveCount(0);
      else {
        await expect(art).toHaveAttribute("data-sky", String(time));
        await expect(art).toHaveAttribute("data-scene", String(scene));
      }
    }
  }
  await page.locator(".sceneChoices button").first().click();
  await page.getByRole("button", { name: "夕方", exact: true }).click();
  await page.locator(".motionSwitch").click();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.reload();
  await expect(button).toContainText("夕方");
  await expect(art).toHaveAttribute("data-moving", "false");
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".appShell")).toHaveAttribute("data-focusing", "true");
  await expect(page.locator(".sidebar")).toHaveCSS("opacity", "0.64");
  await page.locator(".sidebar").hover();
  await expect(page.locator(".sidebar")).toHaveCSS("opacity", "1");
  await page.locator(".timerControls button").first().click();
  await expect(page.locator(".appShell")).toHaveAttribute("data-focusing", "false");
  await page.getByRole("button", { name: "タイマーを大きく表示" }).click();
  await expect(page.locator(".expandedTimer .landscape")).toHaveAttribute("data-sky", "4");
});
test("automatic daylight changes without a timer, switching off focus survives reopening", async ({
  page,
}) => {
  await open(page);
  await page.locator(".focusSwitch").click();
  await page.reload();
  await expect(page.locator(".focusSwitch")).toHaveAttribute("aria-checked", "false");
  await page.clock.fastForward(5 * 3600 * 1000);
  await expect(page.locator(".sceneChip")).toContainText("午後");
  await page.setViewportSize({ width: 860, height: 560 });
  await page.locator(".sceneChip").click();
  await expect(page.locator(".motionSwitch")).toBeInViewport();
});
