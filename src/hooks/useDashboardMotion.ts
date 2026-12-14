import { useLayoutEffect, useRef, type RefObject } from "react";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const timing = (duration: number) => ({ duration, easing: "cubic-bezier(.2,.75,.25,1)" });
type Row = {
  node: HTMLElement;
  rect: DOMRect;
  opacity: number;
  clipPath: string;
  group?: HTMLElement;
};
const full = "inset(0% 0%)";
const closed = "inset(50% 0%)";

// Include group headings so filtering the last wish in a group closes the whole gap.
// A second toggle reads the current position of each moving row before cleanup.
function measure(area: HTMLElement) {
  const rows = new Map<string, Row>();
  for (const node of area.querySelectorAll<HTMLElement>(".sourceListRow,.wishlistGroupHeader,[data-leaving]")) {
    if (node.parentElement?.closest("[data-leaving]")) continue;
    const rect = node.getBoundingClientRect();
    if (!rect.height) continue;
    const group = node.closest<HTMLElement>("[data-wishlist-group]") ?? undefined;
    const id =
      node.dataset.leaving ??
      (node.matches(".wishlistGroupHeader")
        ? "group:" + group?.dataset.wishlistGroup
        : node.dataset.projectId
          ? "project:" + node.dataset.projectId
          : "wish:" + (node.dataset.inboxId ?? node.dataset.inboxIndex));
    const style = getComputedStyle(node);
    const clipPath = style.clipPath === "none" ? full : style.clipPath;
    rows.set(id, { node, rect, opacity: Number(style.opacity), clipPath, group });
  }
  return rows;
}

// Keep the original grid, icons and text. The visual copy has no row identifiers,
// keyboard stops or hit targets, even during the first frame.
function leavingRow(id: string, row: Row, viewport: DOMRect, scrollTop: number) {
  const { node, rect, group } = row;
  const ghost = document.createElement("div");
  ghost.dataset.leaving = id;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.top = rect.top - viewport.top + scrollTop + "px";
  ghost.style.left = rect.left - viewport.left + "px";
  ghost.style.width = rect.width + "px";
  ghost.style.height = rect.height + "px";
  if (group) {
    ghost.className = group.className;
    if (group.dataset.projectColor) ghost.dataset.projectColor = group.dataset.projectColor;
  }
  const copy = node.cloneNode(true) as HTMLElement;
  for (const child of [copy, ...copy.querySelectorAll("*")]) {
    for (const attr of child.getAttributeNames()) {
      if (attr === "id" || attr === "tabindex" || (attr.startsWith("data-") && attr !== "data-project-color"))
        child.removeAttribute(attr);
    }
  }
  ghost.append(copy);
  return ghost;
}

export function useDashboardMotion(
  root: RefObject<HTMLDivElement>,
  areaRef: RefObject<HTMLDivElement>,
  hideToday: boolean,
  compact: boolean,
  open: boolean,
  inbox: boolean,
) {
  const snapshot = useRef<Map<string, Row>>();
  const capture = () => {
    if (areaRef.current && !reduced()) snapshot.current = measure(areaRef.current);
  };
  useLayoutEffect(() => {
    const before = snapshot.current;
    snapshot.current = undefined;
    const area = areaRef.current;
    if (!area || !before || reduced()) return;
    const after = measure(area);
    const viewport = area.getBoundingClientRect();
    const scrollTop = area.scrollTop;
    const options = { duration: hideToday ? 240 : 285, easing: "cubic-bezier(.35,0,.25,1)" };
    const animations: Animation[] = [];
    const leaving: HTMLElement[] = [];

    // Consecutive rows fold into the same gap. Keep their text centred inside
    // the shrinking clip and move the following rows on the same curve.
    let gapTop: number | undefined;
    for (const [id, row] of before) {
      const { rect, opacity, clipPath } = row;
      const next = after.get(id);
      if (next) {
        gapTop = next.rect.bottom;
        continue;
      }
      gapTop ??= rect.top;
      const endY = gapTop - rect.top - rect.height / 2;
      if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
      const ghost = leavingRow(id, row, viewport, scrollTop);
      area.append(ghost);
      leaving.push(ghost);
      const animation = ghost.animate(
        [
          { translate: "0 0", clipPath, opacity },
          { translate: "0 " + endY + "px", clipPath: closed, opacity: 0 },
        ],
        { ...options, fill: "forwards" },
      );
      animation.onfinish = () => ghost.remove();
      animations.push(animation);
    }

    let startTop: number | undefined;
    for (const [id, { node, rect }] of after) {
      const old = before.get(id);
      if (old) startTop = old.rect.bottom;
      startTop ??= rect.top;
      const y = old ? old.rect.top - rect.top : startTop - rect.top - rect.height / 2;
      if (!y && old?.opacity === 1 && old.clipPath === full) continue;
      animations.push(
        node.animate(
          [
            { translate: "0 " + y + "px", opacity: old?.opacity ?? 0, clipPath: old?.clipPath ?? closed },
            { translate: "0 0", opacity: 1, clipPath: full },
          ],
          options,
        ),
      );
    }
    const notice = area.querySelector(".showHidden");
    if (notice && leaving.length) {
      animations.push(notice.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: 165, duration: 130, fill: "backwards",
      }));
    }
    return () => {
      for (const animation of animations) animation.cancel();
      for (const node of leaving) node.remove();
    };
  }, [areaRef, hideToday, open, inbox]);

  const previousTab = useRef(inbox);
  useLayoutEffect(() => {
    const changed = previousTab.current !== inbox;
    previousTab.current = inbox;
    const area = areaRef.current;
    if (!open || !changed || !area || reduced()) return;
    // Only the live panel participates. Never clone focusable rows or delay keyboard navigation.
    const motion = area.animate([{ opacity: 0.12 }, { opacity: 1 }], timing(240));
    return () => motion.cancel();
  }, [areaRef, inbox, open]);

  const previousHeight = useRef(0);
  const previousCompact = useRef(compact);
  useLayoutEffect(() => {
    const upper = root.current?.querySelector<HTMLElement>(".dashboardUpper");
    if (!upper) return;
    const from = previousHeight.current;
    const to = upper.offsetHeight;
    const changed = previousCompact.current !== compact;
    previousCompact.current = compact;
    previousHeight.current = to;
    const observer = new ResizeObserver(() => {
      previousHeight.current = upper.getBoundingClientRect().height;
    });
    observer.observe(upper);
    if (!changed || !from || from === to || reduced()) return () => observer.disconnect();
    const motion = upper.animate(
      [
        { height: from + "px", overflow: "clip" },
        { height: to + "px", overflow: "clip" },
      ],
      timing(compact ? 195 : 235),
    );
    return () => {
      previousHeight.current = upper.getBoundingClientRect().height;
      observer.disconnect();
      motion.cancel();
    };
  }, [compact, root]);

  return capture;
}
