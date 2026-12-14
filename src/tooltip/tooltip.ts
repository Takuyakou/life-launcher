// v1.6.5 PR 3.6: the app's own tooltip. It replaces the Windows tooltip that `title` showed.
//
// An element asks for a tooltip with data attributes, written through tip():
//   data-tooltip              the text
//   data-tooltip-key          a shortcut, drawn as a key badge after the text (or alone)
//   data-tooltip-overflow     show only while the element's own text is cut off (… or a clamp)
//   data-tooltip-when-hidden  a selector inside the element: show only while that label is not drawn
// One TooltipLayer per window (src/main.tsx) watches the pointer and the keyboard and draws it.
//
// The rule for what gets a tooltip (docs/spec/current-spec.md): only what the screen does not
// already say. An icon-only button says what it does; a button whose words are on screen gets
// nothing, or only its shortcut; cut-off text gets its whole text; a disabled control gets the
// reason it cannot be used.

export const TOOLTIP_SHOW_DELAY_MS = 500;
/** After one tooltip hides, the next one within this time shows at once (moving along a toolbar). */
export const TOOLTIP_SKIP_DELAY_MS = 300;
/** A focus that follows one of these keys within this time is a keyboard move, so it shows. */
export const TOOLTIP_KEYBOARD_FOCUS_WINDOW_MS = 600;
export const TOOLTIP_GAP_PX = 7;
export const TOOLTIP_VIEWPORT_MARGIN_PX = 8;
export const TOOLTIP_ID = "app-tooltip";

export const TOOLTIP_TARGET_SELECTOR = "[data-tooltip], [data-tooltip-key]";

export type TooltipOptions = {
  /** Always use the standard delay, even when another hint was just visible. */
  alwaysDelay?: boolean;
  /** A shortcut such as "F2" or "Ctrl+F", drawn as a key badge. */
  key?: string | null;
  /** Show only while the element's own text is cut off. */
  overflow?: boolean;
  /** Show only while the element's child matching this selector is not drawn. */
  whenHidden?: string;
};

export type TooltipAttributes = {
  "data-tooltip"?: string;
  "data-tooltip-always-delay"?: "";
  "data-tooltip-key"?: string;
  "data-tooltip-overflow"?: "";
  "data-tooltip-when-hidden"?: string;
};

/** The attributes to spread on an element: `<button {...tip("閉じる")}>`. No text and no key: none. */
export function tip(
  text: string | null | undefined,
  options: TooltipOptions = {},
): TooltipAttributes {
  const value = text?.trim() ?? "";
  const key = options.key?.trim() ?? "";
  if (!value && !key) return {};
  const attributes: TooltipAttributes = {};
  if (value) attributes["data-tooltip"] = value;
  if (key) attributes["data-tooltip-key"] = key;
  if (options.alwaysDelay) attributes["data-tooltip-always-delay"] = "";
  if (options.overflow) attributes["data-tooltip-overflow"] = "";
  if (options.whenHidden) attributes["data-tooltip-when-hidden"] = options.whenHidden;
  return attributes;
}

export type TooltipRect = { left: number; top: number; right: number; bottom: number };
export type TooltipSize = { width: number; height: number };
export type TooltipPlacement = "below" | "above";

/**
 * Where the tooltip goes: centred below the element; above it when below does not fit; when
 * neither fits, on the side with more room, kept inside the window. Always at least 8px from the
 * window's left and right edges.
 */
export function placeTooltip(
  anchor: TooltipRect,
  size: TooltipSize,
  viewport: TooltipSize,
): { left: number; top: number; placement: TooltipPlacement } {
  const margin = TOOLTIP_VIEWPORT_MARGIN_PX;
  const centre = (anchor.left + anchor.right) / 2;
  const maxLeft = Math.max(margin, viewport.width - margin - size.width);
  const left = Math.min(Math.max(centre - size.width / 2, margin), maxLeft);
  const below = anchor.bottom + TOOLTIP_GAP_PX;
  const above = anchor.top - TOOLTIP_GAP_PX - size.height;
  const maxTop = Math.max(margin, viewport.height - margin - size.height);
  if (below <= maxTop)
    return { left: Math.round(left), top: Math.round(below), placement: "below" };
  if (above >= margin)
    return { left: Math.round(left), top: Math.round(above), placement: "above" };
  const roomBelow = viewport.height - anchor.bottom;
  const roomAbove = anchor.top;
  if (roomBelow >= roomAbove) {
    return { left: Math.round(left), top: Math.round(Math.min(below, maxTop)), placement: "below" };
  }
  return { left: Math.round(left), top: Math.round(Math.max(margin, above)), placement: "above" };
}

function isDrawn(element: Element): boolean {
  if (element.getClientRects().length === 0) return false;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

function isCutOff(element: HTMLElement): boolean {
  return (
    element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1
  );
}

/** What the element's tooltip says right now, or null when it should not show. */
export function readTooltip(element: HTMLElement): { text: string; key: string } | null {
  const text = element.getAttribute("data-tooltip")?.trim() ?? "";
  const key = element.getAttribute("data-tooltip-key")?.trim() ?? "";
  if (!text && !key) return null;
  if (element.hasAttribute("data-tooltip-overflow") && !isCutOff(element)) return null;
  const hiddenSelector = element.getAttribute("data-tooltip-when-hidden");
  if (hiddenSelector) {
    const label = element.querySelector(hiddenSelector);
    if (label && isDrawn(label)) return null;
  }
  return { text, key };
}

/**
 * The element whose tooltip shows for an event target: the nearest one that asks for a tooltip and
 * whose tooltip would show now. A cut-off-only name inside a header that has its own hint gives
 * way to the header while the name is not cut off.
 */
export function findTooltipTarget(node: EventTarget | null): HTMLElement | null {
  let current: Element | null = node instanceof Element ? node : null;
  while (current) {
    const target = current.closest(TOOLTIP_TARGET_SELECTOR);
    if (!(target instanceof HTMLElement)) return null;
    if (readTooltip(target)) return target;
    current = target.parentElement;
  }
  return null;
}
