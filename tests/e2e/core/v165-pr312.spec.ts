import { expect, test, type Page } from "@playwright/test";
import type { AppConfig, LauncherButton } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 3.12: the dictionary, as the owner asked (2026-12-06).
// 1 A save (delete, ...) keeps every icon on screen and reads only what changed.
// 2 No "deleted" line after deleting an item or a page.
// 3 A drop registers at once, in the dictionary only, and the new tile is shown.
// 4 ↻ left of the settings reads every icon again (the main window follows).
// 5 The cursor starts in the search box; arrows and Enter work from there.
// 6 The title: the dictionary icon and "Life Launcher 辞書", like the main window brand.

type QaControl = {
  emit: (event: string, payload?: unknown) => void;
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  currentConfig: () => AppConfig;
};

const qa = (page: Page, event: string, payload?: unknown) =>
  page.evaluate(
    ([name, body]) =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
        name as string,
        body,
      ),
    [event, payload] as const,
  );

const count = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === name,
      ).length,
    command,
  );

const savedConfig = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

const tile = (page: Page, id: string) =>
  page.locator(`[data-dictionary-button-id="${id}"] .dictionaryTile`);

async function openDictionary(
  page: Page,
  fixture: VisualQaFixture = createPublicFixture(),
  iconCache: { missing?: string[] } | undefined = {},
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 640 });
  await installTauriMock(page, fixture, "dictionary", null, { iconCache });
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await expect(page.locator(".dictionaryTile").first()).toBeVisible();
}

function withItems(count: number): VisualQaFixture {
  const fixture = createPublicFixture();
  const buttons: LauncherButton[] = Array.from({ length: count }, (_, index) => ({
    id: `pr312-item-${index + 1}`,
    label: `項目 ${String(index + 1).padStart(2, "0")}`,
    showInSidebar: false,
    showInOverlay: true,
    aliases: [],
    actions: [{ type: "open_file", payload: { path: `C:\\PublicDemo\\pr312-${index + 1}.txt` } }],
  }));
  fixture.config.buttons = buttons;
  fixture.config.dictionaryOrder = buttons.map((button) => button.id);
  return fixture;
}

async function dropPath(page: Page, path: string) {
  await qa(page, "main-shell-drop-result", {
    windowLabel: "dictionary",
    stage: "drop",
    paths: [path],
    url: null,
    label: null,
    shellSpecial: null,
  });
}

// 1 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 1 deleting an item keeps the other icons and reads no icon again", async ({
  page,
}) => {
  await openDictionary(page);
  const editorIcon = tile(page, "sample-editor").locator("img");
  await expect(editorIcon).toHaveAttribute("src", "C:/PublicDemo/Icons/sample-editor.png");
  await expect(tile(page, "reference-site").locator("img")).toBeVisible();
  const readsBefore = await count(page, "ensure_button_icon_cache");
  expect(readsBefore).toBe(3);

  await tile(page, "sample-documents").click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();

  await expect(tile(page, "sample-documents")).toHaveCount(0);
  await page.clock.runFor(400);
  expect(await count(page, "ensure_button_icon_cache")).toBe(readsBefore);
  await expect(editorIcon).toHaveAttribute("src", "C:/PublicDemo/Icons/sample-editor.png");
  await expect(tile(page, "reference-site").locator("img")).toBeVisible();
});

test("V165-PR3.12 1 changing an item's target reads only that icon, under a new address", async ({
  page,
}) => {
  await openDictionary(page);
  await expect(tile(page, "sample-editor").locator("img")).toBeVisible();
  const readsBefore = await count(page, "ensure_button_icon_cache");

  await tile(page, "sample-editor").click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  const inputs = dialog.locator("input.textInput");
  const values = await inputs.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLInputElement).value),
  );
  const target = inputs.nth(values.indexOf("C:\\PublicDemo\\Apps\\SampleEditor.exe"));
  await target.fill("C:\\PublicDemo\\Apps\\OtherEditor.exe");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => count(page, "ensure_button_icon_cache")).toBe(readsBefore + 1);
  await expect(tile(page, "sample-editor").locator("img")).toHaveAttribute("src", /\?v=\d+$/);
  await expect(tile(page, "sample-documents").locator("img")).toHaveAttribute(
    "src",
    "C:/PublicDemo/Icons/sample-documents.png",
  );
});

// 2 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 2 deleting an item or a page shows no deleted line", async ({ page }) => {
  await openDictionary(page);
  await tile(page, "sample-editor").click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(tile(page, "sample-editor")).toHaveCount(0);

  await page.getByRole("tab", { name: /参考資料/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "ページを削除" }).click();
  await page.getByRole("button", { name: "ページを削除" }).click();
  await expect(page.getByRole("tab", { name: /参考資料/ })).toHaveCount(0);

  await expect(page.getByText(/削除しました/)).toHaveCount(0);
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);
});

// 3 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 3 a drop registers at once, in the dictionary only, on the open page", async ({
  page,
}) => {
  await openDictionary(page);
  await page.getByRole("tab", { name: /ツール/ }).click();
  await dropPath(page, "C:\\PublicDemo\\Notes\\plan.txt");

  const added = page.locator(".dictionaryTile", { hasText: "plan.txt" });
  await expect(added).toBeVisible();
  await expect(added).toHaveClass(/dictionaryTile--selected/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);

  const saved = (await savedConfig(page)).buttons.find((button) => button.label === "plan.txt");
  expect(saved).toMatchObject({
    showInSidebar: false,
    showInOverlay: true,
    overlayPageId: "tools",
    actions: [{ type: "open_file", payload: { path: "C:\\PublicDemo\\Notes\\plan.txt" } }],
  });
});

test("V165-PR3.12 3 a drop on すべて goes to 未分類, and the same target again only shows it", async ({
  page,
}) => {
  await openDictionary(page);
  await dropPath(page, "C:\\PublicDemo\\Notes\\plan.txt");
  await expect(page.locator(".dictionaryTile", { hasText: "plan.txt" })).toBeVisible();
  let buttons = (await savedConfig(page)).buttons.filter((button) => button.label === "plan.txt");
  expect(buttons).toHaveLength(1);
  expect(buttons[0].overlayPageId).toBeUndefined();

  await page.clock.runFor(1_100);
  // 「もうあります」の知らせは 3 秒で消えるので、実行機の速さに関係なく確かめるため、ここで時計を止める。
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);
  await tile(page, "sample-editor").focus();
  await dropPath(page, "c:\\publicdemo\\notes\\PLAN.txt");
  await expect(page.getByText("「plan.txt」はもう辞書にあります")).toBeVisible();
  await expect(page.locator(".dictionaryTile", { hasText: "plan.txt" })).toHaveClass(
    /dictionaryTile--selected/,
  );
  buttons = (await savedConfig(page)).buttons.filter((button) => button.label === "plan.txt");
  expect(buttons).toHaveLength(1);
});

test("V165-PR3.12 3 a drop while searching clears the search and shows the new tile", async ({
  page,
}) => {
  await openDictionary(page);
  await page.getByRole("tab", { name: /ツール/ }).click();
  await page.getByRole("searchbox", { name: "辞書を検索" }).fill("参考");
  await dropPath(page, "C:\\PublicDemo\\Notes\\draft.txt");

  await expect(page.getByRole("searchbox", { name: "辞書を検索" })).toHaveValue("");
  await expect(page.getByRole("tab", { name: /未分類/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".dictionaryTile", { hasText: "draft.txt" })).toHaveClass(
    /dictionaryTile--selected/,
  );
});

// 4 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 4 ↻ sits left of the settings and reads every icon again", async ({ page }) => {
  await openDictionary(page);
  const actions = page.locator(".dictionaryWindowTitleActions button");
  await expect(actions).toHaveCount(4);
  await expect(actions.first()).toHaveAccessibleName("アイコンを読み込み直す");
  await expect(actions.nth(1)).toHaveAccessibleName("辞書の設定");
  await expect(tile(page, "sample-editor").locator("img")).toBeVisible();
  const reads = await count(page, "ensure_button_icon_cache");

  await actions.first().click();
  await expect.poll(() => count(page, "delete_button_icon_cache")).toBe(3);
  await expect.poll(() => count(page, "ensure_button_icon_cache")).toBe(reads + 3);
  for (const id of ["sample-editor", "sample-documents", "reference-site"]) {
    await expect(tile(page, id).locator("img")).toHaveAttribute("src", /\?v=\d+$/);
  }
  await expect(actions.first()).toHaveAttribute("aria-busy", "false");
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);
});

test("V165-PR3.12 4 ↻ says how many icons could not be read, and ✖ closes it", async ({ page }) => {
  await openDictionary(page, createPublicFixture(), { missing: ["sample-documents"] });
  await page.getByRole("button", { name: "アイコンを読み込み直す" }).click();
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveText(
    "1件のアイコンは読み込めませんでした",
  );
  await expect(tile(page, "sample-documents").locator("img")).toHaveCount(0);
  await expect(tile(page, "sample-editor").locator("img")).toHaveAttribute("src", /\?v=\d+$/);

  // The note stays until ✖ closes it; the cursor goes back to the search box.
  await page.getByRole("button", { name: "この知らせを閉じる" }).click();
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "辞書を検索" })).toBeFocused();
});

test("V165-PR3.12 4 the main window shows the icons the dictionary read again", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createPublicFixture(), "main", null, { iconCache: {} });
  await page.goto("/");
  await waitForBundledFonts(page);
  const icon = page
    .getByRole("button", { name: /サンプルエディター/ })
    .first()
    .locator(".quickButtonIcon img");
  await expect(icon).toHaveAttribute("src", "C:/PublicDemo/Icons/sample-editor.png");

  await qa(page, "button-icons-refreshed", ["sample-editor"]);
  await expect(icon).toHaveAttribute("src", /sample-editor\.png\?v=\d+$/);
});

// 5 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 5 the cursor starts in the search box with the first tile chosen", async ({
  page,
}) => {
  await openDictionary(page, withItems(14));
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await expect(search).toBeFocused();
  await expect(tile(page, "pr312-item-1")).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.type("項目 03");
  await expect(search).toHaveValue("項目 03");
});

test("V165-PR3.12 5 arrows in the empty search box move the chosen tile; Enter opens it", async ({
  page,
}) => {
  await openDictionary(page, withItems(14));
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await expect(search).toBeFocused();
  const boxes = await page.locator(".dictionaryTile").evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().top),
  );
  const columns = boxes.findIndex((top) => top > boxes[0] + 4);
  expect(columns).toBeGreaterThan(1);

  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "pr312-item-2")).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.press("ArrowDown");
  await expect(tile(page, `pr312-item-${columns + 2}`)).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.press("ArrowLeft");
  await expect(tile(page, `pr312-item-${columns + 1}`)).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.press("ArrowUp");
  await expect(tile(page, "pr312-item-1")).toHaveClass(/dictionaryTile--selected/);
  await expect(search).toBeFocused();
  // V165 PR 4a.11: one yellow frame at a time. While a tile has it, the search box shows none.
  await expect(search).toHaveClass(/dictionarySearchInput--below/);
  await expect(search).toHaveCSS("box-shadow", "none");
  await expect(search).toHaveCSS("outline-style", "none");
  // V165 PR 4a.10/4a.11: up from the top row puts the frame on the search box (the tile keeps being
  // the one chosen, without a frame); up again goes to the page's tab.
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await expect(search).not.toHaveClass(/dictionarySearchInput--below/);
  await expect(search).not.toHaveCSS("box-shadow", "none");
  await expect(search).toHaveCSS("outline-style", "solid");
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
  // Enter with the frame on the search box opens nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('.dictionaryPageTabs [role="tab"][aria-selected="true"]')).toBeFocused();
  // Down from the tab: the frame on the search box; down again: back on the same tile.
  await page.keyboard.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(search).not.toHaveClass(/dictionarySearchInput--below/);
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(tile(page, "pr312-item-1")).toHaveClass(/dictionaryTile--selected/);
  await expect(search).toHaveClass(/dictionarySearchInput--below/);
  await expect(search).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const calls = await page.evaluate(
        () =>
          (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls,
      );
      return calls.filter((call) => call.command === "execute_actions").map((call) => call.args.actions);
    })
    .toEqual([[{ type: "open_file", payload: { path: "C:\\PublicDemo\\pr312-2.txt" } }]]);
});

test("V165-PR3.12 5 reopening keeps the page and the chosen tile, with the cursor in the search box", async ({
  page,
}) => {
  await openDictionary(page, withItems(14));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "pr312-item-3")).toHaveClass(/dictionaryTile--selected/);

  await page.getByRole("button", { name: "辞書ウィンドウを閉じる" }).click();
  await qa(page, "dictionary-shown");

  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await expect(search).toBeFocused();
  await expect(tile(page, "pr312-item-3")).toHaveClass(/dictionaryTile--selected/);
});

// 6 ---------------------------------------------------------------------------------------------

test("V165-PR3.12 6 the title shows the dictionary icon and its Start menu name like the main brand", async ({
  page,
}) => {
  await openDictionary(page);
  const title = page.locator(".dictionaryWindowTitle");
  await expect(title.locator(".dictionaryWindowTitleIcon img")).toHaveAttribute(
    "src",
    "/life-launcher-dictionary-icon.svg",
  );
  await expect(title.locator(".dictionaryWindowTitleIcon img")).toHaveJSProperty("complete", true);
  expect(
    await title.locator(".dictionaryWindowTitleIcon img").evaluate((img) => (img as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
  await expect(title.locator(".dictionaryWindowTitleName")).toHaveText("Life Launcher 辞書");
  await expect(title.locator(".dictionaryWindowTitleIcon")).toHaveCSS("width", "30px");
  await expect(title.locator(".dictionaryWindowTitleName")).toHaveCSS("font-size", "13px");
  await expect(title.locator(".dictionaryWindowTitleName")).toHaveCSS("font-weight", "700");
});

test("V165-PR3.12 search results keep the icon left of the whole name, the chosen one too", async ({
  page,
}) => {
  await openDictionary(page);
  await page.getByRole("searchbox", { name: "辞書を検索" }).fill("サンプル");
  const results = page.locator(".dictionarySearchResult");
  await expect(results).toHaveCount(3);
  await expect(results.first()).toHaveClass(/dictionarySearchResult--selected/);
  for (const index of [0, 1, 2]) {
    const row = results.nth(index);
    const icon = await row.locator(".dictionarySearchResultIcon").boundingBox();
    const name = row.locator(".dictionarySearchResultCopy strong");
    const nameBox = await name.boundingBox();
    expect(icon && nameBox).toBeTruthy();
    // Same row, icon first, and the name is shown whole.
    expect(Math.abs(icon!.y + icon!.height / 2 - (nameBox!.y + nameBox!.height))).toBeLessThan(30);
    expect(icon!.x + icon!.width).toBeLessThanOrEqual(nameBox!.x);
    expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

test("V165-PR4a opening an item or showing it in Explorer adds no status line", async ({ page }) => {
  await openDictionary(page);
  await page.getByRole("searchbox", { name: "辞書を検索" }).press("Enter");
  await expect
    .poll(() => count(page, "execute_actions"))
    .toBe(1);
  await expect(page.locator(".dictionaryLaunchStatus")).toHaveCount(0);
  await expect(page.getByText(/起動しています/)).toHaveCount(0);

  await tile(page, "sample-documents").click({ button: "right" });
  await page.getByRole("menuitem", { name: "エクスプローラーで表示する" }).click();
  await expect.poll(() => count(page, "reveal_launcher_item")).toBe(1);
  await expect(page.getByText(/表示しました/)).toHaveCount(0);
});

test("V165-PR4a the button editor's close button sits at the dialog's right edge", async ({
  page,
}) => {
  await openDictionary(page);
  await tile(page, "sample-editor").click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  await expect(dialog).toBeVisible();
  await page.clock.runFor(600);
  const close = await dialog.getByRole("button", { name: "ボタン編集を閉じる" }).boundingBox();
  const box = await dialog.boundingBox();
  // The header's own 18px inset (plus the 1px frame), not the main window's 143px band.
  expect(box!.x + box!.width - (close!.x + close!.width)).toBeLessThan(24);
});

test("V165-PR4a the dictionary's own settings can make the taskbar button too", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 760, height: 520 });
  await installTauriMock(page, createPublicFixture(), "dictionary", null, {
    dictionaryShortcut: { supported: true, exists: false },
  });
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: "辞書の設定" }).click();
  const dialog = page.getByRole("dialog", { name: "辞書の設定" });
  const section = dialog.getByRole("region", { name: "辞書をスタートメニューに置く" });
  await expect(section).toBeVisible();
  await section.getByRole("button", { name: "設定", exact: true }).click();
  await expect.poll(() => count(page, "create_dictionary_shortcut")).toBe(1);
  await expect(section.getByRole("status")).toHaveText("スタートメニューに「Life Launcher 辞書」を作りました。");
  await expect(section.getByRole("status")).toBeInViewport();
  // One button the size of the アイコンサイズ 「自動」 button above it; no description paragraph.
  const optionBox = await dialog.getByRole("radio", { name: "自動" }).boundingBox();
  const buttonBox = await section.getByRole("button", { name: "設定", exact: true }).boundingBox();
  expect(Math.abs(buttonBox!.width - optionBox!.width)).toBeLessThan(1);
  expect(Math.abs(buttonBox!.height - optionBox!.height)).toBeLessThan(1);
  expect(Math.abs(buttonBox!.x - optionBox!.x)).toBeLessThan(1);
  await expect(section.locator("p:not([role=status])")).toHaveCount(0);
  // The dialog stays inside the window at the dictionary's first size; its middle scrolls and
  // 保存 stays reachable.
  const box = await dialog.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(520);
  await expect(dialog.getByRole("button", { name: "保存" })).toBeInViewport();
});

test("V165-PR4a in the dictionary only typed text can be selected", async ({ page }) => {
  await openDictionary(page);
  expect(await tile(page, "sample-editor").evaluate((element) => getComputedStyle(element).userSelect)).toBe(
    "none",
  );
  expect(
    await page
      .getByRole("searchbox", { name: "辞書を検索" })
      .evaluate((element) => getComputedStyle(element).userSelect),
  ).toBe("text");
});

// V165 PR 4a.4 ----------------------------------------------------------------------------------

const dropStage = (stage: string, path = "C:\\PublicDemo\\Notes\\hover.txt") => ({
  windowLabel: "dictionary",
  stage,
  paths: [path],
  url: null,
  label: null,
  shellSpecial: null,
});

test("V165-PR4a.4 a custom tab takes a color from its menu, keeps it and can go back to none", async ({
  page,
}) => {
  await openDictionary(page);
  const tab = () => page.getByRole("tab", { name: /ツール/ });
  await expect(tab()).not.toHaveAttribute("data-project-color", /.*/);

  await tab().click({ button: "right" });
  const colors = page.getByRole("group", { name: "タブの色" });
  await expect(colors).toBeVisible();
  // Twelve swatches plus 色なし, and the delete row keeps the red hover and the rule above it.
  await expect(colors.locator(".contextMenuColorSwatch")).toHaveCount(12);
  await expect(colors.getByRole("button", { name: "アンバー" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page.getByRole("menuitem", { name: "ページを削除" })).toHaveClass(
    /contextMenuDanger/,
  );
  await expect(page.getByRole("menuitem", { name: "ページを削除" })).toHaveClass(
    /contextMenuSeparatorBefore/,
  );

  await colors.getByRole("button", { name: "バイオレット" }).click();
  await expect(tab()).toHaveAttribute("data-project-color", "violet");
  await expect(tab().locator(".dictionaryPageTabColorDot")).toBeVisible();
  expect((await savedConfig(page)).overlayPages?.find((item) => item.id === "tools")?.colorId).toBe(
    "violet",
  );

  await page.reload();
  await waitForBundledFonts(page);
  await expect(page.getByRole("tab", { name: /ツール/ })).toHaveAttribute(
    "data-project-color",
    "violet",
  );

  await page.getByRole("tab", { name: /ツール/ }).click({ button: "right" });
  await expect(
    page.getByRole("group", { name: "タブの色" }).getByRole("button", { name: "バイオレット" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("group", { name: "タブの色" })
    .getByRole("button", { name: "色なし" })
    .click();
  await expect(page.getByRole("tab", { name: /ツール/ })).not.toHaveAttribute(
    "data-project-color",
    /.*/,
  );
  await expect(
    page.getByRole("tab", { name: /ツール/ }).locator(".dictionaryPageTabColorDot"),
  ).toHaveCount(0);
  expect(
    (await savedConfig(page)).overlayPages?.find((item) => item.id === "tools")?.colorId,
  ).toBeUndefined();
});

test("V165-PR4a.4 dragging over the dictionary saves nothing; only the drop registers", async ({
  page,
}) => {
  await openDictionary(page);
  const savesBefore = await count(page, "save_config");
  await qa(page, "main-shell-drop-result", dropStage("dragEnter"));
  for (let index = 0; index < 3; index += 1) {
    await qa(page, "main-shell-drop-result", dropStage("dragOver"));
  }
  await page.clock.runFor(60);
  expect(await count(page, "save_config")).toBe(savesBefore);
  await expect(page.locator(".dictionaryTile", { hasText: "hover.txt" })).toHaveCount(0);
  await expect(page.getByText("もう辞書にあります")).toHaveCount(0);

  await qa(page, "main-shell-drop-result", dropStage("dragLeave"));
  await page.clock.runFor(60);
  expect(await count(page, "save_config")).toBe(savesBefore);

  await qa(page, "main-shell-drop-result", dropStage("drop"));
  await expect.poll(() => count(page, "save_config")).toBe(savesBefore + 1);
  await expect(page.locator(".dictionaryTile", { hasText: "hover.txt" })).toBeVisible();
  await expect(page.getByText("もう辞書にあります")).toHaveCount(0);
});

test("V165-PR4a.4 the page dialog puts 保存 left of キャンセル, like the other dialogs", async ({
  page,
}) => {
  await openDictionary(page);
  await page.getByRole("tab", { name: /ツール/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  const dialog = page.getByRole("dialog", { name: "辞書ページ名変更" });
  const buttons = dialog.locator(".dialogActions button");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.nth(0)).toHaveClass(/primaryButton/);
  await expect(buttons.nth(0)).toHaveText("保存");
  await expect(buttons.nth(1)).toHaveClass(/secondaryButton/);
  await expect(buttons.nth(1)).toHaveClass(/dialogCancelButton/);
  await expect(buttons.nth(1)).toHaveText("キャンセル");
  await expect(dialog.locator(".dialogActions")).toHaveClass(/formDialogActions/);
});

test("V165-PR4a.4 a message floats over the bottom of the window without moving the tiles", async ({
  page,
}) => {
  await openDictionary(page, createPublicFixture(), { missing: ["sample-documents"] });
  const tileBefore = await tile(page, "sample-editor").boundingBox();
  await page.getByRole("button", { name: "アイコンを読み込み直す" }).click();
  const note = page.locator(".dictionaryIconReloadNote");
  await expect(note).toBeVisible();
  const tileDuring = await tile(page, "sample-editor").boundingBox();
  expect(tileDuring!.y).toBeCloseTo(tileBefore!.y, 1);
  expect(tileDuring!.height).toBeCloseTo(tileBefore!.height, 1);
  // It sits inside the window, near the bottom edge, above the tiles.
  const windowBox = await page.locator(".dictionaryWindowShell").boundingBox();
  const toastBox = await note.boundingBox();
  expect(toastBox!.y + toastBox!.height).toBeLessThanOrEqual(windowBox!.y + windowBox!.height);
  expect(windowBox!.y + windowBox!.height - (toastBox!.y + toastBox!.height)).toBeLessThan(40);
});

test("V165-PR4a.5 both fixed tabs take a color from their own menu and can clear it", async ({
  page,
}) => {
  await openDictionary(page);
  for (const [name, key] of [
    ["すべて", "all"],
    ["未分類", "unclassified"],
  ] as const) {
    const tab = () => page.getByRole("tab", { name: new RegExp(name) });
    await expect(tab()).not.toHaveAttribute("data-project-color", /.*/);

    await tab().click({ button: "right" });
    // The color block and (v1.8.0 D1) 「ページを追加」: no move, rename or delete item.
    await expect(page.getByRole("menuitem")).toHaveText(["ページを追加"]);
    const colors = page.getByRole("group", { name: "タブの色" });
    await expect(colors).toBeVisible();
    await expect(colors.locator(".contextMenuColorSwatch")).toHaveCount(12);
    await expect(colors.getByRole("button", { name: "色なし" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await colors.getByRole("button", { name: "シアン" }).click();
    await expect(tab()).toHaveAttribute("data-project-color", "cyan");
    await expect(tab().locator(".dictionaryPageTabColorDot")).toBeVisible();
    expect((await savedConfig(page)).overlayFixedPageColors?.[key]).toBe("cyan");

    await page.reload();
    await waitForBundledFonts(page);
    await expect(page.getByRole("tab", { name: new RegExp(name) })).toHaveAttribute(
      "data-project-color",
      "cyan",
    );

    await page.getByRole("tab", { name: new RegExp(name) }).click({ button: "right" });
    await expect(
      page.getByRole("group", { name: "タブの色" }).getByRole("button", { name: "シアン" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("group", { name: "タブの色" })
      .getByRole("button", { name: "色なし" })
      .click();
    await expect(page.getByRole("tab", { name: new RegExp(name) })).not.toHaveAttribute(
      "data-project-color",
      /.*/,
    );
    await expect(
      page.getByRole("tab", { name: new RegExp(name) }).locator(".dictionaryPageTabColorDot"),
    ).toHaveCount(0);
    expect((await savedConfig(page)).overlayFixedPageColors?.[key]).toBeUndefined();
  }
});

test("V165-PR4a.5 the keyboard focus ring of the first tab is not cut by the tab strip", async ({
  page,
}) => {
  await openDictionary(page);
  const tab = page.getByRole("tab", { name: /すべて/ });
  await tab.focus();
  const strip = page.locator(".dictionaryPageTabs");
  const tabBox = await tab.boundingBox();
  const stripBox = await strip.boundingBox();
  // The ring is a 2px outline with a 2px offset, so it needs 4px of room on every side.
  expect(tabBox!.x - stripBox!.x).toBeGreaterThanOrEqual(4);
  expect(tabBox!.y - stripBox!.y).toBeGreaterThanOrEqual(4);
  expect(stripBox!.x + stripBox!.width - (tabBox!.x + tabBox!.width)).toBeGreaterThanOrEqual(4);
  expect(stripBox!.y + stripBox!.height - (tabBox!.y + tabBox!.height)).toBeGreaterThanOrEqual(4);
  const outline = await tab.evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, offset: style.outlineOffset };
  });
  expect(outline).toEqual({ width: "2px", offset: "2px" });
});

// V165 PR 4a.7: hiding the dictionary also takes its own taskbar button away (after the hide).
test("V165-PR4a.7 hiding the dictionary clears its taskbar button", async ({ page }) => {
  await openDictionary(page);
  expect(await count(page, "clear_dictionary_taskbar_button")).toBe(0);
  await page.getByRole("searchbox", { name: "辞書を検索" }).focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => count(page, "clear_dictionary_taskbar_button")).toBe(1);
  const all = await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.map(
      (call) => call.command,
    ),
  );
  expect(all.lastIndexOf("plugin:window|hide")).toBeLessThan(all.indexOf("clear_dictionary_taskbar_button"));
});

// V165 PR 4a.10: with a search word, up on the first result goes to the page's tab; the results
// move as before below it.
test("V165-PR4a.10 up from the first search result goes to the tab", async ({ page }) => {
  await openDictionary(page, withItems(14));
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await search.fill("項目");
  await expect(search).toHaveAttribute("aria-activedescendant", "dictionary-search-result-0");
  await page.keyboard.press("ArrowDown");
  await expect(search).toHaveAttribute("aria-activedescendant", "dictionary-search-result-1");
  await page.keyboard.press("ArrowUp");
  await expect(search).toHaveAttribute("aria-activedescendant", "dictionary-search-result-0");
  await expect(search).toBeFocused();
  await expect(search).toHaveClass(/dictionarySearchInput--below/);
  // V165 PR 4a.11: up on the first result puts the frame on the search box (no result chosen),
  // down goes back to the first result, and up twice goes on to the tab.
  await page.keyboard.press("ArrowUp");
  await expect(search).not.toHaveAttribute("aria-activedescendant", /./);
  await expect(search).not.toHaveClass(/dictionarySearchInput--below/);
  await expect(page.locator(".dictionarySearchResult--selected")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(search).toHaveAttribute("aria-activedescendant", "dictionary-search-result-0");
  await expect(page.locator(".dictionarySearchResult--selected")).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('.dictionaryPageTabs [role="tab"][aria-selected="true"]')).toBeFocused();
});
