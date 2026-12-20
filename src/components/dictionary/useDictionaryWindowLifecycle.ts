import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useIconBatch } from "../../hooks/useIconBatch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IDLE_DICTIONARY_TILE_POINTER_STATE,
  type DictionaryTilePointerState,
} from "./dictionaryTilePointer";
import {
  announceDictionaryReady,
  setDictionaryMainLocked,
  hideDictionaryWindow,
  listenForDictionaryHidden,
  listenForDictionaryInstantShow,
  listenForDictionaryShown,
} from "../../dictionaryWindow";
import { OVERLAY_ALL_PAGE_KEY } from "../../overlayPages";
import {
  deleteButtonIconCache,
  ensureButtonIconCache,
  listenForConfigChanges,
  loadConfig,
  notifyMainButtonIconsRefreshed,
} from "../../tauri";
import type { AppConfig } from "../../types";
import {
  DictionaryPageTab,
  DictionaryPagePointerDrag,
  DictionaryTileDragPreview,
  DictionaryFocusLayer,
  DictionaryTileSize,
  DictionaryViewMode,
  DictionaryTitlebarMenu,
  DictionaryReopenState,
  DICTIONARY_FOCUS_LOCK_STORAGE_KEY,
  DICTIONARY_TILE_SIZE_STORAGE_KEY,
  DICTIONARY_VIEW_MODE_STORAGE_KEY,
  readDictionaryFocusLock,
  readDictionaryTileSize,
  readDictionaryViewMode,
  iconSourceKey,
  freshIconSource,
  buttonHasIconCacheSource,
} from "./dictionaryWindowShared";

let dictionaryReopenState: DictionaryReopenState | null = null;

/** The window's state, its Tauri events (close, focus, config changes), hiding it, focus protection,
    the dictionary settings and the icon cache. */
export function useDictionaryWindowLifecycle() {
  const dictionaryWindow = useMemo(() => (isTauri() ? getCurrentWindow() : null), []);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const [configError, setConfigError] = useState<string | null>(null);
  // V165 PR 3.8: the open motion. "resting" = faded while hidden (set after a hide, or when the
  // page is first drawn in the still-hidden window); the next show turns it into "entering".
  const [presence, setPresence] = useState<"shown" | "resting" | "entering">(() =>
    typeof document !== "undefined" && document.visibilityState === "hidden" ? "resting" : "shown",
  );
  const enterFromRest = useCallback(() => {
    setPresence((current) => (current === "resting" ? "entering" : current));
  }, []);
  const [selectedPageKey, setSelectedPageKey] = useState(OVERLAY_ALL_PAGE_KEY);
  const [focusedPageKey, setFocusedPageKey] = useState(OVERLAY_ALL_PAGE_KEY);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedButtonId, setSelectedButtonId] = useState<string | null>(null);
  const [focusLayer, setFocusLayer] = useState<DictionaryFocusLayer>("item");
  /** V165 PR 4a.11: while the cursor (the caret) is in the search box, the arrows put one yellow
      frame either on the search box itself (true) or on the chosen tile / result below it (false),
      never on both. */
  const [searchCursorHere, setSearchCursorHere] = useState(false);
  const lastFocusedButtonIdsRef = useRef<Record<string, string>>({});
  const [launchingButtonId, setLaunchingButtonId] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [buttonIconSources, setButtonIconSources] = useState<Record<string, string>>({});
  // V165 PR 3.12: the icon key each shown icon was read for, so a save reads only what changed.
  const iconKeysRef = useRef<Map<string, string>>(new Map());
  const iconVersionRef = useRef(0);
  const [iconsReloading, setIconsReloading] = useState(false);
  const [iconReloadNote, setIconReloadNote] = useState<string | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pagePointerDragRef = useRef<DictionaryPagePointerDrag | null>(null);
  const pageClickSuppressionRef = useRef<string | null>(null);
  const [pagePointerDrag, setPagePointerDrag] = useState<DictionaryPagePointerDrag | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchFocusFrameRef = useRef<number | null>(null);
  const launchInFlightRef = useRef(false);
  const dictionaryVisibleRef = useRef(false);
  const [focusLocked, setFocusLocked] = useState(readDictionaryFocusLock);
  const [tileSize, setTileSize] = useState<DictionaryTileSize>(readDictionaryTileSize);
  const [tileSizeDraft, setTileSizeDraft] = useState<DictionaryTileSize>(tileSize);
  const [viewMode, setViewMode] = useState<DictionaryViewMode>(readDictionaryViewMode);
  const [viewModeDraft, setViewModeDraft] = useState<DictionaryViewMode>(viewMode);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [titlebarMenu, setTitlebarMenu] = useState<DictionaryTitlebarMenu | null>(null);
  const settingsDialogRef = useRef<HTMLElement | null>(null);
  const focusLockedRef = useRef(focusLocked);
  const focusProtectionRef = useRef(false);
  const focusProtectionTimerRef = useRef<number | null>(null);
  const windowDragActiveRef = useRef(false);
  const dictionaryBlockingRef = useRef(false);
  // v1.8.0 D3: an item opened with Ctrl (or 「新しいウィンドウで開く」) leaves the dictionary open.
  // "armed" from the launch until the dictionary loses the focus (the opened window takes it):
  // that blur does not close it ("away"). Coming back to it, or the next press in it, ends this.
  const keepOpenRef = useRef<"idle" | "armed" | "away">("idle");
  const tilePointerRef = useRef<DictionaryTilePointerState>(IDLE_DICTIONARY_TILE_POINTER_STATE);
  const tilePointerTargetRef = useRef<HTMLElement | null>(null);
  const tileGridRef = useRef<HTMLUListElement | null>(null);
  const tilePointerResetFrameRef = useRef<number | null>(null);
  const tileItemRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const tileRectsBeforeRenderRef = useRef<Map<string, DOMRect> | null>(null);
  const dictionaryBodyRef = useRef<HTMLDivElement | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const pageHoverSwitchTimerRef = useRef<number | null>(null);
  const pageHoverSwitchTargetRef = useRef<string | null>(null);
  const dragPreviewRef = useRef<DictionaryTileDragPreview | null>(null);
  const dropInFlightRef = useRef(false);
  const [dragPreview, setDragPreview] = useState<DictionaryTileDragPreview | null>(null);
  const [tilePointer, setTilePointer] = useState<DictionaryTilePointerState>(
    IDLE_DICTIONARY_TILE_POINTER_STATE,
  );

  const rememberBeforeHide = useCallback(() => {
    dictionaryReopenState = {
      activePageKey: selectedPageKey,
      focusedPageKey,
      focusLayer,
      focusedButtonId: focusLayer === "item" ? selectedButtonId : null,
      lastFocusedButtonIds: { ...lastFocusedButtonIdsRef.current },
      scrollTop: dictionaryBodyRef.current?.scrollTop ?? 0,
    };
    dictionaryVisibleRef.current = false;
    keepOpenRef.current = "idle";
  }, [focusLayer, focusedPageKey, selectedButtonId, selectedPageKey]);
  const rememberBeforeHideRef = useRef(rememberBeforeHide);
  rememberBeforeHideRef.current = rememberBeforeHide;
  const hideWindow = useCallback(async (options?: { instant?: boolean }) => {
    if (!dictionaryWindow) return;
    rememberBeforeHide();
    await hideDictionaryWindow(options);
  }, [dictionaryWindow, rememberBeforeHide]);
  // v1.8.0 E3 (敵対的レビュー H-18): the window's listeners are put up once per window and call
  // the newest hide through this. Before, every change of the selection put them up again (and
  // told the main window "ready" again), with a gap in which a close or a focus change was lost.
  const hideWindowRef = useRef(hideWindow);
  hideWindowRef.current = hideWindow;

  const protectFocusForClick = useCallback(() => {
    if (focusProtectionTimerRef.current !== null) {
      window.clearTimeout(focusProtectionTimerRef.current);
    }
    focusProtectionRef.current = true;
    focusProtectionTimerRef.current = window.setTimeout(() => {
      focusProtectionTimerRef.current = null;
      focusProtectionRef.current = false;
    }, 750);
  }, []);

  const openDictionarySettings = useCallback(() => {
    setTitlebarMenu(null);
    setTileSizeDraft(tileSize);
    setViewModeDraft(viewMode);
    setSettingsOpen(true);
  }, [tileSize, viewMode]);

  const closeDictionarySettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const changeViewMode = useCallback((mode: DictionaryViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(DICTIONARY_VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // Still switch for this window when local storage is unavailable.
    }
  }, []);
  const saveDictionarySettings = useCallback(() => {
    setTileSize(tileSizeDraft);
    changeViewMode(viewModeDraft);
    try {
      window.localStorage.setItem(DICTIONARY_TILE_SIZE_STORAGE_KEY, tileSizeDraft);
    } catch {
      // Keep the preference for this window when storage is unavailable.
    }
    setSettingsOpen(false);
  }, [changeViewMode, tileSizeDraft, viewModeDraft]);

  useEffect(() => {
    if (!settingsOpen) return;
    const frame = window.requestAnimationFrame(() => {
      settingsDialogRef.current
        ?.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]')
        ?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!titlebarMenu) return;
    const dismiss = (event: globalThis.PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest(".dictionaryTitlebarMenu")) return;
      setTitlebarMenu(null);
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [titlebarMenu]);

  const toggleFocusLock = useCallback(() => {
    const next = !focusLockedRef.current;
    focusLockedRef.current = next;
    setFocusLocked(next);
    try {
      window.localStorage.setItem(DICTIONARY_FOCUS_LOCK_STORAGE_KEY, String(next));
    } catch {
      // The current window still keeps the selected state when storage is unavailable.
    }
    // V163-C4: the main window stops taking clicks and keys while the lock is on.
    void setDictionaryMainLocked(next);
  }, []);

  // V163-C8: read the config again (the main window may have saved it). When nothing changed the
  // current object is kept, so the tiles are not rebuilt for no reason (that used to drop the focus).
  const refreshConfig = useCallback(async () => {
    try {
      const response = await loadConfig();
      setConfig((current) =>
        current && JSON.stringify(current) === JSON.stringify(response.config)
          ? current
          : response.config,
      );
      setConfigError(response.error ?? null);
    } catch (error) {
      setConfigError((error instanceof Error ? error.message : String(error)) || "設定の読み込みに失敗しました");
    }
  }, []);

  useEffect(() => {
    if (!dictionaryWindow) return;

    document.title = "Life Launcher - Dictionary";
    let disposed = false;
    const unlistenPromise = dictionaryWindow.onCloseRequested((event) => {
      event.preventDefault();
      void hideWindowRef.current();
    });
    // The global shortcut hides from the main window. A locked dictionary skips blur-hide.
    const hidden = listenForDictionaryHidden(() => {
      if (disposed) return;
      if (dictionaryVisibleRef.current) rememberBeforeHideRef.current();
      setPresence("resting");
    });
    return () => {
      disposed = true;
      void hidden.then(unlisten => unlisten()).catch(() => undefined);
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryWindow]);

  useEffect(() => {
    const endKeepOpen = () => {
      keepOpenRef.current = "idle";
    };
    window.addEventListener("pointerdown", endKeepOpen, true);
    return () => window.removeEventListener("pointerdown", endKeepOpen, true);
  }, []);

  useEffect(() => {
    if (!dictionaryWindow) return;
    let disposed = false;
    const unlistenPromise = dictionaryWindow.onFocusChanged(({ payload: focused }) => {
      if (focused) {
        if (keepOpenRef.current === "away") keepOpenRef.current = "idle";
        return;
      }
      if (!dictionaryVisibleRef.current) return;
      if (windowDragActiveRef.current) return;
      if (keepOpenRef.current !== "idle") {
        keepOpenRef.current = "away";
        return;
      }
      // An app can take focus before executeActions returns. Let its result decide
      // whether to hide instantly or keep the dictionary open with an error.
      if (launchInFlightRef.current) return;
      if (focusProtectionRef.current || dictionaryBlockingRef.current) {
        // Keep the draft visible without bringing Windows focus back from another app.
        return;
      }
      if (!focusLockedRef.current) {
        void hideWindowRef.current();
      }
    });
    return () => {
      disposed = true;
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryWindow]);

  const initialLoadStarted = useRef(false);
  useEffect(() => {
    let disposed = false;
    let reloadTimer: number | null = null;

    // StrictMode can reinstall the listener while the first read is still running.
    if (!initialLoadStarted.current) {
      initialLoadStarted.current = true;
      void refreshConfig();
    }
    const unlistenPromise = listenForConfigChanges(() => {
      if (disposed) return;
      if (reloadTimer !== null) window.clearTimeout(reloadTimer);
      reloadTimer = window.setTimeout(() => void refreshConfig(), 250);
    });

    return () => {
      disposed = true;
      if (reloadTimer !== null) window.clearTimeout(reloadTimer);
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [refreshConfig]);

  // Let the main window show the dictionary only after React has committed the tiles,
  // empty state or error. Hidden WebViews may suspend animation frames.
  const initialViewReady = config !== null || configError !== null;
  useEffect(() => {
    if (dictionaryWindow && initialViewReady) void announceDictionaryReady();
  }, [dictionaryWindow, initialViewReady]);

  const queueIcon = useIconBatch(setButtonIconSources);
  // V165 PR 3.12: a save (delete, reorder, rename, ...) keeps every icon on screen. Only a new
  // item, or one whose target or icon changed, is read; a removed item just drops its icon.
  useEffect(() => {
    if (!config) return;
    const visibleButtons = config.buttons.filter(
      (button) => button.showInOverlay !== false && buttonHasIconCacheSource(button),
    );
    const visibleIds = new Set(visibleButtons.map((button) => button.id));
    const keys = iconKeysRef.current;
    for (const id of Array.from(keys.keys())) {
      if (!visibleIds.has(id)) keys.delete(id);
    }
    setButtonIconSources((current) => {
      const kept = Object.entries(current).filter(([id]) => visibleIds.has(id));
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept);
    });

    const changed = visibleButtons.flatMap((button) => {
      const key = iconSourceKey(button);
      const previous = keys.get(button.id);
      if (previous === key) return [];
      keys.set(button.id, key);
      return [{ button, key, refreshed: previous !== undefined }];
    });
    for (const { button, key, refreshed } of changed) {
      void ensureButtonIconCache(button)
        .catch(() => null)
        .then((source) => {
          if (keys.get(button.id) !== key) return;
          const icon = source && refreshed ? freshIconSource(source, ++iconVersionRef.current) : source;
          queueIcon(button.id, icon, () => keys.get(button.id) === key);
        });
    }
  }, [config, queueIcon]);

  // V165 PR 3.12: the ↻ button. Every item with an icon source is read again from its file,
  // app or site; the old picture stays until the new one arrives. The main window follows.
  const reloadAllIcons = useCallback(async () => {
    if (!config || iconsReloading) return;
    const targets = config.buttons.filter(buttonHasIconCacheSource);
    setIconsReloading(true);
    setIconReloadNote(null);
    // v1.8.0 E3 (敵対的レビュー M-10): the ↻ button comes back even when a step below fails.
    try {
      const results = await Promise.all(
        targets.map(async (button) => {
          try {
            await deleteButtonIconCache(button.id);
            return { button, source: await ensureButtonIconCache(button) };
          } catch {
            return { button, source: null };
          }
        }),
      );
      iconVersionRef.current += 1;
      const version = iconVersionRef.current;
      setButtonIconSources((current) => {
        const next = { ...current };
        for (const { button, source } of results) {
          const latest = configRef.current?.buttons.find(item => item.id === button.id);
          if (!latest || latest.showInOverlay === false || iconSourceKey(latest) !== iconSourceKey(button)) continue;
          iconKeysRef.current.set(button.id, iconSourceKey(button));
          if (source) next[button.id] = freshIconSource(source, version);
          else delete next[button.id];
        }
        return next;
      });
      await notifyMainButtonIconsRefreshed(targets.map((button) => button.id));
      const failed = results.filter((result) => !result.source).length;
      setIconReloadNote(failed > 0 ? `${failed}件のアイコンは読み込めませんでした` : null);
    } catch (error) {
      setIconReloadNote(
        `アイコンを読み込み直せませんでした: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setIconsReloading(false);
    }
  }, [config, iconsReloading]);

  return {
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
    focusProtectionRef,
    focusProtectionTimerRef,
    windowDragActiveRef,
    dictionaryBlockingRef,
    keepOpenRef,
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
  };
}

export type DictionaryWindowLifecycle = ReturnType<typeof useDictionaryWindowLifecycle>;

type DictionaryShowAndHideInput = {
  dictionaryWindow: DictionaryWindowLifecycle["dictionaryWindow"];
  setPresence: DictionaryWindowLifecycle["setPresence"];
  enterFromRest: DictionaryWindowLifecycle["enterFromRest"];
  setSelectedPageKey: DictionaryWindowLifecycle["setSelectedPageKey"];
  setFocusedPageKey: DictionaryWindowLifecycle["setFocusedPageKey"];
  setSearchQuery: DictionaryWindowLifecycle["setSearchQuery"];
  setSelectedButtonId: DictionaryWindowLifecycle["setSelectedButtonId"];
  setFocusLayer: DictionaryWindowLifecycle["setFocusLayer"];
  setSearchCursorHere: DictionaryWindowLifecycle["setSearchCursorHere"];
  lastFocusedButtonIdsRef: DictionaryWindowLifecycle["lastFocusedButtonIdsRef"];
  setLaunchError: DictionaryWindowLifecycle["setLaunchError"];
  setIconReloadNote: DictionaryWindowLifecycle["setIconReloadNote"];
  searchInputRef: DictionaryWindowLifecycle["searchInputRef"];
  searchFocusFrameRef: DictionaryWindowLifecycle["searchFocusFrameRef"];
  dictionaryVisibleRef: DictionaryWindowLifecycle["dictionaryVisibleRef"];
  focusLockedRef: DictionaryWindowLifecycle["focusLockedRef"];
  keepOpenRef: DictionaryWindowLifecycle["keepOpenRef"];
  dictionaryBodyRef: DictionaryWindowLifecycle["dictionaryBodyRef"];
  refreshConfig: DictionaryWindowLifecycle["refreshConfig"];
  pageTabs: DictionaryPageTab[];
};

/** Showing the window again (search box, page, chosen item and scroll come back) and the fade
    after a hide. */
export function useDictionaryShowAndHide({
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
}: DictionaryShowAndHideInput) {
  const resetSearchAndFocus = useCallback(() => {
    const saved = dictionaryReopenState;
    setSearchQuery("");
    setLaunchError(null);
    setIconReloadNote(null);
    if (searchFocusFrameRef.current !== null) {
      window.cancelAnimationFrame(searchFocusFrameRef.current);
    }

    // V165 PR 3.12: the cursor always starts in the search box, so typing works with Japanese
    // input on from the first key (a focused tile cannot take IME input, and the first letter came
    // out half-width). The page, the chosen item (its frame) and the scroll come back as before;
    // arrows and Enter work from the search box.
    const focusSearch = () => searchInputRef.current?.focus();
    setFocusLayer("item");
    setSearchCursorHere(false);
    if (!saved) {
      setSelectedButtonId(null);
      searchFocusFrameRef.current = window.requestAnimationFrame(() => {
        searchFocusFrameRef.current = null;
        focusSearch();
      });
      return;
    }

    const activePageKey = pageTabs.some((tab) => tab.key === saved.activePageKey)
      ? saved.activePageKey
      : OVERLAY_ALL_PAGE_KEY;
    lastFocusedButtonIdsRef.current = { ...saved.lastFocusedButtonIds };
    const rememberedButtonId =
      saved.focusedButtonId ?? saved.lastFocusedButtonIds[activePageKey] ?? null;
    setSelectedPageKey(activePageKey);
    setFocusedPageKey(activePageKey);
    setSelectedButtonId(rememberedButtonId);

    searchFocusFrameRef.current = window.requestAnimationFrame(() => {
      searchFocusFrameRef.current = window.requestAnimationFrame(() => {
        searchFocusFrameRef.current = null;
        focusSearch();
        if (dictionaryBodyRef.current) {
          dictionaryBodyRef.current.scrollTop = saved.scrollTop;
        }
      });
    });
  }, [
    dictionaryBodyRef,
    lastFocusedButtonIdsRef,
    pageTabs,
    searchFocusFrameRef,
    searchInputRef,
    setFocusLayer,
    setFocusedPageKey,
    setIconReloadNote,
    setLaunchError,
    setSearchCursorHere,
    setSearchQuery,
    setSelectedButtonId,
    setSelectedPageKey,
  ]);

  useEffect(() => {
    if (!dictionaryWindow) {
      resetSearchAndFocus();
      return () => {
        if (searchFocusFrameRef.current !== null) {
          window.cancelAnimationFrame(searchFocusFrameRef.current);
        }
      };
    }

    let disposed = false;
    const unlistenPromise = listenForDictionaryShown((initial) => {
      if (disposed) return;
      const reopening = !dictionaryVisibleRef.current;
      dictionaryVisibleRef.current = true;
      keepOpenRef.current = "idle";
      enterFromRest();
      // V163-C4: every time the dictionary comes forward, tell the main window the lock state.
      void setDictionaryMainLocked(focusLockedRef.current);
      // Restore immediately so the reload cannot clear newly typed text or interrupt IME.
      if (reopening) resetSearchAndFocus();
      // Only the newly created window has just read the config before it was shown.
      if (!initial) void refreshConfig();
    });
    return () => {
      disposed = true;
      if (searchFocusFrameRef.current !== null) {
        window.cancelAnimationFrame(searchFocusFrameRef.current);
      }
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [
    dictionaryVisibleRef,
    dictionaryWindow,
    enterFromRest,
    focusLockedRef,
    keepOpenRef,
    refreshConfig,
    resetSearchAndFocus,
    searchFocusFrameRef,
  ]);

  // V165 PR 3.8: wait faded after a hide; come back in on the show, a focus or the page turning
  // visible (the last two are only a safety net, so the window can never stay blank).
  useEffect(() => {
    let disposed = false;
    // v1.8.0 D4: the shortcut key — the page is already there when the window comes out.
    const unlistenInstant = listenForDictionaryInstantShow(() => setPresence("shown"));
    const unlistenFocus = dictionaryWindow?.onFocusChanged(({ payload: focused }) => {
      if (focused) enterFromRest();
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") enterFromRest();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      for (const pending of [unlistenInstant, unlistenFocus]) {
        void pending
          ?.then((unlisten) => {
            if (disposed) unlisten();
          })
          .catch(() => undefined);
      }
    };
  }, [dictionaryWindow, enterFromRest, setPresence]);
}
