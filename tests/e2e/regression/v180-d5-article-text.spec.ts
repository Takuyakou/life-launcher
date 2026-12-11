import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";

// v1.8.0 D5 (利用者 2026-12-11): the text of an article leaves out the parts of the page that are
// not the article even when they sit inside it — a live banner (a news site put 「LIVE ノーベル賞
// 授賞式」 at the top of the text), related links, share buttons, ads — and blocks that are only
// links. A paragraph with a link in it stays, and so does an article that sits in a "live-…" part.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const NEWS = "https://news.example/articles/typhoon";
const LIVE_PAGE = "https://news.example/live/election";

const NEWS_HTML = `<!doctype html>
<html><head><title>台風の進路 | ニュース</title></head><body>
<main>
  <div class="live-banner"><a href="/live/ceremony"><span>LIVE</span><p>ノーベル賞授賞式</p></a></div>
  <article>
    <a class="pickup" href="/live/diet"><p>国会中継をいま見る</p></a>
    <div class="article-body">
      <p>台風は今夜、九州の南に近づく見込みです。</p>
      <p>気象台は<a href="/warn">警報</a>に注意するよう呼びかけています。</p>
      <ul><li><a href="/a">台風の進路の地図</a></li><li><a href="/b">各地の雨の量</a></li></ul>
      <p>雨の量は、多い所で 300 ミリに達するおそれがあります。</p>
    </div>
    <div class="share-buttons"><p>この記事をシェアする</p></div>
    <section class="related-news"><h2>関連ニュース</h2><p>先週の台風の被害のまとめと各地の様子です。</p></section>
    <div class="ad-unit"><p>広告:今だけの特別な割引のお知らせです。</p></div>
    <div class="ranking"><h3>よく読まれている記事</h3><p>ほかの記事の見出しがここに並びます。</p></div>
  </article>
</main>
</body></html>`;

const LIVE_HTML = `<!doctype html>
<html><head><title>選挙の開票 | ニュース</title></head><body>
<div class="live-news">
  <p>開票は午後8時に始まりました。</p>
  <p>各地の投票率は、前回をわずかに上回っています。</p>
  <p>最初の当選者は、午後9時ごろに決まる見込みです。</p>
</div>
</body></html>`;

// v1.8.0 D5: a page whose classes say nothing (a framework's own names) and whose "latest videos"
// part has no links, only headings — the same shape as the NHK page that was tested by hand.
const BADGE_PAGE = "https://news.example/articles/typhoon-badge";

const BADGE_HTML = `<!doctype html>
<html><head><title>台風13号 影響は長時間続く | ニュース</title></head><body>
<main>
  <div class="c1 jxun703">
    <div class="c2 eslkn2p">
      <h1>台風13号 影響は長時間続く</h1>
      <div class="c3 _1i1d7sh0">
        <p>大型で非常に強い台風13号は、沖縄本島の西の海上を進んでいます。沖縄・奄美では風や雨の影響が長時間続いていて、土砂災害などに厳重な警戒を続けてください。今後の進路にも注意が必要です。</p>
        <p>NHK ONE ニュース・防災アプリ</p>
        <p>N…</p>
      </div>
    </div>
  </div>
  <div class="c4 eslkn2p">
    <div class="c5 eqLmuX">
      <h2>最新・注目の動画</h2>
      <h2>天気予報・防災情報</h2>
      <h2>新着ニュース</h2>
      <p>地図から選ぶ</p>
    </div>
  </div>
</main>
</body></html>`;

function fixture(): VisualQaFixture {
  const value = createPublicFixture();
  value.clipCollections = { [READING]: { items: [], modifiedAt: 1 } };
  value.clipPages = { [NEWS]: { html: NEWS_HTML }, [LIVE_PAGE]: { html: LIVE_HTML }, [BADGE_PAGE]: { html: BADGE_HTML } };
  return value;
}

async function openCollection(page: Page) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCollection")).toBeVisible();
}

async function take(page: Page, link: string) {
  const field = page.getByRole("textbox", { name: "ポストや記事のリンク" });
  await field.fill(link);
  await field.press("Enter");
  await expect(page.locator(".toastStack .toast strong").last()).toHaveText("取り込みました");
}

test("v1.8.0 D5 the article's text leaves out banners, related links, share buttons, ads and link lists", async ({
  page,
}) => {
  await openCollection(page);
  await take(page, NEWS);
  const card = page.locator(".clipCard").first();
  await card.getByRole("button", { name: "全文を読む" }).click();
  await expect(card.locator(".clipArticleBody p")).toHaveText([
    "台風は今夜、九州の南に近づく見込みです。",
    "気象台は警報に注意するよう呼びかけています。",
    "雨の量は、多い所で 300 ミリに達するおそれがあります。",
  ]);
});

test("v1.8.0 D5 an article that sits in a live part of its page is kept whole", async ({
  page,
}) => {
  await openCollection(page);
  await take(page, LIVE_PAGE);
  const card = page.locator(".clipCard").first();
  await card.getByRole("button", { name: "全文を読む" }).click();
  await expect(card.locator(".clipArticleBody p")).toHaveText([
    "開票は午後8時に始まりました。",
    "各地の投票率は、前回をわずかに上回っています。",
    "最初の当選者は、午後9時ごろに決まる見込みです。",
  ]);
});

test("v1.8.0 D5 an app badge and the latest-videos part beside the article stay out of its text", async ({
  page,
}) => {
  await openCollection(page);
  await take(page, BADGE_PAGE);
  const card = page.locator(".clipCard").first();
  await card.getByRole("button", { name: "全文を読む" }).click();
  await expect(card.locator(".clipArticleBody p")).toHaveText([
    "大型で非常に強い台風13号は、沖縄本島の西の海上を進んでいます。沖縄・奄美では風や雨の影響が長時間続いていて、土砂災害などに厳重な警戒を続けてください。今後の進路にも注意が必要です。",
  ]);
});