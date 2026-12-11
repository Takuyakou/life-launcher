// v1.8.0 C5: the small script the user keeps as a bookmark in their own browser (where they are
// signed in to X). On a post's page it copies the post's link and the links of the replies shown
// on the page, one per line, to paste into a clip collection. It only reads the page; it sends
// nothing anywhere. Life Launcher itself never signs in to X and never reads the browser's cookies.
// When X changes its page, only this text is changed.

const SOURCE = String.raw`(() => {
  const PROMO = /^(プロモーション|Promoted|Ad|広告)$/;
  const STATUS = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#]+)\/status\/(\d+)/i;
  const note = (msg, ms) => {
    const box = document.createElement("div");
    box.textContent = msg;
    box.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1f2937;color:#fff;padding:8px 14px;border-radius:8px;font:14px sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4)";
    document.body.appendChild(box);
    setTimeout(() => box.remove(), ms || 4000);
  };
  if (!STATUS.test(location.href)) { note("Life Launcher: ポストを開いてから押してください(タイムラインでは使えません)"); return; }
  const column = document.querySelector('[data-testid="primaryColumn"]') || document.querySelector("main");
  if (!column) { note("Life Launcher: ポストの列が見つかりません"); return; }
  const seen = new Set();
  const links = [];
  const add = (href) => {
    const m = String(href).match(STATUS);
    if (!m || seen.has(m[2])) return;
    seen.add(m[2]);
    links.push("https://x.com/" + m[1] + "/status/" + m[2]);
  };
  add(location.href);
  let skipped = 0;
  let stopped = false;
  let sawPost = false;
  for (const cell of column.querySelectorAll('[data-testid="cellInnerDiv"]')) {
    const article = cell.querySelector('article[data-testid="tweet"]');
    if (!article) {
      if (sawPost && cell.querySelector('h2, [role="heading"]')) { stopped = true; break; }
      continue;
    }
    sawPost = true;
    const promoted = article.querySelector('[data-testid="placementTracking"]') ||
      [...article.querySelectorAll("span")].some((s) => PROMO.test(s.textContent.trim()));
    if (promoted) { skipped += 1; continue; }
    const permalink = article.querySelector('a[href*="/status/"] time')?.closest("a");
    if (permalink) add(permalink.href);
  }
  const text = links.join("\n");
  const summary = "Life Launcher: " + links.length + " 件(元のポストと返信 " + (links.length - 1) + " 件。広告 " + skipped + " 件を除いた" + (stopped ? "。下のおすすめの欄は拾っていない" : "") + ")";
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
    navigator.clipboard.writeText(text).then(() => note(summary + "をコピーしました"), fallback);
  } else {
    fallback();
  }
})();`;

/** The bookmark's address: `javascript:` and the script on one line. */
export function repliesBookmarkletUrl(): string {
  const oneLine = SOURCE.split("\n")
    .map((line) => line.trim())
    .join(" ");
  return `javascript:${encodeURIComponent(oneLine)}`;
}

/** v1.8.0 C6: the dialog that hands the bookmark over (the tree's menu and the collection's 「…」). */
export const BOOKMARKLET_TITLE = "返信をまとめて取り込む(ブックマーク)";
export const BOOKMARKLET_HELP =
  "X のポストに付いた返信を、ブラウザのブックマークから一度にクリップ集へ取り込めます。① 「ブックマーク用にコピー」を押す。② いつものブラウザで新しいブックマークを作り、URL の欄に貼って保存する。③ X でポストを開いて返信を表示し、そのブックマークを押す。返信のリンクがコピーされるので、クリップ集のリンクの欄に貼る。画面に表示されている返信だけが対象です(もっと取り込む時は、下へスクロールしてからもう一度押してください)。Life Launcher はブラウザやログインには触れません。";
export const BOOKMARKLET_COPIED = "コピーしました。ブラウザで新しいブックマークを作り、URL の欄に貼ってください";
