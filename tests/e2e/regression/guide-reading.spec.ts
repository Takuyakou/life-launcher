import { expect, test } from "@playwright/test";
import { bookPagePng, createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";

test("large document search keeps all matches navigable and limits live highlights", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.instructionDocuments = {
    ["C:\\PublicDemo\\Instructions\\guide.md"]: "# 長文\n\n" + "繰り返し検索のテスト。".repeat(1600),
  };
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction");
  await page.getByRole("button", {name: "Instructionsを展開する"}).click();
  await page.locator(".instructionTreeRow").filter({hasText: "guide.md"}).click();
  await expect(page.locator(".instructionDocument h1")).toHaveText("長文");
  await page.keyboard.press("Control+f");
  const field = page.getByRole("searchbox", {name: "本文を検索"});
  await field.fill("検索");
  await expect(page.locator(".guideFind small")).toHaveText("1 / 1600");
  expect(await page.evaluate(() => CSS.highlights.get("guide-results")?.size)).toBe(500);
  await field.press("Shift+Enter");
  await expect(page.locator(".guideFind small")).toHaveText("1600 / 1600");
  await field.press("Escape");
  expect(await page.evaluate(() => CSS.highlights.has("guide-hit"))).toBe(false);
});

test("reading, history, search and the live draft stay in the same viewer", async ({ page }) => {
  const fixture = createPublicFixture();
  const root = "C:\\PublicDemo\\Instructions\\";
  fixture.instructionDocuments = {
    [root + "guide.md"]:
      "# ブログ記事の書き方\n\n書き出しに迷ったときに開く手順書。まずは、読者がどんな場面で困っているかを一つだけ思い浮かべる。\n\n## 読者を一人に絞る\n\n**誰が、いつ、何に困っているか**を一文で書く。\n\n> 例　仕事を終えてパソコンを開いたけど、何から始めるか決められない。\n\n## 導入を3行で書く\n\n- 1行目に、読者が経験したことのある場面を書く。\n- 2行目に、そのときにうまくいかないことを伝える。\n- 3行目に、読み終えたあとにできることを書く。\n\n## 見出しを並べる\n\n" +
      "質問に答える順番で見出しを置く。\n\n".repeat(24),
  };
  const path = root + "あとで読む.clips";
  fixture.instructionExtraEntries = [
    {
      name: "あとで読む.clips",
      path,
      kind: "file",
      extension: "clips",
      modifiedAt: 1,
      readOnly: false,
    },
  ];
  fixture.clipCollections = { [path]: { items: sampleClips(), modifiedAt: 1 } };
  await page.route("http://asset.localhost/**", (r) =>
    r.fulfill({
      status: 200,
      contentType: "image/png",
      body: Buffer.from(bookPagePng(120, 80, [82, 112, 137]), "base64"),
    }),
  );
  await page.setViewportSize({ width: 1366, height: 810 });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction");
  await page.getByRole("button", { name: "Instructionsを展開する" }).click();
  await page.locator(".instructionTreeRow").filter({ hasText: "guide.md" }).click();
  const body = page.locator(".instructionDocument");
  await expect(body.locator("h1")).toHaveText("ブログ記事の書き方");
  const shot = async (name: string) => {
    if (!process.env.GUIDE_PREVIEW) return;
    await page.mouse.move(1, 1);
    await page.evaluate(() =>
      document.fonts.ready.then(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      ),
    );
    await page.screenshot({ path: process.env.GUIDE_PREVIEW + "/" + name + ".png" });
  };
  await shot("reader");
  await page.getByRole("button", { name: "手順書の操作ガイド" }).click();
  await expect(page.locator(".guideHelpPanel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".guideHelpPanel")).toBeHidden();
  await body.focus();
  await page.keyboard.press("Control+f");
  const field = page.getByRole("searchbox", { name: "本文を検索" });
  await field.fill("質問");
  await expect(page.locator(".guideFind small")).toHaveText("1 / 24");
  await field.press("Enter");
  await expect(page.locator(".guideFind small")).toHaveText("2 / 24");
  await field.press("Escape");
  await expect(field).toBeHidden();
  const top = await body.evaluate((e) => e.scrollTop);
  expect(top).toBeGreaterThan(0);
  await page.locator(".guideRelated button").filter({ hasText: "notes.txt" }).click();
  await expect(page.locator(".instructionPlainText")).toBeVisible();
  await page.getByRole("button", { name: "前の手順書" }).click();
  await expect(body.locator("h1")).toBeVisible();
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBe(top);
  await expect(body).toBeFocused();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(page.locator(".instructionPlainText")).toBeVisible();
  await expect(body).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(body.locator("h1")).toBeVisible();
  await expect(body).toBeFocused();
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBe(top);
  await page.keyboard.press("Control+f");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await page.locator(".instructionLockButton").press("Alt+ArrowRight");
  await expect(page.locator(".instructionPlainText")).toBeVisible();
  await expect(page.locator(".instructionLockButton")).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(body.locator("h1")).toBeVisible();
  await page.getByRole("button", { name: "手順書を編集" }).click();
  await shot("draft");
  await page.getByRole("button", { name: "太字", exact: true }).click();
  await expect(page.locator(".guidePreview")).toContainText("テキスト");
  await page.locator(".instructionEditorTextarea").fill("# 変更中");
  await expect(page.locator(".guidePreview h1")).toHaveText("変更中");
  await page.getByRole("button", { name: "破棄", exact: true }).click();
  const toggle = page.getByRole("button", {name:"クリップ集", exact:true});
  await expect(toggle).toHaveAttribute("aria-expanded","false");
  await toggle.click();
  await page.locator(".guideShortcut").first().click();
  await expect(page.locator(".clipCard").first()).toBeVisible();
  await shot("collection");
  const clips = page.getByRole("button", { name: "クリップ集", exact: true });
  await expect(clips).toHaveAttribute("aria-expanded", "true");
  await clips.click();
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".guideShortcut")).toHaveCount(0);
  await expect(page.locator(".clipCard").first()).toBeVisible();
  await clips.press("ArrowRight");
  await expect(page.locator(".guideShortcut[aria-current=page]")).toHaveText("あとで読む");
  await clips.press("ArrowLeft");
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await clips.press("Tab");
  await expect(page.getByRole("button", { name: "クリップ集を作成" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "手順書・メモ", exact: true })).toBeFocused();
  const search = page.getByPlaceholder("手順書を検索");
  await search.fill("guide");
  await expect(clips).toBeHidden();
  await search.clear();
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await clips.press("Enter");
  await expect(page.locator(".guideShortcut[aria-current=page]")).toBeVisible();
  await page.locator(".clipFilterButton").last().click();
  await expect(page.locator(".clipFilterButton").last()).toHaveAttribute("aria-pressed", "true");
  await page.locator(".clipFilterButton").first().click();
  await page.setViewportSize({ width: 660, height: 560 });
  await shot("small");
  expect(
    await page.locator(".instructionHeader").evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBe(true);
});

test("a collapsed empty clip group opens only after creation succeeds", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, createPublicFixture(), "life-launcher-instruction");
  await page.goto("/?view=instruction");
  const clips = page.getByRole("button", { name: "クリップ集", exact: true });
  const add = page.getByRole("button", { name: "クリップ集を作成" });
  const dialog = page.getByRole("dialog", { name: "手順書操作" });
  await expect(clips).toHaveAttribute("aria-expanded","false");
  await clips.press("Space");
  await expect(page.locator(".guideHint")).toBeVisible();
  await clips.press("Space");
  await expect(page.locator(".guideHint")).toBeHidden();
  await add.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(clips).toHaveAttribute("aria-expanded", "false");
  await add.click();
  await dialog.getByLabel("名前").fill("資料");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(clips).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".guideShortcut[aria-current=page]")).toHaveText("資料");
});
