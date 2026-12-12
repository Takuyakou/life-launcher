import { describe, expect, test } from "vitest";
import {
  X_ARTICLE_MARK,
  parseXArticlePayload,
  xArticleBookmarkletUrl,
} from "../../src/components/clips/xArticleBookmarklet";
import {
  clipSearchText,
  isXPostLink,
  savedVideos,
  xArticleMarkdown,
  xArticleReadingMinutes,
} from "../../src/components/clips/clipUtils";
import { sampleClips } from "../e2e/support/clipFixtures";

// v1.8.1 X1: what the X article's bookmark copies, and the article's body as text.

describe("the X article's bookmark text", () => {
  test("is read only with its mark first, and its fields are kept to their shape", () => {
    const body = { url: "https://x.com/a/article/123456789", title: "T", blocks: [{ kind: "paragraph", text: "本文" }] };
    expect(parseXArticlePayload(`${X_ARTICLE_MARK}\n${JSON.stringify(body)}`)).toEqual(body);
    expect(parseXArticlePayload(`  ${X_ARTICLE_MARK}\n${JSON.stringify({ ...body, postUrl: "" })}`)).toEqual(body);
    expect(parseXArticlePayload(JSON.stringify(body))).toBeNull();
    expect(parseXArticlePayload(`${X_ARTICLE_MARK}\nnot json`)).toBeNull();
    expect(parseXArticlePayload(`${X_ARTICLE_MARK}\n${JSON.stringify({ title: "no url" })}`)).toBeNull();
    expect(
      parseXArticlePayload(`${X_ARTICLE_MARK}\n${JSON.stringify({ ...body, title: 5, blocks: [{ kind: "image", src: 7 }] })}`),
    ).toEqual({ url: body.url, title: "", blocks: [{ kind: "image", text: "" }] });
  });

  test("the bookmark is one line of script that only copies", () => {
    const url = xArticleBookmarkletUrl();
    expect(url.startsWith("javascript:")).toBe(true);
    const code = decodeURIComponent(url.slice("javascript:".length));
    expect(code).not.toContain("\n");
    expect(code).toContain(X_ARTICLE_MARK);
    expect(code).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|cookie/);
  });
});

describe("an X article's body", () => {
  const body = [
    { kind: "heading", text: "見出し" },
    { kind: "paragraph", text: "段落" },
    { kind: "numbered", text: "一" },
    { kind: "numbered", text: "二" },
    { kind: "item", text: "点" },
    { kind: "quote", text: "引用1\n引用2" },
    { kind: "code", text: "let a = 1;" },
    { kind: "rule" },
    { kind: "image", text: "図" },
    { kind: "future-kind", text: "知らない種類" },
  ];

  test("is written as Markdown, as in clips.md (pictures by their words only)", () => {
    expect(xArticleMarkdown(body)).toEqual([
      "### 見出し",
      "",
      "段落",
      "",
      "1. 一",
      "2. 二",
      "- 点",
      "> 引用1",
      "> 引用2",
      "",
      "```",
      "let a = 1;",
      "```",
      "",
      "---",
      "",
      "(画像: 図)",
      "",
      "知らない種類",
    ]);
  });

  test("its reading time is about 500 characters a minute, at least 1", () => {
    expect(xArticleReadingMinutes(body)).toBe(1);
    expect(xArticleReadingMinutes([{ kind: "paragraph", text: "あ".repeat(2600) }])).toBe(5);
  });

  test("is searched with the clip", () => {
    const item = sampleClips().find((entry) => entry.id === "x-105")!;
    item.post!.xArticle!.body = [{ kind: "paragraph", text: "メトロノームを止める" }];
    expect(clipSearchText(item)).toContain("メトロノームを止める");
  });
});

// v1.8.1 X4: an X article's page is taken as its post; its videos count as the clip's videos.
describe("an X article taken by its link", () => {
  test("its page under its writer is an X post link, the article's own number is not", () => {
    expect(isXPostLink("https://x.com/writer_demo/article/2131466762399162531")).toBe(true);
    expect(isXPostLink("https://x.com/writer_demo/article/77/media/88")).toBe(true);
    expect(isXPostLink("https://x.com/i/article/2131455583412965376")).toBe(false);
    expect(isXPostLink("https://x.com/writer_demo/status/5")).toBe(true);
    expect(isXPostLink("https://example.com/writer_demo/article/5")).toBe(false);
  });

  test("its saved videos are counted and written as videos", () => {
    const item = structuredClone(sampleClips().find((entry) => entry.id === "x-105")!);
    const video = (file?: string) => ({
      kind: "video" as const,
      ...(file ? { file } : {}),
      width: 0,
      height: 0,
      bytes: file ? 5 : 0,
      remoteUrl: "https://video.twimg.com/a.mp4",
    });
    item.post!.xArticle!.body = [
      { kind: "paragraph", text: "段落" },
      { kind: "video", image: video("x-105-1.mp4") },
      { kind: "video", text: "説明", image: video() },
    ];
    const before = savedVideos({ ...item, post: { ...item.post!, xArticle: { ...item.post!.xArticle!, body: [] } } });
    expect(savedVideos(item)).toEqual({ count: before.count + 1, bytes: before.bytes + 5 });
    expect(xArticleMarkdown(item.post!.xArticle!.body!)).toEqual(["段落", "", "(動画)", "", "(動画: 説明)"]);
  });
});
