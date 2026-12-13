import { expect, test } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

test("outline targets duplicate headings, follows reading, and retreats before the tree", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const text = "本文です。\n\n".repeat(22);
  fixture.instructionDocuments = {
    "C:\\PublicDemo\\Instructions\\guide.md":
      "# 手引き\n\n## 準備\n\n" + text + "## 準備\n\n" + text,
  };
  await page.setViewportSize({ width: 1200, height: 720 });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction");
  await page.getByRole("button", { name: "Instructionsを展開する" }).click();
  await page.locator(".instructionTreeRow").filter({ hasText: "guide.md" }).click();
  const links = page.getByRole("navigation", { name: "ページ内目次" }).getByRole("button");
  await expect(links).toHaveCount(3);
  await links.last().click();
  await expect(page.locator(".instructionMarkdown h2").last()).toBeInViewport();
  await expect(links.last()).toHaveAttribute("aria-current", "location");
  await page.locator(".instructionDocument").evaluate((el) => (el.scrollTop = 0));
  await expect(links.first()).toHaveAttribute("aria-current", "location");
  await page.setViewportSize({ width: 850, height: 600 });
  await expect(links.first()).toBeHidden();
  await expect(page.locator(".instructionTreePanel")).toBeVisible();
  await page.setViewportSize({ width: 660, height: 560 });
  await expect(page.getByRole("button", { name: "手順書一覧を開く" })).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 720 });
  await expect(links.first()).toBeVisible();
  await page.locator(".instructionTreeRow").filter({ hasText: "notes.txt" }).click();
  await expect(page.locator(".instructionOutline")).toHaveCount(0);
});

test("brand and weekly return preserve the active timer", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await page.locator(".doNowStartPrimary").click();
  for (const button of [".brandHome", ".weeklyPlanningDone button"]) {
    await page.getByRole("button", { name: "記録ビューを開く" }).click();
    await page.getByRole("tab", { name: "今週を決める" }).click();
    await expect(page.locator(".weeklyChoiceCopy").first()).toContainText("資料を1ページ読む");
    await expect(page.locator(".weeklyPlanningDone button")).toHaveText("今やる一手へ");
    await page.locator(button).click();
    await expect(page.locator(".timerControls button").first()).toBeVisible();
    await expect(page.locator(".brandHome")).toHaveCount(0);
  }
});

test("empty records have one divider under the tabs and keep the notes divider", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.sessionEntries.entries = [];
  fixture.sessionSummary.recentSessions = [];
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  await page.getByRole("tab", { name: "すべての記録" }).click();
  await expect(page.getByText(/条件に一致する実行記録がありません/)).toBeVisible();
  await expect(page.locator(".recordsViewHeader")).toHaveCSS("border-bottom-width", "1px");
  await expect(page.locator(".recordsSection").first()).toHaveCSS("border-top-width", "0px");
  await expect(page.locator(".recordsOlderNotes")).toHaveCSS("border-top-width", "1px");
});
