import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 S0-2: render counts after four fixed operations, for `npm run render:report` and
// `npm run render:compare`. Tagged @manual @render, so it never runs in CORE / FULL / visual.
//
// Same set-up as tests/e2e/core/v165-pr27-rerender.spec.ts: the probe object is installed before
// the app loads, so every component that calls probeRender() counts its renders. Just before an
// operation, every count is set back to 0 (the keys stay, so a component with a probe that did not
// render reports 0, and a component without a probe is simply absent). This spec only counts; it
// has no pass / fail on the numbers, but an operation that cannot be done fails the test.
//
// V170 S0-4: every operation runs on a paused clock (settled -> pause -> counts to 0 -> operate ->
// run a fixed time -> read), so waits that use real time (saving and so on) cannot add a render on
// one run and not on another. CSS animations and transitions run on real time, not on the fake
// clock (a focus colour transition ending a moment later added one DashboardApp render on some
// runs), so every finite one is waited out before the clock stops and before the counts are read.

const REPORT_DIR = resolve(process.env.RENDER_REPORT_DIR ?? ".tmp/render-report/current");
mkdirSync(REPORT_DIR, { recursive: true });

const TYPED = "あいうえおかきくけこ";
const TYPED_DIGITS = "1234567890";

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: Record<string, number> };

async function prepare(page: Page, fixture: VisualQaFixture = createFullTodayFixture()) {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1366, height: 768 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

/** Waits until every CSS animation / transition that has an end has finished. */
async function waitForAnimations(page: Page) {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => null)));
  });
}

/** Stops the fake clock one second ahead of now; only runFor moves it after this. */
async function pauseClock(page: Page) {
  await waitForAnimations(page);
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);
}

async function resetCounts(page: Page) {
  await page.evaluate(() => {
    const counters = (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ ?? {};
    for (const name of Object.keys(counters)) counters[name] = 0;
  });
}

async function readCounts(page: Page): Promise<Record<string, number>> {
  await waitForAnimations(page);
  const counts = await page.evaluate(() => ({
    ...(window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__,
  }));
  return Object.fromEntries(
    Object.keys(counts)
      .sort()
      .map((name) => [name, counts[name] ?? 0]),
  );
}

function write(operation: string, counts: Record<string, number>) {
  writeFileSync(
    resolve(REPORT_DIR, `${operation}.json`),
    `${JSON.stringify({ operation, counts }, null, 2)}\n`,
    "utf8",
  );
}

test("@manual @render next-step-typing", async ({ page }) => {
  await prepare(page);
  // The first rows are in Today 3 and cannot be edited; take the first row whose edit is enabled.
  const rows = page.locator(".nextStepRow");
  const editItem = page.getByRole("menuitem", { name: "次の一手を編集", exact: true });
  let opened = false;
  for (let index = 0; index < (await rows.count()) && !opened; index += 1) {
    await rows.nth(index).click({ button: "right" });
    await expect(editItem).toBeVisible();
    if (await editItem.isEnabled()) {
      await editItem.click();
      opened = true;
    } else {
      await page.keyboard.press("Escape");
      await expect(editItem).toHaveCount(0);
    }
  }
  expect(opened, "no Next Step row could be edited").toBe(true);
  const editor = page.getByRole("dialog", { name: "次の一手を編集" });
  await expect(editor).toBeVisible();
  const input = editor.locator('input[aria-label="行動"]');
  await input.click();
  await input.press("End");
  await pauseClock(page);
  await resetCounts(page);
  await input.pressSequentially(TYPED);
  await expect(input).toHaveValue(new RegExp(`${TYPED}$`));
  await page.clock.runFor(1_000);
  write("next-step-typing", await readCounts(page));
});

test("@manual @render settings-typing", async ({ page }) => {
  await prepare(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await expect(settings).toBeVisible();
  // The settings have no free-text field, so this types ten keys into the first field of the first
  // tab (a number field).
  const input = settings
    .locator(".settingsSection:not(.settingsSection--hidden)")
    .first()
    .locator('input[type="text"], textarea, input[type="number"]')
    .first();
  await expect(input).toBeVisible();
  await input.click();
  await input.press("End");
  await pauseClock(page);
  await resetCounts(page);
  await input.pressSequentially(TYPED_DIGITS);
  await expect(input).toHaveValue(new RegExp(`${TYPED_DIGITS}$`));
  await page.clock.runFor(1_000);
  write("settings-typing", await readCounts(page));
});

test("@manual @render today-picker-open-close", async ({ page }) => {
  // With all three Today slots taken the picker has no entry, so this one starts with two.
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await prepare(page, fixture);
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await page.clock.runFor(1_000);
  await expect(picker).toHaveCount(0);
  write("today-picker-open-close", await readCounts(page));
});

test("@manual @render timer-10s", async ({ page }) => {
  await prepare(page);
  // Same start as v165-pr27-rerender: start from Do Now and let the start toast (4 seconds plus
  // its exit) go away before measuring.
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerDock .timerClock")).toHaveText(/^\d{2}:\d{2}$/);
  await page.clock.runFor(5_000);
  await expect(page.locator(".toast")).toHaveCount(0);
  await pauseClock(page);
  await resetCounts(page);
  await page.clock.runFor(10_000);
  write("timer-10s", await readCounts(page));
});

// V170 A1: ten keys typed into the search window (Ctrl+F). Before A1 every key re-rendered App.
test("@manual @render search-typing", async ({ page }) => {
  await prepare(page);
  await page.keyboard.press("Control+f");
  const input = page.getByRole("dialog", { name: "検索" }).getByRole("combobox");
  await expect(input).toBeFocused();
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await input.pressSequentially(TYPED_DIGITS);
  await expect(input).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("search-typing", await readCounts(page));
});

// V170 A2: ten keys typed into 実行内容 of 実行記録を追加 (記録ビュー・すべての記録). Before A2 every key re-rendered App.
test("@manual @render session-add-typing", async ({ page }) => {
  await prepare(page);
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const records = page.locator(".recordsView");
  await records.getByRole("tab", { name: "すべての記録" }).click();
  await records.getByRole("button", { name: "実行記録を追加" }).click();
  const dialog = page.getByRole("dialog", { name: "実行記録を追加" });
  const note = dialog.getByRole("textbox", { name: "実行内容" });
  await note.click();
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await note.pressSequentially(TYPED_DIGITS);
  await expect(note).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("session-add-typing", await readCounts(page));
});

// V170 A3: ten keys typed into the source field of the Button Builder (右クリック → ボタンを追加).
test("@manual @render builder-typing", async ({ page }) => {
  await prepare(page);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ボタンを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "Button Builder" });
  const source = dialog.getByRole("textbox", { name: "ファイル", exact: true });
  await source.click();
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await source.pressSequentially(TYPED_DIGITS);
  await expect(source).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("builder-typing", await readCounts(page));
});

// V170 A4: ten keys typed into the label of ボタン編集 (右クリック → 編集 on a sidebar button).
test("@manual @render button-edit-typing", async ({ page }) => {
  await prepare(page);
  await page.locator(".quickButton").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  const label = dialog.getByRole("textbox", { name: "ラベル" });
  await label.fill("");
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await label.pressSequentially(TYPED_DIGITS);
  await expect(label).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("button-edit-typing", await readCounts(page));
});

// V170 A5: ten keys typed into the name of プロジェクトを編集 (右クリック on the first project card).
test("@manual @render project-edit-typing", async ({ page }) => {
  await prepare(page);
  await page.locator(".nextStepCard[data-project-id]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを編集" });
  const name = dialog.getByRole("textbox", { name: "プロジェクト名" });
  await name.fill("");
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await name.pressSequentially(TYPED_DIGITS);
  await expect(name).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("project-edit-typing", await readCounts(page));
});

// V170 A7: ten keys typed into やりたいことを追加.
test("@manual @render wishlist-add-typing", async ({ page }) => {
  await prepare(page);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await page.getByRole("button", { name: "やりたいことを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "やりたいことを追加" });
  const input = dialog.getByRole("textbox", { name: "やりたいこと" });
  await expect(input).toBeFocused();
  await page.clock.runFor(1_000);
  await pauseClock(page);
  await resetCounts(page);
  await input.pressSequentially(TYPED_DIGITS);
  await expect(input).toHaveValue(TYPED_DIGITS);
  await page.clock.runFor(1_000);
  write("wishlist-add-typing", await readCounts(page));
});
