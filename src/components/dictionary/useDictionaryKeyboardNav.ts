import { useCallback, useEffect } from "react";
import type { LauncherButton } from "../../types";
import { DictionaryPageTab } from "./dictionaryWindowShared";
import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";

type DictionaryFocusMovesInput = {
  setSelectedPageKey: DictionaryWindowLifecycle["setSelectedPageKey"];
  setFocusedPageKey: DictionaryWindowLifecycle["setFocusedPageKey"];
  selectedButtonId: DictionaryWindowLifecycle["selectedButtonId"];
  setSelectedButtonId: DictionaryWindowLifecycle["setSelectedButtonId"];
  setFocusLayer: DictionaryWindowLifecycle["setFocusLayer"];
  setSearchCursorHere: DictionaryWindowLifecycle["setSearchCursorHere"];
  lastFocusedButtonIdsRef: DictionaryWindowLifecycle["lastFocusedButtonIdsRef"];
  tabRefs: DictionaryWindowLifecycle["tabRefs"];
  searchInputRef: DictionaryWindowLifecycle["searchInputRef"];
  tileGridRef: DictionaryWindowLifecycle["tileGridRef"];
  tileItemRefs: DictionaryWindowLifecycle["tileItemRefs"];
  pageTabs: DictionaryPageTab[];
  effectiveSelectedPageKey: string;
  selectedButtons: LauncherButton[];
};

/** Moving the focus and the chosen item between the tabs, the search box and the tiles. */
export function useDictionaryFocusMoves({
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
}: DictionaryFocusMovesInput) {
  const selectPageAt = useCallback(
    (index: number, focusTab = false) => {
      if (pageTabs.length === 0) return;
      const normalizedIndex = (index + pageTabs.length) % pageTabs.length;
      const nextPage = pageTabs[normalizedIndex];
      if (!nextPage) return;
      setSelectedPageKey(nextPage.key);
      setFocusedPageKey(nextPage.key);
      // Ctrl+Tab keeps the caret in search. Show the item Enter would launch.
      const fromSearch = !focusTab && document.activeElement === searchInputRef.current;
      setFocusLayer(fromSearch ? "item" : "page");
      setSelectedButtonId(lastFocusedButtonIdsRef.current[nextPage.key] ?? null);
      if (fromSearch) {
        window.requestAnimationFrame(() => {
          tileGridRef.current?.querySelector(".dictionaryTile--selected")?.scrollIntoView({ block: "nearest" });
        });
      }
      if (focusTab) {
        window.requestAnimationFrame(() => tabRefs.current.get(nextPage.key)?.focus());
      }
    },
    [
      lastFocusedButtonIdsRef,
      pageTabs,
      searchInputRef,
      tileGridRef,
      setFocusLayer,
      setFocusedPageKey,
      setSelectedButtonId,
      setSelectedPageKey,
      tabRefs,
    ],
  );

  const selectPageByOffset = useCallback(
    (offset: -1 | 1, focusTab = false) => {
      const currentIndex = pageTabs.findIndex((tab) => tab.key === effectiveSelectedPageKey);
      selectPageAt(Math.max(0, currentIndex) + offset, focusTab);
    },
    [effectiveSelectedPageKey, pageTabs, selectPageAt],
  );

  const focusPageAt = useCallback(
    (index: number) => {
      if (pageTabs.length === 0) return;
      const normalizedIndex = (index + pageTabs.length) % pageTabs.length;
      const nextPage = pageTabs[normalizedIndex];
      if (!nextPage) return;
      setFocusedPageKey(nextPage.key);
      setFocusLayer("page");
      window.requestAnimationFrame(() => tabRefs.current.get(nextPage.key)?.focus());
    },
    [pageTabs, setFocusLayer, setFocusedPageKey, tabRefs],
  );

  const rememberTileFocus = useCallback(
    (buttonId: string) => {
      setFocusLayer("item");
      setSelectedButtonId(buttonId);
      lastFocusedButtonIdsRef.current[effectiveSelectedPageKey] = buttonId;
    },
    [effectiveSelectedPageKey, lastFocusedButtonIdsRef, setFocusLayer, setSelectedButtonId],
  );

  const focusTile = useCallback(
    (buttonId: string) => {
      rememberTileFocus(buttonId);
      setSearchCursorHere(false);
      window.requestAnimationFrame(() => {
        tileItemRefs.current
          .get(buttonId)
          ?.querySelector<HTMLButtonElement>(".dictionaryTile")
          ?.focus();
      });
    },
    [rememberTileFocus, setSearchCursorHere, tileItemRefs],
  );

  const focusFirstTile = useCallback(() => {
    const firstTile = tileGridRef.current?.querySelector<HTMLButtonElement>(".dictionaryTile");
    const buttonId = firstTile?.closest<HTMLElement>("[data-dictionary-button-id]")?.dataset
      .dictionaryButtonId;
    if (!firstTile || !buttonId) return false;
    rememberTileFocus(buttonId);
    firstTile.focus();
    return true;
  }, [rememberTileFocus, tileGridRef]);

  /** V165 PR 4a.10: down from a tab goes to the search box (it sits between the tabs and the
      tiles), with the page's last tile chosen again, so Enter or the arrows carry on from it. */
  const focusSearchFromTab = useCallback(() => {
    const remembered = lastFocusedButtonIdsRef.current[effectiveSelectedPageKey];
    const target =
      selectedButtons.find((button) => button.id === remembered) ??
      selectedButtons.find((button) => button.id === selectedButtonId) ??
      selectedButtons[0];
    if (target) rememberTileFocus(target.id);
    // V165 PR 4a.11: the frame is on the search box; down goes on to that tile.
    setSearchCursorHere(true);
    searchInputRef.current?.focus();
  }, [
    effectiveSelectedPageKey,
    lastFocusedButtonIdsRef,
    rememberTileFocus,
    searchInputRef,
    selectedButtonId,
    selectedButtons,
    setSearchCursorHere,
  ]);

  /** The tile next to `buttonId` on screen in that direction (by position, so rows follow the width). */
  const neighborTileId = useCallback(
    (buttonId: string, direction: "left" | "right" | "up" | "down"): string | null => {
      const current = tileItemRefs.current
        .get(buttonId)
        ?.querySelector<HTMLButtonElement>(".dictionaryTile");
      if (!current) return null;
      const currentRect = current.getBoundingClientRect();
      const currentCenter = {
        x: currentRect.left + currentRect.width / 2,
        y: currentRect.top + currentRect.height / 2,
      };
      const candidates = selectedButtons.flatMap((button) => {
        if (button.id === buttonId) return [];
        const element = tileItemRefs.current
          .get(button.id)
          ?.querySelector<HTMLButtonElement>(".dictionaryTile");
        if (!element) return [];
        const rect = element.getBoundingClientRect();
        const center = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
        const sameRow =
          Math.abs(center.y - currentCenter.y) <=
          Math.max(4, Math.min(rect.height, currentRect.height) * 0.4);
        const eligible =
          direction === "left"
            ? sameRow && center.x < currentCenter.x
            : direction === "right"
              ? sameRow && center.x > currentCenter.x
              : direction === "up"
                ? center.y < currentCenter.y
                : center.y > currentCenter.y;
        if (!eligible) return [];
        return [
          {
            button,
            crossDistance:
              direction === "left" || direction === "right"
                ? Math.abs(center.y - currentCenter.y)
                : Math.abs(center.x - currentCenter.x),
            primaryDistance:
              direction === "left" || direction === "right"
                ? Math.abs(center.x - currentCenter.x)
                : Math.abs(center.y - currentCenter.y),
          },
        ];
      });
      candidates.sort(
        (left, right) =>
          left.primaryDistance - right.primaryDistance || left.crossDistance - right.crossDistance,
      );
      return candidates[0]?.button.id ?? null;
    },
    [selectedButtons, tileItemRefs],
  );

  /** V165 PR 4a.10: the arrows go down tabs → search box → tiles and back up the same way
      (the search box sits between the tabs and the tiles). */
  const focusSelectedTab = useCallback(() => {
    setFocusLayer("page");
    setFocusedPageKey(effectiveSelectedPageKey);
    tabRefs.current.get(effectiveSelectedPageKey)?.focus();
  }, [effectiveSelectedPageKey, setFocusLayer, setFocusedPageKey, tabRefs]);

  const moveTileFocus = useCallback(
    (buttonId: string, direction: "left" | "right" | "up" | "down") => {
      if (!tileItemRefs.current.get(buttonId)?.querySelector(".dictionaryTile")) return;
      const next = neighborTileId(buttonId, direction);
      if (next) {
        focusTile(next);
      } else if (direction === "up") {
        // V165 PR 4a.10: up from the top row goes to the search box; this tile stays chosen.
        // V165 PR 4a.11: the frame moves to the search box; down comes back to this tile.
        rememberTileFocus(buttonId);
        setSearchCursorHere(true);
        searchInputRef.current?.focus();
      }
    },
    [
      focusTile,
      neighborTileId,
      rememberTileFocus,
      searchInputRef,
      setSearchCursorHere,
      tileItemRefs,
    ],
  );

  /** V165 PR 3.12: arrows in the empty search box move the chosen tile; the cursor stays put. */
  const selectTileFromSearch = useCallback(
    (buttonId: string, direction: "left" | "right" | "up" | "down") => {
      const next = tileItemRefs.current.get(buttonId)
        ? neighborTileId(buttonId, direction)
        : buttonId;
      if (!next) return;
      rememberTileFocus(next);
      tileItemRefs.current
        .get(next)
        ?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
    },
    [neighborTileId, rememberTileFocus, tileItemRefs],
  );

  return {
    selectPageByOffset,
    focusPageAt,
    rememberTileFocus,
    focusFirstTile,
    focusSearchFromTab,
    neighborTileId,
    focusSelectedTab,
    moveTileFocus,
    selectTileFromSearch,
  };
}

export type DictionaryFocusMoves = ReturnType<typeof useDictionaryFocusMoves>;

type DictionaryKeyboardNavInput = {
  searchQuery: DictionaryWindowLifecycle["searchQuery"];
  setSearchQuery: DictionaryWindowLifecycle["setSearchQuery"];
  selectedButtonId: DictionaryWindowLifecycle["selectedButtonId"];
  setSelectedButtonId: DictionaryWindowLifecycle["setSelectedButtonId"];
  searchCursorHere: DictionaryWindowLifecycle["searchCursorHere"];
  setSearchCursorHere: DictionaryWindowLifecycle["setSearchCursorHere"];
  searchInputRef: DictionaryWindowLifecycle["searchInputRef"];
  settingsOpen: DictionaryWindowLifecycle["settingsOpen"];
  titlebarMenu: DictionaryWindowLifecycle["titlebarMenu"];
  setTitlebarMenu: DictionaryWindowLifecycle["setTitlebarMenu"];
  settingsDialogRef: DictionaryWindowLifecycle["settingsDialogRef"];
  tilePointerRef: DictionaryWindowLifecycle["tilePointerRef"];
  tileItemRefs: DictionaryWindowLifecycle["tileItemRefs"];
  hideWindow: DictionaryWindowLifecycle["hideWindow"];
  closeDictionarySettings: DictionaryWindowLifecycle["closeDictionarySettings"];
  selectPageByOffset: DictionaryFocusMoves["selectPageByOffset"];
  focusFirstTile: DictionaryFocusMoves["focusFirstTile"];
  neighborTileId: DictionaryFocusMoves["neighborTileId"];
  focusSelectedTab: DictionaryFocusMoves["focusSelectedTab"];
  moveTileFocus: DictionaryFocusMoves["moveTileFocus"];
  selectTileFromSearch: DictionaryFocusMoves["selectTileFromSearch"];
  parity: DictionaryItemActionsController;
  selectedButtons: LauncherButton[];
  searchResults: LauncherButton[];
  effectiveSelectedButtonId: string | null;
  selectedButton: LauncherButton | null;
  selectedResultIndex: number;
  runButton: (
    button: LauncherButton | null | undefined,
    options?: { keepOpen?: boolean },
  ) => Promise<void>;
  cancelTilePointer: (pointerId?: number) => boolean;
};

/** The search box's focus and scroll, and the window's keys (arrows, Enter, Escape, Ctrl+Tab, typing). */
export function useDictionaryKeyboardNav({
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
}: DictionaryKeyboardNavInput) {
  // V165 PR 3.12: the empty search box keeps the cursor (it used to hand it to the first tile).
  // When the focus is lost to the page (a focused tile was removed), it goes to the search box.
  useEffect(() => {
    if (parity.blocking) return;
    const frame = window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [parity.blocking, searchInputRef, searchQuery, selectedButtons]);

  useEffect(() => {
    if (!searchQuery.trim() || selectedResultIndex < 0) return;
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById("dictionary-search-result-" + selectedResultIndex)
        ?.scrollIntoView({ behavior: "auto", block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [searchQuery, selectedResultIndex]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (settingsOpen) {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === "Tab") {
          const controls = Array.from(settingsDialogRef.current?.querySelectorAll<HTMLElement>(
            "button:enabled, input:enabled, select:enabled, a[href], [tabindex=\"0\"]",
          ) ?? []).filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0);
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          closeDictionarySettings();
        } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
          const target = event.target instanceof HTMLElement ? event.target : null;
          if (!target || target.matches('input, textarea, select, [contenteditable="true"]'))
            return;
          const group = target.closest(".dictionarySizeOptions, .dictionarySettingsActions");
          const scope =
            (event.key === "ArrowLeft" || event.key === "ArrowRight") && group
              ? group
              : settingsDialogRef.current;
          const buttons = Array.from(
            scope?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
          );
          const next =
            buttons[
              buttons.indexOf(target as HTMLButtonElement) +
                (event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1)
            ];
          if (next) {
            event.preventDefault();
            next.focus();
          }
        }
        return;
      }
      if (titlebarMenu) {
        if (event.key === "Escape") {
          event.preventDefault();
          setTitlebarMenu(null);
        }
        return;
      }
      if (event.key === "Escape" && cancelTilePointer()) {
        event.preventDefault();
        return;
      }
      if (
        (tilePointerRef.current.phase === "PRESSED" ||
          tilePointerRef.current.phase === "DRAGGING") &&
        event.key === "Tab" &&
        event.ctrlKey
      ) {
        event.preventDefault();
        return;
      }
      if (event.isComposing || parity.blocking || !document.hasFocus()) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const searchHasFocus = target === searchInputRef.current;
      const arrowDirection =
        event.key === "ArrowLeft"
          ? "left"
          : event.key === "ArrowRight"
            ? "right"
            : event.key === "ArrowUp"
              ? "up"
              : event.key === "ArrowDown"
                ? "down"
                : null;

      // V165 PR 4a.11: with the frame on the search box itself, up goes to the tab and down goes
      // back to the chosen tile / result (without moving it). Left and right stay in the box.
      if (searchHasFocus && searchCursorHere && arrowDirection) {
        if (arrowDirection === "up") {
          event.preventDefault();
          setSearchCursorHere(false);
          focusSelectedTab();
        } else if (arrowDirection === "down") {
          event.preventDefault();
          setSearchCursorHere(false);
        }
        return;
      }

      if (searchHasFocus && !searchQuery.trim() && arrowDirection) {
        event.preventDefault();
        // V165 PR 4a.10/4a.11: up with the chosen tile in the top row (or no tile) puts the frame
        // on the search box.
        if (
          arrowDirection === "up" &&
          (!effectiveSelectedButtonId ||
            (tileItemRefs.current.get(effectiveSelectedButtonId) &&
              !neighborTileId(effectiveSelectedButtonId, "up")))
        ) {
          setSearchCursorHere(true);
          return;
        }
        if (effectiveSelectedButtonId)
          selectTileFromSearch(effectiveSelectedButtonId, arrowDirection);
        return;
      }

      // V165 PR 4a.10/4a.11: up on the first result (or with no result) puts the frame on the
      // search box.
      if (
        searchHasFocus &&
        searchQuery.trim() &&
        arrowDirection === "up" &&
        selectedResultIndex <= 0
      ) {
        event.preventDefault();
        setSearchCursorHere(true);
        return;
      }

      if (
        searchHasFocus &&
        searchQuery.trim() &&
        (arrowDirection === "down" || arrowDirection === "up")
      ) {
        const nextIndex = Math.max(
          0,
          Math.min(
            searchResults.length - 1,
            selectedResultIndex + (arrowDirection === "down" ? 1 : -1),
          ),
        );
        const next = searchResults[nextIndex];
        if (next) {
          event.preventDefault();
          setSelectedButtonId(next.id);
        }
        return;
      }

      if (arrowDirection && target?.closest(".dictionaryWindowTitleActions")) {
        const buttons = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            ".dictionaryWindowTitleActions button:not(:disabled)",
          ),
        );
        const index = buttons.indexOf(target as HTMLButtonElement);
        const next =
          arrowDirection === "down"
            ? document.querySelector<HTMLButtonElement>('.dictionaryPageTabs [role="tab"]')
            : buttons[index + (arrowDirection === "right" ? 1 : -1)];
        if (next) {
          event.preventDefault();
          next.focus();
        }
        return;
      }

      if (
        arrowDirection &&
        !target?.closest("button, input, select, textarea, [contenteditable='true']")
      ) {
        event.preventDefault();
        if (selectedButtonId) moveTileFocus(selectedButtonId, arrowDirection);
        else focusFirstTile();
        return;
      }

      if (event.key === "Tab" && event.ctrlKey) {
        event.preventDefault();
        selectPageByOffset(event.shiftKey ? -1 : 1);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (searchQuery) {
          setSearchQuery("");
          setSelectedButtonId(null);
          searchInputRef.current?.focus();
        } else {
          void hideWindow({ instant: true });
        }
        return;
      }
      if (searchHasFocus && event.key === "Enter") {
        event.preventDefault();
        // V165 PR 4a.11: with the frame on the search box, nothing below is chosen to open.
        if (searchCursorHere) return;
        void runButton(selectedButton, { keepOpen: event.ctrlKey });
        return;
      }
      if (
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        event.key.length === 1 &&
        !target?.closest("button, input, select, textarea, [contenteditable='true']")
      ) {
        event.preventDefault();
        setSearchQuery((current) => current + event.key);
        setSelectedButtonId(null);
        setSearchCursorHere(false);
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    searchCursorHere,
    effectiveSelectedButtonId,
    focusFirstTile,
    focusSelectedTab,
    hideWindow,
    moveTileFocus,
    neighborTileId,
    selectTileFromSearch,
    runButton,
    searchQuery,
    searchResults,
    selectedResultIndex,
    selectPageByOffset,
    selectedButton,
    selectedButtonId,
    parity.blocking,
    cancelTilePointer,
    closeDictionarySettings,
    settingsOpen,
    titlebarMenu,
    tilePointerRef,
    searchInputRef,
    settingsDialogRef,
    setTitlebarMenu,
    setSearchCursorHere,
    tileItemRefs,
    setSelectedButtonId,
    setSearchQuery,
  ]);
}
