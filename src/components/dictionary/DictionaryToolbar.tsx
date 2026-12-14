import type { PointerEvent } from "react";
import { useState } from "react";
import { flushSync } from "react-dom";
import {
  OVERLAY_ALL_PAGE_KEY,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayCustomPageKey,
} from "../../overlayPages";
import type { AppConfig, LauncherButton } from "../../types";
import { UiIcon } from "../UiIcon";
import { motion } from "motion/react";
import { SlidingFace } from "../SlidingFace";
import { tip } from "../../tooltip/tooltip";
import { DictionaryPageTab } from "./dictionaryWindowShared";
import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";
import type { DictionaryFocusMoves } from "./useDictionaryKeyboardNav";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";

type DictionaryToolbarProps = {
  iconsReloading: DictionaryWindowLifecycle["iconsReloading"];
  focusLocked: DictionaryWindowLifecycle["focusLocked"];
  setTitlebarMenu: DictionaryWindowLifecycle["setTitlebarMenu"];
  hideWindow: DictionaryWindowLifecycle["hideWindow"];
  protectFocusForClick: DictionaryWindowLifecycle["protectFocusForClick"];
  openDictionarySettings: DictionaryWindowLifecycle["openDictionarySettings"];
  toggleFocusLock: DictionaryWindowLifecycle["toggleFocusLock"];
  reloadAllIcons: DictionaryWindowLifecycle["reloadAllIcons"];
  startDragging: (event: PointerEvent<HTMLElement>) => void;
};

/** The title bar: the dictionary's name and the reload, settings, lock and close buttons. */
export function DictionaryToolbar({
  iconsReloading,
  focusLocked,
  setTitlebarMenu,
  hideWindow,
  protectFocusForClick,
  openDictionarySettings,
  toggleFocusLock,
  reloadAllIcons,
  startDragging,
}: DictionaryToolbarProps) {
  return (
    <header
      className="dictionaryWindowTitlebar"
      data-tauri-drag-region
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        event.preventDefault();
        protectFocusForClick();
        setTitlebarMenu({
          x: Math.min(event.clientX, window.innerWidth - 180),
          y: Math.min(event.clientY, window.innerHeight - 48),
        });
      }}
      onPointerDown={startDragging}
    >
      {/* V165 PR 3.12: the dictionary's own icon and the name it has in the Start menu and the
            taskbar, in the same frame and type as the main window's brand. */}
      <div className="dictionaryWindowTitle">
        <span aria-hidden="true" className="dictionaryWindowTitleIcon">
          <img alt="" draggable={false} src="/life-launcher-dictionary-icon.svg" />
        </span>
        <span className="dictionaryWindowTitleName">Life Launcher 辞書</span>
      </div>
      <div className="dictionaryWindowTitleActions">
        <button
          aria-busy={iconsReloading}
          aria-disabled={iconsReloading}
          aria-label="アイコンを読み込み直す"
          className="dictionaryWindowReloadIcons"
          onClick={() => void reloadAllIcons()}
          {...tip("アイコンを読み込み直す")}
          type="button"
        >
          <UiIcon name="refresh" size={16} />
        </button>
        <button
          aria-label="辞書の設定"
          className="dictionaryWindowSettings"
          onClick={openDictionarySettings}
          {...tip("辞書の設定")}
          type="button"
        >
          <UiIcon name="settings" size={16} />
        </button>
        <button
          aria-label={focusLocked ? "範囲外クリックで閉じる: オフ" : "範囲外クリックで閉じる: オン"}
          aria-pressed={focusLocked}
          className="dictionaryWindowLock"
          onClick={toggleFocusLock}
          {...tip(
            focusLocked
              ? "ロック中: 範囲外をクリックしても閉じません"
              : "ロック解除中: 範囲外クリックで閉じます",
          )}
          type="button"
        >
          <UiIcon name={focusLocked ? "lock" : "unlock"} size={16} />
        </button>
        <button
          aria-label="辞書ウィンドウを閉じる"
          className="dictionaryWindowClose"
          onClick={() => void hideWindow()}
          {...tip("閉じる")}
          type="button"
        >
          <UiIcon name="close" size={16} />
        </button>
      </div>
    </header>
  );
}

type DictionaryPageTabBarProps = {
  viewMode: DictionaryWindowLifecycle["viewMode"];
  changeViewMode: DictionaryWindowLifecycle["changeViewMode"];
  config: DictionaryWindowLifecycle["config"];
  setSelectedPageKey: DictionaryWindowLifecycle["setSelectedPageKey"];
  setFocusedPageKey: DictionaryWindowLifecycle["setFocusedPageKey"];
  searchQuery: DictionaryWindowLifecycle["searchQuery"];
  setSearchQuery: DictionaryWindowLifecycle["setSearchQuery"];
  setSelectedButtonId: DictionaryWindowLifecycle["setSelectedButtonId"];
  setFocusLayer: DictionaryWindowLifecycle["setFocusLayer"];
  searchCursorHere: DictionaryWindowLifecycle["searchCursorHere"];
  setSearchCursorHere: DictionaryWindowLifecycle["setSearchCursorHere"];
  lastFocusedButtonIdsRef: DictionaryWindowLifecycle["lastFocusedButtonIdsRef"];
  launchingButtonId: DictionaryWindowLifecycle["launchingButtonId"];
  tabRefs: DictionaryWindowLifecycle["tabRefs"];
  pageClickSuppressionRef: DictionaryWindowLifecycle["pageClickSuppressionRef"];
  pagePointerDrag: DictionaryWindowLifecycle["pagePointerDrag"];
  searchInputRef: DictionaryWindowLifecycle["searchInputRef"];
  dragPreview: DictionaryWindowLifecycle["dragPreview"];
  protectFocusForClick: DictionaryWindowLifecycle["protectFocusForClick"];
  focusPageAt: DictionaryFocusMoves["focusPageAt"];
  focusSearchFromTab: DictionaryFocusMoves["focusSearchFromTab"];
  overlayPages: NonNullable<AppConfig["overlayPages"]>;
  pageTabs: DictionaryPageTab[];
  effectiveSelectedPageKey: string;
  effectiveFocusedPageKey: string;
  parity: DictionaryItemActionsController;
  pageCounts: Map<string, number>;
  selectedButton: LauncherButton | null;
  selectedResultIndex: number;
  pressPageTab: (event: PointerEvent<HTMLButtonElement>, pageId: string) => void;
  movePageTab: (event: PointerEvent<HTMLButtonElement>) => void;
  releasePageTab: (event: PointerEvent<HTMLButtonElement>) => void;
  cancelPageTab: (pointerId: number) => void;
};

/** The page tabs and the search box under the title bar. */
export function DictionaryPageTabBar({
  viewMode,
  changeViewMode,
  config,
  setSelectedPageKey,
  setFocusedPageKey,
  searchQuery,
  setSearchQuery,
  setSelectedButtonId,
  setFocusLayer,
  searchCursorHere,
  setSearchCursorHere,
  lastFocusedButtonIdsRef,
  launchingButtonId,
  tabRefs,
  pageClickSuppressionRef,
  pagePointerDrag,
  searchInputRef,
  dragPreview,
  protectFocusForClick,
  focusPageAt,
  focusSearchFromTab,
  overlayPages,
  pageTabs,
  effectiveSelectedPageKey,
  effectiveFocusedPageKey,
  parity,
  pageCounts,
  selectedButton,
  selectedResultIndex,
  pressPageTab,
  movePageTab,
  releasePageTab,
  cancelPageTab,
}: DictionaryPageTabBarProps) {
  // v1.8.0 D1: a click into the search box shows only the caret; the yellow frame is for the
  // arrow keys (it comes back as soon as an arrow or Tab is pressed in the box).
  const [pointerFocus, setPointerFocus] = useState(false);
  return (
    <>
      {/* v1.8.0 D1: the add button sits outside the scrolling tabs, so it stays in view however
          many pages there are. */}
      <div className="dictionaryPageTabsRow">
        {/* V165 PR 3.8: layoutScroll so the sliding face stays right when the row is scrolled. */}
        <motion.div
          aria-label="辞書ページ"
          className="dictionaryPageTabs app-scrollbar"
          layoutScroll
          role="tablist"
        >
          {pageTabs.map((tab, index) => {
            const selected = tab.key === effectiveSelectedPageKey;
            const customPage = overlayPages.find((page) => overlayCustomPageKey(page.id) === tab.key);
            // V165 PR 4a.5: the fixed tabs carry their color in their own block.
            const fixedPageKey =
              tab.key === OVERLAY_ALL_PAGE_KEY
                ? ("all" as const)
                : tab.key === OVERLAY_UNCLASSIFIED_PAGE_KEY
                  ? ("unclassified" as const)
                  : null;
            const fixedPageColor = fixedPageKey
              ? (config?.overlayFixedPageColors?.[fixedPageKey] ?? null)
              : null;
            const tabColor = customPage ? (customPage.colorId ?? null) : fixedPageColor;
            const pageDragIsSource = Boolean(customPage && customPage.id === pagePointerDrag?.pageId);
            const pageDragIsTarget = Boolean(
              customPage && customPage.id === pagePointerDrag?.targetId,
            );
            return (
              <button
                aria-controls="dictionary-page-panel"
                aria-selected={selected}
                className={[
                  "dictionaryPageTab",
                  customPage ? "" : "dictionaryPageTab--fixed",
                  selected ? "dictionaryPageTab--selected" : "",
                  pageDragIsSource && pagePointerDrag?.dragging ? "dictionaryPageTab--dragging" : "",
                  dragPreview?.pageTargetKey === tab.key &&
                  tab.key !== effectiveSelectedPageKey &&
                  tab.key !== OVERLAY_ALL_PAGE_KEY
                    ? "dictionaryPageTab--tile-drop-target"
                    : "",
                  pageDragIsTarget
                    ? pagePointerDrag?.after
                      ? "dictionaryPageTab--drop-after"
                      : "dictionaryPageTab--drop-before"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                data-overlay-page-id={customPage?.id}
                data-overlay-page-key={tab.key}
                data-project-color={tabColor ?? undefined}
                id={"dictionary-page-tab-" + index}
                key={tab.key}
                onContextMenu={
                  customPage
                    ? (event) => parity.pageMenu(event, customPage)
                    : fixedPageKey
                      ? (event) => parity.fixedPageMenu(event, fixedPageKey, fixedPageColor)
                      : undefined
                }
                onLostPointerCapture={(event) => cancelPageTab(event.pointerId)}
                onPointerCancel={(event) => cancelPageTab(event.pointerId)}
                onPointerDown={customPage ? (event) => pressPageTab(event, customPage.id) : undefined}
                onPointerMove={customPage ? movePageTab : undefined}
                onPointerUp={customPage ? releasePageTab : undefined}
                onClick={(event) => {
                  if (customPage && pageClickSuppressionRef.current === customPage.id) {
                    event.preventDefault();
                    return;
                  }
                  setSelectedPageKey(tab.key);
                  setFocusedPageKey(tab.key);
                  setFocusLayer("page");
                  setSelectedButtonId(lastFocusedButtonIdsRef.current[tab.key] ?? null);
                }}
                onFocus={() => {
                  setFocusLayer("page");
                  setFocusedPageKey(tab.key);
                }}
                onKeyDown={(event) => {
                  if (customPage) {
                    parity.keyboardMenu(event, { kind: "page", page: customPage });
                    if (event.defaultPrevented) return;
                  } else if (fixedPageKey) {
                    parity.keyboardMenu(event, {
                      kind: "fixedPage",
                      fixedPageKey,
                      colorId: fixedPageColor,
                    });
                    if (event.defaultPrevented) return;
                  }
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    event.stopPropagation();
                    focusSearchFromTab();
                    return;
                  }
                  let nextIndex: number | null = null;
                  if (event.key === "ArrowRight") nextIndex = index + 1;
                  if (event.key === "ArrowLeft") nextIndex = index - 1;
                  if (event.key === "Home") nextIndex = 0;
                  if (event.key === "End") nextIndex = pageTabs.length - 1;
                  if (nextIndex === null) return;
                  event.preventDefault();
                  event.stopPropagation();
                  focusPageAt(nextIndex);
                }}
                ref={(node) => {
                  if (node) tabRefs.current.set(tab.key, node);
                  else tabRefs.current.delete(tab.key);
                }}
                role="tab"
                tabIndex={effectiveFocusedPageKey === tab.key ? 0 : -1}
                type="button"
              >
                {selected && (
                  <SlidingFace
                    className="dictionaryPageTabFace"
                    layoutId="dictionary-page-tab-face"
                  />
                )}
                {tabColor ? <span aria-hidden="true" className="dictionaryPageTabColorDot" /> : null}
                <span {...tip(tab.name, { overflow: true })}>{tab.name}</span>
                <small>{pageCounts.get(tab.key) ?? 0}</small>
              </button>
            );
          })}
        </motion.div>
        <button
          aria-label="辞書ページを追加"
          className="dictionaryPageTab dictionaryPageTab--add"
          onPointerDown={protectFocusForClick}
          onClick={() => parity.setPageDraft({ mode: "add", name: "" })}
          {...tip("辞書ページを追加")}
          type="button"
        >
          <UiIcon name="add" size={16} />
        </button>
      </div>
      <div className="dictionaryToolsRow">
        <label className="dictionarySearchField">
          <UiIcon name="search" size={16} />
          <input
            aria-activedescendant={
              searchQuery.trim() && selectedResultIndex >= 0 && !searchCursorHere
                ? "dictionary-search-result-" + selectedResultIndex
                : undefined
            }
            aria-busy={launchingButtonId !== null}
            aria-controls={searchQuery.trim() ? "dictionary-search-results" : undefined}
            aria-label="辞書を検索"
            autoComplete="off"
            className={
              searchCursorHere && !pointerFocus
                ? "dictionarySearchInput"
                : "dictionarySearchInput dictionarySearchInput--below"
            }
            onBlur={() => setPointerFocus(false)}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSelectedButtonId(null);
              // V165 PR 4a.11: typing chooses the first result, so the frame goes below.
              setSearchCursorHere(false);
            }}
            onPointerDown={() => {
              setSearchCursorHere(true);
              setPointerFocus(true);
            }}
            onKeyDown={(event) => {
              if (event.key.startsWith("Arrow") || event.key === "Tab") setPointerFocus(false);
              if (selectedButton)
                parity.keyboardMenu(event, { kind: "button", button: selectedButton });
            }}
            placeholder="名前や別名で検索"
            ref={searchInputRef}
            spellCheck={false}
            type="search"
            value={searchQuery}
          />
        </label>
        <div role="group" className="dictionaryModes" aria-label="表示形式">
          {(["tile", "list"] as const).map(mode => {
            const label = mode === "tile" ? "タイル表示" : "リスト表示";
            return (
              <button
                type="button"
                key={mode}
                aria-label={label}
                aria-pressed={viewMode === mode}
                {...tip(label)}
                onClick={() => {
                  setFocusLayer("item");
                  setSearchCursorHere(false);
                  searchInputRef.current?.focus({ preventScroll: true });
                  if (mode === viewMode) return;
                  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
                    changeViewMode(mode);
                    return;
                  }
                  // The browser snapshots only the results. Keep the search field and
                  // the real grid live, with a single set of keyboard and drag targets.
                  document.startViewTransition(() => flushSync(() => changeViewMode(mode)));
                }}
              >
                <UiIcon name={mode === "tile" ? "grid" : "list"} size={16} />
              </button>
            );
          })}
        </div>
        <button
          className="dictionaryRegister"
          type="button"
          aria-label="辞書に登録"
          {...tip("辞書に登録")}
          disabled={!config || launchingButtonId !== null}
          onClick={parity.createButton}
        >
          <UiIcon name="add" size={16} /><span>登録</span>
        </button>
      </div>
    </>
  );
}
