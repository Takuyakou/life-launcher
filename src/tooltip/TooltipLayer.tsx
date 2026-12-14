import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  TOOLTIP_ID,
  TOOLTIP_KEYBOARD_FOCUS_WINDOW_MS,
  TOOLTIP_SHOW_DELAY_MS,
  TOOLTIP_SKIP_DELAY_MS,
  TOOLTIP_TARGET_SELECTOR,
  findTooltipTarget,
  placeTooltip,
  readTooltip,
  type TooltipPlacement,
} from "./tooltip";

// v1.6.5 PR 3.6: one per window, mounted next to <App /> in src/main.tsx.
// How it behaves (docs/spec/current-spec.md, ツールチップ):
// - the pointer rests on an element for 0.5s → it shows; moving straight to the next one shows that
//   one at once (within 0.3s of the last one hiding), without the fade.
// - Tab or an arrow key moves focus onto an element → it shows (the same 0.5s). A focus the app
//   moves by itself (closing a dialog, Esc) does not.
// - it stays while the pointer or the focus stays (no 10 second limit), and hides on leave, blur,
//   any press, any key, scrolling, resizing and the window losing focus. After a press or Esc it
//   stays hidden on that element until the pointer or the focus leaves it.
// - it never takes the pointer, the focus or a key: every event goes on to the app unchanged.

const NAVIGATION_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

type TooltipView = {
  text: string;
  keyLabel: string;
  quick: boolean;
  measured: boolean;
  left: number;
  top: number;
  placement: TooltipPlacement;
};

type ControllerState = {
  target: HTMLElement | null;
  pending: HTMLElement | null;
  suppressed: HTMLElement | null;
  timer: number;
  frame: number;
  lastHiddenAt: number;
  lastNavigationKeyAt: number;
  describedByBefore: string | null;
  /** The last node the pointer moved over, so a pointermove only looks again on a new node. */
  lastPointerNode: EventTarget | null;
};

function addDescribedBy(target: HTMLElement, state: ControllerState) {
  const before = target.getAttribute("aria-describedby");
  state.describedByBefore = before;
  const ids = (before ?? "").split(/\s+/).filter(Boolean);
  if (!ids.includes(TOOLTIP_ID))
    target.setAttribute("aria-describedby", [...ids, TOOLTIP_ID].join(" "));
}

function restoreDescribedBy(target: HTMLElement, state: ControllerState) {
  if (state.describedByBefore === null) target.removeAttribute("aria-describedby");
  else target.setAttribute("aria-describedby", state.describedByBefore);
  state.describedByBefore = null;
}

export function TooltipLayer() {
  const [view, setView] = useState<TooltipView | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<ControllerState>({
    target: null,
    pending: null,
    suppressed: null,
    timer: 0,
    frame: 0,
    lastHiddenAt: Number.NEGATIVE_INFINITY,
    lastNavigationKeyAt: Number.NEGATIVE_INFINITY,
    describedByBefore: null,
    lastPointerNode: null,
  });

  useEffect(() => {
    const state = stateRef.current;

    const cancelPending = () => {
      window.clearTimeout(state.timer);
      state.timer = 0;
      state.pending = null;
    };

    const hide = () => {
      cancelPending();
      state.lastPointerNode = null;
      window.cancelAnimationFrame(state.frame);
      state.frame = 0;
      if (!state.target) return;
      restoreDescribedBy(state.target, state);
      state.target = null;
      state.lastHiddenAt = performance.now();
      setView(null);
    };

    // While it shows: follow the element (layout changes, a text that changes, an element that
    // goes away or stops asking for a tooltip).
    const watch = () => {
      const target = state.target;
      if (!target) return;
      const content = target.isConnected ? readTooltip(target) : null;
      if (!content) {
        hide();
        return;
      }
      setView((current) =>
        current && (current.text !== content.text || current.keyLabel !== content.key)
          ? { ...current, text: content.text, keyLabel: content.key, measured: false }
          : current,
      );
      const tooltip = tooltipRef.current;
      if (tooltip) {
        const next = placeTooltip(
          target.getBoundingClientRect(),
          { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
          { width: document.documentElement.clientWidth, height: window.innerHeight },
        );
        setView((current) =>
          current &&
          current.measured &&
          (current.left !== next.left ||
            current.top !== next.top ||
            current.placement !== next.placement)
            ? { ...current, ...next }
            : current,
        );
      }
      state.frame = window.requestAnimationFrame(watch);
    };

    const show = (target: HTMLElement, quick: boolean) => {
      state.timer = 0;
      state.pending = null;
      if (!target.isConnected) return;
      const content = readTooltip(target);
      if (!content) return;
      if (state.target && state.target !== target) restoreDescribedBy(state.target, state);
      state.target = target;
      addDescribedBy(target, state);
      setView({
        text: content.text,
        keyLabel: content.key,
        quick,
        measured: false,
        left: 0,
        top: 0,
        placement: "below",
      });
      window.cancelAnimationFrame(state.frame);
      state.frame = window.requestAnimationFrame(watch);
    };

    const schedule = (target: HTMLElement) => {
      if (target === state.target || target === state.pending || target === state.suppressed)
        return;
      const quick =
        !target.hasAttribute("data-tooltip-always-delay") &&
        (state.target !== null || performance.now() - state.lastHiddenAt < TOOLTIP_SKIP_DELAY_MS);
      if (state.target) hide();
      cancelPending();
      if (quick) {
        show(target, true);
        return;
      }
      state.pending = target;
      state.timer = window.setTimeout(() => show(target, false), TOOLTIP_SHOW_DELAY_MS);
    };

    // pointerover starts it. pointermove covers what pointerover misses: content that scrolled
    // under a still pointer (the scroll hid the tooltip) is picked up on the next move.
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      state.lastPointerNode = event.target;
      const target = findTooltipTarget(event.target);
      if (target) schedule(target);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.target === state.lastPointerNode) return;
      state.lastPointerNode = event.target;
      const target = findTooltipTarget(event.target);
      if (target) schedule(target);
    };

    const onPointerOut = (event: PointerEvent) => {
      const to = event.relatedTarget;
      const stillInside = (element: HTMLElement | null) =>
        Boolean(element && to instanceof Node && element.contains(to));
      if (state.suppressed && !stillInside(state.suppressed)) state.suppressed = null;
      const current = state.target ?? state.pending;
      if (current && !stillInside(current)) hide();
    };

    const onPointerDown = (event: PointerEvent) => {
      const pressed = state.target ?? state.pending ?? findTooltipTarget(event.target);
      hide();
      state.suppressed = pressed;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (NAVIGATION_KEYS.has(event.key)) state.lastNavigationKeyAt = performance.now();
      if (MODIFIER_KEYS.has(event.key)) return;
      if (event.key === "Escape") {
        state.suppressed =
          state.target ?? state.pending ?? findTooltipTarget(document.activeElement);
      }
      hide();
    };

    const onFocusIn = (event: FocusEvent) => {
      const focused = event.target;
      if (!(focused instanceof HTMLElement)) return;
      // Only the element that owns the tooltip, and only after a keyboard move.
      if (!focused.matches(TOOLTIP_TARGET_SELECTOR) || findTooltipTarget(focused) !== focused)
        return;
      if (performance.now() - state.lastNavigationKeyAt > TOOLTIP_KEYBOARD_FOCUS_WINDOW_MS) return;
      if (!focused.matches(":focus-visible")) return;
      schedule(focused);
    };

    const onFocusOut = (event: FocusEvent) => {
      const left = event.target;
      if (!(left instanceof HTMLElement)) return;
      if (left === state.suppressed) state.suppressed = null;
      if (left === state.target || left === state.pending) hide();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") hide();
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("scroll", hide, { capture: true, passive: true });
    document.addEventListener("wheel", hide, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("wheel", hide, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // First draw is hidden at 0,0: measure it, then place it.
  useLayoutEffect(() => {
    const target = stateRef.current.target;
    const tooltip = tooltipRef.current;
    if (!view || view.measured || !target || !tooltip) return;
    const next = placeTooltip(
      target.getBoundingClientRect(),
      { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
      { width: document.documentElement.clientWidth, height: window.innerHeight },
    );
    setView({ ...view, ...next, measured: true });
  }, [view]);

  if (!view) return null;
  const className = [
    "appTooltip",
    view.measured ? "appTooltip--shown" : "",
    view.quick ? "appTooltip--quick" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return createPortal(
    <div
      className={className}
      data-placement={view.placement}
      id={TOOLTIP_ID}
      ref={tooltipRef}
      role="tooltip"
      style={{ left: view.left, top: view.top }}
    >
      {view.text ? <span className="appTooltipText">{view.text}</span> : null}
      {view.keyLabel ? <kbd className="appTooltipKey">{view.keyLabel}</kbd> : null}
    </div>,
    document.body,
  );
}
