import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import type { AppConfig } from "../../../src/types";

// V170 X3 (owner 2026-12-10): プロジェクトを編集 gets 「行動」 between 色とアイコン and 危険な操作. It
// starts closed and edits the Next Step's text and what it opens (buttons, instruction); the rest
// of the Next Step stays in 次の一手を編集. It is saved with the Project.

type QaControl = { currentConfig: () => AppConfig };

const savedConfig = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

async function open(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".nextStepCard").first()).toBeVisible();
}

async function editProject(page: Page, nextStepText: string) {
  await page.locator(".nextStepCard").filter({ hasText: nextStepText }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを編集" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("V170-X3 「行動」 starts closed between 色とアイコン and 危険な操作, and shows the Next Step", async ({
  page,
}) => {
  await open(page);
  const dialog = await editProject(page, "資料を1ページ読む");
  const toggle = dialog.getByRole("button", { name: /^行動/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toContainText("資料を1ページ読む");
  await expect(dialog.getByRole("textbox", { name: "次の一手" })).toHaveCount(0);
  const headings = await dialog.locator("h3").allTextContents();
  expect(headings.map((text) => text.replace(/資料を1ページ読む/, "").trim())).toEqual([
    "基本",
    "色とアイコン",
    "行動",
    "危険な操作",
  ]);
  await expect(dialog.locator(".projectDangerZone p")).toHaveText(
    "このプロジェクトと現在登録されている関連項目を削除します。",
  );

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("textbox", { name: "次の一手" })).toHaveValue("資料を1ページ読む");
  await expect(dialog.getByRole("button", { name: "サンプル資料を外す" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "＋ ボタン・手順書を足す" })).toBeVisible();
});

test("V170-X3 the Next Step's text is saved with the Project, keeping its other settings", async ({
  page,
}) => {
  await open(page);
  const before = (await savedConfig(page)).projects.find(
    (project) => project.id === "sample-stretch",
  )!;
  const dialog = await editProject(page, "5分だけ体を動かす");
  await dialog.getByRole("button", { name: /^行動/ }).click();
  const field = dialog.getByRole("textbox", { name: "次の一手" });
  await field.fill("10分だけ体を動かす");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const after = (await savedConfig(page)).projects.find(
    (project) => project.id === "sample-stretch",
  )!;
  expect(after.nextStep?.text).toBe("10分だけ体を動かす");
  expect(after.nextStep?.defaultTimerMinutes).toBe(before.nextStep?.defaultTimerMinutes);
  expect(after.nextStep?.shortTimerMinutes).toBe(before.nextStep?.shortTimerMinutes);
  expect(after.nextStep?.generationId).toBe(before.nextStep?.generationId);
  await expect(
    page.locator(".nextStepCard").filter({ hasText: "10分だけ体を動かす" }),
  ).toBeVisible();
});

test("V170-X3 a Next Step used by an unfinished Today item is not changed from here either", async ({
  page,
}) => {
  await open(page);
  const dialog = await editProject(page, "資料を1ページ読む");
  await dialog.getByRole("button", { name: /^行動/ }).click();
  await dialog.getByRole("button", { name: "サンプル資料を外す" }).click();
  await expect(dialog.getByRole("button", { name: "サンプル資料を外す" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText(
    "未完了の「今日の3件」に入っているため",
  );
  await expect(dialog).toBeVisible();
  const project = (await savedConfig(page)).projects.find((item) => item.id === "sample-learning")!;
  expect(project.nextStep?.buttonIds).toEqual(["sample-documents"]);
});

test("V170-X3 an empty Next Step is not saved, and a change asks before closing", async ({
  page,
}) => {
  await open(page);
  const dialog = await editProject(page, "5分だけ体を動かす");
  await dialog.getByRole("button", { name: /^行動/ }).click();
  await dialog.getByRole("textbox", { name: "次の一手" }).fill("");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("次の一手を入力してください");
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" })).toBeVisible();
});

test("V170-X3 adding a Project has no 「行動」", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "プロジェクトを追加" }).first().click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^行動/ })).toHaveCount(0);
});

test("V170-X3 a button is added through the same picker, and Escape there closes only the picker", async ({
  page,
}) => {
  await open(page);
  const dialog = await editProject(page, "5分だけ体を動かす");
  await dialog.getByRole("button", { name: /^行動/ }).click();

  await dialog.getByRole("button", { name: "＋ ボタン・手順書を足す" }).click();
  await page.getByRole("menuitem", { name: "ボタンを選ぶ" }).click();
  const picker = page.getByRole("dialog", { name: "開始環境を選ぶ" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "＋ ボタン・手順書を足す" }).click();
  await page.getByRole("menuitem", { name: "ボタンを選ぶ" }).click();
  await picker.getByRole("option", { name: /サンプルエディター/ }).click();
  await picker.getByRole("button", { name: "選択", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "サンプルエディターを外す" })).toBeVisible();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const project = (await savedConfig(page)).projects.find((item) => item.id === "sample-stretch")!;
  expect(project.nextStep?.buttonIds).toEqual(["sample-editor"]);
});
