import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 D2: sidebar groups and dictionary pages, as the owner asked (2026-12-10 22:09).
// 1 A folder named like `12.ラノベ - novel` keeps its whole name as the label.
// 2 「グループを追加」 can also make the dictionary page of the same name (on by default).
// 3 An item put in a group lands on the dictionary page of the same name.

type QaControl = { currentConfig: () => AppConfig };

const savedConfig = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

function withGroupPage(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.config.overlayPages = [
    { id: "tools", name: "ツール" },
    { id: "reference", name: "参考資料" },
    { id: "material", name: "資料" },
  ];
  return fixture;
}

async function prepare(page: Page, fixture: VisualQaFixture = createPublicFixture()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 720 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".sidebar")).toBeVisible();
}

async function openBuilder(page: Page, group?: string) {
  await (
    group ? page.locator(".quickGroupHeader", { hasText: group }) : page.locator(".topBrand")
  ).click({ button: "right" });
  await page.getByRole("menuitem", { name: "ボタンを追加" }).click();
  return page.getByRole("dialog", { name: "Button Builder" });
}

test("v1.8.0 D2 a folder keeps its whole name; a file loses only a real extension", async ({
  page,
}) => {
  await prepare(page);
  const dialog = await openBuilder(page);
  await dialog.getByRole("button", { name: "フォルダ" }).click();
  await dialog
    .getByRole("textbox", { name: "フォルダ", exact: true })
    .fill("X:\\books\\12.ラノベ - novel");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("12.ラノベ - novel");

  await dialog.getByRole("button", { name: "ファイル" }).click();
  const file = dialog.getByRole("textbox", { name: "ファイル", exact: true });
  await file.fill("X:\\books\\12.ラノベ - novel.txt");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("12.ラノベ - novel");
  await file.fill("X:\\books\\12.ラノベ - novel");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("12.ラノベ - novel");
  await file.fill("X:\\books\\report.pdf");
  await expect(dialog.getByRole("textbox", { name: "ラベル" })).toHaveValue("report");
});

test("v1.8.0 D2 「グループを追加」 also makes the dictionary page, unless unticked", async ({ page }) => {
  await prepare(page);
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "グループを追加" }).click();
  const dialog = page.getByRole("dialog", { name: "グループ追加" });
  const also = dialog.getByRole("checkbox", { name: "辞書にも同じ名前のページを作る" });
  await expect(also).toBeChecked();
  await dialog.getByRole("textbox", { name: "グループ名" }).fill("ゲーム");
  await dialog.getByRole("button", { name: "追加" }).click();
  await expect(dialog).toBeHidden();
  let config = await savedConfig(page);
  expect(config.groups).toContain("ゲーム");
  expect((config.overlayPages ?? []).map((item) => item.name)).toEqual(["ツール", "参考資料", "ゲーム"]);

  // Unticked: only the group.
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "グループを追加" }).click();
  await expect(also).toBeChecked();
  await dialog.getByRole("textbox", { name: "グループ名" }).fill("音楽");
  await also.uncheck();
  await dialog.getByRole("button", { name: "追加" }).click();
  config = await savedConfig(page);
  expect(config.groups).toContain("音楽");
  expect((config.overlayPages ?? []).map((item) => item.name)).not.toContain("音楽");

  // A page of that name already there is used as it is (no second one).
  await page.locator(".topBrand").click({ button: "right" });
  await page.getByRole("menuitem", { name: "グループを追加" }).click();
  await dialog.getByRole("textbox", { name: "グループ名" }).fill("ツール");
  await dialog.getByRole("button", { name: "追加" }).click();
  config = await savedConfig(page);
  expect((config.overlayPages ?? []).filter((item) => item.name === "ツール")).toHaveLength(1);

  // Renaming a group has no such box.
  await page.locator(".quickGroupHeader", { hasText: "ゲーム" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  await expect(
    page.getByRole("dialog", { name: "グループ名変更" }).getByRole("checkbox"),
  ).toHaveCount(0);
});

test("v1.8.0 D2 an item put in a group starts on the dictionary page of the same name", async ({
  page,
}) => {
  await prepare(page, withGroupPage());
  const dialog = await openBuilder(page, "資料");
  const pageSelect = dialog.getByRole("combobox", { name: "辞書ページ" });
  await expect(pageSelect).toHaveValue("material");

  // Another group without a page: back to 未分類; back to 資料: its page again.
  const group = dialog.getByRole("combobox", { name: "既存のグループ" });
  await group.selectOption("リンク");
  await expect(pageSelect).toHaveValue("");
  await group.selectOption("資料");
  await expect(pageSelect).toHaveValue("material");

  // Picked by hand: the page stays when the group changes.
  await pageSelect.selectOption("tools");
  await group.selectOption("リンク");
  await expect(pageSelect).toHaveValue("tools");

  await group.selectOption("資料");
  await pageSelect.selectOption("material");
  await dialog.getByRole("button", { name: "フォルダ" }).click();
  await dialog.getByRole("textbox", { name: "フォルダ", exact: true }).fill("X:\\books\\shelf\\");
  await dialog.getByRole("button", { name: "追加", exact: true }).click();
  await expect(dialog).toBeHidden();
  const saved = (await savedConfig(page)).buttons.find((button) => button.label === "shelf");
  expect(saved?.group).toBe("資料");
  expect(saved?.overlayPageId).toBe("material");
});

test("v1.8.0 D2 the edit dialog moves the page with the group unless it was picked", async ({
  page,
}) => {
  const fixture = withGroupPage();
  fixture.config.buttons = fixture.config.buttons.map((button) =>
    button.id === "sample-documents" ? { ...button, group: "資料", overlayPageId: "material" } : button,
  );
  await prepare(page, fixture);
  await page.locator(".quickButton", { hasText: "サンプル資料" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  const pageSelect = dialog.locator(".fieldStack", { hasText: "辞書ページ" }).locator("select");
  await expect(pageSelect).toHaveValue("material");
  await dialog.getByRole("combobox", { name: "既存のグループ" }).selectOption("リンク");
  await expect(pageSelect).toHaveValue("");
  await expect(dialog).toContainText("グループを変えると、同じ名前の辞書ページへ移ります");
});
