import type {
  ClipItem,
  ClipMedia,
  ClipPdfResult,
  ClipPost,
  ClipXArticleBlock,
} from "../../types";

import { articleKey, translatedArticle } from "./articleTranslation";

// v1.8.0 C2: the parts of the clip collection that use neither React nor the DOM.

export type ClipSort =
  | "custom"
  | "favoritesFirst"
  | "likesMost"
  | "savedNewest"
  | "postedNewest"
  | "postedOldest";

export const CLIP_SORTS: Array<{ id: ClipSort; label: string }> = [
  { id: "custom", label: "自分の並び" },
  { id: "favoritesFirst", label: "お気に入り順" },
  // v1.8.0 G1: the most liked first (posts without a count, articles and links, go last).
  { id: "likesMost", label: "いいねの多い順" },
  { id: "savedNewest", label: "新しく保存した順" },
  { id: "postedNewest", label: "投稿の新しい順" },
  { id: "postedOldest", label: "投稿の古い順" },
];

export const CLIP_SORT_KEY = "life-launcher-clip-sort";

export function readClipSort(): ClipSort {
  try {
    const stored = window.localStorage.getItem(CLIP_SORT_KEY);
    return CLIP_SORTS.some((sort) => sort.id === stored) ? (stored as ClipSort) : "custom";
  } catch {
    return "custom";
  }
}

export function writeClipSort(sort: ClipSort) {
  try {
    window.localStorage.setItem(CLIP_SORT_KEY, sort);
  } catch {
    // Remembering the order is a convenience only.
  }
}

/** When the clip was posted or published; the save time when neither is known. */
export function clipPostedAt(item: ClipItem): string {
  return item.post?.createdAt ?? item.article?.publishedAt ?? item.savedAt;
}

function time(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** The order of the list. Equal keys keep the collection's own order. */
export function sortClips(items: ClipItem[], sort: ClipSort): ClipItem[] {
  const indexed = items.map((item, index) => ({ item, index }));
  const compare = (
    key: (item: ClipItem) => number,
    direction: 1 | -1,
  ): ((left: (typeof indexed)[number], right: (typeof indexed)[number]) => number) => {
    return (left, right) =>
      (key(left.item) - key(right.item)) * direction || left.index - right.index;
  };
  switch (sort) {
    case "favoritesFirst":
      indexed.sort(compare((item) => (item.favorite ? 0 : 1), 1));
      break;
    case "likesMost":
      indexed.sort(compare((item) => item.post?.metrics.likes ?? -1, -1));
      break;
    case "savedNewest":
      indexed.sort(compare((item) => time(item.savedAt), -1));
      break;
    case "postedNewest":
      indexed.sort(compare((item) => time(clipPostedAt(item)), -1));
      break;
    case "postedOldest":
      indexed.sort(compare((item) => time(clipPostedAt(item)), 1));
      break;
    default:
      break;
  }
  return indexed.map((entry) => entry.item);
}

export function postText(post: ClipPost): string {
  return post.segments.map((segment) => segment.text).join("");
}

/** Everything the search looks at, in lower case. */
export function clipSearchText(item: ClipItem): string {
  const parts: string[] = [item.url];
  const addPost = (post: ClipPost | undefined) => {
    if (!post) return;
    parts.push(postText(post), post.author.name, `@${post.author.screenName}`);
    if (post.replyTo) parts.push(`@${post.replyTo.screenName}`);
    if (post.card) parts.push(post.card.title, post.card.description, post.card.domain);
    if (post.xArticle) {
      parts.push(post.xArticle.title, post.xArticle.preview);
      if (post.xArticle.translation) parts.push(post.xArticle.translation.title, post.xArticle.translation.text);
      // v1.8.1 X1: the brought body is searched too.
      for (const block of post.xArticle.body ?? []) if (block.text) parts.push(block.text);
    }
    if (post.poll) parts.push(...post.poll.options.map((option) => option.label));
    addPost(post.quoted);
  };
  addPost(item.post);
  if (item.post?.translation) parts.push(item.post.translation);
  if (item.article) {
    parts.push(
      item.article.title,
      item.article.site,
      item.article.excerpt,
      ...item.article.paragraphs,
    );
  }
  return parts.join("\n").toLocaleLowerCase();
}

export function filterClips(
  items: ClipItem[],
  options: { favoritesOnly: boolean; query: string },
): ClipItem[] {
  const words = options.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (options.favoritesOnly && !item.favorite) return false;
    if (words.length === 0) return true;
    const text = clipSearchText(item);
    return words.every((word) => text.includes(word));
  });
}

/** `12月8日 21:14` this year, `2025年8月8日` before. */
export function formatClipDate(value: string, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (date.getFullYear() !== now.getFullYear()) {
    return `${date.getFullYear()}年${month}月${day}日`;
  }
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${month}月${day}日 ${hours}:${minutes}`;
}

/** `12/10` — the day a clip was saved. */
export function formatSavedDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString("ja-JP");
}

export function formatDuration(milliseconds: number): string {
  const total = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** The photos of a post that open in the large view, in order. */
export function clipPhotos(post: ClipPost | undefined): ClipMedia[] {
  return (post?.media ?? []).filter((media) => media.kind === "photo" && media.file);
}

function postMarkdown(post: ClipPost, heading: string, translation?: string): string[] {
  const lines = [`${heading} ${post.author.name} (@${post.author.screenName})`];
  if (post.replyTo) lines.push(`返信先: @${post.replyTo.screenName}`);
  const text = (translation ?? postText(post)).trim();
  if (text) lines.push("", text);
  if (!translation && post.truncated) lines.push("", "(長文の途中まで。全文は元のポスト)");
  if (post.poll) {
    const total = post.poll.options.reduce((sum, option) => sum + option.votes, 0);
    lines.push("", `投票${post.poll.closed ? "(締め切り)" : ""}:`);
    for (const option of post.poll.options) {
      const percent = total === 0 ? 0 : (option.votes * 100) / total;
      lines.push(`- ${option.label} ${percent.toFixed(1)}% (${option.votes} 票)`);
    }
  }
  if (post.card) lines.push("", `リンク: [${post.card.title || post.card.url}](${post.card.url})`);
  if (post.xArticle) {
    if (post.xArticle.body?.length) {
      lines.push(
        "",
        `X の記事: [${post.xArticle.title}](${post.xArticle.url})`,
        "",
        ...xArticleMarkdown(post.xArticle.body),
      );
    } else {
      lines.push(
        "",
        `X の記事: [${post.xArticle.title}](${post.xArticle.url})`,
        post.xArticle.preview,
        "(記事の書き出しだけ。全文は元の記事)",
      );
    }
  }
  if (post.quoted) {
    lines.push("", ...postMarkdown(post.quoted, "引用:").map((line) => `> ${line}`.trimEnd()));
  }
  return lines;
}

/** 「テキストだけコピー」: the clip as Markdown, with the link to the source. */
export function clipMarkdown(item: ClipItem, originals?: ReadonlySet<string>): string {
  const lines: string[] = [];
  if (item.kind === "post" && item.post) {
    const translation = originals?.has(item.id) ? undefined : item.post.translation;
    const post = item.post.xArticle?.translation && !originals?.has(articleKey(item.id))
      ? { ...item.post, xArticle: translatedArticle(item.post.xArticle) }
      : item.post;
    lines.push(...postMarkdown(post, "##", translation), "", `元のポスト: ${item.url}`);
  } else if (item.kind === "article" && item.article) {
    const article = item.article;
    lines.push(`## ${article.title}`);
    if (article.site) lines.push(article.site);
    const body = article.paragraphs.length > 0 ? article.paragraphs : [article.excerpt];
    for (const paragraph of body.filter(Boolean)) lines.push("", paragraph);
    lines.push("", `元の記事: ${item.url}`);
  } else {
    lines.push(`## ${item.url}`, "", item.failure ?? "取り込めませんでした");
  }
  return `${lines.join("\n")}\n`;
}

/** The name the card is read by (for aria-label). */
export function clipLabel(item: ClipItem): string {
  if (item.post) return `${item.post.author.name}のポスト`;
  if (item.article) return `記事「${item.article.title}」`;
  return `リンク ${item.url}`;
}

/** v1.8.0 C3: the http(s) links in pasted text, in order, each once (trailing 、。)」 left out). */
export function extractLinks(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'「」『』（）]+/gi) ?? [];
  const links: string[] = [];
  for (const raw of found) {
    const link = raw.replace(/[、。，．,.)\]}>!?！？]+$/u, "");
    try {
      const url = new URL(link);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    } catch {
      continue;
    }
    if (!links.includes(link)) links.push(link);
  }
  return links;
}

/** `123.4 MB` (1 MB = 1,048,576 bytes, like Explorer). */
export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** v1.8.0 C6: the size in the viewer's eyebrow: `0 MB`, `340 KB`, `12.3 MB`, or `1.2 GB` from 1 GB. */
export function formatStorage(bytes: number): string {
  const megabyte = 1024 * 1024;
  const gigabyte = 1024 * megabyte;
  if (bytes <= 0) return "0 MB";
  if (bytes < megabyte) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return bytes >= gigabyte ? `${(bytes / gigabyte).toFixed(1)} GB` : formatMegabytes(bytes);
}

/** v1.8.0 C6: the saved videos (and GIFs) of a clip and its quoted post, with their size.
    v1.8.1 X4: an X article's videos too. */
export function savedVideos(item: ClipItem): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  const visit = (post: ClipPost | undefined) => {
    if (!post) return;
    const body = (post.xArticle?.body ?? []).flatMap((block) => (block.image ? [block.image] : []));
    for (const media of [...post.media, ...body]) {
      if (media.kind !== "photo" && media.file) {
        count += 1;
        bytes += media.bytes;
      }
    }
    visit(post.quoted);
  };
  visit(item.post);
  return { count, bytes };
}

/** v1.8.0 C6: 「テキストだけコピー」 of several clips, in the given order. */
export function clipsMarkdown(items: ClipItem[], originals?: ReadonlySet<string>): string {
  return items.map((item) => clipMarkdown(item, originals)).join("\n---\n\n");
}

/** v1.8.0 C4: an X post link goes to the X import; every other link is read as an article.
    v1.8.1 X4: an X article's page under its writer (`/<name>/article/<the post's id>`) too; its
    body is read from the post's page. (`/i/article/<id>` has the article's own number.) */
export function isXPostLink(link: string): boolean {
  return /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/web\/status|i\/status|[^/?#]+\/status(?:es)?|(?!i\/)[^/?#]+\/article)\/\d+/i.test(
    link.trim(),
  );
}

/**
 * v1.8.0 C5: replies hang under the post they answer when that post is in the collection too.
 * Returns the clips at the top (in the given order) and, for each clip id, its replies (oldest
 * first). A reply whose parent is not in the list stays at the top.
 */
export function buildReplyTree(items: ClipItem[]): {
  top: ClipItem[];
  replies: Map<string, ClipItem[]>;
} {
  const byPostId = new Map<string, ClipItem>();
  for (const item of items) {
    if (item.post) byPostId.set(item.post.id, item);
  }
  const replies = new Map<string, ClipItem[]>();
  const top: ClipItem[] = [];
  for (const item of items) {
    const parentPostId = item.post?.replyTo?.id;
    const parent = parentPostId ? byPostId.get(parentPostId) : undefined;
    if (parent && parent.id !== item.id) {
      const list = replies.get(parent.id) ?? [];
      list.push(item);
      replies.set(parent.id, list);
    } else {
      top.push(item);
    }
  }
  for (const list of replies.values()) {
    list.sort((left, right) => Date.parse(clipPostedAt(left)) - Date.parse(clipPostedAt(right)));
  }
  // A loop of replies (A answers B, B answers A) would hide both; show them at the top instead.
  const shown = new Set<string>();
  const visit = (item: ClipItem, depth: number) => {
    if (shown.has(item.id) || depth > 20) return;
    shown.add(item.id);
    for (const child of replies.get(item.id) ?? []) visit(child, depth + 1);
  };
  top.forEach((item) => visit(item, 0));
  for (const item of items) {
    if (!shown.has(item.id)) {
      top.push(item);
      visit(item, 0);
    }
  }
  return { top, replies };
}

/** v1.8.0 C5: how many replies hang under a clip, all levels. */
export function countReplies(id: string, replies: Map<string, ClipItem[]>, depth = 0): number {
  if (depth > 20) return 0;
  return (replies.get(id) ?? []).reduce(
    (sum, child) => sum + 1 + countReplies(child.id, replies, depth + 1),
    0,
  );
}

// v1.8.0 G1: for the rail at the right edge (ClipRail) and the drag by the handle.

/** What a mark of the rail says: whose post and how it begins (or the article / the link). */
export function clipRailLabel(item: ClipItem, originals?: ReadonlySet<string>): string {
  if (item.post) {
    const words = (
      postText(item.post) ||
      (!originals?.has(articleKey(item.id)) && item.post.xArticle?.translation?.title) ||
      item.post.xArticle?.title ||
      item.post.card?.title ||
      (item.post.media[0] ? (item.post.media[0].kind === "photo" ? "写真" : "動画") : "")
    )
      .replace(/\s+/g, " ")
      .trim();
    const start = words.length > 40 ? `${words.slice(0, 40)}…` : words;
    return `${item.post.author.name}: ${start || "(本文なし)"}`;
  }
  if (item.article) return item.article.title;
  return item.url;
}

/** The scrolling element the collection is drawn in (the viewer's document pane). */
export function clipScrollHost(list: HTMLElement | null): HTMLElement | null {
  return list?.closest<HTMLElement>(".instructionDocument") ?? null;
}

/** The height of the sticky toolbar over the list (a card is shown just under it). */
export function clipToolbarHeight(list: HTMLElement | null): number {
  return list?.parentElement?.querySelector<HTMLElement>(".clipToolbar")?.offsetHeight ?? 0;
}

/** v1.8.0 G2: the clips `ids`, each followed by its replies in the collection (all the levels,
    oldest first, as they hang under it), each clip once. */
export function idsWithReplies(items: ClipItem[], ids: string[]): string[] {
  const { replies } = buildReplyTree(items);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string, depth: number) => {
    if (seen.has(id) || depth > 20) return;
    seen.add(id);
    out.push(id);
    for (const child of replies.get(id) ?? []) visit(child.id, depth + 1);
  };
  for (const id of ids) visit(id, 0);
  return out;
}

/** v1.8.0 G2: whether any of these clips has a saved video or GIF (its own or its quote's). */
export function anySavedVideo(items: ClipItem[]): boolean {
  return items.some((item) => savedVideos(item).count > 0);
}

// v1.8.0 G3: the copies for an AI, remembered per clip (the PDF each clip went into last), so the
// clip's menu can open or remove it later. Only paths in the app's temporary folder; Rust checks
// each one before it opens or removes it.
const AI_COPIES_KEY = "life-launcher-clip-ai-copies";
const AI_COPIES_MAX = 400;

function aiCopyKey(collectionPath: string, id: string): string {
  return `${collectionPath.toLowerCase()}\n${id}`;
}

function readAiCopies(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(AI_COPIES_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

function writeAiCopies(copies: Record<string, string>) {
  try {
    const entries = Object.entries(copies);
    window.localStorage.setItem(
      AI_COPIES_KEY,
      JSON.stringify(Object.fromEntries(entries.slice(Math.max(0, entries.length - AI_COPIES_MAX)))),
    );
  } catch {
    // Not kept: the menu then has nothing to open, which is all.
  }
}

export function rememberAiCopy(collectionPath: string, ids: string[], file: string) {
  const copies = readAiCopies();
  for (const id of ids) {
    const key = aiCopyKey(collectionPath, id);
    delete copies[key];
    copies[key] = file;
  }
  writeAiCopies(copies);
}

export function recalledAiCopy(collectionPath: string, id: string): string | null {
  return readAiCopies()[aiCopyKey(collectionPath, id)] ?? null;
}

/** Every clip that went into the copy of `file` forgets it. */
export function forgetAiCopy(file: string) {
  const copies = readAiCopies();
  for (const [key, value] of Object.entries(copies)) {
    if (value === file) delete copies[key];
  }
  writeAiCopies(copies);
}

/** v1.8.0 G3: the toast after 「AI に渡す形でコピー」. */
export function aiCopyDoneText(result: ClipPdfResult, replies: number): string {
  const parts = [`PDF ${result.files.length} 個`];
  if (result.videos?.length) {
    parts.push(`動画 ${result.videos.length} 本 ${formatMegabytes(result.videoBytes ?? 0)}`);
  }
  if (replies > 0) parts.push(`返信 ${replies} 件を含む`);
  return `AI に渡す形でコピーしました(${parts.join("・")})。チャット欄で Ctrl+V`;
}

/** v1.8.1 X1: an X article's body as Markdown lines (the same as clips.md, without pictures:
    the copied text has no files with it). */
export function xArticleMarkdown(body: ClipXArticleBlock[]): string[] {
  const lines: string[] = [];
  let number = 0;
  for (const block of body) {
    const text = block.text ?? "";
    if (block.kind === "paragraph" && !text) continue;
    if (block.kind !== "numbered") number = 0;
    switch (block.kind) {
      case "heading":
        lines.push(`### ${text}`, "");
        break;
      case "subheading":
        lines.push(`#### ${text}`, "");
        break;
      case "item":
        lines.push(`- ${text}`);
        break;
      case "numbered":
        number += 1;
        lines.push(`${number}. ${text}`);
        break;
      case "quote":
        lines.push(...text.split("\n").map((line) => `> ${line}`), "");
        break;
      case "code":
        lines.push("```", text, "```", "");
        break;
      case "rule":
        lines.push("---", "");
        break;
      case "image":
        if (text) lines.push(`(画像: ${text})`, "");
        break;
      case "video":
        lines.push(text ? `(動画: ${text})` : "(動画)", "");
        break;
      default:
        lines.push(text, "");
    }
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** v1.8.1 X1: about how many minutes the body takes to read (500 characters a minute). */
export function xArticleReadingMinutes(body: ClipXArticleBlock[]): number {
  const characters = body.reduce((total, block) => total + (block.text?.length ?? 0), 0);
  return Math.max(1, Math.round(characters / 500));
}
