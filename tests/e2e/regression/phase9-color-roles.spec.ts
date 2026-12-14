import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, createPickerFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

async function open(page: Page, fixture: VisualQaFixture = createFullTodayFixture()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1080, height: 680 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await expect(page.locator(".doNowBand")).toBeVisible();
}

/** A computed colour of an existing design token, resolved the way the browser formats it. */
const resolve = (page: Page, value: string, property: "color" | "backgroundColor" = "color") =>
  page.evaluate(
    ([cssValue, prop]) => {
      const probe = document.createElement("div");
      probe.style.setProperty(prop === "color" ? "color" : "background-color", cssValue);
      document.body.appendChild(probe);
      const value = getComputedStyle(probe)[prop];
      probe.remove();
      return value;
    },
    [value, property] as const,
  );

const token = (page: Page, name: string, property: "color" | "backgroundColor" = "color") =>
  resolve(page, `var(${name})`, property);

/** 0-255 channels of an `rgb()`, `rgba()` or `color(srgb ...)` computed colour. */
function channels(value: string): number[] {
  const numbers = value.match(/[\d.]+/g)!.map(Number);
  const scale = value.startsWith("color(") ? 255 : 1;
  return numbers.slice(0, 3).map((channel) => Math.round(channel * scale));
}

const styleOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        color: style.color,
        background: style.backgroundColor,
        border: style.borderTopColor,
        outline: style.outlineColor,
        outlineStyle: style.outlineStyle,
      };
    });

/**
 * Colours change through a CSS transition, so a computed colour read right after hover or focus can still be mid-way.
 * Wait until the property reaches the expected value instead of reading it once.
 */
const expectStyle = (
  page: Page,
  selector: string,
  expected: Partial<Record<"color" | "background" | "border" | "outline" | "outlineStyle", string>>,
  message?: string,
) => expect.poll(() => styleOf(page, selector), { message }).toMatchObject(expected);

const ADD_BUTTONS = [".nextStepHeaderAdd--project", ".nextStepTodayAdd:enabled", ".nextStepHeaderAdd--wishlist"];

test("P9-06 add buttons on Main use the neutral tokens, with visible hover, focus and pressed states", async ({
  page,
}) => {
  // Two Today3 items, so the card "＋ 今日へ" buttons are enabled.
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await open(page, fixture);
  await waitForBundledFonts(page);
  const neutral = {
    color: await token(page, "--text-muted-readable"),
    background: await token(page, "--control-neutral-bg", "backgroundColor"),
    border: await token(page, "--line"),
  };
  const hoverBackground = await token(page, "--surface-strong", "backgroundColor");
  const highlight = { color: await token(page, "--accent-strong"), background: hoverBackground, border: "rgba(231, 185, 77, 0.48)" };
  await expectStyle(page, ".todayPickerEntryVisual", { color: neutral.color, background: neutral.background });
  const activeBackground = await token(page, "--control-neutral-active-bg", "backgroundColor");

  for (const selector of ADD_BUTTONS) {
    if (selector.endsWith("--wishlist")) await page.locator(".wishlistTab").click();
    const button = page.locator(selector).first();
    await expect(button).toBeVisible();
    // A row moves while the list opens. Sample its colours only after that motion.
    await page.locator(".dashboardList").evaluate(async (list) => {
      const finite = list.getAnimations({ subtree: true })
        .filter((motion) => motion.effect?.getComputedTiming().endTime !== Infinity);
      await Promise.all(finite.map((motion) => motion.finished.catch(() => null)));
    });
    expect(await styleOf(page, selector), selector).toMatchObject(neutral);

    // Playwright hover() can scroll this nested list to centre a moving row. Move
    // the pointer directly to the visible target so that the header stays put.
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(button).toBeEnabled();
    await expectStyle(page, selector, highlight, `${selector} hover`);

    // Hold the press, then leave the button before releasing so it is not a click.
    await page.mouse.down();
    await expect
      .poll(async () => (await styleOf(page, selector)).background, { message: `${selector} pressed` })
      .toBe(activeBackground);
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await page.keyboard.press("Tab");
    await button.focus();
    await expectStyle(page, selector, highlight, selector + " focus");
    await button.blur();
  }

  // Keyboard focus stays the yellow accent ring.
  await page.locator(".projectsTab").click();
  await page.locator(ADD_BUTTONS[0]).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expectStyle(
    page,
    ADD_BUTTONS[0],
    { outlineStyle: "solid", outline: await token(page, "--accent-strong") },
    "focus ring",
  );
});

test("P9-06 the three maintenance buttons are neutral and 'restore from backup' is red like 'clear backup folder'", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });

  await settings.getByRole("tab", { name: "メンテナンス" }).click();
  const neutral = {
    color: await token(page, "--muted"),
    background: await token(page, "--surface", "backgroundColor"),
    border: await token(page, "--line"),
  };
  for (const name of ["アイコンを作り直す", "ミニの位置を戻す", "手順書の位置を戻す"]) {
    const selector = `button:has-text("${name}")`;
    expect(await styleOf(page, selector), name).toMatchObject(neutral);
    // Same look as the other neutral maintenance button, and a hover that is still visible.
    const rest = await styleOf(page, selector);
    await page.locator(selector).hover();
    await expect.poll(async () => (await styleOf(page, selector)).border).not.toBe(rest.border);
  }
  expect(await styleOf(page, 'button:has-text("データフォルダを開く")')).toMatchObject(neutral);

  await settings.getByRole("tab", { name: "バックアップ" }).click();
  const clear = await styleOf(page, 'button:has-text("バックアップを未設定にする")');
  const restoreSelector = 'button:has-text("バックアップから復元")';
  const restore = await styleOf(page, restoreSelector);
  expect(restore).toMatchObject({ color: clear.color, background: clear.background, border: clear.border });
  expect(restore.border).toBe(await token(page, "--error"));
  const restoreHover = restore.border;
  await page.locator(restoreSelector).hover();
  await page.mouse.down();
  await expect
    .poll(async () => (await styleOf(page, restoreSelector)).background)
    .not.toBe(restore.background);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  expect(restoreHover).toBe(await token(page, "--error"));
});

test("P9-06 save stays green and cancel stays red in the settings dialog", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  // V165 PR 2.6: nothing changed yet, so 保存 is disabled and has no green role.
  const saveButton = page.locator(".settingsSaveButton");
  await expect(saveButton).toBeDisabled();
  const idle = await styleOf(page, ".settingsSaveButton");
  expect(idle.color).not.toBe(await token(page, "--good"));
  expect(idle.background).not.toBe(await token(page, "--control-positive-bg", "backgroundColor"));

  // A real change turns it green and enabled.
  await page.getByRole("spinbutton", { name: "短時間タイマー分数" }).fill("17");
  await expect(saveButton).toBeEnabled();
  await expectStyle(
    page,
    ".settingsSaveButton",
    {
      color: await token(page, "--good"),
      background: await token(page, "--control-positive-bg", "backgroundColor"),
    },
    "save after a change",
  );
  const save = await styleOf(page, ".settingsSaveButton");
  const cancel = await styleOf(page, ".settingsCancelButton");
  expect(save.color).toBe(await token(page, "--good"));
  expect(save.background).toBe(await token(page, "--control-positive-bg", "backgroundColor"));
  // The cancel label is the pale red of the danger role (red clearly above green and blue).
  const [red, green, blue] = channels(cancel.color);
  expect(red).toBeGreaterThan(200);
  expect(green).toBeLessThan(200);
  expect(blue).toBeLessThan(200);
  // A translucent layer of the danger background token.
  expect(channels(cancel.background)).toEqual(
    channels(await token(page, "--control-danger-bg", "backgroundColor")),
  );
});

test("P9-06 the Today3 entry turns gold on hover and existing yellow accents stay visible", async ({
  page,
}) => {
  await open(page, createPickerFixture());
  const accent = await token(page, "--accent");
  const accentStrong = await token(page, "--accent-strong");

  // The flag carries the accent while the frame stays quiet.
  await expectStyle(page, ".victoryIcon", { color: accentStrong });
  await expectStyle(page, ".victoryBar", { border: "rgba(0, 0, 0, 0)" });
  const picker = ".todayEmptyState .mainActionButton--gold";
  const rest = { color: await token(page, "--text-muted-readable"), border: await token(page, "--line"), background: await token(page, "--control-neutral-bg", "backgroundColor") };
  await expectStyle(page, picker, rest);
  await page.locator(picker).hover();
  await expectStyle(page, picker, { color: accentStrong, border: accent });
  await page.mouse.move(1, 1);
  await expectStyle(page, picker, rest);
  // Keyboard focus ring on a text control.
  await page.locator(".victoryTextButton").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expectStyle(page, ".victoryTextButton", { outlineStyle: "solid", outline: accent }, "victory focus ring");

  // The running time.
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");
  expect((await styleOf(page, ".timerDock .timerClock")).color).toBe(accentStrong);
});

test("P9-06 neutral settings buttons react like the neutral Main action and keep the yellow focus ring", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "メンテナンス" }).click();

  const hoverBorder = await token(page, "--muted");
  const hoverBackground = await token(page, "--control-neutral-hover-bg", "backgroundColor");
  for (const name of ["アイコンを作り直す", "データフォルダを開く"]) {
    const selector = `button:has-text("${name}")`;
    await page.mouse.move(0, 0);
    await page.locator(selector).hover();
    await expectStyle(page, selector, { background: hoverBackground, border: hoverBorder }, name);
  }

  // Keyboard focus keeps the yellow ring.
  const first = 'button:has-text("アイコンを作り直す")';
  await page.mouse.move(0, 0);
  await page.locator(first).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expectStyle(
    page,
    first,
    { outlineStyle: "solid", outline: await token(page, "--accent-strong") },
    "settings focus ring",
  );
});

test("P9-06 the instruction folder 'remove' button is red like 'clear backup folder'", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });

  await settings.getByRole("tab", { name: "バックアップ" }).click();
  const clear = await styleOf(page, 'button:has-text("バックアップを未設定にする")');

  await settings.getByRole("tab", { name: "手順書" }).click();
  const removeSelector = ".instructionFolderSettingsRow button";
  const remove = await styleOf(page, removeSelector);
  expect(remove).toMatchObject({ color: clear.color, background: clear.background, border: clear.border });
  expect(remove.border).toBe(await token(page, "--error"));
  await page.locator(removeSelector).first().hover();
  await expect
    .poll(async () => (await styleOf(page, removeSelector)).background)
    .toBe(await token(page, "--control-danger-hover-bg", "backgroundColor"));
});
