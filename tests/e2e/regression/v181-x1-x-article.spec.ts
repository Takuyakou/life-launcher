import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { CLIP_POST_URL, sampleClips } from "../support/clipFixtures";
import {
  X_ARTICLE_MARK,
  X_POST_MARK,
  parseXArticlePayload,
  parseXPostPayload,
  xArticleBookmarkletUrl,
} from "../../../src/components/clips/xArticleBookmarklet";

// v1.8.1 X1 (利用者 2026-12-12): an X article's whole text, brought by a bookmark in the user's own
// browser and pasted into the collection; folded on the card, 「全文を読む」 opens it.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const NEW_POST = CLIP_POST_URL("kakiko_demo", "207");
// v1.8.1 X4: an X article taken by its link, its body read from its post's page.
const ARTICLE_LINK = "https://x.com/kakiko_demo/article/208";

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
  __copied?: string[];
};

function payload(url: string, postUrl = "") {
  return `${X_ARTICLE_MARK}\n${JSON.stringify({
    url,
    title: "練習を続けるための小さな仕組み",
    postUrl,
    blocks: [
      { kind: "paragraph", text: "続かないのは意志のせいではない。" },
      { kind: "heading", text: "始めるまでの手間" },
      { kind: "item", text: "楽器を出しておく" },
      { kind: "item", text: "楽譜を開いておく" },
      { kind: "image", text: "机の写真", src: "https://pbs.twimg.com/media/AbC?format=jpg&name=large" },
      { kind: "quote", text: "まず 1 分だけ。" },
    ],
  })}`;
}

function fixture(): VisualQaFixture {
  const value = createPublicFixture();
  value.instructionExtraEntries = [
    { name: "Reading.clips", path: READING, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
  ];
  value.clipCollections = { [READING]: { items: sampleClips(), modifiedAt: 1 } };
  const article = sampleClips().find((item) => item.id === "x-105")!;
  value.clipImports = {
    [NEW_POST]: {
      status: "added",
      item: {
        ...article,
        id: "x-207",
        url: NEW_POST,
        post: {
          ...article.post!,
          id: "207",
          xArticle: { ...article.post!.xArticle!, url: "https://x.com/i/article/9207" },
        },
      },
    },
  };
  const media = (kind: "photo" | "video", file?: string, poster?: string) => ({
    kind,
    ...(file ? { file } : {}),
    ...(poster ? { poster } : {}),
    width: 0,
    height: 0,
    bytes: 0,
    remoteUrl: kind === "photo" ? "https://pbs.twimg.com/media/X4?format=jpg&name=large" : "https://video.twimg.com/a.mp4",
  });
  value.clipImports[ARTICLE_LINK] = {
    status: "added",
    skippedVideoBytes: 670 * 1024 * 1024,
    item: {
      ...article,
      id: "x-208",
      url: CLIP_POST_URL("kakiko_demo", "208"),
      post: {
        ...article.post!,
        id: "208",
        xArticle: {
          ...article.post!.xArticle!,
          url: "https://x.com/i/article/9208",
          bodySavedAt: "2026-12-12T03:00:00Z",
          body: [
            { kind: "paragraph", text: "ページから読んだ記事の始めの段落。" },
            { kind: "image", text: "譜面", image: media("photo", "x-208-a1.png") },
            { kind: "video", image: media("video", undefined, "x-208-2p.png") },
            { kind: "paragraph", text: "動画の後の段落。" },
          ],
        },
      },
    },
  };
  return value;
}

async function openCollection(page: Page) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) }),
  );
  await installTauriMock(page, fixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCollection")).toBeVisible();
}

async function paste(page: Page, text: string) {
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).focus();
  await page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    document
      .querySelector(".clipLinkField")!
      .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

const status = (page: Page) => page.locator(".toastStack .toast strong").last();
const card = (page: Page, id: string) => page.locator(`.clipList > .clipCard[data-clip-id="${id}"]`);
const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

test("v1.8.1 X1 a pasted X article goes into its clip, folded, and opens with 「全文を読む」", async ({
  page,
}) => {
  await openCollection(page);
  const article = card(page, "x-105");
  await expect(article.getByRole("button", { name: "本文を取り込む" })).toBeVisible();

  // 「自動」 is off: the bookmark's text is still taken at once (it is not a link to look at).
  await paste(page, payload("https://x.com/kakiko_demo/article/105"));
  await expect(status(page)).toHaveText("記事の本文を取り込みました(5 段落・画像 1 枚)");
  await expect(page.getByRole("textbox", { name: "ポストや記事のリンク" })).toHaveValue("");
  const [call] = await invokes(page, "save_clip_x_article");
  expect((call as { path: string }).path).toBe(READING);

  await expect(article.locator(".clipXArticleLead")).toContainText("続かないのは意志のせいではない。");
  await expect(article.getByRole("button", { name: "本文を取り込む" })).toHaveCount(0);
  const open = article.getByRole("button", { name: "全文を読む(約 1 分)" });
  await open.click();
  const body = article.locator(".clipXArticleBody");
  await expect(body.locator("h4")).toHaveText("始めるまでの手間");
  await expect(body.locator("ul > li")).toHaveText(["楽器を出しておく", "楽譜を開いておく"]);
  await expect(body.locator("blockquote")).toHaveText("まず 1 分だけ。");
  await expect(body.getByRole("button", { name: "画像: 机の写真" })).toBeVisible();
  await article.getByRole("button", { name: "閉じる" }).click();
  await expect(body).toHaveCount(0);

  // The body is searched too.
  await page.getByRole("searchbox", { name: "クリップ集の中を検索" }).fill("楽譜を開いて");
  await expect(page.locator(".clipList > .clipCard")).toHaveCount(1);
});

test("v1.8.1 X1 an article whose post is not in the collection: the post is taken first", async ({
  page,
}) => {
  await openCollection(page);
  await paste(page, payload("https://x.com/kakiko_demo/article/9207", NEW_POST));
  await expect(status(page)).toHaveText("記事の本文を取り込みました(5 段落・画像 1 枚)");
  expect(await invokes(page, "import_clip")).toEqual([
    { path: READING, url: NEW_POST, replace: false, allowLargeVideo: false },
  ]);
  expect(await invokes(page, "save_clip_x_article")).toHaveLength(2);
  await expect(card(page, "x-207").getByRole("button", { name: "全文を読む(約 1 分)" })).toBeVisible();

  // No post link and no clip of it: said, nothing taken.
  await paste(page, payload("https://x.com/someone/article/123456789"));
  await expect(status(page)).toContainText("この記事のポストがクリップ集にありません");
});

test("v1.8.1 X1 the card and the 「…」 menu hand over the article's bookmark", async ({ page }) => {
  await openCollection(page);
  await card(page, "x-105").getByRole("button", { name: "本文を取り込む" }).click();
  const dialog = page.getByRole("dialog", { name: "X の記事・長いポストの全文を取り込む(ブックマーク)" });
  await expect(dialog).toContainText("Life Launcher はブラウザやログインには触れません");
  await dialog.getByRole("button", { name: "ブックマーク用にコピー" }).click();
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied ?? []);
  expect(copied[0]).toBe(xArticleBookmarkletUrl());
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "クリップ集の操作" }).click();
  await expect(
    page.getByRole("menuitem", { name: "X の記事・長いポストの全文を取り込む(ブックマーク)" }),
  ).toBeVisible();
});

test("v1.8.1 X1 the bookmark reads an article page's blocks in order", async ({ page }) => {
  const ARTICLE_PAGE = "https://x.com/kakiko_demo/article/1905000000000000000";
  await page.route("https://x.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><title>(3) 練習の仕組み / X</title></head><body>
        <nav><p>ナビの文</p></nav>
        <main><div data-testid="primaryColumn">
          <a href="https://x.com/kakiko_demo/status/1904999999999999999"><time>12月11日</time></a>
          <div data-testid="twitter-article-title">練習の仕組み</div>
          <div data-contents="true">
            <div data-block="true"><span>最初の段落。</span></div>
            <h2 data-block="true">見出し</h2>
            <h3 data-block="true">小見出し</h3>
            <ol><li data-block="true">一つ目</li><li data-block="true">二つ目</li></ol>
            <ul><li data-block="true">点</li></ul>
            <figure data-block="true"><img alt="Image" src="https://pbs.twimg.com/media/AbC?format=jpg&amp;name=small"></figure>
            <blockquote data-block="true">引用の文</blockquote>
            <pre data-block="true">let a = 1;</pre>
            <div data-block="true"><hr></div>
            <div data-block="true"><span> </span></div>
          </div>
          <div data-testid="tweet"><div data-block="true">ほかのポスト</div></div>
        </div></main></body></html>`,
    }),
  );
  await page.route("https://pbs.twimg.com/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  await page.goto(ARTICLE_PAGE);
  const script = decodeURIComponent(xArticleBookmarkletUrl().slice("javascript:".length));
  await page.evaluate((code) => new Function(code)(), script);
  await expect.poll(() => page.evaluate(() => (window as unknown as QaWindow).__copied?.length ?? 0)).toBe(1);
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied![0]!);
  const draft = parseXArticlePayload(copied);
  expect(draft).toEqual({
    url: ARTICLE_PAGE,
    title: "練習の仕組み",
    postUrl: "https://x.com/kakiko_demo/status/1904999999999999999",
    blocks: [
      { kind: "paragraph", text: "最初の段落。" },
      { kind: "heading", text: "見出し" },
      { kind: "subheading", text: "小見出し" },
      { kind: "numbered", text: "一つ目" },
      { kind: "numbered", text: "二つ目" },
      { kind: "item", text: "点" },
      { kind: "image", text: "", src: "https://pbs.twimg.com/media/AbC?format=jpg&name=large" },
      { kind: "quote", text: "引用の文" },
      { kind: "code", text: "let a = 1;" },
      { kind: "rule", text: "" },
    ],
  });
  await expect(page.locator("body")).toContainText("記事の本文(段落 8・画像 1)をコピーしました");

  // Not an article's page: said, nothing copied.
  await page.goto("https://x.com/home");
  await page.evaluate((code) => new Function(code)(), script);
  await expect(page.locator("body")).toContainText("X の記事か、長いポストを開いてから押してください");
});

// v1.8.1 X2 (利用者 2026-12-12): a long post's whole text, from the same bookmark on its page.

test("v1.8.1 X2 the bookmark on a post's page copies the post's whole text, piece by piece", async ({
  page,
}) => {
  const POST_PAGE = "https://x.com/neiro_memo_demo/status/1904000000000000101?s=20";
  await page.route("https://x.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><body><main><div data-testid="primaryColumn">
        <article data-testid="tweet" tabindex="-1">
          <a href="https://x.com/neiro_memo_demo/status/1904000000000000101"><time>12月11日</time></a>
          <div data-testid="tweetText"><span>一行目の長い文</span><br><span>二行目 </span><a href="https://x.com/hashtag/音作り">#音作り</a><span> </span><a href="https://x.com/demo_user">@demo_user</a><span> </span><a href="https://t.co/abc"><span style="display:none">https://</span>notes.example/a</a><img alt="🎹" src="data:,"></div>
        </article>
        <article data-testid="tweet">
          <a href="https://x.com/other/status/2"><time>12月11日</time></a>
          <div data-testid="tweetText"><span>返信の文</span></div>
        </article>
      </div></main></body></html>`,
    }),
  );
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  await page.goto(POST_PAGE);
  const script = decodeURIComponent(xArticleBookmarkletUrl().slice("javascript:".length));
  await page.evaluate((code) => new Function(code)(), script);
  await expect.poll(() => page.evaluate(() => (window as unknown as QaWindow).__copied?.length ?? 0)).toBe(1);
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied![0]!);
  expect(copied.startsWith(X_POST_MARK)).toBe(true);
  expect(parseXPostPayload(copied)).toEqual({
    url: "https://x.com/neiro_memo_demo/status/1904000000000000101",
    segments: [
      { kind: "text", text: "一行目の長い文" },
      { kind: "text", text: "\n" },
      { kind: "text", text: "二行目 " },
      { kind: "hashtag", text: "#音作り", url: "https://x.com/hashtag/%E9%9F%B3%E4%BD%9C%E3%82%8A" },
      { kind: "text", text: " " },
      { kind: "mention", text: "@demo_user", url: "https://x.com/demo_user" },
      { kind: "text", text: " " },
      { kind: "link", text: "notes.example/a", url: "https://t.co/abc" },
      { kind: "text", text: "🎹" },
    ],
  });
  await expect(page.locator("body")).toContainText("ポストの全文(45 字)をコピーしました");
});

// v1.8.1 X3: X draws the page for a reader who is not signed in another way (no data-testid).

test("v1.8.1 X3 the bookmark reads a post on the page X shows without sign-in", async ({ page }) => {
  const TEXT_CLASS = "max-w-full text-lead whitespace-pre-wrap letterforms-chirp";
  const post = (name: string, id: string, text: string, quoted = "") =>
    `<article class="flex flex-col gap-1"><div><a href="/${name}"><div dir="auto">${name}</div></a>
      <div class="${TEXT_CLASS}" dir="auto" lang="ja">${text}</div>${quoted}
      <div><span><a href="/${name}/status/${id}">16:06 · 2025年7月9日</a></span><a href="/${name}/status/${id}"><div>8.8万</div></a></div></div></article>`;
  const quoted = `<div role="link"><a href="/quoted_demo/status/5" aria-hidden="true"></a>${post("quoted_demo", "5", "<span>引用されたポストの文</span>")}</div>`;
  await page.route("https://x.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><body><main>
        ${post("first_demo", "10", '<span><span>元のポストの始め</span></span> <button type="button">さらに表示</button>')}
        ${post(
          "neiro_memo_demo",
          "1904000000000000101",
          '<span>一行目の長い文\n二行目 </span><span><a href="/hashtag/%E9%9F%B3%E4%BD%9C%E3%82%8A?src=hashtag_click">#音作り</a></span><span> </span><span><a href="/demo_user">@demo_user</a></span><span> </span><span><a href="https://t.co/abc" title="https://notes.example/a/long/path">notes.example/a/lo…</a></span><span> 🎹</span>',
          quoted,
        )}
        ${post("other_demo", "30", "<span>返信の文</span>")}
      </main></body></html>`,
    }),
  );
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  const script = decodeURIComponent(xArticleBookmarkletUrl().slice("javascript:".length));
  await page.goto("https://x.com/neiro_memo_demo/status/1904000000000000101");
  await page.evaluate((code) => new Function(code)(), script);
  await expect.poll(() => page.evaluate(() => (window as unknown as QaWindow).__copied?.length ?? 0)).toBe(1);
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied![0]!);
  expect(parseXPostPayload(copied)).toEqual({
    url: "https://x.com/neiro_memo_demo/status/1904000000000000101",
    segments: [
      { kind: "text", text: "一行目の長い文\n二行目 " },
      {
        kind: "hashtag",
        text: "#音作り",
        url: "https://x.com/hashtag/%E9%9F%B3%E4%BD%9C%E3%82%8A?src=hashtag_click",
      },
      { kind: "text", text: " " },
      { kind: "mention", text: "@demo_user", url: "https://x.com/demo_user" },
      { kind: "text", text: " " },
      { kind: "link", text: "notes.example/a/lo…", url: "https://notes.example/a/long/path" },
      { kind: "text", text: " 🎹" },
    ],
  });

  // The quoted post is not read through the post that quotes it; a text that the page has cut
  // asks for 「さらに表示」 first.
  await page.goto("https://x.com/quoted_demo/status/5");
  await page.evaluate((code) => new Function(code)(), script);
  await expect(page.locator("body")).toContainText("ポストの本文が見つかりません");
  await page.goto("https://x.com/first_demo/status/10");
  await page.evaluate((code) => new Function(code)(), script);
  await expect(page.locator("body")).toContainText("「さらに表示」を押して全文を出してから");
  expect(await page.evaluate(() => (window as unknown as QaWindow).__copied?.length ?? 0)).toBe(0);
});

test("v1.8.1 X2 a pasted whole text replaces a cut long post, and the card offers it", async ({
  page,
}) => {
  await openCollection(page);
  const cut = page.locator(".clipList > .clipCard").filter({ hasText: "続きは元のポストで" }).first();
  const id = await cut.getAttribute("data-clip-id");
  const postId = id!.replace(/^x-/, "");
  await cut.getByRole("button", { name: "全文を取り込む" }).click();
  const dialog = page.getByRole("dialog", { name: "X の記事・長いポストの全文を取り込む(ブックマーク)" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();

  const whole = "全文の始め。" + "とても長い本文。".repeat(40);
  const text = `${X_POST_MARK}\n${JSON.stringify({
    url: `https://x.com/someone/status/${postId}`,
    segments: [{ kind: "text", text: whole }],
  })}`;
  await paste(page, text);
  await expect(status(page)).toHaveText(`ポストの全文を取り込みました(${whole.length} 字)`);
  const card2 = card(page, id!);
  await expect(card2).toContainText("とても長い本文。とても長い本文。");
  await expect(card2.getByRole("button", { name: "続きは元のポストで" })).toHaveCount(0);

  // Again: it is already whole.
  await paste(page, text);
  await expect(status(page)).toHaveText("このポストはもう全文を保存しています");
});

test("v1.8.1 X4 an X article's link brings its body, and its videos are asked about", async ({
  page,
}) => {
  await openCollection(page);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).fill(ARTICLE_LINK);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "動画を保存しますか？" });
  // v1.8.1 X6: an X article's clip says 「元の記事」.
  await expect(dialog).toContainText(
    "動画は合わせて 670.0 MB あります。保存しない時は、静止画と元の記事へのリンクだけを残します。",
  );
  await dialog.getByRole("button", { name: "保存しない" }).click();
  const article = card(page, "x-208");
  await expect(article.getByRole("button", { name: "本文を取り込む" })).toHaveCount(0);
  await expect(article.locator(".clipXArticleLead")).toContainText("ページから読んだ記事の始めの段落。");
  await expect(article.locator(".clipXArticleLead")).not.toContainText("譜面");
  await article.getByRole("button", { name: "全文を読む(約 1 分)" }).click();
  const body = article.locator(".clipXArticleBody");
  await expect(body.locator("p")).toHaveText(["ページから読んだ記事の始めの段落。", "動画の後の段落。"]);
  await expect(body.getByRole("button", { name: "画像: 譜面" })).toBeVisible();
  const video = body.locator(".clipXArticleVideo");
  await expect(video).toContainText("動画は保存していません");
  await expect(video.getByRole("button", { name: "元の記事で見る" })).toBeVisible();
  await expect(video.locator("img")).toHaveAttribute("src", /x-208-2p\.png/);

});

test("v1.8.1 X4 an X article's videos saved when chosen play in its body", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).fill(ARTICLE_LINK);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).press("Enter");
  await page
    .getByRole("dialog", { name: "動画を保存しますか？" })
    .getByRole("button", { name: "保存する" })
    .click();
  await expect(status(page)).toHaveText("動画を保存しました");
  expect(await invokes(page, "save_clip_videos")).toEqual([{ path: READING, id: "x-208" }]);
  const article = card(page, "x-208");
  await article.getByRole("button", { name: "全文を読む(約 1 分)" }).click();
  const video = article.locator(".clipXArticleBody .clipXArticleVideo");
  await expect(video.locator("video")).toHaveAttribute("src", /x-208-saved\.mp4/);
  await expect(video.locator("video")).toHaveAttribute("poster", /x-208-2p\.png/);
  await expect(video.getByRole("button", { name: "元の記事で見る" })).toHaveCount(0);
});

// v1.8.1 X6 (利用者 2026-12-12): 「取り込みました」 goes 1 秒早く (3 秒), and the bookmark's help is
// a lead, numbered steps and a note.

test("v1.8.1 X6 「取り込みました」 goes after 3 seconds", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).fill(NEW_POST);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).press("Enter");
  const toast = page.locator(".toastStack .toast", { hasText: "取り込みました" });
  await expect(toast).toBeVisible();
  await page.clock.runFor(2_700);
  await expect(toast).toBeVisible();
  await page.clock.runFor(600);
  await expect(toast).toHaveCount(0);
});

test("v1.8.1 X6 the bookmark's help shows its steps one by one", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: "クリップ集の操作" }).click();
  await page.getByRole("menuitem", { name: "X の記事・長いポストの全文を取り込む(ブックマーク)" }).click();
  const dialog = page.getByRole("dialog", { name: "X の記事・長いポストの全文を取り込む(ブックマーク)" });
  await expect(dialog.locator(".confirmDialogBody > p").first()).toHaveText(
    "記事や長いポストが途中までしか取り込めなかった時に使います。",
  );
  await expect(dialog.locator(".confirmDialogSteps > li")).toHaveText([
    "下の「ブックマーク用にコピー」を押す",
    "ブラウザで新しいブックマークを作り、URL の欄に貼って保存する(はじめの 1 回だけ)",
    "X で記事か長いポストを開き、そのブックマークを押す",
    "クリップ集のリンクの欄に貼る",
  ]);
  await expect(dialog.locator(".confirmDialogNote")).toContainText("Life Launcher はブラウザやログインには触れません");
  await expect(dialog.getByRole("button", { name: "ブックマーク用にコピー" })).toHaveCSS("color", "rgb(111, 207, 151)");
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "クリップ集の操作" }).click();
  await page.getByRole("menuitem", { name: "返信をまとめて取り込む(ブックマーク)" }).click();
  const replies = page.getByRole("dialog", { name: "返信をまとめて取り込む(ブックマーク)" });
  await expect(replies.locator(".confirmDialogSteps > li")).toHaveCount(4);
  await expect(replies.locator(".confirmDialogSteps > li").nth(2)).toHaveText(
    "X でポストを開いて返信を出し、そのブックマークを押す",
  );
});
