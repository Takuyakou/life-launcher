import type { MouseEvent, PointerEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
  cancelDictionaryTilePointer,
  DICTIONARY_TILE_DRAG_THRESHOLD_PX,
  IDLE_DICTIONARY_TILE_POINTER_STATE,
  moveDictionaryTilePointer,
  pressDictionaryTile,
  releaseDictionaryTilePointer,
  type DictionaryTilePointerState,
} from "./dictionaryTilePointer";
import { moveIdToSlot, nearestSlotIndex } from "./dictionaryTileReorder";
import { ExitPresence } from "../ExitPresence";
import {
  getButtonsForOverlayPage,
  getOverlayPageCounts,
  getOverlayPageKeyForButton,
  isOverlayPageKeyAvailable,
  OVERLAY_ALL_PAGE_KEY,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayCustomPageKey,
  overlayPageIdFromKey,
  searchOverlayButtons,
} from "../../overlayPages";
import { executeActions } from "../../tauri";
import type { LauncherButton } from "../../types";
import { useDictionaryItemActions } from "./useDictionaryItemActions";
import { DictionaryActionModals } from "./DictionaryActionModals";
import { DictionaryTaskbarSetting } from "../DictionaryTaskbarSetting";
import { UiIcon } from "../UiIcon";
import { AnimatePresence } from "motion/react";
import { tip } from "../../tooltip/tooltip";
import {
  DictionaryResizeDirection,
  DictionaryPageTab,
  DictionaryPagePointerDrag,
  DictionaryTileDragPreview,
  DICTIONARY_TILE_GHOST_OFFSET_PX,
  DICTIONARY_PAGE_HOVER_SWITCH_DELAY_MS,
  resizeHandles,
  dictionaryPageDropTargetFromPoint,
  iconForAction,
} from "./dictionaryWindowShared";
import {
  useDictionaryWindowLifecycle,
  useDictionaryShowAndHide,
} from "./useDictionaryWindowLifecycle";
import { useDictionaryFocusMoves, useDictionaryKeyboardNav } from "./useDictionaryKeyboardNav";
import { DictionaryPageTabBar, DictionaryToolbar } from "./DictionaryToolbar";
import { DictionaryTileGrid } from "./DictionaryTileGrid";

export function DictionaryWindow() {
  const {
    dictionaryWindow,
    config,
    setConfig,
    configError,
    presence,
    setPresence,
    enterFromRest,
    selectedPageKey,
    setSelectedPageKey,
    focusedPageKey,
    setFocusedPageKey,
    searchQuery,
    setSearchQuery,
    selectedButtonId,
    setSelectedButtonId,
    focusLayer,
    setFocusLayer,
    searchCursorHere,
    setSearchCursorHere,
    lastFocusedButtonIdsRef,
    launchingButtonId,
    setLaunchingButtonId,
    launchError,
    setLaunchError,
    buttonIconSources,
    iconsReloading,
    iconReloadNote,
    setIconReloadNote,
    tabRefs,
    pagePointerDragRef,
    pageClickSuppressionRef,
    pagePointerDrag,
    setPagePointerDrag,
    searchInputRef,
    searchFocusFrameRef,
    launchInFlightRef,
    dictionaryVisibleRef,
    focusLocked,
    tileSize,
    tileSizeDraft,
    setTileSizeDraft,
    viewMode,
    viewModeDraft,
    setViewModeDraft,
    settingsOpen,
    titlebarMenu,
    setTitlebarMenu,
    settingsDialogRef,
    focusLockedRef,
    focusProtectionRef,
    focusProtectionTimerRef,
    windowDragActiveRef,
    dictionaryBlockingRef,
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
    tilePointer,
    setTilePointer,
    hideWindow,
    protectFocusForClick,
    openDictionarySettings,
    closeDictionarySettings,
    saveDictionarySettings,
    toggleFocusLock,
    refreshConfig,
    reloadAllIcons,
  } = useDictionaryWindowLifecycle();
  const updateTilePointer = useCallback((next: DictionaryTilePointerState) => {
    tilePointerRef.current = next;
    setTilePointer(next);
  }, [setTilePointer, tilePointerRef]);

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


  const overlayPages = useMemo(() => config?.overlayPages ?? [], [config?.overlayPages]);
  const pageTabs = useMemo<DictionaryPageTab[]>(
    () => [
      { key: OVERLAY_ALL_PAGE_KEY, name: "すべて" },
      { key: OVERLAY_UNCLASSIFIED_PAGE_KEY, name: "未分類" },
      ...overlayPages.map((page) => ({ key: overlayCustomPageKey(page.id), name: page.name })),
    ],
    [overlayPages],
  );
  const effectiveSelectedPageKey = isOverlayPageKeyAvailable(selectedPageKey, overlayPages)
    ? selectedPageKey
    : OVERLAY_ALL_PAGE_KEY;
  const effectiveFocusedPageKey = isOverlayPageKeyAvailable(focusedPageKey, overlayPages)
    ? focusedPageKey
    : effectiveSelectedPageKey;
  const selectDictionaryPage = useCallback((pageKey: string) => {
    setSelectedPageKey(pageKey);
    setSelectedButtonId(lastFocusedButtonIdsRef.current[pageKey] ?? null);
  }, [lastFocusedButtonIdsRef, setSelectedButtonId, setSelectedPageKey]);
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
  // V165 PR 3.12: after a drop, the new (or already registered) item is selected and shown.
  const [pendingReveal, setPendingReveal] = useState<string | null>(null);
  const showRegisteredButton = useCallback((buttonId: string) => {
    setSearchQuery("");
    setPendingReveal(buttonId);
  }, [setSearchQuery]);
  const parity = useDictionaryItemActions({
    config,
    setConfig,
    selectedPageKey: effectiveSelectedPageKey,
    searchActive: Boolean(searchQuery.trim()),
    selectPage: selectDictionaryPage,
    showRegisteredButton,
  });
  dictionaryBlockingRef.current = parity.blocking || parity.dragActive;
  const pageCounts = useMemo(
    () => getOverlayPageCounts(config?.buttons ?? [], overlayPages),
    [config?.buttons, overlayPages],
  );
  const selectedButtons = useMemo(
    () =>
      getButtonsForOverlayPage(
        config?.buttons ?? [],
        effectiveSelectedPageKey,
        overlayPages,
        config?.dictionaryOrder,
      ),
    [config?.buttons, config?.dictionaryOrder, effectiveSelectedPageKey, overlayPages],
  );
  const renderedPageButtons = useMemo(() => {
    if (!dragPreview || dragPreview.sourcePageKey !== effectiveSelectedPageKey) {
      return selectedButtons;
    }
    const byId = new Map(selectedButtons.map((button) => [button.id, button]));
    return dragPreview.ids
      .map((id) => byId.get(id))
      .filter((button): button is LauncherButton => Boolean(button));
  }, [dragPreview, effectiveSelectedPageKey, selectedButtons]);
  const tileDragActive = dragPreview !== null;
  const dragSourceButton = dragPreview
    ? (config?.buttons.find((button) => button.id === dragPreview.sourceId) ?? null)
    : null;
  const searchResults = useMemo(
    () =>
      searchOverlayButtons(
        config?.buttons ?? [],
        overlayPages,
        searchQuery,
        config?.dictionaryOrder,
      ),
    [config?.buttons, config?.dictionaryOrder, overlayPages, searchQuery],
  );
  const displayedButtons = searchQuery.trim() ? searchResults : selectedButtons;
  const displayedButtonIds = useMemo(
    () => displayedButtons.map((button) => button.id),
    [displayedButtons],
  );
  const effectiveSelectedButtonId =
    selectedButtonId && displayedButtonIds.includes(selectedButtonId)
      ? selectedButtonId
      : (displayedButtonIds[0] ?? null);
  const selectedButton =
    displayedButtons.find((button) => button.id === effectiveSelectedButtonId) ?? null;
  const selectedResultIndex = effectiveSelectedButtonId
    ? displayedButtonIds.indexOf(effectiveSelectedButtonId)
    : -1;

  useEffect(() => {
    if (!pendingReveal || !config) return;
    const button = config.buttons.find((item) => item.id === pendingReveal);
    if (!button) return;
    const pageKey = getOverlayPageKeyForButton(button, overlayPages);
    if (effectiveSelectedPageKey !== OVERLAY_ALL_PAGE_KEY && effectiveSelectedPageKey !== pageKey) {
      setSelectedPageKey(pageKey);
      return;
    }
    if (searchQuery.trim()) return;
    setPendingReveal(null);
    setFocusLayer("item");
    setSelectedButtonId(button.id);
    lastFocusedButtonIdsRef.current[effectiveSelectedPageKey] = button.id;
    window.requestAnimationFrame(() => {
      tileItemRefs.current
        .get(button.id)
        ?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
    });
  }, [
    config,
    effectiveSelectedPageKey,
    lastFocusedButtonIdsRef,
    overlayPages,
    pendingReveal,
    searchQuery,
    setFocusLayer,
    setSelectedButtonId,
    setSelectedPageKey,
    tileItemRefs,
  ]);

  useEffect(() => {
    setSelectedButtonId((current) => {
      const remembered = lastFocusedButtonIdsRef.current[effectiveSelectedPageKey];
      const next =
        current && displayedButtonIds.includes(current)
          ? current
          : remembered && displayedButtonIds.includes(remembered)
            ? remembered
            : (displayedButtonIds[0] ?? null);
      if (focusLayer === "item" && next) {
        lastFocusedButtonIdsRef.current[effectiveSelectedPageKey] = next;
      }
      return next;
    });
  }, [
    displayedButtonIds,
    effectiveSelectedPageKey,
    focusLayer,
    lastFocusedButtonIdsRef,
    setSelectedButtonId,
  ]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      tabRefs.current
        .get(effectiveSelectedPageKey)
        ?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [effectiveSelectedPageKey, pageTabs, tabRefs]);

  const {
    selectPageByOffset,
    focusPageAt,
    rememberTileFocus,
    focusFirstTile,
    focusSearchFromTab,
    neighborTileId,
    focusSelectedTab,
    moveTileFocus,
    selectTileFromSearch,
  } = useDictionaryFocusMoves({
    setSelectedPageKey,
    setFocusedPageKey,
    selectedButtonId,
    setSelectedButtonId,
    setFocusLayer,
    setSearchCursorHere,
    lastFocusedButtonIdsRef,
    tabRefs,
    searchInputRef,
    tileGridRef,
    tileItemRefs,
    pageTabs,
    effectiveSelectedPageKey,
    selectedButtons,
  });

  const runButton = useCallback(
    async (button: LauncherButton | null | undefined) => {
      if (!button || launchInFlightRef.current) return;
      if (button.actions.length === 0) {
        setLaunchError("実行アクションが登録されていません。");
        return;
      }

      launchInFlightRef.current = true;
      setLaunchingButtonId(button.id);
      setLaunchError(null);
      try {
        let results: Awaited<ReturnType<typeof executeActions>>;
        try {
          results = await executeActions(button.actions);
        } catch (error) {
          setLaunchError(
            error instanceof Error && error.message.trim()
              ? error.message
              : "項目を起動できませんでした。もう一度お試しください。",
          );
          return;
        }

        const failedResult = results.find((result, index) => result.index !== index || !result.ok);
        if (results.length !== button.actions.length || failedResult) {
          setLaunchError(
            failedResult?.message?.trim() || "項目を起動できませんでした。設定を確認してください。",
          );
          return;
        }

        try {
          await hideWindow();
        } catch {
          setLaunchError("起動しましたが辞書を閉じられませんでした。");
        }
      } finally {
        launchInFlightRef.current = false;
        setLaunchingButtonId(null);
      }
    },
    [hideWindow, launchInFlightRef, setLaunchError, setLaunchingButtonId],
  );

  const setDragPreviewCurrent = useCallback((next: DictionaryTileDragPreview | null) => {
    dragPreviewRef.current = next;
    setDragPreview(next);
  }, [dragPreviewRef, setDragPreview]);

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
          target.releasePointerCapture(capturedPointerId);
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
      try {
        captureTarget.setPointerCapture(event.pointerId);
      } catch {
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
        void runButton(button);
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
        dropInFlightRef.current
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
      void runButton(button);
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

  useDictionaryShowAndHide({
    dictionaryWindow,
    setPresence,
    enterFromRest,
    setSelectedPageKey,
    setFocusedPageKey,
    setSearchQuery,
    setSelectedButtonId,
    setFocusLayer,
    setSearchCursorHere,
    lastFocusedButtonIdsRef,
    setLaunchError,
    setIconReloadNote,
    searchInputRef,
    searchFocusFrameRef,
    dictionaryVisibleRef,
    focusLockedRef,
    dictionaryBodyRef,
    refreshConfig,
    pageTabs,
  });

  useDictionaryKeyboardNav({
    searchQuery,
    setSearchQuery,
    selectedButtonId,
    setSelectedButtonId,
    searchCursorHere,
    setSearchCursorHere,
    searchInputRef,
    settingsOpen,
    titlebarMenu,
    setTitlebarMenu,
    settingsDialogRef,
    tilePointerRef,
    tileItemRefs,
    hideWindow,
    closeDictionarySettings,
    selectPageByOffset,
    focusFirstTile,
    neighborTileId,
    focusSelectedTab,
    moveTileFocus,
    selectTileFromSearch,
    parity,
    selectedButtons,
    searchResults,
    effectiveSelectedButtonId,
    selectedButton,
    selectedResultIndex,
    runButton,
    cancelTilePointer,
  });

  const setPageDragState = useCallback((next: DictionaryPagePointerDrag | null) => {
    pagePointerDragRef.current = next;
    setPagePointerDrag(next);
  }, [pagePointerDragRef, setPagePointerDrag]);

  const pressPageTab = useCallback(
    (event: PointerEvent<HTMLButtonElement>, pageId: string) => {
      if (event.button !== 0 || !event.isPrimary || pagePointerDragRef.current) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        return;
      }
      if (focusProtectionTimerRef.current !== null) {
        window.clearTimeout(focusProtectionTimerRef.current);
        focusProtectionTimerRef.current = null;
      }
      focusProtectionRef.current = true;
      setPageDragState({
        pageId,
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
        event.currentTarget.releasePointerCapture(event.pointerId);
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
  const startDragging = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      if (event.target instanceof HTMLElement && event.target.closest("button")) return;
      event.preventDefault();
      windowDragActiveRef.current = true;
      focusProtectionRef.current = true;
      const dragging = dictionaryWindow?.startDragging();
      if (!dragging) {
        windowDragActiveRef.current = false;
        protectFocusForClick();
        return;
      }
      void dragging
        .catch((error) => {
          console.error("[dictionary] failed to start window drag", error);
        })
        .finally(() => {
          windowDragActiveRef.current = false;
          protectFocusForClick();
        });
    },
    [dictionaryWindow, focusProtectionRef, protectFocusForClick, windowDragActiveRef],
  );

  const startResizeDragging = useCallback(
    (event: PointerEvent<HTMLDivElement>, direction: DictionaryResizeDirection) => {
      if (event.button !== 0) return;
      event.preventDefault();
      void dictionaryWindow?.startResizeDragging(direction).catch((error) => {
        console.error("[dictionary] failed to start window resize", error);
      });
    },
    [dictionaryWindow],
  );

  const renderButtonIcon = (button: LauncherButton, className = "dictionaryTileIcon") => {
    const source = buttonIconSources[button.id];
    if (source) {
      return <img alt="" className={className + " buttonIconImage"} draggable={false} src={source} />;
    }
    return (
      <span aria-hidden="true" className={className}>
        {button.icon ?? iconForAction(button.actions[0])}
      </span>
    );
  };

  return (
    <main
      aria-label="辞書"
      className={
        parity.dragActive
          ? "dictionaryWindowShell dictionaryWindowShell--dragging"
          : "dictionaryWindowShell"
      }
      data-presence={presence}
      data-tile-size={tileSize}
      data-view-mode={viewMode}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === "dictionary-window-enter")
          setPresence("shown");
      }}
      onDragOver={parity.onDragOver}
      onDrop={parity.onDrop}
    >
      {resizeHandles.map(({ direction, className }) => (
        <div
          aria-hidden="true"
          className={`dictionaryResizeHandle ${className}`}
          key={direction}
          onPointerDown={(event) => startResizeDragging(event, direction)}
        />
      ))}
      <DictionaryToolbar
        iconsReloading={iconsReloading}
        focusLocked={focusLocked}
        setTitlebarMenu={setTitlebarMenu}
        hideWindow={hideWindow}
        protectFocusForClick={protectFocusForClick}
        openDictionarySettings={openDictionarySettings}
        toggleFocusLock={toggleFocusLock}
        reloadAllIcons={reloadAllIcons}
        startDragging={startDragging}
      />
      <section className="dictionaryWindowContent">
        <div aria-atomic="true" aria-live="polite" className="srOnly">
          {parity.reorderAnnouncement}
        </div>
        <DictionaryPageTabBar
          config={config}
          setSelectedPageKey={setSelectedPageKey}
          setFocusedPageKey={setFocusedPageKey}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          setSelectedButtonId={setSelectedButtonId}
          setFocusLayer={setFocusLayer}
          searchCursorHere={searchCursorHere}
          setSearchCursorHere={setSearchCursorHere}
          lastFocusedButtonIdsRef={lastFocusedButtonIdsRef}
          launchingButtonId={launchingButtonId}
          tabRefs={tabRefs}
          pageClickSuppressionRef={pageClickSuppressionRef}
          pagePointerDrag={pagePointerDrag}
          searchInputRef={searchInputRef}
          dragPreview={dragPreview}
          protectFocusForClick={protectFocusForClick}
          focusPageAt={focusPageAt}
          focusSearchFromTab={focusSearchFromTab}
          overlayPages={overlayPages}
          pageTabs={pageTabs}
          effectiveSelectedPageKey={effectiveSelectedPageKey}
          effectiveFocusedPageKey={effectiveFocusedPageKey}
          parity={parity}
          pageCounts={pageCounts}
          selectedButton={selectedButton}
          selectedResultIndex={selectedResultIndex}
          pressPageTab={pressPageTab}
          movePageTab={movePageTab}
          releasePageTab={releasePageTab}
          cancelPageTab={cancelPageTab}
        />
        <DictionaryTileGrid
          config={config}
          configError={configError}
          searchQuery={searchQuery}
          setSelectedButtonId={setSelectedButtonId}
          focusLayer={focusLayer}
          searchCursorHere={searchCursorHere}
          launchingButtonId={launchingButtonId}
          viewMode={viewMode}
          tileGridRef={tileGridRef}
          tileItemRefs={tileItemRefs}
          dictionaryBodyRef={dictionaryBodyRef}
          dragPreview={dragPreview}
          tilePointer={tilePointer}
          rememberTileFocus={rememberTileFocus}
          moveTileFocus={moveTileFocus}
          overlayPages={overlayPages}
          pageTabs={pageTabs}
          effectiveSelectedPageKey={effectiveSelectedPageKey}
          parity={parity}
          selectedButtons={selectedButtons}
          renderedPageButtons={renderedPageButtons}
          tileDragActive={tileDragActive}
          searchResults={searchResults}
          effectiveSelectedButtonId={effectiveSelectedButtonId}
          runButton={runButton}
          cancelTilePointer={cancelTilePointer}
          pressTile={pressTile}
          moveTile={moveTile}
          releaseTile={releaseTile}
          clickTile={clickTile}
          renderButtonIcon={renderButtonIcon}
        />
      </section>
      <AnimatePresence initial={false}>
        {titlebarMenu && (
          <ExitPresence key="dictionary-titlebar-menu">
            {(_exiting, exitProps) => (
              <div
                className="dictionaryTitlebarMenu"
                role="menu"
                style={{ left: titlebarMenu.x, top: titlebarMenu.y }}
                {...exitProps}
              >
                <button onClick={openDictionarySettings} role="menuitem" type="button">
                  <UiIcon name="settings" size={16} />
                  <span>辞書の設定</span>
                </button>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {settingsOpen && (
          <ExitPresence key="dictionary-settings">
            {(_exiting, exitProps) => (
              <div
                className="dictionarySettingsBackdrop"
                role="presentation"
                {...exitProps}
              >
                <section
                  aria-labelledby="dictionary-settings-title"
                  className="dictionarySettingsDialog app-scrollbar"
                  onPointerDown={(event) => event.stopPropagation()}
                  ref={settingsDialogRef}
                  role="dialog"
                >
                  <header className="dictionarySettingsHeader">
                    <div>
                      <p className="eyebrow">Dictionary</p>
                      <h2 id="dictionary-settings-title">辞書の設定</h2>
                    </div>
                    <button
                      aria-label="辞書の設定を閉じる"
                      className="dictionaryWindowClose"
                      onClick={closeDictionarySettings}
                      {...tip("閉じる")}
                      type="button"
                    >
                      <UiIcon name="close" size={16} />
                    </button>
                  </header>
                  <fieldset className="dictionarySizeFieldset dictionaryViewFieldset">
                    <legend>表示形式</legend>
                    <div
                      aria-label="表示形式"
                      className="dictionarySizeOptions dictionaryViewOptions"
                      role="radiogroup"
                    >
                      {(
                        [
                          ["tile", "タイル"],
                          ["list", "リスト"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          aria-checked={viewModeDraft === value}
                          className={viewModeDraft === value ? "isSelected" : undefined}
                          key={value}
                          onClick={() => setViewModeDraft(value)}
                          role="radio"
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="dictionarySizeFieldset">
                    <legend>アイコンサイズ</legend>
                    <p>項目の密度を選びます。自動ではウィンドウ幅に合わせます。</p>
                    <div aria-label="アイコンサイズ" className="dictionarySizeOptions" role="radiogroup">
                      {(
                        [
                          ["auto", "自動"],
                          ["small", "小"],
                          ["medium", "中"],
                          ["large", "大"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          aria-checked={tileSizeDraft === value}
                          className={tileSizeDraft === value ? "isSelected" : undefined}
                          key={value}
                          onClick={() => setTileSizeDraft(value)}
                          role="radio"
                          type="button"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  {/* V165 PR 4a: the taskbar button can be made from the dictionary too. It acts at
                      once (not on 保存), like in the main settings. */}
                  <fieldset className="dictionarySizeFieldset dictionaryTaskbarFieldset">
                    <legend>辞書をスタートメニューに置く</legend>
                    <DictionaryTaskbarSetting placement="dictionary" />
                  </fieldset>
                  <footer className="dictionarySettingsActions">
                    <button className="primaryButton" onClick={saveDictionarySettings} type="button">
                      保存
                    </button>
                    <button className="dangerButton" onClick={closeDictionarySettings} type="button">
                      キャンセル
                    </button>
                  </footer>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      {dragPreview && dragSourceButton ? (
        <div
          aria-hidden="true"
          className="dictionaryTileGhost"
          style={{
            height: dragPreview.height,
            left: dragPreview.pointerX + DICTIONARY_TILE_GHOST_OFFSET_PX,
            top: dragPreview.pointerY + DICTIONARY_TILE_GHOST_OFFSET_PX,
            width: dragPreview.width,
          }}
        >
          {renderButtonIcon(dragSourceButton)}
          <span>{dragSourceButton.label}</span>
        </div>
      ) : null}{" "}
      {/* V165 PR 4a.4: the dictionary's messages float over the bottom edge of the window. They used
          to sit in the tab panel, so showing or hiding one pushed the tiles down; now the grid never
          moves. Classes and ARIA roles stay as before, and the ✖ of the icon note works in the band. */}
      <div className="dictionaryToastLayer">
        <AnimatePresence initial={false}>
          {parity.error && !parity.blocking ? (
            <ExitPresence key="dictionary-parity-error">
              {(_exiting, exitProps) => (
                <div
                  className="dictionaryLaunchStatus dictionaryLaunchStatus--error"
                  role="alert"
                  {...exitProps}
                >
                  {parity.error}
                </div>
              )}
            </ExitPresence>
          ) : parity.status ? (
            <ExitPresence key="dictionary-parity-status">
              {(_exiting, exitProps) => (
                <div className="dictionaryLaunchStatus" role="status" {...exitProps}>
                  {parity.status}
                </div>
              )}
            </ExitPresence>
          ) : null}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {launchError ? (
            <ExitPresence key="dictionary-launch-error">
              {(_exiting, exitProps) => (
                <div
                  className="dictionaryLaunchStatus dictionaryLaunchStatus--error"
                  role="alert"
                  {...exitProps}
                >
                  {launchError}
                </div>
              )}
            </ExitPresence>
          ) : null}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {iconReloadNote ? (
            <ExitPresence key="dictionary-icon-note">
              {(_exiting, exitProps) => (
                // V165 PR 4a: the note stays until it is closed with ✖ (or the dictionary is
                // opened again).
                <div
                  className="dictionaryLaunchStatus dictionaryIconReloadNote"
                  role="status"
                  {...exitProps}
                >
                  <span>{iconReloadNote}</span>
                  <button
                    aria-label="この知らせを閉じる"
                    className="dictionaryIconReloadNoteClose"
                    onClick={() => {
                      setIconReloadNote(null);
                      searchInputRef.current?.focus();
                    }}
                    {...tip("閉じる")}
                    type="button"
                  >
                    <UiIcon name="close" size={16} />
                  </button>
                </div>
              )}
            </ExitPresence>
          ) : null}
        </AnimatePresence>
      </div>
      <DictionaryActionModals c={parity} />
    </main>
  );
}
