import { DropButtonDraft, LauncherAction, LauncherButton, LauncherNextStep, LauncherProject, ProjectColorId, ProjectIconId, SessionEntryRow } from "../types";
import type { GroupMode } from "../components/GroupModeField";
import type { NextStepReplacementChoice } from "../nextStepWishlist";
import type { TimerMode, TimerTimingState } from "../timerRuntime";

export type TodayCompletionSource =
  | {
      kind: "nextStep";
      projectId: string;
      projectName: string;
      sourceKey: string;
      isCurrentSnapshot: boolean;
    }
  | {
      kind: "wishlist";
      itemId: string;
      projectId?: string;
      projectName?: string;
      sourceKey: string;
    };

export type ToastTone = "neutral" | "ok" | "warn" | "error" | "danger";
export type NotesSaveStatus = "saved" | "saving" | "error";

export type ActiveView = "main" | "records";
export type RecordsDateScope = "today" | "week" | "all";

export type Toast = {
  retry?: boolean;
  id: number;
  tone: ToastTone;
  message: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => Promise<boolean>;
  actionPending: boolean;
  durationMs: number;
  queued: boolean;
  paused: boolean;
  leaving: boolean;
  /** v1.8.0 T1: a toast that a later one with the same key replaces in place. */
  key?: string;
  /** v1.8.0 T1: stays until it is replaced or its × is pressed (a step that is still running). */
  sticky?: boolean;
  /** v1.8.0 T1: counts the replacements (its time line starts again). */
  revision?: number;
};

export type ToastOptions = {
  retry?: boolean;
  detail?: string;
  actionLabel?: string;
  onAction?: () => Promise<boolean>;
  durationMs?: number;
  /** v1.8.0 T1: replaces the toast shown with the same key (a running step and then its result). */
  key?: string;
  /** v1.8.0 T1: no time limit (a step that is still running). */
  sticky?: boolean;
};

export type ToastTimerState = {
  /** v1.8.0 E3 (敵対的レビュー M-8): a failure stays until its × is pressed, hovered or not. */
  sticky?: boolean;
  dismissTimer: number | null;
  removeTimer: number | null;
  remainingMs: number;
  startedAt: number | null;
  pointerInside: boolean;
  focusInside: boolean;
  documentHidden: boolean;
};

export type ActiveTimer = TimerTimingState & {
  instanceId: number;
  todayDate?: string;
  adoptionId?: number;
  sourceId: string;
  sourceGenerationId?: string;
  projectId: string | null;
  label: string;
  note: string;
  // Display-only text captured at start; `note` is what gets recorded and may be a template.
  actionText?: string;
  doNowSnapshot?: DoNowCompletionSnapshot;
  continuedAfterCompletion?: boolean;
  startedAt: string;
};

export type DoNowCompletionSnapshot = {
  projectId: string;
  projectName: string;
  colorId?: ProjectColorId | null;
  iconId?: ProjectIconId;
  taskText: string;
};

export type DoNowCompletionHold = DoNowCompletionSnapshot & {
  date: string;
  minutes: number;
};

export type ButtonGroup = {
  name: string;
  buttons: LauncherButton[];
};

export type DropDialogState = DropButtonDraft & {
  label: string;
  group: string;
  groupMode: GroupMode;
  existingGroup: string;
  newGroup: string;
  showInSidebar: boolean;
  showInOverlay: boolean;
  overlayPageId: string | null;
  /** v1.8.0 D2: the dictionary page was picked by hand (it no longer follows the group). */
  overlayPageTouched?: boolean;
};

/**
 * V170 A3: what the drop register / Button Builder dialog is opened with. App keeps only this (it
 * is also the "open" flag); the dialog keeps what is typed and picked (useDropRegister).
 * builderKind null = a drop from outside (Drop Register), "file" = the + button (Button Builder).
 */
export type DropDialogOpening = {
  draft: DropDialogState;
  builderKind: "file" | "folder" | "url" | null;
};

export type ActionDraft = LauncherAction & {
  draftId: string;
};

export type ButtonEditDraft = {
  id: string;
  label: string;
  groupMode: GroupMode;
  existingGroup: string;
  newGroup: string;
  showInSidebar: boolean;
  showInOverlay: boolean;
  overlayPageId: string | null;
  /** v1.8.0 D2: the dictionary page was picked by hand (it no longer follows the group). */
  overlayPageTouched?: boolean;
  aliasesInput: string;
  description: string;
  actions: ActionDraft[];
};

/** V170 X3: the part of the Next Step the Project edit dialog's 「行動」 edits. */
export type ProjectEditNextStep = {
  text: string;
  buttonIds: string[];
  instructionPath: string;
  instructionOpenOnStart: boolean;
};

export type ProjectEditDraft = {
  appearanceOnly?: boolean;
  id: string;
  name: string;
  northStar: string;
  weeklyFocus: boolean;
  colorId?: ProjectColorId;
  iconId?: ProjectIconId;
  isNew: boolean;
  /**
   * V170 X3: null when 「行動」 is not shown: adding a Project, or a Project whose old execution
   * settings still wait for the choice in the Next Step editor.
   */
  nextStep: ProjectEditNextStep | null;
};

export type LegacyNextStepChoice = "inherit" | "discard" | null;

export type WishlistGroupView = {
  collapsed?: boolean;
  expanded?: boolean;
  page?: number;
};

export type NextStepDecisionMode = "new" | "wishlist";

export type NextStepEditDraft = {
  mode: "edit" | "set" | "promote";
  decisionMode: NextStepDecisionMode;
  projectId: string;
  projectLocked: boolean;
  text: string;
  originalText: string;
  trigger: string;
  resumeNote: string;
  buttonIds: string[];
  defaultTimerMinutes: string;
  shortTimerMinutes: string;
  startNoteTemplate: string;
  instructionPath: string;
  instructionOpenOnStart: boolean;
  expandTimerOnStart: boolean;
  legacyChoice: LegacyNextStepChoice;
  replacementChoice: NextStepReplacementChoice | null;
  replacedNextStep?: LauncherNextStep;
  promotedWishlistId?: string;
};

export type InstructionChoice = {
  path: string;
  label: string;
};

export type SettingsCenterDraft = {
  mainDisplaySize: "standard" | "large" | "xlarge";
  defaultTimerMinutes: string;
  shortTimerMinutes: string;
  extendTimerMinutes: string;
  dayStartHour: string;
  focusHotkey: string;
  launcherHotkey: string;
  miniHotkey: string;
  instructionHotkey: string;
  instructionFolders: string[];
  weeklyFocusProjectIds: string[];
  alwaysOnTop: boolean;
  autoStart: boolean;
  miniMode: boolean;
  restartShortFirst: boolean;
  backupFolder: string;
  backupKeep: string;
};

export type SettingsSectionKey = "basic" | "shortcuts" | "instructions" | "backup" | "maintenance";
export type ShortcutDraftField = "focusHotkey" | "launcherHotkey" | "miniHotkey" | "instructionHotkey";

export const TOP_MENU_LABELS = navigator.language.toLocaleLowerCase().startsWith("en")
  ? {
      autoStart: "Startup",
      miniMode: "Mini",
      records: "Records",
      dashboard: "Home",
      instructions: "Instructions",
      guide: "Guide",
      settings: "Settings",
    }
  : {
      autoStart: "自動起動",
      miniMode: "ミニ",
      records: "記録",
      dashboard: "メイン",
      instructions: "手順書",
      guide: "使い方",
      settings: "設定",
    };
export const TOP_MENU_GROUP_LABELS = {
  // P10-02: [自動起動] [記録 / 手順書 / 設定] [窓のボタン] の 3 つに分けた(D5)。
  autoStart: TOP_MENU_LABELS.autoStart,
  work: `${TOP_MENU_LABELS.records} / ${TOP_MENU_LABELS.instructions} / ${TOP_MENU_LABELS.settings}`,
};
export type MainShellDropEvent = {
  windowLabel: string;
  stage: "dragEnter" | "dragOver" | "dragLeave" | "drop" | "error";
  message: string;
  paths: string[];
  url?: string | null;
  label?: string | null;
  shellSpecial?: "recycle_bin" | null;
  position?: { x: number; y: number } | null;
};

export type ManualSessionDraft = {
  projectId: string | null;
  date: string;
  startedAt: string;
  minutes: string;
  note: string;
};

export type SessionEditDraft = {
  rowKey: string;
  projectId: string | null;
  label: string;
  date: string;
  startedAt: string;
  /** 開いた時の開始時刻。変えた時だけ HH:mm かを確かめる(古い記録の形は止めない)。 */
  originalStartedAt: string;
  minutes: string;
  note: string;
};

export type TimerCompletionPrompt = {
  sourceId: string;
  projectId: string | null;
  targetMinutes: number;
  label: string;
  actionText?: string;
};

export type CompletionFeedback = {
  key: string;
  kind: "victory" | "today" | "todayAll";
  label: string;
  sourceKey?: string;
};

export type CompletionFollowup = {
  key: string;
  source: TodayCompletionSource;
  text: string;
  /** P10-09 (§8.1): how long the finished Session actually ran. */
  minutes?: number;
  /** P10-14d (D1): the Session's wall-clock range, shown as HH:MM–HH:MM. */
  startedAt?: string;
  endedAt?: string;
  /** P10-09: the Next Step of the Project right before the completion (memory only). */
  previousNextStep?: LauncherNextStep;
};

export type ContextMenuTarget =
  | {
      kind: "button";
      button: LauncherButton;
    }
  | {
      kind: "sidebar";
      groupName?: string;
    }
  | {
      kind: "project";
      project: LauncherProject;
    }
  | {
      kind: "nextStep";
      project: LauncherProject;
    }
  | {
      kind: "today";
      index: number;
      itemText: string;
    }
  | {
      kind: "inbox";
      index: number;
      itemText: string;
    }
  | {
      kind: "doNow";
      project: LauncherProject;
      hasAlternate: boolean;
    }
  | {
      kind: "projects";
    }
  | {
      kind: "inboxes";
    }
  | {
      kind: "session";
      session: SessionEntryRow;
    }
  | {
      /** v1.6.6: the top bar's empty area (where it drags the window). */
      kind: "window";
      maximized: boolean;
    };

export type ContextMenuState = ContextMenuTarget & {
  x: number;
  y: number;
};

export type InternalButtonDrag = {
  id: string;
  group: string;
};

export type SidebarPointerDrag = InternalButtonDrag & {
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type SidebarDragPreview = InternalButtonDrag & {
  placement?: "before" | "after";
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  targetIndicator?: {
    left: number;
    top: number;
    width: number;
    height?: number;
  };
  targetButtonId?: string;
  targetGroupName?: string;
};

export type SidebarGroupPointerDrag = {
  group: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type SidebarGroupDragPreview = {
  group: string;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  targetGroupName?: string;
  placement?: "before" | "after";
};

export type TodayPointerDrag = {
  index: number;
  /**
   * v2.0.1 R2 (敵対的レビュー H-18): the row is followed by its key on its day, not by the place it
   * had when the drag began (a timer end or a new day can change the rows under the drag).
   */
  sourceKey: string;
  date: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type TodayDragPreview = {
  index: number;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  removeEligible: boolean;
  removeTargetActive: boolean;
  targetIndex?: number;
  placement?: "before" | "after";
  targetIndicator?: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
};

export type ProjectPointerDrag = {
  id: string;
  sourceKey: string;
  origin: "nextStep";
  dayKey: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type ProjectDragPreview = {
  rowLeft?: number;
  id: string;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  targetId?: string;
  placement?: "before" | "after";
  targetIndicator?: {
    left: number;
    top: number;
    width: number;
    height?: number;
  };
  wishlistTarget: boolean;
  wishlistEligible: boolean;
  todayTargetIndex?: number;
  todayTargetIndicator?: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  todayGuidanceActive: boolean;
};

export type InboxPointerDrag = {
  index: number;
  sourceKey: string;
  origin: "wishlist";
  dayKey: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type InboxDragPreview = {
  rowLeft?: number;
  index: number;
  sourceKey: string;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  targetIndex?: number;
  placement?: "before" | "after";
  targetIndicator?: {
    left: number;
    top: number;
    width: number;
  };
  nextStepEligible: boolean;
  nextStepTargetProjectId?: string;
  todayTargetIndex?: number;
  todayTargetIndicator?: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  todayGuidanceActive: boolean;
};

export type WishlistGroupPointerDrag = {
  key: string;
  name: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  hasMoved: boolean;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
};

export type WishlistGroupDragPreview = {
  key: string;
  name: string;
  pointerX: number;
  pointerY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  targetKey?: string;
  placement?: "before" | "after";
  targetIndicator?: {
    left: number;
    top: number;
    width: number;
  };
};

export type NumberInputDragField =
  | "settingsDefault"
  | "settingsShort"
  | "settingsExtend"
  | "settingsDayStart"
  | "projectDefault"
  | "projectShort";

export type NumberInputDrag = {
  captureTarget: Element;
  pointerId: number;
  field: NumberInputDragField;
  startY: number;
  startValue: number;
  moved: boolean;
};

export type MiniTimerSnapshot = {
  active: boolean;
  label: string;
  actionText: string;
  mode: TimerMode;
  remainingClock: string;
  paused: boolean;
  progressPercent: number | null;
  projectId: string | null;
  projectName: string;
  projectColorId: ProjectColorId | null;
  projectIconId?: ProjectIconId;
};

/**
 * V165 PR 3.8: the Do Now step for the idle mini. "hold" = the step was just completed and the
 * main window is waiting for 「次の一手を見る」; "none" = there is no step to start.
 */
export type MiniDoNowSnapshot =
  | { kind: "none" }
  | { kind: "hold" }
  | {
      kind: "ready";
      projectId: string;
      projectName: string;
      projectColorId: ProjectColorId | null;
      projectIconId?: ProjectIconId;
      actionText: string;
      shortMinutes: number;
    };

export type MiniTimerCommand =
  | { action: "pause" | "finish" }
  /** V165 PR 3.8: the idle mini's start button = the Do Now 「N分で始める」 for this Project. */
  | { action: "startDoNow"; projectId: string };
