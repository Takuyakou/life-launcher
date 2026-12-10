import type { ClipArticleDraft } from "../../types";

// v1.8.0 C4: reading an article out of a web page. The page comes from Rust as bytes; it is
// decoded with its own character set and parsed with DOMParser, which builds an inert document
// (no scripts run, nothing is loaded). Only text and one picture address are taken.

const PARAGRAPHS_MAX = 500;
const BLOCKS = "p, h2, h3, h4, li, blockquote, pre";

/** The page's text: the header's charset, else the page's own <meta charset>, else UTF-8. */
export function decodePage(page: { html: string; charset?: string }): string {
  const binary = atob(page.html);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, 4096));
  const declared =
    /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1] ??
    /<meta[^>]+content\s*=\s*["'][^"']*charset=([\w-]+)/i.exec(head)?.[1];
  const label = (page.charset || declared || "utf-8").toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function clean(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function meta(doc: Document, ...selectors: string[]): string {
  for (const selector of selectors) {
    const value = clean(doc.querySelector<HTMLMetaElement>(selector)?.getAttribute("content"));
    if (value) return value;
  }
  return "";
}

/** `datePublished` from the page's JSON-LD, when there is one. */
function jsonLdDate(doc: Document): string {
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const data: unknown = JSON.parse(script.textContent ?? "");
      const entries = Array.isArray(data) ? data : [data];
      for (const entry of entries) {
        const graph =
          entry && typeof entry === "object" && "@graph" in entry && Array.isArray(entry["@graph"])
            ? (entry["@graph"] as unknown[])
            : [entry];
        for (const node of graph) {
          if (node && typeof node === "object" && "datePublished" in node) {
            const value = (node as { datePublished: unknown }).datePublished;
            if (typeof value === "string") return value;
          }
        }
      }
    } catch {
      // A broken JSON-LD block is skipped.
    }
  }
  return "";
}

function isoDate(value: string): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  if (Number.isNaN(time)) return undefined;
  return new Date(time).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function absoluteHttp(value: string, base: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function paragraphText(root: Element): number {
  return Array.from(root.querySelectorAll("p")).reduce(
    (sum, paragraph) => sum + clean(paragraph.textContent).length,
    0,
  );
}

/** The article's text: the part of the page with the most paragraph text, block by block. */
export function articleParagraphs(doc: Document): string[] {
  doc
    .querySelectorAll(
      "script, style, noscript, template, nav, aside, footer, header, form, iframe, svg, button, figcaption",
    )
    .forEach((element) => element.remove());
  const candidates = [
    ...Array.from(
      doc.querySelectorAll("article, main, [itemprop='articleBody'], [role='main']"),
    ),
    doc.body,
  ].filter((element): element is Element => Boolean(element));
  const scored = candidates.map((element) => ({ element, score: paragraphText(element) }));
  const most = Math.max(0, ...scored.map((entry) => entry.score));
  if (most === 0) return [];
  // Of the parts that hold most of the text, the smallest one (the article rather than the page).
  const root = scored
    .filter((entry) => entry.score >= most * 0.8)
    .sort(
      (left, right) =>
        clean(left.element.textContent).length - clean(right.element.textContent).length,
    )[0]?.element;
  if (!root) return [];
  const paragraphs: string[] = [];
  for (const block of Array.from(root.querySelectorAll(BLOCKS))) {
    if (block.parentElement?.closest(BLOCKS) && root.contains(block.parentElement.closest(BLOCKS))) {
      continue;
    }
    const text = clean(block.textContent);
    if (text.length < 2 || paragraphs[paragraphs.length - 1] === text) continue;
    paragraphs.push(text);
    if (paragraphs.length >= PARAGRAPHS_MAX) break;
  }
  return paragraphs;
}

/** Title, site, date, start and text of the article on the page; null when it has none. */
export function readArticle(html: string, pageUrl: string): ClipArticleDraft | null {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const title =
    meta(doc, 'meta[property="og:title"]', 'meta[name="twitter:title"]') ||
    clean(doc.title) ||
    clean(doc.querySelector("h1")?.textContent);
  const site = meta(doc, 'meta[property="og:site_name"]', 'meta[name="application-name"]');
  const publishedAt = isoDate(
    meta(
      doc,
      'meta[property="article:published_time"]',
      'meta[name="article:published_time"]',
      'meta[itemprop="datePublished"]',
      'meta[name="date"]',
      'meta[name="pubdate"]',
    ) ||
      clean(doc.querySelector("time[datetime]")?.getAttribute("datetime")) ||
      jsonLdDate(doc),
  );
  const excerpt = meta(
    doc,
    'meta[property="og:description"]',
    'meta[name="description"]',
    'meta[name="twitter:description"]',
  );
  const imageUrl = absoluteHttp(
    meta(doc, 'meta[property="og:image"]', 'meta[name="twitter:image"]', 'meta[name="twitter:image:src"]'),
    pageUrl,
  );
  const paragraphs = articleParagraphs(doc);
  if (!title && paragraphs.length === 0) return null;
  return {
    title,
    site,
    ...(publishedAt ? { publishedAt } : {}),
    excerpt,
    paragraphs,
    ...(imageUrl ? { imageUrl } : {}),
  };
}
