import type { PointerEvent } from "react";
import { useLaunchQuestions } from "../../hooks/useLaunchQuestions";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ExitPresence } from "../ExitPresence";
import {
  getButtonsForOverlayPage,
  getOverlayPageCounts,
  getOverlayPageKeyForButton,
  isOverlayPageKeyAvailable,
  OVERLAY_ALL_PAGE_KEY,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayCustomPageKey,
  searchOverlayButtons,
} from "../../overlayPages";
import { executeActions, notifyMainLaunchTargetsRelocated } from "../../tauri";
import {
  launchQuestions,
  guessedLaunchQuestion,
  relocationsFromResults,
} from "../../launchTargets";
import type { LauncherButton } from "../../types";
import { useDictionaryItemActions } from "./useDictionaryItemActions";
import { DictionaryActionModals } from "./DictionaryActionModals";
import { UiIcon } from "../UiIcon";
import { AnimatePresence } from "motion/react";
import { tip } from "../../tooltip/tooltip";
import {
  DictionaryResizeDirection,
  DictionaryPageTab,
  DICTIONARY_TILE_GHOST_OFFSET_PX,
  resizeHandles,
  iconForAction,
} from "./dictionaryWindowShared";
import {
  useDictionaryWindowLifecycle,
  useDictionaryShowAndHide,
} from "./useDictionaryWindowLifecycle";
import { useDictionaryFocusMoves, useDictionaryKeyboardNav } from "./useDictionaryKeyboardNav";
import { DictionaryPageTabBar, DictionaryToolbar } from "./DictionaryToolbar";
import { DictionaryTileGrid } from "./DictionaryTileGrid";

import { useDictionaryTileDrag } from "./useDictionaryTileDrag";
import { useDictionaryPageTabDrag } from "./useDictionaryPageTabDrag";
import { DictionarySettingsDialog } from "./DictionarySettingsDialog";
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
    changeViewMode,
    viewModeDraft,
    setViewModeDraft,
    settingsOpen,
    titlebarMenu,
    setTitlebarMenu,
    settingsDialogRef,
    focusLockedRef,
    keepOpenRef,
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

  const overlayPages = useMemo(() => config?.overlayPages ?? [], [config?.overlayPages]);
  const launchTargetIds = config?.launchTargetIds;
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
  // V165 PR 3.12: after a drop, the new (or already registered) item is selected and shown.
  const [pendingReveal, setPendingReveal] = useState<string | null>(null);
  const showRegisteredButton = useCallback((buttonId: string) => {
    setSearchQuery("");
    setSearchCursorHere(false);
    setPendingReveal(buttonId);
  }, [setSearchCursorHere, setSearchQuery]);
  const parity = useDictionaryItemActions({
    config,
    setConfig,
    selectedPageKey: effectiveSelectedPageKey,
    searchActive: Boolean(searchQuery.trim()),
    selectPage: selectDictionaryPage,
    showRegisteredButton,
  });
  dictionaryBlockingRef.current = settingsOpen || parity.blocking || parity.dragActive;
  // v2.0.1 R2 (H-03): the dictionary's own confirm dialog asks about a file found by its name.
  const setGuessConfirmation = useLaunchQuestions(settingsOpen || parity.blocking, parity.setConfirmation);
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
    if (!button) { setPendingReveal(null); return; }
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
      const tile = tileItemRefs.current.get(button.id);
      tile?.querySelector<HTMLButtonElement>(".dictionaryTile")?.focus({ preventScroll: true });
      tile?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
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

  // v1.8.0 D3: keepOpen (Ctrl, or 「新しいウィンドウで開く」) opens the item and leaves the
  // dictionary where it is, even when the opened window takes the focus.
  const runButton = useCallback(
    async (button: LauncherButton | null | undefined, options?: { keepOpen?: boolean }) => {
      if (!button || launchInFlightRef.current) return;
      if (button.actions.length === 0) {
        setLaunchError("実行アクションが登録されていません。");
        return;
      }

      const keepOpen = options?.keepOpen === true;
      if (keepOpen) keepOpenRef.current = "armed";
      launchInFlightRef.current = true;
      setLaunchingButtonId(button.id);
      setLaunchError(null);
      try {
        let results: Awaited<ReturnType<typeof executeActions>>;
        try {
          results = await executeActions(button.actions, launchTargetIds);
        } catch (error) {
          if (keepOpen) keepOpenRef.current = "idle";
          setLaunchError(
            error instanceof Error && error.message.trim()
              ? error.message
              : "項目を起動できませんでした。もう一度お試しください。",
          );
          return;
        }

        // v1.8.0 D6: a renamed or moved path was opened where it is now; the main window writes
        // it back to the config (the one place that saves it).
        const moved = relocationsFromResults(results);
        if (moved.length > 0) void notifyMainLaunchTargetsRelocated(moved);

        // v2.0.1 R2 (敵対的レビュー H-03): an app or a script found only by a similar name was not
        // run. The dictionary asks; it opens it (and the main window writes the path back) only
        // when the user says so.
        const guesses = launchQuestions(button.actions, results);
        const failedResult = results.find((result, index) =>
          result.index !== index || (!result.ok && !result.needsConfirmation),
        );
        let hasFailure = !!failedResult || results.length !== button.actions.length ||
          guesses.length !== results.filter(result => result.needsConfirmation).length;
        if (hasFailure) {
          if (keepOpen) keepOpenRef.current = "idle";
          setLaunchError(
            failedResult?.message?.trim() || "項目を起動できませんでした。設定を確認してください。",
          );
        }
        for (const guess of guesses) {
          if (keepOpen) keepOpenRef.current = "idle";
          setGuessConfirmation({
            ...guessedLaunchQuestion(guess),
            onConfirm: async () => {
              try {
                const opened = await executeActions([guess.action], launchTargetIds);
                const failed = opened.find((result) => !result.ok);
                if (failed || opened.length !== 1) {
                  hasFailure = true;
                  setLaunchError(failed?.message.trim() || "項目を起動できませんでした。");
                  return;
                }
                void notifyMainLaunchTargetsRelocated([
                  { path: guess.from, relocatedPath: guess.to, fileId: guess.fileId },
                ]);
                if (!hasFailure && !keepOpen && guess === guesses[guesses.length - 1]) {
                  await hideWindow({ instant: true }).catch(() => undefined);
                }
              } catch (error) {
                hasFailure = true;
                setLaunchError(
                  error instanceof Error && error.message.trim()
                    ? error.message
                    : "項目を起動できませんでした。",
                );
              }
            },
          });
        }
        if (guesses.length || hasFailure || keepOpen) return;
        try {
          await hideWindow({ instant: true });
        } catch {
          setLaunchError("起動しましたが辞書を閉じられませんでした。");
        }
      } finally {
        launchInFlightRef.current = false;
        setLaunchingButtonId(null);
      }
    },
    [
      hideWindow,
      keepOpenRef,
      launchInFlightRef,
      launchTargetIds,
      setGuessConfirmation,
      setLaunchError,
      setLaunchingButtonId,
    ],
  );

  const {
    cancelTilePointer,
    pressTile,
    moveTile,
    releaseTile,
    clickTile,
  } = useDictionaryTileDrag({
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
  });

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
    keepOpenRef,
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

  const {
    pressPageTab,
    movePageTab,
    releasePageTab,
    cancelPageTab,
  } = useDictionaryPageTabDrag({
    pagePointerDragRef,
    pageClickSuppressionRef,
    setPagePointerDrag,
    focusProtectionRef,
    focusProtectionTimerRef,
    protectFocusForClick,
    parity,
  });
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
    const action = button.actions[0];
    const fallback = iconForAction(action);
    const kind = action?.type;
    const glyph = kind === "open_url" ? "link" : kind === "open_folder" ? "folder"
      : kind === "run_script" ? "fileCode" : kind === "open_file" ? "fileText"
      : "grid";
    return (
      <span aria-hidden="true" className={className} data-kind={kind}>
        {kind === "open_shell_special" || (button.icon && button.icon !== fallback)
          ? button.icon ?? fallback : <UiIcon name={glyph} size={24} />}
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
      onDragLeave={parity.onDragLeave}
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
          viewMode={viewMode}
          changeViewMode={changeViewMode}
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
      <DictionarySettingsDialog
        tileSizeDraft={tileSizeDraft}
        setTileSizeDraft={setTileSizeDraft}
        viewModeDraft={viewModeDraft}
        setViewModeDraft={setViewModeDraft}
        settingsOpen={settingsOpen}
        settingsDialogRef={settingsDialogRef}
        closeDictionarySettings={closeDictionarySettings}
        saveDictionarySettings={saveDictionarySettings}
      />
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
      <DictionaryActionModals
        c={parity}
        openKeepingDictionary={(button) => void runButton(button, { keepOpen: true })}
      />
    </main>
  );
}
