import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

type InvokeCall = { command: string; args: Record<string, unknown> };

type VisualQaControl = {
  invokeCalls: InvokeCall[];
};

async function prepare(page: Page, width = 1440) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });
  await installTauriMock(page, createPublicFixture());
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator("main, [role=main]").first()).toBeVisible();
}

async function openMaintenance(page: Page) {
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "メンテナンス" }).click();
  return settings;
}

async function commandCount(page: Page, command: string) {
  return page.evaluate(
    (target) =>
      (
        window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
      ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter((call) => call.command === target).length,
    command,
  );
}

test("P83-01 Settings footer preserves behavior with Save left and Cancel right", async ({
  page,
}) => {
  await prepare(page);
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  const footer = settings.locator(".settingsDialogActions");
  const save = footer.getByRole("button", { name: "保存", exact: true });
  const cancel = footer.getByRole("button", { name: "キャンセル", exact: true });

  await expect(footer.getByRole("button")).toHaveText(["保存", "キャンセル"]);
  const saveBox = await save.boundingBox();
  const cancelBox = await cancel.boundingBox();
  expect(saveBox).not.toBeNull();
  expect(cancelBox).not.toBeNull();
  expect(saveBox!.x).toBeLessThan(cancelBox!.x);
  await expect(save).toHaveClass(/settingsSaveButton/);
  await expect(cancel).toHaveClass(/settingsCancelButton/);
  // V165 PR 2.6: nothing is changed yet, so 保存 is disabled and not the green role.
  await expect(save).toBeDisabled();

  await settings.getByRole("tab", { name: "基本" }).click();
  await settings.getByRole("checkbox", { name: "常に手前" }).click();
  await expect(save).toBeEnabled();

  await settings.getByRole("tab", { name: "ショートカット" }).click();
  await settings.getByRole("button", { name: "登録", exact: true }).first().click();
  await expect(save).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(save).toBeEnabled();

  await cancel.click();
  await expect(
    page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" }),
  ).toBeVisible();
});

test("P83-01 Maintenance groups keep immediate and confirmed handlers at narrow width", async ({ page }) => {
  await prepare(page, 860);
  const settings = await openMaintenance(page);
  const groups = settings.locator(".maintenanceGroup");

  await expect(groups).toHaveCount(4);
  await expect(groups.locator("h4")).toHaveText([
    "データ・フォルダ",
    "表示を直す",
    "手順書",
    "初期化",
  ]);

  const data = settings.getByRole("region", { name: "データ・フォルダ" });
  const display = settings.getByRole("region", { name: "表示を直す" });
  const instructions = settings.getByRole("region", { name: "手順書", exact: true });
  const reset = settings.getByRole("region", { name: "初期化" });

  await expect(data.locator("button > span")).toHaveText([
    "今日の活動ログをコピー",
    "データフォルダを開く",
    "バックアップフォルダを開く",
  ]);
  await expect(display.locator("button > span")).toHaveText([
    "アイコンを作り直す",
    "ミニの位置を戻す",
    "手順書の位置を戻す",
  ]);
  await expect(instructions.locator("button > span")).toHaveText(["手順書一覧を再読み込み"]);
  await expect(reset).toContainText("Life Launcherを初回起動時の状態へ戻します。");
  // V165 PR 3.8: 「タスクを初期化」 sits beside the software reset.
  await expect(reset.getByRole("button")).toHaveText(["タスクを初期化", "ソフトウェアリセット"]);
  await expect(reset).toHaveClass(/maintenanceGroup--reset/);

  await data.getByRole("button", { name: "今日の活動ログをコピー" }).click();
  await expect(page.locator(".toast").last()).toContainText("今日の活動ログをコピーしました");
  expect(await commandCount(page, "load_session_entries")).toBeGreaterThan(0);

  await data.getByRole("button", { name: "データフォルダを開く" }).click();
  expect(await commandCount(page, "open_data_folder")).toBe(1);
  await expect(page.locator(".toast").last()).toContainText("データフォルダを開きました");
  await data.getByRole("button", { name: "バックアップフォルダを開く" }).click();
  expect(await commandCount(page, "open_config_backups")).toBe(1);
  await expect(page.locator(".toast").last()).toContainText("バックアップフォルダを開きました");

  await display.getByRole("button", { name: "アイコンを作り直す" }).click();
  let confirmation = page.getByRole("dialog", { name: "アイコンキャッシュを再生成しますか？" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "再生成する", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("アイコンキャッシュを再生成しました");
  expect(await commandCount(page, "delete_button_icon_cache")).toBeGreaterThan(0);
  await display.getByRole("button", { name: "ミニの位置を戻す" }).click();
  confirmation = page.getByRole("dialog", { name: "ミニウィンドウ位置をリセットしますか？" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "リセットする", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("ミニウィンドウ位置をリセットしました");
  expect(await commandCount(page, "save_config")).toBeGreaterThan(0);
  await display.getByRole("button", { name: "手順書の位置を戻す" }).click();
  confirmation = page.getByRole("dialog", {
    name: "手順書ウィンドウ位置をリセットしますか？",
  });
  await expect(confirmation).toBeVisible();
  await expect(
    confirmation.getByRole("button", { name: "リセットする", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");

  await instructions.getByRole("button", { name: "手順書一覧を再読み込み" }).click();
  await expect(page.locator(".toast").last()).toContainText("手順書一覧を再読み込みしました");
  expect(await commandCount(page, "plugin:event|emit")).toBeGreaterThan(0);

  const beforeResetClick = await commandCount(page, "software_reset");
  await reset.getByRole("button", { name: "ソフトウェアリセット" }).click();
  expect(await commandCount(page, "software_reset")).toBe(beforeResetClick);
  await page.getByRole("dialog", { name: "リセット前にバックアップしますか？" })
    .getByRole("button", { name: "キャンセル", exact: true }).click();
  const footer = settings.locator(".settingsDialogActions");
  const cancel = footer.getByRole("button", { name: "キャンセル", exact: true });
  await expect(footer).toBeInViewport();
  await expect(cancel).toBeInViewport();
  await cancel.click();
  await expect(settings).toHaveCount(0);
});

test("P83-01 Maintenance controls follow a complete keyboard tab sequence", async ({ page }) => {
  await prepare(page);
  const settings = await openMaintenance(page);
  const expected = [
    "今日の活動ログをコピー",
    "データフォルダを開く",
    "バックアップフォルダを開く",
    "アイコンを作り直す",
    "ミニの位置を戻す",
    "手順書の位置を戻す",
    "手順書一覧を再読み込み",
    // V165 PR 3.8: 「タスクを初期化」 comes first, beside the software reset.
    "タスクを初期化",
    "ソフトウェアリセット",
    "リリースページを開く",
    // V165 PR 2.6: 未変更の 保存 は disabled なので Tab の列から外れ、次は キャンセル。
    "キャンセル",
  ];

  const first = settings.getByRole("button", { name: expected[0], exact: true });
  await first.focus();
  await expect(first).toBeFocused();
  for (const label of expected.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(settings.getByRole("button", { name: label, exact: true })).toBeFocused();
  }
});

test("maintenance arrows keep row order, return to the tab and reveal offscreen actions", async ({ page }) => {
  await prepare(page, 860);
  await page.setViewportSize({ width: 860, height: 560 });
  const settings = await openMaintenance(page);
  const tab = settings.getByRole("tab", { name: "メンテナンス" });
  await tab.focus();
  const move = async (key: string, label: string) => {
    await page.keyboard.press("Arrow" + key);
    const target = settings.getByRole("button", { name: label, exact: true });
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 1 });
  };
  await move("Down", "今日の活動ログをコピー");
  await move("Right", "データフォルダを開く");
  await move("Left", "今日の活動ログをコピー");
  await page.keyboard.press("ArrowUp");
  await expect(tab).toBeFocused();
  await move("Down", "今日の活動ログをコピー");
  await move("Down", "データフォルダを開く");
  await move("Right", "バックアップフォルダを開く");
  await move("Down", "アイコンを作り直す");
  await move("Right", "ミニの位置を戻す");
  await move("Right", "手順書の位置を戻す");
  await move("Down", "手順書一覧を再読み込み");
  await move("Down", "タスクを初期化");
  await move("Right", "ソフトウェアリセット");
  const reset = settings.getByRole("region", { name: "初期化" });
  const tasks = reset.getByRole("button", { name: "タスクを初期化" });
  const software = reset.getByRole("button", { name: "ソフトウェアリセット" });
  await expect(tasks).toHaveAccessibleDescription(/設定・記録は残ります。.*自動でバックアップ/);
  await expect(software).toHaveAccessibleDescription(/初回起動時の状態.*次の画面でバックアップするか選べます/);
  await expect(tasks).toHaveCSS("color", "rgb(255, 180, 173)");
  await expect(software).toHaveCSS("color", "rgb(255, 180, 173)");
  const left = (await tasks.boundingBox())!;
  const right = (await software.boundingBox())!;
  expect(left.x + left.width).toBeLessThan(right.x);
  expect(Math.abs(left.y - right.y)).toBeLessThan(1);
  await move("Left", "タスクを初期化");
  await move("Up", "手順書一覧を再読み込み");
  expect(await commandCount(page, "software_reset")).toBe(0);
});
