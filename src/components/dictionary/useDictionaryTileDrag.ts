import type { MouseEvent, PointerEvent } from "react";
import { useCallback, useEffect, useLayoutEffect } from "react";
import {
  cancelDictionaryTilePointer,
  IDLE_DICTIONARY_TILE_POINTER_STATE,
  moveDictionaryTilePointer,
  pressDictionaryTile,
  releaseDictionaryTilePointer,
  type DictionaryTilePointerState,
} from "./dictionaryTilePointer";
import { moveIdToSlot, nearestSlotIndex } from "./dictionaryTileReorder";
import { OVERLAY_ALL_PAGE_KEY, overlayPageIdFromKey } from "../../overlayPages";
import type { LauncherButton } from "../../types";
import {
  DictionaryTileDragPreview,
  DICTIONARY_PAGE_HOVER_SWITCH_DELAY_MS,
} from "./dictionaryWindowShared";

import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";
import type { DictionaryFocusMoves } from "./useDictionaryKeyboardNav";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";
import { capturePointer, releasePointer } from "../../app/pointerCapture";

type UseDictionaryTileDragInput = {
  config: DictionaryWindowLifecycle["config"];
  searchQuery: DictionaryWindowLifecycle["searchQuery"];
  launchInFlightRef: DictionaryWindowLifecycle["launchInFlightRef"];
  focusProtectionRef: DictionaryWindowLifecycle["focusProtectionRef"];
  focusProtectionTimerRef: DictionaryWindowLifecycle["focusProtectionTimerRef"];
  tilePointerRef: DictionaryWindowLifecycle["tilePointerRef"];
  tilePointerTargetRef: DictionaryWindowLifecycle["tilePointerTargetRef"];
  tileGridRef: DictionaryWindowLifecycle["tileGridRef"];
  tilePointerResetFrameRef: DictionaryWindowLifecycle["tilePointerResetFrameRef"];
  tileItemRefs: DictionaryWindowLifecycle["tileItemRefs"];
  tileRectsBeforeRenderRef: DictionaryWindowLifecycle["tileRectsBeforeRenderRef"];
  dictionaryBodyRef: DictionaryWindowLifecycle["dictionaryBodyRef"];
  autoScrollFrameRef: DictionaryWindowLifecycle["autoScrollFrameRef"];
  pageHoverSwitchTimerRef: DictionaryWindowLifecycle["pageHoverSwitchTimerRef"];
  pageHoverSwitchTargetRef: DictionaryWindowLifecycle["pageHoverSwitchTargetRef"];
  dragPreviewRef: DictionaryWindowLifecycle["dragPreviewRef"];
  dropInFlightRef: DictionaryWindowLifecycle["dropInFlightRef"];
  dragPreview: DictionaryWindowLifecycle["dragPreview"];
  setDragPreview: DictionaryWindowLifecycle["setDragPreview"];
  setTilePointer: DictionaryWindowLifecycle["setTilePointer"];
  rememberTileFocus: DictionaryFocusMoves["rememberTileFocus"];
  effectiveSelectedPageKey: string;
  selectDictionaryPage: (pageKey: string) => void;
  parity: DictionaryItemActionsController;
  selectedButtons: LauncherButton[];
  tileDragActive: boolean;
  runButton: (
    button: LauncherButton | null | undefined,
    options?: { keepOpen?: boolean },
  ) => Promise<void>;
};

/** Dragging a tile with the pointer: reorder it on the page, or move it to another page. */
export function useDictionaryTileDrag({
  config,
  searchQuery,
  launchInFlightRef,
  focusProtectionRef,
  focusProtectionTimerRef,
  tilePointerRef,
  tilePointerTargetRef,
  tileGridRef,
  tilePointerResetFrameRef,
  tileItemRefs,
  tileRectsBeforeRenderRef,
  dictionaryBodyRef,
  autoScrollFrameRef,
  pageHoverSwitchTimerRef,
  pageHoverSwitchTargetRef,
  dragPreviewRef,
  dropInFlightRef,
  dragPreview,
  setDragPreview,
  setTilePointer,
  rememberTileFocus,
  effectiveSelectedPageKey,
  selectDictionaryPage,
  parity,
  selectedButtons,
  tileDragActive,
  runButton,
}: UseDictionaryTileDragInput) {
  const updateTilePointer = useCallback(
    (next: DictionaryTilePointerState) => {
      tilePointerRef.current = next;
      setTilePointer(next);
    },
    [setTilePointer, tilePointerRef],
  );

  const resetTilePointer = useCallback(() => {
    if (tilePointerResetFrameRef.current !== null) {
      window.cancelAnimationFrame(tilePointerResetFrameRef.current);
      tilePointerResetFrameRef.current = null;
    }
    if (autoScrollFrameRef.current !== null) {
      window.cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
    if (pageHoverSwitchTimerRef.current !== null) {
      window.clearTimeout(pageHoverSwitchTimerRef.current);
      pageHoverSwitchTimerRef.current = null;
    }
    pageHoverSwitchTargetRef.current = null;
    focusProtectionRef.current = false;
    tilePointerTargetRef.current = null;
    dragPreviewRef.current = null;
    setDragPreview(null);
    updateTilePointer(IDLE_DICTIONARY_TILE_POINTER_STATE);
  }, [
    autoScrollFrameRef,
    dragPreviewRef,
    focusProtectionRef,
    pageHoverSwitchTargetRef,
    pageHoverSwitchTimerRef,
    setDragPreview,
    tilePointerResetFrameRef,
    tilePointerTargetRef,
    updateTilePointer,
  ]);

  const scheduleTilePointerReset = useCallback(() => {
    if (tilePointerResetFrameRef.current !== null) {
      window.cancelAnimationFrame(tilePointerResetFrameRef.current);
    }
    tilePointerResetFrameRef.current = window.requestAnimationFrame(resetTilePointer);
  }, [resetTilePointer, tilePointerResetFrameRef]);

  const schedulePageHoverSwitch = useCallback(
    (pageKey: string | null) => {
      if (!pageKey || pageKey === effectiveSelectedPageKey) {
        if (pageHoverSwitchTimerRef.current !== null) {
          window.clearTimeout(pageHoverSwitchTimerRef.current);
          pageHoverSwitchTimerRef.current = null;
        }
        pageHoverSwitchTargetRef.current = null;
        return;
      }
      if (pageHoverSwitchTargetRef.current === pageKey) return;
      if (pageHoverSwitchTimerRef.current !== null) {
        window.clearTimeout(pageHoverSwitchTimerRef.current);
      }
      pageHoverSwitchTargetRef.current = pageKey;
      pageHoverSwitchTimerRef.current = window.setTimeout(() => {
        pageHoverSwitchTimerRef.current = null;
        pageHoverSwitchTargetRef.current = null;
        selectDictionaryPage(pageKey);
      }, DICTIONARY_PAGE_HOVER_SWITCH_DELAY_MS);
    },
    [
      effectiveSelectedPageKey,
      pageHoverSwitchTargetRef,
      pageHoverSwitchTimerRef,
      selectDictionaryPage,
    ],
  );

  const setDragPreviewCurrent = useCallback(
    (next: DictionaryTileDragPreview | null) => {
      dragPreviewRef.current = next;
      setDragPreview(next);
    },
    [dragPreviewRef, setDragPreview],
  );

  const pageTargetAtPointer = useCallback((clientX: number, clientY: number) => {
    return (
      document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-overlay-page-key]")
        ?.dataset.overlayPageKey ?? null
    );
  }, []);
  const previewIdsAtPointer = useCallback(
    (current: DictionaryTileDragPreview, clientX: number, clientY: number) => {
      const scrollDelta =
        (dictionaryBodyRef.current?.scrollTop ?? current.initialScrollTop) -
        current.initialScrollTop;
      const slots = current.slots.map((slot) => ({
        ...slot,
        top: slot.top - scrollDelta,
      }));
      return moveIdToSlot(current.ids, current.sourceId, nearestSlotIndex(clientX, clientY, slots));
    },
    [dictionaryBodyRef],
  );

  const updateDragPreviewPosition = useCallback(
    (clientX: number, clientY: number) => {
      const current = dragPreviewRef.current;
      if (!current) return;
      const hoveredPageKey = pageTargetAtPointer(clientX, clientY);
      schedulePageHoverSwitch(hoveredPageKey);
      const pageTargetKey =
        hoveredPageKey ??
        (effectiveSelectedPageKey !== current.sourcePageKey ? effectiveSelectedPageKey : null);
      const nextIds = pageTargetKey ? current.ids : previewIdsAtPointer(current, clientX, clientY);
      if (nextIds !== current.ids) {
        tileRectsBeforeRenderRef.current = new Map(
          current.ids.flatMap((id) => {
            const rect = tileItemRefs.current.get(id)?.getBoundingClientRect();
            return rect ? [[id, rect] as const] : [];
          }),
        );
      }
      setDragPreviewCurrent({
        ...current,
        ids: nextIds,
        pointerX: clientX,
        pointerY: clientY,
        pageTargetKey,
      });
    },
    [
      dragPreviewRef,
      effectiveSelectedPageKey,
      pageTargetAtPointer,
      previewIdsAtPointer,
      schedulePageHoverSwitch,
      setDragPreviewCurrent,
      tileItemRefs,
      tileRectsBeforeRenderRef,
    ],
  );

  useLayoutEffect(() => {
    const previousRects = tileRectsBeforeRenderRef.current;
    tileRectsBeforeRenderRef.current = null;
    if (!previousRects || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [id, previousRect] of previousRects) {
      const node = tileItemRefs.current.get(id);
      if (!node || id === dragPreviewRef.current?.sourceId) continue;
      const nextRect = node.getBoundingClientRect();
      const deltaX = previousRect.left - nextRect.left;
      const deltaY = previousRect.top - nextRect.top;
      if (deltaX === 0 && deltaY === 0) continue;
      node.animate(
        [
          { transform: "translate(" + deltaX + "px, " + deltaY + "px)" },
          { transform: "translate(0, 0)" },
        ],
        { duration: 140, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
    }
  }, [dragPreview?.ids, dragPreviewRef, tileItemRefs, tileRectsBeforeRenderRef]);

  useEffect(() => {
    if (!tileDragActive) return;
    const tick = () => {
      const current = dragPreviewRef.current;
      const body = dictionaryBodyRef.current;
      if (!current || !body) return;
      const rect = body.getBoundingClientRect();
      if (rect.height <= 0) return;
      const edge = Math.min(48, rect.height / 4);
      let speed = 0;
      if (current.pointerY < rect.top + edge) {
        speed = -Math.ceil(((rect.top + edge - current.pointerY) / edge) * 12);
      } else if (current.pointerY > rect.bottom - edge) {
        speed = Math.ceil(((current.pointerY - (rect.bottom - edge)) / edge) * 12);
      }
      if (speed !== 0) {
        const previousScrollTop = body.scrollTop;
        body.scrollTop += speed;
        if (body.scrollTop !== previousScrollTop) {
          updateDragPreviewPosition(current.pointerX, current.pointerY);
        }
      }
      autoScrollFrameRef.current = window.requestAnimationFrame(tick);
    };
    autoScrollFrameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (autoScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(autoScrollFrameRef.current);
        autoScrollFrameRef.current = null;
      }
    };
  }, [
    autoScrollFrameRef,
    dictionaryBodyRef,
    dragPreviewRef,
    tileDragActive,
    updateDragPreviewPosition,
  ]);
  useEffect(() => {
    if (!tileDragActive) return;
    const recalculate = () => {
      const current = dragPreviewRef.current;
      if (current) updateDragPreviewPosition(current.pointerX, current.pointerY);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(recalculate);
    if (tileGridRef.current) observer?.observe(tileGridRef.current);
    if (dictionaryBodyRef.current) observer?.observe(dictionaryBodyRef.current);
    window.addEventListener("resize", recalculate);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", recalculate);
    };
  }, [dictionaryBodyRef, dragPreviewRef, tileDragActive, tileGridRef, updateDragPreviewPosition]);
  const cancelTilePointer = useCallback(
    (pointerId?: number) => {
      if (dropInFlightRef.current || tilePointerRef.current.phase === "DROPPING") return false;
      const next = cancelDictionaryTilePointer(tilePointerRef.current, pointerId);
      if (next === tilePointerRef.current) return false;
      const target = tilePointerTargetRef.current;
      const capturedPointerId = pointerId ?? tilePointerRef.current.pointerId;
      updateTilePointer(next);
      if (target && capturedPointerId !== null && target.hasPointerCapture(capturedPointerId)) {
        try {
          releasePointer(target, capturedPointerId);
        } catch {
          // Capture can already be released by the browser during cancellation.
        }
      }
      scheduleTilePointerReset();
      return true;
    },
    [
      dropInFlightRef,
      scheduleTilePointerReset,
      tilePointerRef,
      tilePointerTargetRef,
      updateTilePointer,
    ],
  );

  const pressTile = useCallback(
    (event: PointerEvent<HTMLButtonElement>, button: LauncherButton) => {
      const next = pressDictionaryTile(tilePointerRef.current, {
        buttonId: button.id,
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        button: event.button,
        isPrimary: event.isPrimary,
        disabled: Boolean(searchQuery.trim()) || launchInFlightRef.current,
      });
      if (next === tilePointerRef.current) return;
      const captureTarget = tileGridRef.current ?? event.currentTarget;
      if (!capturePointer(captureTarget, event.pointerId)) {
        resetTilePointer();
        return;
      }
      event.preventDefault();
      event.currentTarget.focus();
      tilePointerTargetRef.current = captureTarget;
      focusProtectionRef.current = true;
      rememberTileFocus(button.id);
      updateTilePointer(next);
    },
    [
      focusProtectionRef,
      launchInFlightRef,
      rememberTileFocus,
      resetTilePointer,
      searchQuery,
      tileGridRef,
      tilePointerRef,
      tilePointerTargetRef,
      updateTilePointer,
    ],
  );

  const moveTile = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const previous = tilePointerRef.current;
      const next = moveDictionaryTilePointer(previous, event);
      if (next === previous && previous.phase !== "DRAGGING") return;
      event.preventDefault();

      if (previous.phase === "PRESSED" && next.phase === "DRAGGING") {
        const sourceId = next.buttonId ?? "";
        const sourceTile = tileItemRefs.current
          .get(sourceId)
          ?.querySelector<HTMLButtonElement>(".dictionaryTile");
        const rect = sourceTile?.getBoundingClientRect();
        if (!rect) {
          cancelTilePointer(event.pointerId);
          return;
        }
        const initialIds = selectedButtons.map((button) => button.id);
        const slots = initialIds
          .map((id) => tileItemRefs.current.get(id)?.getBoundingClientRect())
          .filter((slot): slot is DOMRect => Boolean(slot))
          .map((slot) => ({
            left: slot.left,
            top: slot.top,
            width: slot.width,
            height: slot.height,
          }));
        if (slots.length !== initialIds.length) {
          cancelTilePointer(event.pointerId);
          return;
        }
        const preview: DictionaryTileDragPreview = {
          sourceId,
          sourcePageKey: effectiveSelectedPageKey,
          ids: initialIds,
          initialIds,
          pointerX: event.clientX,
          pointerY: event.clientY,
          width: rect.width,
          height: rect.height,
          slots,
          initialScrollTop: dictionaryBodyRef.current?.scrollTop ?? 0,
          pageTargetKey: null,
        };
        setDragPreviewCurrent(preview);
        updateTilePointer(next);
        updateDragPreviewPosition(event.clientX, event.clientY);
        return;
      }

      if (previous.phase === "DRAGGING") {
        updateDragPreviewPosition(event.clientX, event.clientY);
      }
    },
    [
      cancelTilePointer,
      dictionaryBodyRef,
      effectiveSelectedPageKey,
      selectedButtons,
      setDragPreviewCurrent,
      tileItemRefs,
      tilePointerRef,
      updateDragPreviewPosition,
      updateTilePointer,
    ],
  );

  const releaseTile = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const button = config?.buttons.find(
        (candidate) => candidate.id === tilePointerRef.current.buttonId,
      );
      const result = releaseDictionaryTilePointer(tilePointerRef.current, event.pointerId);
      if (result.effect === "NONE") return;
      event.preventDefault();
      updateTilePointer(result.state);
      if (result.effect === "LAUNCH") {
        resetTilePointer();
        void runButton(button, { keepOpen: event.ctrlKey });
        return;
      }

      const currentPreview = dragPreviewRef.current;
      const hoveredPageKey = pageTargetAtPointer(event.clientX, event.clientY);
      const preview = currentPreview
        ? {
            ...currentPreview,
            ids: hoveredPageKey
              ? currentPreview.ids
              : previewIdsAtPointer(currentPreview, event.clientX, event.clientY),
            pointerX: event.clientX,
            pointerY: event.clientY,
            pageTargetKey:
              hoveredPageKey ??
              (effectiveSelectedPageKey !== currentPreview.sourcePageKey
                ? effectiveSelectedPageKey
                : null),
          }
        : null;
      dragPreviewRef.current = preview;
      if (
        preview?.pageTargetKey &&
        preview.pageTargetKey !== OVERLAY_ALL_PAGE_KEY &&
        preview.pageTargetKey !== preview.sourcePageKey &&
        !dropInFlightRef.current
      ) {
        dropInFlightRef.current = true;
        void parity
          .moveButtonToPage(preview.sourceId, overlayPageIdFromKey(preview.pageTargetKey))
          .finally(() => {
            dropInFlightRef.current = false;
            resetTilePointer();
          });
        return;
      }
      if (
        !preview ||
        preview.initialIds.every((id, index) => id === preview.ids[index]) ||
        dropInFlightRef.current ||
        // v1.8.0 E3 (敵対的レビュー M-10): let go over a tab (「すべて」 or its own page), or after the
        // shown page changed: the order on screen is not the page's own order, so nothing moves
        // (it used to try, and report a change that had not happened).
        hoveredPageKey !== null ||
        effectiveSelectedPageKey !== preview.sourcePageKey
      ) {
        resetTilePointer();
        return;
      }

      dropInFlightRef.current = true;
      const sourceId = preview.sourceId;
      void parity
        .reorderVisibleButtons({
          pageKey: effectiveSelectedPageKey,
          sourceId,
          beforeIds: preview.initialIds,
          afterIds: preview.ids,
        })
        .finally(() => {
          dropInFlightRef.current = false;
          resetTilePointer();
          window.requestAnimationFrame(() => {
            tileItemRefs.current.get(sourceId)?.querySelector<HTMLButtonElement>("button")?.focus();
          });
        });
    },
    [
      config,
      tilePointerRef,
      updateTilePointer,
      dragPreviewRef,
      pageTargetAtPointer,
      previewIdsAtPointer,
      effectiveSelectedPageKey,
      dropInFlightRef,
      parity,
      resetTilePointer,
      runButton,
      tileItemRefs,
    ],
  );

  const clickTile = useCallback(
    (event: MouseEvent<HTMLButtonElement>, button: LauncherButton) => {
      if (event.detail !== 0) {
        event.preventDefault();
        return;
      }
      void runButton(button, { keepOpen: event.ctrlKey });
    },
    [runButton],
  );

  useEffect(() => {
    const cancelOnBlur = () => cancelTilePointer();
    window.addEventListener("blur", cancelOnBlur);
    return () => window.removeEventListener("blur", cancelOnBlur);
  }, [cancelTilePointer]);

  useEffect(() => {
    if (searchQuery.trim()) cancelTilePointer();
  }, [cancelTilePointer, searchQuery]);

  useEffect(
    () => () => {
      if (tilePointerResetFrameRef.current !== null) {
        window.cancelAnimationFrame(tilePointerResetFrameRef.current);
      }
      if (pageHoverSwitchTimerRef.current !== null) {
        window.clearTimeout(pageHoverSwitchTimerRef.current);
      }
      if (focusProtectionTimerRef.current !== null) {
        window.clearTimeout(focusProtectionTimerRef.current);
      }
    },
    [focusProtectionTimerRef, pageHoverSwitchTimerRef, tilePointerResetFrameRef],
  );

  return {
    cancelTilePointer,
    pressTile,
    moveTile,
    releaseTile,
    clickTile,
  };
}
