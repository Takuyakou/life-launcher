import { expect, test, type Page, type Locator } from "@playwright/test";
import { createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import { sampleClips } from "../support/clipFixtures";

async function openLibrary(page: Page) {
  const fixture = createPublicFixture();
  const folder = "C:\\PublicDemo\\Instructions\\";
  fixture.instructionExtraEntries = ["test3", "メモ"].map((name) => ({
    name: name + ".clips",
    path: folder + name + ".clips",
    kind: "file",
    extension: "clips",
    modifiedAt: 1,
    readOnly: false,
  }));
  fixture.clipCollections = Object.fromEntries(
    fixture.instructionExtraEntries.map((entry) => [
      entry.path,
      { items: sampleClips(), modifiedAt: 1 },
    ]),
  );
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction");
  await waitForBundledFonts(page);
  await expect(page.locator(".libraryToggle").first()).toHaveAccessibleName("フォルダ");
}
const section = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function drag(page: Page, a: Locator, b: Locator) {
  await a.click({ trial: true });
  await b.click({ trial: true });
  const start = await a.boundingBox(),
    end = await b.boundingBox();
  if (!start || !end) throw Error("Missing row");
  await page.mouse.move(start.x + 15, start.y + 12);
  await page.mouse.down();
  await page.mouse.move(end.x + 18, end.y + 5, { steps: 10 });
  await expect(page.locator(".libraryGhost")).toBeVisible();
  await expect(page.locator(".libraryGhost [data-icon=grip]")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator(".libraryGhost")).toHaveCount(0);
}
test("section bands keep the hierarchy and disclosure arrows aligned at every width", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLibrary(page);
  await page.locator(".instructionTreeName").first().click();
  await section(page, "クリップ集").press("ArrowRight");
  await expect(section(page, "フォルダ")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".guideShortcut")).toHaveCount(2);
  await expect(page.locator(".instructionLibrary [data-icon=grip]")).toHaveCount(0);
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  const child = page.locator('.instructionTreeRow[aria-level="2"]').first();
  await expect(child).toBeVisible();
  const divider = page.getByRole("separator", { name: "手順書一覧の幅を調整" });
  const sidebar = page.locator(".instructionSidebar");
  for (const size of ["default", "Home", "ArrowRight", "End"]) {
    if (size !== "default") await divider.press(size);
    if (process.env.GUIDE_PREVIEW && (size === "default" || size === "Home")) {
      await page.mouse.move(1, 1);
      await sidebar.screenshot({ path: process.env.GUIDE_PREVIEW + "/bands-" + size + ".png" });
    }
    const arrows = await page.locator(".libraryToggle").evaluateAll((nodes) =>
      nodes.map((n) => {
        const label = n.querySelector("span")!.getBoundingClientRect();
        const arrow = n.querySelector(".libraryChevron")!.getBoundingClientRect();
        return {
          x: Math.round(arrow.right),
          clear: label.right <= arrow.left && arrow.right <= n.getBoundingClientRect().right + 1,
        };
      }),
    );
    expect(arrows).toHaveLength(5);
    expect(arrows.every((a) => a.clear)).toBe(true);
    expect(new Set(arrows.map((a) => a.x)).size).toBe(1);
    expect((await child.boundingBox())!.x).toBeGreaterThan((await root.boundingBox())!.x);
    expect((await root.boundingBox())!.x).toBeGreaterThan(
      (await section(page, "フォルダ").boundingBox())!.x,
    );
  }
});

test("library drag, folder icon and separate group preferences survive reopening", async ({
  page,
}) => {
  await openLibrary(page);
  const clips = section(page, "クリップ集");
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await drag(page, clips, section(page, "フォルダ"));
  await expect(page.locator(".libraryToggle").first()).toHaveAccessibleName("クリップ集");
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await clips.click();
  const list = page.locator('[data-library-id="clips"] .guideShortcut');
  await expect(list).toHaveCount(2);
  await expect(list.last()).toBeVisible();
  await drag(page, list.last(), list.first());
  await expect(list.first()).toHaveText("メモ");
  await expect(page.locator(".clipCollection")).toHaveCount(0);
  await page.locator(".libraryFolderIcon").first().click();
  await page.locator(".libraryIconMenu [data-project-icon=home]").click();
  await expect(page.locator(".libraryFolderIcon [data-project-icon=home]")).toBeVisible();
  await page.reload();
  await expect(page.locator(".libraryToggle").first()).toHaveAccessibleName("クリップ集");
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".libraryFolderIcon [data-project-icon=home]")).toBeVisible();
  await clips.press("ArrowRight");
  await expect(list.first()).toHaveText("メモ");
  await list.first().press("Alt+ArrowDown");
  await expect(list.last()).toHaveText("メモ");
  await section(page, "手順書・メモ").click();
  await expect(page.locator("[data-library-id=docs] .guideShortcut")).toHaveCount(2);
  await section(page, "Webページ").click();
  await expect(page.locator("[data-library-id=web] .guideShortcut")).toHaveText("reference");
});
test("tree rows move as siblings without opening the dragged document", async ({ page }) => {
  await openLibrary(page);
  await page.locator(".instructionTreeName").first().click();
  const rows = page.locator('.instructionTreeRow[aria-level="2"] .instructionTreeName');
  const first = rows.first();
  const last = rows.last();
  await expect(last).toBeVisible();
  const label = await last.innerText();
  await drag(page, last, first);
  await expect(first).toHaveText(label);
  await expect(page.locator(".instructionTreeRow--selected")).toHaveCount(0);
  await first.click();
  await expect(page.locator(".instructionTreeRow--selected")).toContainText(label);
});
for (const width of [1120, 620]) {
  test(`rename keeps the toolbar, cards and scroll position stable at ${width}px`, async ({
    page,
  }) => {
    await openLibrary(page);
    await section(page, "クリップ集").click();
    await page.locator(".guideShortcut").filter({ hasText: "test3" }).click();
    const heading = page.locator(".clipRename");
    const doc = page.locator(".instructionDocument--clips");
    const link = page.locator(".clipLinkField");
    const field = page.getByLabel("クリップ集の名前", { exact: true });
    await expect(heading).toBeVisible();
    await page.setViewportSize({ width, height: 580 });
    await link.fill("入力中のURL");
    await expect(page.locator(".clipCard").first()).toBeVisible();
    await doc.evaluate((el) => (el.scrollTop = 96));
    const metrics = () =>
      doc.evaluate((el) => ({
        title: el.querySelector(".guideClipTitle")!.getBoundingClientRect().height,
        link: el.querySelector(".clipLinkField")!.getBoundingClientRect().top,
        card: el.querySelector(".clipCard")!.getBoundingClientRect().top,
        scroll: el.scrollTop,
        overflow: el.scrollWidth - el.clientWidth,
      }));
    const start = await metrics();
    expect(start.scroll).toBeGreaterThan(0);
    const first = await page.locator(".clipCard").first().elementHandle();
    await heading.click();
    await expect(field).toBeFocused();
    expect.soft(await metrics()).toEqual(start);
    await field.fill("メモ");
    await field.press("Enter");
    await expect(page.locator(".clipRenameEdit [role=alert]")).toBeVisible();
    await expect(field).toBeFocused();
    expect.soft(await metrics()).toEqual(start);
    await field.press("Escape");
    await expect(heading).toBeFocused();
    expect.soft(await metrics()).toEqual(start);
    await heading.click();
    await field.fill("資料".repeat(24));
    await field.press("Enter");
    await expect(heading).toHaveText("資料".repeat(24));
    expect.soft(await metrics()).toEqual(start);
    expect.soft(await first.evaluate((el) => el.isConnected)).toBe(true);
    expect.soft(await link.inputValue()).toBe("入力中のURL");
    await expect(heading).toBeFocused({ timeout: 1000 });
  });
}

test("clip heading edits inline even with the sidebar closed, preserving the cards", async ({
  page,
}) => {
  await openLibrary(page);
  await section(page, "クリップ集").click();
  await page.locator(".guideShortcut").filter({ hasText: "test3" }).click();
  const heading = page.locator(".clipRename"),
    field = page.getByLabel("クリップ集の名前", { exact: true });
  await expect(heading).toHaveText("test3");
  const n = await page.locator(".clipCard").count();
  expect(n).toBeGreaterThan(0);
  await page.getByRole("button", { name: "手順書一覧を閉じる" }).click();
  await heading.click();
  await expect(field).toBeFocused();
  await field.fill("キャンセル");
  await field.press("Escape");
  await expect(heading).toHaveText("test3");
  await heading.click();
  await field.fill("メモ");
  await field.press("Enter");
  await expect(page.locator(".clipRenameEdit [role=alert]")).toContainText("同名");
  await field.fill("仕事の資料");
  await field.press("Enter");
  await expect(heading).toHaveText("仕事の資料");
  await expect(page.locator(".clipCard")).toHaveCount(n);
  await page.getByRole("button", { name: "手順書一覧を開く" }).click();
  await expect(page.locator(".guideShortcut[aria-current=page]")).toHaveText("仕事の資料");
  const favorite = page.locator('.clipCard[data-clip-id="x-102"] .clipFavorite');
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await page.locator(".clipLinkField").fill("未送信のリンク");
  await page.getByLabel("クリップ集の中を検索").fill("検索中");
  await heading.click();
  await field.fill("仕事の資料2");
  await page.locator(".clipRenameEdit").getByRole("button", { name: "保存" }).click();
  await expect(heading).toHaveText("仕事の資料2");
  await expect(page.getByLabel("クリップ集の中を検索")).toHaveValue("検索中");
  await page.locator(".guideShortcut").filter({ hasText: "メモ" }).click();
  await expect(heading).toHaveText("メモ");
  await expect(page.locator(".clipLinkField")).toHaveValue("");
  await expect(page.getByLabel("クリップ集の中を検索")).toHaveValue("");
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await page.locator(".guideShortcut").filter({ hasText: "仕事の資料2" }).click();
  await expect(heading).toHaveText("仕事の資料2");
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
});
