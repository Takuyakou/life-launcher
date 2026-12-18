import { useDragInterruption } from "./useDragInterruption";
import { useRef, useEffect, useCallback, type Dispatch, type PointerEvent, type SetStateAction } from "react";
import type { DialogDraftLink } from "../app/useDialogDraft";
import { settingsDraftHasChanges } from "../app/settingsDraftChanges";
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  chooseInstructionRoot,
  createSoftwareResetBackup,
  loadConfig,
  loadShortcutRegistrationStatus,
  prepareSoftwareReset,
  notifyDictionaryConfigChanged,
  reapplyDashboardSettings,
  restoreBackup,
  resumeDashboardShortcuts,
  selectBackupFolder,
  selectBackupZip,
  softwareReset,
  suspendDashboardShortcuts,
  updateInstructionReferences,
  type ShortcutRegistrationStatus,
  type TestProfileInfo,
  setAutostart,
} from "../tauri";
import { DEFAULT_EXTEND_TIMER_MINUTES } from "../constants";
import {
  NUMBER_INPUT_DRAG_PIXELS_PER_STEP,
  NUMBER_INPUT_DRAG_THRESHOLD_PX,
} from "../app/constants";
import { instructionPathKey, instructionPathWithin } from "../app/dropTargets";
import { normalizeTimerMinutes, validateShortcutSettings } from "../app/helpers";
import {
  BACKUP_RESTORE_TIMER_MESSAGE,
  SOFTWARE_RESET_TIMER_MESSAGE,
  TASK_RESET_STORAGE_KEYS,
  TASK_RESET_TIMER_MESSAGE,
  captureSoftwareResetStorage,
  clearSoftwareResetStorage,
  restoreSoftwareResetStorage,
} from "../app/softwareReset";
import {
  INSTRUCTION_RELOAD_TREE_EVENT,
  resetInstructionWindowPosition,
} from "../instructionWindow";
import type { ConfirmDialogRequest } from "../components/ConfirmDialog";
import type {
  ActiveTimer,
  ActiveView,
  ButtonEditDraft,
  ContextMenuState,
  DropDialogOpening,
  ManualSessionDraft,
  NextStepEditDraft,
  NotesSaveStatus,
  NumberInputDrag,
  NumberInputDragField,
  ProjectEditDraft,
  SessionEditDraft,
  SettingsCenterDraft,
  SettingsSectionKey,
  ShortcutDraftField,
  TimerCompletionPrompt,
  ToastTone,
} from "../app/dashboardTypes";
import type { AppConfig, SoftwareResetStorageSnapshot } from "../types";
import { INSTRUCTION_FOLDER_LIMIT } from "../types";
import type { PersistResult } from "../app/saveQueue";
import { capturePointer, releasePointer } from "../app/pointerCapture";

// V164-A5: the settings centre, the maintenance actions and the software reset, moved out of
// App.tsx. The body is the same code in the same order; every input arrives in one deps object.
// The effects that drive them stay in App.tsx, in their original order.

export type SettingsMaintenanceDeps = {
  clearRest: () => void;
  autoStartPending: { current: boolean };
  setAutoStartBusy: (busy: boolean) => void;
  actions: {
    /** V165 PR 2.7: a whole config returned by the server outside a save is a committed config too. */
    commitServerConfig: (config: AppConfig, restored?: { backupError?: string | null }) => void;
    persistConfig: (
      nextConfig: AppConfig,
      applySettingsAfterSave?: boolean,
      options?: { errorToastMessage?: string },
    ) => Promise<PersistResult>;
    refreshRecords: () => Promise<void>;
    /** v1.8.0 E3: reads the config again from the disk (after a failed restore). */
    refreshConfig: () => Promise<void>;
    refreshSessions: () => Promise<void>;
    refreshTodayActivity: () => Promise<void>;
    requestConfirmation: (request: ConfirmDialogRequest) => void;
    requestDiscardConfirmation: (onConfirm: () => void | boolean | Promise<void | boolean>) => void;
    /** V165 PR 2.7: the apply-failed compensation write, through the same queue and sequence guard. */
    rollbackSettingsSave: (previousConfig: AppConfig) => Promise<PersistResult>;
    showToast: (tone: ToastTone, message: string) => void;
  };
  refs: {
    activeTimerRef: { current: ActiveTimer | null };
    completionFollowupTimerRef: { current: number | null };
    completionPromptRef: { current: TimerCompletionPrompt | null };
    configRef: { current: AppConfig | null };
    configSaveBlockedRef: { current: boolean };
    confirmFocusReturnRef: { current: HTMLElement | null };
    earlyStopRef: {
      current: {
        timer: ActiveTimer;
        sourceKey: string;
        stoppedAt: number;
        recorded: boolean;
      } | null;
    };
    iconRefreshGenerationRef: { current: number };
    iconRequestIdsRef: { current: Map<string, number> };
    lastSettingsApplyErrorRef: { current: string | null };
    nextStepEditLiveRef: { current: DialogDraftLink<NextStepEditDraft> | null };
    settingsLiveRef: { current: DialogDraftLink<SettingsCenterDraft> | null };
    notesSaveTimersRef: { current: Map<string, number> };
    numberInputDragRef: { current: NumberInputDrag | null };
    resetInProgressRef: { current: boolean };
    shortcutCaptureActiveRef: { current: boolean };
    softwareResetChoiceOpenerRef: { current: HTMLElement | null };
    timerStartRequestRef: { current: number };
    restoringRef: { current: boolean };
    writeGenerationRef: { current: number };
  };
  setters: {
    setActiveTimer: Dispatch<SetStateAction<ActiveTimer | null>>;
    setBackupPath: Dispatch<SetStateAction<string>>;
    setBanner: Dispatch<SetStateAction<string | null>>;
    setButtonEditDraft: Dispatch<SetStateAction<ButtonEditDraft | null>>;
    setButtonIconSources: Dispatch<SetStateAction<Record<string, string>>>;
    setCompletionPrompt: Dispatch<SetStateAction<TimerCompletionPrompt | null>>;
    setConfig: Dispatch<SetStateAction<AppConfig | null>>;
    setConfigSaveBlocked: Dispatch<SetStateAction<boolean>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setDropOpening: Dispatch<SetStateAction<DropDialogOpening | null>>;
    setGroupDraft: Dispatch<SetStateAction<string | null>>;
    setGroupRenameDraft: Dispatch<SetStateAction<{ from: string; to: string } | null>>;
    setInstructionSettingsBusy: Dispatch<SetStateAction<boolean>>;
    setManualSessionDraft: Dispatch<SetStateAction<ManualSessionDraft | null>>;
    setNextStepEditDraft: Dispatch<SetStateAction<NextStepEditDraft | null>>;
    setNotesSaveStatus: Dispatch<SetStateAction<NotesSaveStatus>>;
    setNumberInputDragging: Dispatch<SetStateAction<NumberInputDragField | null>>;
    setProjectEditDraft: Dispatch<SetStateAction<ProjectEditDraft | null>>;
    setSessionEditDraft: Dispatch<SetStateAction<SessionEditDraft | null>>;
    setSettingsDraft: Dispatch<SetStateAction<SettingsCenterDraft | null>>;
    setSettingsSection: Dispatch<SetStateAction<SettingsSectionKey>>;
    setShortcutRecordingField: Dispatch<SetStateAction<ShortcutDraftField | null>>;
    setShortcutRegistration: Dispatch<SetStateAction<ShortcutRegistrationStatus | null>>;
    setSoftwareResetChoiceBusy: Dispatch<SetStateAction<boolean>>;
    setSoftwareResetChoiceOpen: Dispatch<SetStateAction<boolean>>;
    setSoftwareResetStage: Dispatch<SetStateAction<"idle" | "resetting" | "restart">>;
  };
  state: {
    activeView: ActiveView;
    config: AppConfig | null;
    nextStepEditDraft: NextStepEditDraft | null;
    settingsDraft: SettingsCenterDraft | null;
    shortcutRecordingField: ShortcutDraftField | null;
    softwareResetChoiceBusy: boolean;
    testProfile: TestProfileInfo | null;
  };
};

export function useSettingsAndMaintenance(deps: SettingsMaintenanceDeps) {
  const { actions, refs, setters, state, clearRest, autoStartPending, setAutoStartBusy } = deps;
  const {
    commitServerConfig,
    persistConfig,
    refreshConfig,
    refreshRecords,
    refreshSessions,
    refreshTodayActivity,
    requestConfirmation,
    requestDiscardConfirmation,
    rollbackSettingsSave,
    showToast,
  } = actions;
  const {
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
    settingsLiveRef,
    notesSaveTimersRef,
    numberInputDragRef,
    resetInProgressRef,
    shortcutCaptureActiveRef,
    softwareResetChoiceOpenerRef,
    timerStartRequestRef, restoringRef,
    writeGenerationRef,
  } = refs;
  const {
    setActiveTimer,
    setBackupPath,
    setBanner,
    setButtonEditDraft,
    setButtonIconSources,
    setCompletionPrompt,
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
  } = setters;
  const {
    activeView,
    config,
    nextStepEditDraft,
    // V170 A6: the value the settings dialog was opened with (also its "open" flag). The dialog
    // holds the draft being edited; the functions below read it with settingsDraftNow() and change
    // it with changeSettingsDraft().
    settingsDraft: settingsOpenedWith,
    shortcutRecordingField,
    softwareResetChoiceBusy,
    testProfile,
  } = state;

  const settingsDraftNow = useCallback(
    () => (settingsOpenedWith ? (settingsLiveRef.current?.get() ?? settingsOpenedWith) : null),
    [settingsLiveRef, settingsOpenedWith],
  );
  const changeSettingsDraft = useCallback(
    (action: SetStateAction<SettingsCenterDraft>) => settingsLiveRef.current?.update(action),
    [settingsLiveRef],
  );

  // The window can lose focus while the native unregister request is pending.
  const startingCapture = useRef<{ cancelled: boolean } | null>(null);
  const finishShortcutRecording = useCallback(async () => {
    if (startingCapture.current) startingCapture.current.cancelled = true;
    setShortcutRecordingField(null);
    if (!shortcutCaptureActiveRef.current) return;
    shortcutCaptureActiveRef.current = false;
    try {
      await resumeDashboardShortcuts();
    } catch (error) {
      showToast(
        "warn",
        `ショートカットを再登録できません: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }, [setShortcutRecordingField, shortcutCaptureActiveRef, showToast]);

  useEffect(() => {
    const cancel = () => {
      if (startingCapture.current || shortcutCaptureActiveRef.current) void finishShortcutRecording();
    };
    if (!settingsOpenedWith) {
      cancel();
      return;
    }
    const onVisibility = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [settingsOpenedWith, finishShortcutRecording, shortcutCaptureActiveRef]);

  const beginShortcutRecording = async (field: ShortcutDraftField) => {
    if (startingCapture.current) return;
    if (shortcutCaptureActiveRef.current) {
      if (shortcutRecordingField === field) {
        await finishShortcutRecording();
        return;
      }
      setShortcutRecordingField(field);
      return;
    }
    const request = { cancelled: false };
    startingCapture.current = request;
    try {
      await suspendDashboardShortcuts();
      shortcutCaptureActiveRef.current = true;
      if (request.cancelled || document.hidden) {
        await finishShortcutRecording();
        return;
      }
      setShortcutRecordingField(field);
    } catch (error) {
      showToast(
        "error",
        `ショートカット入力を開始できません: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      startingCapture.current = null;
    }
  };

  const openSettingsCenter = () => {
    if (!config) return;
    if (shortcutCaptureActiveRef.current) {
      void finishShortcutRecording();
    } else {
      setShortcutRecordingField(null);
    }
    setSettingsSection("basic");
    setSettingsDraft({
      mainDisplaySize: config.settings.mainDisplaySize ?? "standard",
      defaultTimerMinutes: String(config.settings.defaultTimerMinutes),
      shortTimerMinutes: String(config.settings.shortTimerMinutes),
      extendTimerMinutes: String(
        config.settings.extendTimerMinutes ?? DEFAULT_EXTEND_TIMER_MINUTES,
      ),
      dayStartHour: String(config.settings.dayStartHour),
      focusHotkey: config.settings.focusHotkey ?? "",
      launcherHotkey: config.settings.launcherHotkey ?? "",
      miniHotkey: config.settings.miniHotkey ?? "",
      instructionHotkey: config.settings.instructionHotkey ?? "",
      instructionFolders: [...config.settings.instructionFolders],
      weeklyFocusProjectIds: config.projects
        .filter((project) => project.weeklyFocus === true)
        .map((project) => project.id),
      alwaysOnTop: config.settings.alwaysOnTop,
      autoStart: config.settings.autoStart,
      miniMode: config.settings.miniMode,
      restartShortFirst: config.settings.restartShortFirst ?? true,
      backupFolder: config.settings.backupFolder ?? "",
      backupKeep: String(config.settings.backupKeep ?? 30),
    });
  };


  const requestCloseSettings = useCallback(() => {
    const settingsDraft = settingsDraftNow();
    if (config && settingsDraft && settingsDraftHasChanges(config, settingsDraft)) {
      requestDiscardConfirmation(() => setSettingsDraft(null));
      return;
    }
    setSettingsDraft(null);
  }, [config, requestDiscardConfirmation, setSettingsDraft, settingsDraftNow]);

  const setNumberDragValue = (field: NumberInputDragField, value: number) => {
    if (field === "projectDefault" || field === "projectShort") {
      // V170 A5: the next step dialog holds the draft; change it there.
      const live = nextStepEditLiveRef.current;
      if (!nextStepEditDraft || !live) return;
      live.update({
        ...live.get(),
        [field === "projectDefault" ? "defaultTimerMinutes" : "shortTimerMinutes"]: String(value),
      });
      return;
    }
    const settingsDraft = settingsDraftNow();
    if (!settingsDraft) return;
    if (field === "settingsDefault") {
      changeSettingsDraft({ ...settingsDraft, defaultTimerMinutes: String(value) });
    } else if (field === "settingsShort") {
      changeSettingsDraft({ ...settingsDraft, shortTimerMinutes: String(value) });
    } else if (field === "settingsExtend") {
      changeSettingsDraft({ ...settingsDraft, extendTimerMinutes: String(value) });
    } else {
      changeSettingsDraft({ ...settingsDraft, dayStartHour: String(value) });
    }
  };

  const startNumberInputDrag = (
    event: PointerEvent<HTMLElement>,
    field: NumberInputDragField,
    value: number,
  ) => {
    if (event.button !== 0 || numberInputDragRef.current) return;
    window.getSelection()?.removeAllRanges();
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    if (!capturePointer(event.currentTarget, event.pointerId)) return;
    numberInputDragRef.current = {
      captureTarget: event.currentTarget,
      pointerId: event.pointerId,
      field,
      startY: event.clientY,
      startValue: value,
      moved: false,
    };
  };

  const updateNumberInputDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = numberInputDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.abs(event.clientY - drag.startY);
    if (!drag.moved && distance < NUMBER_INPUT_DRAG_THRESHOLD_PX) return;

    drag.moved = true;
    const max = drag.field === "settingsDayStart" ? 23 : 240;
    const min = drag.field === "settingsDayStart" ? 0 : 1;
    const value = Math.min(
      max,
      Math.max(
        min,
        drag.startValue +
          Math.round((drag.startY - event.clientY) / NUMBER_INPUT_DRAG_PIXELS_PER_STEP),
      ),
    );
    setNumberDragValue(drag.field, value);
    setNumberInputDragging(drag.field);
    event.preventDefault();
  };

  const finishNumberInputDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = numberInputDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    numberInputDragRef.current = null;
    setNumberInputDragging(null);
    releasePointer(event.currentTarget, event.pointerId);
    if (!drag.moved) return;

    // V163-C11: a drag that changed the number must not leave the focus (and its yellow ring)
    // behind. The click that follows this pointer-up puts the focus back into the field, so the
    // focus is dropped one task later. A plain press without moving keeps the focus, so the
    // number can still be typed.
    window.setTimeout(() => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.closest(".nextStepTimerStepper")) {
        focused.blur();
      }
    }, 0);

  };

  const cancelDrag = useCallback((pointerId: number) => {
    if (numberInputDragRef.current?.pointerId !== pointerId) return;
    numberInputDragRef.current = null;
    setNumberInputDragging(null);
  }, [numberInputDragRef, setNumberInputDragging]);
  useDragInterruption(numberInputDragRef, cancelDrag);
  const cancelNumberInputDrag = (event: PointerEvent<HTMLElement>) => cancelDrag(event.pointerId);

  const chooseBackupFolder = async () => {
    const settingsDraft = settingsDraftNow();
    if (!settingsDraft) return;
    try {
      const selected = await selectBackupFolder();
      if (selected) {
        changeSettingsDraft({ ...settingsDraft, backupFolder: selected });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `フォルダを選べません: ${message}`);
    }
  };

  const addInstructionFolder = async () => {
    const settingsDraft = settingsDraftNow();
    if (!settingsDraft || settingsDraft.instructionFolders.length >= INSTRUCTION_FOLDER_LIMIT) return;
    setInstructionSettingsBusy(true);
    try {
      const selected = await chooseInstructionRoot();
      if (!selected) return;
      if (
        settingsDraft.instructionFolders.some(
          (folder) => instructionPathKey(folder) === instructionPathKey(selected.path),
        )
      ) {
        showToast("warn", "同じ手順書フォルダは重複して登録できません");
        return;
      }
      changeSettingsDraft({
        ...settingsDraft,
        instructionFolders: [...settingsDraft.instructionFolders, selected.path],
      });
    } catch (error) {
      showToast(
        "error",
        `手順書フォルダを追加できません: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setInstructionSettingsBusy(false);
    }
  };

  const removeInstructionFolder = (path: string) => {
    const settingsDraft = settingsDraftNow();
    if (!config || !settingsDraft) return;
    const savedRoot = config.settings.instructionFolders.some(
      (folder) => instructionPathKey(folder) === instructionPathKey(path),
    );
    const projectNames = config.projects
      .filter(
        (project) =>
          project.nextStep?.instructionPath &&
          instructionPathWithin(project.nextStep.instructionPath, path),
      )
      .map((project) => project.name);
    requestConfirmation({
      title: "手順書フォルダの登録を解除しますか？",
      subject: path,
      message:
        projectNames.length > 0
          ? `実フォルダは削除しません。次のプロジェクトとの紐付けを解除します: ${projectNames.join("、")}`
          : "実フォルダや手順書ファイルは削除しません。Life Launcherからの登録だけを解除します。",
      confirmLabel: "登録を解除",
      processingLabel: "解除しています…",
      tone: "warning",
      onConfirm: async () => {
        setInstructionSettingsBusy(true);
        try {
          if (savedRoot) {
            await updateInstructionReferences(path, null, true);
            const response = await loadConfig();
            configSaveBlockedRef.current = response.saveBlocked;
            setConfigSaveBlocked(response.saveBlocked);
            commitServerConfig(response.config);
          }
          changeSettingsDraft((current) =>
            current
              ? {
                  ...current,
                  instructionFolders: current.instructionFolders.filter(
                    (folder) => instructionPathKey(folder) !== instructionPathKey(path),
                  ),
                }
              : current,
          );
          await emit(INSTRUCTION_RELOAD_TREE_EVENT);
          showToast("neutral", "手順書フォルダの登録を解除しました");
          return true;
        } catch (error) {
          throw new Error(
            `登録を解除できません: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        } finally {
          setInstructionSettingsBusy(false);
        }
      },
    });
  };

  const reloadInstructionList = async () => {
    await emit(INSTRUCTION_RELOAD_TREE_EVENT);
    showToast("ok", "手順書一覧を再読み込みしました");
  };

  const requestInstructionWindowPositionReset = () => {
    requestConfirmation({
      title: "手順書ウィンドウ位置をリセットしますか？",
      message: "手順書ウィンドウを標準サイズでメインディスプレイ中央へ戻します。",
      confirmLabel: "リセットする",
      processingLabel: "リセットしています…",
      tone: "warning",
      onConfirm: async () => {
        await resetInstructionWindowPosition();
        showToast("ok", "手順書ウィンドウ位置をリセットしました");
        return true;
      },
    });
  };

  const softwareResetIsTimerBlocked = useCallback(
    () => Boolean(activeTimerRef.current || completionPromptRef.current || earlyStopRef.current),
    [activeTimerRef, completionPromptRef, earlyStopRef],
  );

  const rejectSoftwareResetForTimer = useCallback(() => {
    if (!softwareResetIsTimerBlocked()) return false;
    showToast("warn", SOFTWARE_RESET_TIMER_MESSAGE);
    return true;
  }, [showToast, softwareResetIsTimerBlocked]);

  const freezeFrontendForSoftwareReset = useCallback(() => {
    resetInProgressRef.current = true;
    writeGenerationRef.current += 1;
    timerStartRequestRef.current += 1;
    notesSaveTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    notesSaveTimersRef.current.clear();
    if (completionFollowupTimerRef.current !== null) {
      window.clearTimeout(completionFollowupTimerRef.current);
      completionFollowupTimerRef.current = null;
    }
    setNotesSaveStatus("saved");
    setShortcutRecordingField(null);
    setSettingsDraft(null);
    setManualSessionDraft(null);
    setSessionEditDraft(null);
    setButtonEditDraft(null);
    setProjectEditDraft(null);
    setNextStepEditDraft(null);
    setDropOpening(null);
    setGroupDraft(null);
    setGroupRenameDraft(null);
    setContextMenu(null);
  }, [
    completionFollowupTimerRef,
    notesSaveTimersRef,
    resetInProgressRef,
    setButtonEditDraft,
    setContextMenu,
    setDropOpening,
    setGroupDraft,
    setGroupRenameDraft,
    setManualSessionDraft,
    setNextStepEditDraft,
    setNotesSaveStatus,
    setProjectEditDraft,
    setSessionEditDraft,
    setSettingsDraft,
    setShortcutRecordingField,
    timerStartRequestRef,
    writeGenerationRef,
  ]);

  const executeSoftwareReset = useCallback(async () => {
    if (resetInProgressRef.current) return false;
    if (rejectSoftwareResetForTimer()) return true;

    let localStorageSnapshot: SoftwareResetStorageSnapshot;
    try {
      localStorageSnapshot = captureSoftwareResetStorage();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `ソフトウェアリセットを準備できません: ${message}`);
      return false;
    }
    resetInProgressRef.current = true;
    freezeFrontendForSoftwareReset();
    setSoftwareResetStage("resetting");

    try {
      await prepareSoftwareReset();
      clearSoftwareResetStorage();
      const response = await softwareReset({
        localStorageSnapshot,
        localStorageCleared: true,
      });
      if (!response?.restartRequested) {
        throw new Error("アプリの再起動を開始できませんでした");
      }
      setSoftwareResetStage("restart");
      return true;
    } catch (error) {
      let storageRollbackError: unknown = null;
      try {
        restoreSoftwareResetStorage(localStorageSnapshot);
      } catch (rollbackError) {
        storageRollbackError = rollbackError;
      }
      resetInProgressRef.current = false;
      writeGenerationRef.current += 1;
      setSoftwareResetStage("idle");
      const message = error instanceof Error ? error.message : String(error);
      const rollbackDetail = storageRollbackError
        ? ` localStorageも復元できません: ${
            storageRollbackError instanceof Error
              ? storageRollbackError.message
              : String(storageRollbackError)
          }`
        : "";
      showToast("error", `ソフトウェアリセットに失敗しました: ${message}${rollbackDetail}`);
      return false;
    }
  }, [
    freezeFrontendForSoftwareReset,
    rejectSoftwareResetForTimer,
    resetInProgressRef,
    setSoftwareResetStage,
    showToast,
    writeGenerationRef,
  ]);

  const requestFinalSoftwareResetConfirmation = useCallback(() => {
    confirmFocusReturnRef.current = softwareResetChoiceOpenerRef.current;
    requestConfirmation({
      title: "ソフトウェアリセットを実行しますか？",
      message:
        "Life Launcherのデータと設定を初回起動時の状態へ戻します。\n\nこの操作はアプリ内からは取り消せません。",
      confirmLabel: "ソフトウェアリセット",
      processingLabel: "リセットしています…",
      tone: "danger",
      initialFocus: "cancel",
      closeOnBackdrop: true,
      onConfirm: executeSoftwareReset,
    });
  }, [
    confirmFocusReturnRef,
    executeSoftwareReset,
    requestConfirmation,
    softwareResetChoiceOpenerRef,
  ]);

  const closeSoftwareResetChoice = useCallback(
    (restoreFocus = true) => {
      setSoftwareResetChoiceOpen(false);
      if (restoreFocus) {
        window.requestAnimationFrame(() =>
          softwareResetChoiceOpenerRef.current?.focus({ preventScroll: true }),
        );
      }
    },
    [setSoftwareResetChoiceOpen, softwareResetChoiceOpenerRef],
  );

  const continueSoftwareReset = useCallback(
    async (createBackup: boolean) => {
      if (softwareResetChoiceBusy || rejectSoftwareResetForTimer()) {
        if (!softwareResetChoiceBusy) closeSoftwareResetChoice();
        return;
      }
      setSoftwareResetChoiceBusy(true);
      try {
        if (createBackup) {
          let backupFolder =
            settingsDraftNow()?.backupFolder.trim() ||
            configRef.current?.settings.backupFolder?.trim() ||
            "";
          if (!backupFolder) {
            const selected = await selectBackupFolder();
            if (!selected) {
              showToast("warn", "バックアップ保存先を選択してください");
              return;
            }
            backupFolder = selected;
          }

          const current = configRef.current;
          if (!current) throw new Error("現在の設定を確認できませんでした");
          if ((current.settings.backupFolder ?? "") !== backupFolder) {
            const saved = await persistConfig({
              ...current,
              settings: {
                ...current.settings,
                backupFolder,
              },
            });
            if (saved !== "ok") throw new Error("バックアップ保存先を保存できませんでした");
            changeSettingsDraft((draft) => (draft ? { ...draft, backupFolder } : draft));
          }

          const backup = await createSoftwareResetBackup();
          if (!backup?.path) throw new Error("バックアップ先を確認できませんでした");
        }
        softwareResetChoiceOpenerRef.current?.focus({ preventScroll: true });
        closeSoftwareResetChoice(false);
        requestFinalSoftwareResetConfirmation();
      } catch (error) {
        closeSoftwareResetChoice();
        const message = error instanceof Error ? error.message : String(error);
        showToast("error", `リセット前のバックアップに失敗しました: ${message}`);
      } finally {
        setSoftwareResetChoiceBusy(false);
      }
    },
    [
      changeSettingsDraft,
      configRef,
      closeSoftwareResetChoice,
      persistConfig,
      rejectSoftwareResetForTimer,
      requestFinalSoftwareResetConfirmation,
      setSoftwareResetChoiceBusy,
      settingsDraftNow,
      showToast,
      softwareResetChoiceBusy,
      softwareResetChoiceOpenerRef,
    ],
  );

  const requestSoftwareReset = useCallback(() => {
    if (rejectSoftwareResetForTimer()) return;
    softwareResetChoiceOpenerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSoftwareResetChoiceBusy(false);
    setSoftwareResetChoiceOpen(true);
  }, [
    rejectSoftwareResetForTimer,
    setSoftwareResetChoiceBusy,
    setSoftwareResetChoiceOpen,
    softwareResetChoiceOpenerRef,
  ]);

  /**
   * V165 PR 3.8: 「タスクを初期化」. Keeps the sidebar buttons, the dictionary (groups, pages, order),
   * the settings and the records; empties the Projects (with their next steps and weekly focus),
   * Today (items and the victory condition), the wishlist and the completion marks. A backup of
   * the current data is always made first; without a backup folder the user picks one.
   */
  const rejectTaskResetForTimer = useCallback(() => {
    if (!softwareResetIsTimerBlocked()) return false;
    showToast("warn", TASK_RESET_TIMER_MESSAGE);
    return true;
  }, [showToast, softwareResetIsTimerBlocked]);

  const executeTaskReset = useCallback(async (): Promise<boolean> => {
    if (rejectTaskResetForTimer()) return false;
    let backupFolder =
      settingsDraftNow()?.backupFolder.trim() ||
      configRef.current?.settings.backupFolder?.trim() ||
      "";
    if (!backupFolder) {
      const selected = await selectBackupFolder();
      if (!selected) {
        showToast("warn", "バックアップ保存先を選択してください");
        return false;
      }
      backupFolder = selected;
    }
    const before = configRef.current;
    if (!before) throw new Error("現在の設定を確認できませんでした");
    if ((before.settings.backupFolder ?? "") !== backupFolder) {
      const saved = await persistConfig({
        ...before,
        settings: { ...before.settings, backupFolder },
      });
      if (saved !== "ok") throw new Error("バックアップ保存先を保存できませんでした");
      changeSettingsDraft((draft) => (draft ? { ...draft, backupFolder } : draft));
    }
    const backup = await createSoftwareResetBackup();
    if (!backup?.path) throw new Error("バックアップを作成できませんでした");

    // v2.0.1 R2 (敵対的レビュー M-23): a timer started while the folder was chosen or the backup
    // was made (from the mini window or a shortcut) stops the reset here too, not only at the start.
    if (rejectTaskResetForTimer()) return false;
    const current = configRef.current;
    if (!current) throw new Error("現在の設定を確認できませんでした");
    const saved = await persistConfig(
      {
        ...current,
        projects: [],
        today: {
          ...current.today,
          victory: { text: "", done: false },
          items: [],
          candidateExcludedSourceKeys: [],
          selectionMutationTokens: {},
        },
        inbox: [],
        sourceCompletions: [],
        victoryHistory: [],
      },
      false,
      { errorToastMessage: "タスクを初期化できませんでした" },
    );
    if (saved !== "ok") throw new Error("タスクを初期化できませんでした");
    clearRest();
    TASK_RESET_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
    // V165 PR 3.9: the open settings still held this week's focus of the Projects just removed,
    // so closing them asked 「入力内容を破棄して閉じますか？」 for a change nobody made.
    changeSettingsDraft((draft) => (draft ? { ...draft, weeklyFocusProjectIds: [] } : draft));
    showToast("ok", "タスクを初期化しました。初期化の前のデータはバックアップに保存しました");
    return true;
  }, [
    changeSettingsDraft,
    clearRest,
    configRef,
    persistConfig,
    rejectTaskResetForTimer,
    settingsDraftNow,
    showToast,
  ]);

  const requestTaskReset = useCallback(() => {
    if (rejectTaskResetForTimer()) return;
    requestConfirmation({
      title: "タスクを初期化しますか？",
      message:
        "プロジェクト・次の一手・今日の3件・今日の勝利条件・やりたいことを消します。\n" +
        "サイドバーのボタン・辞書・設定・記録は残ります。\n\n" +
        "初期化の前に、今のデータをバックアップします。",
      confirmLabel: "タスクを初期化",
      processingLabel: "初期化しています…",
      tone: "danger",
      initialFocus: "cancel",
      closeOnBackdrop: true,
      onConfirm: executeTaskReset,
    });
  }, [executeTaskReset, rejectTaskResetForTimer, requestConfirmation]);

  const requestClearBackupFolder = () => {
    const settingsDraft = settingsDraftNow();
    if (!settingsDraft?.backupFolder) return;
    requestConfirmation({
      title: "バックアップ保存先を未設定にしますか？",
      subject: settingsDraft.backupFolder,
      message: "今後のバックアップは作成されません。保存済みのバックアップは削除されません。",
      confirmLabel: "未設定にする",
      cancelLabel: "設定を維持",
      tone: "danger",
      onConfirm: () => {
        changeSettingsDraft((current) => (current ? { ...current, backupFolder: "" } : current));
      },
    });
  };

  const savingSettings = useRef(false);
  const saveSettingsCenter = async () => {
    if (savingSettings.current) return;
    const settingsDraft = settingsDraftNow();
    if (!config || !settingsDraft) return;
    const shortcutError = validateShortcutSettings(settingsDraft, config.settings);
    if (shortcutError) {
      showToast("warn", shortcutError);
      setSettingsSection("shortcuts");
      return;
    }
    // 欄が空(NaN)の時は、延長の分と同じく今の設定の値を使う。
    const defaultParsed = Number.parseInt(settingsDraft.defaultTimerMinutes, 10);
    const defaultTimerMinutes = Number.isFinite(defaultParsed)
      ? normalizeTimerMinutes(defaultParsed)
      : config.settings.defaultTimerMinutes;
    const shortParsed = Number.parseInt(settingsDraft.shortTimerMinutes, 10);
    const shortTimerMinutes = Number.isFinite(shortParsed)
      ? normalizeTimerMinutes(shortParsed)
      : config.settings.shortTimerMinutes;
    const extendParsed = Number.parseInt(settingsDraft.extendTimerMinutes, 10);
    const extendTimerMinutes = normalizeTimerMinutes(
      Number.isFinite(extendParsed) && extendParsed > 0
        ? extendParsed
        : (config.settings.extendTimerMinutes ?? DEFAULT_EXTEND_TIMER_MINUTES),
    );
    const dayStartHour = Math.min(
      23,
      Math.max(0, Math.round(Number.parseInt(settingsDraft.dayStartHour, 10))),
    );
    const keep = Number.parseInt(settingsDraft.backupKeep, 10);
    // Rust 側は 0〜65535。上限を超えた値で保存が断られないようにする。
    const backupKeep = Number.isFinite(keep) && keep > 0 ? Math.min(keep, 65535) : 30;
    const hotkeysChanged =
      (settingsDraft.focusHotkey.trim() || null) !== (config.settings.focusHotkey ?? null) ||
      (settingsDraft.launcherHotkey.trim() || null) !== (config.settings.launcherHotkey ?? null) ||
      (settingsDraft.miniHotkey.trim() || null) !== (config.settings.miniHotkey ?? null) ||
      (settingsDraft.instructionHotkey.trim() || null) !==
        (config.settings.instructionHotkey ?? null);
    const alwaysOnTopChanged = settingsDraft.alwaysOnTop !== config.settings.alwaysOnTop;

    if (autoStartPending.current) {
      showToast("warn", "自動起動を変更中です。完了後にもう一度保存してください");
      return;
    }
    savingSettings.current = true;
    const previousAutoStart = (configRef.current ?? config).settings.autoStart;
    const changesRegistration = settingsDraft.autoStart !== previousAutoStart;
    const autoStartChanged = !testProfile?.testProfile && changesRegistration;
    if (changesRegistration) {
      autoStartPending.current = true;
      setAutoStartBusy(true);
    }

    try {
      // テスト用の起動では、普段のアプリの自動起動の登録を書き換えない。
      if (autoStartChanged) {
        await setAutostart(settingsDraft.autoStart);
      }

      const previousConfig = configRef.current ?? config;
      // v1.8.0 E3 (敵対的レビュー H-17): the settings go onto the config as it is now (a save made
      // while the settings were open, or while the autostart call above waited, is kept).
      const latest = configRef.current ?? config;
      const weeklyFocusIds = new Set(settingsDraft.weeklyFocusProjectIds);
      const saved = await persistConfig(
        {
          ...latest,
          projects: latest.projects.map((project) => {
            if (weeklyFocusIds.has(project.id)) {
              return { ...project, weeklyFocus: true };
            }
            if (project.weeklyFocus === undefined) return project;
            const nextProject = { ...project };
            delete nextProject.weeklyFocus;
            return nextProject;
          }),
          settings: {
            ...latest.settings,
            mainDisplaySize: settingsDraft.mainDisplaySize,
            defaultTimerMinutes,
            shortTimerMinutes,
            extendTimerMinutes,
            dayStartHour: Number.isFinite(dayStartHour)
              ? dayStartHour
              : config.settings.dayStartHour,
            focusHotkey: settingsDraft.focusHotkey.trim() || null,
            launcherHotkey: settingsDraft.launcherHotkey.trim() || null,
            miniHotkey: settingsDraft.miniHotkey.trim() || null,
            instructionHotkey: settingsDraft.instructionHotkey.trim() || null,
            instructionFolders: settingsDraft.instructionFolders,
            alwaysOnTop: settingsDraft.alwaysOnTop,
            autoStart: settingsDraft.autoStart,
            miniMode: settingsDraft.miniMode,
            restartShortFirst: settingsDraft.restartShortFirst,
            backupFolder: settingsDraft.backupFolder.trim() || null,
            backupKeep,
          },
        },
        hotkeysChanged,
      );
      if (saved !== "ok" && autoStartChanged) {
        // 保存できなかった(前の設定へ戻した時を含む)ので、OS の自動起動も前の値へ戻す。
        await setAutostart(previousAutoStart).catch(
          () => undefined,
        );
      }
      if (saved === "apply_failed") {
        // V165 PR 2.7: the write itself succeeded but applying it failed, so the previous settings
        // go back through the same queue. The queue itself refuses once a newer save is queued
        // behind this one ("stale"), so a later save is never overwritten by the old settings.
        // v1.8.0 E3 (H-17): only the settings (and the weekly focus marks the settings set) go
        // back; the rest stays as it is now.
        const now = configRef.current ?? previousConfig;
        const previousFocus = new Map(
          previousConfig.projects.map((project) => [project.id, project.weeklyFocus]),
        );
        const restored = await rollbackSettingsSave({
          ...now,
          settings: previousConfig.settings,
          projects: now.projects.map((project) => {
            if (!previousFocus.has(project.id)) return project;
            const focus = previousFocus.get(project.id);
            if (focus === project.weeklyFocus) return project;
            const nextProject = { ...project };
            if (focus === undefined) delete nextProject.weeklyFocus;
            else nextProject.weeklyFocus = focus;
            return nextProject;
          }),
        });
        if (restored === "stale") return;
        if (restored !== "ok") {
          showToast("error", "以前の設定へ戻せません: 保存に失敗しました");
          return;
        }
        try {
          await reapplyDashboardSettings();
          setShortcutRegistration(await loadShortcutRegistrationStatus().catch(() => null));
          setBanner(null);
          showToast("warn", "設定を反映できなかったため、以前の設定を維持しました");
        } catch (rollbackError) {
          showToast(
            "error",
            `以前の設定へ戻せません: ${
              rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
            }`,
          );
        }
        return;
      }
      if (saved !== "ok") {
        // save_failed: App already put the last committed config back, so nothing is written here.
        return;
      }
      let windowWarning: string | null = null;
      if (alwaysOnTopChanged && !hotkeysChanged) {
        try {
          await getCurrentWindow().setAlwaysOnTop(settingsDraft.alwaysOnTop);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          windowWarning = `保存しましたが、最前面表示を反映できません: ${message}`;
          setBanner(windowWarning);
        }
      }
      await emit(INSTRUCTION_RELOAD_TREE_EVENT);
      setSettingsDraft(null);
      showToast(windowWarning ? "warn" : "ok", windowWarning ?? "設定を保存しました");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `設定を保存できません: ${message}`);
    } finally {
      savingSettings.current = false;
      if (changesRegistration) {
        autoStartPending.current = false;
        setAutoStartBusy(false);
      }
    }
  };

  // v2.0.1 R2 (敵対的レビュー H-11): a restore while a timer runs (or its end is still asked about)
  // left the timer's inner state behind the restored data (the resets then refused for good, and
  // the next start could record the old timer). It is refused like the resets, before the file is
  // chosen and again when the restore is confirmed.
  const rejectBackupRestoreForTimer = () => {
    if (!softwareResetIsTimerBlocked()) return false;
    showToast("warn", BACKUP_RESTORE_TIMER_MESSAGE);
    return true;
  };

  const chooseBackupZipForRestore = async () => {
    if (rejectBackupRestoreForTimer()) return;
    try {
      const selected = await selectBackupZip();
      if (selected) {
        requestConfirmation({
          title: "バックアップから復元しますか？",
          subject: selected,
          message: "現在のデータは復元前に退避され、選択したZIPの内容で上書きされます。",
          confirmLabel: "復元する",
          processingLabel: "復元しています…",
          tone: "warning",
          onConfirm: () => confirmBackupRestore(selected),
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `バックアップZIPを選べません: ${message}`);
    }
  };

  const confirmBackupRestore = async (zipPath: string) => {
    if (restoringRef.current || rejectBackupRestoreForTimer()) return false;
    restoringRef.current = true;
    timerStartRequestRef.current += 1;
    try { return await restoreWhileBlocked(zipPath); } finally { restoringRef.current = false; }
  };

  const restoreWhileBlocked = async (zipPath: string) => {
    let shortcutsSuspended = false;
    let response: Awaited<ReturnType<typeof restoreBackup>>;
    // v1.8.0 E3 (敵対的レビュー H-17): before the restore starts (not after it), the saves still
    // waiting (the notes' 0.5 second save and the queue) are made stale, so none of them can land
    // on top of the restored files while the restore runs.
    writeGenerationRef.current += 1;
    notesSaveTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    notesSaveTimersRef.current.clear();
    try {
      await suspendDashboardShortcuts();
      shortcutsSuspended = true;
      response = await restoreBackup(zipPath);
    } catch (error) {
      if (shortcutsSuspended) {
        await resumeDashboardShortcuts().catch(() => undefined);
      }
      const message = error instanceof Error ? error.message : String(error);
      showToast("error", `復元できません: ${message}`);
      // The waiting saves were dropped: show the files as they are.
      void refreshConfig();
      return false;
    }

    configSaveBlockedRef.current = response.saveBlocked;
    setConfigSaveBlocked(response.saveBlocked);
    iconRefreshGenerationRef.current += 1;
    iconRequestIdsRef.current.clear();
    setButtonIconSources({});
    clearRest();
    commitServerConfig(response.config, response.saveBlocked ? undefined : { backupError: response.backupError });
    setBackupPath(response.backupPath);
    setBanner(response.error ?? null);
    activeTimerRef.current = null;
    completionPromptRef.current = null;
    earlyStopRef.current = null;
    setActiveTimer(null);
    setCompletionPrompt(null);
    // v1.8.0 E3 (H-17): the dictionary window reads the restored config too.
    void notifyDictionaryConfigChanged().catch(() => undefined);

    let settingsWarning: string | null = null;
    try {
      await reapplyDashboardSettings();
      lastSettingsApplyErrorRef.current = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastSettingsApplyErrorRef.current = message;
      settingsWarning = `ショートカットを登録できません: ${message}`;
    }

    let refreshWarning: string | null = null;
    try {
      await refreshSessions();
      await refreshTodayActivity();
      if (activeView === "records") {
        await refreshRecords();
      }
    } catch (error) {
      refreshWarning = `表示を更新できません: ${error instanceof Error ? error.message : String(error)}`;
    }

    setSettingsDraft(null);
    const backupWarning = response.backupError
      ? `復元後の自動バックアップに失敗しました（${response.backupError}）`
      : null;
    const warnings = [settingsWarning, refreshWarning, backupWarning].filter(
      (warning): warning is string => warning !== null,
    );
    if (warnings.length > 0) {
      showToast("warn", `バックアップから復元しましたが、${warnings.join(" / ")}`);
    } else {
      showToast("ok", "バックアップから復元しました");
    }
    return true;
  };

  return {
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
  };
}
