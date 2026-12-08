import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 F2: a dialog opened from a context-menu item (Shift+F10 or a row's 「…の操作」 button) gives
// the focus back to the control that opened the menu when it closes (Escape or its close / cancel
// button). When that control is gone (the Project was deleted), the focus goes to the same kind of
// control at the same place, then the one before it, then the section's add button.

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

const menu = (page: Page) => page.getByRole("menu", { name: "操作メニュー" });

type Opener = "keyboard" | "button";

/** Opens the menu with Shift+F10 on `row`, or with the 「…の操作」 button; returns the opener. */
async function openMenu(page: Page, row: Locator, how: Opener, menuButton?: Locator) {
  const opener = how === "keyboard" ? row : menuButton!;
  await opener.focus();
  if (how === "keyboard") await opener.press("Shift+F10");
  else await opener.press("Enter");
  await expect(menu(page)).toBeVisible();
  return opener;
}

/** Picks a menu item, waits for the dialog, closes it one way and checks where the focus is. */
async function pickAndClose(
  page: Page,
  opener: Locator,
  item: string,
  dialog: Locator,
  close: "Escape" | Locator,
) {
  await menu(page).getByRole("menuitem", { name: item, exact: true }).click();
  await expect(dialog).toBeVisible();
  if (close === "Escape") await page.keyboard.press("Escape");
  else await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
}

async function openRecords(page: Page) {
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  await expect(page.locator(".recordsView")).toBeVisible();
  await page.getByRole("tab", { name: "すべての記録" }).click();
  const row = page.locator(".recordsCompactRow").first();
  await expect(row).toBeVisible();
  return row;
}

test.describe("V170 F2 dialogs opened from a context menu give the focus back", () => {
  for (const how of ["keyboard", "button"] as const) {
    test(`実行記録を編集 (${how}): Escape and キャンセル`, async ({ page }) => {
      await prepare(page);
      const row = await openRecords(page);
      const dialog = page.getByRole("dialog", { name: "実行記録を編集" });
      const button = row.locator(".recordsSessionMenuButton");
      for (const close of ["Escape", dialog.getByRole("button", { name: "キャンセル" })] as const) {
        const opener = await openMenu(page, row, how, button);
        await pickAndClose(page, opener, "編集", dialog, close);
      }
    });
  }

  test("ボタン編集 in the main window (keyboard): Escape and the close button", async ({
    page,
  }) => {
    await prepare(page);
    const row = page.locator(".quickButton").first();
    const dialog = page.getByRole("dialog", { name: "ボタン編集" });
    for (const close of [
      "Escape",
      dialog.getByRole("button", { name: "ボタン編集を閉じる" }),
    ] as const) {
      const opener = await openMenu(page, row, "keyboard");
      await pickAndClose(page, opener, "編集", dialog, close);
    }
  });

  test("ボタン編集 in the dictionary window (keyboard): Escape and the close button", async ({
    page,
  }) => {
    await prepare(page, createPublicFixture(), "dictionary");
    const row = page.locator(".dictionaryTile").first();
    const dialog = page.getByRole("dialog", { name: "ボタン編集" });
    for (const close of [
      "Escape",
      dialog.getByRole("button", { name: "ボタン編集を閉じる" }),
    ] as const) {
      const opener = await openMenu(page, row, "keyboard");
      await pickAndClose(page, opener, "編集", dialog, close);
    }
  });

  test("グループ名変更 (keyboard): Escape and キャンセル", async ({ page }) => {
    await prepare(page);
    const row = page.locator(".quickGroupHeader").first();
    const dialog = page.getByRole("dialog", { name: "グループ名変更" });
    for (const close of ["Escape", dialog.getByRole("button", { name: "キャンセル" })] as const) {
      const opener = await openMenu(page, row, "keyboard");
      await pickAndClose(page, opener, "名前を変更", dialog, close);
    }
  });

  for (const how of ["keyboard", "button"] as const) {
    test(`プロジェクトを削除しますか？ (${how}): Escape and キャンセル`, async ({ page }) => {
      await prepare(page);
      const card = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
      const row = card.locator(".nextStepProjectRegion");
      const button = card.getByRole("button", { name: "ストレッチの次の一手の操作" });
      const dialog = page.getByRole("dialog", { name: "プロジェクトを削除しますか？" });
      for (const close of ["Escape", dialog.getByRole("button", { name: "キャンセル" })] as const) {
        const opener = await openMenu(page, row, how, button);
        await pickAndClose(page, opener, "プロジェクトを削除", dialog, close);
      }
    });
  }
});

test.describe("V170 F2 deleting the Project moves the focus to a control that is still there", () => {
  /** Both sample Projects deletable: nothing unfinished in Today uses them. */
  function deletableFixture() {
    const fixture = createPublicFixture();
    fixture.config.today.items = [];
    return fixture;
  }

  async function deleteFrom(page: Page, opener: Locator, how: Opener) {
    await opener.focus();
    if (how === "keyboard") await opener.press("Shift+F10");
    else await opener.press("Enter");
    await menu(page).getByRole("menuitem", { name: "プロジェクトを削除", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "プロジェクトを削除しますか？" });
    await dialog.getByRole("button", { name: "関連項目も削除", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }

  test("the 「…の操作」 button: the next Project's button, then the add button", async ({
    page,
  }) => {
    await prepare(page, deletableFixture());
    const learning = page.locator('.nextStepCard[data-project-id="sample-learning"]');
    const stretch = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
    await deleteFrom(
      page,
      learning.getByRole("button", { name: "サンプル学習の次の一手の操作" }),
      "button",
    );
    await expect(learning).toHaveCount(0);
    const stretchButton = stretch.getByRole("button", { name: "ストレッチの次の一手の操作" });
    await expect(stretchButton).toBeFocused();

    await deleteFrom(page, stretchButton, "button");
    await expect(stretch).toHaveCount(0);
    await expect(page.locator(".nextStepHeaderAdd--project")).toBeFocused();
  });

  test("Shift+F10 on the Project: the next Project's row, then the add button", async ({
    page,
  }) => {
    await prepare(page, deletableFixture());
    const learning = page.locator('.nextStepCard[data-project-id="sample-learning"]');
    const stretch = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
    await deleteFrom(page, learning.locator(".nextStepProjectRegion"), "keyboard");
    await expect(learning).toHaveCount(0);
    await expect(stretch.locator(".nextStepProjectRegion")).toBeFocused();

    await deleteFrom(page, stretch.locator(".nextStepProjectRegion"), "keyboard");
    await expect(stretch).toHaveCount(0);
    await expect(page.locator(".nextStepHeaderAdd--project")).toBeFocused();
  });
});
