import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";
import { waitForBundledFonts } from "../support/bundledFonts";

async function openArticle(page: Page, caption = false) {
  const fixture = createPublicFixture();
  const path = "C:\\PublicDemo\\Instructions\\Reading.clips";
  const item = sampleClips().find((c) => c.id === "x-105")!;
  if (caption) {
    item.post!.segments = [{ kind: "text", text: "Post caption" }];
    item.post!.translation = "投稿文の訳";
  }
  item.post!.xArticle!.body = [
    { kind: "heading", text: "練習の始め方" },
    { kind: "paragraph", text: "練習する場所を決める。" },
    { kind: "image", image: item.post!.xArticle!.cover },
    {
      kind: "video",
      image: {
        kind: "video",
        file: "demo.mp4",
        width: 480,
        height: 240,
        bytes: 42,
        remoteUrl: "https://video.twimg.com/demo.mp4",
      },
    },
    { kind: "paragraph", text: "毎日少しずつ。" },
  ];
  fixture.instructionExtraEntries = [
    {
      name: "Reading.clips",
      path,
      kind: "file",
      extension: "clips",
      modifiedAt: 1,
      readOnly: false,
    },
  ];
  fixture.clipCollections = { [path]: { items: [item], modifiedAt: 1 } };
  await page.setViewportSize({ width: 860, height: 560 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    }),
  );
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ status: 200, body: Buffer.alloc(0) }),
  );
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction&path=" + encodeURIComponent(path));
  await waitForBundledFonts(page);
  await expect(page.locator(".clipArticle--x")).toBeVisible();
  return page.locator(".clipCard");
}

test("X article translation: input, toggle, search, copy, edit and delete with the same media", async ({
  page,
}) => {
  const card = await openArticle(page);
  const article = card.locator(".clipArticle--x");
  const dialog = page.getByRole("dialog", { name: /記事の翻訳を/ });
  const command = (name: string) => page.getByRole("menuitem", { name, exact: true }).click();
  const menu = card.locator(".clipCardMenu");
  await article.locator(".clipArticleTitle").click({ button: "right" });
  await command("翻訳を入力");
  const field = dialog.getByRole("textbox", { name: "翻訳文" });
  await expect(field).toBeFocused();
  await dialog.getByRole("button", { name: "原文をコピー" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-copied",
    "練習の始め方\n練習する場所を決める。\n毎日少しずつ。",
  );
  await dialog.getByLabel("タイトルの訳（任意）").fill("Daily practice");
  await field.fill("Getting started\nChoose a spot.\nA little every day.");
  await field.press("Control+Enter");
  await expect(dialog).toHaveCount(0);
  await expect(article.locator(".clipArticleTitle")).toHaveText("Daily practice");
  await expect(article.locator(".clipXArticleLead")).toContainText("Choose a spot.");
  await article.getByRole("button", { name: /全文を読む/ }).click();
  const body = article.locator(".clipXArticleBody");
  await expect(body.locator("h4")).toHaveText("Getting started");
  const nodes = await body.locator("img,video").elementHandles();
  expect(nodes.length).toBe(2);
  await article.getByRole("button", { name: "原文を表示" }).click();
  await expect(body.locator("h4")).toHaveText("練習の始め方");
  for (const node of nodes) expect(await node.evaluate((n) => n.isConnected)).toBe(true);
  await menu.click();
  await command("テキストだけコピー");
  await expect(page.locator("html")).toHaveAttribute("data-copied", /毎日少しずつ/);
  await article.getByRole("button", { name: "翻訳を表示" }).click();
  await menu.click();
  await command("テキストだけコピー");
  await expect(page.locator("html")).toHaveAttribute(
    "data-copied",
    /Daily practice[\s\S]+Choose a spot/,
  );
  const search = page.getByLabel("クリップ集の中を検索");
  await search.fill("練習 daily");
  await expect(article).toBeVisible();
  await search.clear();
  await menu.click();
  await command("翻訳を編集");
  await expect(field).toHaveValue(/Choose a spot/);
  await field.fill("One paragraph.");
  await expect(dialog).toContainText("原文 3 段落・訳文 1 段落");
  await dialog.getByRole("button", { name: "決定" }).click();
  await expect(article).toContainText("One paragraph.");
  await menu.click();
  await command("翻訳を削除");
  await page.getByRole("dialog").getByRole("button", { name: "削除", exact: true }).click();
  await expect(article).toContainText("毎日少しずつ");
  await expect(article.locator(".clipTranslation")).toHaveCount(0);
  await expect(article.locator("video")).toHaveCount(1);
});

test("post and article translations stay independent, including cancel and character limits", async ({
  page,
}) => {
  const card = await openArticle(page, true);
  await card.locator(".clipCardMenu").click();
  await expect(page.getByRole("menuitem", { name: "ポストの翻訳を編集" })).toBeVisible();
  await page.getByRole("menuitem", { name: "記事の翻訳を入力" }).click();
  const field = page.getByRole("textbox", { name: "翻訳文" });
  const save = page.getByRole("button", { name: "決定" });
  await field.fill("あ".repeat(100001));
  await expect(save).toBeDisabled();
  await field.fill("あ".repeat(99999) + "🌱");
  await expect(save).toBeEnabled();
  await field.press("Escape");
  await expect(card.locator(".clipTranslationBody")).toHaveText("投稿文の訳");
  await card.locator(".clipCardMenu").click();
  await page.getByRole("menuitem", { name: "記事の翻訳を入力" }).click();
  await field.fill("Article only");
  await save.click();
  await card.locator(".clipArticle--x").getByRole("button", { name: "原文を表示" }).click();
  await expect(card.locator(".clipTranslationBody")).toHaveText("投稿文の訳");
  await expect(card.locator(".clipArticle--x")).toContainText("練習の始め方");
});
