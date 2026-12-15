import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 D3 (利用者 2026-12-10 23:36): Ctrl+click on an item opens it and leaves the dictionary
// open, and the item's menu has 「新しいウィンドウで開く」, which does the same. The opened window
// taking the focus does not close the dictionary either; after the dictionary is used again, a
// focus going away closes it as before.

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
    emit: (event: string, payload?: unknown) => void;
    setExecuteMode: (mode: "success" | "failure" | "delayed") => void;
    resolveExecuteActions: () => void;
  };
};

const calls = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === name,
      ).length,
    command,
  );

const emit = (page: Page, event: string, payload: unknown = null) =>
  page.evaluate(
    ([name, value]) => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.emit(name as string, value),
    [event, payload] as const,
  );

async function openDictionary(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, createPublicFixture(), "dictionary");
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await expect(page.locator(".dictionaryTile").first()).toBeVisible();
  await emit(page, "dictionary-shown");
}

/** The opened window takes the focus, a moment later. */
async function focusGoesAway(page: Page) {
  await emit(page, "tauri://blur");
  await page.clock.runFor(100);
}

test("v1.8.0 D3 a plain click opens the item and closes the dictionary (as before)", async ({
  page,
}) => {
  await openDictionary(page);
  await page.locator(".dictionaryTile").first().click();
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
});

const closeMotions = (page: Page) =>
  page.evaluate(() =>
    (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
      .filter((call) => call.command === "set_dictionary_window_motion")
      .map((call) => call.args.instant),
  );

test("a launch taking focus before its result hides the dictionary once without a fade", async ({ page }) => {
  await openDictionary(page);
  await page.evaluate(() => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setExecuteMode("delayed"));
  await page.locator(".dictionaryTile").first().click();
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await page.clock.runFor(1_000);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);
  await page.evaluate(() => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.resolveExecuteActions());
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  expect(await closeMotions(page)).toEqual([true]);
});

test("Esc clears the query first and closes instantly, while the close button keeps its fade", async ({ page }) => {
  await openDictionary(page);
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await search.fill("サンプル");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  expect(await closeMotions(page)).toEqual([]);
  await search.press("Escape");
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  expect(await closeMotions(page)).toEqual([true]);
  await emit(page, "dictionary-shown");
  await page.getByRole("button", { name: "辞書ウィンドウを閉じる" }).click();
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(2);
  expect(await closeMotions(page)).toEqual([true, false]);
});

test("v1.8.0 D3 Ctrl+click opens the item and leaves the dictionary open", async ({ page }) => {
  await openDictionary(page);
  const tiles = page.locator(".dictionaryTile");
  await tiles.nth(0).click({ modifiers: ["Control"] });
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  // Back in the dictionary, another Ctrl+click: still open.
  await emit(page, "tauri://focus");
  await tiles.nth(1).click({ modifiers: ["Control"] });
  await expect.poll(() => calls(page, "execute_actions")).toBe(2);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  // Used again without Ctrl, a focus going away closes it as before.
  await emit(page, "tauri://focus");
  await page.getByRole("searchbox", { name: "辞書を検索" }).click();
  await focusGoesAway(page);
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  expect(await closeMotions(page)).toEqual([false]);
});

test("v1.8.0 D3 「新しいウィンドウで開く」 in the item's menu opens it and leaves the dictionary open", async ({
  page,
}) => {
  await openDictionary(page);
  await page.locator(".dictionaryTile").first().click({ button: "right" });
  const menu = page.getByRole("menu", { name: "辞書の操作メニュー" });
  const item = menu.getByRole("menuitem", { name: /新しいウィンドウで開く/ });
  await expect(menu.getByRole("menuitem").first()).toHaveText(/新しいウィンドウで開く/);
  await item.click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);
});

test("v1.8.0 D3 the search results and the keys: Ctrl+click and Ctrl+Enter leave it open, Enter closes", async ({
  page,
}) => {
  await openDictionary(page);
  const search = page.getByRole("searchbox", { name: "辞書を検索" });
  await search.fill("サンプル");
  const results = page.locator(".dictionarySearchResult");
  await expect(results.first()).toBeVisible();

  await results.first().click({ modifiers: ["Control"] });
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  await emit(page, "tauri://focus");
  await search.focus();
  await search.press("ArrowDown");
  await search.press("Control+Enter");
  await expect.poll(() => calls(page, "execute_actions")).toBe(2);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  await emit(page, "tauri://focus");
  await search.press("Enter");
  await expect.poll(() => calls(page, "execute_actions")).toBe(3);
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
});

test("v1.8.0 D3 Ctrl+Enter on a tile leaves the dictionary open", async ({ page }) => {
  await openDictionary(page);
  await page.locator(".dictionaryTile").first().focus();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await focusGoesAway(page);
  expect(await calls(page, "plugin:window|hide")).toBe(0);
});

test("v1.8.0 D3 a Ctrl+click that fails to open keeps the usual close on a focus going away", async ({
  page,
}) => {
  await openDictionary(page);
  await page.evaluate(() =>
    (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setExecuteMode("failure"),
  );
  await page
    .locator(".dictionaryTile")
    .first()
    .click({ modifiers: ["Control"] });
  await expect.poll(() => calls(page, "execute_actions")).toBe(1);
  await expect(page.getByText("Public demo mock: action failed")).toBeVisible();
  await focusGoesAway(page);
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
});
