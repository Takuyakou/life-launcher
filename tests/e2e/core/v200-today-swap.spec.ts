import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

type Controls = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    currentConfig: () => AppConfig;
    setSaveConfigFailure: (fail: boolean) => void;
  };
};

async function prepare(page: Page, allDone = false) {
  const fixture = createFullTodayFixture();
  fixture.config.today.items[2]!.done = true;
  fixture.config.today.items[0]!.done = allDone;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1366, height: 768 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const card = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
  const add = card.getByRole("button", { name: "今日へ" });
  const dialog = page.getByRole("dialog", { name: "今日の3件を入れ替える" });
  const read = () => page.evaluate(() =>
    (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig().today);
  return { add, dialog, read, card };
}

test("a full Today protects completed rows and reverses one swap with Ctrl+Z", async ({ page }) => {
  const { add, dialog, read } = await prepare(page);
  const before = await read();
  await add.click();
  await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  expect(await read()).toEqual(before);
  await add.click();
  const select = dialog.getByRole("button", { name: "入れ替える" });
  await expect(select).toHaveCount(1);
  await select.click();
  await expect(dialog).toHaveCount(0);
  const after = await read();
  expect(after.items[0]?.sourceKey).toBe("project:sample-stretch");
  expect(after.items.slice(1)).toEqual(before.items.slice(1));
  expect(after.selectionMutationTokens["project:sample-learning"]).toMatch(/^swap:/);
  expect(after.selectionMutationTokens["project:sample-learning"]).toBe(
    after.selectionMutationTokens["project:sample-stretch"]);
  await page.keyboard.press("Control+z");
  await expect.poll(read).toEqual(before);
});

test("a full completed batch only explains why it cannot be changed", async ({ page }) => {
  const { add, dialog, read } = await prepare(page, true);
  const before = await read();
  await add.click();
  await expect(page.locator(".toast").filter({ hasText: "入れ替えはできません" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await read()).toEqual(before);
});

test("failure leaves the exchange open and unchanged until retry", async ({ page }) => {
  const { add, dialog, read } = await prepare(page);
  const before = await read();
  const fail = (value: boolean) => page.evaluate((failed) =>
    (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(failed), value);
  await add.click();
  const choose = dialog.getByRole("button", { name: "入れ替える" });
  await fail(true);
  await choose.click();
  await expect(page.locator(".toast").filter({ hasText: "保存できません" })).toBeVisible();
  await expect(choose).toBeEnabled();
  expect(await read()).toEqual(before);
  await fail(false);
  await choose.click();
  await expect(dialog).toHaveCount(0);
  expect((await read()).items[0]?.sourceKey).toBe("project:sample-stretch");
});

test("dropping over a completed row opens the same choice and never replaces it directly", async ({ page }) => {
  const { card, dialog, read } = await prepare(page);
  await page.setViewportSize({ width: 1366, height: 960 });
  const before = await read();
  const from = await card.boundingBox();
  const target = await page.locator(".todayRow").nth(1).boundingBox();
  await page.mouse.move(from!.x + from!.width * 0.4, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(target!.x + 20, target!.y + 20, { steps: 14 });
  await expect(page.locator(".todayGrid--dropTarget")).toBeVisible();
  await page.mouse.up();
  await expect(dialog.locator(".swapRow")).toHaveCount(1);
  expect(await read()).toEqual(before);
  await dialog.locator(".swapRow").click();
  await expect(dialog).toHaveCount(0);
  expect((await read()).items.slice(1)).toEqual(before.items.slice(1));
});

test("a paused timer still protects the last unfinished row", async ({ page }) => {
  const { add, dialog, read } = await prepare(page);
  const before = await read();
  const row = page.locator(".todayRow").first();
  await row.locator(".todayStartButton--normal").click();
  await row.locator(".runningPauseButton").click();
  await add.click();
  await expect(page.locator(".toast").filter({ hasText: "入れ替えはできません" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await read()).toEqual(before);
});
