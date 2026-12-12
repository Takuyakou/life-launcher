import type { ClipItem, ClipMedia, ClipPost } from "../../../src/types";
import { CLIP_POST_URL } from "./clipFixtures";

// v1.8.0 (利用者 2026-12-12「README のクリップの画像が音楽に寄っていて一般的じゃない」): the clips
// of the public screenshot only, on everyday topics (made-up people and sites). The tests keep
// sampleClips (clipFixtures.ts), whose words they read.

const photo = (file: string, width = 1200, height = 675): ClipMedia => ({
  kind: "photo",
  file,
  width,
  height,
  bytes: 420_000,
  remoteUrl: `https://pbs.example/${file}`,
});

const video = (file: string, kind: "video" | "gif" = "video"): ClipMedia => ({
  kind,
  file,
  poster: file.replace(/\.mp4$/, "-poster.png"),
  width: 1280,
  height: 720,
  bytes: 6_800_000,
  remoteUrl: `https://video.example/${file}`,
  ...(kind === "video" ? { durationMs: 38_000 } : {}),
});

const author = (name: string, screenName: string, verified = false) => ({
  name,
  screenName,
  verified,
  avatar: { ...photo(`${screenName}-avatar.png`, 96, 96), bytes: 9_000 },
});

const post = (id: string, overrides: Partial<ClipPost>): ClipPost => ({
  id,
  createdAt: "2026-08-12T12:14:00Z",
  author: author("サンプル", "sample_demo"),
  segments: [],
  truncated: false,
  media: [],
  metrics: {},
  ...overrides,
});

export const PUBLIC_CLIPS_NAME = "あとで読む.clips";

export function publicClips(): ClipItem[] {
  return [
    {
      id: "x-201",
      kind: "post",
      url: CLIP_POST_URL("shumatsu_daidokoro_demo", "201"),
      savedAt: "2026-08-13T00:10:00Z",
      favorite: true,
      post: post("201", {
        createdAt: "2026-08-12T12:14:00Z",
        author: author("週末の台所", "shumatsu_daidokoro_demo", true),
        replyTo: { id: "200", screenName: "kurashi_memo_demo" },
        segments: [
          {
            kind: "text",
            text: "作り置きは 3 品までにすると続く。\n日曜の 30 分で、平日の夜が楽になる。\n",
          },
          { kind: "hashtag", text: "#作り置き", url: "https://x.com/hashtag/作り置き" },
          { kind: "text", text: " " },
          { kind: "link", text: "kurashi-notes.example/batch", url: "https://kurashi-notes.example/batch" },
        ],
        media: [photo("x-201-1.png"), photo("x-201-2.png"), photo("x-201-3.png"), photo("x-201-4.png")],
        card: {
          url: "https://kurashi-notes.example/batch",
          title: "続く作り置きの、ちょうどいい量",
          description: "",
          domain: "kurashi-notes.example",
        },
        metrics: { replies: 12, reposts: 48, likes: 312 },
      }),
    },
    {
      id: "x-202",
      kind: "post",
      url: CLIP_POST_URL("seiri_demo", "202"),
      savedAt: "2026-08-12T23:00:00Z",
      favorite: false,
      post: post("202", {
        createdAt: "2026-08-10T14:40:00Z",
        author: author("片付けのコツ帳", "seiri_demo"),
        segments: [
          {
            kind: "text",
            text: "机の上には「今やる物」だけを置く。\nほかは箱に入れて足元へ。",
          },
        ],
        media: [video("x-202-1.mp4")],
        metrics: { likes: 1204 },
      }),
    },
    {
      id: "x-203",
      kind: "post",
      url: CLIP_POST_URL("asa_lab_demo", "203"),
      savedAt: "2026-08-12T22:00:00Z",
      favorite: false,
      post: post("203", {
        createdAt: "2026-08-02T09:00:00Z",
        author: author("朝の習慣ラボ", "asa_lab_demo"),
        segments: [{ kind: "text", text: "これを朝に 5 分だけ。続けるなら、どっち？" }],
        quoted: post("199", {
          createdAt: "2026-07-30T03:00:00Z",
          author: author("片付けのコツ帳", "seiri_demo"),
          segments: [{ kind: "text", text: "散歩の前のストレッチ、3 つだけ GIF にした。" }],
          media: [video("x-203-q1.mp4", "gif")],
        }),
        poll: {
          options: [
            { label: "毎日 5 分", votes: 64 },
            { label: "週末にまとめて", votes: 36 },
          ],
          closed: true,
        },
        metrics: { replies: 3, likes: 88 },
      }),
    },
    {
      id: "x-204",
      kind: "post",
      url: CLIP_POST_URL("kurashi_memo_demo", "204"),
      savedAt: "2026-08-12T21:00:00Z",
      favorite: false,
      post: post("204", {
        createdAt: "2026-07-20T01:00:00Z",
        author: author("暮らしのメモ", "kurashi_memo_demo"),
        segments: [
          {
            kind: "text",
            text: "手が止まる時は、最初の一手を「ファイルを開く」まで小さくする。\nそれでも止まるなら、開く前に",
          },
        ],
        truncated: true,
        metrics: { likes: 40 },
      }),
    },
    {
      id: "web-a2",
      kind: "article",
      url: "https://kurashi-notes.example/articles/start",
      savedAt: "2026-08-12T20:00:00Z",
      favorite: false,
      article: {
        title: "やる気に頼らずに始める 3 つの工夫",
        site: "kurashi-notes.example",
        publishedAt: "2026-07-01T00:00:00Z",
        excerpt: "始める前の手間を減らすと、続けやすくなる。",
        image: photo("web-a2.png"),
        paragraphs: [
          "始める前の手間を減らすと、続けやすくなる。",
          "一つ目は、使う物を一か所にまとめること。",
          "二つ目は、終わる所を先に決めること。",
        ],
      },
    },
    {
      id: "x-205",
      kind: "post",
      url: CLIP_POST_URL("kakite_demo", "205"),
      savedAt: "2026-08-12T19:00:00Z",
      favorite: false,
      post: post("205", {
        createdAt: "2026-06-20T01:00:00Z",
        author: author("書き手の部屋", "kakite_demo"),
        xArticle: {
          url: "https://x.com/i/article/9205",
          title: "小さく始めて、続ける仕組み",
          preview: "続かないのは意志のせいではない。始めるまでの手間のせいだ。",
          cover: photo("x-205-cover.png"),
          bodySavedAt: "2026-08-12T19:00:00Z",
          body: [
            { kind: "paragraph", text: "続かないのは意志のせいではない。始めるまでの手間のせいだ。" },
            { kind: "heading", text: "始める前に決めておくこと" },
            { kind: "item", text: "どこで始めるか" },
            { kind: "item", text: "何を開くか" },
            { kind: "item", text: "どこで終わるか" },
            { kind: "paragraph", text: "この 3 つを先に決めておくと、迷う時間がなくなる。" },
          ],
        },
      }),
    },
    {
      id: "x-206",
      kind: "link",
      url: CLIP_POST_URL("locked_demo", "206"),
      savedAt: "2026-08-12T18:00:00Z",
      favorite: false,
      failure: "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)",
    },
  ];
}
