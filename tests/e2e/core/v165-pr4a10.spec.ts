import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 4a.10: what the owner saw when moving around the main screen with the arrow keys.
// 1 A keyboard-focused Next Step row cut its Enter hint to "En" and pushed the … to a second line.
// 2 The focus ring of the first sidebar group heading was cut at the top by the scrolling list.

async function open(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 860 });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
}

test("V165-PR4a.10 1 a focused Next Step row shows the whole Enter hint and keeps … on its line", async ({
  page,
}) => {
  await open(page);
  const row = page.locator(".nextStepRow").first();
  const menu = row.locator(".nextStepRegionMenu");
  await expect(menu).toBeVisible();
  const menuTopBefore = (await menu.boundingBox())!.y;

  // A key first, so the focus counts as keyboard focus (:focus-visible), as with the arrows.
  await page.keyboard.press("Shift");
  await row.focus();
  const hint = row.locator(".rowKeyHint");
  await expect(hint).toBeVisible();
  const measured = await row.evaluate((element) => {
    const key = element.querySelector<HTMLElement>(".rowKeyHint")!;
    const dots = element.querySelector<HTMLElement>(".nextStepRegionMenu")!;
    const keyBox = key.getBoundingClientRect();
    const dotsBox = dots.getBoundingClientRect();
    return {
      shown: keyBox.width,
      needed: key.scrollWidth,
      keyRight: keyBox.right,
      dotsLeft: dotsBox.left,
      dotsTop: dotsBox.top,
    };
  });
  expect(measured.shown).toBeGreaterThanOrEqual(measured.needed - 0.5);
  expect(measured.keyRight).toBeLessThanOrEqual(measured.dotsLeft);
  // The menu may move by one rounded pixel when the row takes focus (seen on the CI runner).
  // A wrapped line would move it by a whole line, so under 2px still catches the wrap.
  expect(Math.abs(measured.dotsTop - menuTopBefore)).toBeLessThan(2);
});

test("V165-PR4a.10 2 the first sidebar group heading's focus ring is not cut by the list", async ({
  page,
}) => {
  await open(page);
  const heading = page.locator(".quickGroupHeader").first();
  await page.keyboard.press("Shift");
  await heading.focus();
  await expect(heading).toHaveCSS("outline-style", "solid");
  const room = await heading.evaluate((element) => {
    const list = element.closest<HTMLElement>(".quickList")!;
    const style = getComputedStyle(element);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const box = element.getBoundingClientRect();
    const clip = list.getBoundingClientRect();
    return {
      top: box.top - ring - clip.top,
      left: box.left - ring - clip.left,
      bottom: clip.bottom - (box.bottom + ring),
    };
  });
  expect(room.top).toBeGreaterThanOrEqual(0);
  expect(room.left).toBeGreaterThanOrEqual(0);
});
