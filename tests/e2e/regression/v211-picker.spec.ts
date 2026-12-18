import { expect, test, type Page } from "@playwright/test";
import { createPickerFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

async function openPicker(page: Page) {
  const fixture = createPickerFixture();
  const { config } = fixture;
  const template = config.projects[0]!;
  config.projects = Array.from({ length: 12 }, (_, i) => ({
    ...template,
    weeklyFocus: false,
    id: "example-" + i,
    name: "プロジェクト" + (i + 1),
    nextStep: { ...template.nextStep, text: "一手" + (i + 1), generationId: "step-" + i },
  }));
  config.inbox = Array.from({ length: 24 }, (_, i) => ({
    id: "wish-" + i,
    text: "候補" + (i + 1),
    projectId: config.projects[i % 12]!.id,
    buttonIds: [],
  }));
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 860, height: 560 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  const dialog = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((node) => Promise.allSettled(node.getAnimations().map((a) => a.finished)));
  return dialog;
}

test("the first pointer move marks the destination and cancellation leaves it empty", async ({ page }) => {
  const dialog = await openPicker(page);
  const source = dialog.locator(".todayPickerSource .todayPickerRow").first();
  const slot = dialog.locator('[data-today-picker-slot-index="0"]');
  const box = (await slot.boundingBox())!;
  await source.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 1 });
  await expect(slot).toHaveAttribute("data-insert", "fill");
  await source.dispatchEvent("pointercancel", { pointerId: 1 });
  await page.mouse.up();
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveCount(0);
  await source.click();
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveText(["一手1"]);
});

test("V213 Picker selects from the task, the row padding and the keyboard without double adds", async ({ page }) => {
  const dialog = await openPicker(page);
  const rows = dialog.locator(".todayPickerSource .todayPickerRow");
  const texts = dialog.locator(".todayPickerSlotTask");
  await rows.first().locator(".todayPickerTask").hover();
  await expect(rows.first().getByRole("button")).toHaveCSS("color", "rgb(255, 211, 121)");
  await rows.first().locator(".todayPickerTask").click();
  await rows.first().click();
  await expect(texts).toHaveText(["一手1"]);
  await rows.nth(1).getByRole("button").press("Space");
  await expect(rows.nth(2).getByRole("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.locator(".todayPickerConfirmButton")).toBeFocused();
  await rows.nth(3).locator(".todayPickerTask").click();
  await expect(texts).toHaveText(["一手1", "一手2", "一手3"]);
  await dialog.locator(".todayPickerRemoveButton").last().click();
  await dialog.getByRole("button", { name: "やりたいこと 24件" }).click();
  const wish = dialog.locator('[data-today-picker-section="wishlist"] .todayPickerRow').first();
  await expect(wish).toBeInViewport();
  await wish.click({ position: { x: 6, y: 12 } });
  await expect(texts).toHaveText(["一手1", "一手2", "候補1"]);
});

test("V213 Picker ignores cancelled drags, including when released over the original row", async ({ page }) => {
  const dialog = await openPicker(page);
  const rows = dialog.locator(".todayPickerSource .todayPickerRow");
  const start = (await rows.first().boundingBox())!;
  const x = start.x + 50;
  const y = start.y + 18;
  for (const mode of ["return", "outside", "escape"]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 75, y + 58, { steps: 6 });
    await expect(page.locator(".todayPickerPreview")).toBeVisible();
    if (mode !== "outside") await page.mouse.move(x + 5, y);
    if (mode === "escape") await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(dialog.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  }
  await rows.first().getByRole("button").dragTo(dialog.locator(".todayPickerSlot").first());
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveText("一手1");
  await rows.nth(1).locator(".todayPickerProject").click();
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveText(["一手1", "一手2"]);
});

test("V211 Picker inserts a candidate, reorders by drag and keyboard, and saves the final draft", async ({
  page,
}) => {
  const dialog = await openPicker(page);
  const rows = dialog.locator(".todayPickerSource .todayPickerRow");
  const slots = dialog.locator(".todayPickerSlot");
  const texts = dialog.locator(".todayPickerSlotTask");
  await rows.first().getByRole("button").click();
  await rows.nth(1).dragTo(slots.first());
  await expect(texts).toHaveText(["一手2", "一手1"]);
  await expect(rows.nth(1)).toHaveAttribute("draggable", "false");
  await rows.nth(2).dragTo(slots.last());
  await expect(texts).toHaveText(["一手2", "一手1", "一手3"]);
  await expect(rows.nth(3)).toHaveAttribute("draggable", "false");
  await expect(rows.nth(3).getByRole("button")).toBeDisabled();
  await slots.first().locator(".todayPickerGrip").dragTo(slots.last());
  await expect(texts).toHaveText(["一手1", "一手3", "一手2"]);
  await slots.last().press("Alt+ArrowUp");
  await expect(slots.nth(1)).toBeFocused();
  await expect(texts).toHaveText(["一手1", "一手2", "一手3"]);
  await dialog.getByRole("button", { name: "決定", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".todayRow")).toHaveCount(3);
  await expect(page.locator(".todayRow")).toContainText(["一手1", "一手2", "一手3"]);
});

test("V211 Picker keeps the quick input and slots fixed while jumping, filtering and selecting the last wish", async ({
  page,
}) => {
  const dialog = await openPicker(page);
  const quick = dialog.getByRole("textbox");
  const slots = dialog.locator(".todayPickerSlots");
  await quick.fill("下書き");
  const before = [await quick.boundingBox(), await slots.boundingBox()];
  await dialog.getByRole("button", { name: "やりたいこと 24件" }).click();
  const firstWish = dialog.getByText("候補1", { exact: true });
  await expect(firstWish).toBeInViewport();
  await dialog.getByRole("button", { name: "次の一手 12件" }).click();
  await expect(dialog.getByText("一手1", { exact: true })).toBeInViewport();
  const area = dialog.locator(".todayPickerSource");
  await area.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(dialog.getByText("候補24", { exact: true })).toBeInViewport({ ratio: 1 });
  await dialog.locator(".todayPickerAddButton").last().click();
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveText("候補24");
  expect([await quick.boundingBox(), await slots.boundingBox()]).toEqual(before);
  const bar = dialog.getByRole("group", { name: "プロジェクトで絞り込む" });
  await dialog.getByRole("button", { name: "次のプロジェクト", exact: true }).click();
  await expect.poll(() => bar.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const last = bar.getByRole("button").last();
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(area.locator(".todayPickerRow")).toHaveCount(3);
  await last.press("Home");
  await expect(bar.getByRole("button").first()).toBeFocused();
  await expect(area.locator(".todayPickerRow")).toHaveCount(36);
  await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(quick).toHaveValue("下書き");
  await expect(dialog.locator(".todayPickerSlotTask")).toHaveText("候補24");
});

test("V211 Picker keeps each project in view when tabbing both ways without changing selection", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const dialog = await openPicker(page);
  const bar = dialog.getByRole("group", { name: "プロジェクトで絞り込む" });
  const buttons = bar.getByRole("button");
  await buttons.first().focus();
  for (const direction of [1, -1]) {
    for (let i = 1; i <= 12; i++) {
      await page.keyboard.press(direction === 1 ? "Tab" : "Shift+Tab");
      const button = buttons.nth(direction === 1 ? i : 12 - i);
      await expect(button).toBeFocused();
      await expect(button).toBeInViewport({ ratio: 1 });
    }
  }
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await buttons.first().press("ArrowRight");
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(bar.locator(".todayPickerFilterFace")).toHaveCount(0);
});

test("V211 Picker cancels a drag with Escape without dismissing the picker", async ({ page }) => {
  const dialog = await openPicker(page);
  const start = (await dialog.locator(".todayPickerTask").first().boundingBox())!;
  const end = (await dialog.locator(".todayPickerSlot").first().boundingBox())!;
  await page.mouse.move(start.x + 10, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(end.x + 20, end.y + 30, { steps: 8 });
  await expect(dialog.getByText("ここに追加")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("ここに追加")).toHaveCount(0);
  await expect(dialog.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
});
