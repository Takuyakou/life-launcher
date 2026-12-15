import { useLayoutEffect, useState, type RefObject } from "react";
import { UiIcon } from "../UiIcon";

function supportsHighlights(): boolean {
  return typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";
}

const HIGHLIGHT_LIMIT = 500;
type HitGroup = { node: Node; offsets: number[]; start: number; length: number };
function hitRange(group: HitGroup, offset: number) {
  const range = new Range();
  range.setStart(group.node, offset);
  range.setEnd(group.node, offset + group.length);
  return range;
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
  const [matches, setMatches] = useState<{ groups: HitGroup[]; length: number }>({
    groups: [],
    length: 0,
  });
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => {
    const body = content.current;
    setIndex(0);
    setMatches({ groups: [], length: 0 });
    if (!query || !body) return;
    const search = () => {
      const nodes = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      const groups: HitGroup[] = [];
      const highlights = supportsHighlights() ? new Highlight() : null;
      let length = 0;
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        const group: HitGroup = { node, offsets: [], start: length, length: query.length };
        const text = node.textContent ?? "";
        let hit: RegExpExecArray | null;
        while ((hit = pattern.exec(text))) {
          group.offsets.push(hit.index);
          if (length++ < HIGHLIGHT_LIMIT) highlights?.add(hitRange(group, hit.index));
        }
        if (group.offsets.length) groups.push(group);
      }
      if (highlights) CSS.highlights.set("guide-results", highlights);
      setMatches({ groups, length });
    };
    const timer =
      (body.textContent?.length ?? 0) > 8192 ? window.setTimeout(search, 100) : undefined;
    if (timer === undefined) search();
    return () => {
      window.clearTimeout(timer);
      if (supportsHighlights()) CSS.highlights.delete("guide-results");
    };
  }, [content, query, revision]);
  useLayoutEffect(() => {
    const group = matches.groups.find(
      (item) => index >= item.start && index < item.start + item.offsets.length,
    );
    const body = content.current;
    if (!group || !body || !body.contains(group.node)) return;
    const current = hitRange(group, group.offsets[index - group.start]!);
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
