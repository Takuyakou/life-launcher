import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { MouseEvent, PointerEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BUTTON_GROUP } from "../../constants";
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
  announceDictionaryReady,
  setDictionaryMainLocked,
  hideDictionaryWindow,
  listenForDictionaryHidden,
  listenForDictionaryShown,
} from "../../dictionaryWindow";
import {
  getButtonsForOverlayPage,
  getOverlayPageCounts,
  getOverlayPageKeyForButton,
  getOverlayPageNameForButton,
  isOverlayPageKeyAvailable,
  OVERLAY_ALL_PAGE_KEY,
  OVERLAY_UNCLASSIFIED_PAGE_KEY,
  overlayCustomPageKey,
  overlayPageIdFromKey,
  searchOverlayButtons,
} from "../../overlayPages";
import {
  deleteButtonIconCache,
  ensureButtonIconCache,
  executeActions,
  listenForConfigChanges,
  loadConfig,
  notifyMainButtonIconsRefreshed,
} from "../../tauri";
import type { AppConfig, LauncherAction, LauncherButton } from "../../types";
import { useDictionaryFeatureParity } from "./DictionaryFeatureParity";
import { DictionaryFeatureParityUi } from "./DictionaryFeatureParityUi";
import { DictionaryTaskbarSetting } from "../DictionaryTaskbarSetting";
import { UiIcon } from "../UiIcon";
import { AnimatePresence, motion } from "motion/react";
import { SlidingFace } from "../SlidingFace";
import { springSnappy } from "../../motion";
import { tip } from "../../tooltip/tooltip";

type DictionaryResizeDirection =
  "East" | "North" | "NorthEast" | "NorthWest" | "South" | "SouthEast" | "SouthWest" | "West";

type DictionaryPageTab = {
  key: string;
  name: string;
};

type DictionaryPagePointerDrag = {
  pageId: string;
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
  targetId: string | null;
  after: boolean;
};
type DictionaryTileDragPreview = {
  sourceId: string;
  sourcePageKey: string;
  ids: string[];
  initialIds: string[];
  pointerX: number;
  pointerY: number;
  width: number;
  height: number;
  slots: Array<{ left: number; top: number; width: number; height: number }>;
  initialScrollTop: number;
  pageTargetKey: string | null;
};

type DictionaryFocusLayer = "page" | "item";

type DictionaryTileSize = "auto" | "small" | "medium" | "large";
type DictionaryViewMode = "tile" | "list";

type DictionaryTitlebarMenu = {
  x: number;
  y: number;
};

type DictionaryReopenState = {
  activePageKey: string;
  focusedPageKey: string;
  focusLayer: DictionaryFocusLayer;
  focusedButtonId: string | null;
  lastFocusedButtonIds: Record<string, string>;
  scrollTop: number;
};

let dictionaryReopenState: DictionaryReopenState | null = null;

const DICTIONARY_FOCUS_LOCK_STORAGE_KEY = "life-launcher.dictionary-focus-lock";
const DICTIONARY_TILE_SIZE_STORAGE_KEY = "life-launcher.dictionary-tile-size";
const DICTIONARY_VIEW_MODE_STORAGE_KEY = "life-launcher.dictionary-view-mode";
const DICTIONARY_TILE_GHOST_OFFSET_PX = 10;
const DICTIONARY_PAGE_HOVER_SWITCH_DELAY_MS = 240;

function readDictionaryFocusLock(): boolean {
  try {
    return window.localStorage.getItem(DICTIONARY_FOCUS_LOCK_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function readDictionaryTileSize(): DictionaryTileSize {
  try {
    const value = window.localStorage.getItem(DICTIONARY_TILE_SIZE_STORAGE_KEY);
    return value === "small" || value === "medium" || value === "large" ? value : "auto";
  } catch {
    return "auto";
  }
}

function readDictionaryViewMode(): DictionaryViewMode {
  try {
    return window.localStorage.getItem(DICTIONARY_VIEW_MODE_STORAGE_KEY) === "list"
      ? "list"
      : "tile";
  } catch {
    return "tile";
  }
}

const resizeHandles: Array<{ direction: DictionaryResizeDirection; className: string }> = [
  { direction: "North", className: "dictionaryResizeHandle--north" },
  { direction: "NorthEast", className: "dictionaryResizeHandle--northEast" },
  { direction: "East", className: "dictionaryResizeHandle--east" },
  { direction: "SouthEast", className: "dictionaryResizeHandle--southEast" },
  { direction: "South", className: "dictionaryResizeHandle--south" },
  { direction: "SouthWest", className: "dictionaryResizeHandle--southWest" },
  { direction: "West", className: "dictionaryResizeHandle--west" },
  { direction: "NorthWest", className: "dictionaryResizeHandle--northWest" },
];

function dictionaryPageDropTargetFromPoint(
  x: number,
  y: number,
  sourceId?: string,
): { targetId: string; after: boolean } | null {
  const tabs = Array.from(
    document.querySelectorAll<HTMLElement>(".dictionaryPageTab[data-overlay-page-id]"),
  ).flatMap((element) => {
    const targetId = element.dataset.overlayPageId;
    return targetId ? [{ element, rect: element.getBoundingClientRect(), targetId }] : [];
  });
  if (tabs.length === 0) return null;

  const top = Math.min(...tabs.map(({ rect }) => rect.top));
  const bottom = Math.max(...tabs.map(({ rect }) => rect.bottom));
  if (y < top - 8 || y > bottom + 8) return null;

  const target =
    tabs.find(({ rect }) => x >= rect.left && x <= rect.right) ??
    tabs.reduce((closest, candidate) =>
      Math.abs(x - (candidate.rect.left + candidate.rect.width / 2)) <
      Math.abs(x - (closest.rect.left + closest.rect.width / 2))
        ? candidate
        : closest,
    );
  const sourceIndex = sourceId ? tabs.findIndex((tab) => tab.targetId === sourceId) : -1;
  const targetIndex = tabs.findIndex((tab) => tab.targetId === target.targetId);
  return {
    targetId: target.targetId,
    after:
      sourceIndex >= 0 && targetIndex >= 0 && sourceIndex !== targetIndex
        ? sourceIndex < targetIndex
        : x >= target.rect.left + target.rect.width / 2,
  };
}
function actionValue(action: LauncherAction): string {
  if (action.type === "open_url") return action.payload.url;
  if (action.type === "open_shell_special") return "recycle_bin";
  return action.payload.path;
}

function iconForAction(action: LauncherAction | undefined): string {
  switch (action?.type) {
    case "open_app":
      return "▣";
    case "open_folder":
      return "□";
    case "open_url":
      return "↗";
    case "run_script":
      return ">";
    case "open_shell_special":
      return "♻";
    case "open_file":
    default:
      return "◇";
  }
}

function isSafeIconSourcePath(path: string): boolean {
  const cleanPath = path.trim();
  return Boolean(cleanPath) && !/^https?:\/\//i.test(cleanPath);
}

/** V165 PR 3.12: what an icon is made from; when it changes, that one icon is read again. */
function iconSourceKey(button: LauncherButton): string {
  return JSON.stringify([button.iconSource ?? null, button.actions]);
}

/**
 * V165 PR 3.12: the cached icon keeps its file name, so a refreshed icon gets a new address
 * (the asset protocol ignores the query) or the window would keep showing the old picture.
 */
function freshIconSource(source: string, version: number): string {
  return `${source}${source.includes("?") ? "&" : "?"}v=${version}`;
}

function buttonHasIconCacheSource(button: LauncherButton): boolean {
  if (button.iconSource?.trim()) return isSafeIconSourcePath(button.iconSource);
  return button.actions.some((action) => {
    const value = actionValue(action).trim();
    if (!value) return false;
    return action.type === "open_url" ? /^https?:\/\//i.test(value) : true;
  });
}

export function DictionaryWindow() {
  const dictionaryWindow = useMemo(() => (isTauri() ? getCurrentWindow() : null), []);
  const [config, setConfig] = useState<AppConfig | null>(null);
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
  const focusRestoreTimerRef = useRef<number | null>(null);
  const windowDragActiveRef = useRef(false);
  const dictionaryBlockingRef = useRef(false);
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

  const updateTilePointer = useCallback((next: DictionaryTilePointerState) => {
    tilePointerRef.current = next;
    setTilePointer(next);
  }, []);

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
  }, [updateTilePointer]);

  const scheduleTilePointerReset = useCallback(() => {
    if (tilePointerResetFrameRef.current !== null) {
      window.cancelAnimationFrame(tilePointerResetFrameRef.current);
    }
    tilePointerResetFrameRef.current = window.requestAnimationFrame(resetTilePointer);
  }, [resetTilePointer]);

  const hideWindow = useCallback(async () => {
    if (!dictionaryWindow) return;
    dictionaryReopenState = {
      activePageKey: selectedPageKey,
      focusedPageKey,
      focusLayer,
      focusedButtonId: focusLayer === "item" ? selectedButtonId : null,
      lastFocusedButtonIds: { ...lastFocusedButtonIdsRef.current },
      scrollTop: dictionaryBodyRef.current?.scrollTop ?? 0,
    };
    dictionaryVisibleRef.current = false;
    await hideDictionaryWindow();
  }, [dictionaryWindow, focusLayer, focusedPageKey, selectedButtonId, selectedPageKey]);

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

  const saveDictionarySettings = useCallback(() => {
    setTileSize(tileSizeDraft);
    setViewMode(viewModeDraft);
    try {
      window.localStorage.setItem(DICTIONARY_TILE_SIZE_STORAGE_KEY, tileSizeDraft);
      window.localStorage.setItem(DICTIONARY_VIEW_MODE_STORAGE_KEY, viewModeDraft);
    } catch {
      // Keep the preference for this window when storage is unavailable.
    }
    setSettingsOpen(false);
  }, [tileSizeDraft, viewModeDraft]);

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
      setConfigError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    if (!dictionaryWindow) return;

    document.title = "Life Launcher - Dictionary";
    let disposed = false;
    const unlistenPromise = dictionaryWindow.onCloseRequested((event) => {
      event.preventDefault();
      void hideWindow();
    });
    void announceDictionaryReady();

    return () => {
      disposed = true;
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryWindow, hideWindow]);

  useEffect(() => {
    if (!dictionaryWindow) return;
    let disposed = false;
    const restoreFocus = () => {
      if (focusRestoreTimerRef.current !== null) {
        window.clearTimeout(focusRestoreTimerRef.current);
      }
      focusRestoreTimerRef.current = window.setTimeout(() => {
        focusRestoreTimerRef.current = null;
        if (dictionaryVisibleRef.current) void dictionaryWindow.setFocus().catch(() => undefined);
      }, 0);
    };
    const unlistenPromise = dictionaryWindow.onFocusChanged(({ payload: focused }) => {
      if (focused || !dictionaryVisibleRef.current) return;
      if (windowDragActiveRef.current) return;
      if (focusProtectionRef.current || dictionaryBlockingRef.current) {
        restoreFocus();
        return;
      }
      if (!focusLockedRef.current) {
        void hideWindow();
      }
    });
    return () => {
      disposed = true;
      if (focusRestoreTimerRef.current !== null) {
        window.clearTimeout(focusRestoreTimerRef.current);
      }
      void unlistenPromise
        .then((unlisten) => {
          if (disposed) unlisten();
        })
        .catch(() => undefined);
    };
  }, [dictionaryWindow, hideWindow]);

  useEffect(() => {
    let reloadTimer: number | null = null;

    void refreshConfig();
    const unlistenPromise = listenForConfigChanges(() => {
      if (reloadTimer !== null) window.clearTimeout(reloadTimer);
      reloadTimer = window.setTimeout(() => void refreshConfig(), 250);
    });

    return () => {
      if (reloadTimer !== null) window.clearTimeout(reloadTimer);
      void unlistenPromise.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [refreshConfig]);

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
          setButtonIconSources((current) => {
            if (!source) {
              if (!(button.id in current)) return current;
              const next = { ...current };
              delete next[button.id];
              return next;
            }
            iconVersionRef.current += 1;
            return {
              ...current,
              [button.id]: refreshed ? freshIconSource(source, iconVersionRef.current) : source,
            };
          });
        });
    }
  }, [config]);

  // V165 PR 3.12: the ↻ button. Every item with an icon source is read again from its file,
  // app or site; the old picture stays until the new one arrives. The main window follows.
  const reloadAllIcons = useCallback(async () => {
    if (!config || iconsReloading) return;
    const targets = config.buttons.filter(buttonHasIconCacheSource);
    setIconsReloading(true);
    setIconReloadNote(null);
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
        if (button.showInOverlay === false) continue;
        iconKeysRef.current.set(button.id, iconSourceKey(button));
        if (source) next[button.id] = freshIconSource(source, version);
        else delete next[button.id];
      }
      return next;
    });
    await notifyMainButtonIconsRefreshed(targets.map((button) => button.id));
    const failed = results.filter((result) => !result.source).length;
    setIconReloadNote(failed > 0 ? `${failed}件のアイコンは読み込めませんでした` : null);
    setIconsReloading(false);
  }, [config, iconsReloading]);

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
  }, []);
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
    [effectiveSelectedPageKey, selectDictionaryPage],
  );
  // V165 PR 3.12: after a drop, the new (or already registered) item is selected and shown.
  const [pendingReveal, setPendingReveal] = useState<string | null>(null);
  const showRegisteredButton = useCallback((buttonId: string) => {
    setSearchQuery("");
    setPendingReveal(buttonId);
  }, []);
  const parity = useDictionaryFeatureParity({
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
  }, [config, effectiveSelectedPageKey, overlayPages, pendingReveal, searchQuery]);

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
  }, [displayedButtonIds, effectiveSelectedPageKey, focusLayer]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      tabRefs.current
        .get(effectiveSelectedPageKey)
        ?.scrollIntoView({ behavior: "auto", block: "nearest", inline: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [effectiveSelectedPageKey, pageTabs]);

  const selectPageAt = useCallback(
    (index: number, focusTab = false) => {
      if (pageTabs.length === 0) return;
      const normalizedIndex = (index + pageTabs.length) % pageTabs.length;
      const nextPage = pageTabs[normalizedIndex];
      if (!nextPage) return;
      setSelectedPageKey(nextPage.key);
      setFocusedPageKey(nextPage.key);
      setFocusLayer("page");
      setSelectedButtonId(lastFocusedButtonIdsRef.current[nextPage.key] ?? null);
      if (focusTab) {
        window.requestAnimationFrame(() => tabRefs.current.get(nextPage.key)?.focus());
      }
    },
    [pageTabs],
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
    [pageTabs],
  );

  const rememberTileFocus = useCallback(
    (buttonId: string) => {
      setFocusLayer("item");
      setSelectedButtonId(buttonId);
      lastFocusedButtonIdsRef.current[effectiveSelectedPageKey] = buttonId;
    },
    [effectiveSelectedPageKey],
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
    [rememberTileFocus],
  );

  const focusFirstTile = useCallback(() => {
    const firstTile = tileGridRef.current?.querySelector<HTMLButtonElement>(".dictionaryTile");
    const buttonId = firstTile?.closest<HTMLElement>("[data-dictionary-button-id]")?.dataset
      .dictionaryButtonId;
    if (!firstTile || !buttonId) return false;
    rememberTileFocus(buttonId);
    firstTile.focus();
    return true;
  }, [rememberTileFocus]);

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
  }, [effectiveSelectedPageKey, rememberTileFocus, selectedButtonId, selectedButtons]);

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
    [selectedButtons],
  );

  /** V165 PR 4a.10: the arrows go down tabs → search box → tiles and back up the same way
      (the search box sits between the tabs and the tiles). */
  const focusSelectedTab = useCallback(() => {
    setFocusLayer("page");
    setFocusedPageKey(effectiveSelectedPageKey);
    tabRefs.current.get(effectiveSelectedPageKey)?.focus();
  }, [effectiveSelectedPageKey]);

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
    [focusTile, neighborTileId, rememberTileFocus],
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
    [neighborTileId, rememberTileFocus],
  );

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
    [hideWindow],
  );

  const setDragPreviewCurrent = useCallback((next: DictionaryTileDragPreview | null) => {
    dragPreviewRef.current = next;
    setDragPreview(next);
  }, []);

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
    [],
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
      effectiveSelectedPageKey,
      pageTargetAtPointer,
      previewIdsAtPointer,
      schedulePageHoverSwitch,
      setDragPreviewCurrent,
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
  }, [dragPreview?.ids]);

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
  }, [tileDragActive, updateDragPreviewPosition]);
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
  }, [tileDragActive, updateDragPreviewPosition]);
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
    [scheduleTilePointerReset, updateTilePointer],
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
    [rememberTileFocus, resetTilePointer, searchQuery, updateTilePointer],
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
      effectiveSelectedPageKey,
      selectedButtons,
      setDragPreviewCurrent,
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
      effectiveSelectedPageKey,
      pageTargetAtPointer,
      parity,
      previewIdsAtPointer,
      config,
      resetTilePointer,
      runButton,
      updateTilePointer,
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
    [],
  );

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
  }, [pageTabs]);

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
    const unlistenPromise = listenForDictionaryShown(() => {
      dictionaryVisibleRef.current = true;
      enterFromRest();
      // V163-C4: every time the dictionary comes forward, tell the main window the lock state.
      void setDictionaryMainLocked(focusLockedRef.current);
      // V163-C8: read the config again first, then put the focus back — a re-render between the
      // two used to steal the focus from the search box. The focus is restored even on failure.
      void refreshConfig().finally(() => {
        if (!disposed) resetSearchAndFocus();
      });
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
  }, [dictionaryWindow, enterFromRest, refreshConfig, resetSearchAndFocus]);

  // V165 PR 3.8: wait faded after a hide; come back in on the show, a focus or the page turning
  // visible (the last two are only a safety net, so the window can never stay blank).
  useEffect(() => {
    let disposed = false;
    const unlistenHidden = listenForDictionaryHidden(() => setPresence("resting"));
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
      for (const pending of [unlistenHidden, unlistenFocus]) {
        void pending
          ?.then((unlisten) => {
            if (disposed) unlisten();
          })
          .catch(() => undefined);
      }
    };
  }, [dictionaryWindow, enterFromRest]);

  // V165 PR 3.12: the empty search box keeps the cursor (it used to hand it to the first tile).
  // When the focus is lost to the page (a focused tile was removed), it goes to the search box.
  useEffect(() => {
    if (parity.blocking) return;
    const frame = window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [parity.blocking, searchQuery, selectedButtons]);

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
        if (event.key === "Escape") {
          event.preventDefault();
          closeDictionarySettings();
        } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
          const target = event.target instanceof HTMLElement ? event.target : null;
          if (!target || target.matches('input, textarea, select, [contenteditable="true"]')) return;
          const group = target.closest('.dictionarySizeOptions, .dictionarySettingsActions');
          const scope = (event.key === "ArrowLeft" || event.key === "ArrowRight") && group
            ? group
            : settingsDialogRef.current;
          const buttons = Array.from(scope?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
          const next = buttons[buttons.indexOf(target as HTMLButtonElement) +
            (event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1)];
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
        if (effectiveSelectedButtonId) selectTileFromSearch(effectiveSelectedButtonId, arrowDirection);
        return;
      }

      // V165 PR 4a.10/4a.11: up on the first result (or with no result) puts the frame on the
      // search box.
      if (searchHasFocus && searchQuery.trim() && arrowDirection === "up" && selectedResultIndex <= 0) {
        event.preventDefault();
        setSearchCursorHere(true);
        return;
      }

      if (searchHasFocus && searchQuery.trim() && (arrowDirection === "down" || arrowDirection === "up")) {
        const nextIndex = Math.max(0, Math.min(searchResults.length - 1,
          selectedResultIndex + (arrowDirection === "down" ? 1 : -1)));
        const next = searchResults[nextIndex];
        if (next) {
          event.preventDefault();
          setSelectedButtonId(next.id);
        }
        return;
      }

      if (arrowDirection && target?.closest('.dictionaryWindowTitleActions')) {
        const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(
          '.dictionaryWindowTitleActions button:not(:disabled)',
        ));
        const index = buttons.indexOf(target as HTMLButtonElement);
        const next = arrowDirection === "down"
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
          void hideWindow();
        }
        return;
      }
      if (searchHasFocus && event.key === "Enter") {
        event.preventDefault();
        // V165 PR 4a.11: with the frame on the search box, nothing below is chosen to open.
        if (searchCursorHere) return;
        void runButton(selectedButton);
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
  ]);

  const setPageDragState = useCallback((next: DictionaryPagePointerDrag | null) => {
    pagePointerDragRef.current = next;
    setPagePointerDrag(next);
  }, []);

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
    [setPageDragState],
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
    [setPageDragState],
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
    [parity, protectFocusForClick, setPageDragState],
  );

  const cancelPageTab = useCallback(
    (pointerId: number) => {
      const current = pagePointerDragRef.current;
      if (!current || current.pointerId !== pointerId) return;
      protectFocusForClick();
      setPageDragState(null);
    },
    [protectFocusForClick, setPageDragState],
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
    [dictionaryWindow, protectFocusForClick],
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
            aria-label={
              focusLocked ? "範囲外クリックで閉じる: オフ" : "範囲外クリックで閉じる: オン"
            }
            aria-pressed={focusLocked}
            className="dictionaryWindowLock"
            onClick={toggleFocusLock}
            {...tip(focusLocked
                ? "ロック中: 範囲外をクリックしても閉じません"
                : "ロック解除中: 範囲外クリックで閉じます")}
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
      <section className="dictionaryWindowContent">
        <div aria-atomic="true" aria-live="polite" className="srOnly">
          {parity.reorderAnnouncement}
        </div>
        {/* V165 PR 3.8: layoutScroll so the sliding face stays right when the row is scrolled. */}
        <motion.div
          aria-label="辞書ページ"
          className="dictionaryPageTabs app-scrollbar"
          layoutScroll
          role="tablist"
        >
          {pageTabs.map((tab, index) => {
            const selected = tab.key === effectiveSelectedPageKey;
            const customPage = overlayPages.find(
              (page) => overlayCustomPageKey(page.id) === tab.key,
            );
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
            const pageDragIsSource = Boolean(
              customPage && customPage.id === pagePointerDrag?.pageId,
            );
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
                  pageDragIsSource && pagePointerDrag?.dragging
                    ? "dictionaryPageTab--dragging"
                    : "",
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
                onPointerDown={
                  customPage ? (event) => pressPageTab(event, customPage.id) : undefined
                }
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
                {tabColor ? (
                  <span aria-hidden="true" className="dictionaryPageTabColorDot" />
                ) : null}
                <span {...tip(tab.name, { overflow: true })}>{tab.name}</span>
                <small>{pageCounts.get(tab.key) ?? 0}</small>
              </button>
            );
          })}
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
        </motion.div>
        <label className="dictionarySearchField">
          <span className="dictionarySearchLabel">辞書を検索</span>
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
              searchCursorHere ? "dictionarySearchInput" : "dictionarySearchInput dictionarySearchInput--below"
            }
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setSelectedButtonId(null);
              // V165 PR 4a.11: typing chooses the first result, so the frame goes below.
              setSearchCursorHere(false);
            }}
            onPointerDown={() => setSearchCursorHere(true)}
            onKeyDown={(event) => {
              if (selectedButton)
                parity.keyboardMenu(event, { kind: "button", button: selectedButton });
            }}
            placeholder="ラベル・グループ・ページ・キーワードから検索"
            ref={searchInputRef}
            spellCheck={false}
            type="search"
            value={searchQuery}
          />
        </label>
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
          {parity.dragActive ? (
            <div className="dictionaryDropHint" role="status">
              ここにドロップして辞書へ登録
            </div>
          ) : null}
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
                      onClick={() => void runButton(button)}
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
              <div className="dictionaryWindowState">
                <strong>該当する項目がありません</strong>
                <span>検索語を変えてください。</span>
              </div>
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
                      <span {...tip(button.label, { overflow: true })}>{button.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="dictionaryWindowState">
              <strong>
                {effectiveSelectedPageKey === OVERLAY_ALL_PAGE_KEY
                  ? "まだ辞書に項目がありません"
                  : "このページには項目がありません"}
              </strong>
              <span>ファイル・フォルダ・URLをドロップして登録できます。</span>
            </div>
          )}
        </div>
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
      <DictionaryFeatureParityUi c={parity} />
    </main>
  );
}
