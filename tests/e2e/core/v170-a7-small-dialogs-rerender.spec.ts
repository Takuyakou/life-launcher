import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A7: the group name dialogs, the Picker's quick-add line and the wishlist add / edit dialogs
// keep what is typed. Typing in them must not re-render the dashboard (DashboardApp) or the dialog
// layer (DashboardModals); only the dialog does. Saving and the "discard?" check still work.
// Same probe as v165-pr27-rerender: installed before the app loads, counts only when present.

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: Record<string, number> };

const renderCounts = (page: Page) =>
  page.evaluate(() => ({ ...(window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ }));

/** Waits until every CSS animation / transition that has an end has finished. */
async function waitForAnimations(page: Page) {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => null)));
  });
}

async function openApp(page: Page, fixture = createFullTodayFixture()) {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

async function typeAndCount(page: Page, field: Locator, host: string, text: string) {
  await field.click();
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);

  const before = await renderCounts(page);
  await field.pressSequentially(text);
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const after = await renderCounts(page);

  expect(after[host] ?? 0).toBeGreaterThan(before[host] ?? 0);
  for (const name of ["DashboardApp", "DashboardModals"]) {
    expect(after[name] ?? 0, `${name} re-rendered while typing in ${host}`).toBe(before[name] ?? 0);
  }
}

test("V170-A7 typing a group name re-renders only the dialog, and 追加 adds it", async ({ page }) => {
  await openApp(page);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "グループを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "グループ追加" });
  const name = dialog.getByRole("textbox");
  await typeAndCount(page, name, "GroupNameHost", "A7 group");
  await name.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("A7 group を追加しました")).toBeVisible();
});

test("V170-A7 typing in the Picker's quick add re-renders only the Picker, and Enter adds it", async ({
  page,
}) => {
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await openApp(page, fixture);
  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  const quick = picker.locator(".todayPickerQuickAddInput");
  await typeAndCount(page, quick, "TodayPickerHost", "A7 quick wish");
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  // It joins the draft and the candidates at once.
  await expect(picker.locator(".todayPickerRow", { hasText: "A7 quick wish" }).first()).toBeVisible();

  // A typed, unsent line still counts as unsaved.
  await quick.fill("not sent");
  await picker.getByRole("button", { name: "今日やるものを選ぶを閉じる" }).click();
  await expect(page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" })).toBeVisible();
});

test("V170-A7 typing in やりたいことを追加 re-renders only the dialog, and 保存 saves it", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(".wishlistTab").click();
  await page.getByRole("button", { name: "やりたいことを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "やりたいことを追加" });
  const input = dialog.getByRole("textbox", { name: "やりたいこと" });
  await typeAndCount(page, input, "InboxAddHost", "A7 wish");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toHaveCount(0);
  const texts = await page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => { inbox: Array<{ text: string }> } };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig().inbox.map((item) => item.text),
  );
  expect(texts).toContain("A7 wish");
});

test("V170-A7 typing in やりたいこと編集 re-renders only the dialog; Escape asks", async ({
  page,
}) => {
  await openApp(page, createPublicFixture());
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  // Wait until SectionCollapse stops clipping the row. Scrolling a clipped
  // ancestor into view during the spring can right-click the group gap.
  await expect(page.locator(".inboxBand > div").last()).toHaveCSS("overflow", "visible");
  const row = page.locator('[data-inbox-id="sample-later"]');
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "やりたいこと編集" });
  const text = dialog.getByRole("textbox", { name: "やりたいこと" });
  await text.fill("");
  await typeAndCount(page, text, "InboxEditHost", "A7 edited wish");
  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "戻る" }).click();
  await expect(text).toHaveValue("A7 edited wish");
});
