import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createPickerFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V163-B4: the minutes 「続ける」 adds can be changed on the prompt and in Settings > 基本.

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    currentConfig: () => { settings: { extendTimerMinutes?: number } };
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
};

const TEN_MINUTES = 10 * 60_000;

async function open(page: Page, fixture: VisualQaFixture = createPickerFixture()) {
  fixture.config.projects[0].nextStep!.shortTimerMinutes = 1;
  const now = new Date(FIXTURE_NOW).getTime();
  await page.clock.install({ time: now });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  // Only the time the test moves with the page clock passes.
  await page.clock.pauseAt(now + 600_000);
}

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "タイマー満了" });
const dockClock = (page: Page) => page.locator(".timerDock .timerClock");
const extendInput = (page: Page) =>
  dialogOf(page).getByRole("spinbutton", { name: "延長タイマー分数" });

async function startAndExpire(page: Page) {
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");
  await page.clock.fastForward(60_500);
  await expect(dialogOf(page)).toBeVisible();
  // Keep the neutral focus after the next animation frames as well.
  await expect(dialogOf(page)).toBeFocused();
  await page.clock.runFor(100);
}

async function recordedMinutes(page: Page) {
  return page.evaluate(() =>
    (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
      .filter((call) => call.command === "record_session")
      .map((call) => (call.args.session as { minutes: number }).minutes),
  );
}

test("V163-B4 1 the 15-minute preset does not arm Continue until the user selects it", async ({ page }) => {
  await open(page);
  await startAndExpire(page);
  await expect(dialogOf(page).getByRole("button", { name: "15分", exact: true })).toHaveAttribute("aria-pressed", "true");
  const extend = dialogOf(page).getByRole("button", { name: "続ける(+15分)" });
  await expect(dialogOf(page)).toBeFocused();
  await expect(dialogOf(page)).toHaveCSS("outline-style", "none");
  await expect(extend).toHaveCSS("outline-style", "none");
  await page.keyboard.press("ArrowLeft");
  await expect(extend).toBeFocused();
  await expect(extend).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(extend).toBeFocused();
  await expect(extend).toHaveCSS("outline-style", "solid");
  await expect(dialogOf(page).locator(".dialogActions").getByRole("button")).toHaveText([
    "続ける",
    "終わる",
  ]);
});

test("Enter and Space leave an expired timer waiting until Shift+Tab selects Finish", async ({ page }) => {
  await open(page);
  await startAndExpire(page);
  const dialog = dialogOf(page);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await page.keyboard.press("Space");
  await page.clock.fastForward(TEN_MINUTES);
  await expect(dialog).toBeFocused();
  expect(await recordedMinutes(page)).toEqual([]);
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "終わる" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => recordedMinutes(page)).toEqual([1]);
});

test("V163-B4 2 Shift + arrows move by 5 and a typed value extends by that many minutes", async ({
  page,
}) => {
  await open(page);
  await startAndExpire(page);
  const dialog = dialogOf(page);
  await extendInput(page).press("Shift+ArrowUp");
  await expect(extendInput(page)).toHaveValue("20");
  await expect(dialog.getByRole("button", { name: "続ける(+20分)" })).toBeVisible();
  await extendInput(page).press("Shift+ArrowDown");
  await extendInput(page).press("Shift+ArrowDown");
  await expect(extendInput(page)).toHaveValue("10");

  await extendInput(page).fill("13");
  await extendInput(page).press("Shift+ArrowUp");
  // No rounding to the step: 13 + 5 = 18.
  await expect(extendInput(page)).toHaveValue("18");
  await extendInput(page).fill("10");
  await expect(dialog.getByRole("button", { name: "続ける(+10分)" })).toBeVisible();

  // V151-S7: the time spent on the prompt is not counted.
  await page.clock.fastForward(TEN_MINUTES);
  await dialog.getByRole("button", { name: "続ける(+10分)" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(dockClock(page)).toHaveText(/^(10:00|09:59)$/);

  await page.clock.fastForward(10 * 60_000 + 500);
  await expect(dialogOf(page)).toBeVisible();
  await expect(dialogOf(page).locator(".timerCompleteMinutes")).toHaveText("予定 11分");
  await expect(dialogOf(page)).toBeFocused();
  await dialogOf(page).getByRole("button", { name: "終わる" }).click();
  await expect.poll(() => recordedMinutes(page)).toEqual([11]);
});

test("V163-B4 3 the default from Settings > 基本 is used the next time the prompt opens", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  const field = settings.getByRole("spinbutton", { name: "延長タイマー分数" });
  await expect(field).toHaveValue("15");
  await field.fill("25");
  await settings.getByRole("button", { name: "保存" }).click();
  await expect(settings).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig().settings
            .extendTimerMinutes,
      ),
    )
    .toBe(25);

  await page.reload();
  await expect(page.locator(".doNowBand")).toBeVisible();
  await startAndExpire(page);
  await expect(dialogOf(page).getByRole("button", { name: "25分", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialogOf(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dialogOf(page).getByRole("button", { name: "続ける(+25分)" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(dialogOf(page)).toHaveCount(0);
  await expect(dockClock(page)).toHaveText(/^(25:00|24:59)$/);
});

test("V163-B4 4 an empty, 0 or 999 entry falls back safely", async ({ page }) => {
  await open(page);
  await startAndExpire(page);
  const dialog = dialogOf(page);
  const input = extendInput(page);
  for (const value of ["", "0", "999", "1.5"]) {
    await input.fill(value);
    await expect(dialog.getByRole("button", { name: "続ける", exact: true })).toBeDisabled();
    await input.press("Enter");
    await expect(dialog).toBeVisible();
    await input.press("Escape");
    await expect(dialog.getByRole("button", { name: "続ける(+15分)" })).toBeEnabled();
  }
  await input.fill("3");
  await input.press("Shift+ArrowDown");
  await expect(input).toHaveValue("1");
  await input.fill("239");
  await input.press("Shift+ArrowUp");
  await expect(input).toHaveValue("240");
  await dialog.getByRole("button", { name: "5分", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "続ける(+5分)" })).toBeVisible();
  await expect(input).toHaveAttribute("placeholder", "指定");
});

test("V163-B4 5 the Next step edit steppers still move by 1 minute", async ({ page }) => {
  await open(page);
  await page.locator("[data-project-id]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手を編集", exact: true }).click();
  await page.clock.runFor(100);
  const dialog = page.getByRole("dialog", { name: "次の一手を編集" });
  const short = dialog.getByRole("spinbutton", { name: "短時間タイマー分数" });
  const before = Number(await short.inputValue()) || 1;
  await dialog.getByRole("button", { name: "短時間タイマーを1分増やす" }).click();
  await expect(short).toHaveValue(String(before + 1));
  await dialog.getByRole("button", { name: "短時間タイマーを1分減らす" }).click();
  await expect(short).toHaveValue(String(before));
});

test("V163-C3 6 an empty minutes field dims 分 together with the placeholder number", async ({
  page,
}) => {
  await open(page);
  await page.locator("[data-project-id]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手を編集", exact: true }).click();
  await page.clock.runFor(100);
  const dialog = page.getByRole("dialog", { name: "次の一手を編集" });
  const field = dialog.locator(".nextStepTimerStepperValue").first();
  const input = field.locator(".nextStepTimerValueInput");
  const read = () =>
    field.evaluate((element) => {
      const value = element.querySelector(".nextStepTimerValueInput")!;
      const unit = element.querySelector(".nextStepTimerStepperUnit")!;
      return {
        placeholder: getComputedStyle(value, "::placeholder").color,
        unit: getComputedStyle(unit).color,
        number: getComputedStyle(value).color,
        shown: value.matches(":placeholder-shown"),
      };
    });

  await input.fill("");
  const empty = await read();
  expect(empty.shown).toBe(true);
  expect(empty.unit).toBe(empty.placeholder);
  expect(empty.unit).not.toBe(empty.number);

  await input.fill("20");
  const typed = await read();
  expect(typed.shown).toBe(false);
  expect(typed.unit).toBe(typed.number);
  expect(typed.unit).not.toBe(empty.placeholder);
});

// V163-C11: dragging the minutes used to leave a yellow ring around the number, drawn differently
// from every other field of the window (the 「行動」 input only lightens its frame).

async function openStepEditor(page: Page) {
  await open(page);
  await page.locator("[data-project-id]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手を編集", exact: true }).click();
  await page.clock.runFor(100);
  return page.getByRole("dialog", { name: "次の一手を編集" });
}

async function dragMinutes(page: Page, input: ReturnType<Page["locator"]>) {
  const box = (await input.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 32, { steps: 8 });
  await page.mouse.up();
}

const frameOf = (element: ReturnType<Page["locator"]>) =>
  element.evaluate((node) => {
    const style = getComputedStyle(node);
    return { border: style.borderTopColor, shadow: style.boxShadow };
  });

const OUTLINE_NONE = "none";
const ACTION_FRAME = {
  border: "rgb(184, 176, 160)",
  shadow: "rgba(184, 176, 160, 0.18) 0px 0px 0px 2px",
};

test("V163-C11 7 dragging the minutes moves the number and leaves no focus or ring behind", async ({
  page,
}) => {
  const dialog = await openStepEditor(page);
  const stepper = dialog.locator(".nextStepTimerStepper").first();
  const input = stepper.locator(".nextStepTimerValueInput");
  const before = Number(await input.inputValue());
  const restFrame = await frameOf(stepper);

  await dragMinutes(page, input);
  // The focus is dropped one task after the click that follows the pointer-up.
  await page.clock.runFor(10);

  expect(Number(await input.inputValue())).not.toBe(before);
  await expect(input).not.toBeFocused();
  // Nothing keeps the focus ring: the frame is back to its resting look.
  expect(await frameOf(stepper)).toEqual(restFrame);
});

test("V163-C11 8 the focused minutes field marks the frame like the 「行動」 field", async ({
  page,
}) => {
  const dialog = await openStepEditor(page);
  const comparison = await dialog.evaluate((node) => {
    const action = node.querySelector<HTMLInputElement>('input[aria-label="行動"]')!;
    const stepper = node.querySelector<HTMLElement>(".nextStepTimerStepper")!;
    const minutes = stepper.querySelector<HTMLInputElement>(".nextStepTimerValueInput")!;
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return { border: style.borderTopColor, shadow: style.boxShadow };
    };
    action.focus();
    const actionFocus = look(action);
    minutes.focus();
    return {
      actionFocus,
      stepperFocus: look(stepper),
      minutesOutline: getComputedStyle(minutes).outlineStyle,
      focused: document.activeElement === minutes,
    };
  });
  expect(comparison.focused).toBe(true);
  // The number itself has no ring of its own; the frame around it carries the mark.
  expect(comparison.minutesOutline).toBe(OUTLINE_NONE);
  expect(comparison.stepperFocus).toEqual(comparison.actionFocus);
  expect(comparison.stepperFocus).toEqual(ACTION_FRAME);
});

test("V163-C11 9 Tab into the minutes field shows the same frame", async ({ page }) => {
  const dialog = await openStepEditor(page);
  const stepper = dialog.locator(".nextStepTimerStepper").first();
  const input = stepper.locator(".nextStepTimerValueInput");
  await stepper.getByRole("button", { name: "短時間タイマーを1分減らす" }).focus();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  expect(await frameOf(stepper)).toEqual(ACTION_FRAME);
});

test("V163-C11 10 the extend minutes in the timer prompt behave the same", async ({ page }) => {
  await open(page);
  await startAndExpire(page);
  const dialog = dialogOf(page);
  const input = extendInput(page);
  await dragMinutes(page, input);
  await page.clock.runFor(10);
  await expect(input).toHaveValue("19");
  await expect(input).not.toBeFocused();
  await input.click();
  await expect(input).toBeFocused();
  await input.fill("17");
  await input.press("Enter");
  await expect(dialog.getByRole("button", { name: "続ける(+17分)" })).toBeVisible();
  await input.hover();
  await page.mouse.wheel(0, -100);
  await expect(input).toHaveValue("22");
  await expect(dialog).toBeVisible();
});
