import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 3.5: with the 大 / 特大 display sizes the Do Now card briefly changed its horizontal
// padding on hover (17px/19px -> 32px) because a hover rule in 08-main-layout.css outranked the
// size rule in 06-completion-records.css. The card must keep its padding, and its title must not
// move, while the hover colour and the 1px lift still happen.

const SIZES = ["standard", "large", "xlarge"] as const;
type MainDisplaySize = (typeof SIZES)[number];

async function prepare(page: Page, size: MainDisplaySize) {
  const fixture = createPublicFixture();
  fixture.config.settings.mainDisplaySize = size;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowContent[data-project-color]")).toBeVisible();
}

function readCard(page: Page) {
  return page
    .locator(".doNowContent")
    .first()
    .evaluate((node) => {
      const style = getComputedStyle(node);
      const strong = node.querySelector(".doNowCopy > strong");
      const rect = strong?.getBoundingClientRect();
      return {
        paddingLeft: style.paddingLeft,
        paddingRight: style.paddingRight,
        strongX: rect ? Math.round(rect.x * 100) / 100 : null,
      };
    });
}

for (const size of SIZES) {
  test(`V165-PR3.5 the Do Now card keeps its padding and title position on hover (${size})`, async ({
    page,
  }) => {
    await prepare(page, size);

    const before = await readCard(page);
    expect(before.strongX, "the Do Now title is measurable").not.toBeNull();

    await page.locator(".doNowContent").first().hover();
    // The hover style (colour + 1px lift) still applies; wait for it so the second measure is
    // taken after the 120ms transition instead of in the middle of it.
    await expect
      .poll(() =>
        page
          .locator(".doNowContent")
          .first()
          .evaluate((node) => getComputedStyle(node).transform),
      )
      .not.toBe("none");

    const after = await readCard(page);
    expect(after.paddingLeft, `${size}: padding-left must not change on hover`).toBe(
      before.paddingLeft,
    );
    expect(after.paddingRight, `${size}: padding-right must not change on hover`).toBe(
      before.paddingRight,
    );
    expect(after.strongX, `${size}: the title must not move on hover`).toBe(before.strongX);
  });
}
