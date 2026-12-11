import type { ShortcutDraftField } from "./dashboardTypes";

export const ACTION_DRAG_TYPE = "application/x-life-launcher-action";
export const OVERLAY_PAGE_DRAG_TYPE = "application/x-life-launcher-overlay-page";
export const SIDEBAR_DRAG_THRESHOLD_PX = 6;
export const MINI_WINDOW_LABEL = "life-launcher-mini";
export const MINI_TIMER_SNAPSHOT_EVENT = "mini-timer-snapshot";
export const MINI_TIMER_COMMAND_EVENT = "mini-timer-command";
/** V165 PR 3.8: what the idle mini shows (the Do Now step), sent by the main window. */
export const MINI_DONOW_SNAPSHOT_EVENT = "mini-do-now-snapshot";
/** V165 PR 3.11: the app was started from the dictionary's own taskbar button (`--dictionary`). */
export const LAUNCH_REQUEST_EVENT = "launch-request";
export const DICTIONARY_LAUNCH_REQUEST = "dictionary";
/** v1.8.0 G1: started from the instruction viewer's own (pinned) taskbar button. */
export const INSTRUCTIONS_LAUNCH_REQUEST = "instructions";
export const MINI_RETURN_EVENT = "mini-return-requested";
export const MINI_READY_EVENT = "mini-ready";
export const MINI_POSITION_STORAGE_KEY = "life-launcher-mini-position";
export const MINI_WINDOW_WIDTH_PX = 340;
export const MINI_WINDOW_HEIGHT_PX = 120;
export const MINI_WINDOW_SAFE_MARGIN_PX = 16;
export const NUMBER_INPUT_DRAG_THRESHOLD_PX = 4;
export const NUMBER_INPUT_DRAG_PIXELS_PER_STEP = 8;
export const PROJECT_CARD_COMPACT_LIMIT = 6;
export const SOURCE_LIST_COMPACT_LIMIT = 5;
export const SOURCE_LIST_PAGINATION_THRESHOLD = 20;
export const SOURCE_LIST_PAGE_SIZE = 10;

export const SHORTCUT_DRAFT_FIELDS: ReadonlyArray<{
  field: ShortcutDraftField;
  label: string;
}> = [
  { field: "focusHotkey", label: "メイン呼び出し" },
  { field: "launcherHotkey", label: "辞書" },
  { field: "miniHotkey", label: "ミニタイマー切替" },
  { field: "instructionHotkey", label: "手順書" },
];
