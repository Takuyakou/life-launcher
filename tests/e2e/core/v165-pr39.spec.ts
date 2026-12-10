import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 3.9: 「タスクを初期化」 (PR 3.8) left two things behind until the next launch.
// - A victory suggestion stayed (v1.8.0 F6: the suggestions are the achieved conditions in
//   config.victoryHistory, which the reset clears; yesterday's unachieved one is not offered).
// - The open settings kept this week's focus of the removed Projects, so closing them asked to
//   discard a change nobody made.

async function open(page: Page, fixture: VisualQaFixture) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, fixture, "main", null);
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
}

test("V165-PR3.9 タスクを初期化 also forgets the victory suggestions", async ({ page }) => {
  const fixture = createFullTodayFixture();
  fixture.config.settings.backupFolder = "C:\\PublicDemo\\Backups";
  fixture.config.today.victory = { text: "", done: false };
  fixture.config.victoryHistory = [{ text: "昨日の勝利条件", date: "2026-08-12" }];
  await open(page, fixture);

  const edit = page.getByRole("button", { name: "今日の勝利条件を編集" });
  const suggestions = page.locator(".victorySuggestions .suggestionChip");
  await edit.click();
  await expect(suggestions.first()).toHaveText("昨日の勝利条件");
  await page.keyboard.press("Escape");
  await expect(suggestions).toHaveCount(0);

  await page.getByRole("button", { name: "設定を開く" }).click();
  await page.getByRole("tab", { name: "メンテナンス" }).click();
  await page
    .getByRole("region", { name: "初期化" })
    .getByRole("button", { name: "タスクを初期化" })
    .click();
  const dialog = page.getByRole("dialog", { name: "タスクを初期化しますか？" });
  await dialog.getByRole("button", { name: "タスクを初期化", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast").last()).toContainText("タスクを初期化しました");
  await page.getByRole("dialog", { name: "設定" }).getByRole("button", { name: "キャンセル" }).click();
  // Nothing was changed in the settings, so they close without asking.
  await expect(page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "設定" })).toHaveCount(0);

  // Nothing is left to suggest: the achieved conditions went with the reset.
  await edit.click();
  await expect(page.getByRole("textbox", { name: "今日の勝利条件" })).toBeFocused();
  await expect(page.locator(".victorySuggestions")).toHaveCount(0);
});
