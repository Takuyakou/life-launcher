import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "./fixtures";
import { installTauriMock } from "./tauriMock";
import { findShortcutConflicts } from "../../src/shortcutConflicts";
import { waitForBundledFonts } from "./bundledFonts";
import { waitForStableRects } from "./helpers";

async function prepare(page: Page, fixture = createPublicFixture()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".sidebar")).toBeVisible();
}

async function currentConfig(page: Page) {
  return page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => VisualQaFixture["config"] };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

test("Builder preserves each source and user label across mode round-trips", async ({ page }) => {
  await prepare(page);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ボタンを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "Button Builder" });
  const before = await currentConfig(page);
  await dialog.getByRole("button", { name: "追加", exact: true }).click();
  await expect(dialog).toBeVisible();
  expect(await currentConfig(page)).toEqual(before);
  await dialog.getByRole("textbox", { name: "ファイル", exact: true }).fill("X:\\notes\\a.txt");
  await dialog.getByRole("textbox", { name: "ラベル" }).fill("自分で決めた名前");
  await dialog.getByRole("combobox", { name: "既存のグループ" }).selectOption("資料");
  await dialog.getByRole("checkbox", { name: /左サイドバーに表示/ }).uncheck();
  await dialog.getByRole("button", { name: "フォルダ" }).click();
  await dialog.getByRole("textbox", { name: "フォルダ", exact: true }).fill("X:\\notes\\folder");
  await dialog.getByRole("button", { name: "URL" }).click();
  await dialog.getByRole("textbox", { name: "URL", exact: true }).fill("https://example.com/help");
  await dialog.getByRole("button", { name: "ファイル" }).click();
  await expect(dialog.getByRole("textbox", { name: "ファイル", exact: true })).toHaveValue("X:\\notes\\a.txt");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("自分で決めた名前");
  await dialog.getByRole("textbox", { name: "ファイル", exact: true }).fill("X:\\notes\\b.txt");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("自分で決めた名前");
  await dialog.getByRole("button", { name: "フォルダ" }).click();
  await expect(dialog.getByRole("textbox", { name: "フォルダ", exact: true })).toHaveValue("X:\\notes\\folder");
  await dialog.getByRole("button", { name: "URL" }).click();
  await expect(dialog.getByRole("textbox", { name: "URL", exact: true })).toHaveValue("https://example.com/help");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("example.com");
  await expect(dialog.getByRole("combobox", { name: "既存のグループ" })).toHaveValue("資料");
  await expect(dialog.getByRole("checkbox", { name: /左サイドバーに表示/ })).not.toBeChecked();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await currentConfig(page)).toEqual(before);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ボタンを追加" }).click();
  await expect(page.getByRole("dialog", { name: "Button Builder" }).getByRole("textbox", { name: "ファイル", exact: true })).toHaveValue("");
  expect((await currentConfig(page)).buttons.some((button) => button.label === "自分で決めた名前")).toBe(false);
});

test("Wishlist self-drop does not duplicate or save, including after repeated drops", async ({ page }) => {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  fixture.config.today.items = fixture.config.today.items.map((item) => ({ ...item, done: true }));
  fixture.config.inbox = [{ id: "same-wish", text: "同じ一手", projectId: project.id, buttonIds: [] }];
  project.nextStep = { ...project.nextStep!, text: "同じ一手", sourceWishlistId: "same-wish" };
  await prepare(page, fixture);
  const disclosure = page.locator(".inboxBand .disclosure");
  if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
  await expect(page.locator(".inboxBody")).toBeVisible();
  await expect(page.locator(".inboxBody")).toHaveCSS("overflow", "visible");
  const source = page.locator('[data-inbox-id="same-wish"]');
  const target = page.locator(`.nextStepCard[data-project-id="${project.id}"]`);
  const saveCount = () => page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Array<{ command: string }> } })
      .__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter((call) => call.command === "save_config").length,
  );
  const before = await currentConfig(page);
  const savesBefore = await saveCount();
  for (let index = 0; index < 2; index += 1) {
    await source.scrollIntoViewIfNeeded();
    const from = (await source.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 32, from.y + from.height / 2, { steps: 2 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByText("すでに次の一手に設定されています").last()).toBeVisible();
  }
  expect(await currentConfig(page)).toEqual(before);
  expect(await saveCount()).toBe(savesBefore);
  await page.reload();
  expect((await currentConfig(page)).inbox.filter((item) => item.id === "same-wish")).toHaveLength(1);
});

test("Wishlist replacement uses identity, not display text", async ({ page }) => {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  fixture.config.today.items = fixture.config.today.items.map((item) => ({ ...item, done: true }));
  fixture.config.inbox = [
    { id: "old-wish", text: "同じ表示名", projectId: project.id, buttonIds: [] },
    { id: "new-wish", text: "同じ表示名", projectId: project.id, buttonIds: [] },
  ];
  project.nextStep = { ...project.nextStep!, text: "同じ表示名", sourceWishlistId: "old-wish" };
  await prepare(page, fixture);
  const disclosure = page.locator(".inboxBand .disclosure");
  if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
  await expect(page.locator(".inboxBody")).toBeVisible();
  await expect(page.locator(".inboxBody")).toHaveCSS("overflow", "visible");
  const source = page.locator('[data-inbox-id="new-wish"]');
  // V151-S8 (S1 rule 4): scroll only after the opened section has settled, then read both rects in
  // one evaluate once the scroll has settled too.
  const sourceSelector = '[data-inbox-id="new-wish"]';
  const targetSelector = `.nextStepCard[data-project-id="${project.id}"]`;
  await waitForStableRects(page, [sourceSelector, targetSelector]);
  await source.scrollIntoViewIfNeeded();
  const rects = await waitForStableRects(page, [sourceSelector, targetSelector]);
  const from = rects[sourceSelector];
  const to = rects[targetSelector];
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 32, from.y + from.height / 2, { steps: 2 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await currentConfig(page)).projects[0].nextStep?.sourceWishlistId).toBe("new-wish");
  expect((await currentConfig(page)).inbox.map((item) => item.id)).toEqual(["old-wish", "new-wish"]);
});

test("Today total, execution list and selection roll over together at local midnight", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.settings.dayStartHour = 0;
  // V151-S8: hold the page clock at 23:59:59 while the page loads; only runFor below crosses midnight.
  await page.clock.install({ time: new Date("2026-08-13T23:59:50+09:00").getTime() });
  await page.clock.pauseAt(new Date("2026-08-13T23:59:59+09:00").getTime());
  await installTauriMock(page, fixture, "main", null, { rolloverOnLoadConfig: true });
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".timerTodaySummary")).toHaveCount(0);
  // V165 PR 2.5: today's sessions are shown in the Records "ふりかえり" tab, not on the main screen.
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const activity = page.getByRole("region", { name: "今日やったこと" });
  await expect(activity.locator(".todayActivityRow")).toHaveCount(1);
  await page.clock.runFor(2_000);
  // The Records view names itself in the top title, so the rollover is read from the saved config.
  await expect(page.locator(".topTitle")).toContainText("記録");
  await expect.poll(async () => (await currentConfig(page)).today.date).toBe("2026-08-14");
  await expect(activity.locator(".todayActivityRow")).toHaveCount(0);
  await expect(activity).toContainText("今日はまだ実行記録がありません");
  const saved = await currentConfig(page);
  expect(saved.today.date).toBe("2026-08-14");
  expect(saved.today.items).toHaveLength(0);
  expect(fixture.sessionEntries.entries.some((entry) => entry.date === "2026-08-13")).toBe(true);
});

test("Today refreshes on focus after a suspended configured-day boundary", async ({ page }) => {
  const fixture = createPublicFixture();
  await page.clock.install({ time: new Date("2026-08-14T03:59:59+09:00").getTime() });
  await installTauriMock(page, fixture, "main", null, { rolloverOnLoadConfig: true });
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".timerTodaySummary")).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-08-14T04:15:00+09:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".topTitle")).toContainText("8月14日");
  expect((await currentConfig(page)).today.date).toBe("2026-08-14");
});

test("shortcut conflict names every action and clears when the duplicate is removed", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.settings.focusHotkey = "Ctrl+K";
  fixture.config.settings.miniHotkey = "Ctrl+K";
  await prepare(page, fixture);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const dialog = page.getByRole("dialog", { name: "設定" });
  await dialog.getByRole("tab", { name: "ショートカット" }).click();
  await expect(dialog.getByRole("alert")).toContainText("メイン呼び出し");
  await expect(dialog.getByRole("alert")).toContainText("辞書");
  await expect(dialog.getByRole("alert")).toContainText("ミニタイマー切替");
  await expect(dialog.locator(".shortcutCaptureField--conflict")).toHaveCount(3);
  // V165 PR 2.6: with nothing changed 保存 is disabled, so make one change on another tab first;
  // the conflict must still block the save and keep the dialog open.
  await dialog.getByRole("tab", { name: "基本" }).click();
  await dialog.getByRole("checkbox", { name: "常に手前" }).click();
  await dialog.getByRole("tab", { name: "ショートカット" }).click();
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "ショートカット" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await dialog.getByRole("button", { name: "ミニタイマー切替のショートカットを解除" }).click();
  await expect(dialog.locator(".shortcutCaptureField--conflict")).toHaveCount(2);
  await dialog.getByRole("button", { name: "メイン呼び出しのショートカットを解除" }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("shortcut matching ignores modifier order and alias spelling", () => {
  const conflicts = findShortcutConflicts([
    { field: "main", label: "メイン呼び出し", value: "Ctrl+Alt+K" },
    { field: "dictionary", label: "辞書", value: "Alt+Ctrl+K" },
    { field: "mini", label: "ミニタイマー切替", value: "Ctrl+K" },
    { field: "instructions", label: "手順書", value: "Command+Shift+J" },
  ]);
  expect(conflicts).toHaveLength(1);
  expect(conflicts[0].bindings.map((binding) => binding.field)).toEqual(["main", "dictionary"]);
});

test("mouse-free arrows traverse Sidebar, Dictionary, Main, toolbar, Settings and menu", async ({ page }) => {
  await prepare(page);
  await page.keyboard.press("ArrowDown");
  const dictionaryButton = page.getByRole("button", { name: /辞書を開く/ });
  await expect(dictionaryButton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Array<{ command: string }> } })
      .__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some((call) => call.command === "plugin:webview|create_webview_window"),
  )).toBe(true);
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await expect(page.locator(".dictionaryWindowShell")).toBeVisible();
  // The window restores focus in a rAF after its data arrives; let that settle before the
  // manual traversal, otherwise the restore can steal focus from the title actions.
  await page.clock.runFor(32);
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(document.activeElement?.closest(".dictionaryWindowShell"))),
    )
    .toBe(true);
  await page.clock.runFor(32);
  const titleAction = page.locator(".dictionaryWindowTitleActions button").first();
  const lock = page.locator(".dictionaryWindowLock");
  const firstPageTab = page.locator(".dictionaryPageTabs [role=tab]").first();
  await expect(titleAction).toBeVisible();
  await expect(lock).toBeVisible();
  await expect(firstPageTab).toBeVisible();
  await titleAction.focus();
  await page.keyboard.press("ArrowRight");
  await expect(lock).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(firstPageTab).toBeFocused();
  await page.locator(".dictionarySearchInput").focus();
  await page.keyboard.type("サンプル");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".dictionarySearchInput")).toHaveAttribute("aria-activedescendant", /dictionary-search-result-/);
  await page.keyboard.press("Escape");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("ArrowDown");
  await expect(dictionaryButton).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".quickGroupHeader").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".mainScrollArea")))).toBe(true);
  await page.keyboard.press("ArrowUp");
  // P10-03: the search field is the first stop in the top bar now.
  await expect(page.locator(".topSearchButton")).toBeFocused();
  const settingsButton = page.getByRole("button", { name: "設定を開く" });
  for (let index = 0; index < 10; index += 1) {
    if (await settingsButton.evaluate((element) => document.activeElement === element)) break;
    await page.keyboard.press("ArrowRight");
  }
  await expect(settingsButton).toBeFocused();
  await page.keyboard.press("Enter");
  const settings = page.getByRole("dialog", { name: "設定" });
  await expect(settings).toBeVisible();
  await expect.poll(() =>
    page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
  ).toBe(true);
  await page.keyboard.press("ArrowDown");
  await expect(settings.getByRole("tab", { name: "基本" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(settings.getByRole("tab", { name: "ショートカット" })).toBeFocused();
  await expect(settings.getByRole("tab", { name: "ショートカット" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".settingsSection:not(.settingsSection--hidden)")))).toBe(true);
  await settings.getByRole("button", { name: "キャンセル" }).focus();
  await page.keyboard.press("Enter");
  await expect(settings).toHaveCount(0);
  await dictionaryButton.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem")).toHaveText(["グループを追加", "ボタンを追加"]);
  await expect(page.getByRole("menuitem", { name: "グループを追加" })).toBeFocused();
  // Let the menu's passive focus effect and open frame settle before the second arrow.
  await page.clock.runFor(32);
  await expect(page.getByRole("menuitem", { name: "グループを追加" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "ボタンを追加" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.clock.runFor(32);
  await expect(dictionaryButton).toBeFocused();
});

test("Settings number input keeps native arrow behavior", async ({ page }) => {
  await prepare(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const input = page.getByRole("spinbutton", { name: "日付切替時刻" });
  await input.fill("4");
  await input.focus();
  await page.keyboard.press("ArrowUp");
  await expect(input).toHaveValue("5");
  await expect(input).toBeFocused();
});
