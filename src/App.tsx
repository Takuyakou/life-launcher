import { SceneryControls } from "./components/Scenery";
import { setDisplay, useHideToday } from "./useLandscape";
import { useTodayRest, useRestReward } from "./hooks/useTodayRest";
import { TodayAdoptions } from "./todayAdoptions";
import { DashboardList } from "./components/DashboardList";
import { UiIcon } from "./components/UiIcon";
import { tip } from "./tooltip/tooltip";
import { minuteOwner, matchesOwner, updateMinutes, type MinuteOwner } from "./normalMinutes";
import { NormalMinutes } from "./components/NormalMinutes";
import { TimerPanel } from "./components/TimerPanel";
import { ProjectIdentity } from "./components/ProjectIdentity";
import { TodaySwapDialog } from "./components/TodaySwapDialog";
import { invalidateSwaps, type SwapRequest } from "./todaySwap";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  getCurrentWindow,
} from "@tauri-apps/api/window";
import type {
  KeyboardEvent,
} from "react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motion } from "motion/react";
import { springSnappy } from "./motion";
import { nextStepStaleDays } from "./nextStepFreshness";
import {
  applyLaunchTargets,
  launchQuestions,
  guessedLaunchQuestion,
  launchTargetPaths,
  relocatedMessage,
  relocationsFromResults,
} from "./launchTargets";
import {
  DEFAULT_EXTEND_TIMER_MINUTES,
  TIMER_TICK_MS,
  TODAY_ITEM_LIMIT,
} from "./constants";
import {
  acknowledgeSoftwareResetRecovery,
  BUTTON_ICONS_REFRESHED_EVENT,
  deleteButtonIconCache,
  ensureButtonIconCache,
  executeActions,
  inspectLaunchTargets,
  LAUNCH_TARGETS_RELOCATED_EVENT,
  focusDashboardWindow,
  listenForConfigChanges,
  loadConfig,
  loadMissingLaunchTargets,
  loadShortcutRegistrationStatus,
  loadDoNowCandidates,
  loadNotesHistory,
  loadNextStepFreshness,
  loadNextStepSuggestions,
  loadSessionEntries,
  loadSessionSummary,
  runDailyBackup,
  loadWeeklyReview,
  openConfigBackups,
  openDataFolder,
  reapplyDashboardSettings,
  revealLauncherItem,
  notifyDictionaryConfigChanged,
  saveConfig,
  setDisplayAwake,
  loadInstructionBookState,
  type ShortcutRegistrationStatus,
  type TestProfileInfo,
  setAutostart,
} from "./tauri";
import {
  AppConfig,
  DoNowResponse,
  InboxItem,
  LaunchTarget,
  LauncherAction,
  LauncherButton,
  LauncherProject,
  NotesHistoryResponse,
  SessionEntriesResponse,
  SessionEntryRow,
  SessionSummaryResponse,
  WeeklyReviewResponse,
  TodayItem,
} from "./types";
import type { ConfirmDialogRequest } from "./components/ConfirmDialog";
import { DashboardModals } from "./components/DashboardModals";
import { TopBar } from "./components/TopBar";
import { MainHeaderVictoryBand } from "./components/MainHeaderVictoryBand";
import { SidebarQuickLaunch } from "./components/SidebarQuickLaunch";
import { DoNowBand } from "./components/DoNowBand";
import { TodayThreeSection } from "./components/TodayThreeSection";
import { NextStepsSection } from "./components/NextStepsSection";
import { WishlistSection } from "./components/WishlistSection";
import { DashboardContextMenu } from "./components/DashboardContextMenu";
import { ToastStack } from "./components/ToastStack";
import { useToasts } from "./hooks/useToasts";
import type { SearchPaletteInputs } from "./app/searchPaletteController";
import { useLauncherButtons } from "./hooks/useLauncherButtons";
import { useDashboardDragAndDrop } from "./hooks/useDashboardDragAndDrop";
import { useSettingsAndMaintenance } from "./hooks/useSettingsAndMaintenance";
import { EmptyHomeCard, FirstStepExamples, EmptyToday } from "./components/EmptyHome";
import { FirstRunBand } from "./components/FirstRunBand";
import {  } from "./content/importPrompt";
import { WindowControls } from "./components/WindowControls";
import {
  findTodayEntryForTimer,
  sameSourceGeneration,
  timerMatchesProjectNextStep,
  timerRunsTodayItem,
} from "./timerSource";
import {
} from "./sourceEdit";
import {
  resolveProjectColorId,
} from "./projectIdentity";
import {
  groupWishlist,
  groupWishlistForDisplay,
  wishlistGroupKey,
} from "./nextStepWishlist";
import {
  buildTodayCandidates,
  wishlistSourceKey,
  type TodayCandidate,
} from "./todayCandidates";
import {
  plannedEndAtMs,
  timerBaselineMs,
  timerMetrics,
} from "./timerRuntime";
import { localDayKey } from "./localDay";
import { victorySuggestions as victorySuggestionsFor } from "./victoryHistory";
import { useTopMenuLabelLevel } from "./topMenuLabels";
import { useHoverSuppressionAfterResize } from "./hoverSuppression";
import { installSettingsFieldEditing, navigateAppArrow } from "./keyboardNavigation";
import {
} from "./overlayPages";
import {
  INSTRUCTION_BOOK_STATE_CHANGED_EVENT,
  INSTRUCTION_WINDOW_SHOW_EVENT,
  openInstructionWindow,
  type InstructionWindowOpenOptions,
} from "./instructionWindow";
import { isInstructionBookName } from "./instructionBook";
import {
  DICTIONARY_LOCK_EVENT,
  DICTIONARY_VISIBILITY_EVENT,
  focusDictionaryWindowIfVisible,
} from "./dictionaryWindow";
import { MINI_TIMER_SNAPSHOT_EVENT, PROJECT_CARD_COMPACT_LIMIT, SOURCE_LIST_COMPACT_LIMIT, SOURCE_LIST_PAGE_SIZE, SOURCE_LIST_PAGINATION_THRESHOLD } from "./app/constants";
import { type ActiveTimer, type ActiveView, type ButtonEditDraft, type ButtonGroup, type CompletionFeedback, type CompletionFollowup, type ContextMenuState, type ContextMenuTarget, type DoNowCompletionHold, type DropDialogOpening, type InboxDragPreview, type InboxPointerDrag, type InstructionChoice, type ManualSessionDraft, type MiniDoNowSnapshot, type MiniTimerSnapshot, type NextStepEditDraft, type NotesSaveStatus, type NumberInputDrag, type NumberInputDragField, type ProjectDragPreview, type ProjectEditDraft, type ProjectPointerDrag, type RecordsDateScope, type SessionEditDraft, type SettingsCenterDraft, type SettingsSectionKey, type ShortcutDraftField, type SidebarDragPreview, type SidebarGroupDragPreview, type SidebarGroupPointerDrag, type SidebarPointerDrag, TOP_MENU_LABELS, type TimerCompletionPrompt, type TodayDragPreview, type TodayPointerDrag, type WishlistGroupDragPreview, type WishlistGroupPointerDrag, type WishlistGroupView } from "./app/dashboardTypes";
import { MiniModeApp } from "./components/MiniModeApp";
import { getSoftwareResetRecoveryForBoot, restoreSoftwareResetStorage } from "./app/softwareReset";
import { buttonGroupName, buttonHasIconCacheSource, formatActionSummary, formatClock, formatDateKeyForHeader, isCloseShortcutValue, isEditableTarget, limitToday, matchesHotkey, readCollapsedGroups, shortcutFromKeyboardEvent, showButtonInOverlay, showButtonInSidebar, todayBatchComplete, todayEntries, todaySourceKey, todayTimerSourceId, uniqueGroupNames, writeCollapsedGroups } from "./app/helpers";
import { inactiveMiniSnapshot, isDictionaryView, isInstructionView, isMiniModeView, timerActionText } from "./app/miniWindow";
import { notifyTimerComplete } from "./app/dropTargets";
import { useWishlistAndSources } from "./hooks/useWishlistAndSources";
import { useAppWindows } from "./hooks/useAppWindows";
import { useProjectsAndNextSteps } from "./hooks/useProjectsAndNextSteps";
import { useSessionLogs } from "./hooks/useSessionLogs";
import { useTodayAndVictory } from "./hooks/useTodayAndVictory";
import { useMiniWindowSync } from "./hooks/useMiniWindowSync";
import { useModalsAndFocus } from "./hooks/useModalsAndFocus";
import { useFirstRunAndGuidedActions } from "./hooks/useFirstRunAndGuidedActions";
import { useBootstrapAndSubscriptions } from "./hooks/useBootstrapAndSubscriptions";
import { releasePointer } from "./app/pointerCapture";
import { useIconBatch } from "./hooks/useIconBatch";
import { useLaunchQuestions } from "./hooks/useLaunchQuestions";
import { useTimerRuntime } from "./hooks/useTimerRuntime";
import { useTimerCompletion } from "./hooks/useTimerCompletion";
import { shouldSkipFocusRestore } from "./app/focusRestore";
import { focusReturnTarget } from "./app/menuFocusReturn";
import { ConfigSaveQueue } from "./app/configSaveQueue";
import type { PersistResult } from "./app/saveQueue";
import {
  publishTimerNow,
  subscribeTimerNow,
  timerNowSnapshot,
} from "./app/timerClockStore";
import { WindowTimerLine } from "./components/TimerLiveParts";
import { probeRender } from "./app/renderProbe";
import type { DialogDraftLink } from "./app/useDialogDraft";
import {
  firstOpenDismissible,
  hasOpenDismissible,
  isSkipLinkBlocked,
  type DialogOpenMap,
  type DismissibleDialogId,
} from "./app/dialogRegistry";

const loadRecordsView = () => import("./RecordsView");
const RecordsView = lazy(() => loadRecordsView().then(({ RecordsView }) => ({ default: RecordsView })));

function dailyBackupKey(config: AppConfig) {
  const { backupFolder, backupKeep, dayStartHour } = config.settings;
  return backupFolder ? JSON.stringify([config.today.date, backupFolder, backupKeep, dayStartHour]) : null;
}

const InstructionViewer = lazy(() =>
  import("./components/InstructionViewer").then((module) => ({
    default: module.InstructionViewer,
  })),
);

const DictionaryWindow = lazy(() =>
  import("./components/DictionaryWindow").then((module) => ({
    default: module.DictionaryWindow,
  })),
);
export default function App() {
  if (isMiniModeView()) return <MiniModeApp />;
  if (isDictionaryView()) {
    return (
      <Suspense fallback={<main className="dictionaryWindowLoading">辞書を準備しています</main>}>
        <DictionaryWindow />
      </Suspense>
    );
  }
  if (isInstructionView()) {
    return (
      <Suspense fallback={<main className="instructionLoading">手順書を準備しています</main>}>
        <InstructionViewer />
      </Suspense>
    );
  }
  return <DashboardApp />;
}

function DashboardApp() {
  // V165 PR 2.7: counted only when a test installs the probe. The timer tick must not reach here.
  probeRender("DashboardApp");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [shortcutRegistration, setShortcutRegistration] = useState<ShortcutRegistrationStatus | null>(null);
  const configRef = useRef<AppConfig | null>(null);
  const adoptions = useRef(new TodayAdoptions()).current;

  const [projectNextStepSuggestions, setProjectNextStepSuggestions] = useState<string[]>([]);
  const [projectEditDraft, setProjectEditDraft] = useState<ProjectEditDraft | null>(null);
  const [projectEditSaving, setProjectEditSaving] = useState(false);
  const [nextStepEditDraft, setNextStepEditDraft] = useState<NextStepEditDraft | null>(null);
  const [nextStepOpenMenuOpen, setNextStepOpenMenuOpen] = useState(false);
  const [nextStepOpenPicker, setNextStepOpenPicker] = useState<"buttons" | "instructions" | null>(
    null,
  );
  const [instructionChoices, setInstructionChoices] = useState<InstructionChoice[]>([]);
  const [instructionChoicesLoading, setInstructionChoicesLoading] = useState(false);
  const [instructionChoicesError, setInstructionChoicesError] = useState<string | null>(null);
  const [instructionSettingsBusy, setInstructionSettingsBusy] = useState(false);
  const projectEditSavingRef = useRef(false);
  // V170 A5: the project edit dialog keeps the draft being edited (ProjectEditHost); it points this
  // at "does the draft differ from what it was opened with?" for closeProjectEditDialog.
  const projectEditIsDirtyRef = useRef<() => boolean>(() => false);
  // V170 A5: the next step dialog keeps the draft being edited (NextStepEditHost) and points this
  // link at it. nextStepEditDraft above is the value it was opened with.
  const nextStepEditLiveRef = useRef<DialogDraftLink<NextStepEditDraft> | null>(null);
  const projectEditReturnFocusRef = useRef<HTMLElement | null>(null);
  const nextStepEditReturnFocusRef = useRef<HTMLElement | null>(null);
  configRef.current = config;
  const [backupPath, setBackupPath] = useState("");
  const [todaySessionMinutes, setTodaySessionMinutes] = useState(0);
  const [todaySessionDate, setTodaySessionDate] = useState("");
  const [observedDayKey, setObservedDayKey] = useState("");
  const lastDayRefreshRef = useRef("");
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dictionaryVisible, setDictionaryVisible] = useState(false);
  // V163-C4: while the dictionary keeps the main screen locked (範囲外クリックで閉じる: オフ).
  const [dictionaryLocked, setDictionaryLocked] = useState(false);
  // P10-03: the search window (D4).
  const openSearchRef = useRef<() => void>(() => {});
  // V170 A1: the search window's state lives in SearchPaletteHost; App only reads whether it is
  // open (Ctrl+F) and opens it through openSearchRef.
  const searchOpenRef = useRef(false);
  const [cycleDirection, setCycleDirection] = useState(1);
  const doNowInitialCopyKeyRef = useRef<string | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>("main");
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const { toasts, showToast, dismissToast, pauseToast, runToastAction } = useToasts();
  const [completionEpoch, setCompletionEpoch] = useState(0);
  const { state: rest, reward, setReward, observe: observeRest, completed: markRest,
    clear: clearRest, resume: resumeAfterRest } = useTodayRest(showToast);
  const clearCompletionState = useCallback(() => {
    adoptions.reset();
    clearRest();
    setCompletionEpoch(epoch => epoch + 1);
  }, [adoptions, clearRest]);
  const [todayTriggerEditingIndex, setTodayTriggerEditingIndex] = useState<number | null>(null);
  const [todayTriggerDraft, setTodayTriggerDraft] = useState("");
  // テスト用の起動（普段のデータから切り離した起動）かどうか。
  // 自動起動の登録を呼ばないことと、「テスト」の表示に使う。
  const [testProfile, setTestProfile] = useState<TestProfileInfo | null>(null);
  // P97-02 F: 窓の大きさが変わった直後は、マウスが動くまで乗せた色を出さない。
  useBootstrapAndSubscriptions({
    dictionaryLocked,
    dictionaryVisible,
    mainAlwaysOnTop: config?.settings.alwaysOnTop,
    setTestProfile,
  });

  useHoverSuppressionAfterResize();
  // 上部メニューの文字は、幅の決まった境目ではなく実測で隠す(P96-01 追加修正)。
  // 段階はメイン画面の見出し(「今日 N分」＋日付)の幅で決め、記録画面も同じ段階にする
  // (オーナー決定 2026-11-06)。表示切替のボタンだけは画面で文字が変わるため、
  // 長い方の文字で測って2つの画面の数値をそろえる。
  // config の読み込み前は行が無いので、読み込み後に測り直すため measureKey に含める。
  const topMenuDayKey = observedDayKey || config?.today.date || "";
  const topMenuMinutes = todaySessionDate === topMenuDayKey ? todaySessionMinutes : 0;
  const {
    barRef: topMenuBarRef,
    pillsRef: topMenuPillsRef,
    level: measuredMenuLabelLevel,
  } = useTopMenuLabelLevel({
    measureKey: config ? (config.settings.mainDisplaySize ?? "standard") : "loading",
    summaryTitle: `今日 ${topMenuMinutes}分`,
    summaryDate: topMenuDayKey ? formatDateKeyForHeader(topMenuDayKey) : "",
    toggleLabel:
      TOP_MENU_LABELS.records.length >= TOP_MENU_LABELS.dashboard.length
        ? TOP_MENU_LABELS.records
        : TOP_MENU_LABELS.dashboard,
  });
  // P10-14e (10): the wider top row keeps all three labels from 1000px, hides the
  // two secondary labels down to 900px, and hides all three below that.
  const [wideMenuLabelLevel, setWideMenuLabelLevel] = useState(0);
  useEffect(() => {
    const update = () => {
      const width = window.innerWidth;
      setWideMenuLabelLevel(width < 900 ? 2 : width < 1000 ? 1 : 0);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const topMenuLabelLevel = Math.max(measuredMenuLabelLevel, wideMenuLabelLevel);

  useEffect(() => {
    const unlisten = listen<InstructionWindowOpenOptions>(
      INSTRUCTION_WINDOW_SHOW_EVENT,
      (event) => {
        void openInstructionWindow(event.payload).catch((error) => {
          console.error("[instruction-window] 手順書ウィンドウを開けません", error);
        });
      },
    );
    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    const unlisten = listen<boolean>(DICTIONARY_VISIBILITY_EVENT, (event) => {
      setDictionaryVisible(event.payload);
      // V163-C4: a hidden dictionary never keeps the main screen locked.
      if (!event.payload) setDictionaryLocked(false);
    });
    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
  useEffect(() => {
    const unlisten = listen<boolean>(DICTIONARY_LOCK_EVENT, (event) => {
      setDictionaryLocked(Boolean(event.payload));
    });
    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
  // V163-C4: while the lock is on, nothing under the scrim takes clicks or Tab stops.
  // V163-C4: while the lock is on, focusing the main window sends the focus back to the dictionary.
  const [victoryEditing, setVictoryEditing] = useState(false);
  const hideToday = useHideToday();
  const autoStartPending = useRef(false);
  const [autoStartBusy, setAutoStartBusy] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [todayOpen, setTodayOpen] = useState(true);
  const [projectsListExpanded, setProjectsListExpanded] = useState(false);
  const [wishlistGroupViews, setWishlistGroupViews] = useState<Record<string, WishlistGroupView>>(
    {},
  );
  const [todayPickerOpen, setTodayPickerOpen] = useState(false);
  const [todayPickerDraftItems, setTodayPickerDraftItems] = useState<TodayItem[]>([]);
  const [todayPickerSaving, setTodayPickerSaving] = useState(false);
  // P10-14 (§6.1): guard the single save with a ref too, so two calls in one tick cannot pass.
  const todayPickerSavingRef = useRef(false);
  // P10-10 (§6.1): which draft slot is being dragged (HTML5 drag keeps it inside the Picker).
  const [todayPickerDragIndex, setTodayPickerDragIndex] = useState<number | null>(null);
  // V163-B7: the filter pills ("all" / a project id / "unassigned") reset on every open.
  const [todayPickerFilter, setTodayPickerFilter] = useState<string>("all");
  // V163-B7: wishes added in the Picker stay here until 決定 saves them with Today3 (one save point).
  const [todayPickerAddedWishes, setTodayPickerAddedWishes] = useState<InboxItem[]>([]);
  // V170 A7: the Picker's quick-add line keeps what is typed (TodayPickerHost); App reads and clears
  // it through this link.
  const todayPickerQuickTextLiveRef = useRef<DialogDraftLink<string> | null>(null);
  const [, setNotesSaveStatus] = useState<NotesSaveStatus>("saved");
  const [buttonIconSources, setButtonIconSources] = useState<Record<string, string>>({});
  const [sessionSummary, setSessionSummary] = useState<SessionSummaryResponse | null>(null);
  const [reviewFailed, setReviewFailed] = useState(false);
  const [weeklyReview, setWeeklyReview] = useState<WeeklyReviewResponse | null>(null);
  const [staleNextStepProjectIds, setStaleNextStepProjectIds] = useState<string[]>([]);
  const [missingButtonIds, setMissingButtonIds] = useState<Set<string>>(() => new Set());
  const [missingInstructionProjectIds, setMissingInstructionProjectIds] = useState<Set<string>>(
    () => new Set(),
  );
  // V160-B4: the remembered page of the ZIP used by the current Do Now step.
  const [doNowBookPage, setDoNowBookPage] = useState<number | null>(null);
  const missingTargetsRequestRef = useRef(0);
  const [nextStepReviewBusy, setNextStepReviewBusy] = useState<string | null>(null);
  const [doNowResponse, setDoNowResponse] = useState<DoNowResponse | null>(null);
  // The Project picked with "other step"; null shows the first candidate. Held by Project id so a
  // reordered candidate list never silently switches to another Project.
  const [doNowPickedProjectId, setDoNowPickedProjectId] = useState<string | null>(null);
  const [sessionEntries, setSessionEntries] = useState<SessionEntriesResponse | null>(null);
  const [recordsWeekSessions, setRecordsWeekSessions] = useState<SessionEntryRow[]>([]);
  const [recordsAllSessions, setRecordsAllSessions] = useState<SessionEntryRow[]>([]);
  const [todayActivityEntries, setTodayActivityEntries] = useState<SessionEntryRow[]>([]);
  const [todayActivityDate, setTodayActivityDate] = useState("");
  const [sessionSearch, setSessionSearch] = useState("");
  const [projectFilterId, setSessionProjectFilter] = useState("");
  const sessionProjectFilter = config?.projects.some(p => p.id === projectFilterId) ? projectFilterId : "";
  useEffect(() => {
    if (config && projectFilterId && !sessionProjectFilter) setSessionProjectFilter("");
  }, [config, projectFilterId, sessionProjectFilter]);
  const [sessionDateScope, setSessionDateScope] = useState<RecordsDateScope>("week");
  const [notesHistory, setNotesHistory] = useState<NotesHistoryResponse | null>(null);
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const [expandedTimerOpen, setExpandedTimerOpen] = useState(false);
  const expandTimerButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoringRef = useRef(false);
  const timerStartRequestRef = useRef(0);
  const activeTimerRef = useRef<ActiveTimer | null>(null);
  const finishActiveTimerRef = useRef<(timer: ActiveTimer) => void>(() => undefined);
  const finishingTimerRef = useRef<number | null>(null);
  const plannedCommitRef = useRef(false);
  const earlyStopRef = useRef<{
    timer: ActiveTimer;
    sourceKey: string;
    stoppedAt: number;
    recorded: boolean;
  } | null>(null);
  const [earlyStop, setEarlyStop] = useState<typeof earlyStopRef.current>(null);
  const [earlyStopSaving, setEarlyStopSaving] = useState(false);
  const [completionPrompt, setCompletionPrompt] = useState<TimerCompletionPrompt | null>(null);
  const [timerResumeDraft, setTimerResumeDraft] = useState("");
  // V163-B4: the 「続ける」 minutes, editable on the prompt; reset from settings each time it opens.
  const [completionExtendDraft, setCompletionExtendDraft] = useState(
    String(DEFAULT_EXTEND_TIMER_MINUTES),
  );
  const [completionResumeSaving, setCompletionResumeSaving] = useState(false);
  const completionResumeSavingRef = useRef(false);
  const [completionFeedback, setCompletionFeedback] = useState<CompletionFeedback | null>(null);
  const [doNowCompletionHold, setDoNowCompletionHold] = useState<DoNowCompletionHold | null>(null);
  const [doNowCompletionSaving, setDoNowCompletionSaving] = useState(false);
  const [doNowExcludedProjectId, setDoNowExcludedProjectId] = useState<string | null>(null);
  const [completionFollowup, setCompletionFollowup] = useState<CompletionFollowup | null>(null);
  // P10-09 (§8.1): which choice is selected in the completion dialog.
  const [completionFollowupChoice, setCompletionFollowupChoice] = useState("");
  const [collapsedGroups, setCollapsedGroups] =
    useState<Record<string, boolean>>(readCollapsedGroups);
  // V170 A3: what the drop register / Button Builder dialog was opened with (and so whether it is
  // open). What is typed and picked in it lives in the dialog (useDropRegister).
  const [dropOpening, setDropOpening] = useState<DropDialogOpening | null>(null);
  const [groupDraft, setGroupDraft] = useState<string | null>(null);
  const [groupRenameDraft, setGroupRenameDraft] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [, setOverlayPageDragId] = useState<string | null>(null);
  // V170 A6: the value the settings dialog was opened with (and so whether it is open). The draft
  // being edited lives in the dialog (SettingsHost); App's code reaches it through settingsLiveRef.
  const [settingsDraft, setSettingsDraft] = useState<SettingsCenterDraft | null>(null);
  const settingsLiveRef = useRef<DialogDraftLink<SettingsCenterDraft> | null>(null);
  const [shortcutRecordingField, setShortcutRecordingField] = useState<ShortcutDraftField | null>(
    null,
  );
  const closeShortcutDisabled = useMemo(() => {
    if (shortcutRecordingField) return true;
    const settings = config?.settings;
    if (!settings) return false;
    return [
      settings.focusHotkey,
      settings.launcherHotkey,
      settings.miniHotkey,
      settings.instructionHotkey,
    ].some(isCloseShortcutValue);
  }, [config, shortcutRecordingField]);
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) =>
      navigateAppArrow(event, shortcutCaptureActiveRef.current);
    document.addEventListener("keydown", onKeyDown);
    const removeSettingsFieldEditing = installSettingsFieldEditing();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      removeSettingsFieldEditing();
    };
  }, []);
  const [helpGuideOpen, setHelpGuideOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionKey>("basic");
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogRequest | null>(null);
  const [softwareResetChoiceOpen, setSoftwareResetChoiceOpen] = useState(false);
  const [softwareResetChoiceBusy, setSoftwareResetChoiceBusy] = useState(false);
  const [softwareResetStage, setSoftwareResetStage] = useState<"idle" | "resetting" | "restart">(
    "idle",
  );
  // V170 A2: the value each session dialog was opened with (and so whether it is open). The draft
  // being typed lives in the dialog (SessionDialogs.tsx, useDialogDraft).
  const [manualSessionDraft, setManualSessionDraft] = useState<ManualSessionDraft | null>(null);
  const [sessionEditDraft, setSessionEditDraft] = useState<SessionEditDraft | null>(null);
  // V170 A4: the value the button edit dialog was opened with (and so whether it is open). The draft
  // being edited lives in the dialog (ButtonEditHost); Escape closes it through this ref, which the
  // dialog points at its own "discard changes?" check.
  const [buttonEditDraft, setButtonEditDraft] = useState<ButtonEditDraft | null>(null);
  const buttonEditRequestCloseRef = useRef<() => void>(() => setButtonEditDraft(null));
  const [dailyActivityCopying, setDailyActivityCopying] = useState(false);
  const [sidebarPointerDrag, setSidebarPointerDrag] = useState<SidebarDragPreview | null>(null);
  const [sidebarGroupPointerDrag, setSidebarGroupPointerDrag] =
    useState<SidebarGroupDragPreview | null>(null);
  const [todayPointerDrag, setTodayPointerDrag] = useState<TodayDragPreview | null>(null);
  const [projectPointerDrag, setProjectPointerDrag] = useState<ProjectDragPreview | null>(null);
  const [inboxPointerDrag, setInboxPointerDrag] = useState<InboxDragPreview | null>(null);
  const [wishlistGroupPointerDrag, setWishlistGroupPointerDrag] =
    useState<WishlistGroupDragPreview | null>(null);
  const [numberInputDragging, setNumberInputDragging] = useState<NumberInputDragField | null>(null);
  const [actionDragId, setActionDragId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [jsonDrop, setJsonDrop] = useState<"main" | "sidebar" | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importInitialText, setImportInitialText] = useState("");
  const [importInitialError, setImportInitialError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dashboardAnnouncement, setDashboardAnnouncement] = useState("");
  const sidebarPointerDragRef = useRef<SidebarPointerDrag | null>(null);
  const sidebarGroupPointerDragRef = useRef<SidebarGroupPointerDrag | null>(null);
  const todayPointerDragRef = useRef<TodayPointerDrag | null>(null);
  const projectPointerDragRef = useRef<ProjectPointerDrag | null>(null);
  const inboxPointerDragRef = useRef<InboxPointerDrag | null>(null);
  const wishlistGroupPointerDragRef = useRef<WishlistGroupPointerDrag | null>(null);
  const configSaveBlockedRef = useRef(false);
  // P10-11: the first-run guide must not appear while saves are blocked.
  const [configSaveBlocked, setConfigSaveBlocked] = useState(false);
  const resetInProgressRef = useRef(false);
  const writeGenerationRef = useRef(0);
  // V165 PR 2.7: every config write goes through one queue (see ConfigSaveQueue). It keeps the
  // last committed config (S) as the restore target for a failed save.
  const configSaverRef = useRef<ConfigSaveQueue | null>(null);
  const softwareResetChoiceOpenerRef = useRef<HTMLElement | null>(null);
  const softwareResetProgressRef = useRef<HTMLElement | null>(null);
  const confirmDialogRef = useRef<ConfirmDialogRequest | null>(null);
  const importOpenerRef = useRef<HTMLElement | null>(null);
  const lastDropRef = useRef<{ signature: string; at: number } | null>(null);
  const dragPathsRef = useRef<string[]>([]);
  const todayPickerOpenerRef = useRef<HTMLElement | null>(null);
  const todayPickerInitialItemsRef = useRef<TodayItem[]>([]);
  const projectListAnchorRef = useRef<{ id: string; index: number } | null>(null);
  const inboxListAnchorRef = useRef<{ id: string; index: number } | null>(null);
  const mainScrollAreaRef = useRef<HTMLDivElement | null>(null);
  const projectAutoScrollFrameRef = useRef<number | null>(null);
  const projectAutoScrollSpeedRef = useRef(0);
  const numberInputDragRef = useRef<NumberInputDrag | null>(null);
  const completionFeedbackTimerRef = useRef<number | null>(null);
  const completionFollowupTimerRef = useRef<number | null>(null);
  const seenCompletionFeedbackRef = useRef<Set<string>>(new Set());
  const queuedCompletionFollowupsRef = useRef<Set<string>>(new Set());
  const lastBackupErrorRef = useRef<string | null>(null);
  const [backupPlan, setBackupPlan] = useState<{ key: string | null; handled: boolean } | null>(null);
  const scheduleDailyBackup = useCallback((next: AppConfig, retry = false) => {
    const key = dailyBackupKey(next);
    setBackupPlan((previous) =>
      !retry && previous?.key === key ? previous : { key, handled: false },
    );
  }, []);
  const lastSettingsApplyErrorRef = useRef<string | null>(null);
  const shortcutCaptureActiveRef = useRef(false);
  const victoryInputRef = useRef<HTMLInputElement | null>(null);
  const victorySuggestionsRef = useRef<HTMLDivElement | null>(null);
  const victoryNavigationRef = useRef<HTMLButtonElement | null>(null);
  const victorySaveRef = useRef<Promise<boolean> | null>(null);
  const contextMenuReturnFocusRef = useRef<HTMLElement | null>(null);
  const confirmFocusReturnRef = useRef<HTMLElement | null>(null);
  const morningFocusDateRef = useRef<string | null>(null);
  const miniSnapshotRef = useRef<MiniTimerSnapshot>(inactiveMiniSnapshot());
  // V165 PR 3.8: the Do Now step the idle mini shows; written during render, sent by an effect.
  const miniDoNowRef = useRef<MiniDoNowSnapshot>({ kind: "none" });
  const miniDoNowProjectRef = useRef<LauncherProject | null>(null);
  const startDoNowProjectRef = useRef<
    (project: LauncherProject, timerKind: "short" | "normal" | "measure") => void
  >(() => {});
  const iconRequestIdsRef = useRef<Map<string, number>>(new Map());
  const iconRefreshGenerationRef = useRef(0);
  const notesSaveTimersRef = useRef<Map<string, number>>(new Map());
  const completionPromptRef = useRef<TimerCompletionPrompt | null>(null);
  completionPromptRef.current = completionPrompt;

  const requestConfirmation = useCallback((request: ConfirmDialogRequest) => {
    // V164 (E1): the confirm closes with a motion, so the focus goes back from the close handler
    // instead of waiting for the surface to leave the DOM.
    if (!confirmFocusReturnRef.current) {
      confirmFocusReturnRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setConfirmDialog((current) => {
      const next = current ?? request;
      confirmDialogRef.current = next;
      return next;
    });
  }, []);

  const queueLaunchQuestion = useLaunchQuestions(Boolean(confirmDialog), requestConfirmation);
  const requestDiscardConfirmation = useCallback(
    (onConfirm: () => void | boolean | Promise<void | boolean>) => {
      requestConfirmation({
        title: "入力内容を破棄して閉じますか？",
        message: "保存していない変更は失われます。",
        confirmLabel: "破棄して閉じる",
        cancelLabel: "戻る",
        tone: "danger",
        initialFocus: "cancel",
        onConfirm,
      });
    },
    [requestConfirmation],
  );

  const showCompletionFeedback = useCallback((feedback: CompletionFeedback) => {
    if (document.hidden || seenCompletionFeedbackRef.current.has(feedback.key)) return;
    seenCompletionFeedbackRef.current.add(feedback.key);
    if (completionFeedbackTimerRef.current !== null) {
      window.clearTimeout(completionFeedbackTimerRef.current);
    }
    setCompletionFeedback(feedback);
    completionFeedbackTimerRef.current = window.setTimeout(() => {
      completionFeedbackTimerRef.current = null;
      setCompletionFeedback((current) => (current?.key === feedback.key ? null : current));
    }, 1000);
  }, []);

  useEffect(
    () => () => {
      if (completionFeedbackTimerRef.current !== null) {
        window.clearTimeout(completionFeedbackTimerRef.current);
      }
      if (completionFollowupTimerRef.current !== null) {
        window.clearTimeout(completionFollowupTimerRef.current);
      }
    },
    [],
  );

  const dismissContextMenu = useCallback((restoreFocus = true) => {
    const returnTarget = contextMenuReturnFocusRef.current;
    contextMenuReturnFocusRef.current = null;
    setContextMenu(null);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        if (!returnTarget?.isConnected || shouldSkipFocusRestore(returnTarget)) return;
        returnTarget.focus();
      });
    }
  }, []);

  const captureDialogReturnFocus = useCallback(
    (returnFocusRef: { current: HTMLElement | null }) => {
      const activeElement =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (activeElement?.closest('[role="menu"]')) {
        const contextMenuOpener = contextMenuReturnFocusRef.current;
        returnFocusRef.current = contextMenuOpener?.isConnected ? contextMenuOpener : null;
        return;
      }
      returnFocusRef.current =
        activeElement?.isConnected &&
        !activeElement.closest('.modalBackdrop:not([data-exiting="true"])')
          ? activeElement
          : null;
    },
    [],
  );

  const restoreDialogFocus = useCallback(
    (returnFocusRef: { current: HTMLElement | null }, fallbackSelector?: string) => {
      const returnTarget = returnFocusRef.current;
      returnFocusRef.current = null;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const target = returnTarget?.isConnected
            ? returnTarget
            : fallbackSelector
              ? document.querySelector<HTMLElement>(fallbackSelector)
              : null;
          if (!target?.isConnected || shouldSkipFocusRestore(target)) return;
          target.focus();
        });
      });
    },
    [],
  );

  const closeProjectEditDialog = useCallback(
    (afterSuccessfulSave = false) => {
      if (!projectEditDraft || (!afterSuccessfulSave && projectEditSavingRef.current)) return;
      const dirty = !afterSuccessfulSave && projectEditIsDirtyRef.current();
      if (dirty) {
        requestDiscardConfirmation(() => {
          setProjectEditDraft(null);
          restoreDialogFocus(projectEditReturnFocusRef);
        });
        return;
      }
      const fallbackSelector = projectEditDraft.isNew
        ? undefined
        : `[data-project-id="${CSS.escape(projectEditDraft.id)}"] .nextStepProjectRegion`;
      setProjectEditDraft(null);
      restoreDialogFocus(projectEditReturnFocusRef, fallbackSelector);
    },
    [projectEditDraft, requestDiscardConfirmation, restoreDialogFocus],
  );

  const sourceEditBusyRef = useRef<string | null>(null);

  const closeNextStepEditDialog = useCallback(
    (afterSuccessfulSave = false) => {
      if (!nextStepEditDraft || (!afterSuccessfulSave && sourceEditBusyRef.current)) return;
      // The value the dialog was opened with, and the draft it holds now (V170 A5).
      const initialDraft = nextStepEditDraft;
      const editing = nextStepEditLiveRef.current?.get() ?? nextStepEditDraft;
      const hasNewInput = Boolean(
        editing.text.trim() ||
        editing.trigger.trim() ||
        editing.buttonIds.length ||
        editing.defaultTimerMinutes.trim() ||
        editing.shortTimerMinutes.trim() ||
        editing.expandTimerOnStart ||
        editing.startNoteTemplate.trim() ||
        editing.instructionPath.trim() ||
        editing.projectId !== initialDraft.projectId ||
        editing.legacyChoice !== initialDraft.legacyChoice ||
        editing.replacementChoice !== initialDraft.replacementChoice,
      );
      const dirty =
        !afterSuccessfulSave &&
        (editing.mode === "edit"
          ? JSON.stringify(editing) !== JSON.stringify(initialDraft)
          : hasNewInput);
      if (dirty) {
        requestDiscardConfirmation(() => {
          setNextStepOpenMenuOpen(false);
          setNextStepOpenPicker(null);
          setNextStepEditDraft(null);
          restoreDialogFocus(nextStepEditReturnFocusRef);
        });
        return;
      }
      const fallbackSelector = editing.projectId
        ? `[data-project-id="${CSS.escape(editing.projectId)}"] .nextStepActionRegion`
        : undefined;
      setNextStepOpenMenuOpen(false);
      setNextStepOpenPicker(null);
      setNextStepEditDraft(null);
      restoreDialogFocus(nextStepEditReturnFocusRef, fallbackSelector);
    },
    [nextStepEditDraft, requestDiscardConfirmation, restoreDialogFocus],
  );

  const openContextMenu = useCallback(
    (target: ContextMenuTarget, x: number, y: number, opener?: HTMLElement | null) => {
      contextMenuReturnFocusRef.current =
        opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setContextMenu({ ...target, x, y });
    },
    [],
  );

  const openContextMenuFromKeyboard = useCallback(
    (event: KeyboardEvent<HTMLElement>, target: ContextMenuTarget) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      event.preventDefault();
      event.stopPropagation();
      const opener = event.target instanceof HTMLElement
        ? (event.target.closest<HTMLElement>('button, [tabindex="0"]') ?? event.currentTarget)
        : event.currentTarget;
      const rect = opener.getBoundingClientRect();
      openContextMenu(target, rect.left, rect.bottom + 4, opener);
    },
    [openContextMenu],
  );

  const closeConfirmDialog = useCallback(() => {
    confirmDialogRef.current = null;
    setConfirmDialog(null);
    const opener = confirmFocusReturnRef.current;
    confirmFocusReturnRef.current = null;
    window.requestAnimationFrame(() => {
      // V170 F2: a Project deleted from its menu takes its opener with it; go to what replaced it.
      const returnTarget = focusReturnTarget(opener);
      if (!returnTarget?.isConnected || shouldSkipFocusRestore(returnTarget)) return;
      returnTarget.focus();
    });
  }, []);

  const buttonsById = useMemo(() => {
    const map = new Map<string, LauncherButton>();
    config?.buttons.forEach((button) => map.set(button.id, button));
    return map;
  }, [config]);

  const projectsById = useMemo(() => {
    const map = new Map<string, LauncherProject>();
    config?.projects.forEach((project) => map.set(project.id, project));
    return map;
  }, [config]);

  const staleNextStepProjects = useMemo(() => {
    if (!config) return [];
    const staleIds = new Set(staleNextStepProjectIds);
    return config.projects.filter(
      (project) => staleIds.has(project.id) && project.nextStep?.text.trim(),
    );
  }, [config, staleNextStepProjectIds]);
  // P10-05 (D11): the age of each stale Next Step, in whole days.
  const staleNextStepMap = useMemo(() => {
    const nowMs = Date.now();
    const map = new Map<string, number>();
    for (const project of staleNextStepProjects) {
      const days = nextStepStaleDays(project.nextStep, nowMs);
      if (days !== null && days >= 14) map.set(project.id, days);
    }
    return map;
  }, [staleNextStepProjects]);



  const buttonGroups = useMemo<ButtonGroup[]>(() => {
    if (!config) return [];

    const groups = new Map<string, LauncherButton[]>();
    config.buttons.forEach((button) => {
      const groupName = buttonGroupName(button);
      const buttons = groups.get(groupName) ?? [];
      buttons.push(button);
      groups.set(groupName, buttons);
    });

    return uniqueGroupNames(config).map((name) => ({ name, buttons: groups.get(name) ?? [] }));
  }, [config]);

  const groupNames = useMemo(() => {
    return buttonGroups.map((group) => group.name);
  }, [buttonGroups]);

  useEffect(() => {
    if (!expandedTimerOpen) return;
    // 背景を操作できないようにする。窓のボタンがあるヘッダーは含めない
    // (拡大タイマーの表示中も窓のボタンを押せるようにするため)。
    const background = document.querySelectorAll<HTMLElement>(".sidebar, #main-content");
    background.forEach((element) => { element.inert = true; });
    return () => background.forEach((element) => { element.inert = false; });
  }, [expandedTimerOpen]);

  useEffect(() => {
    if (!activeTimer) setExpandedTimerOpen(false);
  }, [activeTimer]);
  const timerRunning = activeTimer !== null;
  useEffect(() => {
    if (!expandedTimerOpen || !timerRunning) return;
    const leaseId = `expanded-timer-${Date.now()}-${Math.random()}`;
    let closed = false;
    const release = () => { void setDisplayAwake(leaseId, false).catch(() => undefined); };
    void setDisplayAwake(leaseId, true)
      .then(() => { if (closed) release(); })
      .catch(() => undefined);
    const renewal = window.setInterval(() => {
      if (!closed) void setDisplayAwake(leaseId, true).catch(() => undefined);
    }, 20_000);
    const visibilityCheck = window.setInterval(() => {
      const mainWindow = getCurrentWindow();
      void Promise.all([mainWindow.isVisible(), mainWindow.isMinimized()])
        .then(([visible, minimized]) => {
          if (!closed && (!visible || minimized)) setExpandedTimerOpen(false);
        })
        .catch(() => undefined);
    }, 1_000);
    window.addEventListener("pagehide", release);
    return () => {
      closed = true;
      window.clearInterval(renewal);
      window.clearInterval(visibilityCheck);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [expandedTimerOpen, timerRunning]);
  const visibleSidebarButtonGroups = useMemo(
    () =>
      buttonGroups
        .filter((group) => group.buttons.length > 0 || config?.groups.includes(group.name))
        .map((group) => ({
          name: group.name,
          buttons: group.buttons.filter(showButtonInSidebar),
        })),
    [buttonGroups, config?.groups],
  );
  const projectSelectableButtons = useMemo(
    () =>
      (config?.buttons ?? []).filter(
        (button) => showButtonInSidebar(button) || showButtonInOverlay(button),
      ),
    [config?.buttons],
  );
  const overlayPages = useMemo(() => config?.overlayPages ?? [], [config?.overlayPages]);
  // P10-08 (§7.2): "N分のうち … ・ HH:MM に終わります"; paused shows the pause note instead.
  const expandedTimerPlanLabel = (() => {
    if (!activeTimer || activeTimer.paused) return "";
    if (activeTimer.mode === "measure") return "時間を決めずに計測しています";
    const total = activeTimer.targetMinutes ?? config?.settings.defaultTimerMinutes ?? 25;
    const endsAt = new Date(timerBaselineMs(activeTimer) + total * 60_000);
    const ends = endsAt.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
    return `${total}分のうち ・ ${ends} に終わります`;
  })();
  // V165 PR 2.7: the mini window snapshot is rebuilt from a tick without re-rendering the
  // dashboard. Starting, pausing and changing the project still rebuild it here.
  const buildMiniSnapshot = useCallback(
    (
      timer: ActiveTimer | null,
      nowValue: number,
      projects: LauncherProject[] = configRef.current?.projects ?? [],
    ): MiniTimerSnapshot => {
      if (!timer) return inactiveMiniSnapshot();
      const project = timer.projectId
        ? projects.find((item) => item.id === timer.projectId)
        : undefined;
      const metrics = timerMetrics(timer, nowValue);
      const progressPercent =
        timer.mode === "countdown" && timer.targetMinutes !== null
          ? Math.min(
              100,
              Math.max(0, (metrics.elapsedSeconds / (timer.targetMinutes * 60)) * 100),
            )
          : null;
      return {
        active: true,
        label: timer.label,
        actionText: timerActionText(timer),
        mode: timer.mode,
        remainingClock: formatClock(
          timer.mode === "measure"
            ? metrics.elapsedSeconds
            : Math.max(0, metrics.remainingSeconds ?? 0),
        ),
        paused: timer.paused,
        progressPercent,
        projectId: project?.id ?? null,
        projectName: project?.name ?? "",
        projectColorId: project?.colorId ?? null,
        projectIconId: project?.iconId,
      };
    },
    [],
  );
  const miniSnapshot = useMemo<MiniTimerSnapshot>(
    () => buildMiniSnapshot(activeTimer, timerNowSnapshot(), config?.projects ?? []),
    [activeTimer, buildMiniSnapshot, config?.projects],
  );
  // memo が新しくなった時だけ入れる(描き直すたびに、1 秒ごとの新しい物を古い物で上書きしない)。
  useLayoutEffect(() => {
    miniSnapshotRef.current = miniSnapshot;
  }, [miniSnapshot]);

  const queueIcon = useIconBatch(setButtonIconSources);
  const refreshButtonIcon = useCallback(async (button: LauncherButton, force = false) => {
    const generation = iconRefreshGenerationRef.current;
    if (!buttonHasIconCacheSource(button)) return;
    if (iconRequestIdsRef.current.has(button.id)) return;

    iconRequestIdsRef.current.set(button.id, generation);
    try {
      if (force) {
        setButtonIconSources((current) => {
          const next = { ...current };
          delete next[button.id];
          return next;
        });
        await deleteButtonIconCache(button.id);
      }
      const source = await ensureButtonIconCache(button);
      if (generation !== iconRefreshGenerationRef.current) return;
      if (source) {
        queueIcon(button.id, source, () => generation === iconRefreshGenerationRef.current &&
          Boolean(configRef.current?.buttons.some(item => item.id === button.id)));
      } else if (force) {
        setButtonIconSources((current) => {
          const next = { ...current };
          delete next[button.id];
          return next;
        });
      }
    } catch {
      if (force && generation === iconRefreshGenerationRef.current) {
        setButtonIconSources((current) => {
          const next = { ...current };
          delete next[button.id];
          return next;
        });
      }
    } finally {
      if (iconRequestIdsRef.current.get(button.id) === generation) {
        iconRequestIdsRef.current.delete(button.id);
      }
    }
  }, [queueIcon]);

  const applyDoNowResponse = useCallback((response: DoNowResponse) => {
    setDoNowResponse(response);
    // A picked Project that is no longer offered returns to the first candidate and stays there.
    setDoNowPickedProjectId((picked) =>
      picked !== null && !response.candidates.some((candidate) => candidate.projectId === picked)
        ? null
        : picked,
    );
  }, []);

  const homeRequest = useRef(0);
  const [homeReadFailed, setHomeReadFailed] = useState(false);
  const lastSessionWarning = useRef<string | null>(null);
  const refreshDoNow = useCallback(async () => {
    const request = ++homeRequest.current;
    const generation = writeGenerationRef.current;
    try {
      const response = await loadDoNowCandidates();
      if (request !== homeRequest.current || generation !== writeGenerationRef.current) return false;
      applyDoNowResponse(response);
      setHomeReadFailed(false);
      setTodaySessionMinutes(response.totalMinutes);
      setTodaySessionDate(response.date);
      if (response.warning && response.warning !== lastSessionWarning.current) {
        showToast("warn", response.warning);
      }
      lastSessionWarning.current = response.warning ?? null;
      return true;
    } catch (error) {
      if (request !== homeRequest.current || generation !== writeGenerationRef.current) return false;
      const message = error instanceof Error ? error.message : String(error);
      setHomeReadFailed(true);
      showToast("error", `今やる一手を読めません: ${message}`);
      return false;
    }
  }, [applyDoNowResponse, showToast]);

  useEffect(() => {
    if (doNowCompletionHold && config?.today.date !== doNowCompletionHold.date) {
      setDoNowCompletionHold(null);
    }
  }, [config?.today.date, doNowCompletionHold]);

  useEffect(() => {
    setDoNowExcludedProjectId(null);
  }, [config?.today.date]);

  // V160-B4: keep the Do Now chip's page in step with the chosen ZIP and with saves from the
  // instruction window (the Rust save command emits this event).
  useEffect(() => {
    const picked = doNowPickedProjectId;
    const offer =
      doNowResponse?.candidates.find((candidate) => candidate.projectId === picked) ??
      doNowResponse?.candidates[0];
    const project = offer
      ? config?.projects.find((entry) => entry.id === offer.projectId)
      : undefined;
    const path = project?.nextStep?.instructionPath?.trim() ?? "";
    const fileName = path.split(/[\\/]/).pop() ?? "";
    if (!path || !isInstructionBookName(fileName)) {
      setDoNowBookPage(null);
      return;
    }
    let disposed = false;
    const refresh = () => {
      void loadInstructionBookState(path)
        .then((state) => {
          if (!disposed) setDoNowBookPage(state.lastPage >= 2 ? state.lastPage : null);
        })
        .catch(() => {
          if (!disposed) setDoNowBookPage(null);
        });
    };
    refresh();
    const unlisten = listen(INSTRUCTION_BOOK_STATE_CHANGED_EVENT, () => refresh());
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop());
    };
  }, [config, doNowResponse, doNowPickedProjectId]);

  const refreshSessions = useCallback(async () => {
    await refreshDoNow();
  }, [refreshDoNow]);

  const refreshTodayActivity = useCallback(async () => {
    try {
      const response = await loadSessionEntries({ dateScope: "today" });
      setTodayActivityEntries(response.entries);
      setTodayActivityDate(response.date);
      if (response.warning) {
        showToast("warn", response.warning);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `今日やったことを読み込めません: ${message}`);
    }
  }, [showToast]);

  const applyWeeklyReview = useCallback((response: WeeklyReviewResponse) => {
    setReviewFailed(false);
    setWeeklyReview(response);
  }, []);

  const entriesRequest = useRef(0);
  const overviewRequest = useRef(0);
  const historyWrites = useRef({ revision: 0, saving: 0 });
  const queryRef = useRef({ query: sessionSearch, projectId: sessionProjectFilter || null, dateScope: sessionDateScope });
  queryRef.current = { query: sessionSearch, projectId: sessionProjectFilter || null, dateScope: sessionDateScope };
  const refreshEntries = useCallback(async () => {
    const id = ++entriesRequest.current;
    try {
      const entries = await loadSessionEntries(queryRef.current);
      if (id !== entriesRequest.current) return;
      setSessionEntries(entries);
      if (entries.warning) showToast("warn", entries.warning);
    } catch (error) {
      if (id === entriesRequest.current) showToast("error", "記録を読めません: " + String(error));
    }
  }, [showToast]);
  const refreshOverview = useCallback(async () => {
    const id = ++overviewRequest.current;
    const notesRevision = historyWrites.current.revision;
    try {
      const [summary, weekEntries, allEntries, history, review, freshness] =
        await Promise.all([
          loadSessionSummary(),
          loadSessionEntries({ dateScope: "week" }),
          loadSessionEntries({ dateScope: "all" }),
          loadNotesHistory(),
          loadWeeklyReview(),
          loadNextStepFreshness(),
        ]);
      if (id !== overviewRequest.current) return;
      setSessionSummary(summary);
      setRecordsWeekSessions(weekEntries.entries);
      setRecordsAllSessions(allEntries.entries);
      if (historyWrites.current.revision === notesRevision && !historyWrites.current.saving &&
          !Array.from(notesSaveTimersRef.current.keys()).some(key => key.startsWith("history-"))) {
        setNotesHistory(history);
      }
      applyWeeklyReview(review);
      setStaleNextStepProjectIds(freshness.staleProjectIds);
    } catch (error) {
      if (id !== overviewRequest.current) return;
      setReviewFailed(true);
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `記録を読めません: ${message}`);
    }
  }, [applyWeeklyReview, showToast]);
  const refreshRecords = useCallback(async () => {
    await Promise.all([refreshEntries(), refreshOverview()]);
  }, [refreshEntries, refreshOverview]);

  const refreshNextStepSuggestions = useCallback(async (projectId: string | null | undefined) => {
    if (!projectId) {
      setProjectNextStepSuggestions([]);
      return;
    }

    try {
      const suggestions = await loadNextStepSuggestions(projectId);
      setProjectNextStepSuggestions(suggestions);
    } catch {
      setProjectNextStepSuggestions([]);
    }
  }, []);

  const refreshConfig = useCallback(
    async (toastOnSuccess = false) => {
      if (resetInProgressRef.current) return;
      try {
        const registration = loadShortcutRegistrationStatus().catch(() => ({
          main: false,
          launcher: false,
          mini: false,
          instruction: false,
        }));
        if (resetInProgressRef.current) return;
        void registration.then(status => { if (!resetInProgressRef.current) setShortcutRegistration(status); });
        // v1.8.0 E3 (敵対的レビュー H-17): read after the saves already queued, through the same
        // queue, so the screen does not go back to the file as it was before them.
        // v2.0.1 R2 (敵対的レビュー H-12): what was read is put on the screen inside the same turn of
        // the queue, with no wait in between, and only when nothing was changed on the screen (or
        // restored) while the file was read; a newer change stays.
        const readAndCommit = async () => {
          const before = configRef.current;
          const generation = writeGenerationRef.current;
          const read = await loadConfig();
          // リセットの間に読み終わった古い設定を入れない。
          if (resetInProgressRef.current) return null;
          if (generation !== writeGenerationRef.current || before !== configRef.current)
            return null;
          configSaveBlockedRef.current = read.saveBlocked;
          setConfigSaveBlocked(read.saveBlocked);
          adoptions.observe(read.config);
          if (!read.saveBlocked) observeRest(read.config, true);
          configSaverRef.current?.noteCommitted(read.config);
          configRef.current = read.config;
          setConfig(read.config);
          return read;
        };
        const saver = configSaverRef.current;
        const response = saver ? await saver.reload(readAndCommit) : await readAndCommit();
        if (!response) return;
        setBackupPath(response.backupPath);
        setBanner(response.error ?? null);
        setLoading(false);
        scheduleDailyBackup(response.config, Boolean(lastBackupErrorRef.current));
        if (toastOnSuccess) {
          showToast("ok", "設定を再読み込みしました");
        }
      } catch (error) {
        configSaveBlockedRef.current = true;
        setConfigSaveBlocked(true);
        const message = error instanceof Error ? error.message : String(error);
        setBanner(message);
        setBackupPath("");
        showToast("error", `設定を読めません: ${message}`);
      } finally {
        setLoading(false);
      }
    },
    [adoptions, observeRest, scheduleDailyBackup, showToast],
  );

  const configuredDayStartHour = config?.settings.dayStartHour;
  const storedTodayDate = config?.today.date;
  useEffect(() => {
    if (configuredDayStartHour === undefined || !storedTodayDate) return;
    const checkDay = () => {
      const dayKey = localDayKey(new Date(), configuredDayStartHour);
      setObservedDayKey((current) => (current === dayKey ? current : dayKey));
      if (configRef.current?.today.date === dayKey) {
        lastDayRefreshRef.current = "";
      } else if (lastDayRefreshRef.current !== dayKey) {
        lastDayRefreshRef.current = dayKey;
        void refreshConfig();
      }
    };
    let timer: number;
    const schedule = () => {
      window.clearTimeout(timer);
      checkDay();
      // Hidden windows still own the day boundary, including when the mini window is in use.
      const now = new Date();
      const boundary = new Date(now);
      boundary.setHours(configuredDayStartHour, 0, 0, 0);
      if (boundary <= now) boundary.setDate(boundary.getDate() + 1);
      timer = window.setTimeout(schedule, document.hidden ? Math.min(30000, boundary.getTime() - now.getTime()) : 1000);
    };
    schedule();
    window.addEventListener("focus", checkDay);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", checkDay);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [configuredDayStartHour, storedTodayDate, refreshConfig]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const recovery = await getSoftwareResetRecoveryForBoot();
        if (active && recovery) {
          // v1.8.0 E2 (H-13): a failed recovery's note carries no snapshot; nothing is put back.
          if (Object.keys(recovery.localStorageSnapshot ?? {}).length > 0) {
            restoreSoftwareResetStorage(recovery.localStorageSnapshot);
            setCollapsedGroups(readCollapsedGroups());
          }
          await acknowledgeSoftwareResetRecovery();
          showToast("warn", recovery.message);
        }
      } catch (error) {
        if (active) {
          const message = error instanceof Error ? error.message : String(error);
          showToast("error", `ソフトウェアリセットの復旧を完了できません: ${message}`);
        }
      }
      if (active) void refreshConfig();
    })();
    const unlisten = listenForConfigChanges(() => {
      window.setTimeout(() => void refreshConfig(), 250);
    });
    const notesSaveTimers = notesSaveTimersRef.current;

    return () => {
      active = false;
      unlisten.then((dispose) => dispose()).catch(() => undefined);
      notesSaveTimers.forEach((timer) => window.clearTimeout(timer));
      notesSaveTimers.clear();
    };
  }, [refreshConfig, showToast]);

  useEffect(() => {
    if (activeView === "records") {
      void refreshOverview();
      // V165 PR 2.5: the records tab shows "今日やったこと", so opening it (or crossing midnight
      // while it is open) reads today's sessions again.
      void refreshTodayActivity();
    }
    const generation = overviewRequest;
    return () => { generation.current++; };
  }, [activeView, config?.today.date, refreshOverview, refreshTodayActivity]);

  const previousSearch = useRef(sessionSearch);
  useEffect(() => {
    if (activeView !== "records") return;
    const delay = previousSearch.current !== sessionSearch && sessionSearch.length > 0;
    previousSearch.current = sessionSearch;
    const timer = delay ? window.setTimeout(() => void refreshEntries(), 180) : undefined;
    if (!delay) void refreshEntries();
    const generation = entriesRequest;
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [activeView, config?.today.date, sessionSearch, sessionDateScope, sessionProjectFilter, refreshEntries]);

  // Weekly summaries and the full list of activities belong to Records.
  useEffect(() => {
    if (!storedTodayDate) return;
    let disposed = false;
    void loadNextStepFreshness()
      .then((result) => { if (!disposed) setStaleNextStepProjectIds(result.staleProjectIds); })
      .catch(() => undefined);
    return () => { disposed = true; };
  }, [storedTodayDate]);

  useEffect(() => {
    if (loading || !storedTodayDate) return;
    const warmup = window.setTimeout(() => void loadRecordsView().catch(() => undefined), 600);
    return () => window.clearTimeout(warmup);
  }, [loading, storedTodayDate]);

  useEffect(() => {
    if (loading || configSaveBlocked || !backupPlan?.key || backupPlan.handled) return;
    let disposed = false;
    let started = false;
    const start = () => {
      if (started || disposed || resetInProgressRef.current) return;
      started = true;
      void runDailyBackup().then(() => {
        if (!disposed) lastBackupErrorRef.current = null;
      }).catch((error) => {
        if (disposed || resetInProgressRef.current) return;
        const message = error instanceof Error ? error.message : String(error);
        if (lastBackupErrorRef.current !== message) showToast("warn", `バックアップできません: ${message}`);
        lastBackupErrorRef.current = message;
      });
    };
    // Let the dashboard paint first. A hidden main window (dictionary-only
    // launch) may never receive an animation frame, so keep a fallback.
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(start);
    });
    const fallback = window.setTimeout(start, 1500);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, [loading, configSaveBlocked, backupPlan, showToast]);

  useEffect(() => {
    if (config) {
      void refreshDoNow();
    }
  }, [config, refreshDoNow]);

  useEffect(() => {
    if (!config || activeView !== "main" || config.today.victory.text.trim()) return;
    if (morningFocusDateRef.current === config.today.date) return;

    morningFocusDateRef.current = config.today.date;
    window.requestAnimationFrame(() => {
      const button = victoryNavigationRef.current;
      if (!button) return;
      // The automatic focus shows no ring (cleared on blur / key press by clearVictoryAutoFocus).
      button.dataset.autoFocus = "";
      button.focus({ preventScroll: true });
    });
  }, [activeView, config]);

  // Keyed on the timer instance, not the timer object: pause/resume replace the object, and
  // re-creating the interval each time starves it when the buttons are pressed faster than a tick.
  const activeTimerInstanceId = activeTimer?.instanceId ?? null;
  useEffect(() => {
    if (activeTimerInstanceId === null) return undefined;
    const timer = window.setInterval(() => {
      const value = Date.now();
      // V165 PR 2.7: the tick goes to the external store (clock parts and the expiry controller),
      // never through setState, so the dashboard does not re-render once a second.
      publishTimerNow(value);
      const snapshot = buildMiniSnapshot(activeTimerRef.current, value);
      miniSnapshotRef.current = snapshot;
      void emit(MINI_TIMER_SNAPSHOT_EVENT, snapshot).catch(() => undefined);
    }, TIMER_TICK_MS);
    return () => window.clearInterval(timer);
  }, [activeTimerInstanceId, buildMiniSnapshot]);

  useEffect(() => {
    if (!config) return;
    const buttonIds = new Set(config.buttons.map((button) => button.id));
    setButtonIconSources((current) => {
      const next = Object.fromEntries(
        Object.entries(current).filter(([buttonId]) => buttonIds.has(buttonId)),
      );
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });

    config.buttons.forEach((button) => {
      if (!buttonIconSources[button.id]) {
        void refreshButtonIcon(button);
      }
    });
  }, [buttonIconSources, config, refreshButtonIcon]);

  // V165 PR 3.12: the dictionary's ↻ read the icons again. Same file names, so each new picture
  // gets a new address, or the sidebar would keep the old one.
  useEffect(() => {
    let version = 0;
    const unlisten = listen<string[]>(BUTTON_ICONS_REFRESHED_EVENT, (event) => {
      const ids = new Set(event.payload);
      const buttons = (configRef.current?.buttons ?? []).filter((button) => ids.has(button.id));
      version += 1;
      const stamp = version;
      for (const button of buttons) {
        void ensureButtonIconCache(button)
          .catch(() => null)
          .then((source) =>
            setButtonIconSources((current) => {
              const next = { ...current };
              if (source) next[button.id] = `${source}${source.includes("?") ? "&" : "?"}v=${stamp}`;
              else delete next[button.id];
              return next;
            }),
          );
      }
    });
    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);

  // V165 PR 2.7: the save queue owns the ordering and the failure fallback; this component only
  // supplies the real write, the React state and the toasts.
  if (configSaverRef.current === null) {
    const saver = new ConfigSaveQueue({
      save: saveConfig,
      applySettings: () => reapplyDashboardSettings(),
      readCurrent: () => configRef.current,
      commit: (next) => {
        configRef.current = next;
        setConfig(next);
      },
      generation: () => writeGenerationRef.current,
      resetInProgress: () => resetInProgressRef.current,
      onSaveFailed: (message, overrideMessage) => {
        setBanner(message);
        showToast("error", overrideMessage ?? `保存できません: ${message}`);
      },
      onApplyFailed: (message) => {
        const warning = `保存しましたが、ショートカットを登録できません: ${message}`;
        setBanner(warning);
        if (message !== lastSettingsApplyErrorRef.current) {
          lastSettingsApplyErrorRef.current = message;
          showToast("warn", warning);
        }
      },
      onApplied: () => {
        lastSettingsApplyErrorRef.current = null;
      },
      onCommitted: (saved) => {
        scheduleDailyBackup(saved);
        adoptions.observe(saved);
        observeRest(saved);
        setBanner(null);
        // V163-C8: the Dictionary window keeps its own copy, so it is told about every save here.
        void notifyDictionaryConfigChanged();
        // P10-05 (D11): a successful save can change which Next Steps are stale, so the
        // list is read again from the saved config.
        void loadNextStepFreshness()
          .then((freshness) => setStaleNextStepProjectIds(freshness.staleProjectIds))
          .catch(() => undefined);
      },
      afterApply: () => {
        void loadShortcutRegistrationStatus()
          .then((registration) => setShortcutRegistration(registration))
          .catch(() =>
            setShortcutRegistration({ main: false, launcher: false, mini: false, instruction: false }),
          );
      },
    });
    if (configRef.current) saver.noteCommitted(configRef.current);
    configSaverRef.current = saver;
  }

  const persistConfig = useCallback(
    (
      nextConfig: AppConfig,
      applySettingsAfterSave = false,
      options?: { errorToastMessage?: string; swap?: SwapRequest },
    ): Promise<PersistResult> => {
      if (configSaveBlockedRef.current) {
        const message = "設定ファイルに問題があるため、元データを保護して保存を停止しています";
        setBanner(message);
        showToast("error", options?.errorToastMessage ?? message);
        return Promise.resolve("save_failed");
      }
      const next = options?.swap ? nextConfig : invalidateSwaps(configRef.current, nextConfig);
      return configSaverRef.current!.persist(limitToday(next), applySettingsAfterSave, options);
    },
    [showToast],
  );

  // V165 PR 2.7: commands other than a save can also return a whole config (import / undo / backup
  // restore / reload). They are committed configs too, so the queue's fallback target stays exact.
  const commitServerConfig = useCallback((next: AppConfig, restored?: { backupError?: string | null }) => {
    configRef.current = next;
    adoptions.observe(next);
    observeRest(next, true);
    configSaverRef.current?.noteCommitted(next);
    if (restored) {
      // restore_backup already attempted today's backup, even if the folder changed.
      // Cancel any pending start. A later reload can retry a failed backup.
      lastBackupErrorRef.current = restored.backupError ?? null;
      setBackupPlan({ key: dailyBackupKey(next), handled: true });
    } else {
      scheduleDailyBackup(next);
    }
    setConfig(next);
  }, [adoptions, observeRest, scheduleDailyBackup]);

  // The settings screen's compensation write after a failed apply, through the same queue.
  const rollbackSettingsSave = useCallback(
    (previousConfig: AppConfig): Promise<PersistResult> =>
      configSaverRef.current!.rollbackAfterApplyFailure(previousConfig),
    [],
  );

  // V170 A8: the other windows (the mini timer, the instruction and dictionary windows, and the
  // global shortcut and launch request events) live in useAppWindows; the code is the one that
  // was here.
  const {
    finishMainEnter,
    hideMiniWindow,
    mainPresence,
    miniTransitioning,
    openDictionaryManually,
    openInstructionsManually,
    requestMiniWindowPositionReset,
    returnToMain,
    toggleDictionaryFromShortcut,
    toggleMiniMode,
  } = useAppWindows({
    activeTimerRef,
    buildMiniSnapshot,
    config,
    configRef,
    expandedTimerOpen,
    persistConfig,
    requestConfirmation,
    showToast,
    testProfile,
  });

  const regenerateIconCache = useCallback(async () => {
    if (!config) return false;
    const targets = config.buttons.filter(buttonHasIconCacheSource);
    if (targets.length === 0) {
      showToast("warn", "再生成できるアイコンがありません");
      return false;
    }

    await Promise.all(targets.map((button) => refreshButtonIcon(button, true)));
    showToast("ok", `アイコンキャッシュを再生成しました (${targets.length}件)`);
    return true;
  }, [config, refreshButtonIcon, showToast]);

  const requestIconCacheRegeneration = useCallback(() => {
    if (!config) return;
    const targetCount = config.buttons.filter(buttonHasIconCacheSource).length;
    if (targetCount === 0) {
      showToast("warn", "再生成できるアイコンがありません");
      return;
    }

    requestConfirmation({
      title: "アイコンキャッシュを再生成しますか？",
      subject: `${targetCount}件の登録済みアイコン`,
      message: "登録数によっては完了まで少し時間がかかります。",
      confirmLabel: "再生成する",
      processingLabel: "再生成しています…",
      tone: "warning",
      onConfirm: regenerateIconCache,
    });
  }, [config, regenerateIconCache, requestConfirmation, showToast]);

  const openBackupFolder = useCallback(async () => {
    try {
      const path = await openConfigBackups();
      setBackupPath(path);
      showToast("ok", "バックアップフォルダを開きました");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `バックアップを開けません: ${message}`);
    }
  }, [showToast]);

  const openRuntimeDataFolder = useCallback(async () => {
    try {
      await openDataFolder();
      showToast("ok", "データフォルダを開きました");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `データフォルダを開けません: ${message}`);
    }
  }, [showToast]);


  const {
    copyTodayActivityLog,
    openManualSessionDialog,
    saveManualSession,
    openSessionEditDialog,
    saveSessionEdit,
    requestSessionDelete,
  } = useSessionLogs({
    activeView,
    config,
    dailyActivityCopying,
    refreshRecords,
    refreshSessions,
    refreshTodayActivity,
    requestConfirmation,
    setDailyActivityCopying,
    setManualSessionDraft,
    setSessionEditDraft,
    setSessionEntries,
    setSessionSummary,
    showToast,
  });

  const {
    addInstructionFolder,
    beginShortcutRecording,
    cancelNumberInputDrag,
    chooseBackupFolder,
    chooseBackupZipForRestore,
    closeSoftwareResetChoice,
    continueSoftwareReset,
    finishNumberInputDrag,
    finishShortcutRecording,
    openSettingsCenter,
    reloadInstructionList,
    removeInstructionFolder,
    requestClearBackupFolder,
    requestCloseSettings,
    requestInstructionWindowPositionReset,
    requestSoftwareReset,
    requestTaskReset,
    saveSettingsCenter,
    startNumberInputDrag,
    updateNumberInputDrag,
  } = useSettingsAndMaintenance({
    clearRest: clearCompletionState,
    autoStartPending, setAutoStartBusy,
    actions: {
      commitServerConfig,
      persistConfig,
      refreshRecords,
      refreshConfig,
      refreshSessions,
      refreshTodayActivity,
      requestConfirmation,
      requestDiscardConfirmation,
      rollbackSettingsSave,
      showToast,
    },
    refs: {
      activeTimerRef,
      completionFollowupTimerRef,
      completionPromptRef,
      configRef,
      configSaveBlockedRef,
      confirmFocusReturnRef,
      earlyStopRef,
      iconRefreshGenerationRef,
      iconRequestIdsRef,
      lastSettingsApplyErrorRef,
      nextStepEditLiveRef,
      notesSaveTimersRef,
      numberInputDragRef,
      resetInProgressRef,
      settingsLiveRef,
      shortcutCaptureActiveRef,
      softwareResetChoiceOpenerRef,
      timerStartRequestRef, restoringRef,
      writeGenerationRef,
    },
    setters: {
      setActiveTimer,
      setBackupPath,
      setBanner,
      setButtonEditDraft,
      setButtonIconSources,
      setCompletionPrompt,
      setConfig,
      setConfigSaveBlocked,
      setContextMenu,
      setDropOpening,
      setGroupDraft,
      setGroupRenameDraft,
      setInstructionSettingsBusy,
      setManualSessionDraft,
      setNextStepEditDraft,
      setNotesSaveStatus,
      setNumberInputDragging,
      setProjectEditDraft,
      setSessionEditDraft,
      setSettingsDraft,
      setSettingsSection,
      setShortcutRecordingField,
      setShortcutRegistration,
      setSoftwareResetChoiceBusy,
      setSoftwareResetChoiceOpen,
      setSoftwareResetStage,
    },
    state: {
      activeView,
      config,
      nextStepEditDraft,
      settingsDraft,
      shortcutRecordingField,
      softwareResetChoiceBusy,
      testProfile,
    },
  });

  useEffect(() => {
    if (!shortcutRecordingField) return;
    const captureShortcut = (event: globalThis.KeyboardEvent) => {
      if (event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        void finishShortcutRecording();
        return;
      }
      const shortcut = shortcutFromKeyboardEvent(event);
      if (shortcut === undefined) return;
      if (shortcut === null) {
        showToast("warn", "英数字、F1〜F12、Spaceのいずれかを押してください");
        return;
      }
      // V170 A6: the settings dialog holds the draft; change it there.
      settingsLiveRef.current?.update((current) => ({
        ...current,
        [shortcutRecordingField]: shortcut,
      }));
      void finishShortcutRecording();
    };
    window.addEventListener("keydown", captureShortcut, true);
    return () => window.removeEventListener("keydown", captureShortcut, true);
  }, [finishShortcutRecording, shortcutRecordingField, showToast]);

  useEffect(() => {
    if (settingsDraft !== null || !shortcutCaptureActiveRef.current) return;
    void finishShortcutRecording();
  }, [finishShortcutRecording, settingsDraft]);




  const closeTodayPicker = useCallback(() => {
    const opener = todayPickerOpenerRef.current;
    todayPickerOpenerRef.current = null;
    setTodayPickerOpen(false);
    setTodayPickerDraftItems([]);
    setTodayPickerSaving(false);
    setTodayPickerDragIndex(null);
    setTodayPickerFilter("all");
    setTodayPickerAddedWishes([]);
    todayPickerQuickTextLiveRef.current?.update("");
    window.requestAnimationFrame(() => {
      // Never steal focus from a dialog that opened while the Picker was closing. The Picker itself
      // stays in the DOM while its close motion runs (V164), so focus still inside it means「戻す」.
      const active = document.activeElement;
      const insideClosingPicker =
        active instanceof HTMLElement && active.closest(".todayPickerDialog") !== null;
      if (active instanceof HTMLElement && active !== document.body && !insideClosingPicker) return;
      if (opener?.isConnected) opener.focus();
    });
  }, []);

  // P10-10 (§6.1): closing never saves; a changed draft only asks before discarding it.
  // V163-B7: wishes added in the Picker and an unsent quick-add line count as unsaved too.
  const requestCloseTodayPicker = useCallback(() => {
    if (todayPickerSaving) return;
    const dirty =
      JSON.stringify(todayPickerDraftItems) !== JSON.stringify(todayPickerInitialItemsRef.current) ||
      todayPickerAddedWishes.length > 0 ||
      (todayPickerQuickTextLiveRef.current?.get() ?? "").trim().length > 0;
    if (dirty) {
      requestDiscardConfirmation(() => {
        closeTodayPicker();
        return true;
      });
      return;
    }
    closeTodayPicker();
  }, [
    closeTodayPicker,
    requestDiscardConfirmation,
    todayPickerAddedWishes,
    todayPickerDraftItems,
    todayPickerSaving,
  ]);

  const openTodayPicker = useCallback((opener: HTMLElement) => {
    if ((configRef.current?.today.items.length ?? TODAY_ITEM_LIMIT) >= TODAY_ITEM_LIMIT) return;
    const initialItems = (configRef.current?.today.items ?? []).map((item) => ({
      ...item,
      ...(item.buttonIds ? { buttonIds: [...item.buttonIds] } : {}),
    }));
    todayPickerOpenerRef.current = opener;
    todayPickerInitialItemsRef.current = initialItems;
    setTodayPickerDraftItems(initialItems);
    setTodayPickerDragIndex(null);
    // V163-B7: every open starts on すべて with no quick-added wishes and an empty quick-add line.
    setTodayPickerFilter("all");
    setTodayPickerAddedWishes([]);
    todayPickerQuickTextLiveRef.current?.update("");
    setTodayPickerOpen(true);
  }, []);


  const refreshInstructionChoicesRef = useRef<() => Promise<void>>(async () => {});

  const withoutSourceFromToday = (currentConfig: AppConfig, sourceKeys: string[]) => {
    const matchingSourceKeys = new Set(sourceKeys);
    const selectionMutationTokens = { ...currentConfig.today.selectionMutationTokens };
    sourceKeys.forEach((sourceKey) => delete selectionMutationTokens[sourceKey]);
    return {
      ...currentConfig.today,
      items: currentConfig.today.items.filter(
        (item, todayIndex) => !matchingSourceKeys.has(todaySourceKey(item, todayIndex)),
      ),
      candidateExcludedSourceKeys: currentConfig.today.candidateExcludedSourceKeys.filter(
        (sourceKey) => !matchingSourceKeys.has(sourceKey),
      ),
      selectionMutationTokens,
    };
  };

  const {
    inboxAddTextLiveRef,
    inboxAddProjectId,
    setInboxAddProjectId,
    inboxAddOpen,
    inboxAddSaving,
    inboxAddError,
    setInboxAddError,
    inboxEditingIndex,
    sourceEditSaving,
    setSourceEditSaving,
    inboxEditDraft,
    inboxEditTextLiveRef,
    inboxEditProjectId,
    setInboxEditProjectId,
    inboxEditButtonIds,
    setInboxEditButtonIds,
    inboxEditInstructionPath,
    setInboxEditInstructionPath,
    inboxEditInstructionOpenOnStart,
    setInboxEditInstructionOpenOnStart,
    inboxOpen,
    setInboxOpen,
    sourceEditOriginRef,
    addInboxItem,
    sourceEditBlockReason,
    sourceEditBlocked,
    warnSourceEditBlocked,
    saveSourceEdit,
    beginInboxEdit,
    commitInboxEdit,
    isTimerActiveForSource,
    completeInboxItem,
    deleteInboxItem,
    closeInboxAddDialog,
    closeInboxEditDialog,
    openInboxAddDialog,
  } = useWishlistAndSources({
    openList: () => setProjectsOpen(true),
    config,
    configRef,
    persistConfig,
    showToast,
    activeTimerRef,
    setContextMenu,
    requestConfirmation,
    requestDiscardConfirmation,
    sourceEditBusyRef,
    refreshInstructionChoices: () => refreshInstructionChoicesRef.current(),
    withoutSourceFromToday,
    projectsById,
  });

  const {
    chooseLegacyNextStepSettings,
    clearProjectNextStep,
    openNextStepEditor,
    openProjectAddDialog,
    openProjectEditDialog,
    openProjectManagement,
    promoteInboxToNextStep,
    promoteWishlistToProject,
    refreshInstructionChoices,
    removeProjectNextStep,
    requestProjectDeletion,
    saveNextStepEdit,
    saveProjectEdit,
    selectNextStepDecisionMode,
    selectNextStepProject,
    selectPromotedWishlist,
    canSetProjectWeeklyFocus,
    setWeeklyReviewProjectFocus,
  } = useProjectsAndNextSteps({
    activeTimerRef,
    closeNextStepEditDialog,
    closeProjectEditDialog,
    config,
    configRef,
    persistConfig,
    refreshInstructionChoicesRef,
    requestConfirmation,
    captureDialogReturnFocus,
    saveSourceEdit,
    setSourceEditSaving,
    setContextMenu,
    showProjects: () => { setInboxOpen(false); setProjectsOpen(true); },
    showToast,
    sourceEditBlockReason,
    sourceEditBusyRef,
    sourceEditOriginRef,
    warnSourceEditBlocked,
    setProjectNextStepSuggestions,
    projectEditDraft,
    setProjectEditDraft,
    setProjectEditSaving,
    setNextStepEditDraft,
    setNextStepOpenMenuOpen,
    setNextStepOpenPicker,
    setInstructionChoices,
    setInstructionChoicesLoading,
    setInstructionChoicesError,
    projectEditSavingRef,
    nextStepEditLiveRef,
    projectEditReturnFocusRef,
    nextStepEditReturnFocusRef,
    projectSelectableButtons,
    refreshNextStepSuggestions,
  });
  refreshInstructionChoicesRef.current = refreshInstructionChoices;

  const announceReorderRef = useRef<(label: string, position: number) => void>(() => {});
  const todayPickerCandidateSelectedRef = useRef<(candidate: TodayCandidate) => boolean>(
    () => false,
  );

  const {
    updateVictoryText,
    clearVictoryAutoFocus,
    enterVictoryEditing,
    leaveVictoryEditing,
    applyVictorySuggestion,
    removeVictorySuggestion,
    toggleVictoryDone,
    handleVictoryKeyDown,
    removeTodayItem,
    beginTodayTriggerEdit,
    cancelTodayTriggerEdit,
    handleTodayTriggerKeyDown,
    flushHistoryNotesSave,
    updateHistoryNoteText,
    addCandidateToToday,
    swapChoice, swapSaving, closeSwap, selectSwap,
    saveTodayPickerDraft,
    chooseTodayCandidate,
    addTodayPickerQuickWish,
    removeTodayPickerDraftItem,
    moveTodayPickerItem,
    moveTodayPickerItemToIndex,
    startNextTodayBatch,
  } = useTodayAndVictory({
    commitServerConfig,
    runInSaveQueue: (task) =>
      configSaverRef.current ? configSaverRef.current.reload(task) : task(),
    setBanner,
    todayPickerDraftItems,
    setTodayPickerDraftItems,
    setTodayTriggerDraft,
    todayTriggerDraft,
    setVictoryEditing,
    setTodayTriggerEditingIndex,
    todayPickerDragIndex,
    setTodayPickerDragIndex,
    todayPickerCandidateSelected: (candidate: TodayCandidate) =>
      todayPickerCandidateSelectedRef.current(candidate),
    announceToday: setDashboardAnnouncement,
    announceReorder: (label: string, position: number) =>
      announceReorderRef.current(label, position),
    todayPickerAddedWishes,
    setTodayPickerAddedWishes,
    todayPickerInitialItemsRef,
    todayPickerQuickTextLiveRef,
    todayPickerFilter,
    closeTodayPicker,
    resetInProgressRef,
    notesSaveTimersRef,
    writeGenerationRef,
    setNotesSaveStatus,
    notesHistory,
    historyWrites,
    setNotesHistory,
    mainScrollAreaRef,
    seenCompletionFeedbackRef,
    setCompletionFeedback,
    showCompletionFeedback,
    todayPickerSaving,
    todayPickerSavingRef,
    setTodayPickerSaving,
    victoryInputRef,
    victoryNavigationRef,
    victorySaveRef,
    activeTimerRef,
    config,
    configRef,
    persistConfig,
    showToast,
  });

  // V170 A0: one map of the main window's dialog flags. The order Escape follows and the two sets
  // (dismissible / hides the skip link) live in src/app/dialogRegistry.ts.
  const inboxEditOpen = inboxEditingIndex !== null;
  const settingsOpen = Boolean(settingsDraft);
  const dropOpen = Boolean(dropOpening);
  const sessionEditOpen = Boolean(sessionEditDraft);
  const manualSessionOpen = Boolean(manualSessionDraft);
  const buttonEditOpen = Boolean(buttonEditDraft);
  const projectEditOpen = Boolean(projectEditDraft);
  const nextStepEditOpen = Boolean(nextStepEditDraft);
  const completionFollowupOpen = Boolean(completionFollowup);
  const groupRenameOpen = Boolean(groupRenameDraft);
  const groupDraftOpen = groupDraft !== null;
  const confirmOpen = Boolean(confirmDialog);
  const softwareResetProgressOpen = softwareResetStage !== "idle";
  const earlyStopOpen = Boolean(earlyStop);
  const completionPromptOpen = Boolean(completionPrompt);
  const dialogOpen = useMemo<DialogOpenMap>(
    () => ({
      todayPicker: todayPickerOpen || !!swapChoice,
      inboxAdd: inboxAddOpen,
      inboxEdit: inboxEditOpen,
      helpGuide: helpGuideOpen,
      settings: settingsOpen,
      drop: dropOpen,
      sessionEdit: sessionEditOpen,
      manualSession: manualSessionOpen,
      buttonEdit: buttonEditOpen,
      projectEdit: projectEditOpen,
      nextStepEdit: nextStepEditOpen,
      completionFollowup: completionFollowupOpen,
      groupRename: groupRenameOpen,
      groupDraft: groupDraftOpen,
      confirm: confirmOpen,
      softwareResetChoice: softwareResetChoiceOpen,
      softwareResetProgress: softwareResetProgressOpen,
      earlyStop: earlyStopOpen,
      importDialog: importDialogOpen,
      completionPrompt: completionPromptOpen,
    }),
    [
      todayPickerOpen,
      swapChoice,
      inboxAddOpen,
      inboxEditOpen,
      helpGuideOpen,
      settingsOpen,
      dropOpen,
      sessionEditOpen,
      manualSessionOpen,
      buttonEditOpen,
      projectEditOpen,
      nextStepEditOpen,
      completionFollowupOpen,
      groupRenameOpen,
      groupDraftOpen,
      confirmOpen,
      softwareResetChoiceOpen,
      softwareResetProgressOpen,
      earlyStopOpen,
      importDialogOpen,
      completionPromptOpen,
    ],
  );

  const dismissNonCriticalModal = useCallback(() => {
    if (sourceEditBusyRef.current || projectEditSavingRef.current) return;
    const target = firstOpenDismissible(dialogOpen);
    if (target === null) return;
    const dismiss: Record<DismissibleDialogId, () => void> = {
      todayPicker: swapChoice ? closeSwap : requestCloseTodayPicker,
      inboxAdd: () => closeInboxAddDialog(),
      inboxEdit: () => closeInboxEditDialog(),
      helpGuide: () => setHelpGuideOpen(false),
      settings: () => requestCloseSettings(),
      drop: () => setDropOpening(null),
      sessionEdit: () => setSessionEditDraft(null),
      manualSession: () => setManualSessionDraft(null),
      buttonEdit: () => buttonEditRequestCloseRef.current(),
      projectEdit: () => closeProjectEditDialog(),
      nextStepEdit: () => closeNextStepEditDialog(),
      completionFollowup: () => setCompletionFollowup(null),
      groupRename: () => setGroupRenameDraft(null),
      groupDraft: () => setGroupDraft(null),
    };
    dismiss[target]();
  }, [
    closeInboxAddDialog,
    closeInboxEditDialog,
    closeNextStepEditDialog,
    closeProjectEditDialog,
    dialogOpen,
    requestCloseSettings,
    requestCloseTodayPicker,
    swapChoice, closeSwap,
    sourceEditBusyRef,
  ]);

  const hasDismissibleModal = hasOpenDismissible(dialogOpen);
  const skipLinkBlocked = isSkipLinkBlocked(dialogOpen);

  useModalsAndFocus({
    activeView,
    completionPrompt,
    config,
    confirmDialog,
    contextMenu,
    dismissNonCriticalModal,
    earlyStop,
    hasDismissibleModal,
    helpGuideOpen,
    openSearchRef,
    searchOpenRef,
    setHelpGuideOpen,
  });






  useEffect(() => {
    if (!softwareResetChoiceOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || softwareResetChoiceBusy) return;
      event.preventDefault();
      event.stopPropagation();
      closeSoftwareResetChoice();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [closeSoftwareResetChoice, softwareResetChoiceBusy, softwareResetChoiceOpen]);

  useEffect(() => {
    if (softwareResetStage === "idle") return;
    window.requestAnimationFrame(() => softwareResetProgressRef.current?.focus());
  }, [softwareResetStage]);


  // v1.8.0 D6: paths found again (renamed or moved) are written back through the ordinary save;
  // the identities learned for paths where they are go in quietly.
  const writeBackLaunchTargets = useCallback(
    async (targets: LaunchTarget[]) => {
      const current = configRef.current;
      if (!current || targets.length === 0 || configSaveBlockedRef.current) return;
      const applied = applyLaunchTargets(current, targets);
      if (!applied.changed) return;
      const result = await persistConfig(applied.config);
      if (result === "ok" && applied.relocated > 0) {
        showToast("neutral", relocatedMessage(applied.relocated));
      }
    },
    [persistConfig, showToast],
  );

  useEffect(() => {
    let disposed = false;
    const unlisten = listen<LaunchTarget[]>(LAUNCH_TARGETS_RELOCATED_EVENT, (event) => {
      if (!disposed && Array.isArray(event.payload)) void writeBackLaunchTargets(event.payload);
    });
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, [writeBackLaunchTargets]);

  const runActions = useCallback(
    async (id: string, actions: LauncherAction[]) => {
      if (actions.length === 0) {
        showToast("warn", "ボタン編集で実行するアクションを追加してください");
        return;
      }

      setPendingActionId(id);
      try {
        const results = await executeActions(actions, configRef.current?.launchTargetIds);
        // v2.0.1 R2 (敵対的レビュー H-03): an app or a script found only by a similar name was not
        // run; the rest is reported as before and the user is asked about that one.
        const guesses = launchQuestions(actions, results);
        const others = results.filter((result) => !result.needsConfirmation);
        if (others.length > 0) {
          const summary = formatActionSummary(others);
          showToast(summary.tone, summary.message);
        }
        void writeBackLaunchTargets(relocationsFromResults(results));
        for (const guess of guesses) {
          queueLaunchQuestion({
            ...guessedLaunchQuestion(guess),
            onConfirm: async () => {
              try {
                const opened = await executeActions(
                  [guess.action],
                  configRef.current?.launchTargetIds,
                );
                const summary = formatActionSummary(opened);
                showToast(summary.tone, summary.message);
                if (opened.every((result) => result.ok)) {
                  void writeBackLaunchTargets([
                    { path: guess.from, relocatedPath: guess.to, fileId: guess.fileId },
                  ]);
                }
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                showToast("error", `実行できません: ${message}`);
              }
            },
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        showToast("error", `実行できません: ${message}`);
      } finally {
        setPendingActionId(null);
      }
    },
    [queueLaunchQuestion, showToast, writeBackLaunchTargets],
  );

  const revealButtonInExplorer = useCallback(
    async (button: LauncherButton) => {
      try {
        await revealLauncherItem(button.id);
      } catch {
        showToast("error", "エクスプローラーで表示できませんでした");
      }
    },
    [showToast],
  );

  const toggleGroupCollapsed = (groupName: string) => {
    setCollapsedGroups((current) => {
      const next = { ...current, [groupName]: !current[groupName] };
      writeCollapsedGroups(next);
      return next;
    });
  };

  const {
    announceReorder,
    cancelInboxPointerDrag,
    cancelProjectPointerDrag,
    cancelSidebarGroupPointerDrag,
    cancelSidebarPointerDrag,
    cancelTodayPointerDrag,
    cancelWishlistGroupPointerDrag,
    closeImportDialog,
    finishInboxPointerDrag,
    finishProjectPointerDrag,
    finishSidebarGroupPointerDrag,
    finishSidebarPointerDrag,
    finishTodayPointerDrag,
    finishWishlistGroupPointerDrag,
    handleDomDragLeave,
    handleDomDragOver,
    handleDomDrop,
    handleImported,
    moveInboxItemByOffset,
    moveSidebarButtonByOffset,
    moveSidebarGroupByOffset,
    moveTodayItemByOffset,
    openImportDialog,
    startInboxPointerDrag,
    startProjectPointerDrag,
    startSidebarGroupPointerDrag,
    startSidebarPointerDrag,
    startTodayPointerDrag,
    startWishlistGroupPointerDrag,
    toggleWishlistGroup,
    updateInboxPointerDrag,
    updateProjectPointerDrag,
    updateSidebarGroupPointerDrag,
    updateSidebarPointerDrag,
    updateTodayPointerDrag,
    updateWishlistGroupPointerDrag,
  } = useDashboardDragAndDrop({
    actions: {
      addCandidateToToday,
      commitServerConfig,
      isTimerActiveForSource,
      persistConfig,
      promoteWishlistToProject,
      removeProjectNextStep,
      removeTodayItem,
      runActions,
      showToast,
      sourceEditBlocked,
      sourceEditBlockReason,
      toggleGroupCollapsed,
      warnSourceEditBlocked,
    },
    refs: {
      activeTimerRef,
      configRef,
      dragPathsRef,
      importOpenerRef,
      inboxPointerDragRef,
      lastDropRef,
      mainScrollAreaRef,
      projectAutoScrollFrameRef,
      projectAutoScrollSpeedRef,
      projectPointerDragRef,
      sidebarGroupPointerDragRef,
      sidebarPointerDragRef,
      todayPointerDragRef,
      wishlistGroupPointerDragRef,
    },
    setters: {
      setActionDragId,
      setConfig,
      setContextMenu,
      setDragActive,
      setDropOpening,
      setImportDialogOpen,
      setImportInitialError,
      setImportInitialText,
      setInboxPointerDrag,
      setJsonDrop,
      setOverlayPageDragId,
      setProjectPointerDrag,
      setReorderAnnouncement: setDashboardAnnouncement,
      setSidebarGroupPointerDrag,
      setSidebarPointerDrag,
      setTodayPointerDrag,
      setWishlistGroupPointerDrag,
      setWishlistGroupViews,
    },
    state: {
      config,
      groupNames,
      overlayPages,
    },
  });
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (matchesHotkey(event, config?.settings.launcherHotkey)) {
        event.preventDefault();
        const visualQa = Boolean(
          (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__?: boolean })
            .__LIFE_LAUNCHER_VISUAL_QA__,
        );
        // V163-S2: without the old launcher overlay, outside Tauri this shortcut does nothing.
        if (isTauri() && !visualQa) {
          void toggleDictionaryFromShortcut();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [config?.settings.launcherHotkey, toggleDictionaryFromShortcut]);

  const {
    confirmGroupAddition,
    confirmGroupRename,
    deleteButton,
    deleteGroup,
    moveSidebarButtonToDictionary,
    openButtonBuilder,
    openButtonEditDialog,
    openGroupDialog,
    openGroupRenameDialog,
    saveButtonEdit,
  } = useLauncherButtons({
    actions: { persistConfig, refreshButtonIcon, requestConfirmation, showToast },
    refs: { configRef },
    setters: {
      setButtonEditDraft,
      setButtonIconSources,
      setCollapsedGroups,
      setConfig,
      setContextMenu,
      setDropOpening,
      setGroupDraft,
      setGroupRenameDraft,
    },
    state: {
      config,
      groupNames,
      overlayPages,
    },
  });

  // P10-09 (§8.1): preselect the first wishlist item, else "repeat", else "write".
  useEffect(() => {
    if (!completionFollowup) return;
    const current = configRef.current;
    const projectId = completionFollowup.source.projectId;
    const firstWishlist = current?.inbox.find(
      (item) => item.projectId === projectId && Boolean(item.id),
    );
    if (firstWishlist?.id) {
      setCompletionFollowupChoice(`wishlist:${firstWishlist.id}`);
    } else if (completionFollowup.previousNextStep) {
      setCompletionFollowupChoice("repeat");
    } else {
      setCompletionFollowupChoice("write");
    }
  }, [completionFollowup]);

  // V165 PR 2.7: the expiry controller listens to the tick store instead of the render cycle, so
  // it still fires exactly once at the planned end while Records is open or the expanded timer and
  // the mini window are in any state. No display component's mount state takes part in it.
  useEffect(() => {
    if (!activeTimer) return;
    const timer = activeTimer;
    // V165 PR 2.7: two ticks can arrive before the prompt state re-renders the effect. The latch
    // keeps the completion dialog, the focus and the notification to one firing per timer.
    let fired = false;
    const check = (nowValue: number) => {
      if (fired) return;
      if (
        timer.mode !== "countdown" ||
        timer.targetMinutes === null ||
        timer.paused ||
        finishingTimerRef.current !== null ||
        plannedCommitRef.current
      )
        return;
      const metrics = timerMetrics(timer, nowValue);
      if (metrics.remainingSeconds === null || metrics.remainingSeconds > 0) return;
      if (
        completionPrompt?.sourceId === timer.sourceId &&
        completionPrompt.targetMinutes === timer.targetMinutes
      ) {
        return;
      }

      fired = true;
      // V151-S7: stop counting at the planned end while the prompt waits for an answer.
      const expiredAtMs = plannedEndAtMs(timer);
      if (expiredAtMs !== null && timer.expiredAtMs == null) {
        const frozen = { ...timer, expiredAtMs };
        activeTimerRef.current = frozen;
        setActiveTimer(frozen);
      }
      setCompletionPrompt({
        sourceId: timer.sourceId,
        projectId: timer.projectId,
        targetMinutes: timer.targetMinutes,
        label: timer.label,
        actionText: timer.actionText,
      });
      void focusDashboardWindow().catch(() => undefined);
      void notifyTimerComplete(timer.label).catch(() => undefined);
    };
    check(timerNowSnapshot());
    return subscribeTimerNow(() => check(timerNowSnapshot()));
  }, [activeTimer, completionPrompt]);

  const refreshMissingLaunchTargets = useCallback(async () => {
    const requestId = ++missingTargetsRequestRef.current;
    try {
      const response = await loadMissingLaunchTargets();
      if (requestId !== missingTargetsRequestRef.current) return;
      setMissingButtonIds(new Set(response.missingButtonIds));
      setMissingInstructionProjectIds(new Set(response.missingInstructionProjectIds));
    } catch {
      // Quietly keep the previous missing-target state when checking fails.
    }
  }, []);

  // Badge checks still run once after *any* series of saves and immediately on focus.
  useEffect(() => {
    if (!config) return;
    const timer = window.setTimeout(() => void refreshMissingLaunchTargets(), 400);
    return () => window.clearTimeout(timer);
  }, [config, refreshMissingLaunchTargets]);

  const targetsKey = config && JSON.stringify([launchTargetPaths(config), config.launchTargetIds]);
  useEffect(() => {
    if (!targetsKey) return;
    let disposed = false;
    const timer = window.setTimeout(() => {
      const config = configRef.current;
      if (!config) return;
      // v1.8.0 D6: learn the identity of new paths and find renamed or moved ones again. A change
      // saves the config, which runs this once more (and then finds nothing to change).
      void inspectLaunchTargets(launchTargetPaths(config), config.launchTargetIds)
        .then((targets) => disposed ? undefined : writeBackLaunchTargets(targets))
        .catch(() => undefined);
    }, 400);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [targetsKey, writeBackLaunchTargets]);

  useEffect(() => {
    const handleFocus = () => {
      if (!configRef.current) return;
      void refreshMissingLaunchTargets();
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refreshMissingLaunchTargets]);

  const prevCompletionPromptRef = useRef<TimerCompletionPrompt | null>(null);
  useEffect(() => {
    const previous = prevCompletionPromptRef.current;
    prevCompletionPromptRef.current = completionPrompt;
    if (!previous && completionPrompt) {
      const project = completionPrompt.projectId
        ? configRef.current?.projects.find(
            (candidate) => candidate.id === completionPrompt.projectId,
          )
        : undefined;
      setTimerResumeDraft(project?.nextStep?.resumeNote ?? "");
      setCompletionExtendDraft(
        String(configRef.current?.settings.extendTimerMinutes ?? DEFAULT_EXTEND_TIMER_MINUTES),
      );
    } else if (!completionPrompt) {
      setTimerResumeDraft("");
    }
  }, [completionPrompt]);

  const finishCompletedTimerRef = useRef<() => void>(() => {});

  const { recordTimerSession, finishTimer, startTimer, finishActiveTimer, togglePause } =
    useTimerRuntime({
      persistConfig, activeTimerRef, config, configRef,
      adoptions,
      finishCompletedTimer: () => finishCompletedTimerRef.current(),
      finishingTimerRef, plannedCommitRef, setActiveTimer,
      setCompletionPrompt, setExpandedTimerOpen, setNow: publishTimerNow, showToast, setTodaySessionDate,
      setTodaySessionMinutes, refreshDoNow, refreshTodayActivity, refreshRecords, earlyStopRef,
      setEarlyStop, sourceEditBusyRef, timerStartRequestRef, restoringRef, setDoNowCompletionHold, runActions,
      returnToMain,
    });

  finishActiveTimerRef.current = finishActiveTimer;

  useMiniWindowSync({
    activeTimer,
    config,
    finishActiveTimerRef,
    hideMiniWindow,
    miniDoNowProjectRef,
    miniDoNowRef,
    miniSnapshot,
    miniSnapshotRef,
    returnToMain,
    startDoNowProjectRef,
    togglePause,
  });


  const toggleAutoStart = async () => {
    if (!config || autoStartPending.current) return;
    autoStartPending.current = true;
    setAutoStartBusy(true);
    const previousAutoStart = (configRef.current ?? config).settings.autoStart;
    const nextAutoStart = !previousAutoStart;
    try {
      // テスト用の起動では、普段のアプリの自動起動の登録を書き換えない。
      if (!testProfile?.testProfile) {
        await setAutostart(nextAutoStart);
      }
      // v1.8.0 E3 (H-17): the config as it is now (another save may have landed while waiting).
      const latest = configRef.current ?? config;
      const saved = await persistConfig({
        ...latest,
        settings: { ...latest.settings, autoStart: nextAutoStart },
      });
      if (saved !== "ok") {
        // 保存できなかった(失敗の知らせは保存の側が出している)ので、OS の自動起動を元に戻す。
        if (!testProfile?.testProfile) {
          await setAutostart(previousAutoStart).catch(
            () => undefined,
          );
        }
        return;
      }
      showToast(
        nextAutoStart ? "ok" : "neutral",
        nextAutoStart ? "PC起動時に開くようにしました" : "PC起動時の起動を止めました",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `自動起動を変更できません: ${message}`);
    } finally {
      autoStartPending.current = false;
      setAutoStartBusy(false);
    }
  };

  const filteredProjects = useMemo(() => {
    if (!config) return [];
    if (!hideToday) return config.projects;
    return config.projects.filter((project) => !config.today.items.some((item) =>
      item.sourceKey === "project:" + project.id &&
      item.sourceGenerationId === project.nextStep?.generationId));
  }, [config, hideToday]);

  const priorProjectIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!config) return;
    const previous = priorProjectIds.current;
    priorProjectIds.current = new Set(config.projects.map((p) => p.id));
    if (!previous || document.activeElement?.matches(".nextStepCard")) return;
    const index = filteredProjects.findIndex((p) => !previous.has(p.id));
    if (index < 0) return;
    const project = filteredProjects[index]!;
    projectListAnchorRef.current = { id: project.id, index };
    setInboxOpen(false);
    setProjectsOpen(true);
    if (index >= PROJECT_CARD_COMPACT_LIMIT) setProjectsListExpanded(true);
    const frame = requestAnimationFrame(() => {
      if (!document.querySelector('.modalBackdrop:not([data-exiting="true"])')) {
        document.querySelector<HTMLElement>(`.nextStepCard[data-project-id="${CSS.escape(project.id)}"]`)?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [config, filteredProjects, setInboxOpen]);

  useEffect(() => {
    const projects = filteredProjects;
    const anchor = projectListAnchorRef.current;
    if (!anchor) return;
    const mayRestoreFocus = () => {
      const active = document.activeElement;
      return document.hasFocus() && (active === document.body || active?.matches(".nextStepCard"));
    };
    if (!mayRestoreFocus()) return;
    if (projects.length === 0) {
      projectListAnchorRef.current = null;
      if (document.activeElement === document.body) {
        document.querySelector<HTMLButtonElement>("#list .showHidden")?.focus();
      }
      return;
    }
    let index = projects.findIndex((project) => project.id === anchor.id);
    if (index < 0) index = Math.min(anchor.index, projects.length - 1);
    const project = projects[index];
    if (!project) return;
    projectListAnchorRef.current = { id: project.id, index };
    if (projects.length > PROJECT_CARD_COMPACT_LIMIT && index >= PROJECT_CARD_COMPACT_LIMIT) {
      setProjectsListExpanded(true);
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!mayRestoreFocus()) return;
        document
          .querySelector<HTMLElement>(`.nextStepCard[data-project-id="${CSS.escape(project.id)}"]`)
          ?.focus();
      });
    });
  }, [filteredProjects]);

  useEffect(() => {
    const items = config?.inbox ?? [];
    const anchor = inboxListAnchorRef.current;
    if (!anchor || items.length === 0) return;
    const mayRestoreFocus = () => {
      const active = document.activeElement;
      return document.hasFocus() && (active === document.body || active?.matches(".inboxRow"));
    };
    if (!mayRestoreFocus()) return;
    let index = items.findIndex((item) => item.id === anchor.id);
    if (index < 0) index = Math.min(anchor.index, items.length - 1);
    const item = items[index];
    if (!item?.id || !config) return;
    inboxListAnchorRef.current = { id: item.id, index };
    const group = groupWishlist(config).find((candidate) =>
      candidate.items.some((entry) => entry.item.id === item.id),
    );
    if (group) {
      const groupIndex = group.items.findIndex((entry) => entry.item.id === item.id);
      setWishlistGroupViews((current) => ({
        ...current,
        [group.key]: {
          ...current[group.key],
          collapsed: false,
          ...(group.items.length >= SOURCE_LIST_PAGINATION_THRESHOLD
            ? { page: Math.floor(groupIndex / SOURCE_LIST_PAGE_SIZE) + 1 }
            : group.items.length > SOURCE_LIST_COMPACT_LIMIT &&
                groupIndex >= SOURCE_LIST_COMPACT_LIMIT
              ? { expanded: true }
              : {}),
        },
      }));
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!mayRestoreFocus()) return;
        document
          .querySelector<HTMLElement>(`[data-inbox-id="${CSS.escape(item.id ?? "")}"]`)
          ?.focus();
      });
    });
  }, [config]);

  useEffect(() => {
    const cancelPointerDrag = (event?: globalThis.KeyboardEvent) => {
      if (event && event.key !== "Escape") return;
      const hadDrag = Boolean(
        todayPointerDragRef.current ||
        projectPointerDragRef.current ||
        inboxPointerDragRef.current ||
        sidebarPointerDragRef.current ||
        sidebarGroupPointerDragRef.current ||
        wishlistGroupPointerDragRef.current,
      );
      if (!hadDrag) return;
      event?.preventDefault();
      for (const ref of [todayPointerDragRef, projectPointerDragRef, inboxPointerDragRef,
        sidebarPointerDragRef, sidebarGroupPointerDragRef, wishlistGroupPointerDragRef]) {
        if (ref.current) releasePointer(ref.current.captureTarget, ref.current.pointerId);
      }
      todayPointerDragRef.current = null;
      projectPointerDragRef.current = null;
      inboxPointerDragRef.current = null;
      sidebarPointerDragRef.current = null;
      sidebarGroupPointerDragRef.current = null;
      setSidebarPointerDrag(null);
      setSidebarGroupPointerDrag(null);
      wishlistGroupPointerDragRef.current = null;
      setTodayPointerDrag(null);
      setProjectPointerDrag(null);
      setInboxPointerDrag(null);
      setWishlistGroupPointerDrag(null);
      projectAutoScrollSpeedRef.current = 0;
      if (projectAutoScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(projectAutoScrollFrameRef.current);
        projectAutoScrollFrameRef.current = null;
      }
    };
    const onBlur = () => cancelPointerDrag();
    window.addEventListener("keydown", cancelPointerDrag);
    window.addEventListener("resize", onBlur);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", cancelPointerDrag);
      window.removeEventListener("resize", onBlur);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // V163-C7: the closed 「やりたいこと」 header shows every group without shrinking them; when the
  // row does not fit, its right edge fades and hovering the header scrolls it slowly in a loop.
  // The measurement runs again whenever the row resizes (ResizeObserver), so it does not need
  // the group list in its dependencies.
  const inboxSummaryRef = useRef<HTMLSpanElement | null>(null);
  const [inboxSummaryOverflow, setInboxSummaryOverflow] = useState(false);
  useLayoutEffect(() => {
    const summary = inboxSummaryRef.current;
    if (!summary) return;
    const measure = () => {
      const track = summary.querySelector<HTMLElement>(".inboxGroupSummaryTrack");
      if (!track) return;
      const items = Array.from(track.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && !child.classList.contains("inboxGroupSummaryItem--copy"),
      );
      const ownWidth = items.reduce(
        (sum, item) => sum + item.getBoundingClientRect().width,
        Math.max(0, items.length - 1) * 10,
      );
      // A hidden row (narrow windows) never shows the copy and never fades.
      const available = summary.clientWidth;
      const overflow = available > 0 && ownWidth > available + 0.5;
      setInboxSummaryOverflow(overflow);
      summary.style.setProperty("--inbox-summary-loop", `${Math.round(ownWidth + 10)}px`);
      summary.style.setProperty("--inbox-summary-duration", `${(ownWidth + 10) / 30}s`);
    };
    measure();
    // The first layout (and the bundled fonts) can change the widths after the effect runs, so
    // measure once more after paint and watch the header too.
    const frame = window.requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(summary);
    if (summary.parentElement) observer.observe(summary.parentElement);
    const track = summary.querySelector<HTMLElement>(".inboxGroupSummaryTrack");
    if (track) observer.observe(track);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [config, inboxOpen, projectsOpen, loading, activeView]);

  const isTimerOnTodayItemRef = useRef<(item: TodayItem, index: number) => boolean>(
    () => false,
  );

  const noEntries = Boolean(
    config &&
      config.projects.length === 0 &&
      config.inbox.length === 0 &&
      config.today.items.length === 0,
  );
  const {
    firstRunSaving,
    submitFirstRun,
    firstRunDraft,
    setFirstRunDraft,
    reopened: firstRunReopened,
    reopenFirstRun,
    copyFirstRunPrompt,
    handleRowShortcutKey,
    startProjectShort,
    startTodayItemShort,
    editTodayRowItem,
    acknowledgeDoNowCompletion,
    renderButtonIcon,
    renderSidebarButtonIcon,
    focusSkipTarget,
  } = useFirstRunAndGuidedActions({
    noEntries,
    openNextStepEditor,
    beginInboxEdit,
    refreshDoNow,
    buttonsById,
    projectsById,
    startTimer,
    startDoNowProject: (project: LauncherProject, timerKind: "short" | "normal" | "measure") =>
      startDoNowProjectRef.current(project, timerKind),
    isTimerOnTodayItem: (item: TodayItem, index: number) =>
      isTimerOnTodayItemRef.current(item, index),
    activeView,
    configRef,
    mainScrollAreaRef,
    persistConfig,
    showToast,
    setDoNowExcludedProjectId,
    doNowCompletionHold,
    setDoNowPickedProjectId,
    setDoNowCompletionHold,
    buttonIconSources,
  });

  const completionProject = completionPrompt?.projectId
    ? config?.projects.find((project) => project.id === completionPrompt.projectId)
    : undefined;
  const completionCanEditResume = Boolean(
    completionPrompt &&
      completionProject &&
      completionProject.nextStep?.text.trim() &&
      activeTimer &&
      timerMatchesProjectNextStep(
        activeTimer,
        completionProject.id,
        completionProject.nextStep.generationId,
      ) &&
      sameSourceGeneration(
        completionProject.nextStep.generationId,
        activeTimer.sourceGenerationId,
      ) &&
      !findTodayEntryForTimer(todayEntries(config?.today.items ?? []), activeTimer),
  );

  const {
    retries, retry, retrying, waiting, resolveEarlyStop,
    completionExtendMinutes, continueCompletedTimer, finishCompletedTimer,
    submitCompletedTimer, markNextStepReviewed,
  } = useTimerCompletion({
    // A config-changed notification from the dictionary can lag behind its write.
    // Read through the save queue, and never replace a new local edit during the read.
    refreshForRetry: async () => {
      const saver = configSaverRef.current!;
      return saver.reload(async () => {
        const before = configRef.current;
        const generation = writeGenerationRef.current;
        if (resetInProgressRef.current || before !== saver.committedConfig) return false;
        const result = await loadConfig();
        if (result.saveBlocked || resetInProgressRef.current ||
            generation !== writeGenerationRef.current || before !== configRef.current) return false;
        commitServerConfig(result.config);
        return true;
      }).catch(() => false);
    },
    completionEpoch, adoptions, markRest, blocked: Object.values(dialogOpen).some(Boolean),
    activeTimer, activeTimerRef, config, configRef, earlyStopRef, finishingTimerRef,
    plannedCommitRef, setActiveTimer, setCompletionPrompt, setCompletionFollowup,
    setCompletionResumeSaving, setEarlyStop, setDoNowCompletionHold,
    showToast, persistConfig, requestConfirmation, finishTimer,
    recordTimerSession, setNow: publishTimerNow,
    showCompletionFeedback, setDoNowExcludedProjectId, setDoNowPickedProjectId,
    setDoNowCompletionSaving, setEarlyStopSaving, queuedCompletionFollowupsRef,
    completionFollowupTimerRef, confirmDialogRef, completionExtendDraft, completionPrompt,
    completionResumeSavingRef, completionCanEditResume, completionProject, timerResumeDraft,
    nextStepReviewBusy, setNextStepReviewBusy, setStaleNextStepProjectIds,
  });
  finishCompletedTimerRef.current = finishCompletedTimer;
  const resting = !!config && !configSaveBlocked && rest?.date === config.today.date &&
    rest.phase === "rest" && !config.today.items.some(item => !item.done);
  useRestReward(resting && !activeTimer && !expandedTimerOpen && activeView === "main" &&
    !waiting && !Object.values(dialogOpen).some(Boolean), reward, setReward, showCompletionFeedback);

  if (loading) {
    return (
      <main className="appShell appShell--loading">
        <div className="loadingMark" />
      </main>
    );
  }

  if (!config) {
    return (
      <main className="appShell">
        <section className="emptyState">設定を読み込めませんでした</section>
      </main>
    );
  }

  const todayCompletedCount = config.today.items.filter((item) => item.done).length;
  const visibleProjects = projectsListExpanded
    ? filteredProjects
    : filteredProjects.slice(0, PROJECT_CARD_COMPACT_LIMIT);
  const allWishlistGroups = groupWishlistForDisplay(config);
  const wishlistGroups = hideToday
    ? allWishlistGroups.map((group) => ({
        ...group,
        items: group.items.filter(({item, index}) => !config.today.items.some(
          (row) => row.sourceKey === wishlistSourceKey(item, index),
        )),
      })).filter((group) => group.items.length > 0)
    : allWishlistGroups;
  const inboxSummaryTitle = wishlistGroups
    .map((group) => `${group.name} ${group.items.length}件`)
    .join("、");
  const renderInboxGroupSummaryItems = (copy: boolean) =>
    wishlistGroups.map((group) => (
      <span
        aria-hidden={copy ? "true" : undefined}
        className={
          copy ? "inboxGroupSummaryItem inboxGroupSummaryItem--copy" : "inboxGroupSummaryItem"
        }
        key={`${copy ? "copy:" : ""}${group.key}`}
      >
        <span
          aria-hidden="true"
          className="inboxGroupSummaryDot"
          data-project-color={
            group.projectId
              ? resolveProjectColorId(
                  group.projectId,
                  projectsById.get(group.projectId)?.colorId ?? null,
                )
              : undefined
          }
        />
        {group.name} {group.items.length}件
      </span>
    ));
  const inboxNeighborIndex = (index: number, offset: -1 | 1) => {
    const item = config.inbox[index];
    if (!item) return undefined;
    const projectIds = new Set(config.projects.map((project) => project.id));
    const key = wishlistGroupKey(item, projectIds);
    const indexes = config.inbox.flatMap((candidate, candidateIndex) =>
      wishlistGroupKey(candidate, projectIds) === key ? [candidateIndex] : [],
    );
    return indexes[indexes.indexOf(index) + offset];
  };
  const todayAllCompleted =
    config.today.items.length > 0 && todayCompletedCount === config.today.items.length;
  const victoryText = config.today.victory.text.trim();
  const victoryDone = Boolean(victoryText && config.today.victory.done);
  const victorySuggestions = victorySuggestionsFor(config, observedDayKey || config.today.date);
  const rawTodayBuilderCandidates = buildTodayCandidates(config);
  announceReorderRef.current = announceReorder;

  const todayCandidateSelected = (candidate: TodayCandidate) => {
    const matchingSourceKeys = new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])]);
    return config.today.items.some((item, index) =>
      matchingSourceKeys.has(todaySourceKey(item, index)),
    );
  };
  const todayPickerCandidateSelected = (candidate: TodayCandidate) => {
    const matchingSourceKeys = new Set([candidate.sourceKey, ...(candidate.sourceAliases ?? [])]);
    return todayPickerDraftItems.some((item, index) =>
      matchingSourceKeys.has(todaySourceKey(item, index)),
    );
  };
  todayPickerCandidateSelectedRef.current = todayPickerCandidateSelected;
  // P10-12 (D15): the "add to Today3" item exists only in the Next Step / Wishlist menus and
  // answers the T key while that menu is open.
  const contextMenuTodayAdd = (() => {
    if (!contextMenu) return null;
    if (contextMenu.kind === "nextStep") {
      const sourceKey = `project:${contextMenu.project.id}`;
      const candidate = rawTodayBuilderCandidates.find(
        (item) => item.sourceKey === sourceKey || (item.sourceAliases ?? []).includes(sourceKey),
      );
      if (!candidate) return null;
      return {
        candidate,
        disabled: todayCandidateSelected(candidate),
        reason: todayCandidateSelected(candidate)
          ? "今日の3件にあります"
          : config.today.items.length >= TODAY_ITEM_LIMIT
            ? "今日の3件を入れ替える"
            : undefined,
      };
    }
    if (contextMenu.kind === "inbox") {
      const item = config.inbox[contextMenu.index];
      if (!item) return null;
      const sourceKey = wishlistSourceKey(item, contextMenu.index);
      const candidate = rawTodayBuilderCandidates.find(
        (entry) =>
          entry.sourceKey === sourceKey || (entry.sourceAliases ?? []).includes(sourceKey),
      );
      if (!candidate) return null;
      return {
        candidate,
        disabled: todayCandidateSelected(candidate),
        reason: todayCandidateSelected(candidate)
          ? "今日の3件にあります"
          : config.today.items.length >= TODAY_ITEM_LIMIT
            ? "今日の3件を入れ替える"
            : undefined,
      };
    }
    return null;
  })();
  const handleContextMenuShortcut = (key: string) => {
    if (key !== "t" || !contextMenuTodayAdd || contextMenuTodayAdd.disabled) return false;
    const candidate = contextMenuTodayAdd.candidate;
    setContextMenu(null);
    void addCandidateToToday(candidate);
    return true;
  };
  // V163-B7: quick-added wishes join the candidates at once, and the filter pills narrow the two
  // source groups to one project (or to 未分類). The two source groups always stay.
  const todayPickerInbox =
    todayPickerAddedWishes.length > 0
      ? [...config.inbox, ...todayPickerAddedWishes]
      : config.inbox;
  const todayPickerCandidates =
    todayPickerAddedWishes.length > 0
      ? buildTodayCandidates({ ...config, inbox: todayPickerInbox })
      : rawTodayBuilderCandidates;
  const todayPickerNextStepCandidates = todayPickerCandidates.filter(
    (candidate) => candidate.source === "次の一手",
  );
  const todayPickerWishlistCandidates = todayPickerCandidates.filter(
    (candidate) => candidate.source === "やりたいこと",
  );
  const todayPickerWishlistCandidatesBySourceKey = new Map(
    todayPickerWishlistCandidates.map((candidate) => [candidate.sourceKey, candidate]),
  );
  const todayPickerWishlistGroups = allWishlistGroups
    .map((group) => ({
      ...group,
      candidates: group.items.flatMap(({ item, index }) => {
        const candidate = todayPickerWishlistCandidatesBySourceKey.get(
          wishlistSourceKey(item, index),
        );
        return candidate ? [candidate] : [];
      }),
    }))
    .filter((group) => group.candidates.length > 0);
  const todayPickerWishlistFlatCandidates = [
    ...todayPickerWishlistGroups.flatMap((group) => group.candidates),
    // Wishes added in the Picker are not in the settings yet: they come after the grouped list.
    ...todayPickerAddedWishes.flatMap((item) => {
      const candidate = todayPickerWishlistCandidatesBySourceKey.get(wishlistSourceKey(item, 0));
      return candidate ? [candidate] : [];
    }),
  ];
  const todayPickerFilterProjectId =
    todayPickerFilter !== "all" && todayPickerFilter !== "unassigned" ? todayPickerFilter : null;
  const todayPickerFilterMatches = (candidate: TodayCandidate) => {
    if (todayPickerFilter === "all") return true;
    if (todayPickerFilter === "unassigned") return !candidate.projectId;
    return candidate.projectId === todayPickerFilterProjectId;
  };
  const todayPickerVisibleNextSteps =
    todayPickerFilter === "unassigned"
      ? []
      : todayPickerNextStepCandidates.filter(todayPickerFilterMatches);
  const todayPickerVisibleWishlist = todayPickerWishlistFlatCandidates.filter(
    todayPickerFilterMatches,
  );
  const todayPickerHasUnassignedWish = todayPickerInbox.some(
    (item) => item.text.trim().length > 0 && !item.projectId,
  );
  const todayPickerPills = [
    { key: "all", label: "すべて", color: null as string | null },
    ...config.projects.map((project) => ({
      key: project.id,
      label: project.name,
      color: resolveProjectColorId(project.id, project.colorId) as string | null,
    })),
    ...(todayPickerHasUnassignedWish
      ? [{ key: "unassigned", label: "未分類", color: null as string | null }]
      : []),
  ];
  const todayPickerQuickProject = todayPickerFilterProjectId
    ? projectsById.get(todayPickerFilterProjectId)
    : undefined;
  const wishlistItemIsCurrentNextStep = (item: AppConfig["inbox"][number]) => {
    if (!item.id || !item.projectId) return false;
    const nextStep = projectsById.get(item.projectId)?.nextStep;
    if (!nextStep?.text.trim()) return false;
    return nextStep.sourceWishlistId
      ? nextStep.sourceWishlistId === item.id
      : nextStep.text.trim() === item.text.trim();
  };

  const allTodayItemsCompleted = todayBatchComplete(config.today.items);
  const displayedDayKey = topMenuDayKey;
  // P10-14d (M1): the date and the victory band share the first row of the main content.
  const headerDateLabel = formatDateKeyForHeader(displayedDayKey);
  const headerDateParts = headerDateLabel.split(" ");
  const headerDateMain = headerDateParts[0] ?? headerDateLabel;
  const headerDateWeekday = headerDateParts.slice(1).join(" ");

  const todayActivityCount =
    todayActivityDate === displayedDayKey ? todayActivityEntries.length : 0;
  const timerStatus = completionPrompt
    ? "完了確認中"
    : activeTimer
      ? activeTimer.paused
        ? "一時停止"
        : activeTimer.mode === "measure"
          ? "計測中"
          : "実行中"
      : "待機中";
  const activeTimerProject = activeTimer?.projectId
    ? config.projects.find((project) => project.id === activeTimer.projectId)
    : undefined;

  const nextStepSetupProject =
    config.projects.find((project) => !project.nextStep?.text.trim()) ?? config.projects[0];
  const candidateIds = new Set<string>();
  const doNowCandidates = (doNowResponse?.candidates ?? [])
    .filter((candidate) => candidate.projectId !== doNowExcludedProjectId)
    .flatMap((candidate) => {
      const project = config.projects.find((item) => item.id === candidate.projectId);
      if (!project?.nextStep?.text.trim() || candidateIds.has(project.id)) return [];
      if (config.today.items.some(item => item.done && item.sourceKey === "project:" + project.id &&
        item.sourceGenerationId === project.nextStep?.generationId)) return [];
      candidateIds.add(project.id);
      return [{candidate, project}];
    });
  const doNowOnlyExcluded =
    doNowExcludedProjectId !== null &&
    !!config.projects.find(project => project.id === doNowExcludedProjectId)?.nextStep?.text.trim() &&
    doNowCandidates.length === 0;
  const doNowPickedIndex =
    doNowPickedProjectId === null
      ? -1
      : doNowCandidates.findIndex(({ project }) => project.id === doNowPickedProjectId);
  const doNowCandidateIndex = Math.max(0, doNowPickedIndex);
  const doNowSelection = resting ? undefined : doNowCandidates[doNowCandidateIndex];
  const doNowCopyKey = doNowSelection
    ? `${doNowSelection.project.id}:${doNowSelection.project.nextStep?.generationId ?? ""}`
    : null;
  if (doNowCopyKey && doNowInitialCopyKeyRef.current === null) {
    doNowInitialCopyKeyRef.current = doNowCopyKey;
  }
  const doNowCopyShouldAnimate =
    doNowCopyKey !== null && doNowInitialCopyKeyRef.current !== doNowCopyKey;
  const doNowRestartPreferred = Boolean(
    doNowSelection?.candidate.restartEligible && (config.settings.restartShortFirst ?? true),
  );
  const doNowReason = doNowSelection
    ? doNowRestartPreferred
      ? "14日以上あいています" // V165 PR 3.10: the owner's wording (the old one was unclear).
      : doNowCandidateIndex > 0
        ? "「他の一手」で選んだ候補です"
        : doNowSelection.candidate.reason === "today3"
          ? "今日の3件に入っている一手です"
          : doNowSelection.candidate.reason === "noToday"
          ? doNowSelection.project.weeklyFocus === true
            ? "今週の重点で、今日はまだ取り組んでいません"
            : "今日はまだ取り組んでいない候補です"
          : doNowSelection.candidate.reason === "manualOrder"
            ? "" // V170 X1: the owner removed this one (it read like an explanation, not a reason).
            : "最後に取り組んでから、いちばん間があいている一手です"
    : "";
  const doNowDefaultTimerMinutes = doNowSelection
    ? (doNowSelection.project.nextStep?.defaultTimerMinutes ?? config.settings.defaultTimerMinutes)
    : config.settings.defaultTimerMinutes;
  const doNowShortTimerMinutes = doNowSelection
    ? (doNowSelection.project.nextStep?.shortTimerMinutes ?? config.settings.shortTimerMinutes)
    : config.settings.shortTimerMinutes;
  const doNowInstructionPath = doNowSelection?.project.nextStep?.instructionPath?.trim() ?? "";
  // One running state derived from the single activeTimer, using the same "same action" rule as
  // completion, so Do Now and Today3 cannot disagree.
  const isTimerOnTodayItem = (item: TodayItem, index: number) =>
    timerRunsTodayItem(
      todayEntries(config?.today.items ?? []),
      activeTimer,
      todayTimerSourceId(item, index),
      todaySourceKey(item, index),
    );
  const startDoNowProject = (
    project: LauncherProject,
    timerKind: "short" | "normal" | "measure",
  ) => {
    setDoNowExcludedProjectId(null);
    const actions = (project.nextStep?.buttonIds ?? []).flatMap(
      (buttonId) => buttonsById.get(buttonId)?.actions ?? [],
    );
    void startTimer(
      project.id,
      project.name,
      project.id,
      actions,
      timerKind === "short"
        ? (project.nextStep?.shortTimerMinutes ?? config.settings.shortTimerMinutes)
        : timerKind === "normal"
          ? (project.nextStep?.defaultTimerMinutes ?? configRef.current?.settings.defaultTimerMinutes ?? config.settings.defaultTimerMinutes)
          : undefined,
      project.nextStep?.startNoteTemplate,
      undefined,
      undefined,
      timerKind === "measure" ? "measure" : "countdown",
      project,
      expandedTimerOpen || project.nextStep?.expandTimerOnStart === true,
    );
  };
  startDoNowProjectRef.current = startDoNowProject;
  miniDoNowProjectRef.current = doNowCompletionHold ? null : (doNowSelection?.project ?? null);
  miniDoNowRef.current = doNowCompletionHold
    ? { kind: "hold" }
    : doNowSelection
      ? {
          kind: "ready",
          projectId: doNowSelection.project.id,
          projectName: doNowSelection.project.name,
          projectColorId: doNowSelection.project.colorId ?? null,
          projectIconId: doNowSelection.project.iconId,
          actionText: doNowSelection.project.nextStep?.text ?? "",
          shortMinutes: doNowShortTimerMinutes,
        }
      : { kind: "none" };
  isTimerOnTodayItemRef.current = isTimerOnTodayItem;

  const showNextDoNowCandidate = (direction = 1) => {
    if (activeTimerRef.current || resting || Object.values(dialogOpen).some(Boolean) || doNowCompletionHold) return;
    if (doNowCandidates.length <= 1) {
      showToast("neutral", "今は他の一手がありません");
      return;
    }
    doNowInitialCopyKeyRef.current = doNowCopyKey;
    setCycleDirection(direction);
    const next = doNowCandidates[(doNowCandidateIndex + direction + doNowCandidates.length) % doNowCandidates.length];
    if (!next) return;
    setDoNowPickedProjectId(next === doNowCandidates[0] ? null : next.project.id);
  };

  const selected = doNowSelection?.project;
  const activeProject = activeTimerProject;
  const runningPanel = activeTimer && (
    <TimerPanel variant="sidebar" active activeTimer={activeTimer} clock=""
      identity={activeProject && <ProjectIdentity name={activeProject.name} projectId={activeProject.id}
        colorId={activeProject.colorId} iconId={activeProject.iconId} compact />}
      actionText={timerActionText(activeTimer)} label={activeTimer.label}
      expandButtonRef={expandTimerButtonRef}
      onExpand={() => setExpandedTimerOpen(true)}
      onMini={() => void toggleMiniMode()}
      miniDisabled={!config.settings.miniMode || miniTransitioning}
      onFinish={() => finishActiveTimer(activeTimer)} onPause={togglePause} paused={activeTimer.paused}
      state={completionPrompt ? "complete" : activeTimer.paused ? "paused" : "running"}
      status={timerStatus} />
  );
  const minuteTarget = (owner: MinuteOwner) => {
    const current = configRef.current;
    const project = current?.projects.find((p) => p.id === owner.id);
    if (!current || activeTimerRef.current || miniDoNowProjectRef.current?.id !== owner.id ||
        !matchesOwner(owner, project, current.settings.defaultTimerMinutes)) return null;
    return project;
  };
  const normalMinutes = selected && (
    <NormalMinutes key={JSON.stringify([selected.id, selected.nextStep?.generationId, selected.nextStep?.text])} owner={minuteOwner(selected, config.settings.defaultTimerMinutes)}
      save={async (owner, minutes) => {
        const current = configRef.current;
        const next = current && minuteTarget(owner) && updateMinutes(current, owner, minutes);
        if (!next) {
          showToast("warn", "一手または分数の設定が変わりました。もう一度調整してください");
          return false;
        }
        return await persistConfig(next) === "ok";
      }}
      start={(owner) => {
        const target = minuteTarget(owner);
        if (!target) return;
        startDoNowProject(target, "normal");
      }}
    />
  );
  const timerTools = (
    <div className="cardTools">
      <button className="timerExpandButton" type="button" aria-label="ミニタイマーにする"
        disabled={!config.settings.miniMode || miniTransitioning}
        onClick={() => void toggleMiniMode()} {...tip("ミニタイマーにする")}>
        <UiIcon name="miniMode" size={16} /><span>ミニ</span>
      </button>
      <button className="timerExpandButton" type="button" aria-label="タイマーを大きく表示"
        ref={expandTimerButtonRef} onClick={() => setExpandedTimerOpen(true)} {...tip("タイマーを大きく表示")}>
        <UiIcon name="maximize" size={16} /><span>拡大</span>
      </button>
    </div>
  );

  const emptyHome =
    !configSaveBlocked &&
    !activeTimer &&
    !doNowCompletionHold &&
    !resting &&
    noEntries;
  const firstRunReady = activeView === "main" && emptyHome &&
    (!config.settings.firstRunDoneAt || firstRunReopened);
  // Keep the guide mounted while its own save runs, so a failure never clears the inputs.
  const firstRunVisible = firstRunReady || firstRunSaving;
  const dashboard = activeView === "main" && !firstRunVisible;
  const displayWarning = () => showToast("warn", "表示を変更しましたが、次回の起動時には保持されません");
  const toggleHideToday = () => {
    if (!setDisplay({hideToday: !hideToday})) displayWarning();
  };
  // --- P10-03: the search window (D4) ---------------------------------------
  // V170 A1: App only gathers the inputs. SearchPaletteHost (in DashboardModals) owns the state and
  // builds the items with createSearchPaletteController.
  const searchPaletteInputs: SearchPaletteInputs = {
    actions: {
      openDictionaryManually,
      openInstructionWindow,
      openInstructionsManually,
      openSettingsCenter,
      promoteInboxToNextStep,
      refreshInstructionChoices,
      runActions,
      setActiveView,
      setHelpGuideOpen,
      showToast,
      startDoNowProject,
      toggleMiniMode,
    },
    config,
    configRef,
    doNowSelection,
    instructionChoices,
    instructionChoicesLoading,
    openSearchRef,
  };
  const openSearchPalette = () => openSearchRef.current();
  return (
    <main
      className={
        dragActive
          ? "appShell appShell--dashboard appShell--dragging"
          : "appShell appShell--dashboard"
      }
      data-focusing={!!(dashboard && activeTimer && !activeTimer.paused && !completionPrompt && !earlyStop && !dragActive)}
      data-main-display-size={config.settings.mainDisplaySize ?? "standard"}
      data-presence={mainPresence}
      onAnimationEnd={(event) => {
        // v1.8.0 F1: the fade-in back from the mini timer has finished.
        if (event.target === event.currentTarget && event.animationName === "main-window-enter") {
          finishMainEnter();
        }
      }}
      onDragLeave={handleDomDragLeave}
      onDragOver={handleDomDragOver}
      onDrop={handleDomDrop}
    >
      <WindowTimerLine timer={activeTimer} />
      {jsonDrop && (
        <div aria-hidden="true" className="importDropOverlay">
          <motion.div
            animate={{ scale: jsonDrop === "sidebar" ? 1.02 : 1 }}
            className={[
              "importDropZone importDropZone--sidebar",
              jsonDrop === "sidebar" ? "importDropZone--active is-dragover" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            initial={jsonDrop === "sidebar" ? { scale: 1.02 } : { scale: 1 }}
            transition={springSnappy}
          >
            <span>ボタンとして登録</span>
          </motion.div>
          <motion.div
            animate={{ scale: jsonDrop === "main" ? 1.02 : 1 }}
            className={[
              "importDropZone importDropZone--main",
              jsonDrop === "main" ? "importDropZone--active is-dragover" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            initial={jsonDrop === "main" ? { scale: 1.02 } : { scale: 1 }}
            transition={springSnappy}
          >
            <strong>まとめて取り込む</strong>
            <small>プロジェクト・次の一手・やりたいこと</small>
          </motion.div>
        </div>
      )}
      {!skipLinkBlocked && (
        <a
          className="skipLink"
          href="#main-content"
          onClick={(event) => {
            event.preventDefault();
            focusSkipTarget();
          }}
        >
          メイン領域へ移動
        </a>
      )}
      {dictionaryVisible && (
        <div
          aria-hidden="true"
          className={
            dictionaryLocked
              ? "dictionaryMainScrim dictionaryMainScrim--locked"
              : "dictionaryMainScrim"
          }
          onPointerDown={
            dictionaryLocked
              ? (event) => {
                  event.preventDefault();
                  void (async () => {
                    const focused = await focusDictionaryWindowIfVisible();
                    if (focused) return;
                    // The dictionary is gone or hidden: nothing may stay locked.
                    setDictionaryVisible(false);
                    setDictionaryLocked(false);
                  })();
                }
              : undefined
          }
          role="presentation"
        />
      )}
      <TopBar
        activeView={activeView}
        config={config}
        openContextMenu={openContextMenu}
        openInstructionsManually={openInstructionsManually}
        openSearchPalette={openSearchPalette}
        openSettingsCenter={openSettingsCenter}
        setActiveView={setActiveView}
        shortcutRegistration={shortcutRegistration}
        testProfile={testProfile}
        autoStartBusy={autoStartBusy}
        toggleAutoStart={toggleAutoStart}
        topMenuBarRef={topMenuBarRef}
        topMenuLabelLevel={topMenuLabelLevel}
        topMenuPillsRef={topMenuPillsRef}
      />
      <WindowControls closeShortcutDisabled={closeShortcutDisabled} />

      <div className="appBody">
      <SidebarQuickLaunch
        actions={{
          cancelSidebarGroupPointerDrag,
          cancelSidebarPointerDrag,
          finishSidebarGroupPointerDrag,
          finishSidebarPointerDrag,
          openContextMenu,
          openContextMenuFromKeyboard,
          openButtonBuilder,
          openDictionaryManually,
          renderSidebarButtonIcon,
          runActions,
          startSidebarGroupPointerDrag,
          startSidebarPointerDrag,
          toggleGroupCollapsed,
          updateSidebarGroupPointerDrag,
          updateSidebarPointerDrag,
        }}
        data={{
          collapsedGroups,
          config,
          pendingActionId,
          shortcutRegistration,
          sidebarGroupPointerDrag,
          sidebarPointerDrag,
          visibleGroups: visibleSidebarButtonGroups,
        }}
        timer={activeView === "records" ? runningPanel : undefined}
      />

      <section
        className="mainPanel"
        data-main-display-size={config.settings.mainDisplaySize ?? "standard"}
      >
        <div className={dashboard ? "dashboardViewport" : "mainScrollArea app-scrollbar"} id="main-content" ref={dashboard ? undefined : mainScrollAreaRef}>
          <div
            className="mainScrollContent"
            data-main-display-size={
              activeView === "main" ? (config.settings.mainDisplaySize ?? "standard") : undefined
            }
          >
            {activeView !== "records" && (
              <h1 className="topTitle topTitle--main visuallyHidden">
                {formatDateKeyForHeader(displayedDayKey)}
              </h1>
            )}
            {banner && (
              <section className="banner">
                <span>{banner}</span>
                {backupPath && (
                  <button
                    className="bannerButton mainActionButton mainActionButton--neutral"
                    onClick={openBackupFolder}
                    type="button"
                  >
                    バックアップから復元: フォルダを開く
                  </button>
                )}
              </section>
            )}

            {activeView === "records" ? (
              <Suspense fallback={null}>
                <RecordsView
                  onCopyActivity={copyTodayActivityLog}
                  copyingActivity={dailyActivityCopying}
                  allSessions={recordsAllSessions}
                  config={config}
                  filteredSessions={sessionEntries}
                  notesHistory={notesHistory}
                  onAddSession={openManualSessionDialog}
                  onDateScopeChange={setSessionDateScope}
                  onRewriteNextStep={(project) =>
                    openNextStepEditor(project, { mode: "edit" })
                  }
                  reviewingProjectId={nextStepReviewBusy}
                  onHistoryNoteBlur={flushHistoryNotesSave}
                  onHistoryNoteChange={updateHistoryNoteText}
                  onMarkReviewed={(projectId) => void markNextStepReviewed(projectId)}
                  onCopyError={() => showToast("warn", "プロンプトをコピーできませんでした")}
                  onDone={() => setActiveView("main")}
                  onOpenImport={() => openImportDialog("")}
                  onOpenSessionEdit={openSessionEditDialog}
                  onOpenSessionMenu={(session, x, y, opener) =>
                    openContextMenu({ kind: "session", session }, x, y, opener)
                  }
                  onProjectFilterChange={setSessionProjectFilter}
                  onSearchChange={setSessionSearch}
                  onWeeklyFocusChange={setWeeklyReviewProjectFocus}
                  sessionDateScope={sessionDateScope}
                  sessionProjectFilter={sessionProjectFilter}
                  sessionSearch={sessionSearch}
                  sessionSummary={sessionSummary}
                  staleNextStepProjects={staleNextStepProjects}
                  staleNextStepDays={staleNextStepMap}
                  todayActivityCount={todayActivityCount}
                  todayActivityEntries={todayActivityEntries}
                  weekSessions={recordsWeekSessions}
                  reviewFailed={reviewFailed}
                  weeklyReview={weeklyReview}
                />
              </Suspense>
            ) : firstRunVisible ? (
              <FirstRunBand
                onCopyPrompt={copyFirstRunPrompt}
                draft={firstRunDraft}
                setDraft={setFirstRunDraft}
                onOpenImport={() => openImportDialog("")}
                onSubmit={submitFirstRun}
                saving={firstRunSaving}
                shortTimerMinutes={config.settings.shortTimerMinutes}
              />
            ) : (
              <DashboardList
                hideToday={hideToday}
                scrollRef={mainScrollAreaRef}
                showMenu={(wishlist, x, y, opener) =>
                  openContextMenu(wishlist ? { kind: "inboxes" } : { kind: "projects" }, x, y, opener)}
                transfer={projectPointerDrag?.wishlistEligible
                  ? { toWishlist: true, active: !!projectPointerDrag.wishlistTarget }
                  : inboxPointerDrag?.nextStepEligible
                    ? { toWishlist: false, active: !!inboxPointerDrag.nextStepTargetProjectId }
                    : undefined}
                total={filteredProjects.length}
                revealHiddenProjects={config.projects.length > 0 && !filteredProjects.length ? toggleHideToday : undefined}
                wishes={wishlistGroups.reduce((n, group) => n + group.items.length, 0)}
                inbox={inboxOpen}
                open={projectsOpen}
                expanded={projectsListExpanded}
                running={timerRunning}
                toggleOpen={() => setProjectsOpen((open) => !open)}
                select={(inbox) => { setInboxOpen(inbox); setProjectsOpen(true); }}
                expand={(expanded) => {
                  projectListAnchorRef.current = null;
                  setProjectsListExpanded(expanded);
                }}
                summary={(
                  <>
                  <span id="wishlist-group-summary" className="srOnly">やりたいこと {inboxSummaryTitle}。</span>
                  <span
                    aria-hidden="true"
                    className="disclosureDescription inboxGroupSummary"
                    data-overflow={inboxSummaryOverflow ? "true" : "false"}
                    ref={inboxSummaryRef}
                    {...tip(inboxSummaryOverflow ? inboxSummaryTitle : undefined)}
                  >
                    <span className="inboxGroupSummaryTrack">
                      {renderInboxGroupSummaryItems(false)}
                      {inboxSummaryOverflow ? renderInboxGroupSummaryItems(true) : null}
                    </span>
                  </span>
                  </>
                )}
                actions={(
                  <>
                    {!emptyHome && (<>
                      <button
                        aria-label="まとめて取り込む"
                        className="sectionGhostButton mainActionButton mainActionButton--neutral"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          openImportDialog("", null, event.currentTarget);
                        }}
                        {...tip("ChatGPTやClaudeに作ってもらった内容を、まとめて足します")}
                        type="button"
                      >
                        <UiIcon name="download" size={16} /><span>まとめて取り込む</span>
                      </button>

                      <button className="hideToday" type="button" role="switch" aria-checked={hideToday}
                        aria-label="今日の3件を隠す" onClick={toggleHideToday} {...tip("今日の3件を隠す")}>
                        <i aria-hidden="true" /><span>今日の3件を隠す</span>
                      </button>
                    </>)}
                    {inboxOpen ? (<>
                      <button
                        aria-label="やりたいことを追加"
                        className="uiSmallButton sectionAddButton sectionAddButton--barHitTarget nextStepHeaderAdd nextStepHeaderAdd--wishlist mainActionButton mainActionButton--neutral"
                        disabled={inboxAddOpen}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          openInboxAddDialog(event.currentTarget);
                        }}
                        type="button"
                      >
                        ＋ <span>やりたいことを追加</span>
                      </button>
                      <button
                        aria-label="やりたいことの操作"
                        aria-haspopup="menu"
                        className="sectionMenuButton"
                        onClick={(event) => {
                          event.stopPropagation();
                          const rect = event.currentTarget.getBoundingClientRect();
                          openContextMenu(
                            { kind: "inboxes" },
                            rect.left,
                            rect.bottom,
                            event.currentTarget,
                          );
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                        {...tip("やりたいことの操作")}
                        type="button"
                      >
                        <span aria-hidden="true">…</span>
                      </button>
                    </>) : (<>
                      <button
                        aria-label="プロジェクトを追加"
                        className="uiSmallButton sectionAddButton sectionAddButton--barHitTarget nextStepHeaderAdd nextStepHeaderAdd--project mainActionButton mainActionButton--neutral"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          openProjectAddDialog();
                        }}
                        type="button"
                      >
                        ＋ <span>プロジェクトを追加</span>
                      </button>
                      <button
                        aria-label="次の一手の操作"
                        aria-haspopup="menu"
                        className="sectionMenuButton"
                        onClick={(event) => {
                          event.stopPropagation();
                          const rect = event.currentTarget.getBoundingClientRect();
                          openContextMenu(
                            { kind: "projects" },
                            rect.left,
                            rect.bottom,
                            event.currentTarget,
                          );
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                        {...tip("次の一手の操作")}
                        type="button"
                      >
                        <span aria-hidden="true">…</span>
                      </button>
                    </>)}
                  </>
                )}
                upper={(
                  <>
                    <MainHeaderVictoryBand
                      controls={<SceneryControls warn={displayWarning} />}
                      actions={{
                        applyVictorySuggestion,
                        clearVictoryAutoFocus,
                        enterVictoryEditing,
                        handleVictoryKeyDown,
                        leaveVictoryEditing,
                        removeVictorySuggestion,
                        toggleVictoryDone,
                        updateVictoryText,
                      }}
                      completionFeedback={completionFeedback}
                      dateMain={headerDateMain}
                      dateWeekday={headerDateWeekday}
                      done={victoryDone}
                      editing={victoryEditing}
                      refs={{
                        input: victoryInputRef,
                        navigation: victoryNavigationRef,
                        save: victorySaveRef,
                        suggestions: victorySuggestionsRef,
                      }}
                      setEditing={setVictoryEditing}
                      suggestions={victorySuggestions}
                      text={victoryText}
                      value={config.today.victory.text}
                    />

                    <div className="launchDeck">
                      <DoNowBand
                        emptyHome={emptyHome && (
                          <EmptyHomeCard
                            hasDraft={Boolean(firstRunDraft.projectName || firstRunDraft.stepText)}
                            onOpen={() => reopenFirstRun()}
                            onImport={(opener) => openImportDialog("", null, opener)}
                            examplesVisible={projectsOpen && !inboxOpen}
                          />
                        )}
                        onResumeToday={resting ? () => {
                          setDoNowCompletionHold(null);
                          setDoNowPickedProjectId(null);
                          setDoNowExcludedProjectId(null);
                          resumeAfterRest();
                          requestAnimationFrame(() => document.querySelector<HTMLElement>(".doNowBand")?.focus({preventScroll:true}));
                        } : undefined}
                        timer={runningPanel}
                        tools={timerTools}
                        minutes={normalMinutes}
                        activeProject={activeProject}
                        direction={cycleDirection}
                        actions={{
                          acknowledgeDoNowCompletion,
                          handleRowShortcutKey,
                          openContextMenu,
                          openContextMenuFromKeyboard,
                          openImportDialog,
                          openInstructionWindow,
                          openNextStepEditor,
                          openProjectAddDialog,
                          setDoNowExcludedProjectId,
                          setDoNowPickedProjectId,
                          showNextDoNowCandidate,
                          showToast,
                          startDoNowProject,
                        }}
                        data={{
                          activeTimer,
                          buttonsById,
                          doNowBookPage,
                          candidatesPending: !doNowResponse && !homeReadFailed &&
                            config.projects.some((project) => project.nextStep?.text.trim()),
                          doNowCandidates,
                          doNowCompletionHold,
                          doNowCompletionSaving,
                          doNowCopyKey,
                          doNowCopyShouldAnimate,
                          doNowInstructionPath,
                          doNowOnlyExcluded,
                          doNowReason,
                          doNowSelection,
                          doNowShortTimerMinutes,
                          missingButtonIds,
                          missingInstructionProjectIds,
                          nextStepSetupProject,
                        }}
                      />

                      <TodayThreeSection
                        emptyHome={emptyHome && <EmptyToday />}
                        recovery={retries.map(attempt => (
                          <div className="todayRetry" role="status" key={attempt.timer.instanceId}>
                            <strong>{attempt.text}</strong>
                            <span>記録は保存しました。今日の完了を保存できませんでした</span>
                            <button type="button" className="secondaryButton" disabled={retrying !== null}
                              aria-busy={retrying === attempt.timer.instanceId}
                              onClick={() => void retry(attempt)}>もう一度</button>
                          </div>
                        ))}
                        actions={{
                          beginTodayTriggerEdit,
                          cancelTodayPointerDrag,
                          cancelTodayTriggerEdit,
                          editTodayRowItem,
                          finishActiveTimer,
                          finishTodayPointerDrag,
                          handleRowShortcutKey,
                          handleTodayTriggerKeyDown,
                          openContextMenu,
                          openContextMenuFromKeyboard,
                          openInstructionWindow,
                          openTodayPicker,
                          removeTodayItem,
                          setTodayOpen,
                          setTodayTriggerDraft,
                          showToast,
                          startNextTodayBatch: async () => {
                            if (await startNextTodayBatch()) clearRest();
                          },
                          startTimer,
                          startTodayItemShort,
                          startTodayPointerDrag,
                          togglePause,
                          updateTodayPointerDrag,
                        }}
                        data={{
                          activeTimer,
                          allTodayItemsCompleted,
                          buttonsById,
                          completionFeedback,
                          config,
                          hasTodayCandidates: rawTodayBuilderCandidates.length > 0,
                          doNowSelection,
                          isTimerOnTodayItem,
                          projectsById,
                          todayAllCompleted,
                          todayCompletedCount,
                          todayOpen,
                          todayTriggerDraft,
                          todayTriggerEditingIndex,
                        }}
                        drag={{ inboxPointerDrag, projectPointerDrag, todayPointerDrag }}
                        dragActive={dragActive}
                      />
                    </div>
                  </>
                )}
              >
                <NextStepsSection
                  emptyHome={emptyHome && <FirstStepExamples onChoose={reopenFirstRun} />}
                  actions={{
                    addCandidateToToday,
                    cancelProjectPointerDrag,
                    clearProjectNextStep,
                    finishProjectPointerDrag,
                    handleRowShortcutKey,
                    markNextStepReviewed,
                    openContextMenu,
                    openContextMenuFromKeyboard,
                    openNextStepEditor,
                    openProjectAddDialog,
                    openAppearance: (project) => openProjectEditDialog(project, "source", true),
                    sourceEditBlockReason,
                    sourceEditBlocked,
                    startProjectPointerDrag,
                    startProjectShort,
                    todayCandidateSelected,
                    updateProjectPointerDrag,
                  }}
                  config={config}
                  drag={{ inboxPointerDrag, projectPointerDrag }}
                  dragActive={dragActive}
                  nextStepReviewBusy={nextStepReviewBusy}
                  projectListAnchorRef={projectListAnchorRef}
                  projectsOpen={projectsOpen && !inboxOpen}
                  rawTodayBuilderCandidates={rawTodayBuilderCandidates}
                  staleNextStepMap={staleNextStepMap}
                  visibleProjects={visibleProjects}
                />

                <WishlistSection
                  actions={{
                    beginInboxEdit,
                    cancelInboxPointerDrag,
                    cancelWishlistGroupPointerDrag,
                    deleteInboxItem,
                    finishInboxPointerDrag,
                    finishWishlistGroupPointerDrag,
                    handleRowShortcutKey,
                    openContextMenu,
                    openContextMenuFromKeyboard,
                    openInboxAddDialog,
                    promoteInboxToNextStep,
                    setWishlistGroupViews,
                    sourceEditBlockReason,
                    sourceEditBlocked,
                    startInboxPointerDrag,
                    startWishlistGroupPointerDrag,
                    toggleWishlistGroup,
                    updateInboxPointerDrag,
                    updateWishlistGroupPointerDrag,
                  }}
                  config={config}
                  drag={{ inboxPointerDrag, projectPointerDrag, wishlistGroupPointerDrag }}
                  dragActive={dragActive}
                  inboxAddOpen={inboxAddOpen}
                  inboxListAnchorRef={inboxListAnchorRef}
                  inboxOpen={inboxOpen && projectsOpen}
                  projectsById={projectsById}
                  wishlistGroups={wishlistGroups}
                  wishlistGroupViews={wishlistGroupViews}
                  wishlistItemIsCurrentNextStep={wishlistItemIsCurrentNextStep}
                />
              </DashboardList>
            )}
          </div>
        </div>
      </section>
      </div>

      <div aria-live="polite" className="reorderAnnouncement" role="status">
        {dashboardAnnouncement}
      </div>

      {(completionFeedback?.kind === "victory" || completionFeedback?.kind === "todayAll") && (
        <div aria-hidden="true" className="completionParticleLayer">
          {Array.from({ length: 6 }, (_, index) => (
            <span className="completionParticle" key={index} />
          ))}
        </div>
      )}

      <TodaySwapDialog choice={swapChoice} busy={swapSaving} close={closeSwap} select={selectSwap} />
      <ToastStack
        preferTop={firstRunVisible}
        onAction={(id) => void runToastAction(id)}
        onDismiss={dismissToast}
        onPause={pauseToast}
        toasts={toasts}
      />

      <DashboardContextMenu
        actions={{
          addCandidateToToday,
          beginInboxEdit,
          clearProjectNextStep,
          completeInboxItem,
          deleteButton,
          deleteGroup,
          deleteInboxItem,
          dismissContextMenu,
          handleContextMenuShortcut,
          moveInboxItemByOffset,
          moveSidebarButtonByOffset,
          moveSidebarButtonToDictionary,
          moveSidebarGroupByOffset,
          moveTodayItemByOffset,
          openButtonBuilder,
          openButtonEditDialog,
          openGroupDialog,
          openGroupRenameDialog,
          openImportDialog,
          openInboxAddDialog,
          openNextStepEditor,
          openProjectAddDialog,
          openProjectEditDialog,
          openProjectManagement,
          openSessionEditDialog,
          promoteInboxToNextStep,
          removeTodayItem,
          requestProjectDeletion,
          requestSessionDelete,
          revealButtonInExplorer,
          setContextMenu,
          showNextDoNowCandidate,
          sourceEditBlockReason,
          sourceEditBlocked,
          wishlistItemIsCurrentNextStep,
        }}
        config={config}
        configRef={configRef}
        contextMenu={contextMenu}
        contextMenuReturnFocusRef={contextMenuReturnFocusRef}
        contextMenuTodayAdd={contextMenuTodayAdd}
        inboxNeighborIndex={inboxNeighborIndex}
        isTimerActiveForSource={isTimerActiveForSource}
        isTimerOnTodayItem={isTimerOnTodayItem}
      />


      <DashboardModals
        confirmDialog={confirmDialog}
        onCancel={closeConfirmDialog}
        config={config}
        importDialogOpen={importDialogOpen}
        importInitialError={importInitialError}
        importInitialText={importInitialText}
        closeImportDialog={closeImportDialog}
        handleImported={handleImported}
        showToast={showToast}
        inboxAddOpen={inboxAddOpen}
        inboxAddTextLiveRef={inboxAddTextLiveRef}
        inboxAddError={inboxAddError}
        inboxAddProjectId={inboxAddProjectId}
        inboxAddSaving={inboxAddSaving}
        closeInboxAddDialog={closeInboxAddDialog}
        setInboxAddError={setInboxAddError}
        setInboxAddProjectId={setInboxAddProjectId}
        addInboxItem={addInboxItem}
        inboxEditDraft={inboxEditDraft}
        inboxEditProjectId={inboxEditProjectId}
        inboxEditButtonIds={inboxEditButtonIds}
        inboxEditInstructionPath={inboxEditInstructionPath}
        inboxEditInstructionOpenOnStart={inboxEditInstructionOpenOnStart}
        instructionChoices={instructionChoices}
        instructionChoicesError={instructionChoicesError}
        instructionChoicesLoading={instructionChoicesLoading}
        overlayPages={overlayPages}
        projectSelectableButtons={projectSelectableButtons}
        renderButtonIcon={renderButtonIcon}
        inboxEditTextLiveRef={inboxEditTextLiveRef}
        setInboxEditProjectId={setInboxEditProjectId}
        setInboxEditButtonIds={setInboxEditButtonIds}
        setInboxEditInstructionPath={setInboxEditInstructionPath}
        setInboxEditInstructionOpenOnStart={setInboxEditInstructionOpenOnStart}
        refreshInstructionChoices={refreshInstructionChoices}
        closeInboxEditDialog={closeInboxEditDialog}
        commitInboxEdit={commitInboxEdit}
        sourceEditSaving={sourceEditSaving}
        inboxEditingIndex={inboxEditingIndex}
        buttonsById={buttonsById}
        closeNextStepEditDialog={closeNextStepEditDialog}
        missingButtonIds={missingButtonIds}
        missingInstructionProjectIds={missingInstructionProjectIds}
        nextStepEditDraft={nextStepEditDraft}
        nextStepOpenMenuOpen={nextStepOpenMenuOpen}
        nextStepOpenPicker={nextStepOpenPicker}
        numberInputDragging={numberInputDragging}
        projectNextStepSuggestions={projectNextStepSuggestions}
        nextStepEditLiveRef={nextStepEditLiveRef}
        setNextStepOpenMenuOpen={setNextStepOpenMenuOpen}
        setNextStepOpenPicker={setNextStepOpenPicker}
        cancelNumberInputDrag={cancelNumberInputDrag}
        chooseLegacyNextStepSettings={chooseLegacyNextStepSettings}
        finishNumberInputDrag={finishNumberInputDrag}
        saveNextStepEdit={saveNextStepEdit}
        selectNextStepDecisionMode={selectNextStepDecisionMode}
        selectNextStepProject={selectNextStepProject}
        selectPromotedWishlist={selectPromotedWishlist}
        startNumberInputDrag={startNumberInputDrag}
        updateNumberInputDrag={updateNumberInputDrag}
        todayPickerOpen={todayPickerOpen}
        todayPickerDraftItems={todayPickerDraftItems}
        todayPickerDragIndex={todayPickerDragIndex}
        todayPickerFilter={todayPickerFilter}
        todayPickerPills={todayPickerPills}
        todayPickerQuickProject={todayPickerQuickProject}
        todayPickerSaving={todayPickerSaving}
        todayPickerVisibleNextSteps={todayPickerVisibleNextSteps}
        todayPickerVisibleWishlist={todayPickerVisibleWishlist}
        setTodayPickerFilter={setTodayPickerFilter}
        quickTextLiveRef={todayPickerQuickTextLiveRef}
        addTodayPickerQuickWish={addTodayPickerQuickWish}
        moveTodayPickerItemToIndex={moveTodayPickerItemToIndex}
        requestCloseTodayPicker={requestCloseTodayPicker}
        saveTodayPickerDraft={saveTodayPickerDraft}
        activeTimer={activeTimer}
        chooseTodayCandidate={chooseTodayCandidate}
        moveTodayPickerItem={moveTodayPickerItem}
        projectsById={projectsById}
        removeTodayPickerDraftItem={removeTodayPickerDraftItem}
        setTodayPickerDragIndex={setTodayPickerDragIndex}
        todayPickerCandidateSelected={todayPickerCandidateSelected}
        settingsDraft={settingsDraft}
        settingsLiveRef={settingsLiveRef}
        settingsSection={settingsSection}
        dailyActivityCopying={dailyActivityCopying}
        instructionSettingsBusy={instructionSettingsBusy}
        shortcutRecordingField={shortcutRecordingField}
        softwareResetStage={softwareResetStage}
        testProfile={testProfile}
        beginShortcutRecording={beginShortcutRecording}
        finishShortcutRecording={finishShortcutRecording}
        requestCloseSettings={requestCloseSettings}
        saveSettingsCenter={saveSettingsCenter}
        setHelpGuideOpen={setHelpGuideOpen}
        setSettingsSection={setSettingsSection}
        addInstructionFolder={addInstructionFolder}
        chooseBackupFolder={chooseBackupFolder}
        chooseBackupZipForRestore={chooseBackupZipForRestore}
        copyTodayActivityLog={copyTodayActivityLog}
        openBackupFolder={openBackupFolder}
        openRuntimeDataFolder={openRuntimeDataFolder}
        reloadInstructionList={reloadInstructionList}
        removeInstructionFolder={removeInstructionFolder}
        requestClearBackupFolder={requestClearBackupFolder}
        requestIconCacheRegeneration={requestIconCacheRegeneration}
        requestInstructionWindowPositionReset={requestInstructionWindowPositionReset}
        requestMiniWindowPositionReset={requestMiniWindowPositionReset}
        requestSoftwareReset={requestSoftwareReset}
        requestTaskReset={requestTaskReset}
        dropOpening={dropOpening}
        groupNames={groupNames}
        persistConfig={persistConfig}
        refreshButtonIcon={refreshButtonIcon}
        setDropOpening={setDropOpening}
        helpGuideOpen={helpGuideOpen}
        earlyStop={earlyStop}
        earlyStopSaving={earlyStopSaving}
        resolveEarlyStop={resolveEarlyStop}
        searchPaletteInputs={searchPaletteInputs}
        searchOpenRef={searchOpenRef}
        expandedTimerOpen={expandedTimerOpen}
        completionPrompt={completionPrompt}
        expandedTimerProject={activeTimer ? activeTimerProject : selected}
        idleTimerMinutes={doNowDefaultTimerMinutes}
        startExpandedTimer={selected && !doNowCompletionHold
          ? () => startDoNowProject(selected, "normal")
          : undefined}
        setExpandedTimerOpen={setExpandedTimerOpen}
        expandTimerButtonRef={expandTimerButtonRef}
        finishActiveTimer={finishActiveTimer}
        toggleMiniMode={toggleMiniMode}
        togglePause={togglePause}
        expandedTimerPlanLabel={expandedTimerPlanLabel}
        completionFollowup={completionFollowup}
        completionFollowupChoice={completionFollowupChoice}
        setCompletionFollowupChoice={setCompletionFollowupChoice}
        setCompletionFollowup={setCompletionFollowup}
        configRef={configRef}
        openNextStepEditor={openNextStepEditor}
        promoteInboxToNextStep={promoteInboxToNextStep}
        completionProject={completionProject}
        completionCanEditResume={completionCanEditResume}
        completionExtendDraft={completionExtendDraft}
        completionExtendMinutes={completionExtendMinutes}
        completionResumeSaving={completionResumeSaving}
        timerResumeDraft={timerResumeDraft}
        setCompletionExtendDraft={setCompletionExtendDraft}
        setTimerResumeDraft={setTimerResumeDraft}
        continueCompletedTimer={continueCompletedTimer}
        submitCompletedTimer={submitCompletedTimer}
        manualSessionDraft={manualSessionDraft}
        setManualSessionDraft={setManualSessionDraft}
        saveManualSession={saveManualSession}
        sessionEditDraft={sessionEditDraft}
        setSessionEditDraft={setSessionEditDraft}
        saveSessionEdit={saveSessionEdit}
        projectEditDraft={projectEditDraft}
        projectEditSaving={projectEditSaving}
        projectEditIsDirtyRef={projectEditIsDirtyRef}
        canSetProjectWeeklyFocus={canSetProjectWeeklyFocus}
        closeProjectEditDialog={closeProjectEditDialog}
        requestProjectDeletion={requestProjectDeletion}
        saveProjectEdit={saveProjectEdit}
        groupDraft={groupDraft}
        setGroupDraft={setGroupDraft}
        confirmGroupAddition={confirmGroupAddition}
        groupRenameDraft={groupRenameDraft}
        setGroupRenameDraft={setGroupRenameDraft}
        confirmGroupRename={confirmGroupRename}
        actionDragId={actionDragId}
        buttonEditDraft={buttonEditDraft}
        buttonEditRequestCloseRef={buttonEditRequestCloseRef}
        requestDiscardConfirmation={requestDiscardConfirmation}
        saveButtonEdit={saveButtonEdit}
        setActionDragId={setActionDragId}
        setButtonEditDraft={setButtonEditDraft}
        softwareResetChoiceOpen={softwareResetChoiceOpen}
        softwareResetChoiceBusy={softwareResetChoiceBusy}
        closeSoftwareResetChoice={closeSoftwareResetChoice}
        continueSoftwareReset={continueSoftwareReset}
        softwareResetProgressRef={softwareResetProgressRef}
      />
    </main>
  );
}
