import { useLayoutEffect, useRef, type RefObject } from "react";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const timing = (duration: number) => ({ duration, easing: "cubic-bezier(.2,.75,.25,1)" });
type Row = { node: HTMLElement; rect: DOMRect; opacity: number };

// Capture on the switch's click, before React removes filtered rows. In-flight
// positions are read before cancelling so a second click reverses smoothly.
function measure(area: HTMLElement) {
  const rows = new Map<string, Row>();
  for (const node of area.querySelectorAll<HTMLElement>(".sourceListRow,[data-leaving]")) {
    const rect = node.getBoundingClientRect();
    if (!rect.height) continue;
    const id =
      node.dataset.leaving ??
      (node.dataset.projectId
        ? "project:" + node.dataset.projectId
        : "wish:" + (node.dataset.inboxId ?? node.dataset.inboxIndex));
    rows.set(id, { node, rect, opacity: Number(getComputedStyle(node).opacity) });
  }
  return rows;
}

export function useDashboardMotion(
  root: RefObject<HTMLDivElement>,
  areaRef: RefObject<HTMLDivElement>,
  hideToday: boolean,
  compact: boolean,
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
    const options = timing(hideToday ? 240 : 285);
    const animations: Animation[] = [];
    const leaving: HTMLElement[] = [];
    for (const [id, { node, rect }] of after) {
      const old = before.get(id);
      before.delete(id);
      const y = old ? old.rect.top - rect.top : -rect.height / 2;
      if (!y && old?.opacity === 1) continue;
      animations.push(
        node.animate(
          [
            {
              translate: "0 " + y + "px",
              opacity: old?.opacity ?? 0,
              clipPath: old ? "inset(0)" : "inset(50% 0)",
            },
            { translate: "0 0", opacity: 1, clipPath: "inset(0)" },
          ],
          options,
        ),
      );
    }
    // Only visual remnants live here. They have no row identity, controls,
    // keyboard stops, accessibility or hit targets, even on the first frame.
    for (const [id, { node, rect, opacity }] of before) {
      if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
      const ghost = document.createElement("div");
      ghost.dataset.leaving = id;
      ghost.inert = true;
      ghost.setAttribute("aria-hidden", "true");
      ghost.style.top = rect.top - viewport.top + scrollTop + "px";
      ghost.style.left = rect.left - viewport.left + "px";
      ghost.style.width = rect.width + "px";
      const copy = node.cloneNode(true) as HTMLElement;
      for (const control of copy.querySelectorAll("button,input,[role=button]")) control.remove();
      for (const child of [copy, ...copy.querySelectorAll("*")]) {
        for (const attr of Array.from(child.attributes)) {
          if (attr.name === "id" || attr.name.startsWith("data-")) child.removeAttribute(attr.name);
        }
      }
      copy.classList.remove("sourceListRow", "nextStepCard", "inboxRow");
      ghost.append(copy);
      area.append(ghost);
      leaving.push(ghost);
      const animation = ghost.animate(
        [
          { height: rect.height + "px", opacity },
          { height: "0px", opacity: 0 },
        ],
        options,
      );
      animation.onfinish = () => ghost.remove();
      animations.push(animation);
    }
    return () => {
      for (const animation of animations) animation.cancel();
      for (const node of leaving) node.remove();
    };
  }, [areaRef, hideToday]);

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
