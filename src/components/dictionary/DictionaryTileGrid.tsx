import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { UiIcon } from "../UiIcon";
import { EmptyEntry, EmptyHint } from "../EmptyState";
import type { MouseEvent, PointerEvent } from "react";
import { DEFAULT_BUTTON_GROUP } from "../../constants";
import { getOverlayPageNameForButton, OVERLAY_ALL_PAGE_KEY } from "../../overlayPages";
import type { AppConfig, LauncherButton } from "../../types";
import { AnimatePresence, motion } from "motion/react";
import { springSnappy } from "../../motion";
import { tip } from "../../tooltip/tooltip";
import { dictionaryDestination, DictionaryPageTab } from "./dictionaryWindowShared";
import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";
import type { DictionaryFocusMoves } from "./useDictionaryKeyboardNav";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";

type DictionaryTileGridProps = {
  config: DictionaryWindowLifecycle["config"];
  configError: DictionaryWindowLifecycle["configError"];
  searchQuery: DictionaryWindowLifecycle["searchQuery"];
  setSelectedButtonId: DictionaryWindowLifecycle["setSelectedButtonId"];
  focusLayer: DictionaryWindowLifecycle["focusLayer"];
  searchCursorHere: DictionaryWindowLifecycle["searchCursorHere"];
  launchingButtonId: DictionaryWindowLifecycle["launchingButtonId"];
  viewMode: DictionaryWindowLifecycle["viewMode"];
  tileGridRef: DictionaryWindowLifecycle["tileGridRef"];
  tileItemRefs: DictionaryWindowLifecycle["tileItemRefs"];
  dictionaryBodyRef: DictionaryWindowLifecycle["dictionaryBodyRef"];
  dragPreview: DictionaryWindowLifecycle["dragPreview"];
  tilePointer: DictionaryWindowLifecycle["tilePointer"];
  rememberTileFocus: DictionaryFocusMoves["rememberTileFocus"];
  moveTileFocus: DictionaryFocusMoves["moveTileFocus"];
  overlayPages: NonNullable<AppConfig["overlayPages"]>;
  pageTabs: DictionaryPageTab[];
  effectiveSelectedPageKey: string;
  parity: DictionaryItemActionsController;
  selectedButtons: LauncherButton[];
  renderedPageButtons: LauncherButton[];
  tileDragActive: boolean;
  searchResults: LauncherButton[];
  effectiveSelectedButtonId: string | null;
  runButton: (
    button: LauncherButton | null | undefined,
    options?: { keepOpen?: boolean },
  ) => Promise<void>;
  cancelTilePointer: (pointerId?: number) => boolean;
  pressTile: (event: PointerEvent<HTMLButtonElement>, button: LauncherButton) => void;
  moveTile: (event: PointerEvent<HTMLElement>) => void;
  releaseTile: (event: PointerEvent<HTMLElement>) => void;
  clickTile: (event: MouseEvent<HTMLButtonElement>, button: LauncherButton) => void;
  renderButtonIcon: (button: LauncherButton, className?: string) => ReactElement;
};

/** The tab panel: the tiles of the chosen page, or the search results, or a state message. */
export function DictionaryTileGrid({
  config,
  configError,
  searchQuery,
  setSelectedButtonId,
  focusLayer,
  searchCursorHere,
  launchingButtonId,
  viewMode,
  tileGridRef,
  tileItemRefs,
  dictionaryBodyRef,
  dragPreview,
  tilePointer,
  rememberTileFocus,
  moveTileFocus,
  overlayPages,
  pageTabs,
  effectiveSelectedPageKey,
  parity,
  selectedButtons,
  renderedPageButtons,
  tileDragActive,
  searchResults,
  effectiveSelectedButtonId,
  runButton,
  cancelTilePointer,
  pressTile,
  moveTile,
  releaseTile,
  clickTile,
  renderButtonIcon,
}: DictionaryTileGridProps) {
  // Keep the same scroller and pointer capture across page and density changes.
  const previous = useRef({ page: effectiveSelectedPageKey, viewMode });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { page: effectiveSelectedPageKey, viewMode };
    const body = dictionaryBodyRef.current;
    if (!body || tileDragActive) return;
    if (before.viewMode !== viewMode) {
      body.querySelector(".dictionaryTile--selected, .dictionarySearchResult--selected")
        ?.scrollIntoView({ block: "nearest" });
      if (CSS.supports("selector(:active-view-transition)") &&
          document.documentElement.matches(":active-view-transition")) return;
    } else if (searchQuery.trim() || before.page === effectiveSelectedPageKey) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const transition = body.animate([{ opacity: 0.42 }, { opacity: 1 }], {
      duration: 165, easing: "cubic-bezier(.2,.78,.23,1)",
    });
    return () => transition.cancel();
  }, [dictionaryBodyRef, effectiveSelectedPageKey, searchQuery, tileDragActive, viewMode]);

  return (
    <>
    <div
      aria-labelledby={
        "dictionary-page-tab-" +
        Math.max(
          0,
          pageTabs.findIndex((tab) => tab.key === effectiveSelectedPageKey),
        )
      }
      className="dictionaryWindowBody app-scrollbar"
      id="dictionary-page-panel"
      ref={dictionaryBodyRef}
      role="tabpanel"
    >
      {config && configError ? (
        <div className="dictionaryWindowConfigWarning" role="status">
          辞書の更新を読み込めません: {configError}
        </div>
      ) : null}
      {!config ? (
        <div className="dictionaryWindowState" role="status">
          <span>
            {configError ? "辞書を読み込めません: " + configError : "辞書を読み込んでいます"}
          </span>
        </div>
      ) : searchQuery.trim() ? (
        searchResults.length > 0 ? (
          <div
            aria-label="全ページの検索結果"
            className={`dictionarySearchResults dictionarySearchResults--${viewMode}`}
            id="dictionary-search-results"
            role="listbox"
          >
            <p className="dictionarySearchScope">
              <span>全ページの検索結果</span>
              <small>{searchResults.length}件</small>
            </p>
            {searchResults.map((button, index) => {
              const selected = button.id === effectiveSelectedButtonId && !searchCursorHere;
              const groupName = button.group?.trim() || DEFAULT_BUTTON_GROUP;
              const pageName = getOverlayPageNameForButton(button, overlayPages);
              return (
                <button
                  aria-selected={selected}
                  className={[
                    "dictionarySearchResult",
                    `dictionarySearchResult--${viewMode}`,
                    selected ? "dictionarySearchResult--selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={launchingButtonId !== null}
                  id={"dictionary-search-result-" + index}
                  key={button.id}
                  onClick={(event) => void runButton(button, { keepOpen: event.ctrlKey })}
                  onContextMenu={(event) => parity.buttonMenu(event, button)}
                  onKeyDown={(event) => parity.keyboardMenu(event, { kind: "button", button })}
                  onMouseEnter={() => setSelectedButtonId(button.id)}
                  role="option"
                  tabIndex={-1}
                  {...tip(
                    button.aliases?.length ? `別名: ${button.aliases.join("、")}` : undefined,
                  )}
                  type="button"
                >
                  {/* P10-03 (D34): one band slides behind the selected result. */}
                  <AnimatePresence initial={false}>
                    {selected && (
                      <motion.span
                        animate={{ opacity: 1 }}
                        aria-hidden="true"
                        className="dictionarySearchHighlight"
                        exit={{ opacity: 0 }}
                        initial={{ opacity: 0 }}
                        key="highlight"
                        layoutId="dictionary-highlight"
                        transition={springSnappy}
                      />
                    )}
                  </AnimatePresence>
                  {renderButtonIcon(button, "dictionarySearchResultIcon")}
                  <span className="dictionarySearchResultCopy">
                    <strong>{button.label}</strong>
                    <small>
                      {pageName} ・ {groupName}
                      {button.description ? " ・ " + button.description : ""}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyHint icon="search" heading="一致する項目がありません"
            detail="検索語を変えるか、Escで検索を解除できます。" />
        )
      ) : selectedButtons.length > 0 || tileDragActive ? (
        <ul
          aria-label="辞書の登録項目"
          className="dictionaryTileGrid"
          onLostPointerCapture={(event) => cancelTilePointer(event.pointerId)}
          onPointerCancel={(event) => cancelTilePointer(event.pointerId)}
          onPointerMove={moveTile}
          onPointerUp={releaseTile}
          ref={tileGridRef}
        >
          {renderedPageButtons.map((button) => {
            const selected = button.id === effectiveSelectedButtonId;
            const keyboardFocused = focusLayer === "item" && selected && !searchCursorHere;
            const pointerPhase =
              tilePointer.buttonId === button.id ? tilePointer.phase.toLowerCase() : "idle";
            return (
              <li
                className={
                  dragPreview?.sourceId === button.id
                    ? "dictionaryTileItem dictionaryTileItem--placeholder"
                    : "dictionaryTileItem"
                }
                data-dictionary-button-id={button.id}
                key={button.id}
                ref={(node) => {
                  if (node) tileItemRefs.current.set(button.id, node);
                  else tileItemRefs.current.delete(button.id);
                }}
              >
                <button
                  aria-current={keyboardFocused ? "true" : undefined}
                  className={[
                    "dictionaryTile",
                    keyboardFocused ? "dictionaryTile--selected" : "",
                    dragPreview?.sourceId === button.id ? "dictionaryTile--placeholder" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-pointer-state={pointerPhase}
                  disabled={launchingButtonId !== null}
                  onClick={(event) => clickTile(event, button)}
                  onContextMenu={(event) => parity.buttonMenu(event, button)}
                  onFocus={() => rememberTileFocus(button.id)}
                  onKeyDown={(event) => {
                    parity.keyboardMenu(event, { kind: "button", button });
                    if (event.defaultPrevented) return;
                    // v1.8.0 D3: Ctrl+Enter opens it and leaves the dictionary open (the
                    // button's own Enter does not fire a click while Ctrl is held).
                    if (event.key === "Enter" && event.ctrlKey && !event.repeat) {
                      event.preventDefault();
                      event.stopPropagation();
                      void runButton(button, { keepOpen: true });
                      return;
                    }
                    const direction =
                      event.key === "ArrowLeft"
                        ? "left"
                        : event.key === "ArrowRight"
                          ? "right"
                          : event.key === "ArrowUp"
                            ? "up"
                            : event.key === "ArrowDown"
                              ? "down"
                              : null;
                    if (!direction) return;
                    event.preventDefault();
                    event.stopPropagation();
                    moveTileFocus(button.id, direction);
                  }}
                  onPointerDown={(event) => pressTile(event, button)}
                  tabIndex={selected ? 0 : -1}
                  type="button"
                >
                  {renderButtonIcon(button)}
                  {viewMode === "list" && (
                    <>
                      <small className="dictionaryListTarget" aria-hidden="true">
                        {dictionaryDestination(button)}
                      </small>
                      <small
                        className="dictionaryListPage"
                        data-project-color={button.overlayPageId
                          ? overlayPages.find(p => p.id === button.overlayPageId)?.colorId ?? undefined
                          : config.overlayFixedPageColors?.unclassified ?? undefined}
                        aria-hidden="true"
                      >
                        {getOverlayPageNameForButton(button, overlayPages)}
                      </small>
                    </>
                  )}
                  <span {...tip(button.label, { overflow: true })}>{button.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyEntry
          icon="grid"
          heading={effectiveSelectedPageKey === OVERLAY_ALL_PAGE_KEY ? "辞書に登録" : "このページに登録"}
          detail="ファイル・フォルダ・URLをドロップしても追加できます。"
          disabled={launchingButtonId !== null}
          onClick={parity.createButton}
        />
      )}
    </div>
    <DictionaryDestinationLine
      body={dictionaryBodyRef}
      buttons={searchQuery.trim() ? searchResults : selectedButtons}
      selectedId={effectiveSelectedButtonId}
    />
    </>
  );
}

// Keep hover previews local. Moving across a large grid must not redraw the grid or change Enter.
function DictionaryDestinationLine({ body, buttons, selectedId }: {
  body: DictionaryTileGridProps["dictionaryBodyRef"];
  buttons: LauncherButton[];
  selectedId: string | null;
}) {
  const [hoverId, setHoverId] = useState<string | null>(null);
  useEffect(() => {
    const node = body.current;
    if (!node) return;
    const clear = () => setHoverId(null);
    const preview = (event: globalThis.PointerEvent) => {
      const item = event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-dictionary-button-id]") : null;
      setHoverId(item?.dataset.dictionaryButtonId ?? null);
    };
    node.addEventListener("pointerover", preview);
    node.addEventListener("pointerleave", clear);
    window.addEventListener("keydown", clear);
    return () => {
      node.removeEventListener("pointerover", preview);
      node.removeEventListener("pointerleave", clear);
      window.removeEventListener("keydown", clear);
    };
  }, [body]);
  const item = (hoverId && buttons.find(b => b.id === hoverId)) || buttons.find(b => b.id === selectedId);
  const destination = item ? dictionaryDestination(item) : "";
  const action = item?.actions[0]?.type;
  const icon = action === "open_url" ? "link" : action === "open_folder" ? "folder"
    : action === "open_file" ? "fileText" : "grid";
  return (
    <div className="dictionaryDestination">
      {item && <>
        <UiIcon name={icon} size={16} />
        <span {...tip(destination, { overflow: true })}>{destination}</span>
      </>}
    </div>
  );
}
