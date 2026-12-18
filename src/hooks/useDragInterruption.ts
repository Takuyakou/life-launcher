import { useEffect } from "react";
import { releasePointer } from "../app/pointerCapture";

type CapturedDrag = { pointerId: number; captureTarget: Element };

/** Cancel before a parent dialog treats Escape as a request to close. */
export function useDragInterruption(
  dragRef: { current: CapturedDrag | null },
  cancel: (pointerId: number) => void,
) {
  useEffect(() => {
    const interrupt = () => {
      const drag = dragRef.current;
      if (!drag) return;
      cancel(drag.pointerId);
      releasePointer(drag.captureTarget, drag.pointerId);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!dragRef.current || event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      interrupt();
    };
    window.addEventListener("blur", interrupt);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [dragRef, cancel]);
}
