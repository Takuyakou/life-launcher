import { z } from "zod";
import type { XArticleDraft, XPostDraft } from "../../types";

// v1.8.1 X1 (利用者 2026-12-12「X の記事を簡単に取り込みたい」): X's public endpoints give an
// article's title and the start of its text only. This small script, kept as a bookmark in the
// user's own browser (where the article is shown), copies the article's blocks (headings,
// paragraphs, lists, quotes, code, pictures) with a mark in front; pasted into a clip collection,
// the text goes into the clip of that article. It only reads the page; it sends nothing anywhere.
// Life Launcher itself never signs in to X and never reads the browser's cookies. X draws the
// article with Draft.js blocks (`data-block`); when X changes its page, only this text is changed.
// v1.8.1 X2 (利用者 2026-12-12): on a post's page the same bookmark copies the post's whole text
// (X's public endpoints give a long post's first part only), to replace that first part.
// v1.8.1 X3: X draws the page for a reader who is not signed in another way (no `data-testid`;
// the text is the element with the class `whitespace-pre-wrap`, a link's real address is in its
// `title`), so the post's text is found that way, too. Since X3 Life Launcher reads that public
// page itself when a long post is taken; this bookmark is for when that does not give the text.
// v1.8.1 X4: an article on that page (on its post's page too) is the element with
// `data-article-part="body"`; Life Launcher reads it itself when the post is taken, too.

/** The first line of what the bookmark copies (an article / a post). */
export const X_ARTICLE_MARK = "LIFE-LAUNCHER-X-ARTICLE v1";
export const X_POST_MARK = "LIFE-LAUNCHER-X-POST v1";

const SOURCE = String.raw`(() => {
  const MARK = "LIFE-LAUNCHER-X-ARTICLE v1";
  const POST_MARK = "LIFE-LAUNCHER-X-POST v1";
  const ARTICLE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/article\/\d+|[^/?#]+\/article\/\d+)/i;
  const STATUS = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#]+)\/status\/(\d+)/i;
  const note = (msg, ms) => {
    const box = document.createElement("div");
    box.textContent = msg;
    box.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1f2937;color:#fff;padding:8px 14px;border-radius:8px;font:14px sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4)";
    document.body.appendChild(box);
    setTimeout(() => box.remove(), ms || 4000);
  };
  const column = document.querySelector('[data-testid="primaryColumn"]') || document.querySelector("main") || document.body;
  const copy = (text, summary) => {
    const fallback = () => {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;top:60px;left:50%;transform:translateX(-50%);width:520px;height:180px;z-index:2147483647;background:#fff;color:#000;font:12px monospace";
      document.body.appendChild(area);
      area.focus();
      area.select();
      area.addEventListener("blur", () => setTimeout(() => area.remove(), 200));
      note(summary + "。コピーできなかったので、選んだ欄を Ctrl+C で写してください", 8000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => note(summary + "をコピーしました。クリップ集のリンクの欄に貼ってください", 6000), fallback);
    } else {
      fallback();
    }
  };
  const status = location.href.match(STATUS);
  const articleBody = document.querySelector('[data-article-part="body"]');
  if (!ARTICLE.test(location.href) && status && !articleBody) {
    const id = status[2];
    const posts = [...column.querySelectorAll('article[data-testid="tweet"]')];
    const own = (post) => [...post.querySelectorAll('a[href*="/status/"]')].some((a) => a.querySelector("time") && (a.href.match(STATUS) || [])[2] === id);
    let post = posts.find(own) || posts.find((p) => p.getAttribute("tabindex") === "-1");
    let body = post && post.querySelector('[data-testid="tweetText"]');
    let cut = post && post.querySelector('[data-testid="tweet-text-show-more-link"]');
    if (!body) {
      const mine = (a, el) => el.closest("article") === a;
      const hasId = (a) => (a.href.match(STATUS) || [])[2] === id;
      const links = (a) => [...a.querySelectorAll('a[href*="/status/"]')].filter(hasId);
      post = [...document.querySelectorAll("article")].find((a) => !a.parentElement.closest("article") && links(a).length && links(a).every((l) => mine(a, l)));
      body = post && [...post.querySelectorAll('[class~="whitespace-pre-wrap"], div[dir="auto"][lang]')].find((el) => mine(post, el));
      cut = body && body.querySelector("button");
    }
    if (!body) { note("Life Launcher: ポストの本文が見つかりません。ポストを開いてから押してください", 6000); return; }
    if (cut) { note("Life Launcher: 「さらに表示」を押して全文を出してから、もう一度押してください", 6000); return; }
    const segments = [];
    const add = (kind, text, url) => { if (text) segments.push(url ? { kind, text, url } : { kind, text }); };
    const walk = (node) => {
      if (node.nodeType === 3) { add("text", node.nodeValue); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (tag === "br") { add("text", "\n"); return; }
      if (tag === "img") { add("text", node.getAttribute("alt") || ""); return; }
      if (tag === "button") return;
      if (tag === "a") {
        const text = (node.innerText || node.textContent || "").trim();
        const href = /^https?:\/\//.test(node.title || "") ? node.title : node.href || "";
        if (/\/hashtag\//.test(href) || /^[#＃]/.test(text)) add("hashtag", text, href);
        else if (/^[@＠]/.test(text)) add("mention", text, href);
        else add("link", text, href);
        return;
      }
      node.childNodes.forEach(walk);
    };
    body.childNodes.forEach(walk);
    const text = segments.map((s) => s.text).join("");
    if (!text.trim()) { note("Life Launcher: ポストの本文が見つかりません", 6000); return; }
    copy(POST_MARK + "\n" + JSON.stringify({ url: "https://x.com/" + status[1] + "/status/" + id, segments }), "Life Launcher: ポストの全文(" + text.length + " 字)");
    return;
  }
  if (!ARTICLE.test(location.href) && !articleBody) { note("Life Launcher: X の記事か、長いポストを開いてから押してください"); return; }
  const textOf = (el) => (el.innerText || el.textContent || "").replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const large = (src) => /[?&]name=/.test(src) ? src.replace(/([?&]name=)[^&]*/, "$1large") : src + (src.includes("?") ? "&" : "?") + "name=large";
  const PICTURE = 'img[src*="pbs.twimg.com/media/"]';
  const skip = (el) => el.closest('nav, aside, header, [role="navigation"], [data-testid="tweet"], [data-testid="UserCell"]');
  const blocks = [];
  const seen = new Set();
  const picture = (img) => {
    const src = large(img.currentSrc || img.src);
    if (seen.has(src)) return;
    seen.add(src);
    blocks.push({ kind: "image", text: (img.alt || "").replace(/^Image$|^画像$/, "").trim(), src });
  };
  const kindOf = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "h1" || tag === "h2") return "heading";
    if (/^h[3-6]$/.test(tag)) return "subheading";
    if (tag === "li") return el.closest("ol") ? "numbered" : "item";
    if (tag === "blockquote" || el.querySelector("blockquote")) return "quote";
    if (tag === "pre" || el.querySelector("pre")) return "code";
    return "paragraph";
  };
  let nodes = [...column.querySelectorAll('[data-block="true"], ' + PICTURE + ", hr")].filter((el) => !skip(el));
  const drafted = nodes.some((el) => el.matches('[data-block="true"]'));
  if (!drafted) {
    nodes = [...(articleBody || column).querySelectorAll("h1, h2, h3, h4, p, li, blockquote, pre, hr, " + PICTURE)].filter((el) => !skip(el) && !el.parentElement.closest("li, blockquote, pre"));
  }
  for (const el of nodes) {
    if (el.matches(PICTURE)) {
      if (!el.closest('[data-block="true"]')) picture(el);
      continue;
    }
    if (el.matches("hr")) {
      if (!el.closest('[data-block="true"]')) blocks.push({ kind: "rule", text: "" });
      continue;
    }
    const pictures = [...el.querySelectorAll(PICTURE)];
    if (pictures.length) pictures.forEach(picture);
    if (el.querySelector("hr")) { blocks.push({ kind: "rule", text: "" }); continue; }
    const text = textOf(el);
    if (text) blocks.push({ kind: kindOf(el), text });
  }
  const paragraphs = blocks.filter((b) => b.kind !== "image" && b.kind !== "rule").length;
  if (!paragraphs) { note("Life Launcher: 記事の本文が見つかりません。記事を開いて表示されてから、もう一度押してください", 6000); return; }
  const titleEl = column.querySelector('[data-testid="twitter-article-title"]') || document.querySelector('[data-article-part="title"]') || column.querySelector("h1");
  const title = (titleEl ? textOf(titleEl) : document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*\/\s*X\s*$/, "")).slice(0, 300);
  const postLink = [...column.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector("time") && /\/status\/\d+/.test(a.href));
  const payload = { url: location.href, title, postUrl: postLink ? postLink.href : "", blocks };
  const text = MARK + "\n" + JSON.stringify(payload);
  const images = blocks.length - blocks.filter((b) => b.kind !== "image").length;
  copy(text, "Life Launcher: 記事の本文(段落 " + paragraphs + "・画像 " + images + ")");
})();`;

/** The bookmark's address: `javascript:` and the script on one line. */
export function xArticleBookmarkletUrl(): string {
  const oneLine = SOURCE.split("\n")
    .map((line) => line.trim())
    .join(" ");
  return `javascript:${encodeURIComponent(oneLine)}`;
}

export const X_ARTICLE_BOOKMARKLET_TITLE = "X の記事・長いポストの全文を取り込む(ブックマーク)";
/** v1.8.1 X6 (利用者 2026-12-12「文字ズラズラで分かりにくい」): a short lead, the steps one by one,
    and a small note. */
export const X_ARTICLE_BOOKMARKLET_HELP = {
  message: "記事や長いポストが途中までしか取り込めなかった時に使います。",
  steps: [
    "下の「ブックマーク用にコピー」を押す",
    "ブラウザで新しいブックマークを作り、URL の欄に貼って保存する(はじめの 1 回だけ)",
    "X で記事か長いポストを開き、そのブックマークを押す",
    "クリップ集のリンクの欄に貼る",
  ],
  note: "ブックマークは開いているページの文を写すだけです。Life Launcher はブラウザやログインには触れません。",
};

const BLOCKS_MAX = 3_000;
const DraftSchema = z.object({
  url: z.string().max(2_000),
  title: z.string().max(2_000).catch(""),
  postUrl: z.string().max(2_000).optional().catch(undefined),
  blocks: z
    .array(
      z.object({
        kind: z.string().max(40),
        text: z.string().max(100_000).catch(""),
        src: z.string().max(4_000).optional().catch(undefined),
      }),
    )
    .max(BLOCKS_MAX * 2),
});

/** v1.8.1 X1: what the bookmark copied, when the text is that (its mark first); else null. */
export function parseXArticlePayload(text: string): XArticleDraft | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith(X_ARTICLE_MARK)) return null;
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(trimmed.slice(X_ARTICLE_MARK.length)));
    if (!parsed.success) return null;
    const { url, title, postUrl, blocks } = parsed.data;
    return {
      url,
      title,
      ...(postUrl ? { postUrl } : {}),
      blocks: blocks.slice(0, BLOCKS_MAX).map((block) => ({
        kind: block.kind,
        text: block.text,
        ...(block.src ? { src: block.src } : {}),
      })),
    };
  } catch {
    return null;
  }
}

const PostSchema = z.object({
  url: z.string().max(2_000),
  segments: z
    .array(
      z.object({
        kind: z.string().max(20),
        text: z.string().max(40_000).catch(""),
        url: z.string().max(4_000).optional().catch(undefined),
      }),
    )
    .max(20_000),
});

/** v1.8.1 X2: what the bookmark copied from a post's page, when the text is that; else null. */
export function parseXPostPayload(text: string): XPostDraft | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith(X_POST_MARK)) return null;
  try {
    const parsed = PostSchema.safeParse(JSON.parse(trimmed.slice(X_POST_MARK.length)));
    if (!parsed.success) return null;
    return {
      url: parsed.data.url,
      segments: parsed.data.segments.map((segment) => ({
        kind: segment.kind,
        text: segment.text,
        ...(segment.url ? { url: segment.url } : {}),
      })),
    };
  } catch {
    return null;
  }
}
