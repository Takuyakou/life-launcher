import { expect, test, type Page } from "@playwright/test";
import type { AppConfig, LauncherButton } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 D1: the dictionary, as the owner asked (2026-12-10 22:09).
// 4 No line after an item is moved to another page.
// 5 「ページを複製」 copies a page with its items, named with (1).
// 6 The add button stays in view however many pages; 「ページを追加」 on a tab adds right after it.
// 7 A name that does not fit is cut at the edge (no "…").
// 8 No 「ここにドロップして辞書へ登録」 while dragging a file over the window.
// 9 The add-page dialog chooses the tab's color.
// 10 The lock is off by default (the dictionary and the instruction viewer).
// 11 A click into the search box shows the caret only; the yellow frame is for the arrows.

type QaControl = {
  emit: (event: string, payload?: unknown) => void;
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  currentConfig: () => AppConfig;
};

const savedConfig = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

async function openDictionary(page: Page, fixture: VisualQaFixture = createPublicFixture()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, "dictionary");
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await expect(page.locator(".dictionaryTile").first()).toBeVisible();
}

const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name: new RegExp(`^${name}\\s*\\d*$`) });
test("v1.8.0 D1 the add button stays in view with many pages, outside the tab list", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.overlayPages = Array.from({ length: 14 }, (_, index) => ({
    id: `many-${index + 1}`,
    name: `とても長いページの名前 ${index + 1}`,
  }));
  await openDictionary(page, fixture);
  const tabs = page.getByRole("tablist", { name: "辞書ページ" });
  const overflow = await tabs.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(overflow).toBe(true);
  const add = page.getByRole("button", { name: "辞書ページを追加" });
  await expect(add).toBeInViewport();
  await expect(tabs.getByRole("button", { name: "辞書ページを追加" })).toHaveCount(0);
  const addBox = await add.boundingBox();
  const tabsBox = await tabs.boundingBox();
  expect(addBox && tabsBox && addBox.x >= tabsBox.x + tabsBox.width - 8).toBe(true);
  await add.click();
  await expect(page.getByRole("dialog", { name: "辞書ページ追加" })).toBeVisible();
});

test("v1.8.0 D1 「ページを追加」 on a tab adds right after it, in the color chosen", async ({ page }) => {
  await openDictionary(page);
  await tab(page, "ツール").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ページを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "辞書ページ追加" });
  const colors = dialog.getByRole("radiogroup", { name: "タブの色" });
  await expect(colors.getByRole("radio")).toHaveCount(13);
  await expect(colors.getByRole("radio", { name: "色なし" })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("textbox", { name: "ページ名" }).fill("練習");
  await colors.getByRole("radio", { name: "シアン" }).click();
  await expect(colors.getByRole("radio", { name: "シアン" })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "追加" }).click();
  await expect(dialog).toBeHidden();
  const pages = (await savedConfig(page)).overlayPages ?? [];
  expect(pages.map((item) => item.name)).toEqual(["ツール", "練習", "参考資料"]);
  expect(pages[1]?.colorId).toBe("cyan");
  await expect(tab(page, "練習")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "練習")).toHaveAttribute("data-project-color", "cyan");

  // From a fixed tab, the new page goes before every custom page; 色なし leaves no color.
  await tab(page, "未分類").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ページを追加" }).click();
  await page.getByRole("dialog", { name: "辞書ページ追加" }).getByRole("textbox").fill("最初");
  await page.getByRole("dialog", { name: "辞書ページ追加" }).getByRole("button", { name: "追加" }).click();
  const after = (await savedConfig(page)).overlayPages ?? [];
  expect(after.map((item) => item.name)).toEqual(["最初", "ツール", "練習", "参考資料"]);
  expect(after[0]?.colorId).toBeUndefined();

  // The + button still adds at the end.
  await page.getByRole("button", { name: "辞書ページを追加" }).click();
  await page.getByRole("dialog", { name: "辞書ページ追加" }).getByRole("textbox").fill("最後");
  await page.getByRole("dialog", { name: "辞書ページ追加" }).getByRole("button", { name: "追加" }).click();
  expect(((await savedConfig(page)).overlayPages ?? []).at(-1)?.name).toBe("最後");
});

test("v1.8.0 D1 「ページを複製」 copies the page, its color and its items, named with (1)", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.overlayPages = [
    { id: "tools", name: "ツール", colorId: "green" },
    { id: "reference", name: "参考資料" },
  ];
  await openDictionary(page, fixture);
  const before = await savedConfig(page);
  const sourceItems = before.buttons.filter(
    (button) => button.overlayPageId === "reference" && button.showInOverlay !== false,
  );
  expect(sourceItems.length).toBeGreaterThan(0);

  await tab(page, "参考資料").click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "上へ移動",
    "下へ移動",
    "名前を変更",
    "ページを追加",
    "ページを複製",
    "ページを削除",
  ]);
  await menu.getByRole("menuitem", { name: "ページを複製" }).click();
  await expect(tab(page, "参考資料\\(1\\)")).toHaveAttribute("aria-selected", "true");

  const saved = await savedConfig(page);
  const pages = saved.overlayPages ?? [];
  expect(pages.map((item) => item.name)).toEqual(["ツール", "参考資料", "参考資料(1)"]);
  const copyPage = pages[2]!;
  const copies = saved.buttons.filter((button) => button.overlayPageId === copyPage.id);
  expect(copies.map((button) => button.label)).toEqual(sourceItems.map((button) => button.label));
  for (const copy of copies) {
    expect(sourceItems.map((button) => button.id)).not.toContain(copy.id);
    expect(copy.showInSidebar).toBe(false);
    expect(copy.showInOverlay).toBe(true);
  }
  // The original items are not touched.
  for (const source of sourceItems) {
    expect(saved.buttons.find((button) => button.id === source.id)).toEqual(source);
  }
  await expect(page.locator(".dictionaryTile")).toHaveCount(sourceItems.length);

  // Copying the colored page and copying again counts up.
  await tab(page, "ツール").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ページを複製" }).click();
  await tab(page, "ツール").click({ button: "right" });
  await page.getByRole("menuitem", { name: "ページを複製" }).click();
  const names = ((await savedConfig(page)).overlayPages ?? []).map((item) => item.name);
  expect(names).toEqual(["ツール", "ツール(2)", "ツール(1)", "参考資料", "参考資料(1)"]);
  expect(((await savedConfig(page)).overlayPages ?? [])[1]?.colorId).toBe("green");
});

test("v1.8.0 D1 names are cut at the edge, and no drop line shows while dragging a file", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const long: LauncherButton = {
    id: "long-name",
    label: "有料_追加ファイル1111111111111111111111",
    showInSidebar: false,
    showInOverlay: true,
    aliases: [],
    actions: [{ type: "open_file", payload: { path: "C:\\PublicDemo\\long.txt" } }],
  };
  fixture.config.buttons = [...fixture.config.buttons, long];
  fixture.config.dictionaryOrder = [...(fixture.config.dictionaryOrder ?? []), long.id];
  await openDictionary(page, fixture);
  const label = page.locator('[data-dictionary-button-id="long-name"] .dictionaryTile > span:last-child');
  await expect(label).toHaveCSS("text-overflow", "clip");
  await expect(page.locator(".dictionaryPageTab span").first()).toHaveCSS("text-overflow", "clip");

  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
      "tauri://drag-enter",
      { paths: ["C:\\PublicDemo\\new.txt"], position: { x: 400, y: 300 } },
    ),
  );
  await expect(page.locator(".dictionaryWindowShell")).toHaveClass(/dictionaryWindowShell--dragging/);
  await expect(page.getByText("ここにドロップして辞書へ登録")).toHaveCount(0);
});

test("v1.8.0 D1 the lock is off by default and the choice is kept", async ({ page }) => {
  await openDictionary(page);
  const lock = page.getByRole("button", { name: /^範囲外クリックで閉じる/ });
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await expect(lock).toHaveAttribute("data-tooltip", "ロック解除中: 範囲外クリックで閉じます");
  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await expect(lock).toHaveAttribute("data-tooltip", "ロック中: 常に手前に表示します");
  expect(
    await page.evaluate(() => window.localStorage.getItem("life-launcher.dictionary-focus-lock")),
  ).toBe("true");
  await page.reload();
  await expect(page.getByRole("button", { name: /^範囲外クリックで閉じる/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("v1.8.0 D1 a click into the search box shows no yellow frame; the arrows bring it", async ({
  page,
}) => {
  await openDictionary(page);
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await search.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveClass(/dictionarySearchInput--below/);
  await expect(search).not.toHaveCSS("border-color", "rgb(255, 206, 91)");
  await page.keyboard.type("サンプル");
  await expect(search).toHaveClass(/dictionarySearchInput--below/);

  // Arrows: down to the results, up back to the box, which now has the frame.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await expect(search).not.toHaveClass(/dictionarySearchInput--below/);
});

test("Escape cancels a page drag without closing the dictionary or reordering", async ({ page }) => {
  await openDictionary(page);
  const source = tab(page, "ツール");
  const target = tab(page, "参考資料");
  const order = await page.locator(".dictionaryPageTab").allTextContents();
  await source.hover();
  await page.mouse.down();
  await target.hover({ force: true });
  await expect(source).toHaveClass(/dictionaryPageTab--dragging/);
  await page.keyboard.press("Escape");
  await expect(source).not.toHaveClass(/dictionaryPageTab--dragging/);
  await page.mouse.up();
  await page.clock.runFor(300);
  await expect(source).toBeVisible();
  expect(await page.locator(".dictionaryPageTab").allTextContents()).toEqual(order);
});

test("v1.8.0 D1 moving an item to another page shows no line", async ({ page }) => {
  await openDictionary(page);
  const item = page.locator('[data-dictionary-button-id="sample-editor"] .dictionaryTile');
  await expect(item).toBeVisible();
  const from = await item.boundingBox();
  const target = await tab(page, "参考資料").boundingBox();
  if (!from || !target) throw new Error("no boxes");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 10; step += 1) {
    await page.mouse.move(
      from.x + from.width / 2 + ((target.x + target.width / 2 - from.x - from.width / 2) * step) / 10,
      from.y + from.height / 2 + ((target.y + target.height / 2 - from.y - from.height / 2) * step) / 10,
    );
  }
  await page.mouse.up();
  await expect
    .poll(async () => (await savedConfig(page)).buttons.find((button) => button.id === "sample-editor")?.overlayPageId)
    .toBe("reference");
  await page.clock.runFor(200);
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);
});
