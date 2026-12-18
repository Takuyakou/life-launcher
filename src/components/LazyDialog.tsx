import { Suspense, useLayoutEffect, useRef } from "react";
import { ExitPresence, type ExitPresenceRender } from "./ExitPresence";

type LazyDialogProps = {
  children: ExitPresenceRender;
  // Import handles Escape inside its own dialog instead of the shared dismiss path.
  onPendingEscape?: () => void;
};

function PendingDialog({ onPendingEscape }: Pick<LazyDialogProps, "onPendingEscape">) {
  const backdrop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const guard = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const stack = document.querySelectorAll('.modalBackdrop:not([data-exiting="true"])');
      if (stack.item(stack.length - 1) !== backdrop.current) return;
      if (event.key === "Escape" && !onPendingEscape) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") onPendingEscape?.();
    };
    window.addEventListener("keydown", guard, true);
    return () => window.removeEventListener("keydown", guard, true);
  }, [onPendingEscape]);

  // Keep focus on the opener and block clicks/drops without flashing a second scrim.
  return (
    <div
      ref={backdrop}
      className="modalBackdrop"
      data-dialog-pending=""
      role="status"
      aria-label="読み込み中"
      style={{ background: "transparent", animation: "none" }}
      onMouseDown={(event) => event.preventDefault()}
    />
  );
}

export function LazyDialog({ children, onPendingEscape }: LazyDialogProps) {
  // Register the close animation only once the dialog has actually opened.
  return (
    <Suspense fallback={<PendingDialog onPendingEscape={onPendingEscape} />}>
      <ExitPresence>{children}</ExitPresence>
    </Suspense>
  );
}
