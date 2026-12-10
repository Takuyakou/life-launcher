import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.6.6 (利用者 2026-12-07 22:57): up to 10 instruction folders (was 5); v1.7.0 X4 (利用者
// 2026-12-10): up to 50. The 手順書 page of the settings scrolls when the list is longer than the dialog.

function folders(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `C:\\PublicDemo\\Instructions${String(index + 1).padStart(2, "0")}`,
  );
}

async function openInstructionSettings(page: Page, count: number, size: { width: number; height: number }) {
  const fixture = createPublicFixture();
  fixture.config.settings.instructionFolders = folders(count);
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(size);
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "手順書" }).click();
  return settings;
}

test("fifty folders are listed, the add button stops at fifty, and the page scrolls to reach it", async ({ page }) => {
  const size = { width: 860, height: 560 };
  const settings = await openInstructionSettings(page, 50, size);
  const section = settings.locator(".settingsSection:not(.settingsSection--hidden)");
  await expect(section.getByText("手順書フォルダ（最大50件）")).toBeVisible();
  await expect(section.locator(".instructionFolderSettingsRow")).toHaveCount(50);
  const add = section.getByRole("button", { name: "＋ フォルダを追加" });
  await expect(add).toBeDisabled();
  // A button that cannot be pressed says why (§4.5).
  await expect(add).toHaveAttribute("data-tooltip", "手順書フォルダは最大50件です");

  // The dialog stays inside the window; the list scrolls inside the page instead.
  const dialogBox = (await settings.boundingBox())!;
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(size.height);
  const scroll = await section.evaluate((node) => ({
    scrollHeight: node.scrollHeight,
    clientHeight: node.clientHeight,
    overflowY: getComputedStyle(node).overflowY,
  }));
  expect(scroll.overflowY).toBe("auto");
  expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);

  await section.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
  const sectionBox = (await section.boundingBox())!;
  const addBox = (await add.boundingBox())!;
  expect(addBox.y).toBeGreaterThanOrEqual(sectionBox.y);
  expect(addBox.y + addBox.height).toBeLessThanOrEqual(sectionBox.y + sectionBox.height);
  await expect(section.locator(".instructionFolderSettingsRow").last()).toContainText(
    "Instructions50",
  );
});

test("forty-nine folders still allow one more", async ({ page }) => {
  const settings = await openInstructionSettings(page, 49, { width: 1280, height: 800 });
  const section = settings.locator(".settingsSection:not(.settingsSection--hidden)");
  await expect(section.locator(".instructionFolderSettingsRow")).toHaveCount(49);
  await expect(section.getByRole("button", { name: "＋ フォルダを追加" })).toBeEnabled();
  await expect(section.getByRole("button", { name: "＋ フォルダを追加" })).not.toHaveAttribute(
    "data-tooltip",
    /.*/,
  );
});
