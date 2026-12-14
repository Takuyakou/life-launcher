import { expect, test, type Locator, type Page } from "@playwright/test";
import { pauseClock } from "../support/clock";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import { waitForAnimations, waitForStableRects } from "../support/helpers";

// v1.6.5 PR 3.6: the app's own tooltip replaces the Windows tooltip (`title`).
// It shows 0.5s after the pointer rests, at once when moving straight to the next one, on a
// keyboard move but not on a focus the app moves by itself, stays while hovered, and hides on
// leave, press and Esc. It only says what the screen does not already say.

const LONG_WISH =
  "週末に、気になっていたカフェで英語の本を1章読んで、知らなかった言い回しを3つ書き出して、" +
  "帰りの電車でもう一度声に出して読み、最後にノートへ今日の感想を一行だけ書いておく";

async function prepare(
  page: Page,
  options: {
    width?: number;
    height?: number;
    fixture?: VisualQaFixture;
    expandWishlist?: boolean;
  } = {},
) {
  const fixture = options.fixture ?? createPublicFixture();
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: options.width ?? 1366, height: options.height ?? 768 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  if (options.expandWishlist) {
    // Open the band while the clock still runs, so its open motion finishes.
    const disclosure = page.locator(".wishlistTab").first();
    if ((await disclosure.getAttribute("aria-selected")) !== "true") await disclosure.click();
    await expect(page.locator(".inboxBand .inboxItemText").first()).toBeVisible();
    await waitForStableRects(page, [".inboxBand"]);
  }
  await pauseClock(page);
}

const tooltip = (page: Page) => page.locator("#app-tooltip");

/** Scrolls the target into view and waits for the scroll event that hides the tooltip. */
async function scrollIntoViewAndSettle(target: Locator) {
  await target.evaluate(
    (node) =>
      new Promise<void>((resolve) => {
        const scrollers: Element[] = [];
        for (let el = node.parentElement; el; el = el.parentElement) scrollers.push(el);
        const position = (el: Element) => `${el.scrollTop},${el.scrollLeft}`;
        const before = scrollers.map(position);
        const finish = () => {
          document.removeEventListener("scroll", finish, true);
          resolve();
        };
        document.addEventListener("scroll", finish, true);
        node.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (scrollers.every((el, index) => position(el) === before[index])) finish();
      }),
  );
}

async function restOn(page: Page, target: Locator) {
  // Scrolling hides the tooltip, so scroll first and let that scroll end before resting on it.
  await scrollIntoViewAndSettle(target);
  await target.hover();
  await page.clock.runFor(499);
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(tooltip(page)).toBeVisible();
}

test("V165-PR3.6 1 no element in the main window asks for the Windows tooltip", async ({
  page,
}) => {
  await prepare(page);
  expect(await page.locator("[title]").count()).toBe(0);
});

test("V165-PR3.6 2 an icon-only button shows after 0.5s below it, in the menu colours", async ({
  page,
}) => {
  await prepare(page);
  const power = page.getByRole("button", { name: "Windows自動起動" });
  await restOn(page, power);
  await expect(tooltip(page)).toHaveText("Windows自動起動: OFF");
  await expect(tooltip(page)).toHaveAttribute("role", "tooltip");
  await expect(tooltip(page)).toHaveCSS("background-color", "rgb(41, 38, 31)");
  await expect(tooltip(page)).toHaveCSS("border-top-color", "rgb(74, 70, 57)");
  await expect(tooltip(page)).toHaveCSS("font-size", "12px");
  await expect(power).toHaveAttribute("aria-describedby", "app-tooltip");
  // Measure after the 120ms appear motion (it starts 3px higher) has ended.
  await waitForAnimations(tooltip(page));
  const [button, tip] = await Promise.all([power.boundingBox(), tooltip(page).boundingBox()]);
  const gap = tip!.y - (button!.y + button!.height);
  expect(gap).toBeGreaterThanOrEqual(6.5);
  expect(gap).toBeLessThanOrEqual(8);
  expect(Math.abs(tip!.x + tip!.width / 2 - (button!.x + button!.width / 2))).toBeLessThanOrEqual(
    1,
  );
  // It stays while the pointer stays (no 10 second limit).
  await page.clock.runFor(15_000);
  await expect(tooltip(page)).toBeVisible();
  // Leaving hides it and gives the button its description back.
  await page.mouse.move(5, 400);
  await expect(tooltip(page)).toHaveCount(0);
  await expect(power).not.toHaveAttribute("aria-describedby");
});

test("the minute picker and start arrow share one underline and each wait for their hint", async ({ page }) => {
  await prepare(page);
  const timer = page.locator(".normalMinutes");
  const line = () => timer.evaluate(el => {
    const style = getComputedStyle(el, "::after");
    return new DOMMatrix(style.transform).a * parseFloat(style.width);
  });
  const width = await timer.evaluate(el => el.clientWidth - 24);
  for (const [selector, message] of [
    [".minuteAdjust", "上下ドラッグで分数変更"],
    [".doNowStartSecondary", "通常タイマーで開始"],
    [".minuteAdjust", "上下ドラッグで分数変更"],
  ] as const) {
    await timer.locator(selector).hover();
    await page.clock.runFor(499);
    await expect(tooltip(page)).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(tooltip(page)).toHaveText(message);
    await expect(tooltip(page)).not.toHaveClass(/appTooltip--quick/);
    await expect.poll(line).toBeCloseTo(width, 0);
  }
  await page.mouse.move(5, 400);
  await expect.poll(line).toBe(0);
});

test("V165-PR3.6 3 moving straight to the next button shows it at once, without the fade", async ({
  page,
}) => {
  await prepare(page);
  await restOn(page, page.getByRole("button", { name: "最小化" }));
  await page.getByRole("button", { name: "最大化" }).hover();
  await expect(tooltip(page)).toHaveText("最大化");
  await expect(tooltip(page)).toHaveClass(/appTooltip--quick/);
  // After a pause longer than 0.3s, the next one waits the full 0.5s again.
  await page.mouse.move(5, 400);
  await page.clock.runFor(400);
  await page.getByRole("button", { name: "閉じる", exact: true }).hover();
  await page.clock.runFor(499);
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(tooltip(page)).toHaveText("閉じる");
  // The window's right edge: it stays 8px inside it.
  const box = (await tooltip(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1366 - 8 + 0.5);
});

test("V165-PR3.6 4 a press hides it and it stays hidden on that element until the pointer leaves", async ({
  page,
}) => {
  await prepare(page);
  const power = page.getByRole("button", { name: "Windows自動起動" });
  await restOn(page, power);
  await power.dispatchEvent("pointerdown");
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(2_000);
  await expect(tooltip(page)).toHaveCount(0);
  await page.mouse.move(5, 400);
  await restOn(page, power);
});

test("V165-PR3.6 5 a keyboard move shows it, a focus the app moves does not, Esc hides it", async ({
  page,
}) => {
  await prepare(page);
  const search = page.locator(".topSearchButton");
  const power = page.getByRole("button", { name: "Windows自動起動" });
  // A focus the app moves by itself: no tooltip.
  await power.evaluate((node) => (node as HTMLElement).focus());
  await page.clock.runFor(2_000);
  await expect(tooltip(page)).toHaveCount(0);
  // Tab from the search onto the power button.
  await search.evaluate((node) => (node as HTMLElement).focus());
  await page.keyboard.press("Tab");
  await expect(power).toBeFocused();
  await page.clock.runFor(499);
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(tooltip(page)).toHaveText("Windows自動起動: OFF");
  // Esc hides it, and it does not come back while the focus stays.
  await page.keyboard.press("Escape");
  await expect(tooltip(page)).toHaveCount(0);
  await page.clock.runFor(2_000);
  await expect(tooltip(page)).toHaveCount(0);
  await expect(power).toBeFocused();
});

test("V165-PR3.6 6 cut-off text shows whole; text that fits shows nothing", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.inbox[0] = { ...fixture.config.inbox[0], text: LONG_WISH };
  await prepare(page, { fixture, expandWishlist: true });
  const wishlist = page.locator(".inboxBand");
  const longText = wishlist.locator(".inboxItemText", { hasText: "週末に、気になっていた" });
  const shortText = wishlist.locator(".inboxItemText", { hasText: "週末に試すアイデア" });
  await expect(longText).toBeVisible();
  expect(await longText.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  await restOn(page, longText);
  await expect(tooltip(page)).toHaveText(LONG_WISH);
  const box = (await tooltip(page).boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(320.5);
  await page.mouse.move(5, 400);
  await page.clock.runFor(1_000);
  await shortText.hover();
  await page.clock.runFor(1_000);
  await expect(tooltip(page)).toHaveCount(0);
});

test("V165-PR3.6 7 a button whose words are on screen has no tooltip; one with a shortcut shows only the key", async ({
  page,
}) => {
  await prepare(page);
  await page.locator(".nextStepHeaderAdd--project").hover();
  await page.clock.runFor(1_000);
  await expect(tooltip(page)).toHaveCount(0);
  await page.mouse.move(5, 400);
  await page.clock.runFor(1_000);
  const edit = page.locator(".nextStepRowAction--change").first();
  await restOn(page, edit);
  await expect(tooltip(page).locator(".appTooltipKey")).toHaveText("F2");
  await expect(tooltip(page).locator(".appTooltipText")).toHaveCount(0);
});

test("V165-PR3.6 8 the top bar words get a tooltip only while they are hidden", async ({
  page,
}) => {
  await prepare(page, { width: 1366 });
  const settings = page.getByRole("button", { name: "設定を開く" });
  await expect(settings.locator(".viewToggleButtonLabel")).toBeVisible();
  await settings.hover();
  await page.clock.runFor(1_000);
  await expect(tooltip(page)).toHaveCount(0);
  await page.mouse.move(5, 400);
  await page.setViewportSize({ width: 860, height: 680 });
  await expect(page.locator(".topBar")).toHaveAttribute("data-top-menu-labels", "2");
  await expect(settings.locator(".viewToggleButtonLabel")).toBeHidden();
  await page.clock.runFor(1_000);
  await restOn(page, settings);
  await expect(tooltip(page)).toHaveText("設定を開く");
});

test("V165-PR3.6 9 with reduced motion it appears without the fade", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await prepare(page);
  await restOn(page, page.getByRole("button", { name: "Windows自動起動" }));
  expect(await tooltip(page).evaluate((node) => node.getAnimations().length)).toBe(0);
});
