import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import { waitForAnimations } from "../support/helpers";

test.describe.configure({ mode: "serial" });

async function prepare(page: Page, fixture: VisualQaFixture, width = 1440) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => AppConfig };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

test("Phase 8.4 keeps legacy candidate exclusions inert and removes restore actions", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.inbox = [
    { id: "same-a", text: "同じ本文" },
    { id: "same-b", text: "同じ本文" },
  ];
  fixture.config.today.candidateExcludedSourceKeys = ["project:sample-learning", "wishlist:same-b"];
  await prepare(page, fixture);

  const nextStep = page.locator(".nextStepRow").first().locator(".nextStepActionRegion");
  await nextStep.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "次の一手を編集" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "今日を組み立てるに登録する" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await page.locator('[data-inbox-id="same-b"]').click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "今日の候補に戻す" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  await expect(picker).toContainText("資料を1ページ読む");
  await expect(picker.locator(".todayPickerRow", { hasText: "同じ本文" })).toHaveCount(2);
  expect((await currentConfig(page)).today.candidateExcludedSourceKeys).toEqual([
    "project:sample-learning",
    "wishlist:same-b",
  ]);
});

test("Phase 8.4 opening the Picker does not rewrite legacy exclusion state", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.candidateExcludedSourceKeys = ["wishlist:sample-later"];
  await prepare(page, fixture);
  await page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { setSaveConfigFailure: (value: boolean) => void };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(true),
  );

  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  await expect(picker).toContainText("あとで確認するサンプル");
  expect((await currentConfig(page)).today.candidateExcludedSourceKeys).toEqual([
    "wishlist:sample-later",
  ]);
  await expect(page.locator(".toast")).toHaveCount(0);
});
test("v1.3 Do Now switches candidates from the copy area and context menu", async ({ page }) => {
  const fixture = createPublicFixture();
  await prepare(page, fixture);
  const band = page.locator(".doNowContent");
  const actions = band.locator(".doNowActions");
  const alternate = band.locator(".doNowSecondaryActions").getByRole("button", {
    name: "他の一手",
    exact: true,
  });
  await expect(alternate).toBeVisible();
  await expect(actions.getByRole("button", { name: "他の一手", exact: true })).toHaveCount(0);
  const labels = await actions.getByRole("button").allTextContents();
  expect(labels[0]?.trim()).toBe("5分で始める");

  await alternate.click();
  await expect(band.locator(".doNowCopy > strong")).toHaveText("5分だけ体を動かす");
  await band.click({ button: "right" });
  await page.getByRole("menuitem", { name: "他の一手", exact: true }).click();
  await expect(band.locator(".doNowCopy > strong")).toHaveText("資料を1ページ読む");
});

test("v1.3 Do Now hides alternate actions when there is no other candidate", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.doNowCandidates = fixture.doNowCandidates.slice(0, 1);
  await prepare(page, fixture);
  const band = page.locator(".doNowContent");
  await expect(band.getByRole("button", { name: "他の一手", exact: true })).toHaveCount(0);
  await band.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "他の一手", exact: true })).toHaveCount(0);
  // This candidate belongs to an unfinished Today row. Only the source edit is locked.
  await expect(page.getByRole("menuitem", { name: "次の一手を編集" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  const project = page.getByRole("dialog", { name: "プロジェクトを編集" });
  await expect(project.getByRole("textbox", { name: "プロジェクト名" })).toHaveValue("サンプル学習");
  await page.keyboard.press("Escape");
  await expect(band).toBeFocused();
});

test("Do Now edits the displayed candidate and returns focus to the card", async ({ page }) => {
  await prepare(page, createPublicFixture());
  const band = page.locator(".doNowContent--active");
  await band.getByRole("button", { name: "他の一手" }).click();
  await band.locator(".doNowCopy > strong").click({ button: "right" });
  const items = page.getByRole("menuitem");
  await expect(items).toHaveText(["次の一手を編集F2", "プロジェクトを編集", "他の一手"]);
  await items.first().click();
  const editor = page.getByRole("dialog", { name: "次の一手を編集" });
  const field = editor.getByRole("textbox", { name: "行動", exact: true });
  await expect(field).toHaveValue("5分だけ体を動かす");
  await field.fill("肩をゆっくり回す");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(band.locator(".doNowCopy > strong")).toHaveText("肩をゆっくり回す");
  const saved = await currentConfig(page);
  expect(saved.projects[0].nextStep?.text).toBe("資料を1ページ読む");
  expect(saved.projects[1].nextStep?.text).toBe("肩をゆっくり回す");
  await expect(band).toBeFocused();
});

test("Do Now allows F2 on one candidate, with or without its menu", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.items = [];
  fixture.doNowCandidates = fixture.doNowCandidates.slice(0, 1);
  await prepare(page, fixture);
  const band = page.locator(".doNowContent--active");
  await band.focus();
  for (const viaMenu of [true, false]) {
    if (viaMenu) {
      await page.keyboard.press("Shift+F10");
      await expect(page.getByRole("menuitem")).toHaveCount(2);
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("menuitem", { name: "プロジェクトを編集" })).toBeFocused();
    }
    await page.keyboard.press("F2");
    const editor = page.getByRole("dialog", { name: "次の一手を編集" });
    await expect(editor.getByRole("textbox", { name: "行動", exact: true })).toHaveValue("資料を1ページ読む");
    await page.keyboard.press("Escape");
    await expect(band).toBeFocused();
  }
});

test("Do Now timer labels and glyphs remain separate on hover and keyboard focus", async ({ page }) => {
  await prepare(page, createPublicFixture());
  const short = page.locator(".doNowStartPrimary");
  const normal = page.locator(".doNowStartSecondary");
  await expect(short.locator(".timerStartDuration")).toHaveText("5分で始める");
  await expect(page.locator(".minuteAdjust")).toHaveText("25分");
  // Settle the card's own hover motion before measuring its child button.
  await page.locator(".doNowKicker").hover();
  await expect.poll(() => page.locator(".doNowContent").evaluate((node) =>
    node.getAnimations().some((animation) => animation.playState === "running"),
  )).toBe(false);
  const before = await short.boundingBox();
  await short.hover();
  await expect(short.locator(".timerStartDuration")).toHaveCSS("opacity", "1");
  await expect(short.locator("svg")).toHaveCSS("opacity", "1");
  await expect.poll(async () => (await short.boundingBox())!.y).toBeLessThan(before!.y - 0.5);
  // V151-S8: measure the lifted button only after its hover transition has finished.
  await waitForAnimations(short);
  const after = (await short.boundingBox())!;
  expect(after.x).toBe(before!.x);
  expect(after.width).toBe(before!.width);
  expect(after.height).toBe(before!.height);
  expect(before!.y - after.y).toBeGreaterThanOrEqual(0.5);
  const glyph = (await short.locator("svg").boundingBox())!;
  const label = (await short.locator(".timerStartDuration").boundingBox())!;
  // P10-14e: the hover arrow sits before the label ("▶ 5分で始める").
  expect(glyph.x).toBeGreaterThanOrEqual(label.x);
  expect(glyph.x + glyph.width).toBeLessThan(label.x + label.width);
  await page.mouse.move(0, 0);
  await normal.focus();
  await expect(page.locator(".minuteAdjust")).toHaveCSS("opacity", "1");
  await expect(normal.locator("svg")).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(page.locator(".doNowBand").getByRole("button", { name: "一時停止" })).toBeVisible();
});
