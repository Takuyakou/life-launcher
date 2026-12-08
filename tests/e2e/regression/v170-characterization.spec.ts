import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 S0-2: characterization tests written before the App state clean-up (A0–A7). They pin the
// current behaviour only where no existing test does:
//   1. Focus returns to the control that opened a dialog / menu, for the closings that no test
//      checked yet (the table is in the S0-2 report). Dialogs opened from a context menu item
//      (record edit, button edit, group rename, project delete confirm) dropped the focus to
//      <body>; V170 F2 fixed that and pins it in v170-f2-menu-dialog-focus.spec.ts.
//   2. Starting a software reset and restoring a backup close the open settings and their draft,
//      and leave no other dialog open, on the path where the reset fails (the screen stays) and
//      on the path where a restore finishes (the screen stays).

type InvokeCall = { command: string; args: Record<string, unknown> };
type QaWindow = Window & {
  __TAURI_INTERNALS__: {
    invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
  __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: InvokeCall[] };
};

async function prepare(
  page: Page,
  fixture: VisualQaFixture = createPublicFixture(),
  windowLabel: "main" | "dictionary" = "main",
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(
    windowLabel === "main" ? { width: 1366, height: 900 } : { width: 1000, height: 640 },
  );
  await installTauriMock(page, fixture, windowLabel);
  await page.goto(windowLabel === "main" ? "/" : "/?view=dictionary");
  await waitForBundledFonts(page);
  if (windowLabel === "main") await expect(page.locator(".doNowBand")).toBeVisible();
  else await expect(page.locator(".dictionaryTile").first()).toBeVisible();
}

/** Opens a context menu from the keyboard (Shift+F10) on a focused control. */
async function openMenuFromKeyboard(page: Page, opener: Locator) {
  await opener.focus();
  await opener.press("Shift+F10");
  await expect(page.getByRole("menu", { name: "操作メニュー" })).toBeVisible();
}

// --- 1. focus return ---------------------------------------------------------------------------

test.describe("V170 focus returns to the opener", () => {
  test("設定: キャンセル and the close button", async ({ page }) => {
    await prepare(page);
    const opener = page.getByRole("button", { name: "設定を開く" });
    const dialog = page.getByRole("dialog", { name: "設定" });

    await opener.focus();
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog
      .locator(".settingsDialogActions")
      .getByRole("button", { name: "キャンセル" })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "設定を閉じる" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("実行記録を追加: Escape and キャンセル", async ({ page }) => {
    await prepare(page);
    await page.getByRole("button", { name: "記録ビューを開く" }).click();
    const records = page.locator(".recordsView");
    await expect(records).toBeVisible();
    await page.getByRole("tab", { name: "すべての記録" }).click();
    const opener = records.getByRole("button", { name: "実行記録を追加" });
    const dialog = page.getByRole("dialog", { name: "実行記録を追加" });

    await opener.focus();
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "キャンセル" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("今日やるものを選ぶ: the close button", async ({ page }) => {
    await prepare(page);
    const opener = page.getByRole("button", { name: "今日やるものを選ぶ" });
    const dialog = page.getByRole("dialog", { name: "今日やるものを選ぶ" });
    await opener.focus();
    await opener.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "今日やるものを選ぶを閉じる" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("検索 opened with Ctrl+F: Escape", async ({ page }) => {
    await prepare(page);
    const before = page.locator(".doNowStartPrimary");
    await before.focus();
    await page.keyboard.press("Control+f");
    const dialog = page.getByRole("dialog", { name: "検索" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(before).toBeFocused();
  });

  test("the 今日の3件 row menu: Escape", async ({ page }) => {
    await prepare(page);
    const opener = page.locator(".todayRow").first();
    await openMenuFromKeyboard(page, opener);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "操作メニュー" })).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});

// --- 2. closing everything on reset / restore --------------------------------------------------

/** Opens the settings and leaves a draft (an unsaved change in the first number field). */
async function openSettingsWithDraft(page: Page) {
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await expect(settings).toBeVisible();
  const field = settings.locator('input[type="number"]').first();
  const saved = await field.inputValue();
  await field.fill(String(Number(saved) + 3));
  return { settings, field, saved };
}

async function expectSettingsDraftGone(page: Page, saved: string) {
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await expect(settings).toBeVisible();
  await expect(settings.locator('input[type="number"]').first()).toHaveValue(saved);
}

async function installBackend(page: Page, options: { resetFailure?: string; restore?: boolean }) {
  await page.evaluate((backend) => {
    const target = window as unknown as QaWindow;
    const original = target.__TAURI_INTERNALS__.invoke.bind(target.__TAURI_INTERNALS__);
    target.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === "software_reset") {
        target.__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.push({ command, args });
        if (backend.resetFailure) throw new Error(backend.resetFailure);
        return { restartRequested: true };
      }
      if (backend.restore && command === "select_backup_zip") {
        return "C:\\PublicDemo\\Backups\\restore.zip";
      }
      if (backend.restore && command === "restore_backup") {
        target.__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.push({ command, args });
        return original("load_config", {});
      }
      return original(command, args);
    };
  }, options);
}

async function startReset(page: Page, settings: Locator) {
  await settings.getByRole("tab", { name: "メンテナンス" }).click();
  await settings.getByRole("button", { name: "ソフトウェアリセット" }).click();
  await page
    .getByRole("dialog", { name: "リセット前にバックアップしますか？" })
    .getByRole("button", { name: "バックアップせず続行" })
    .click();
  const final = page.getByRole("dialog", { name: "ソフトウェアリセットを実行しますか？" });
  await final.getByRole("button", { name: "ソフトウェアリセット", exact: true }).click();
  return final;
}

test.describe("V170 reset and restore close the open dialogs", () => {
  test("starting a software reset closes the settings and leaves only the progress dialog", async ({
    page,
  }) => {
    await prepare(page);
    await installBackend(page, {});
    const { settings } = await openSettingsWithDraft(page);
    await startReset(page, settings);
    const progress = page.getByRole("dialog", { name: "Life Launcherを再起動しています" });
    await expect(progress).toBeVisible();
    await expect(settings).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
  });

  test("a failed software reset keeps the screen; the settings and their draft are gone", async ({
    page,
  }) => {
    await prepare(page);
    await installBackend(page, { resetFailure: "Synthetic reset failure" });
    const { settings, saved } = await openSettingsWithDraft(page);
    const final = await startReset(page, settings);
    await expect(page.locator(".toast").last()).toContainText(
      "ソフトウェアリセットに失敗しました: Synthetic reset failure",
    );
    await expect(settings).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(final).toBeVisible();
    await final.getByRole("button", { name: "キャンセル" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectSettingsDraftGone(page, saved);
  });

  test("restoring a backup keeps the screen; the settings and their draft are gone", async ({
    page,
  }) => {
    await prepare(page);
    await installBackend(page, { restore: true });
    const { settings, saved } = await openSettingsWithDraft(page);
    await settings.getByRole("tab", { name: "バックアップ" }).click();
    await settings.getByRole("button", { name: "バックアップから復元", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "バックアップから復元しますか？" });
    await confirm.getByRole("button", { name: "復元する" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(settings).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectSettingsDraftGone(page, saved);
  });
});
