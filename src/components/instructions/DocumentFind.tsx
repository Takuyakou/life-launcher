import { useLayoutEffect, useState, type RefObject } from "react";
import { UiIcon } from "../UiIcon";

function supportsHighlights(): boolean {
  return (
    typeof CSS !== "undefined" &&
    "highlights" in CSS &&
    typeof Highlight !== "undefined"
  );
}

export function DocumentFind({
  content,
  revision,
  close,
}: {
  content: RefObject<HTMLDivElement | null>;
  revision?: string;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => {
    const found: Range[] = [];
    const body = content.current;
    if (query && body) {
      const nodes = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        for (const hit of (node.textContent ?? "").matchAll(pattern)) {
          const range = new Range();
          range.setStart(node, hit.index);
          range.setEnd(node, hit.index + hit[0].length);
          found.push(range);
        }
      }
      if (supportsHighlights()) {
        const highlight = new Highlight();
        found.forEach((range) => highlight.add(range));
        CSS.highlights.set("guide-results", highlight);
      }
    }
    setMatches(found);
    setIndex(0);
    return () => {
      if (supportsHighlights()) CSS.highlights.delete("guide-results");
    };
  }, [content, query, revision]);
  useLayoutEffect(() => {
    const current = matches[index];
    const body = content.current;
    if (!current || !body) return;
    if (supportsHighlights()) CSS.highlights.set("guide-hit", new Highlight(current));
    body.scrollTop +=
      current.getBoundingClientRect().top -
      body.getBoundingClientRect().top -
      body.clientHeight / 3;
    return () => {
      if (supportsHighlights()) CSS.highlights.delete("guide-hit");
    };
  }, [content, index, matches]);
  const move = (delta: number) => {
    if (matches.length) setIndex((i) => (i + delta + matches.length) % matches.length);
  };
  return (
    <div
      className="guideFind"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <input
        autoComplete="off"
        autoFocus
        type="search"
        aria-label="本文を検索"
        placeholder="本文を検索"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing)
            move(event.shiftKey ? -1 : 1);
        }}
      />
      <small aria-live="polite">
        {matches.length ? index + 1 : 0} / {matches.length}
      </small>
      <button
        type="button"
        aria-label="前の一致"
        disabled={!matches.length}
        onClick={() => move(-1)}
      >
        <UiIcon name="chevronLeft" size={16} />
      </button>
      <button
        type="button"
        aria-label="次の一致"
        disabled={!matches.length}
        onClick={() => move(1)}
      >
        <UiIcon name="chevronRight" size={16} />
      </button>
      <button type="button" aria-label="本文検索を閉じる" onClick={close}>
        <UiIcon name="close" size={16} />
      </button>
    </div>
  );
}
