import type { ClipItem, ClipMedia, ClipPost } from "../../../src/types";

// v1.8.0 C2: demo clips (made-up people and sites) for the clip collection tests and screenshots.

const photo = (file: string, width = 1200, height = 675): ClipMedia => ({
  kind: "photo",
  file,
  width,
  height,
  bytes: 1000,
  remoteUrl: `https://pbs.example/${file}`,
});

const avatar = (file: string): ClipMedia => ({ ...photo(file, 96, 96), bytes: 100 });

const author = (name: string, screenName: string, verified = false) => ({
  name,
  screenName,
  verified,
  avatar: avatar(`${screenName}-avatar.png`),
});

const basePost = (id: string, overrides: Partial<ClipPost>): ClipPost => ({
  id,
  createdAt: "2026-08-12T12:14:00Z",
  author: author("サンプル", "sample_demo"),
  segments: [],
  truncated: false,
  media: [],
  metrics: {},
  ...overrides,
});

export const CLIP_POST_URL = (screenName: string, id: string) =>
  `https://x.com/${screenName}/status/${id}`;

export function sampleClips(): ClipItem[] {
  return [
    {
      id: "x-101",
      kind: "post",
      url: CLIP_POST_URL("neiro_memo_demo", "101"),
      savedAt: "2026-08-13T00:10:00Z",
      favorite: true,
      post: basePost("101", {
        createdAt: "2026-08-12T12:14:00Z",
        author: author("音色研究メモ", "neiro_memo_demo", true),
        replyTo: { id: "100", screenName: "sekkei_tips_demo" },
        segments: [
          {
            kind: "text",
            text: "アタックの最初の 20ms から。倍音を少しだけ非整数にずらすと急に本物っぽくなる。",
          },
          { kind: "hashtag", text: "#音作り", url: "https://x.com/hashtag/音作り" },
          { kind: "text", text: " " },
          { kind: "link", text: "sound-notes.example/tine", url: "https://sound-notes.example/tine" },
        ],
        media: [
          photo("x-101-1.png"),
          photo("x-101-2.png"),
          photo("x-101-3.png"),
          photo("x-101-4.png"),
        ],
        card: {
          url: "https://sound-notes.example/tine",
          title: "トーンバーはなぜ「鳴る」のか",
          description: "",
          domain: "sound-notes.example",
          image: photo("x-101-card.png"),
        },
        metrics: { replies: 12, reposts: 48, likes: 312 },
      }),
    },
    {
      id: "x-102",
      kind: "post",
      url: CLIP_POST_URL("kenban_demo", "102"),
      savedAt: "2026-08-12T23:00:00Z",
      favorite: false,
      post: basePost("102", {
        createdAt: "2026-08-10T14:40:00Z",
        author: author("鍵盤れんしゅう帳", "kenban_demo"),
        segments: [
          { kind: "text", text: "ii–V–I を左手ルートレスで。3 度と 7 度だけ先に置くと右手が自由になる。" },
        ],
        media: [
          {
            kind: "video",
            file: "x-102-1.mp4",
            poster: "x-102-1-poster.png",
            width: 1280,
            height: 720,
            bytes: 5000,
            remoteUrl: "https://video.example/x-102.mp4",
            durationMs: 42000,
          },
        ],
        metrics: { likes: 1204 },
      }),
    },
    {
      id: "x-103",
      kind: "post",
      url: CLIP_POST_URL("dougubako_demo", "103"),
      savedAt: "2026-08-12T22:00:00Z",
      favorite: false,
      post: basePost("103", {
        createdAt: "2026-08-02T09:00:00Z",
        author: author("道具箱", "dougubako_demo"),
        segments: [{ kind: "text", text: "これ、弾けるようになるまで毎日 5 分やってる。" }],
        quoted: basePost("99", {
          createdAt: "2026-07-30T03:00:00Z",
          author: author("鍵盤れんしゅう帳", "kenban_demo"),
          segments: [{ kind: "text", text: "左手のボイシング、指の形だけ GIF にした。" }],
          media: [
            {
              kind: "gif",
              file: "x-103-q1.mp4",
              poster: "x-103-q1-poster.png",
              width: 960,
              height: 540,
              bytes: 800,
              remoteUrl: "https://video.example/x-99.mp4",
            },
          ],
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
      id: "x-104",
      kind: "post",
      url: CLIP_POST_URL("sekkei_tips_demo", "104"),
      savedAt: "2026-08-12T21:00:00Z",
      favorite: false,
      post: basePost("104", {
        createdAt: "2026-07-20T01:00:00Z",
        author: author("設計の小ネタ", "sekkei_tips_demo"),
        segments: [
          {
            kind: "text",
            text: "エレピの音作りで一番効くのは、実はベロシティの曲線だと思っている。弱い所の立ち上がりを",
          },
        ],
        truncated: true,
        metrics: { likes: 40 },
      }),
    },
    {
      id: "web-a1",
      kind: "article",
      url: "https://sound-notes.example/articles/velocity",
      savedAt: "2026-08-12T20:00:00Z",
      favorite: false,
      article: {
        title: "ベロシティの曲線を決める 3 つの目安",
        site: "sound-notes.example",
        publishedAt: "2026-07-01T00:00:00Z",
        excerpt: "弱い音の立ち上がりで、楽器らしさの大半が決まる。",
        image: photo("web-a1.png"),
        paragraphs: [
          "弱い音の立ち上がりで、楽器らしさの大半が決まる。",
          "一つ目は、最弱の音でも芯が残ること。",
          "二つ目は、強い所で急に硬くならないこと。",
        ],
      },
    },
    {
      id: "x-105",
      kind: "post",
      url: CLIP_POST_URL("kakiko_demo", "105"),
      savedAt: "2026-08-12T19:00:00Z",
      favorite: false,
      post: basePost("105", {
        createdAt: "2026-06-20T01:00:00Z",
        author: author("書き手の部屋", "kakiko_demo"),
        xArticle: {
          url: "https://x.com/i/article/105",
          title: "練習を続けるための小さな仕組み",
          preview: "続かないのは意志のせいではない。始めるまでの手間のせいだ。",
          cover: photo("x-105-cover.png"),
        },
      }),
    },
    {
      id: "x-106",
      kind: "link",
      url: CLIP_POST_URL("locked_demo", "106"),
      savedAt: "2026-08-12T18:00:00Z",
      favorite: false,
      failure: "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)",
    },
  ];
}
