import { expect, test, type Page } from "@playwright/test";
import type { AppConfig, LauncherButton } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

function withDictionaryItems(count = 120): VisualQaFixture {
  const fixture = createPublicFixture();
  const buttons: LauncherButton[] = Array.from({ length: count }, (_, index) => ({
    id: `focus-item-${index + 1}`,
    label: `フォーカス項目 ${String(index + 1).padStart(3, "0")}`,
    icon: "◇",
    group: "資料",
    showInSidebar: false,
    showInOverlay: true,
    overlayPageId: "tools",
    aliases: [],
    description: "Dictionary state fixture",
    actions: [{ type: "open_file", payload: { path: `C:\\PublicDemo\\item-${index + 1}.txt` } }],
  }));
  fixture.config.buttons = buttons;
  fixture.config.dictionaryOrder = buttons.map((button) => button.id);
  return fixture;
}

async function prepare(
  page: Page,
  fixture: VisualQaFixture = withDictionaryItems(),
  viewport = { width: 1000, height: 640 },
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  await installTauriMock(page, fixture, "dictionary");
  await page.goto("/?view=dictionary");
  // V165 PR 3.12: the dictionary opens with the cursor in the search box, the first tile chosen.
  await expect(page.getByRole("searchbox", { name: "辞書を検索" })).toBeFocused();
  await expect(page.locator(".dictionaryTile").first()).toHaveClass(/dictionaryTile--selected/);
  await page.evaluate(async () => document.fonts.ready);
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important}",
  });
}

async function emitDictionaryShown(page: Page) {
  await page.evaluate(() => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: { emit: (event: string, payload?: unknown) => void };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    if (!control) throw new Error("Visual QA control is unavailable");
    control.emit("dictionary-shown");
  });
}

async function removeButton(page: Page, buttonId: string) {
  await page.evaluate(
    (id) => {
      const control = (
        window as Window & {
          __LIFE_LAUNCHER_VISUAL_QA__?: {
            currentConfig: () => AppConfig;
            updateConfig: (config: AppConfig) => void;
          };
        }
      ).__LIFE_LAUNCHER_VISUAL_QA__;
      if (!control) throw new Error("Visual QA control is unavailable");
      const config = control.currentConfig();
      control.updateConfig({
        ...config,
        buttons: config.buttons.filter((button) => button.id !== id),
        dictionaryOrder: config.dictionaryOrder.filter((itemId) => itemId !== id),
      });
    },
    buttonId,
  );
}

// V165 PR 4a.10: the arrows go tabs → search box → tiles and back the same way (the search box sits
// between them). Down from the tab chooses the page's last tile again, with the cursor in the search.
test("active page and keyboard focus are independent, and ArrowDown restores the last tile", async ({
  page,
}) => {
  await prepare(page);
  const allTab = page.getByRole("tab", { name: /すべて/ });
  const toolsTab = page.getByRole("tab", { name: /ツール/ });
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await toolsTab.click();
  const tiles = page.locator(".dictionaryTile");
  await tiles.nth(1).focus();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  // V165 PR 4a.11: the yellow frame is on the search box now, not on the tile too.
  await expect(search).not.toHaveClass(/dictionarySearchInput--below/);
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
  await page.keyboard.press("ArrowUp");

  await expect(toolsTab).toBeFocused();
  await expect(toolsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
  await expect(toolsTab).toHaveCSS("outline-style", "solid");
  await expect(toolsTab).toHaveCSS("box-shadow", /inset/);

  await page.keyboard.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(search).toBeFocused();
  await expect(search).toHaveClass(/dictionarySearchInput--below/);
  await expect(tiles.nth(1)).toHaveClass(/dictionaryTile--selected/);

  await allTab.focus();
  await expect(allTab).toHaveCSS("outline-style", "solid");
  await expect(toolsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(0);
});

// V165 PR 3.12: coming back keeps the page, the chosen item (its frame) and the scroll; the cursor
// goes to the search box (it used to go back to the tile).
test("reopen restores the active page, chosen item and body scroll position", async ({ page }) => {
  await prepare(page);
  const toolsTab = page.getByRole("tab", { name: /ツール/ });
  await toolsTab.click();
  const target = page.locator('[data-dictionary-button-id="focus-item-81"] .dictionaryTile');
  await target.focus();
  const body = page.locator(".dictionaryWindowBody");
  const savedScroll = await body.evaluate((element) => element.scrollTop);
  expect(savedScroll).toBeGreaterThan(0);

  await page.getByRole("button", { name: "辞書ウィンドウを閉じる" }).click();
  await emitDictionaryShown(page);

  await expect(toolsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("searchbox", { name: "辞書を検索" })).toBeFocused();
  await expect(target).toHaveClass(/dictionaryTile--selected/);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(savedScroll);
});

// V165 PR 3.12: a focused page tab is not restored any more; the cursor goes to the search box and
// the open page's first tile is chosen.
test("reopen keeps the active page, clears temporary search and focuses the search box", async ({
  page,
}) => {
  await prepare(page);
  const allTab = page.getByRole("tab", { name: /すべて/ });
  const toolsTab = page.getByRole("tab", { name: /ツール/ });
  await toolsTab.click();
  await allTab.focus();
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await search.fill("フォーカス項目 100");

  await page.getByRole("button", { name: "辞書ウィンドウを閉じる" }).click();
  await emitDictionaryShown(page);

  await expect(search).toHaveValue("");
  await expect(toolsTab).toHaveAttribute("aria-selected", "true");
  await expect(search).toBeFocused();
  await expect(page.locator(".dictionaryTile").first()).toHaveClass(/dictionaryTile--selected/);
});

test("a deleted remembered item falls back to the first valid tile", async ({ page }) => {
  await prepare(page);
  const toolsTab = page.getByRole("tab", { name: /ツール/ });
  await toolsTab.click();
  const removed = page.locator('[data-dictionary-button-id="focus-item-81"] .dictionaryTile');
  await removed.focus();
  await page.getByRole("button", { name: "辞書ウィンドウを閉じる" }).click();

  await removeButton(page, "focus-item-81");

  await page.clock.runFor(300);
  await expect(removed).toHaveCount(0);
  await emitDictionaryShown(page);

  await expect(toolsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("searchbox", { name: "辞書を検索" })).toBeFocused();
  await expect(page.locator(".dictionaryTile").first()).toHaveClass(/dictionaryTile--selected/);
  await expect(removed).toHaveCount(0);
});

for (const viewport of [
  { width: 860, height: 700 },
]) {
  test(`dictionary focus states stay bounded at ${viewport.width}px and hover remains weak`, async ({
    page,
  }) => {
    await prepare(page, withDictionaryItems(), viewport);
    const toolsTab = page.getByRole("tab", { name: /ツール/ });
    await toolsTab.click();
    const tile = page.locator(".dictionaryTile").nth(2);
    await toolsTab.focus();
    await tile.hover();
    await expect(tile).not.toHaveClass(/dictionaryTile--selected/);
    await expect(toolsTab).toHaveAttribute("aria-selected", "true");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });
}
