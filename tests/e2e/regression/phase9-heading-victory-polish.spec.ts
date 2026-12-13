import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// P9-14: section bar spacing / text / frame, one square per keyboard focus, and the empty victory bar.

type Display = "standard" | "large" | "xlarge";
const DISPLAYS: Display[] = ["standard", "large", "xlarge"];

const BARS = [
  ".todaySectionBar",
  ".sourceTabs",
];

async function open(page: Page, fixture: VisualQaFixture, display: Display = "standard") {
  fixture.config.settings.mainDisplaySize = display;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1080, height: 680 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await expect(page.locator(".doNowBand")).toBeVisible();
}

function emptyVictory(): VisualQaFixture {
  const fixture = createFullTodayFixture();
  fixture.config.today.victory.text = "";
  fixture.config.today.victory.done = false;
  return fixture;
}

const token = (page: Page, name: string) =>
  page.evaluate((tokenName) => {
    const probe = document.createElement("div");
    probe.style.setProperty("color", `var(${tokenName})`);
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, name);

for (const display of DISPLAYS) {
  test(`P9-14 the summary and tab labels use consistent typography (${display})`, async ({ page }) => {
    await open(page, createFullTodayFixture(), display);
    const size = { standard: "12px", large: "13px", xlarge: "14px" }[display];
    const muted = await token(page, "--text-muted-readable");
    const description = page.locator(".todaySectionDescription");
    await expect(description).toHaveCSS("font-size", size);
    await expect(description).toHaveCSS("color", muted);
    await expect(description).toHaveCSS("font-weight", "400");
    const names = page.locator(".sourceTabs [role=tab]");
    await expect(names).toHaveCount(2);
    for (const name of await names.all()) {
      await expect(name).toHaveCSS("font-weight", "700");
      await expect(name).toHaveAccessibleName(/\d+件$/);
    }
    await expect(names.first()).toHaveCSS("font-size", await names.last().evaluate(el => getComputedStyle(el).fontSize));
  });
}

test("P9-14 the section bars are frameless and the lines between sections stay transparent", async ({ page }) => {
  await open(page, createFullTodayFixture());
  for (const selector of BARS) {
    const bar = page.locator(selector).first();
    await page.mouse.move(2, 2);
    await expect(bar, selector).toHaveCSS("border-top-width", "0px");
    await bar.hover();
    // P10-14d (M4): the frame stays gone on hover; only the background changes.
    await expect(bar, `${selector} hover`).toHaveCSS("border-top-width", "0px");
  }
  for (const selector of [".doNowBand", ".projectsBand"]) {
    await expect(page.locator(selector).first(), selector).toHaveCSS("border-top-width", "0px");
  }
});

/** Moves keyboard focus onto the element so that :focus-visible matches (Shift+Tab then Tab). */
async function keyboardFocus(page: Page, target: ReturnType<Page["locator"]>) {
  await target.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}

test("P9-14 keyboard focus on a bar's toggle shows one square: the bar's ring only", async ({ page }) => {
  await open(page, createFullTodayFixture());
  const today = page.locator(".todaySectionDisclosure");
  await keyboardFocus(page, today);
  await expect(page.locator(".todaySectionBar")).toHaveCSS("outline-style", "solid");
  await expect(today).toHaveCSS("outline-style", "none");
  const list = page.locator("#listToggle");
  await keyboardFocus(page, list);
  await expect(list).toHaveCSS("outline-style", "solid");
  await expect(page.locator(".listToolbar")).toHaveCSS("outline-style", "none");
});

test("P9-14 keyboard focus on a button inside a bar rings that button only", async ({ page }) => {
  await open(page, createFullTodayFixture());
  for (const name of [/^次の一手 /, /^やりたいこと /]) {
    await page.getByRole("tab", { name }).click();
    for (const buttonSelector of [".listToolbar .sectionAddButton", ".listToolbar .sectionMenuButton"]) {
    const barSelector = ".listToolbar";
    const button = page.locator(buttonSelector).first();
    await keyboardFocus(page, button);
    await expect(button, buttonSelector).toHaveCSS("outline-style", "solid");
    await expect(page.locator(barSelector).first(), `${barSelector} has no ring`).toHaveCSS("outline-style", "none");
    }
  }
});

const GOLD = "rgb(231, 185, 77)";
const LIFT = "matrix(1, 0, 0, 1, 0, -1)";
const RESTING_BORDER = "rgba(0, 0, 0, 0)";

const bar = (page: Page) =>
  page.locator(".victoryBar").evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopColor, background: style.backgroundColor, transform: style.transform };
  });

test("P9-14 an empty victory bar starts focused without a ring and without lighting up", async ({ page }) => {
  await open(page, emptyVictory());
  const text = page.locator(".victoryTextButton");
  await expect(text).toBeFocused();
  await expect(text).toHaveCSS("outline-style", "none");
  await expect.poll(() => bar(page)).toMatchObject({ border: RESTING_BORDER, transform: "none" });
  expect((await bar(page)).background).not.toBe("rgba(231, 185, 77, 0.08)");
  // Enter starts the input as before.
  await page.keyboard.press("Enter");
  await expect(page.locator(".victoryInput")).toBeFocused();
});

test("P9-14 / P95-01 an empty victory bar reacts to the mouse with its frame only, never its text", async ({ page }) => {
  await open(page, emptyVictory());
  const text = page.locator(".victoryTextButton");
  const resting = await text.evaluate((element) => getComputedStyle(element).color);
  await text.hover();
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
  expect(await text.evaluate((element) => getComputedStyle(element).color)).toBe(resting);
  await page.mouse.move(2, 2);
  await expect.poll(() => bar(page)).toMatchObject({ border: RESTING_BORDER, transform: "none" });
  await page.locator(".victoryIcon").hover();
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
});

test("P9-14 keyboard use on an empty victory bar shows the ring, still without lighting up", async ({ page }) => {
  await open(page, emptyVictory());
  const text = page.locator(".victoryTextButton");
  await expect(text).toBeFocused();
  await expect(text).toHaveCSS("outline-style", "none");
  // The first key press after the automatic focus brings the ring.
  await page.keyboard.press("Shift");
  await expect(text).toHaveCSS("outline-style", "solid");
  await expect(text).toHaveCSS("outline-width", "2px");
  await expect.poll(() => bar(page)).toMatchObject({ border: RESTING_BORDER, transform: "none" });
  // Coming back with Tab also shows the ring.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(text).toBeFocused();
  await expect(text).toHaveCSS("outline-style", "solid");
  await expect.poll(() => bar(page)).toMatchObject({ border: RESTING_BORDER, transform: "none" });
});

test("P9-14 / P95-01 an empty victory bar being edited keeps the strong frame before and after the first character", async ({ page }) => {
  await open(page, emptyVictory());
  await expect(page.locator(".victoryTextButton")).toBeFocused();
  await page.keyboard.press("Enter");
  const input = page.locator(".victoryInput");
  await expect(input).toBeFocused();
  // Empty input: already strong, so the first character does not switch the frame.
  await page.mouse.move(2, 2);
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
  await page.keyboard.type("a");
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
  await page.keyboard.press("Backspace");
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
});

test("P9-14 an empty victory bar keeps its suggestion chips unchanged and unlit on focus", async ({ page }) => {
  await open(page, emptyVictory());
  await expect(page.locator(".victoryTextButton")).toBeFocused(); // the automatic focus lands first
  const chips = page.locator(".suggestionChip");
  await expect(chips).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".victoryInput")).toBeFocused();
  await expect(chips.first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(chips.first()).toBeFocused();
  await expect.poll(() => bar(page)).toMatchObject({ border: "rgba(231, 185, 77, 0.5)", transform: "none" });
});

test("P9-14 keyboard focus inside a filled victory bar leaves the frame alone", async ({ page }) => {
  await open(page, createFullTodayFixture());
  const checkbox = page.getByRole("checkbox", { name: "勝利条件を達成" });
  await keyboardFocus(page, checkbox);
  await expect(checkbox).toHaveCSS("outline-style", "solid");
  await expect.poll(() => bar(page)).toMatchObject({ border: "rgba(231, 185, 77, 0.5)", transform: "none" });
  const text = page.locator(".victoryTextButton");
  await keyboardFocus(page, text);
  await expect(text).toHaveCSS("outline-style", "solid");
  await expect.poll(() => bar(page)).toMatchObject({ border: "rgba(231, 185, 77, 0.5)", transform: "none" });
  // Editing: the input has no ring, so the frame is the one square.
  await page.keyboard.press("Enter");
  await expect(page.locator(".victoryInput")).toBeFocused();
  await expect.poll(() => bar(page)).toMatchObject({ border: GOLD, transform: LIFT });
});
