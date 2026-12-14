import { DEFAULT_BUTTON_GROUP } from "../../constants";
import type {
  AppConfig,
  LauncherAction,
  LauncherButton,
  OverlayPage,
  ProjectColorId,
} from "../../types";
import type { GroupMode } from "../GroupModeField";

// The dictionary's item and page drafts, menus and small helpers (no React).
export type ActionDraft = LauncherAction & { draftId: string };
export type ButtonDraft = {
  creating?: boolean;
  id: string;
  label: string;
  groupMode: GroupMode;
  existingGroup: string;
  newGroup: string;
  showInSidebar: boolean;
  showInOverlay: boolean;
  overlayPageId: string | null;
  aliasesInput: string;
  description: string;
  actions: ActionDraft[];
};
export type PageDraft = {
  mode: "add" | "rename";
  pageId?: string;
  name: string;
  assignToButton?: boolean;
  /** v1.8.0 D1: a page added from a tab's menu goes right after that page ("" = before every
   *  custom page, for the fixed tabs). Unset = at the end. */
  afterPageId?: string;
  /** v1.8.0 D1: the color chosen while adding. */
  colorId?: ProjectColorId | null;
};
export type Menu =
  | { kind: "button"; button: LauncherButton; x: number; y: number; opener: HTMLElement }
  | { kind: "page"; page: OverlayPage; x: number; y: number; opener: HTMLElement }
  // V165 PR 4a.5: the fixed tabs ("すべて" / "未分類") offer only their color.
  | {
      kind: "fixedPage";
      fixedPageKey: "all" | "unclassified";
      colorId: ProjectColorId | null;
      x: number;
      y: number;
      opener: HTMLElement;
    };
export const PAGE_DRAG_TYPE = "application/x-life-launcher-dictionary-page";
export const STATUS_DISPLAY_MS = 3000;
export const id = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const groupOf = (button: LauncherButton) => button.group?.trim() || DEFAULT_BUTTON_GROUP;
export const valueOf = (action: LauncherAction) =>
  action.type === "open_url"
    ? action.payload.url
    : action.type === "open_shell_special"
      ? "ごみ箱"
      : action.payload.path;
export const toDraft = (action: LauncherAction) => ({ ...action, draftId: id() }) as ActionDraft;
export const stripDraft = (action: ActionDraft) => {
  const next = { ...action };
  delete (next as Partial<ActionDraft>).draftId;
  return next as LauncherAction;
};
export function makeAction(type: LauncherAction["type"], value = ""): ActionDraft {
  if (type === "open_url") return { draftId: id(), type, payload: { url: value } };
  if (type === "open_shell_special")
    return { draftId: id(), type, payload: { item: "recycle_bin" } };
  return { draftId: id(), type, payload: { path: value } };
}
export function setValue(action: ActionDraft, value: string): ActionDraft {
  if (action.type === "open_url") return { ...action, payload: { url: value } };
  if (action.type === "open_shell_special") return action;
  return { ...action, payload: { ...action.payload, path: value } };
}
export function iconFor(action: LauncherAction) {
  return action.type === "open_app"
    ? "▣"
    : action.type === "open_folder"
      ? "□"
      : action.type === "open_url"
        ? "↗"
        : action.type === "run_script"
          ? ">"
          : action.type === "open_shell_special"
            ? "♻"
            : "◇";
}
export function groupsOf(config: AppConfig) {
  const seen = new Set<string>();
  const values: string[] = [];
  const add = (value?: string | null) => {
    const clean = value?.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      values.push(clean);
    }
  };
  config.groups.forEach(add);
  config.buttons.forEach((button) => add(groupOf(button)));
  add(DEFAULT_BUTTON_GROUP);
  return values;
}
export function buttonId(label: string, buttons: LauncherButton[]) {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "button";
  const ids = new Set(buttons.map((button) => button.id));
  let next = base;
  let suffix = 2;
  while (ids.has(next)) next = `${base}-${suffix++}`;
  return next;
}
export function aliases(input: string) {
  const result: string[] = [];
  input
    .split(/[,\n]/)
    .map((item) => item.trim())
    .forEach((item) => {
      if (item && !result.includes(item) && result.length < 20) result.push(item);
    });
  return result;
}
export function firstUrl(text: string) {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#") && /^https?:\/\//i.test(line)) ?? null
  );
}

/**
 * v1.8.0 D1: the name of a copied page: the name and (1), or (2)… when that is taken. The name is
 * shortened so the whole stays within the page name limit.
 */
export function copiedPageName(name: string, pages: Array<{ name: string }>, max: number): string {
  const taken = new Set(pages.map((page) => page.name.toLocaleLowerCase()));
  for (let number = 1; ; number += 1) {
    const suffix = `(${number})`;
    const base = [...name.trim()].slice(0, Math.max(1, max - suffix.length)).join("").trimEnd();
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
  }
}
