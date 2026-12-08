import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.6.7 (利用者 2026-12-08): the first-run guide. 5分で始める is the same button as 今やる一手's,
// あとで始める looks like a button, the three steps fit the smallest window, the import box keeps
// its sentence on one block with its two buttons in one row, and the hint ends 「迷ったら小さく。」.

async function openFirstRun(page: Page, size: { width: number; height: number }) {
  const fixture = createPublicFixture();
  fixture.config.projects = [];
  fixture.config.inbox = [];
  fixture.config.today.items = [];
  fixture.doNowCandidates = [];
  delete fixture.config.settings.firstRunDoneAt;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(size);
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const band = page.locator(".firstRunBand");
  await expect(band).toBeVisible();
  return band;
}

test("5分で始める is the Do Now start button and あとで始める is a neutral button beside it", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  const start = band.getByRole("button", { name: "5分で始める" });
  const later = band.getByRole("button", { name: "あとで始める" });

  await expect(start).toHaveClass(/\bdoNowStartPrimary\b/);
  await expect(start).toHaveAttribute("aria-label", "短時間タイマー5分で始める");
  await expect(start.locator(".timerStartDuration")).toHaveText("5分で始める");
  await expect(start.locator(".timerStartHoverGlyph")).toHaveCount(1);
  const startBox = (await start.boundingBox())!;
  expect(Math.round(startBox.width)).toBe(112);
  expect(Math.round(startBox.height)).toBe(38);
  await expect(start).toHaveCSS("border-top-color", "rgba(111, 207, 151, 0.45)");

  // Not ready yet: it cannot be pressed and says why.
  await expect(start).toBeDisabled();
  await expect(start).toHaveAttribute(
    "data-tooltip",
    "続けたいことと最初の一手を入れると始められます",
  );

  await expect(later).toHaveClass(/\bmainActionButton--neutral\b/);
  const laterBox = (await later.boundingBox())!;
  expect(Math.abs(laterBox.y + laterBox.height / 2 - (startBox.y + startBox.height / 2))).toBeLessThanOrEqual(1);
  expect(laterBox.x).toBeGreaterThan(startBox.x + startBox.width);
  await expect(later).not.toHaveCSS("border-top-style", "none");

  await band.locator("#first-run-project").fill("英語");
  await band.locator("#first-run-step").fill("英語の動画を1本見る");
  await expect(start).toBeEnabled();
  await expect(start).not.toHaveAttribute("data-tooltip", /.*/);
});

test("the hint for the first step ends 迷ったら小さく。", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  await expect(band.locator(".firstRunHint")).toHaveText(
    "「〜する」で終わる、今すぐ始められる大きさにします。迷ったら小さく。",
  );
});

test("in the smallest window the three steps, up to 5分で始める, fit without scrolling", async ({ page }) => {
  const size = { width: 860, height: 560 };
  const band = await openFirstRun(page, size);
  const scrollTop = await page.locator(".mainScrollContent").evaluate((node) => node.scrollTop);
  expect(scrollTop).toBe(0);
  for (const name of ["5分で始める", "あとで始める"]) {
    const box = (await band.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height, name).toBeLessThanOrEqual(size.height);
  }
});

test("the import box keeps its sentence on top and its two buttons in one row, copy first", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  const box = band.locator(".firstRunImport");
  const sentence = box.locator(".firstRunImportCopy span");
  const copy = box.getByRole("button", { name: "プロンプトをコピー" });
  const open = box.getByRole("button", { name: "まとめて取り込むを開く" });

  // The sentence is one line (it used to leave its last character alone on a second line).
  const fontSize = await sentence.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const sentenceBox = (await sentence.boundingBox())!;
  expect(sentenceBox.height).toBeLessThan(fontSize * 2);

  const copyBox = (await copy.boundingBox())!;
  const openBox = (await open.boundingBox())!;
  expect(copyBox.y).toBeGreaterThan(sentenceBox.y + sentenceBox.height);
  expect(Math.abs(copyBox.y - openBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(copyBox.height - openBox.height)).toBeLessThanOrEqual(1);
  expect(copyBox.x + copyBox.width).toBeLessThan(openBox.x);

  await open.click();
  await expect(page.getByRole("dialog", { name: "まとめて取り込む" })).toBeVisible();
});
