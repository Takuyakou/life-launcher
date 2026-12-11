import { describe, expect, test } from "vitest";
import {
  anySavedVideo,
  buildReplyTree,
  idsWithReplies,
  CLIP_SORTS,
  clipRailLabel,
  countReplies,
  clipMarkdown,
  clipsMarkdown,
  clipSearchText,
  extractLinks,
  filterClips,
  formatMegabytes,
  formatClipDate,
  formatDuration,
  formatStorage,
  savedVideos,
  sortClips,
} from "../../src/components/clips/clipUtils";
import { sampleClips } from "../e2e/support/clipFixtures";

// v1.8.0 C2: the clip collection's order, search, dates and copied text.

const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);

describe("clip order and search", () => {
  test("the orders keep the collection's own order for equal keys", () => {
    const items = sampleClips();
    expect(ids(sortClips(items, "custom"))).toEqual(ids(items));
    expect(ids(sortClips(items, "favoritesFirst"))[0]).toBe("x-101");
    expect(ids(sortClips(items, "savedNewest"))).toEqual(ids(items));
    expect(ids(sortClips(items, "postedOldest"))).toEqual([
      "x-105",
      "web-a1",
      "x-104",
      "x-103",
      "x-102",
      "x-101",
      "x-106",
    ]);
    expect(ids(sortClips(items, "postedNewest"))[0]).toBe("x-106");
    // v1.8.0 G1: the most liked first; the ones without a count after them, in their own order.
    expect(ids(sortClips(items, "likesMost"))).toEqual([
      "x-102",
      "x-101",
      "x-103",
      "x-104",
      "web-a1",
      "x-105",
      "x-106",
    ]);
    expect(CLIP_SORTS.map((sort) => sort.label)).toContain("いいねの多い順");
    expect(CLIP_SORTS.map((sort) => sort.label)).toContain("お気に入り順");
  });

  test("v1.8.0 G1 a mark of the rail says whose post and how it begins", () => {
    const items = sampleClips();
    expect(clipRailLabel(items[1])).toMatch(/^鍵盤れんしゅう帳: \S/);
    const long = clipRailLabel(items[0]);
    expect(long.startsWith("音色研究メモ: ")).toBe(true);
    expect(long.length).toBeLessThanOrEqual("音色研究メモ: ".length + 41);
    expect(clipRailLabel(items[4])).toBe(items[4].article?.title);
    expect(clipRailLabel(items[6])).toBe(items[6].url);
  });

  test("the search looks at text, names, quotes, cards and articles, every word", () => {
    const items = sampleClips();
    expect(ids(filterClips(items, { favoritesOnly: false, query: "ボイシング" }))).toEqual(["x-103"]);
    expect(ids(filterClips(items, { favoritesOnly: false, query: "@kenban_demo" }))).toEqual([
      "x-102",
      "x-103",
    ]);
    expect(ids(filterClips(items, { favoritesOnly: false, query: "鳴る" }))).toEqual(["x-101"]);
    expect(ids(filterClips(items, { favoritesOnly: false, query: "芯 最弱" }))).toEqual(["web-a1"]);
    expect(ids(filterClips(items, { favoritesOnly: true, query: "" }))).toEqual(["x-101"]);
    expect(clipSearchText(items[5])).toContain("練習を続けるための小さな仕組み");
  });
});

describe("clip text", () => {
  test("dates show the time this year and the year before", () => {
    // Local times, so the answer does not depend on the machine's time zone.
    const now = new Date(2026, 7, 13, 9, 30);
    expect(formatClipDate(new Date(2026, 7, 12, 21, 14).toISOString(), now)).toBe("8月12日 21:14");
    expect(formatClipDate(new Date(2025, 7, 9, 3, 21).toISOString(), now)).toBe("2025年8月9日");
    expect(formatClipDate("broken", now)).toBe("");
    expect(formatDuration(42_000)).toBe("0:42");
    expect(formatDuration(125_400)).toBe("2:05");
  });

  test("「テキストだけコピー」 writes the post, quote, poll and the source link as Markdown", () => {
    const [first, , third, fourth, article, , failed] = sampleClips();
    const one = clipMarkdown(first);
    expect(one).toContain("## 音色研究メモ (@neiro_memo_demo)");
    expect(one).toContain("返信先: @sekkei_tips_demo");
    expect(one).toContain("リンク: [トーンバーはなぜ「鳴る」のか](https://sound-notes.example/tine)");
    expect(one.trimEnd().endsWith("元のポスト: https://x.com/neiro_memo_demo/status/101")).toBe(true);
    const quote = clipMarkdown(third);
    expect(quote).toContain("> 引用: 鍵盤れんしゅう帳 (@kenban_demo)");
    expect(quote).toContain("- 毎日 5 分 64.0% (64 票)");
    expect(clipMarkdown(fourth)).toContain("(長文の途中まで。全文は元のポスト)");
    expect(clipMarkdown(article)).toContain("一つ目は、最弱の音でも芯が残ること。");
    expect(clipMarkdown(failed)).toContain("取り込めませんでした");
  });
});

describe("links in pasted text (v1.8.0 C3)", () => {
  test("finds http(s) links in order, once each, without the punctuation after them", () => {
    expect(
      extractLinks(
        "見て https://x.com/a/status/1。\nhttps://x.com/a/status/2?s=20, (https://example.com/p) https://x.com/a/status/1",
      ),
    ).toEqual(["https://x.com/a/status/1", "https://x.com/a/status/2?s=20", "https://example.com/p"]);
    expect(extractLinks("「https://example.com/q」")).toEqual(["https://example.com/q"]);
    expect(extractLinks("ftp://example.com javascript:alert(1) ただの文")).toEqual([]);
  });

  test("sizes are in MB like Explorer", () => {
    expect(formatMegabytes(150 * 1024 * 1024)).toBe("150.0 MB");
    expect(formatMegabytes(1_572_864)).toBe("1.5 MB");
  });
});

describe("replies (v1.8.0 C5)", () => {
  test("a reply hangs under its post when the post is in the list, oldest first, any depth", () => {
    const [first, second, third] = sampleClips();
    const reply = (id: string, parentPostId: string, at: string) => ({
      ...second,
      id,
      post: { ...second.post!, id: id.slice(2), createdAt: at, replyTo: { id: parentPostId, screenName: "x" } },
    });
    const late = reply("x-901", "101", "2026-08-12T15:00:00Z");
    const early = reply("x-902", "101", "2026-08-12T14:00:00Z");
    const deep = reply("x-903", "901", "2026-08-12T16:00:00Z");
    const orphan = reply("x-904", "555", "2026-08-12T16:00:00Z");
    const { top, replies } = buildReplyTree([first, late, third, early, deep, orphan]);
    expect(ids(top)).toEqual(["x-101", "x-103", "x-904"]);
    expect(ids(replies.get("x-101") ?? [])).toEqual(["x-902", "x-901"]);
    expect(ids(replies.get("x-901") ?? [])).toEqual(["x-903"]);
    expect(countReplies("x-101", replies)).toBe(3);
  });

  test("replies that answer each other are shown at the top instead of being lost", () => {
    const [, second] = sampleClips();
    const a = { ...second, id: "x-1", post: { ...second.post!, id: "1", replyTo: { id: "2", screenName: "b" } } };
    const b = { ...second, id: "x-2", post: { ...second.post!, id: "2", replyTo: { id: "1", screenName: "a" } } };
    const { top } = buildReplyTree([a, b]);
    expect(ids(top)).toContain("x-1");
  });
});

describe("AI copy and sizes (v1.8.0 C6)", () => {
  test("the eyebrow's size is in KB under 1 MB, in MB, and in GB from 1 GB", () => {
    expect(formatStorage(0)).toBe("0 MB");
    expect(formatStorage(100)).toBe("1 KB");
    expect(formatStorage(340 * 1024)).toBe("340 KB");
    expect(formatStorage(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatStorage(1024 * 1024 * 1024 - 1)).toBe("1024.0 MB");
    expect(formatStorage(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
  });

  test("saved videos are counted in the post and its quoted post, photos and unsaved ones are not", () => {
    const [photos, video, quoted] = sampleClips();
    expect(savedVideos(photos)).toEqual({ count: 0, bytes: 0 });
    expect(savedVideos(video)).toEqual({ count: 1, bytes: 5000 });
    expect(savedVideos(quoted)).toEqual({ count: 1, bytes: 800 });
    const unsaved = {
      ...video,
      post: { ...video.post!, media: video.post!.media.map((media) => ({ ...media, file: undefined })) },
    };
    expect(savedVideos(unsaved).count).toBe(0);
  });

  test("several clips are copied as text one after another, split by a rule", () => {
    const [first, second] = sampleClips();
    const text = clipsMarkdown([second, first]);
    expect(text).toBe(`${clipMarkdown(second)}\n---\n\n${clipMarkdown(first)}`);
    expect(text.indexOf("x.com/kenban_demo/status/102")).toBeLessThan(
      text.indexOf("x.com/neiro_memo_demo/status/101"),
    );
  });
});

describe("AI copy with replies and videos (v1.8.0 G2)", () => {
  test("each clip is followed by its replies, every level, each clip once", () => {
    const items = sampleClips();
    const byId = (id: string) => items.find((item) => item.id === id)!;
    byId("x-104").post!.replyTo = { id: "102", screenName: "kenban_demo" };
    byId("x-105").post!.replyTo = { id: "104", screenName: "sekkei_tips_demo" };
    expect(idsWithReplies(items, ["x-102"])).toEqual(["x-102", "x-104", "x-105"]);
    expect(idsWithReplies(items, ["x-101", "x-102", "x-104"])).toEqual([
      "x-101",
      "x-102",
      "x-104",
      "x-105",
    ]);
    expect(idsWithReplies(items, ["x-106"])).toEqual(["x-106"]);
  });

  test("a saved video or GIF (also in a quote) is found; an unsaved one is not", () => {
    const items = sampleClips();
    const byId = (id: string) => items.find((item) => item.id === id)!;
    expect(anySavedVideo([byId("x-102")])).toBe(true);
    expect(anySavedVideo([byId("x-103")])).toBe(true);
    expect(anySavedVideo([byId("x-104"), byId("web-a1")])).toBe(false);
  });
});
