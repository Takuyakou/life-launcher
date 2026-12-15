import { expect, test, type Page, type Locator } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.6.6 (利用者 2026-12-07): the empty Do Now offers "まとめて取り込む", every empty box reacts to the
// pointer like the victory bar, the top bar's empty area opens the window's own menu, and the
// WebView's own right-click menu only stays where it is useful (typing and selected text).

type Control = {
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  setMainWindowState: (state: {
    visible: boolean;
    minimized: boolean;
    focused: boolean;
    maximized: boolean;
  }) => void;
};

const ACCENT = "rgb(231, 185, 77)";
const LINE = "rgb(74, 70, 57)";

async function prepare(page: Page, fixture: VisualQaFixture) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

function emptyFixture(keepWishes = false): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.config.projects = [];
  if (!keepWishes) fixture.config.inbox = [];
  fixture.config.today.items = [];
  fixture.doNowCandidates = [];
  return fixture;
}

async function windowCalls(page: Page, command: string): Promise<number> {
  return page.evaluate(
    (name) =>
      (
        window as typeof window & { __LIFE_LAUNCHER_VISUAL_QA__: Control }
      ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(({ command }) => command === name).length,
    command,
  );
}

/** A point of the top bar where a press drags the window (the header itself, not a child). */
async function topBarDragPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>("header.topBar");
    if (!header) return null;
    const rect = header.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    for (let x = rect.left + 4; x < rect.right - 4; x += 4) {
      const hit = document.elementFromPoint(x, y);
      if (hit === header) return { x, y };
    }
    return null;
  });
  if (!point) throw new Error("no empty point in the top bar");
  return point;
}

/** Fires a right-click on the element and tells whether anything prevented the WebView's menu. */
async function nativeMenuPrevented(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((target) => {
    const element = document.querySelector(target);
    if (!element) throw new Error(`missing ${target}`);
    const rect = element.getBoundingClientRect();
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left + Math.min(4, rect.width / 2),
      clientY: rect.top + Math.min(4, rect.height / 2),
    });
    return !element.dispatchEvent(event);
  }, selector);
}

test("with wishes but no projects the empty Do Now puts the primary action before the secondary import", async ({ page }) => {
  await prepare(page, emptyFixture(true));

  const empty = page.locator(".doNowEmpty");
  const importButton = empty.getByRole("button", { name: "まとめて取り込む" });
  const addButton = empty.getByRole("button", { name: "プロジェクトを追加" });
  await expect(importButton).toHaveClass(/mainActionButton--neutral/);
  await expect(empty.locator(".landscape")).toBeVisible();
  await expect(addButton).toHaveClass(/mainActionButton--gold/);
  const [importBox, addBox] = await Promise.all([importButton.boundingBox(), addButton.boundingBox()]);
  expect(importBox && addBox).toBeTruthy();
  expect(addBox!.x + addBox!.width).toBeLessThan(importBox!.x);
  expect(Math.abs(importBox!.y - addBox!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(importBox!.height - addBox!.height)).toBeLessThanOrEqual(1);

  await importButton.click();
  await expect(page.getByRole("dialog", { name: "まとめて取り込む" })).toBeVisible();
});

test("a project without a next step also offers まとめて取り込む next to 次の一手を設定", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.projects.forEach((project) => {
    project.weeklyFocus = undefined;
    project.nextStep = undefined;
  });
  fixture.config.inbox = [];
  fixture.config.today.items = [];
  fixture.doNowCandidates = [];
  await prepare(page, fixture);

  const empty = page.locator(".doNowEmpty");
  await expect(empty.getByRole("button", { name: "まとめて取り込む" })).toBeVisible();
  await expect(page.locator(".todayEmptyState")).toContainText("やりたいことを入力して始められます");
  await expect(empty.getByRole("button", { name: "次の一手を設定" })).toHaveClass(
    /mainActionButton--gold/,
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const name of ["次の一手を設定", "まとめて取り込む"]) {
    const button = empty.getByRole("button", { name, exact: true });
    const scale = () => button.evaluate((el) =>
      new DOMMatrix(getComputedStyle(el, "::after").transform).a,
    );
    expect(await scale()).toBe(0);
    await button.hover();
    await expect.poll(scale).toBe(1);
    const line = await button.evaluate((el) => {
      const style = getComputedStyle(el, "::after");
      return [style.height, style.transitionDuration, style.backgroundColor === getComputedStyle(el).color];
    });
    expect(line).toEqual(["2px", "0.15s", true]);
    await page.mouse.move(2, 990);
    await expect.poll(scale).toBe(0);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const button of await empty.locator(".doNowEmptyActions button").all()) {
    expect(await button.evaluate((el) => getComputedStyle(el, "::after").transitionDuration)).toBe("0s");
  }
});

test("empty Do Now, Today and project boxes turn gold and lift 1px under the pointer, like the victory bar", async ({ page }) => {
  await prepare(page, emptyFixture(true));
  const boxes = [
    page.locator(".doNowEmpty"),
    page.locator(".todayEmptyState .emptyEntry"),
    page.locator(".projectsBand .emptyEntry"),
  ];
  for (const box of boxes) {
    await checkHover(page, box);
  }
});

test("empty project card opens from its margin in a narrow home", async ({ page }) => {
  const fixture = emptyFixture(true);
  fixture.config.buttons = [];
  await prepare(page, fixture);
  await page.setViewportSize({ width: 860, height: 560 });
  const add = page.locator(".projectsBand .emptyEntry");
  await expect(add).toHaveAccessibleName("プロジェクトを追加");
  await add.click({ position: { x: 12, y: 14 } });
  await expect(page.getByRole("dialog", { name: "プロジェクトを追加" })).toBeVisible();
});

test("the empty wishlist also responds to hover", async ({ page }) => {
  await prepare(page, emptyFixture());
  await page.locator(".wishlistTab").click();
  // Avoid scrolling the still-clipped SectionCollapse instead of the list.
  await expect(page.locator(".inboxBand > div")).toHaveCSS("overflow", "visible");
  await checkHover(page, page.locator(".inboxBand .emptyEntry"));
  await page.locator(".inboxBand .emptyEntry").click({ position: { x: 12, y: 14 } });
  await expect(page.getByRole("dialog", { name: "やりたいことを追加" })).toBeVisible();
});

async function checkHover(page: Page, box: Locator) {
  await box.scrollIntoViewIfNeeded();
  await expect(box).toHaveCSS("border-top-color", LINE);
  await expect(box).toHaveCSS("transform", "none");
  const rect = await box.boundingBox();
  if (!rect) throw new Error("empty box is missing");
  // Hit the empty margin after layout settles, away from the label and icon.
  await box.hover({ position: { x: rect.width - 12, y: 8 } });
  await expect(box).toHaveCSS("border-top-color", ACCENT);
  await expect(box).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, -1)");
  await expect
    .poll(() => box.evaluate((element) => getComputedStyle(element).backgroundColor))
    .not.toBe("rgb(33, 31, 26)");
  await page.mouse.move(2, 990);
  await expect(box).toHaveCSS("border-top-color", LINE);
  await expect(box).toHaveCSS("transform", "none");
}

test("the whole empty Today card opens the picker and keeps a single keyboard target", async ({ page }) => {
  await prepare(page, emptyFixture(true));
  const card = page.locator(".todayEmptyState");
  await expect(card).toContainText("次の一手・やりたいことから、3件まで");
  const action = card.getByRole("button", { name: "今日やるものを選ぶ", exact: true });
  const dialog = page.getByRole("dialog", { name: "今日やるものを選ぶ", exact: true });
  await expect(card.getByRole("button")).toHaveCount(1);
  for (const target of [card.locator("strong"), card.locator(".emptyEntryDetail"), card.locator(".todayCards"), card]) {
    await target.click(target === card ? { position: { x: 5, y: 8 } } : {});
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(action).toBeFocused();
  }
  await action.press("Enter");
  await expect(dialog).toBeVisible();
});

test("keyboard focus on an empty box's button keeps the box as it is", async ({ page }) => {
  await prepare(page, emptyFixture(true));
  await page.mouse.move(2, 990);
  const empty = page.locator(".todayEmptyState");
  const action = empty.getByRole("button", { name: "今日やるものを選ぶ" });
  await action.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await expect(action).toHaveCSS("border-top-color", ACCENT);
  await expect(empty).toHaveCSS("border-top-color", LINE);
  await expect(empty).toHaveCSS("transform", "none");
});

test("right-clicking the top bar's empty area opens the window menu", async ({ page }) => {
  await prepare(page, createPublicFixture());
  const point = await topBarDragPoint(page);

  await page.mouse.click(point.x, point.y, { button: "right" });
  const menu = page.getByRole("menu", { name: "操作メニュー" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText(["最小化", "最大化", "このアプリを閉じる"]);

  await menu.getByRole("menuitem", { name: "最小化" }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => windowCalls(page, "plugin:window|minimize")).toBe(1);

  await page.mouse.click(point.x, point.y, { button: "right" });
  await menu.getByRole("menuitem", { name: "最大化" }).click();
  await expect.poll(() => windowCalls(page, "plugin:window|toggle_maximize")).toBe(1);

  // While maximized the same item reads 元に戻す, like the button at the top right.
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveText(["最小化", "元に戻す", "このアプリを閉じる"]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("このアプリを閉じる sends the same close request as the close button", async ({ page }) => {
  await prepare(page, createPublicFixture());
  const point = await topBarDragPoint(page);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await page.getByRole("menuitem", { name: "このアプリを閉じる" }).click();
  await expect.poll(() => windowCalls(page, "plugin:window|close")).toBe(1);
  await expect.poll(() => windowCalls(page, "plugin:window|destroy")).toBe(0);
  await expect.poll(() => windowCalls(page, "plugin:window|hide")).toBe(0);
});

test("the menus the app already had still open where they did", async ({ page }) => {
  await prepare(page, createPublicFixture());
  const menu = page.getByRole("menu", { name: "操作メニュー" });

  // The brand at the left keeps its own menu (ボタン・グループの追加), not the window menu.
  await page.locator(".topBrandName").click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "ボタンを追加" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "このアプリを閉じる" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A sidebar button keeps its own menu.
  await page.locator(".sidebar .quickButton").first().click({ button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "このアプリを閉じる" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // A button in the top bar is not the empty area: no window menu there.
  await page.locator(".topSearchButton").click({ button: "right" });
  await expect(menu).toHaveCount(0);
});

test("the WebView menu stays only for typing and selected text", async ({ page }) => {
  await prepare(page, createPublicFixture());
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "v166-native-menu-probe";
    host.innerHTML =
      '<input id="v166-text" type="text" value="abc">' +
      '<textarea id="v166-area">abc</textarea>' +
      '<div id="v166-editable" contenteditable="true">abc</div>' +
      '<input id="v166-check" type="checkbox">' +
      '<p id="v166-plain">選べる文</p>';
    document.body.append(host);
  });

  // Nothing of the app there: the WebView menu (戻る・最新の情報に更新 ...) is not shown.
  expect(await nativeMenuPrevented(page, "#v166-plain")).toBe(true);
  expect(await nativeMenuPrevented(page, "#v166-check")).toBe(true);
  expect(await nativeMenuPrevented(page, "#do-now-title")).toBe(true);
  // Typing places keep cut / copy / paste.
  expect(await nativeMenuPrevented(page, "#v166-text")).toBe(false);
  expect(await nativeMenuPrevented(page, "#v166-area")).toBe(false);
  expect(await nativeMenuPrevented(page, "#v166-editable")).toBe(false);
  // Selected text keeps copy.
  await page.evaluate(() => {
    const paragraph = document.getElementById("v166-plain");
    if (!paragraph) return;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  expect(await nativeMenuPrevented(page, "#v166-plain")).toBe(false);
});

// 利用者 2026-12-07 22:13: after closing and opening 今日の3件, the gold frame's top line was cut off.
// The section body stayed overflow: hidden once it had been closed and opened again.
for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a section opened again shows the whole hover frame (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await prepare(page, emptyFixture(true));
    const box = page.locator(".todayEmptyState .emptyEntry");
    const disclosure = page.locator(".todaySectionDisclosure");
    await disclosure.click();
    await expect(box).toHaveCount(0);
    await disclosure.click();
    await expect(box).toBeVisible();
    // The body clips only while it moves.
    await expect
      .poll(() => box.evaluate((node) => getComputedStyle(node.closest(".todayGridRegion")!.parentElement!).overflow))
      .toBe("visible");

    const rect = (await box.boundingBox())!;
    await page.mouse.move(rect.x + rect.width - 12, rect.y + 30);
    await expect(box).toHaveCSS("border-top-color", ACCENT);
    await expect(box).toHaveCSS("transform", reducedMotion === "reduce" ? "none" : "matrix(1, 0, 0, 1, 0, -1)");
    // The upper edge belongs to the visible button in both motion modes.
    const topLineIsBox = await box.evaluate((node) => {
      const now = node.getBoundingClientRect();
      const hit = document.elementFromPoint(now.left + now.width / 2, now.top + 0.5);
      return hit === node;
    });
    expect(topLineIsBox).toBe(true);
  });
}

test("the search box with nothing to list has no empty strip under it", async ({ page }) => {
  await prepare(page, emptyFixture());
  await page.keyboard.press("Control+f");
  const palette = page.getByRole("dialog", { name: "検索" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await expect(palette.locator(".searchPaletteList")).toBeHidden();
  await expect(palette.locator(".searchPaletteEmpty")).toHaveCount(0);
  await expect(palette.locator(".searchPaletteInputRow")).toHaveCSS(
    "border-bottom-color",
    "rgba(0, 0, 0, 0)",
  );
  // The palette is the input row and its own 1px border, nothing below.
  const paletteBox = (await palette.boundingBox())!;
  const rowBox = (await palette.locator(".searchPaletteInputRow").boundingBox())!;
  expect(Math.abs(paletteBox.height - rowBox.height - 2)).toBeLessThanOrEqual(1);

  // A word that matches nothing says so in one line.
  await input.fill("zzzz");
  await expect(palette.locator(".searchPaletteEmpty")).toHaveText("一致するものはありません");
  await expect(palette.locator(".searchPaletteList")).toBeHidden();
});

test("the search box with results keeps its list and divider", async ({ page }) => {
  await prepare(page, createPublicFixture());
  await page.keyboard.press("Control+f");
  const palette = page.getByRole("dialog", { name: "検索" });
  await expect(palette.getByRole("listbox")).toBeVisible();
  await expect(palette.getByRole("combobox")).toHaveAttribute("aria-expanded", "true");
  await expect(palette.locator(".searchPaletteEmpty")).toHaveCount(0);
  await expect(palette.locator(".searchPaletteInputRow")).not.toHaveCSS(
    "border-bottom-color",
    "rgba(0, 0, 0, 0)",
  );
});
