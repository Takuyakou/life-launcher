import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
} from "react";
import type { Toast } from "../app/dashboardTypes";
import { UiIcon } from "./UiIcon";

type ToastStackProps = {
  toasts: Toast[];
  instruction?: boolean;
  preferTop?: boolean;
  onPause: (id: number, reason: "pointer" | "focus" | "document", paused: boolean) => void;
  onDismiss: (id: number) => void;
  onAction: (id: number) => void;
};

type ToastPlacement = "top" | "bottom";

/**
 * V165 PR 4b.1: a dialog that is open now (one playing its close motion, under ExitPresence's
 * `data-exiting`, no longer counts).
 */
function dialogIsOpen() {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
    (element) => !element.closest('[data-exiting="true"]'),
  );
}

/**
 * Renders visible notifications with pause-on-hover/focus and Undo action support.
 *
 * V165 PR 4b.1: each notification keeps the place where it first appeared. While a dialog or the first-run
 * guide is open it appears at the top centre (bottom right, it covered the dialog's Save / Cancel in a small
 * window; owner decision 2026-11-10); otherwise at the bottom right. The place is chosen after the
 * commit that shows it, so a save that closes its dialog in the same moment shows it at the bottom
 * right, and opening or closing a dialog later never moves it (it used to jump from the top centre
 * to the bottom right when the dialog closed).
 */
export function ToastStack({
  toasts,
  instruction,
  preferTop,
  onPause,
  onDismiss,
  onAction,
}: ToastStackProps) {
  const [placements, setPlacements] = useState<Record<number, ToastPlacement>>({});
  const visible = toasts.filter((toast) => !toast.queued);

  useLayoutEffect(() => {
    const ids = new Set(toasts.map((toast) => toast.id));
    const unplaced = toasts.filter((toast) => !toast.queued && !(toast.id in placements));
    const stale = Object.keys(placements).some((id) => !ids.has(Number(id)));
    if (unplaced.length === 0 && !stale) return;
    const placement: ToastPlacement =
      preferTop || (!instruction && dialogIsOpen()) ? "top" : "bottom";
    setPlacements((current) => {
      const next: Record<number, ToastPlacement> = {};
      for (const toast of toasts) {
        const known = current[toast.id];
        if (known) next[toast.id] = known;
        else if (!toast.queued) next[toast.id] = placement;
      }
      return next;
    });
  }, [placements, instruction, preferTop, toasts]);

  if (visible.length === 0) return null;

  // A new notification is placed in the layout effect above, before the screen is painted, and is
  // added to its stack only then (once, in the right place).
  const top = visible.filter((toast) => placements[toast.id] === "top");
  const bottom = visible.filter((toast) => placements[toast.id] === "bottom");

  return (
    <>
      {top.length > 0 && (
        <div
          aria-live="polite"
          aria-relevant="additions text"
          className="toastStack toastStack--top"
        >
          {top.map(renderToast)}
        </div>
      )}
      {bottom.length > 0 && (
        <div aria-live="polite" aria-relevant="additions text" className="toastStack">
          {bottom.map(renderToast)}
        </div>
      )}
    </>
  );

  function renderToast(toast: Toast) {
    return (
      <div
        className={`toast toast--${toast.tone}${toast.leaving ? " toast--leaving" : ""}${toast.paused ? " toast--paused" : ""}`}
        data-toast-id={toast.id}
        data-running={toast.sticky || undefined}
        key={toast.id}
        onBlurCapture={(event: ReactFocusEvent<HTMLDivElement>) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            onPause(toast.id, "focus", false);
          }
        }}
        onFocusCapture={() => onPause(toast.id, "focus", true)}
        onPointerEnter={() => onPause(toast.id, "pointer", true)}
        onPointerLeave={() => onPause(toast.id, "pointer", false)}
        role="status"
        style={{ "--toast-duration": `${toast.durationMs}ms` } as CSSProperties}
      >
        <span aria-hidden="true" className="toastAccent" />
        <span aria-hidden="true" className="toastIconBadge">
          <UiIcon
            name={
              instruction
                ? toast.sticky
                  ? "refresh"
                  : toast.tone === "error"
                    ? "alert"
                    : toast.tone === "ok"
                      ? "check"
                      : toast.onAction
                        ? "back"
                        : "help"
                : toast.tone === "ok"
                  ? "play"
                  : toast.tone === "error" || toast.tone === "danger"
                    ? "close"
                    : "clock"
            }
            size={16}
          />
        </span>
        <div className="toastCopy">
          <strong>{toast.message}</strong>
          {toast.detail && <span>{toast.detail}</span>}
        </div>
        {toast.onAction && (
          <button
            className="toastAction"
            disabled={toast.actionPending}
            onClick={() => onAction(toast.id)}
            type="button"
          >
            {!instruction && <UiIcon name="back" size={16} />}
            {toast.actionPending ? "処理中…" : (toast.actionLabel ?? "元に戻す")}
          </button>
        )}
        <button
          aria-label="通知を閉じる"
          className="toastClose"
          onClick={() => onDismiss(toast.id)}
          type="button"
        >
          <UiIcon name="close" size={16} />
        </button>
        {/* v1.8.0 T1: a running step has no time line; a replaced toast starts its line again. */}
        <span
          aria-hidden="true"
          className="toastLifetime"
          hidden={toast.tone === "error" || Boolean(toast.sticky)}
          key={`lifetime-${toast.revision ?? 0}`}
        />
      </div>
    );
  }
}
