import { expect, test } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "./fixtures";
import { installTauriMock } from "./tauriMock";
import { waitForBundledFonts } from "./bundledFonts";

// V165 PR 2.5: the today activity list moved from the main screen band into the Records
// "ふりかえり" tab. These tests cover ① the main screen no longer shows it, ② it sits directly
// under the stats (open, without a disclosure) and reflects added and deleted sessions, and
// ③ the settings copy command still reads today's sessions.
for (const { width, height, size } of [
  { width: 860, height: 560, size: "standard" },
  { width: 1180, height: 760, size: "large" },
  { width: 1600, height: 1000, size: "xlarge" },
] as const) {
  test(`Today activity ${size} sits under the review stats and aligns durations`, async ({ page }) => {
    await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
    const fixture = createPublicFixture();
    fixture.config.settings.mainDisplaySize = size;
    const base = fixture.sessionEntries.entries[0];
    fixture.sessionEntries.entries = [5, 13, 120].map((minutes, index) => ({
      ...base,
      id: `activity-${size}-${index}`,
      rowKey: `activity-${size}-${index}`,
      minutes,
      startedAt: `${String(8 + index).padStart(2, "0")}:10`,
    }));
    await page.setViewportSize({ width, height });
    await installTauriMock(page, fixture, "main");
    await page.goto("/");
    await waitForBundledFonts(page);
    await expect(page.locator(".mainScrollContent")).toHaveAttribute("data-main-display-size", size);

    // ① The main screen has neither the old band nor the new heading.
    await expect(page.locator(".todayActivityBand")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "今日やったこと" })).toHaveCount(0);

    await page.getByRole("button", { name: "記録ビューを開く" }).click();
    const section = page.getByRole("region", { name: "今日やったこと" });
    await expect(section).toBeVisible();

    // ② Directly under .recordsStats and above 「プロジェクト別（今週）」; no disclosure to open.
    const placement = await page.evaluate(() => {
      const stats = document.querySelector(".recordsStats")!;
      const activity = document.querySelector(".todayActivitySection")!;
      const weekly = [...document.querySelectorAll(".recordsSection")]
        .filter((element) => !element.classList.contains("todayActivitySection"))
        .find((element) => element.textContent?.includes("プロジェクト別（今週）"))!;
      const follows = (first: Node, second: Node) =>
        Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        afterStats: follows(stats, activity),
        beforeWeekly: follows(activity, weekly),
      };
    });
    expect(placement).toEqual({ afterStats: true, beforeWeekly: true });
    await expect(section.locator(".disclosure")).toHaveCount(0);
    await expect(section.locator(".sectionHeading")).toContainText("3件");

    const durations = section.locator(".todayActivityRow > strong");
    await expect(durations).toHaveText(["5分", "13分", "120分"]);
    await expect(durations.first()).toHaveCSS("text-align", "right");
    await expect(durations.first()).toHaveCSS("font-variant-numeric", "tabular-nums");
    const rightEdges = await durations.evaluateAll((nodes) =>
      nodes.map((node) => Math.round(node.getBoundingClientRect().right)),
    );
    expect(new Set(rightEdges).size).toBe(1);
    await expect(section.locator(".todayActivityStartedAt")).toHaveText(["08:10", "09:10", "10:10"]);

    const badge = section.locator(".todayActivityAutoBadge");
    await expect(badge).toBeVisible();
    const badgeBox = (await badge.boundingBox())!;
    expect(Math.abs(badgeBox.height - 20)).toBeLessThanOrEqual(1);
    expect(await badge.evaluate((element) => getComputedStyle(element).fontSize)).toBe("11px");
    expect(await badge.evaluate((element) => getComputedStyle(element).fontWeight)).toBe("700");
  });
}

test("Today activity reflects an added and a deleted session", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  const fixture = createPublicFixture();
  const base = fixture.sessionEntries.entries[0];
  fixture.sessionEntries.entries = [5, 13].map((minutes, index) => ({
    ...base,
    id: `live-${index}`,
    rowKey: `live-${index}`,
    minutes,
    startedAt: `${String(8 + index).padStart(2, "0")}:10`,
  }));
  await page.setViewportSize({ width: 1180, height: 760 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const section = page.getByRole("region", { name: "今日やったこと" });
  await expect(section.locator(".todayActivityRow")).toHaveCount(2);

  // Added from the records screen: the save refreshes today's sessions, so the row appears at once.
  await page.getByRole("tab", { name: "すべての記録" }).click();
  await page.getByRole("button", { name: "実行記録を追加" }).click();
  const dialog = page.getByRole("dialog", { name: "実行記録を追加" });
  await dialog.getByRole("spinbutton").fill("7");
  await dialog.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.locator(".recordsCompactRow")).toHaveCount(3);
  await page.getByRole("tab", { name: "ふりかえり" }).click();
  await expect(section.locator(".todayActivityRow")).toHaveCount(3);
  await expect(section.locator(".sectionHeading")).toContainText("3件");

  // Deleted from 「すべての記録」: the same refresh removes it from today's list.
  await page.getByRole("tab", { name: "すべての記録" }).click();
  await page.locator(".recordsCompactRow").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除", exact: true }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.locator(".recordsCompactRow")).toHaveCount(2);
  await page.getByRole("tab", { name: "ふりかえり" }).click();
  await expect(section.locator(".todayActivityRow")).toHaveCount(2);
});

test("the settings copy still reads today's activity", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "メンテナンス" }).click();
  await settings.getByRole("button", { name: "今日の活動ログをコピー" }).click();
  await expect(page.locator(".toast").last()).toContainText("今日の活動ログをコピーしました");
  const calls = await page.evaluate(
    () =>
      (
        window as Window & {
          __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Array<{ command: string }> };
        }
      ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === "load_session_entries",
      ).length,
  );
  expect(calls).toBeGreaterThan(0);
});
