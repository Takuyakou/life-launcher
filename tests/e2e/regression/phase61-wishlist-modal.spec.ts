import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import { waitForStableRects } from "../support/helpers";

test.describe.configure({ mode: "serial" });

async function prepare(
  page: Page,
  fixture: VisualQaFixture = createPublicFixture(),
  viewport = { width: 1440, height: 900 },
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  await page.evaluate(async () => document.fonts.ready);
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important}",
  });
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: { currentConfig: () => AppConfig };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    if (!control) throw new Error("Visual QA control is unavailable");
    return control.currentConfig();
  });
}

async function setSaveFailure(page: Page, failed: boolean) {
  await page.evaluate((nextFailed) => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: {
          setSaveConfigFailure: (shouldFail: boolean) => void;
        };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    control?.setSaveConfigFailure(nextFailed);
  }, failed);
}

async function saveConfigCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: { invokeCalls: Array<{ command: string }> };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    return control?.invokeCalls.filter((call) => call.command === "save_config").length ?? 0;
  });
}

function wishlistAddButton(page: Page) {
  return page.getByRole("button", { name: "やりたいことを追加" });
}

function wishlistDialog(page: Page) {
  return page.getByRole("dialog", { name: "やりたいことを追加" });
}

test("adding to a closed wishlist reveals the saved row only on success", async ({ page }) => {
  await prepare(page, createPublicFixture());
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  const toggle = page.locator("#listToggle");
  await toggle.click();
  await expect(page.locator(".inboxRow")).toHaveCount(0);
  const opener = wishlistAddButton(page);
  await opener.click();
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await opener.click();
  const dialog = wishlistDialog(page);
  await dialog.getByRole("textbox", { name: "やりたいこと" }).fill("買い物リストを作る");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".inboxRow").filter({ hasText: "買い物リストを作る" })).toBeVisible();
  await expect(opener).toBeFocused();
});

test("Wishlist add uses one compact modal and saves once on a double click", async ({ page }) => {
  const fixture = createPublicFixture();
  const initialCount = fixture.config.inbox.length;
  await prepare(page, fixture, { width: 860, height: 700 });
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  const opener = wishlistAddButton(page);
  await opener.click();

  const dialog = wishlistDialog(page);
  const input = dialog.getByRole("textbox", { name: "やりたいこと" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".dialogActions > button")).toHaveText(["保存", "キャンセル"]);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(860);
  expect(box.y + box.height).toBeLessThanOrEqual(700);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator(".inboxAddRow")).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("maxlength", "120");
  await expect(dialog.getByRole("button", { name: "保存" })).toBeDisabled();
  await input.fill("気になっていた本を読む");
  const beforeSaves = await saveConfigCount(page);
  await dialog.getByRole("button", { name: "保存" }).evaluate((button) => {
    button.click();
    button.click();
  });

  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await saveConfigCount(page)).toBe(beforeSaves + 1);
  const config = await currentConfig(page);
  expect(config.inbox).toHaveLength(initialCount + 1);
  expect(config.inbox.at(-1)).toMatchObject({ text: "気になっていた本を読む" });
  expect(config.inbox.at(-1)?.id).toBeTruthy();

  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  await expect(page.locator(".todayPickerRow", { hasText: "気になっていた本を読む" })).toBeVisible();
});

test("Wishlist explicit close protects drafts and backdrop clicks do nothing", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const initialItems = structuredClone(fixture.config.inbox);
  await prepare(page, fixture);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  const opener = wishlistAddButton(page);

  await opener.click();
  let dialog = wishlistDialog(page);
  const firstInput = dialog.getByRole("textbox", { name: "やりたいこと" });
  const cancelButton = dialog.getByRole("button", { name: "キャンセル" });
  const closeButton = dialog.getByRole("button", { name: "やりたいことを追加を閉じる" });
  await page.keyboard.press("Shift+Tab");
  await expect(closeButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(firstInput).toBeFocused();
  await firstInput.fill("キャンセルする入力");
  await cancelButton.click();
  await page.getByRole("button", { name: "破棄して閉じる" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  dialog = wishlistDialog(page);
  const reopenedInput = dialog.getByRole("textbox", { name: "やりたいこと" });
  await expect(reopenedInput).toHaveValue("");
  await reopenedInput.fill("Escapeで閉じる入力");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "破棄して閉じる" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  dialog = wishlistDialog(page);
  const backdropDraft = dialog.getByRole("textbox", { name: "やりたいこと" });
  await backdropDraft.fill("外側では閉じない入力");
  // V164: the confirm that closed above leaves the DOM only after its close motion; wait for it so
  // the backdrop below is the only one on the screen.
  await expect(page.locator('[data-exiting="true"]')).toHaveCount(0);
  await page.locator(".modalBackdrop").click({ position: { x: 2, y: 2 } });
  await expect(dialog).toBeVisible();
  await expect(backdropDraft).toHaveValue("外側では閉じない入力");
  await dialog.getByRole("button", { name: "やりたいことを追加を閉じる" }).click();
  await page.getByRole("button", { name: "破棄して閉じる" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect((await currentConfig(page)).inbox).toEqual(initialItems);
});

test("Wishlist IME confirmation does not submit until a later Enter", async ({ page }) => {
  const fixture = createPublicFixture();
  const initialCount = fixture.config.inbox.length;
  await prepare(page, fixture);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await wishlistAddButton(page).click();
  const dialog = wishlistDialog(page);
  const input = dialog.getByRole("textbox", { name: "やりたいこと" });
  await input.fill("日本語変換中の入力");
  const beforeSaves = await saveConfigCount(page);

  await input.dispatchEvent("compositionstart");
  await input.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  await expect(dialog).toBeVisible();
  expect(await saveConfigCount(page)).toBe(beforeSaves);

  await input.dispatchEvent("compositionend");
  await input.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).inbox).toHaveLength(initialCount + 1);
});

test("Wishlist edit keeps every dirty field through backdrop clicks and discard Return", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const original = structuredClone(fixture.config.inbox);
  await prepare(page, fixture);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await waitForStableRects(page, [".inboxBand .inboxList"]);
  const row = page.locator('[data-inbox-id="sample-later"]');
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "やりたいこと編集" });
  const text = dialog.getByRole("textbox", { name: "やりたいこと" });
  await text.fill("編集中のやりたいこと");

  await page.locator(".modalBackdrop").click({ position: { x: 2, y: 2 } });
  await expect(dialog).toBeVisible();
  await expect(text).toHaveValue("編集中のやりたいこと");
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  const confirmation = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await confirmation.getByRole("button", { name: "戻る" }).click();
  await expect(text).toHaveValue("編集中のやりたいこと");
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await page.getByRole("button", { name: "破棄して閉じる" }).click();
  expect((await currentConfig(page)).inbox).toEqual(original);
});

test("Wishlist save failure keeps the dialog and draft for retry", async ({ page }) => {
  const fixture = createPublicFixture();
  const initialCount = fixture.config.inbox.length;
  await prepare(page, fixture);
  await setSaveFailure(page, true);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await wishlistAddButton(page).click();
  const dialog = wishlistDialog(page);
  const input = dialog.getByRole("textbox", { name: "やりたいこと" });
  await input.fill("失敗後も残す入力");
  await dialog.getByRole("button", { name: "保存" }).click();

  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue("失敗後も残す入力");
  await expect(dialog.getByRole("alert")).toContainText("内容を残したまま");
  expect((await currentConfig(page)).inbox).toHaveLength(initialCount);

  await setSaveFailure(page, false);
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).inbox).toHaveLength(initialCount + 1);
});

test("Project metadata editing preserves its separate NextStep package", async ({ page }) => {
  await prepare(page);
  const projectOpener = page.getByRole("button", { name: "プロジェクトを追加", exact: true });
  await projectOpener.click();
  let projectDialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await expect(projectDialog).toContainText("継続して進めるテーマを登録します。");
  await expect(projectDialog.getByRole("textbox", { name: "プロジェクト名" })).toBeFocused();
  await expect(projectDialog.getByRole("textbox", { name: "行動" })).toHaveCount(0);
  await expect(projectDialog.getByRole("spinbutton")).toHaveCount(0);
  await projectDialog.getByRole("button", { name: "キャンセル" }).click();

  const before = (await currentConfig(page)).projects.find(
    (project) => project.id === "sample-learning",
  );
  expect(before).toBeTruthy();
  await page.locator('[data-project-id="sample-learning"] .nextStepProjectRegion').click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  projectDialog = page.getByRole("dialog", { name: "プロジェクトを編集" });
  await projectDialog.getByRole("textbox", { name: "目標（任意）" }).fill("更新した目標");
  await projectDialog.getByRole("button", { name: "保存" }).click();
  const after = (await currentConfig(page)).projects.find(
    (project) => project.id === "sample-learning",
  );
  expect(after?.id).toBe(before!.id);
  expect(after?.northStar).toBe("更新した目標");
  expect(after?.nextStep).toEqual(before!.nextStep);
});
