import type { ClipXArticle, ClipXArticleBlock } from "../../types";

export const articleKey = (id: string) => `article:${id}`;

function translatable(block: ClipXArticleBlock) {
  return (
    !block.image && !["image", "video", "code", "rule"].includes(block.kind) && !!block.text?.trim()
  );
}

export function articleSource(article: ClipXArticle) {
  if (!article.body?.length) return article.preview ? [article.preview] : [];
  return article.body
    .filter(translatable)
    .map((block) => block.text!.trim().replace(/[\r\n]+/g, " "));
}

export function translationLines(text: string) {
  return text
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

// Keep the original block indexes so switching language never remounts a player.
// A different paragraph count cannot be aligned by meaning. Distribute whole
// translated lines across the original slots, preserving their order and content.
export function translatedArticle(article: ClipXArticle): ClipXArticle {
  const translation = article.translation;
  if (!translation) return article;
  const lines = translationLines(translation.text);
  if (!lines.length) return article;
  const source = article.body ?? [];
  const count = source.filter(translatable).length;
  const title = translation.title.trim() || article.title;
  if (!count) {
    return { ...article, title, body: [...source, { kind: "paragraph", text: translation.text }] };
  }
  // Anchor the first and last lines on either side of any intervening media.
  const slots = Array.from({ length: count }, (): string[] => []);
  lines.forEach((line, index) => {
    const slot = Math.round((index * (count - 1)) / Math.max(1, lines.length - 1));
    slots[slot]!.push(line);
  });
  let position = 0;
  const body = source.map((block): ClipXArticleBlock => {
    if (!translatable(block)) return block;
    const text = slots[position++]!.join("\n");
    return count === lines.length ? { ...block, text } : { kind: "paragraph", text };
  });
  return { ...article, title, body };
}
