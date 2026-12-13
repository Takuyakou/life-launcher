import { useRef, useState, type KeyboardEvent } from "react";
import { applyExample, type FirstRunDraft, type FirstRunExample } from "../firstRun";
import type { LauncherButton, LauncherProject, TodayItem } from "../types";
import type { DoNowCompletionHold } from "../app/dashboardTypes";
import type { SharedDeps } from "./sharedDeps";
import type { useProjectsAndNextSteps } from "./useProjectsAndNextSteps";
import type { useTimerRuntime } from "./useTimerRuntime";
import type { useWishlistAndSources } from "./useWishlistAndSources";
import { buttonGlyph, resolveProjectColorId } from "../projectIdentity";
import { createStableId, iconForAction, makeAction } from "../app/helpers";
import { canonicalSourceKey } from "../sourceEdit";
import { IMPORT_PROMPT_FIRST } from "../content/importPrompt";
import { TODAY_ITEM_LIMIT } from "../constants";
import { projectTodayCandidate, todayItemFromCandidate } from "../todayCandidates";

export interface FirstRunAndGuidedActionsDeps extends Pick<
  SharedDeps,
  | "activeView"
  | "configRef"
  | "mainScrollAreaRef"
  | "persistConfig"
  | "refreshDoNow"
  | "setDoNowCompletionHold"
  | "setDoNowExcludedProjectId"
  | "setDoNowPickedProjectId"
  | "showToast"
> {
  noEntries: boolean;
  beginInboxEdit: ReturnType<typeof useWishlistAndSources>["beginInboxEdit"];
  buttonIconSources: Record<string, string>;
  buttonsById: Map<string, LauncherButton>;
  doNowCompletionHold: DoNowCompletionHold | null;
  isTimerOnTodayItem: (item: TodayItem, index: number) => boolean;
  openNextStepEditor: ReturnType<typeof useProjectsAndNextSteps>["openNextStepEditor"];
  projectsById: Map<string, LauncherProject>;
  startDoNowProject: (project: LauncherProject, timerKind: "short" | "normal" | "measure") => void;
  startTimer: ReturnType<typeof useTimerRuntime>["startTimer"];
}

const emptyDraft: FirstRunDraft = { projectName: "", stepText: "" };

export function useFirstRunAndGuidedActions(deps: FirstRunAndGuidedActionsDeps) {
  const {
    activeView,
    configRef,
    mainScrollAreaRef,
    persistConfig,
    showToast,
    buttonsById,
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
  } = deps;

  const firstRunIdsRef = useRef<{ projectId: string; generationId: string } | null>(null);
  const [firstRunSaving, setFirstRunSaving] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [firstRunDraft, setFirstRunDraft] = useState(emptyDraft);
  // Importing or adding a project elsewhere ends this guide session, even if
  // the user later deletes the last item. Keep drafts during a failed save.
  if (!deps.noEntries && !firstRunSaving && (reopened || firstRunDraft !== emptyDraft)) {
    setReopened(false);
    setFirstRunDraft(emptyDraft);
  }
  const reopenFirstRun = (example?: FirstRunExample) => {
    if (example) setFirstRunDraft((draft) => applyExample(draft, example));
    setReopened(true);
  };

  // v1.6.7 (利用者 2026-12-08): what the guide registers also goes into 今日の3件, in the same save
  // as the Project. The item is the one 「＋ 今日へ」 makes for this Next Step (`project:<id>`, the same
  // generation), so the 5-minute Timer counts for it and finishing the Timer completes it.
  const saveFirstRun = async ({ projectName, stepText, example }: FirstRunDraft) => {
    const current = configRef.current;
    if (!current) return null;
    const ids = (firstRunIdsRef.current ??= {
      projectId: createStableId(),
      generationId: createStableId(),
    });
    const now = new Date().toISOString();
    const existing = current.projects.find((project) => project.id === ids.projectId);
    const project: LauncherProject = existing ?? {
      id: ids.projectId,
      name: projectName,
      colorId: resolveProjectColorId(ids.projectId, example?.colorId),
      iconId: example?.iconId,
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
      todayItem.text.length > 0 && !alreadyInToday && current.today.items.length < TODAY_ITEM_LIMIT;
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

  const submitFirstRun = async (draft: FirstRunDraft, start: boolean) => {
    const current = configRef.current;
    if (!current || firstRunSaving) return;
    setFirstRunSaving(true);
    try {
      if (!draft.projectName || !draft.stepText) {
        if (start) return;
        // An incomplete draft stays in memory. Skipping again needs no second write.
        if (!current.settings.firstRunDoneAt) {
          const result = await persistConfig({
            ...current,
            settings: { ...current.settings, firstRunDoneAt: new Date().toISOString() },
          });
          if (result !== "ok") return;
        }
        setFirstRunDraft(draft);
        setReopened(false);
        return;
      }
      const project = await saveFirstRun(draft);
      if (!project) return;
      firstRunIdsRef.current = null;
      setFirstRunDraft(emptyDraft);
      setReopened(false);
      if (!start) return;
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
  const focusSkipTarget = () => {
    const scrollArea = mainScrollAreaRef.current?.closest<HTMLElement>(".dashboardViewport") ??
      mainScrollAreaRef.current;
    if (!scrollArea) return;
    const target =
      activeView === "records"
        ? scrollArea.querySelector<HTMLElement>("[data-skip-target='records']")
        : (scrollArea.querySelector<HTMLElement>(".doNowStartPrimary:not(:disabled), .doNowBand .timerControls button:not(:disabled)") ??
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
    firstRunSaving,
    firstRunDraft,
    setFirstRunDraft,
    reopened,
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
  };
}
