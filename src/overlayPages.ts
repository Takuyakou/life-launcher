import type { LauncherAction, LauncherButton, OverlayPage } from "./types";
import { DEFAULT_BUTTON_GROUP } from "./constants";
import { normalizeForSearch } from "./searchMatch";

export const OVERLAY_ALL_PAGE_KEY = "fixed:all";
export const OVERLAY_UNCLASSIFIED_PAGE_KEY = "fixed:unclassified";
const OVERLAY_CUSTOM_PAGE_PREFIX = "custom:";

export function orderOverlayButtons(
  buttons: LauncherButton[],
  dictionaryOrder?: string[],
): LauncherButton[] {
  if (!dictionaryOrder) return buttons.filter((button) => button.showInOverlay !== false);

  const buttonsById = new Map(buttons.map((button) => [button.id, button]));
  const ordered: LauncherButton[] = [];
  const seen = new Set<string>();

  for (const id of dictionaryOrder) {
    const button = buttonsById.get(id);
    if (button && button.showInOverlay !== false && !seen.has(id)) {
      ordered.push(button);
      seen.add(id);
    }
  }

  for (const button of buttons) {
    if (button.showInOverlay !== false && !seen.has(button.id)) {
      ordered.push(button);
      seen.add(button.id);
    }
  }

  return ordered;
}

export function overlayCustomPageKey(pageId: string): string {
  return `${OVERLAY_CUSTOM_PAGE_PREFIX}${pageId}`;
}

export function overlayPageIdFromKey(pageKey: string): string | null {
  return pageKey.startsWith(OVERLAY_CUSTOM_PAGE_PREFIX)
    ? pageKey.slice(OVERLAY_CUSTOM_PAGE_PREFIX.length)
    : null;
}

export function getOverlayPageKeyForButton(
  button: LauncherButton,
  overlayPages: OverlayPage[],
): string {
  const pageId = button.overlayPageId?.trim();
  return pageId && overlayPages.some((page) => page.id === pageId)
    ? overlayCustomPageKey(pageId)
    : OVERLAY_UNCLASSIFIED_PAGE_KEY;
}

export function getOverlayPageNameForButton(
  button: LauncherButton,
  overlayPages: OverlayPage[],
): string {
  const pageId = button.overlayPageId?.trim();
  return overlayPages.find((page) => page.id === pageId)?.name ?? "未分類";
}

/**
 * V165 PR 3.12: what an item opens, as words a person might type — the file or folder name for
 * a path ("Suno.lnk", "やる事"), and the site and page for a link ("suno.com/create").
 */
function searchableTargets(action: LauncherAction): string[] {
  if (action.type === "open_shell_special") return [];
  if (action.type === "open_url") {
    try {
      const url = new URL(action.payload.url);
      return [url.hostname.replace(/^www\./i, "") + url.pathname.replace(/\/$/, "")];
    } catch {
      return [action.payload.url];
    }
  }
  const name = action.payload.path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  return name ? [name] : [];
}

/**
 * Dictionary search (also the buttons in the main search). V165 PR 3.12:
 * - The same comparison as the main search: case, full/half width and hiragana/katakana are equal.
 * - Words split by spaces must all be found ("music fl").
 * - Also finds the file name or site the item opens.
 * - Best first, because Enter opens the first result: the whole query as the label, then at the
 *   start of the label, then at the start of a word in it, then at the start of an alias, then
 *   every word inside the label, then the rest. Ties keep the dictionary order.
 */
export function searchOverlayButtons(
  buttons: LauncherButton[],
  overlayPages: OverlayPage[],
  query: string,
  dictionaryOrder?: string[],
  options?: { includeSidebarOnly?: boolean },
): LauncherButton[] {
  const visibleButtons = orderOverlayButtons(buttons, dictionaryOrder);
  // The main window's search also finds buttons that are only in the sidebar (not in the dictionary).
  if (options?.includeSidebarOnly) {
    visibleButtons.push(
      ...buttons.filter((button) => button.showInOverlay === false && button.showInSidebar !== false),
    );
  }
  const words = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (!words.length) return visibleButtons;
  const whole = words.join(" ");

  const found: Array<{ button: LauncherButton; rank: number; order: number }> = [];
  visibleButtons.forEach((button, order) => {
    const label = normalizeForSearch(button.label);
    const aliases = (button.aliases ?? []).map(normalizeForSearch);
    const values = [
      label,
      ...aliases,
      normalizeForSearch(button.group?.trim() || DEFAULT_BUTTON_GROUP),
      normalizeForSearch(getOverlayPageNameForButton(button, overlayPages)),
      normalizeForSearch(button.description ?? ""),
      ...button.actions.flatMap(searchableTargets).map(normalizeForSearch),
    ];
    if (!words.every((word) => values.some((value) => value.includes(word)))) return;
    const rank =
      label === whole
        ? 0
        : label.startsWith(whole)
          ? 1
          : label.split(/[\s_\-.・]+/).some((part) => part.startsWith(whole))
            ? 2
            : aliases.some((alias) => alias.startsWith(whole))
              ? 3
              : words.every((word) => label.includes(word))
                ? 4
                : 5;
    found.push({ button, rank, order });
  });
  return found
    .sort((left, right) => left.rank - right.rank || left.order - right.order)
    .map((entry) => entry.button);
}

export function getButtonsForOverlayPage(
  buttons: LauncherButton[],
  pageKey: string,
  overlayPages: OverlayPage[],
  dictionaryOrder?: string[],
): LauncherButton[] {
  const visibleButtons = orderOverlayButtons(buttons, dictionaryOrder);
  if (pageKey === OVERLAY_ALL_PAGE_KEY) return visibleButtons;
  return visibleButtons.filter(
    (button) => getOverlayPageKeyForButton(button, overlayPages) === pageKey,
  );
}

export function getOverlayPageCounts(
  buttons: LauncherButton[],
  overlayPages: OverlayPage[],
): Map<string, number> {
  const counts = new Map<string, number>([
    [OVERLAY_ALL_PAGE_KEY, 0],
    [OVERLAY_UNCLASSIFIED_PAGE_KEY, 0],
    ...overlayPages.map((page) => [overlayCustomPageKey(page.id), 0] as const),
  ]);

  for (const button of buttons) {
    if (button.showInOverlay === false) continue;
    counts.set(OVERLAY_ALL_PAGE_KEY, (counts.get(OVERLAY_ALL_PAGE_KEY) ?? 0) + 1);
    const pageKey = getOverlayPageKeyForButton(button, overlayPages);
    counts.set(pageKey, (counts.get(pageKey) ?? 0) + 1);
  }

  return counts;
}

export function isOverlayPageKeyAvailable(pageKey: string, overlayPages: OverlayPage[]): boolean {
  if (pageKey === OVERLAY_ALL_PAGE_KEY || pageKey === OVERLAY_UNCLASSIFIED_PAGE_KEY) return true;
  const pageId = overlayPageIdFromKey(pageKey);
  return pageId !== null && overlayPages.some((page) => page.id === pageId);
}

export function getOverlayDropPageId(
  pageKey: string,
  overlayPages: OverlayPage[],
  overlayOpen: boolean,
  searchActive: boolean,
): string | null {
  if (!overlayOpen || searchActive) return null;
  const pageId = overlayPageIdFromKey(pageKey);
  return pageId && overlayPages.some((page) => page.id === pageId) ? pageId : null;
}

/**
 * v1.8.0 D2: the dictionary page with the same name as a sidebar group (case and outer spaces do
 * not matter), so an item put in that group lands on that page too. None for 未分類.
 */
export function overlayPageIdForGroup(
  overlayPages: OverlayPage[] | undefined,
  group: string,
): string | null {
  const name = group.trim().toLocaleLowerCase();
  if (!name) return null;
  return overlayPages?.find((page) => page.name.trim().toLocaleLowerCase() === name)?.id ?? null;
}

/**
 * v1.8.0 D2: the page to keep when the group of an item changes in a dialog. Unless the page was
 * picked by hand, an item on 未分類 or on the old group's page follows to the new group's page
 * (or back to 未分類 when the new group has no page); a page picked for another reason stays.
 */
export function overlayPageAfterGroupChange(
  overlayPages: OverlayPage[] | undefined,
  previousGroup: string,
  nextGroup: string,
  currentPageId: string | null,
  pageTouched: boolean,
): string | null {
  if (pageTouched) return currentPageId;
  const previousPage = overlayPageIdForGroup(overlayPages, previousGroup);
  if (currentPageId !== null && currentPageId !== previousPage) return currentPageId;
  return overlayPageIdForGroup(overlayPages, nextGroup);
}
