import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

async function open(
  page: Page,
  options: { size?: { width: number; height: number }; display?: "standard" | "large" | "xlarge"; fixture?: VisualQaFixture } = {},
) {
  const fixture = options.fixture ?? createFullTodayFixture();
  if (options.display) fixture.config.settings.mainDisplaySize = options.display;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(options.size ?? { width: 1080, height: 680 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

type Look = {
  visibleBorder: boolean;
  background: string;
  outlineStyle: string;
  outlineColor: string;
  width: number;
  height: number;
};

/** A border counts when a side has width, a style and a colour that is not fully transparent. */
const look = (page: Page, selector: string, index = 0): Promise<Look> =>
  page
    .locator(selector)
    .nth(index)
    .evaluate((element) => {
      const style = getComputedStyle(element);
      const visibleBorder = ["top", "right", "bottom", "left"].some((side) => {
        const width = parseFloat(style.getPropertyValue(`border-${side}-width`));
        const kind = style.getPropertyValue(`border-${side}-style`);
        const color = style.getPropertyValue(`border-${side}-color`);
        return width > 0 && kind !== "none" && !/(,\s*0\)|\/\s*0\))$/.test(color);
      });
      const box = element.getBoundingClientRect();
      return {
        visibleBorder,
        background: style.backgroundColor,
        outlineStyle: style.outlineStyle,
        outlineColor: style.outlineColor,
        width: box.width,
        height: box.height,
      };
    });

/** Waits until the element looks as expected; hover and focus colours arrive through transitions. */
const expectLook = (page: Page, selector: string, expected: Partial<Look>, message?: string) =>
  expect.poll(() => look(page, selector), { message }).toMatchObject(expected);

const token = (page: Page, name: string, property: "color" | "backgroundColor" = "color") =>
  page.evaluate(
    ([tokenName, prop]) => {
      const probe = document.createElement("div");
      probe.style.setProperty(prop === "color" ? "color" : "background-color", `var(${tokenName})`);
      document.body.appendChild(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    },
    [name, property] as const,
  );

// Buttons and bars that lose their border, with the hit area measured on v1.3.4-era CSS
// (1080x680, standard) so the rectangles can only stay the same or grow.
const BORDERLESS_BUTTONS: Array<{ name: string; selector: string; minWidth: number; minHeight: number }> = [
  // P10-02: the auto-start button is icon-only; measure one of the labelled buttons.
  {
    name: "top menu button",
    selector: ".topPills .viewToggleButton:not(.viewToggleButton--autoStart)",
    minWidth: 27.5,
    minHeight: 27.5,
  },
  { name: "Do Now other step", selector: ".doNowAlternateButton", minWidth: 76.2, minHeight: 26 },
  { name: "Do Now instruction", selector: ".doNowContent .doNowOpenChip--button", minWidth: 76, minHeight: 26 },
  { name: "Today instruction", selector: ".todayRow .todayInstructionButton", minWidth: 70, minHeight: 34 },
  { name: "Today remove", selector: ".todayRow .todayRemoveButton", minWidth: 30, minHeight: 30 },
];

test("P9-07 frames that carry no role are gone", async ({ page }) => {
  await open(page);
  for (const selector of [
    ".topPills",
    ".doNowBand",
    ".sourceTabs",
    ".projectsBand",
    ".projectsTab",
    ...BORDERLESS_BUTTONS.map((entry) => entry.selector),
    ".todayTriggerButton--empty",
  ]) {
    const found = await look(page, selector);
    expect(found.visibleBorder, `${selector} border`).toBe(false);
  }
  // The top menu frame and the section bars are plain too (no tinted background).
  expect((await look(page, ".topPills")).background).toBe("rgba(0, 0, 0, 0)");
  // P10-14d (M4): the four section headers lost their frame and stay plain until hover.
  for (const selector of [".todaySectionBar", ".sourceTabs", ".wishlistTab"]) {
    const found = await look(page, selector);
    expect(found.visibleBorder, `${selector} border`).toBe(false);
    expect(found.background, selector).toBe("rgba(0, 0, 0, 0)");
  }
});

test("P9-07 the roles that keep a frame still have one", async ({ page }) => {
  await open(page);
  for (const selector of [
    ".victoryBar",
    ".doNowContent",
    ".focusBand",
    ".nextStepCard",
    ".doNowStartPrimary",
    ".doNowStartSecondary",
    ".todayStartButton--short",
    ".todayStartButton--normal",
  ]) {
    expect((await look(page, selector)).visibleBorder, selector).toBe(true);
  }
  // Left accent line of the Do Now card and top colour line of Today3 cards: the accent side is drawn
  // in the Project colour, the other sides in the plain line colour.
  const accents = await page.evaluate(() => {
    const sides = (selector: string, accent: "left" | "top", plain: "right" | "bottom") => {
      const style = getComputedStyle(document.querySelector(selector)!);
      return {
        width: parseFloat(style.getPropertyValue(`border-${accent}-width`)),
        accent: style.getPropertyValue(`border-${accent}-color`),
        plain: style.getPropertyValue(`border-${plain}-color`),
      };
    };
    const nextStepLine = getComputedStyle(document.querySelector(".nextStepCard")!, "::before");
    return {
      doNow: sides(".doNowContent", "left", "right"),
      today: sides(".todayRow", "bottom", "top"),
      nextStepLine: { width: parseFloat(nextStepLine.width), background: nextStepLine.backgroundColor },
    };
  });
  for (const name of ["today"] as const) {
    const accent = accents[name];
    expect(accent.width, `${name} accent width`).toBeGreaterThanOrEqual(1);
    expect(accent.accent, `${name} accent colour`).not.toBe(accent.plain);
    expect(accent.accent, `${name} accent colour`).not.toBe("rgba(0, 0, 0, 0)");
  }
  // P10-14d (M2): the Do Now card is a neutral card now; no side carries the Project colour.
  expect(accents.doNow.width).toBe(1);
  expect(accents.doNow.accent).toBe(accents.doNow.plain);
  // Next Step cards draw the left line as a 3px Project-colour strip.
  expect(accents.nextStepLine.width).toBe(3);
  expect(accents.nextStepLine.background).not.toBe("rgba(0, 0, 0, 0)");

  // Input frame: the Project add dialog name field.
  await page.locator(".listToolbar").getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "プロジェクトを追加" })).toBeVisible();
  expect((await look(page, '[role="dialog"] .textInput')).visibleBorder).toBe(true);
  expect((await look(page, '[role="dialog"]')).visibleBorder).toBe(true);
});

test("P9-07 the Today picker entry keeps its dashed frame and loses the inner border", async ({ page }) => {
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await open(page, { fixture });
  const outer = await page.locator(".todayPickerEntry").evaluate((element) => {
    const style = getComputedStyle(element);
    return { kind: style.borderTopStyle, width: parseFloat(style.borderTopWidth) };
  });
  expect(outer).toEqual({ kind: "dashed", width: 1 });
  expect((await look(page, ".todayPickerEntryVisual")).visibleBorder).toBe(false);
});

test("P9-07 border-less buttons still react to hover and show the yellow focus ring", async ({ page }) => {
  await open(page);
  const hoverBackground = await token(page, "--control-neutral-hover-bg", "backgroundColor");
  const accentStrong = await token(page, "--accent-strong");

  for (const entry of BORDERLESS_BUTTONS) {
    if (entry.name.startsWith("Today")) await page.locator(".todayRow").first().hover();
    const rest = await look(page, entry.selector);
    await page.locator(entry.selector).first().hover();
    await expectLook(page, entry.selector, { background: hoverBackground, visibleBorder: false }, `${entry.name} hover`);
    expect(rest.background).not.toBe(hoverBackground);
    await page.mouse.move(0, 0);

    // Keyboard focus: land on the button with Shift+Tab then Tab.
    await page.locator(entry.selector).first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expectLook(
      page,
      entry.selector,
      { outlineStyle: "solid", outlineColor: accentStrong, visibleBorder: false },
      `${entry.name} focus ring`,
    );
  }

  // Section bars: hover paints the bar, keyboard focus on the toggle rings the whole bar.
  for (const [bar, toggle] of [
    [".todaySectionBar", ".todaySectionDisclosure"],
    ["#listToggle", "#listToggle"],
  ] as const) {
    await page.locator(bar).first().hover();
    await expectLook(page, bar, { background: hoverBackground }, `${bar} hover`);
    await page.mouse.move(0, 0);
    await page.locator(toggle).first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expectLook(page, bar, { outlineStyle: "solid", outlineColor: accentStrong }, `${bar} focus ring`);
  }

  // Today "＋ きっかけ" appears when its zone is hovered, then reacts like the other text buttons.
  const row = page.locator(".todayRow").first();
  const trigger = ".todayRow:first-child .todayTriggerButton--empty";
  // The button only takes the pointer while its zone is hovered. Under load the page can still
  // move after the zone hover (focus scrolling from the steps above), leaving the mouse outside
  // the zone; each try therefore moves onto the zone again, the way a person reaches the button.
  await expect(async () => {
    await row.hover();
    await row.locator(".todayTriggerZone").hover();
    await row.locator(".todayTriggerButton--empty").hover({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expectLook(page, trigger, { background: hoverBackground, visibleBorder: false }, "trigger hover");
  await page.mouse.move(0, 0);
  await row.locator(".todayTriggerButton--empty").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expectLook(page, trigger, { outlineStyle: "solid", outlineColor: accentStrong }, "trigger focus ring");
});

test("P9-07 header and icon hit areas fit the compact rows", async ({ page }) => {
  await open(page);
  for (const entry of BORDERLESS_BUTTONS) {
    const found = await look(page, entry.selector);
    expect(found.width, `${entry.name} width`).toBeGreaterThanOrEqual(entry.minWidth - 0.5);
    expect(found.height, `${entry.name} height`).toBeGreaterThanOrEqual(entry.minHeight - 0.5);
  }
  expect((await look(page, ".todaySectionBar")).height).toBeGreaterThanOrEqual(37.5);
  expect((await look(page, ".listToolbar")).height).toBeGreaterThanOrEqual(47.5);
});

for (const [name, options] of [
  ["standard", { display: "standard" as const }],
  ["860x560", { display: "standard" as const, size: { width: 860, height: 560 } }],
] as const) {
  test(`P9-07 layout holds at ${name}`, async ({ page }) => {
    await open(page, options);
    const overflow = await page.evaluate(() => {
      const area = document.querySelector(".mainScrollArea")!;
      return {
        document: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        area: area.scrollWidth > area.clientWidth + 1,
      };
    });
    expect(overflow).toEqual({ document: false, area: false });
    const viewport = page.viewportSize()!;
    for (const entry of BORDERLESS_BUTTONS) {
      const box = await page.locator(entry.selector).first().boundingBox();
      expect(box, entry.name).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    }
  });
}
