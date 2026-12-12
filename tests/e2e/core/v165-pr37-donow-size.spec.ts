import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v2.0 puts the active controls in the same card as the idle actions.
const SIZES = {
  standard: { title: "26px", button: "42px", font: "14px", padding: ["26px", "26px", "26px", "26px"] },
  large: { title: "26px", button: "44px", font: "15px", padding: ["26px", "26px", "26px", "26px"] },
  xlarge: { title: "28px", button: "46px", font: "15px", padding: ["26px", "26px", "26px", "26px"] },
} as const;

type MainDisplaySize = keyof typeof SIZES;

async function prepare(page: Page, size: MainDisplaySize) {
  const fixture = createPublicFixture();
  fixture.config.settings.mainDisplaySize = size;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1366, height: 768 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowContent[data-project-color]")).toBeVisible();
  await page.mouse.move(2, 760);
}

const CASES = Object.entries(SIZES) as [MainDisplaySize, (typeof SIZES)[MainDisplaySize]][];

for (const [size, want] of CASES) {
  test(`V165-PR3.7 the Do Now card uses the dashboard sizes (${size})`, async ({ page }) => {
    await prepare(page, size);
    const card = page.locator(".doNowContent").first();

    await expect(card.locator(".doNowCopy > strong")).toHaveCSS("font-size", want.title);
    await expect(card.locator(".doNowCopy > strong")).toHaveCSS("font-weight", "700");
    await expect(card).toHaveCSS("row-gap", "20px");
    await expect(card.locator(".doNowCopy")).toHaveCSS("row-gap", "15px");
    await expect(card).toHaveCSS("padding-top", want.padding[0]);
    await expect(card).toHaveCSS("padding-right", want.padding[1]);
    await expect(card).toHaveCSS("padding-bottom", want.padding[2]);
    await expect(card).toHaveCSS("padding-left", want.padding[3]);

    for (const selector of [".doNowStartPrimary", ".normalMinutes", ".doNowMeasureButton"]) {
      const button = card.locator(`.doNowActions ${selector}`);
      await expect(button, `${size} ${selector}`).toHaveCSS("height", want.button);
      await expect(selector === ".normalMinutes" ? button.locator(".doNowStartSecondary") : button).toHaveCSS("font-size", want.font);
    }

    // The running buttons keep the same height and text size as the start buttons.
    await card.locator(".doNowStartPrimary").click();
    for (const selector of ["button:first-child", "button:last-child"]) {
      const button = card.locator(`.timerControls ${selector}`);
      await expect(button, `${size} ${selector}`).toBeVisible();
      await expect(button, `${size} ${selector}`).toHaveCSS("height", want.button);
      await expect(button, `${size} ${selector}`).toHaveCSS("font-size", want.font);
    }
  });
}

test("V165-PR3.7 the 標準 Do Now card is aligned with Today at 1366x768", async ({ page }) => {
  await prepare(page, "standard");
  const height = await page
    .locator(".doNowContent")
    .first()
    .evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(295);
  expect(height).toBeCloseTo((await page.locator(".focusBand").boundingBox())!.height, 0);
});
