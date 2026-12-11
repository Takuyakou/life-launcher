import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { ClipItem } from "../../types";
import { tip } from "../../tooltip/tooltip";
import { clipRailLabel, clipScrollHost, clipToolbarHeight } from "./clipUtils";

// v1.8.0 G1: the rail at the right edge of a long clip collection (利用者 2026-12-11: like the
// marks of an editor's chat). One short line per card in the list, at the card's place in the
// whole list; the cards on the screen are lit. Pointing at a line shows whose post it is and how it
// begins; pressing it goes to that card.

const MIN_CARDS = 4;
const RAIL_GAP = 8;
// Left of the scroll bar, so both can be used.

type Mark = { id: string; top: number; seen: boolean };
type Geometry = { top: number; height: number; right: number; marks: Mark[] };

export function ClipRail({
  items,
  listRef,
  onJump,
}: {
  items: ClipItem[];
  listRef: RefObject<HTMLDivElement | null>;
  onJump: (id: string) => void;
}) {
  const [geometry, setGeometry] = useState<Geometry | null>(null);

  const measure = useCallback(() => {
    const list = listRef.current;
    const host = clipScrollHost(list);
    if (!list || !host || items.length < MIN_CARDS || host.scrollHeight <= host.clientHeight + 4) {
      setGeometry(null);
      return;
    }
    const hostRect = host.getBoundingClientRect();
    const toolbar = clipToolbarHeight(list);
    const top = hostRect.top + toolbar + RAIL_GAP;
    const height = Math.max(0, hostRect.height - toolbar - RAIL_GAP * 2);
    const listRect = list.getBoundingClientRect();
    const listHeight = Math.max(1, list.scrollHeight);
    const viewTop = hostRect.top + toolbar;
    const viewBottom = hostRect.bottom;
    const marks: Mark[] = [];
    for (const item of items) {
      const card = list.querySelector<HTMLElement>(
        `[data-clip-id="${CSS.escape(item.id)}"][data-clip-depth="0"]`,
      );
      if (!card) continue;
      const rect = card.getBoundingClientRect();
      marks.push({
        id: item.id,
        top: ((rect.top - listRect.top) / listHeight) * height,
        seen: rect.bottom > viewTop && rect.top < viewBottom,
      });
    }
    setGeometry({ top, height, right: window.innerWidth - hostRect.right + (host.offsetWidth - host.clientWidth) + 4, marks });
  }, [items, listRef]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const list = listRef.current;
    const host = clipScrollHost(list);
    if (!list || !host) return;
    let frame = 0;
    const later = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    host.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later);
    observer?.observe(list);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      host.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      observer?.disconnect();
    };
  }, [listRef, measure]);

  if (!geometry) return null;
  const labels = new Map(items.map((item) => [item.id, clipRailLabel(item)]));
  // On the page itself, so no moving or clipping parent shifts it: it stands at the window's edge.
  return createPortal(
    <nav
      aria-label="クリップの位置"
      className="clipRail"
      style={{ top: geometry.top, height: geometry.height, right: geometry.right }}
    >
      {geometry.marks.map((mark) => (
        <button
          aria-label={`${labels.get(mark.id) ?? ""} へ移動`}
          className={mark.seen ? "clipRailMark clipRailMark--seen" : "clipRailMark"}
          key={mark.id}
          onClick={() => onJump(mark.id)}
          style={{ top: mark.top }}
          type="button"
          {...tip(labels.get(mark.id) ?? "")}
        />
      ))}
    </nav>,
    document.body,
  );
}
