import { expect, test } from "vitest";
import { articleSource, translatedArticle } from "../../src/components/clips/articleTranslation";
import type { ClipXArticle } from "../../src/types";

const source: ClipXArticle = {
  title: "Original",
  url: "https://x.com/i/article/42",
  preview: "Lead",
  body: [
    { kind: "heading", text: "One" },
    { kind: "paragraph", text: "Two" },
    { kind: "image", text: "Picture" },
    { kind: "code", text: "const a = 1;" },
    { kind: "rule" },
    { kind: "video" },
    { kind: "item", text: "Three" },
  ],
};

test("article translation leaves captions, code, and media slots intact", () => {
  expect(articleSource(source)).toEqual(["One", "Two", "Three"]);
  const translated = translatedArticle({
    ...source,
    translation: { title: "題名", text: "見出し\r\n\r\n本文\n箇条書き" },
  });
  expect(translated.title).toBe("題名");
  expect(translated.body?.map((b) => b.kind)).toEqual(source.body?.map((b) => b.kind));
  expect(translated.body?.[0]?.text).toBe("見出し");
  expect(translated.body?.[6]?.text).toBe("箇条書き");
  expect(source.body?.[0]?.text).toBe("One");
  for (const index of [2, 3, 4, 5]) expect(translated.body?.[index]).toBe(source.body?.[index]);
});

test("different line counts preserve all text, with the closing paragraph after media", () => {
  for (const text of ["短い訳", "先頭\n末尾", "先頭\n途中1\n途中2\n途中3\n末尾"]) {
    const translated = translatedArticle({ ...source, translation: { title: "", text } });
    expect(translated.title).toBe(source.title);
    expect(translated.body?.filter((b) => b.kind === "paragraph" && b.text).map((b) => b.text).join("\n")).toBe(text);
    expect(translated.body?.[5]?.kind).toBe("video");
    if (text.includes("末尾")) expect(translated.body?.[6]?.text).toContain("末尾");
  }
});

test("a preview alone can have a translation without modifying the original preview", () => {
  const preview = { ...source, body: [], translation: { title: "", text: "貼り付けた訳" } };
  expect(translatedArticle(preview).body?.[0]?.text).toBe("貼り付けた訳");
  expect(preview.body).toEqual([]);
  expect(preview.preview).toBe("Lead");
});
