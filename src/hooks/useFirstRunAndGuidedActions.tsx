import type { Dispatch, KeyboardEvent, MutableRefObject, SetStateAction } from "react";
import type { LauncherButton, LauncherProject, TodayItem } from "../types";
import type {
  ButtonEditDraft,
  DoNowCompletionHold,
  DropDialogState,
  SettingsCenterDraft,
} from "../app/dashboardTypes";
import type { SharedDeps } from "./sharedDeps";
import type { useProjectsAndNextSteps } from "./useProjectsAndNextSteps";
import type { useTimerRuntime } from "./useTimerRuntime";
import type { useWishlistAndSources } from "./useWishlistAndSources";
import { buttonGlyph, resolveProjectColorId } from "../projectIdentity";
import { iconForAction, makeAction } from "../app/helpers";
import { canonicalSourceKey } from "../sourceEdit";
import { IMPORT_PROMPT_FIRST } from "../content/importPrompt";
import { TODAY_ITEM_LIMIT } from "../constants";
import { projectTodayCandidate, todayItemFromCandidate } from "../todayCandidates";

export interface FirstRunAndGuidedActionsDeps
  extends Pick<
    SharedDeps,
    | "activeView"
    | "completionPrompt"
    | "configRef"
    | "confirmDialog"
    | "earlyStop"
    | "helpGuideOpen"
    | "mainScrollAreaRef"
    | "manualSessionDraft"
    | "persistConfig"
    | "projectEditDraft"
    | "refreshDoNow"
    | "sessionEditDraft"
    | "setDoNowCompletionHold"
    | "setDoNowExcludedProjectId"
    | "setDoNowPickedProjectId"
    | "showToast"
  > {
  beginInboxEdit: ReturnType<typeof useWishlistAndSources>["beginInboxEdit"];
  buttonEditDraft: ButtonEditDraft | null;
  buttonIconSources: Record<string, string>;
  buttonsById: Map<string, LauncherButton>;
  doNowCompletionHold: DoNowCompletionHold | null;
  dropDraft: DropDialogState | null;
  firstRunIdsRef: MutableRefObject<{ projectId: string; generationId: string } | null>;
  firstRunSaving: boolean;
  groupDraft: string | null;
  groupRenameDraft: { from: string; to: string } | null;
  importDialogOpen: boolean;
  isTimerOnTodayItem: (item: TodayItem, index: number) => boolean;
  openNextStepEditor: ReturnType<typeof useProjectsAndNextSteps>["openNextStepEditor"];
  projectsById: Map<string, LauncherProject>;
  setFirstRunSaving: Dispatch<SetStateAction<boolean>>;
  settingsDraft: SettingsCenterDraft | null;
  softwareResetChoiceOpen: boolean;
  softwareResetStage: "idle" | "resetting" | "restart";
  startDoNowProject: (project: LauncherProject, timerKind: "short" | "normal" | "measure") => void;
  startTimer: ReturnType<typeof useTimerRuntime>["startTimer"];
}

export function useFirstRunAndGuidedActions(deps: FirstRunAndGuidedActionsDeps) {
  const {
    activeView,
    configRef,
    mainScrollAreaRef,
    persistConfig,
    setFirstRunSaving,
    showToast,
    buttonsById,
    firstRunIdsRef,
    firstRunSaving,
    isTimerOnTodayItem,
    projectsById,
    startDoNowProject,
    startTimer,
    openNextStepEditor,
    beginInboxEdit,
    refreshDoNow,
    setDoNowExcludedProjectId,
    doNowCompletionHold,
    setDoNowPickedProjectId,
    setDoNowCompletionHold,
    buttonIconSources,
    settingsDraft,
    helpGuideOpen,
    confirmDialog,
    softwareResetChoiceOpen,
    softwareResetStage,
    earlyStop,
    manualSessionDraft,
    sessionEditDraft,
    buttonEditDraft,
    projectEditDraft,
    dropDraft,
    importDialogOpen,
    groupDraft,
    groupRenameDraft,
    completionPrompt,
  } = deps;

  // v1.6.7 (利用者 2026-12-08): what the guide registers also goes into 今日の3件, in the same save
  // as the Project. The item is the one 「＋ 今日へ」 makes for this Next Step (`project:<id>`, the same
  // generation), so the 5-minute Timer counts for it and finishing the Timer completes it.
  const saveFirstRun = async (projectName: string, stepText: string) => {
    const current = configRef.current;
    const ids = firstRunIdsRef.current;
    if (!current || !ids) return null;
    const now = new Date().toISOString();
    const existing = current.projects.find((project) => project.id === ids.projectId);
    const project: LauncherProject =
      existing ?? {
        id: ids.projectId,
        name: projectName,
        colorId: resolveProjectColorId(ids.projectId, undefined),
        nextStep: {
          text: stepText,
          generationId: ids.generationId,
          buttonIds: [],
          defaultTimerMinutes: current.settings.defaultTimerMinutes,
          shortTimerMinutes: current.settings.shortTimerMinutes,
          updatedAt: now,
        },
      };
    const candidate = projectTodayCandidate(project, current.settings);
    const todayItem = todayItemFromCandidate(candidate);
    const alreadyInToday = current.today.items.some(
      (item: TodayItem) => item.sourceKey === candidate.sourceKey,
    );
    const addToToday =
      todayItem.text.length > 0 &&
      !alreadyInToday &&
      current.today.items.length < TODAY_ITEM_LIMIT;
    const selectionMutationTokens = { ...current.today.selectionMutationTokens };
    if (addToToday) delete selectionMutationTokens[candidate.sourceKey];
    const saved = await persistConfig({
      ...current,
      projects: existing ? current.projects : [...current.projects, project],
      today: addToToday
        ? {
            ...current.today,
            items: [...current.today.items, todayItem],
            selectionMutationTokens,
          }
        : current.today,
      settings: {
        ...current.settings,
        firstRunDoneAt: current.settings.firstRunDoneAt ?? now,
      },
    });
    return saved === "ok" ? project : null;
  };

  const submitFirstRun = async (projectName: string, stepText: string) => {
    if (firstRunSaving) return;
    setFirstRunSaving(true);
    try {
      const project = await saveFirstRun(projectName, stepText);
      if (!project) return;
      try {
        startDoNowProject(project, "short");
      } catch (error) {
        showToast(
          "warn",
          `タイマーを始められませんでした: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } finally {
      setFirstRunSaving(false);
    }
  };

  // v1.6.7 (案A, 利用者 2026-12-08): 「あとで始める」 keeps what was written. With both fields filled it
  // saves the Project, its Next Step and the 今日の3件 item like 「5分で始める」, without starting the
  // Timer. With either field empty it only closes the guide, as before.
  const laterFirstRun = async (projectName = "", stepText = "") => {
    const current = configRef.current;
    if (!current || firstRunSaving) return;
    setFirstRunSaving(true);
    try {
      if (projectName && stepText) {
        await saveFirstRun(projectName, stepText);
        return;
      }
      const now = new Date().toISOString();
      await persistConfig({
        ...current,
        settings: {
          ...current.settings,
          firstRunDoneAt: current.settings.firstRunDoneAt ?? now,
        },
      });
    } finally {
      setFirstRunSaving(false);
    }
  };
  const copyFirstRunPrompt = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard API is not available");
      await navigator.clipboard.writeText(IMPORT_PROMPT_FIRST);
    } catch (error) {
      showToast("warn", "プロンプトをコピーできませんでした");
      throw error;
    }
  };

  // P10-12 (§8.3): keys on the row itself (not on a button inside it).
  const handleRowShortcutKey = (
    event: KeyboardEvent<HTMLElement>,
    handlers: { activate?: () => void; edit?: () => void; remove?: () => void },
  ): boolean => {
    if (event.target !== event.currentTarget) return false;
    if (event.nativeEvent.isComposing || event.key === "Process") return false;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    const action =
      event.key === "Enter"
        ? handlers.activate
        : event.key === "F2"
          ? handlers.edit
          : event.key === "Delete"
            ? handlers.remove
            : undefined;
    if (!action) return false;
    event.preventDefault();
    event.stopPropagation();
    action();
    return true;
  };
  const startProjectShort = (project: LauncherProject) => {
    if (!project.nextStep?.text.trim()) return;
    startDoNowProject(project, "short");
  };
  // P10-14 (§4.3): the card's 5分 button and the row's Enter share this one path.
  const startTodayItemShort = (
    item: TodayItem,
    index: number,
    timerSourceId: string,
    minutes: number,
  ) => {
    if (item.done || !item.text.trim()) return;
    if (isTimerOnTodayItem(item, index)) return;
    const project = item.projectId ? projectsById.get(item.projectId) : undefined;
    void startTimer(
      timerSourceId,
      item.projectId && project ? project.name : item.text,
      item.projectId && project ? item.projectId : null,
      (item.buttonIds ?? []).flatMap((buttonId) => buttonsById.get(buttonId)?.actions ?? []),
      minutes,
      item.text,
      item.instructionPath,
      item.instructionOpenOnStart,
      "countdown",
      undefined,
      item.sourceKey?.startsWith("project:") && item.expandTimerOnStart === true,
    );
  };
  const editTodayRowItem = (index: number) => {
    const current = configRef.current;
    const item = current?.today.items[index];
    if (!current || !item?.sourceKey) return;
    const key = canonicalSourceKey(current, item.sourceKey);
    if (!key) return;
    const project = current.projects.find((p) => `project:${p.id}` === key);
    if (project) openNextStepEditor(project, { origin: "today" });
    else {
      const inboxIndex = current.inbox.findIndex((i) => `wishlist:${i.id}` === key);
      if (inboxIndex >= 0) beginInboxEdit(inboxIndex, "today");
    }
  };
  const acknowledgeDoNowCompletion = async () => {
    if (!(await refreshDoNow())) return;
    setDoNowExcludedProjectId(doNowCompletionHold?.projectId ?? null);
    setDoNowPickedProjectId(null);
    setDoNowCompletionHold(null);
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(".doNowStartPrimary, .doNowEmptyContent button")
        ?.focus({ preventScroll: true });
    });
  };
  const renderButtonIcon = (button: LauncherButton, className: string) => {
    const source = buttonIconSources[button.id];
    if (source) {
      return (
        <img alt="" className={`${className} buttonIconImage`} draggable={false} src={source} />
      );
    }

    return (
      <span className={className}>
        {button.icon ?? iconForAction(button.actions[0] ?? makeAction("open_file"))}
      </span>
    );
  };

  // P10-14e (6): a sidebar row without a picture shows the first letter of its
  // name in a small square. The colour comes from the button id, so it is stable.
  const renderSidebarButtonIcon = (button: LauncherButton) => {
    const source = buttonIconSources[button.id];
    if (source) {
      return (
        <span className="quickButtonIcon">
          <img alt="" draggable={false} src={source} />
        </span>
      );
    }
    return (
      <span
        className="uiLetterIcon"
        data-project-color={resolveProjectColorId(button.id)}
      >
        {buttonGlyph(button)}
      </span>
    );
  };
  const skipLinkBlocked = Boolean(
    settingsDraft ||
    helpGuideOpen ||
    confirmDialog ||
    softwareResetChoiceOpen ||
    softwareResetStage !== "idle" ||
    earlyStop ||
    manualSessionDraft ||
    sessionEditDraft ||
    buttonEditDraft ||
    projectEditDraft ||
    dropDraft ||
    importDialogOpen ||
    groupDraft !== null ||
    groupRenameDraft ||
    completionPrompt,
  );

  const focusSkipTarget = () => {
    const scrollArea = mainScrollAreaRef.current as HTMLElement | null;
    if (!scrollArea) return;
    const target =
      activeView === "records"
        ? scrollArea.querySelector<HTMLElement>("[data-skip-target='records']")
        : (scrollArea.querySelector<HTMLElement>(".doNowStartPrimary:not(:disabled)") ??
          scrollArea.querySelector<HTMLElement>(
            "[data-skip-target='main'] button:not(:disabled)",
          ) ??
          scrollArea.querySelector<HTMLElement>("[data-skip-target='main']"));
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start", inline: "nearest" });
  };

  return {
    submitFirstRun,
    laterFirstRun,
    copyFirstRunPrompt,
    handleRowShortcutKey,
    startProjectShort,
    startTodayItemShort,
    editTodayRowItem,
    acknowledgeDoNowCompletion,
    renderButtonIcon,
    renderSidebarButtonIcon,
    skipLinkBlocked,
    focusSkipTarget,
  };
}
