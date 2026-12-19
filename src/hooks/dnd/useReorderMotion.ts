import { useLayoutEffect, useRef } from "react";
import { clearReorderSlot, reorderRect, trackReorderSlot } from "../../app/dropTargets";

function clearRow(node: HTMLElement) {
  clearReorderSlot(node);
  node.style.removeProperty("--reorder-y");
  delete node.dataset.reordering;
}

// Move the gap and its neighbours without reordering DOM nodes during pointer capture.
// The commit and this preview both use the placement resolved by useLauncherTileReorder.
export function useReorderMotion(
  attribute: "data-project-id" | "data-inbox-index" | "data-today-index" | "data-wishlist-group"
    | "data-sidebar-button-id" | "data-sidebar-group-section" | "data-library-id",
  source: string | number | undefined,
  target: string | number | undefined,
  placement: "before" | "after" | undefined,
) {
  const shifted = useRef<HTMLElement[]>([]);
  function clear() {
    shifted.current.forEach(clearRow);
    shifted.current = [];
  }
  useLayoutEffect(() => clear, []);
  useLayoutEffect(() => {
    if (source === undefined) {
      clear();
      return;
    }
    const selector = attribute === "data-project-id" ? ".nextStepCard" : "";
    const dragged = document.querySelector<HTMLElement>(
      selector + "[" + attribute + '="' + CSS.escape(String(source)) + '"]',
    );
    if (!dragged?.parentElement) {
      clear();
      return;
    }
    const rows = Array.from(dragged.parentElement.children).filter(
      (row): row is HTMLElement => row instanceof HTMLElement && row.hasAttribute(attribute),
    );
    // A refresh can replace or move rows before the pointer is released.
    const currentRows = new Set(rows);
    for (const row of shifted.current) {
      if (!currentRows.has(row)) clearRow(row);
    }
    const parentTop = dragged.parentElement.getBoundingClientRect().top;
    for (const row of rows) trackReorderSlot(row, parentTop);
    const from = rows.indexOf(dragged);
    const hit = target === undefined ? -1 : rows.findIndex(row => row.getAttribute(attribute) === String(target));
    let to = from;
    if (hit >= 0 && hit !== from && placement) {
      to = hit + Number(placement === "after") - Number(hit > from);
    }
    const a = reorderRect(dragged);
    const b = reorderRect(rows[to] ?? dragged);
    const next = rows[from + 1];
    const previous = rows[from - 1];
    const gap = next ? reorderRect(next).top - a.bottom : previous ? a.top - reorderRect(previous).bottom : 0;
    shifted.current = rows;
    rows.forEach((row, i) => {
      const delta = i === from ? (to > from ? b.bottom - a.bottom : b.top - a.top)
        : i > from && i <= to ? -(a.height + gap)
        : i < from && i >= to ? a.height + gap : 0;
      row.dataset.reordering = "";
      row.style.setProperty("--reorder-y", delta + "px");
    });
  }, [attribute, source, target, placement]);
}
