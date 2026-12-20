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

async function notifyDictionary(page: Page, ...events: string[]) {
  await page.evaluate(names => {
    const qa = (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__?: { emit: (event: string) => void };
    }).__LIFE_LAUNCHER_VISUAL_QA__!;
    for (const name of names) qa.emit(name);
  }, events);
  await page.clock.runFor(150);
}

type FirstOpenWindow = Window & {
  __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> };
  __firstOpen: { reads: number; ready: string[]; release: () => void };
};

for (const scenario of ["items", "empty", "error"] as const) {
  test(`Dictionary first open waits for ${scenario}, reads once and refreshes on reopen`, async ({ page }) => {
    await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
    await installTauriMock(page, withDictionaryItems(scenario === "empty" ? 0 : 3), "dictionary");
    await page.addInitScript((fail) => {
      const target = window as FirstOpenWindow;
      const probe: FirstOpenWindow["__firstOpen"] = { reads: 0, ready: [], release: () => {} };
      target.__firstOpen = probe;
      const gate = new Promise<void>((resolve) => { probe.release = resolve; });
      const runtime = target.__TAURI_INTERNALS__;
      const invoke = runtime.invoke;
      runtime.invoke = async (command, args = {}) => {
        if (command === "load_config") probe.reads += 1;
        if (command === "load_config" && probe.reads === 1) {
          await gate;
          if (fail) throw new Error("fixture error");
        }
        if (command === "plugin:event|emit" && args.event === "dictionary-ready") {
          probe.ready.push(document.querySelector(".dictionaryWindowBody")?.textContent ?? "");
        }
        return invoke(command, args);
      };
    }, scenario === "error");
    await page.goto("/?view=dictionary");
    const snapshot = () => page.evaluate(() => {
      const { reads, ready } = (window as FirstOpenWindow).__firstOpen;
      return { reads, ready };
    });
    await expect.poll(snapshot).toEqual({ reads: 1, ready: [] });
    await page.evaluate(() => (window as FirstOpenWindow).__firstOpen.release());
    const expected = scenario === "error" ? "fixture error"
      : scenario === "empty" ? "辞書に登録" : "フォーカス項目 001";
    await expect.poll(snapshot).toEqual({ reads: 1, ready: [expect.stringContaining(expected)] });
    await page.evaluate(() => {
      const qa = (window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { emit: (event: string, data: unknown) => void };
      }).__LIFE_LAUNCHER_VISUAL_QA__;
      qa.emit("dictionary-shown", { initial: true });
    });
    await page.clock.runFor(300);
    await expect(page.getByRole("searchbox")).toBeFocused();
    expect((await snapshot()).reads).toBe(1);
    await notifyDictionary(page, "dictionary-hidden", "dictionary-shown");
    await expect(page.locator(".dictionaryTile")).toHaveCount(scenario === "empty" ? 0 : 3);
    expect(await snapshot()).toEqual({ reads: 2, ready: [expect.stringContaining(expected)] });
  });
}

test("Dictionary shortcut hide while locked snapshots the current tile, not the previous hide", async ({ page }) => {
  await prepare(page);
  await notifyDictionary(page, "dictionary-shown");
  const tiles = page.locator(".dictionaryTile");
  await page.keyboard.press("ArrowRight");
  await expect(tiles.nth(1)).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.press("Escape");
  await notifyDictionary(page, "dictionary-hidden", "dictionary-shown");
  await expect(tiles.nth(1)).toHaveClass(/dictionaryTile--selected/);
  await page.locator(".dictionaryWindowLock").click();
  await expect(page.locator(".dictionaryWindowLock")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: /ツール/ }).click();
  await tiles.nth(80).focus();
  const body = page.locator(".dictionaryWindowBody");
  const top = await body.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(0);
  await notifyDictionary(page, "tauri://blur", "dictionary-hidden");
  await notifyDictionary(page, "dictionary-instant-show", "tauri://focus", "dictionary-shown");
  await expect(page.getByRole("tab", { name: /ツール/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(tiles.nth(80)).toHaveClass(/dictionaryTile--selected/);
  await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(top);
  await page.getByRole("searchbox").fill("フォーカス項目 077");
  await notifyDictionary(page, "tauri://blur", "tauri://focus", "dictionary-shown");
  await expect(page.getByRole("searchbox")).toHaveValue("フォーカス項目 077");
});

test("Dictionary Ctrl+Tab keeps the search caret and shows the exact Enter target", async ({ page }) => {
  await prepare(page);
  const search = page.getByRole("searchbox");
  const tiles = page.locator(".dictionaryTile");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+Tab");
  await page.keyboard.press("Control+Tab");
  await expect(page.getByRole("tab", { name: /ツール/ })).toHaveAttribute("aria-selected", "true");
  await expect(search).toBeFocused();
  await expect(tiles.first()).toHaveClass(/dictionaryTile--selected/);
  await page.keyboard.press("Control+Shift+Tab");
  await page.keyboard.press("Control+Shift+Tab");
  await expect(tiles.nth(1)).toHaveClass(/dictionaryTile--selected/);
  await expect(page.locator(".dictionaryTile--selected")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => {
    const qa = (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__?: { invokeCalls: Array<{ command: string; args: { actions: LauncherButton["actions"] } }> };
    }).__LIFE_LAUNCHER_VISUAL_QA__!;
    return qa.invokeCalls.filter(c => c.command === "execute_actions").map(c => c.args.actions);
  })).toEqual([withDictionaryItems().config.buttons[1].actions]);
});

test("Dictionary quick switch keeps size, keyboard selection and private URL parameters out of previews", async ({ page }) => {
  const fixture = withDictionaryItems(12);
  fixture.config.buttons[0]!.actions = [
    { type: "open_url", payload: { url: "https://example.com/notes?draft=demo#part" } },
  ];
  await prepare(page, fixture, { width: 420, height: 300 });
  await page.locator(".dictionaryWindowSettings").click();
  await page.getByRole("radio", { name: "極小", exact: true }).click();
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.locator(".dictionaryTileIcon").first()).toHaveCSS("width", "18px");
  await page.getByRole("button", { name: "リスト表示" }).click();
  const rows = page.locator(".dictionaryTile");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.locator(".dictionaryListTarget").first()).toHaveText("example.com/notes");
  await expect(page.locator(".dictionaryTileIcon").first()).toHaveCSS("width", "16px");
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toHaveClass(/dictionaryTile--selected/);
  await page.setViewportSize({ width: 760, height: 520 });
  await rows.first().hover();
  await expect(page.locator(".dictionaryDestination")).toHaveText("example.com/notes");
  await expect(rows.nth(1)).toHaveClass(/dictionaryTile--selected/);
  await page.reload();
  await expect(page.locator(".dictionaryWindowShell")).toHaveAttribute("data-tile-size", "tiny");
  await expect(page.locator(".dictionaryWindowShell")).toHaveAttribute("data-view-mode", "list");
  await page.getByRole("button", { name: "タイル表示" }).click();
  await expect(page.locator(".dictionaryTileIcon").first()).toHaveCSS("width", "18px");
});

test("Dictionary crossfades both layouts during search and respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await prepare(page, withDictionaryItems(12));
  const search = page.getByRole("searchbox");
  await search.fill("フォーカス");
  await page.keyboard.press("ArrowDown");
  const selected = page.locator(".dictionarySearchResult--selected");
  await expect(selected).toHaveCount(1);
  const id = await selected.getAttribute("id");
  expect(id).toBeTruthy();
  await page.evaluate(() => {
    document.addEventListener("animationstart", event => {
      if (event.animationName === "dictionary-layout-in") document.body.dataset.entered = "yes";
    });
  });
  await page.getByRole("button", { name: "リスト表示" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-entered", "yes");
  await expect(search).toBeFocused();
  await expect(selected).toHaveAttribute("id", id!);
  await expect(selected).toBeInViewport();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "タイル表示" }).click();
  await expect(page.locator(".dictionaryWindowShell")).toHaveAttribute("data-view-mode", "tile");
  await expect(search).toBeFocused();
  await expect(selected).toHaveAttribute("id", id!);
  expect(await page.evaluate(() => document.getAnimations().some(a =>
    a instanceof CSSAnimation && a.animationName.startsWith("dictionary-layout-")
  ))).toBe(false);
});

test("a blank dictionary offers registration, an empty search only offers guidance", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 300 });
  await installTauriMock(page, withDictionaryItems(0), "dictionary");
  await page.goto("/?view=dictionary");
  const body = page.locator(".dictionaryWindowBody");
  const add = body.getByRole("button", { name: "辞書に登録" });
  await expect(add).toBeVisible();
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.getByRole("searchbox").fill("登録なし");
  await expect(body.getByText("一致する項目がありません")).toBeVisible();
  await expect(add).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(add).toBeInViewport({ ratio: 1 });
  await add.press("Enter");
  await expect(page.getByRole("dialog", { name: "辞書に登録" })).toBeVisible();
});

test("Dictionary registration keeps a failed draft, then adds it once to this page only", async ({ page }) => {
  await prepare(page, withDictionaryItems(3));
  await page.getByRole("tab", { name: /ツール/ }).click();
  await page.getByRole("button", { name: "辞書に登録", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "辞書に登録" });
  const save = dialog.getByRole("button", { name: "登録", exact: true });
  await dialog.locator(".textInput").first().fill("資料を読む");
  await dialog.locator(".actionRow select").selectOption("open_url");
  await dialog.locator(".actionRow input").fill("https://example.com/read");
  type QaWindow = Window & {
    __LIFE_LAUNCHER_VISUAL_QA__: {
      setSaveConfigFailure: (failed: boolean) => void;
      currentConfig: () => AppConfig;
    };
  };
  const fail = (value: boolean) => page.evaluate(
    failed => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(failed), value,
  );
  const config = () => page.evaluate(() => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig());
  await fail(true);
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("保存できません");
  expect((await config()).buttons).toHaveLength(3);
  await fail(false);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".dictionaryTile--selected")).toContainText("資料を読む");
  await expect(page.locator(".dictionaryTile--selected")).toBeFocused();
  const saved = await config();
  expect(saved.buttons).toHaveLength(4);
  expect(saved.buttons[3]).toMatchObject({ showInSidebar: false, showInOverlay: true, overlayPageId: "tools" });
  expect(saved.dictionaryOrder).toEqual(saved.buttons.map(button => button.id));
});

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
