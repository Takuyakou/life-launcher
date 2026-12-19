import { expect, test, type Page } from "@playwright/test";
import { bookPagePng, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";

// v1.8.0 C2: the cards of a clip collection, their favorite, order, search, menu and large photos.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const PNG = Buffer.from(bookPagePng(48, 27, [70, 90, 120]), "base64");

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
  __copied?: string[];
};

async function openCollection(
  page: Page,
  size = { width: 1180, height: 780 },
  items = sampleClips(),
  reducedMotion: "reduce" | "no-preference" = "reduce",
) {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    {
      name: "Reading.clips",
      path: READING,
      kind: "file",
      extension: "clips",
      modifiedAt: 1,
      readOnly: false,
    },
  ];
  fixture.clipCollections = { [READING]: { items, modifiedAt: 1 } };
  await page.setViewportSize(size);
  await page.emulateMedia({ reducedMotion });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.route("http://asset.localhost/**", (route) =>
    route.request().url().endsWith(".png")
      ? route.fulfill({ status: 200, contentType: "image/png", body: PNG })
      : route.fulfill({ status: 404, body: "" }),
  );
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          target.__copied.push(text);
        },
      },
    });
  });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCard").first()).toBeVisible();
}

const card = (page: Page, id: string) => page.locator(`.clipCard[data-clip-id="${id}"]`);
const cardIds = (page: Page) =>
  page.locator(".clipCard").evaluateAll((cards) =>
    cards.map((element) => element.getAttribute("data-clip-id")),
  );
const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

test("v1.8.0 C2 the cards draw a post, its photos, video, quote, poll, long text, articles and a failed link", async ({
  page,
}) => {
  await openCollection(page);
  expect(await cardIds(page)).toEqual(["x-101", "x-102", "x-103", "x-104", "web-a1", "x-105", "x-106"]);

  const first = card(page, "x-101");
  await expect(first.locator(".clipAuthorName")).toHaveText("音色研究メモ");
  await expect(first.getByRole("img", { name: "認証済み" })).toBeVisible();
  await expect(first.locator(".clipAuthorMeta")).toHaveText("@neiro_memo_demo · 8月12日 21:14");
  await expect(first.locator(".clipReplyTo")).toContainText("@sekkei_tips_demo");
  await expect(first.locator(".clipLink", { hasText: "#音作り" })).toBeVisible();
  await expect(first.locator(".clipMediaGrid--4 button.clipMediaTile")).toHaveCount(4);
  await expect(first.locator(".clipLinkCardTitle")).toHaveText("トーンバーはなぜ「鳴る」のか");
  await expect(first.locator(".clipMetrics")).toHaveText("返信 12リポスト 48いいね 312");
  await expect(first.locator(".clipFavorite")).toHaveAttribute("aria-pressed", "true");

  const video = card(page, "x-102").locator("video");
  await expect(video).toHaveAttribute("controls", "");
  expect(await video.getAttribute("src")).toContain("x-102-1.mp4");

  const quoted = card(page, "x-103").locator(".clipPost--quoted");
  await expect(quoted).toContainText("左手のボイシング");
  await expect(quoted.locator(".clipGifBadge")).toHaveText("GIF");
  await expect(card(page, "x-103").locator(".clipPollOption--top")).toContainText("64%");

  await expect(card(page, "x-104").getByRole("button", { name: "続きは元のポストで" })).toBeVisible();
  await expect(card(page, "x-105").locator(".clipArticle--x")).toContainText("練習を続けるための小さな仕組み");
  await expect(card(page, "x-106")).toContainText("取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)");

  const article = card(page, "web-a1");
  await expect(article.locator(".clipArticleTitle")).toHaveText("ベロシティの曲線を決める 3 つの目安");
  await article.getByRole("button", { name: "全文を読む" }).click();
  await expect(article.locator(".clipArticleBody p")).toHaveCount(3);
  await article.getByRole("button", { name: "閉じる" }).click();
  await expect(article.locator(".clipArticleBody")).toHaveCount(0);

  await card(page, "x-104").getByRole("button", { name: "元のポストを開く" }).click();
  await expect
    .poll(async () => JSON.stringify(await invokes(page, "execute_actions")))
    .toContain("https://x.com/sekkei_tips_demo/status/104");
});

test("a pasted translation switches only the post body, keeps the media and can be edited or removed", async ({ page }) => {
  await openCollection(page, { width: 960, height: 620 }, sampleClips(), "no-preference");
  const first = card(page, "x-101");
  const menu = first.locator(".clipCardMenu");
  const command = (name: string) => page.getByRole("menuitem", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /翻訳を(入力|編集)/ });
  const field = dialog.getByRole("textbox", { name: "翻訳文" });
  const save = dialog.getByRole("button", { name: "決定" });
  const cancel = dialog.getByRole("button", { name: "キャンセル" });
  await first.locator(".clipText").click({ button: "right" });
  await command("翻訳を入力");
  await expect(field).toBeFocused();
  await expect(save).toBeDisabled();
  await expect(cancel).toHaveCSS("color", "rgb(255, 180, 173)");
  await field.fill("Start with the first 20 ms of the attack.\nSlightly detune a few harmonics to make the sound more natural.");
  await expect(save).toHaveCSS("color", "rgb(111, 207, 151)");
  await cancel.click();
  await expect(dialog).toHaveCount(0);
  await expect(first).toBeFocused();
  expect(await invokes(page, "edit_clip_collection")).toEqual([]);
  await page.keyboard.press("Shift+F10");
  await command("翻訳を入力");
  const draft = "Natural harmonics <b>plain text</b>\n2\n3\n4\n5\n6\n7\n8";
  await field.fill(draft);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(first.locator(".clipText")).toHaveText(draft);
  await expect(first.locator(".clipText b")).toHaveCount(0);
  await expect(first.locator(".clipExcerptToggle")).toHaveText("さらに表示");
  await first.locator(".clipExcerptToggle").click();
  await expect(first.locator(".clipExcerptToggle")).toHaveText("折りたたむ");
  const media = await first.locator(".clipMediaTile").first().elementHandle();
  await menu.click();
  await command("テキストだけコピー");
  expect(await page.evaluate(() => (window as unknown as QaWindow).__copied?.[0])).toContain(draft);
  await first.getByRole("button", { name: "原文を表示" }).click();
  await expect(first.locator(".clipText")).toContainText("アタック");
  await expect(first.locator(".clipText a").first()).toBeVisible();
  expect(await media.evaluate((node) => node.isConnected)).toBe(true);
  const search = page.getByRole("searchbox", { name: "クリップ集の中を検索" });
  await search.fill("harmonics アタック");
  await expect(page.locator(".clipCard")).toHaveCount(1);
  await search.clear();
  await menu.click();
  await command("翻訳を編集");
  await expect(field).toHaveValue(draft);
  await expect(save).toBeDisabled();
  await field.fill("Edited");
  await field.press("Control+Enter");
  await expect(dialog).toHaveCount(0);
  await expect(first.locator(".clipText")).toHaveText("Edited");
  await menu.click();
  await command("翻訳を削除");
  await page.getByRole("button", { name: "削除", exact: true }).click();
  await expect(first.locator(".clipTranslation")).toHaveCount(0);
  await expect(first.locator(".clipText")).toContainText("アタック");
  await expect(first.locator(".clipMediaTile")).toHaveCount(4);
  expect(await invokes(page, "edit_clip_collection")).toHaveLength(3);
});

test("translation accepts 30,000 code points and never silently cuts a large paste", async ({ page }) => {
  await openCollection(page, { width: 860, height: 560 });
  await card(page, "x-101").locator(".clipCardMenu").click();
  await page.getByRole("menuitem", { name: "翻訳を入力" }).click();
  const dialog = page.getByRole("dialog", { name: "翻訳を入力" });
  const field = dialog.getByRole("textbox", { name: "翻訳文" });
  const save = dialog.getByRole("button", { name: "決定" });
  await field.fill("入力中");
  const rejected = await field.evaluate((node) => {
    const data = new DataTransfer();
    data.setData("text/plain", "あ".repeat(100_000));
    return !node.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData: data,
    }));
  });
  expect(rejected).toBe(true);
  await expect(field).toHaveValue("入力中");
  await expect(dialog.getByRole("alert")).toContainText("貼り付けませんでした");
  const limit = "あ".repeat(29_999) + "🌱";
  await field.fill(limit + "字");
  await expect(save).toBeDisabled();
  await field.press("Control+Enter");
  expect(await invokes(page, "edit_clip_collection")).toHaveLength(0);
  await field.fill(limit);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await card(page, "x-101").locator(".clipText").textContent()).toBe(limit);
});

test("translation respects Esc, preserves quotes and is unavailable on non-posts", async ({ page }) => {
  const items = sampleClips();
  items[2]!.post!.translation = "A translated comment";
  await openCollection(page, { width: 860, height: 560 }, items);
  const clip = card(page, "x-103");
  const quote = clip.locator(".clipPost--quoted .clipText");
  const originalQuote = await quote.textContent();
  await clip.getByRole("button", { name: "原文を表示" }).click();
  await clip.getByRole("button", { name: "翻訳を表示" }).click();
  await expect(quote).toHaveText(originalQuote!);
  await clip.locator(".clipCardMenu").click();
  await page.getByRole("menuitem", { name: "翻訳を編集" }).click();
  await page.getByRole("textbox", { name: "翻訳文" }).press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(clip.locator(".clipCardMenu")).toBeFocused();
  await card(page, "web-a1").locator(".clipCardMenu").click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /翻訳/ })).toHaveCount(0);
  expect(await invokes(page, "edit_clip_collection")).toEqual([]);
});

test("right-clicking a nested reply translates the reply alone", async ({ page }) => {
  const items = sampleClips();
  items[1]!.post!.replyTo = { id: "101", screenName: "neiro_memo_demo" };
  await openCollection(page, { width: 860, height: 560 }, items);
  await card(page, "x-101").locator(".clipRepliesToggle").click();
  const reply = card(page, "x-102");
  await reply.locator(".clipText").click({ button: "right" });
  await page.getByRole("menuitem", { name: "翻訳を入力" }).click();
  const dialog = page.getByRole("dialog", { name: "翻訳を入力" });
  await expect(dialog).toContainText("@kenban_demo");
  await dialog.getByRole("textbox").fill("A reply");
  await dialog.getByRole("button", { name: "決定" }).click();
  await expect(reply.locator(".clipText")).toHaveText("A reply");
  await expect(card(page, "x-101").locator(".clipText").first()).toContainText("アタック");
});

test("long posts fold after six rendered lines without hiding media or trapping Tab", async ({ page }) => {
  const items = sampleClips();
  items[0]!.post!.segments = [
    { kind: "link", text: "冒頭", url: "https://example.com/start" },
    { kind: "text", text: "\n読書のメモ".repeat(48) + "\n" },
    { kind: "link", text: "末尾の参考資料", url: "https://example.com/end" },
  ];
  items[1]!.post!.segments = [{ kind: "text", text: "1\n2\n3\n4\n5\n6" }];
  await openCollection(page, undefined, items);
  const first = card(page, "x-101");
  const box = first.locator(".clipExcerptViewport");
  const toggle = first.locator(".clipExcerptToggle");
  await expect(toggle).toHaveAccessibleName("さらに表示");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(card(page, "x-102").locator(".clipExcerptToggle")).toHaveCount(0);
  const lines = () => box.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(await lines()).toBeCloseTo(6, 1);
  await expect(first.locator(".clipMediaTile").first()).toBeInViewport();
  await first.getByRole("link", { name: "冒頭" }).focus();
  await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAccessibleName("折りたたむ");
  expect(await lines()).toBeCloseTo(50, 1);
  expect(await box.evaluate((el) => el.getAnimations().length)).toBe(0);
  await page.keyboard.press("Shift+Tab");
  await expect(first.getByRole("link", { name: "末尾の参考資料" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeInViewport();
  await expect(toggle).toBeFocused();
  expect(await lines()).toBeCloseTo(6, 1);
  await expect(first.locator(".clipPostHeader")).toBeInViewport();
  await page.getByRole("searchbox", { name: "クリップ集の中を検索" }).fill("末尾の参考資料");
  await expect.poll(() => cardIds(page)).toEqual(["x-101"]);
  expect(await invokes(page, "edit_clip_collection")).toEqual([]);
});

test("post folding adapts to line wrapping and reverses during animation", async ({ page }) => {
  const items = sampleClips();
  items[0]!.post!.segments = [{ kind: "text", text: "読".repeat(240) }];
  await openCollection(page, { width: 1100, height: 780 }, items, "no-preference");
  const first = card(page, "x-101");
  const toggle = first.locator(".clipExcerptToggle");
  const box = first.locator(".clipExcerptViewport");
  await expect(toggle).toBeVisible();
  await page.setViewportSize({ width: 1920, height: 1040 });
  await expect(toggle).toHaveCount(0);
  await page.setViewportSize({ width: 1100, height: 780 });
  await expect(toggle).toBeVisible();
  const initial = (await box.boundingBox())!.height;
  const intermediate = await box.evaluate((el) => {
    const button = el.nextElementSibling as HTMLButtonElement;
    button.click();
    const transition = el.getAnimations()[0]!;
    transition.pause();
    transition.currentTime = 100;
    return el.getBoundingClientRect().height;
  });
  expect(intermediate).toBeGreaterThan(initial);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => (await box.boundingBox())!.height).toBeCloseTo(initial, 1);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await box.boundingBox())!.height).toBeGreaterThan(intermediate);
});

test("v1.8.0 C2 the top rows stay while the cards scroll", async ({ page }) => {
  await openCollection(page);
  const toolbar = page.locator(".clipToolbar");
  const before = await toolbar.boundingBox();
  await page.locator(".instructionDocument--clips").evaluate((element) => {
    element.scrollTop = 900;
  });
  await expect
    .poll(async () => (await toolbar.boundingBox())?.y)
    .toBe(before?.y);
  expect(await page.locator(".instructionDocument--clips").evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("v1.8.0 C2 ♥ marks a favorite, and the favorite filter and search narrow the list", async ({
  page,
}) => {
  await openCollection(page);
  await card(page, "x-102").getByRole("button", { name: "お気に入りにする" }).click();
  await expect(card(page, "x-102").locator(".clipFavorite")).toHaveAttribute("aria-pressed", "true");
  expect(await invokes(page, "edit_clip_collection")).toEqual([
    { path: READING, edit: { type: "favorite", id: "x-102", value: true } },
  ]);

  await page.getByRole("button", { name: /お気に入り/ }).first().click();
  await expect(page.locator(".clipFilterButton--favorite .clipFilterCount")).toHaveText("2");
  expect(await cardIds(page)).toEqual(["x-101", "x-102"]);
  await page.getByRole("button", { name: /すべて/ }).click();
  await expect(page.locator(".clipCard")).toHaveCount(7);

  await page.locator(".clipCard").first().focus();
  await page.keyboard.press("Control+f");
  const search = page.getByRole("searchbox", { name: "クリップ集の中を検索" });
  await expect(search).toBeFocused();
  await search.fill("ボイシング");
  await expect(page.locator(".clipSearchCount")).toHaveText("1 件");
  expect(await cardIds(page)).toEqual(["x-103"]);
  await search.fill("kenban_demo");
  expect(await cardIds(page)).toEqual(["x-102", "x-103"]);
  await search.fill("見つからない言葉");
  const list = page.locator(".clipList");
  await expect(list.getByText("一致する項目がありません", { exact: true })).toBeVisible();
  await expect(list.getByText("検索語を変えるか、Escで検索を解除できます。", { exact: true })).toBeVisible();
  await expect(page.locator(".clipCard")).toHaveCount(0);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(page.locator(".clipCard")).toHaveCount(7);
});

test("v1.8.0 C2 the order menu sorts the cards and is remembered", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: "並び: 自分の並び" }).click();
  await page.getByRole("menuitem", { name: "投稿の古い順" }).click();
  expect(await cardIds(page)).toEqual(["x-105", "web-a1", "x-104", "x-103", "x-102", "x-101", "x-106"]);
  await page.getByRole("button", { name: "並び: 投稿の古い順" }).click();
  await page.getByRole("menuitem", { name: "お気に入り順" }).click();
  expect((await cardIds(page))[0]).toBe("x-101");
  await page.reload();
  await expect(page.getByRole("button", { name: "並び: お気に入り順" })).toBeVisible();
});

test("v1.8.0 C2 the card menu copies, moves with Alt+arrows and removes after asking", async ({
  page,
}) => {
  await openCollection(page);
  await card(page, "x-102").click({ button: "right", position: { x: 300, y: 20 } });
  const menu = page.getByRole("menu", { name: "鍵盤れんしゅう帳のポストの操作" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "元のポストのリンクをコピー",
    "テキストだけコピー",
    "翻訳を入力",
    "AI に渡す形でコピー",
    "AI に渡す形でコピー(動画も)",
    "コピー先を開く",
    "AI に渡す形でコピーした物を消す",
    "元のポストを開く",
    "保存した場所を開く",
    "お気に入りにする",
    "上へ移動Alt+↑",
    "下へ移動Alt+↓",
    "もう一度取り込む",
    "動画を消して静止画だけ残す",
    "このクリップ集から消す",
  ]);
  await menu.getByRole("menuitem", { name: "テキストだけコピー" }).click();
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied ?? []);
  expect(copied[0]).toContain("## 鍵盤れんしゅう帳 (@kenban_demo)");
  expect(copied[0]).toContain("元のポスト: https://x.com/kenban_demo/status/102");

  await card(page, "x-102").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => cardIds(page)).toEqual(["x-102", "x-101", "x-103", "x-104", "web-a1", "x-105", "x-106"]);
  await expect(card(page, "x-102")).toBeFocused();

  await card(page, "x-106").getByRole("button", { name: /の操作$/ }).click();
  await page.getByRole("menuitem", { name: "このクリップ集から消す" }).click();
  const dialog = page.getByRole("dialog", { name: "このクリップをクリップ集から消しますか？" });
  await dialog.getByRole("button", { name: "消す" }).click();
  await expect(card(page, "x-106")).toHaveCount(0);
  await expect(page.locator(".toastAction")).toHaveText("元に戻す");
  await page.mouse.move(0, 0);
  await page.clock.runFor(5500);
  expect(await invokes(page, "edit_clip_collection")).toContainEqual({
    path: READING,
    edit: { type: "remove", id: "x-106" },
  });
});

test("Undo keeps the original clip and media on disk", async ({page}) => {
  await openCollection(page);
  const target = card(page,"x-106");
  await target.click({button:"right"});
  await page.getByRole("menuitem",{name:"このクリップ集から消す"}).click();
  await page.getByRole("dialog").getByRole("button",{name:"消す",exact:true}).click();
  await expect(target).toHaveCount(0);
  await page.locator(".toastAction").hover();
  await page.clock.runFor(5500);
  await page.keyboard.press("Control+z");
  await expect(target).toBeVisible();
  await page.clock.runFor(6000);
  expect(await invokes(page,"edit_clip_collection")).toHaveLength(0);
});

test("v1.8.0 C2 a card is dragged to a new place only in 自分の並び", async ({ page }) => {
  await openCollection(page);
  // v1.8.0 G1: by its handle, with the mouse (the HTML drag does not run in the app's window on
  // Windows, so the cards follow the pointer instead).
  const source = card(page, "x-104");
  const target = card(page, "x-102");
  await target.scrollIntoViewIfNeeded();
  await source.scrollIntoViewIfNeeded();
  await source.hover();
  const grip = source.locator(".clipCardGrip");
  await expect(grip).toBeVisible();
  const from = (await grip.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await target.scrollIntoViewIfNeeded();
  const to = (await target.boundingBox())!;
  // Keep every step outside the 56px edge-scroll zone. A frame there moves
  // the card by 14px before the pointer reaches its intended upper half.
  const toolbar = (await page.locator(".clipToolbar").boundingBox())!;
  const dropY = Math.max(to.y + 8, toolbar.y + toolbar.height + 68);
  expect(dropY).toBeLessThan(to.y + to.height / 2);
  await page.mouse.move(to.x + 200, dropY, { steps: 6 });
  await expect(target).toHaveClass(/clipCard--drop-before/);
  await expect(source).toHaveClass(/clipCard--dragging/);
  await page.mouse.up();
  await expect.poll(() => cardIds(page)).toEqual(["x-101", "x-104", "x-102", "x-103", "web-a1", "x-105", "x-106"]);
  await page.getByRole("searchbox", { name: "クリップ集の中を検索" }).fill("demo");
  await expect(card(page, "x-101").locator(".clipCardGrip")).toHaveCount(0);
});

test("v1.8.0 C2 a photo opens large; arrows move and Escape closes", async ({ page }) => {
  await openCollection(page);
  const tiles = card(page, "x-101").locator("button.clipMediaTile");
  await tiles.nth(1).click();
  const lightbox = page.getByRole("dialog", { name: "画像" });
  await expect(lightbox).toBeFocused();
  await expect(lightbox.locator(".clipLightboxCount")).toHaveText("2 / 4");
  await page.keyboard.press("ArrowRight");
  await expect(lightbox.locator(".clipLightboxCount")).toHaveText("3 / 4");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(lightbox.locator(".clipLightboxCount")).toHaveText("4 / 4");
  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);
  await expect(tiles.nth(1)).toBeFocused();
});
