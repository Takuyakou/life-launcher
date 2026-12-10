import { expect, test } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V170 X3 (owner 2026-12-10): in 設定, a click on an empty spot put the focus on the dialog itself,
// and the next arrow key went to the close × (↓) or nowhere (↑). It now goes back to the field
// that had the focus.

test("V170-X3 an arrow key after a click on an empty spot of 設定 goes back to the last field", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 860 });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const dialog = page.getByRole("dialog", { name: "設定" });
  await dialog.getByRole("tab", { name: "基本" }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const field = page.locator(":focus");
  await expect(field).toHaveAttribute("type", "number");
  const before = await field.evaluate((element) => element.closest("label")?.textContent ?? "");

  await dialog.locator("h3").filter({ hasText: "基本" }).click();
  await expect(dialog).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const after = page.locator(":focus");
  await expect(after).toHaveAttribute("type", "number");
  expect(await after.evaluate((element) => element.closest("label")?.textContent ?? "")).toBe(
    before,
  );

  await dialog.locator("h3").filter({ hasText: "基本" }).click();
  await expect(dialog).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "設定を閉じる" })).not.toBeFocused();
  await expect(dialog).not.toBeFocused();
});
