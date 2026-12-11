import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";

// v1.8.0 C4: taking a web article into a collection. Rust reads the page; the viewer reads the
// article out of it with DOMParser (these tests run that part for real).

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const ARTICLE = "https://sound-notes.example/articles/velocity";
const SJIS = "https://old-blog.example/2010/01/entry.html";
const EMPTY = "https://sound-notes.example/empty";
const MISSING = "https://sound-notes.example/missing";

const ARTICLE_HTML = `<!doctype html>
<html><head>
<title>Velocity | Sound Notes</title>
<meta property="og:title" content="ベロシティの曲線を決める 3 つの目安">
<meta property="og:site_name" content="Sound Notes">
<meta property="og:description" content="弱い音の立ち上がりで、楽器らしさの大半が決まる。">
<meta property="og:image" content="/images/velocity.png">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Article","datePublished":"2026-07-01T09:00:00+09:00"}]}</script>
<script>window.__ran = true;</script>
</head><body>
<header><nav><a href="/">ホーム</a> <a href="/about">このサイトについて</a></nav></header>
<main>
  <article>
    <h1>ベロシティの曲線</h1>
    <p>弱い音の立ち上がりで、楽器らしさの大半が決まる。</p>
    <h2>一つ目の目安</h2>
    <p>最弱の音でも芯が残ること。</p>
    <ul><li>強い所で急に硬くならないこと</li></ul>
    <blockquote><p>音は耳で決める。</p></blockquote>
    <figure><img src="/a.png"><figcaption>図の説明</figcaption></figure>
  </article>
  <aside><p>関連記事: ほかの話をしているとても長い宣伝の文がここに入ります。ほかの話。</p></aside>
</main>
<footer><p>© Sound Notes</p></footer>
</body></html>`;

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
  __ran?: boolean;
};

function articleFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.clipCollections = { [READING]: { items: [], modifiedAt: 1 } };
  fixture.clipPages = {
    [ARTICLE]: { html: ARTICLE_HTML },
    [`${ARTICLE}?utm_source=feed`]: { html: ARTICLE_HTML },
    [SJIS]: {
      charset: "shift_jis",
      htmlBase64:
        "PGh0bWw+PGhlYWQ+PHRpdGxlPpP6lnuM6oLMi0yOljwvdGl0bGU+PC9oZWFkPjxib2R5PjxhcnRpY2xlPjxwPoNWg3SDZ0pJU4LFj5GCooK9lnuVtoLFgreBQjwvcD48L2FydGljbGU+PC9ib2R5PjwvaHRtbD4=",
    },
    [EMPTY]: { html: "<!doctype html><html><head></head><body><div></div></body></html>" },
  };
  return fixture;
}

async function openCollection(page: Page) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, articleFixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCollection")).toBeVisible();
}

const field = (page: Page) => page.getByRole("textbox", { name: "ポストや記事のリンク" });
// v1.8.0 G3: a result is the app's toast (the newest one); only a running step is in the
// viewer's status line.
const status = (page: Page) => page.locator(".toastStack .toast strong").last();
const take = async (page: Page, link: string) => {
  await field(page).fill(link);
  await field(page).press("Enter");
};
const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

test("v1.8.0 C4 an article's title, site, date, start, picture and text are read from its page", async ({
  page,
}) => {
  await openCollection(page);
  await take(page, ARTICLE);
  await expect(status(page)).toHaveText("取り込みました");
  const card = page.locator(".clipCard").first();
  await expect(card.locator(".clipArticleTitle")).toHaveText("ベロシティの曲線を決める 3 つの目安");
  await expect(card.locator(".clipArticleMeta")).toHaveText("Sound Notes · 7月1日 09:00");
  await expect(card.locator(".clipArticleExcerpt")).toHaveText("弱い音の立ち上がりで、楽器らしさの大半が決まる。");
  await card.getByRole("button", { name: "全文を読む" }).click();
  // The page's own h1 repeats the title and is not kept; nav, aside, footer and captions are left out.
  await expect(card.locator(".clipArticleBody p")).toHaveText([
    "弱い音の立ち上がりで、楽器らしさの大半が決まる。",
    "一つ目の目安",
    "最弱の音でも芯が残ること。",
    "強い所で急に硬くならないこと",
    "音は耳で決める。",
  ]);
  const saved = (await invokes(page, "save_clip_article"))[0] as {
    article: { imageUrl?: string; publishedAt?: string };
  };
  expect(saved.article.imageUrl).toBe("https://sound-notes.example/images/velocity.png");
  expect(saved.article.publishedAt).toBe("2026-07-01T00:00:00Z");
  expect(await page.evaluate(() => (window as unknown as QaWindow).__ran)).toBeUndefined();

  await take(page, `${ARTICLE}?utm_source=feed`);
  await expect(status(page)).toHaveText("すでに保存しています");
  await expect(page.locator(".clipCard")).toHaveCount(1);
});

test("v1.8.0 C4 a page in Shift_JIS is read in its own character set", async ({ page }) => {
  await openCollection(page);
  await take(page, SJIS);
  const card = page.locator(".clipCard").first();
  await expect(card.locator(".clipArticleTitle")).toHaveText("日本語の記事");
  await expect(card.locator(".clipArticleMeta")).toHaveText("old-blog.example");
  await expect(card.locator(".clipArticleExcerpt")).toHaveText("シフトJISで書いた本文です。");
});

test("v1.8.0 C4 a page that cannot be read, or has no article, stays as a link card", async ({
  page,
}) => {
  await openCollection(page);
  await take(page, MISSING);
  await expect(status(page)).toHaveText(
    "取り込めませんでした(ログインが必要・削除済み・記事ではないページなどの可能性)",
  );
  await expect(page.locator(".clipCard").first()).toContainText("元のリンクを開く");
  await take(page, EMPTY);
  await expect(page.locator(".clipCard")).toHaveCount(2);
  expect((await invokes(page, "save_clip_article")).at(-1)).toMatchObject({ article: null });
});
