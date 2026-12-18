import { useDragInterruption } from "../../hooks/useDragInterruption";
import type { PointerEvent } from "react";
import { useCallback } from "react";
import { DICTIONARY_TILE_DRAG_THRESHOLD_PX } from "./dictionaryTilePointer";
import {
  DictionaryPagePointerDrag,
  dictionaryPageDropTargetFromPoint,
} from "./dictionaryWindowShared";

import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";
import { capturePointer, releasePointer } from "../../app/pointerCapture";

type UseDictionaryPageTabDragInput = {
  pagePointerDragRef: DictionaryWindowLifecycle["pagePointerDragRef"];
  pageClickSuppressionRef: DictionaryWindowLifecycle["pageClickSuppressionRef"];
  setPagePointerDrag: DictionaryWindowLifecycle["setPagePointerDrag"];
  focusProtectionRef: DictionaryWindowLifecycle["focusProtectionRef"];
  focusProtectionTimerRef: DictionaryWindowLifecycle["focusProtectionTimerRef"];
  protectFocusForClick: DictionaryWindowLifecycle["protectFocusForClick"];
  parity: DictionaryItemActionsController;
};

/** Dragging a page tab with the pointer to reorder the pages. */
export function useDictionaryPageTabDrag({
  pagePointerDragRef,
  pageClickSuppressionRef,
  setPagePointerDrag,
  focusProtectionRef,
  focusProtectionTimerRef,
  protectFocusForClick,
  parity,
}: UseDictionaryPageTabDragInput) {
  const setPageDragState = useCallback(
    (next: DictionaryPagePointerDrag | null) => {
      pagePointerDragRef.current = next;
      setPagePointerDrag(next);
    },
    [pagePointerDragRef, setPagePointerDrag],
  );

  const pressPageTab = useCallback(
    (event: PointerEvent<HTMLButtonElement>, pageId: string) => {
      if (event.button !== 0 || !event.isPrimary || pagePointerDragRef.current) return;
      if (!capturePointer(event.currentTarget, event.pointerId)) return;
      if (focusProtectionTimerRef.current !== null) {
        window.clearTimeout(focusProtectionTimerRef.current);
        focusProtectionTimerRef.current = null;
      }
      focusProtectionRef.current = true;
      setPageDragState({
        pageId,
        captureTarget: event.currentTarget,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
        targetId: null,
        after: false,
      });
    },
    [focusProtectionRef, focusProtectionTimerRef, pagePointerDragRef, setPageDragState],
  );

  const movePageTab = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const current = pagePointerDragRef.current;
      if (!current || current.pointerId !== event.pointerId) return;
      const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      if (!current.dragging && distance < DICTIONARY_TILE_DRAG_THRESHOLD_PX) return;
      event.preventDefault();
      const target = dictionaryPageDropTargetFromPoint(
        event.clientX,
        event.clientY,
        current.pageId,
      );
      setPageDragState({
        ...current,
        dragging: true,
        targetId: target?.targetId !== current.pageId ? (target?.targetId ?? null) : null,
        after: target?.after ?? false,
      });
    },
    [pagePointerDragRef, setPageDragState],
  );

  const releasePageTab = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const current = pagePointerDragRef.current;
      if (!current || current.pointerId !== event.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        releasePointer(event.currentTarget, event.pointerId);
      }
      setPageDragState(null);
      if (!current.dragging) {
        focusProtectionRef.current = false;
        return;
      }
      protectFocusForClick();
      event.preventDefault();
      pageClickSuppressionRef.current = current.pageId;
      window.requestAnimationFrame(() => {
        pageClickSuppressionRef.current = null;
      });
      if (current.targetId) {
        void parity.movePageTo(current.pageId, current.targetId, current.after);
      }
    },
    [
      focusProtectionRef,
      pageClickSuppressionRef,
      pagePointerDragRef,
      parity,
      protectFocusForClick,
      setPageDragState,
    ],
  );

  const cancelPageTab = useCallback(
    (pointerId: number) => {
      const current = pagePointerDragRef.current;
      if (!current || current.pointerId !== pointerId) return;
      protectFocusForClick();
      setPageDragState(null);
    },
    [pagePointerDragRef, protectFocusForClick, setPageDragState],
  );

  useDragInterruption(pagePointerDragRef, cancelPageTab);

  return {
    pressPageTab,
    movePageTab,
    releasePageTab,
    cancelPageTab,
  };
}
