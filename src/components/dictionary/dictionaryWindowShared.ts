import type { LauncherAction, LauncherButton } from "../../types";

// The dictionary window's types, stored settings and small helpers (no React state).
export type DictionaryResizeDirection =
  "East" | "North" | "NorthEast" | "NorthWest" | "South" | "SouthEast" | "SouthWest" | "West";

export type DictionaryPageTab = {
  key: string;
  name: string;
};

export type DictionaryPagePointerDrag = {
  captureTarget: Element;
  pageId: string;
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
  targetId: string | null;
  after: boolean;
};
export type DictionaryTileDragPreview = {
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

export type DictionaryFocusLayer = "page" | "item";

export type DictionaryTileSize = "auto" | "tiny" | "small" | "medium" | "large";
export type DictionaryViewMode = "tile" | "list";

export type DictionaryTitlebarMenu = {
  x: number;
  y: number;
};

export type DictionaryReopenState = {
  activePageKey: string;
  focusedPageKey: string;
  focusLayer: DictionaryFocusLayer;
  focusedButtonId: string | null;
  lastFocusedButtonIds: Record<string, string>;
  scrollTop: number;
};

export const DICTIONARY_FOCUS_LOCK_STORAGE_KEY = "life-launcher.dictionary-focus-lock";
export const DICTIONARY_TILE_SIZE_STORAGE_KEY = "life-launcher.dictionary-tile-size";
export const DICTIONARY_VIEW_MODE_STORAGE_KEY = "life-launcher.dictionary-view-mode";
export const DICTIONARY_TILE_GHOST_OFFSET_PX = 10;
export const DICTIONARY_PAGE_HOVER_SWITCH_DELAY_MS = 240;

/** v1.8.0 D1: unlocked unless it was turned on (a new user is not met by a window that will not
    go away). The choice is kept once made. */
export function readDictionaryFocusLock(): boolean {
  try {
    return window.localStorage.getItem(DICTIONARY_FOCUS_LOCK_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function readDictionaryTileSize(): DictionaryTileSize {
  try {
    const value = window.localStorage.getItem(DICTIONARY_TILE_SIZE_STORAGE_KEY);
    return value === "tiny" || value === "small" || value === "medium" || value === "large" ? value : "auto";
  } catch {
    return "auto";
  }
}

export function readDictionaryViewMode(): DictionaryViewMode {
  try {
    return window.localStorage.getItem(DICTIONARY_VIEW_MODE_STORAGE_KEY) === "list"
      ? "list"
      : "tile";
  } catch {
    return "tile";
  }
}

export const resizeHandles: Array<{ direction: DictionaryResizeDirection; className: string }> = [
  { direction: "North", className: "dictionaryResizeHandle--north" },
  { direction: "NorthEast", className: "dictionaryResizeHandle--northEast" },
  { direction: "East", className: "dictionaryResizeHandle--east" },
  { direction: "SouthEast", className: "dictionaryResizeHandle--southEast" },
  { direction: "South", className: "dictionaryResizeHandle--south" },
  { direction: "SouthWest", className: "dictionaryResizeHandle--southWest" },
  { direction: "West", className: "dictionaryResizeHandle--west" },
  { direction: "NorthWest", className: "dictionaryResizeHandle--northWest" },
];

export function dictionaryPageDropTargetFromPoint(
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
export function actionValue(action: LauncherAction): string {
  if (action.type === "open_url") return action.payload.url;
  if (action.type === "open_shell_special") return "recycle_bin";
  return action.payload.path;
}

/** The destination line never shows command arguments or URL credentials/query strings. */
export function dictionaryDestination(button: LauncherButton) {
  const first = button.actions[0];
  if (!first) return "";
  let target = actionValue(first);
  if (first.type === "open_shell_special") target = "ごみ箱";
  if (first.type === "open_url") {
    try {
      const url = new URL(target);
      target = url.host ? url.host + (url.pathname === "/" ? "" : url.pathname) : url.protocol;
    } catch {
      target = "URL";
    }
  }
  return button.actions.length > 1 ? target + "　ほか" + (button.actions.length - 1) + "件" : target;
}

export function iconForAction(action: LauncherAction | undefined): string {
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

export function isSafeIconSourcePath(path: string): boolean {
  const cleanPath = path.trim();
  return Boolean(cleanPath) && !/^https?:\/\//i.test(cleanPath);
}

/** V165 PR 3.12: what an icon is made from; when it changes, that one icon is read again. */
export function iconSourceKey(button: LauncherButton): string {
  return JSON.stringify([button.iconSource ?? null, button.actions]);
}

/**
 * V165 PR 3.12: the cached icon keeps its file name, so a refreshed icon gets a new address
 * (the asset protocol ignores the query) or the window would keep showing the old picture.
 */
export function freshIconSource(source: string, version: number): string {
  return `${source}${source.includes("?") ? "&" : "?"}v=${version}`;
}

export function buttonHasIconCacheSource(button: LauncherButton): boolean {
  if (button.iconSource?.trim()) return isSafeIconSourcePath(button.iconSource);
  return button.actions.some((action) => {
    const value = actionValue(action).trim();
    if (!value) return false;
    return action.type === "open_url" ? /^https?:\/\//i.test(value) : true;
  });
}
