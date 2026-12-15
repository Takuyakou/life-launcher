import { Landscape } from "./Scenery";
import { useEffect, useRef, type ReactNode } from "react";
import type { Dispatch, KeyboardEvent, SetStateAction } from "react";
import { motion } from "motion/react";
import type {
  ActiveTimer,
  ContextMenuTarget,
  DoNowCompletionHold,
  ToastTone,
} from "../app/dashboardTypes";
import type { InstructionWindowOpenOptions } from "../instructionWindow";
import { springSnappy } from "../motion";
import { resolveProjectColorId } from "../projectIdentity";
import type { DoNowCandidate, LauncherButton, LauncherProject } from "../types";
import type { NextStepEditorOptions } from "./CompletionNextStepDialog";
import { ProjectIdentity } from "./ProjectIdentity";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";
import { probeRender } from "../app/renderProbe";

// V164-A2: the 「今やる一手」 band, moved out of App.tsx (same DOM, text and handlers).

export type DoNowBandProps = {
  emptyHome: ReactNode;
  onResumeToday?: () => void;
  timer: ReactNode;
  tools: ReactNode;
  minutes: ReactNode;
  direction: number;
  activeProject?: LauncherProject;
  actions: {
    acknowledgeDoNowCompletion: () => Promise<void>;
    handleRowShortcutKey: (
      event: KeyboardEvent<HTMLElement>,
      handlers: { edit: () => void },
    ) => boolean;
    openContextMenu: (
      target: ContextMenuTarget,
      x: number,
      y: number,
      opener?: HTMLElement | null,
    ) => void;
    openContextMenuFromKeyboard: (
      event: KeyboardEvent<HTMLElement>,
      target: ContextMenuTarget,
    ) => void;
    openInstructionWindow: (options: InstructionWindowOpenOptions) => Promise<unknown>;
    openImportDialog: (text: string, error?: string | null, opener?: HTMLElement | null) => void;
    openNextStepEditor: (project: LauncherProject, options?: NextStepEditorOptions) => void;
    openProjectAddDialog: () => void;
    setDoNowExcludedProjectId: Dispatch<SetStateAction<string | null>>;
    setDoNowPickedProjectId: Dispatch<SetStateAction<string | null>>;
    showNextDoNowCandidate: (direction?: number) => void;
    showToast: (tone: ToastTone, message: string) => void;
    startDoNowProject: (
      project: LauncherProject,
      timerKind: "short" | "normal" | "measure",
    ) => void;
  };
  data: {
    activeTimer: ActiveTimer | null;
    buttonsById: Map<string, LauncherButton>;
    doNowBookPage: number | null;
    candidatesPending: boolean;
    doNowCandidates: Array<{ candidate: DoNowCandidate; project: LauncherProject }>;
    doNowCompletionHold: DoNowCompletionHold | null;
    doNowCompletionSaving: boolean;
    doNowCopyKey: string | null;
    doNowCopyShouldAnimate: boolean;
    doNowInstructionPath: string;
    doNowOnlyExcluded: boolean;
    doNowReason: string;
    doNowSelection: { candidate: DoNowCandidate; project: LauncherProject } | undefined;
    doNowShortTimerMinutes: number;
    missingButtonIds: Set<string>;
    missingInstructionProjectIds: Set<string>;
    nextStepSetupProject: LauncherProject | undefined;
  };
};

export function DoNowBand({ emptyHome, onResumeToday, actions, data, timer, tools, minutes, direction, activeProject }: DoNowBandProps) {
  probeRender("DoNowBand");
  const {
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
  } = actions;
  const {
    activeTimer,
    buttonsById,
    doNowBookPage,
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
  } = data;
  const menuTarget = (project: LauncherProject): ContextMenuTarget => ({
    kind: "doNow",
    project,
    hasAlternate: doNowCandidates.length > 1,
  });
  const alternate = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  const cycle = useRef(showNextDoNowCandidate);
  cycle.current = showNextDoNowCandidate;
  const mounted = Boolean(doNowSelection && doNowCandidates.length > 1 && !activeTimer && !doNowCompletionHold && !onResumeToday);
  useEffect(() => {
    const button = alternate.current;
    if (!button) return;
    let last = -Infinity;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      if (event.timeStamp - last < 160) return;
      last = event.timeStamp;
      cycle.current(event.deltaY > 0 ? 1 : -1);
    };
    button.addEventListener("wheel", wheel, { passive: false });
    return () => button.removeEventListener("wheel", wheel);
  }, [mounted]);
  const startedHere = useRef(false);
  useEffect(() => {
    if (activeTimer && startedHere.current) {
      startedHere.current = false;
      if (!document.querySelector(".expandedTimer")) {
        card.current?.querySelector<HTMLButtonElement>(".timerControls button")?.focus({ preventScroll: true });
      }
    }
  }, [activeTimer]);
  return (
<section
  ref={card}
  onClickCapture={(event) => {
    startedHere.current = !!(event.target as Element).closest(".doNowStartPrimary,.doNowStartSecondary,.doNowMeasureButton");
  }}
  className="doNowBand"
  aria-labelledby="do-now-title"
  data-skip-target="main"
  tabIndex={-1}
>
  {!activeTimer && !onResumeToday && tools}
  {activeTimer ? (
    <div className="doNowContent doNowContent--running"
      data-project-color={activeProject && resolveProjectColorId(activeProject.id, activeProject.colorId)}>
      <Landscape />
      <h2 id="do-now-title">今やる一手</h2>
      {timer}
    </div>
  ) : onResumeToday ? (
    <div className="doNowContent todayRest">
      <Landscape />
      <div role="status">
        <div className="dayAward"><UiIcon name="check" size={18} /> 今日の3件を終えました</div>
        <h2 id="do-now-title">おつかれさまでした。</h2>
        <p>今日はここまでで大丈夫です。</p>
      </div>
      <button className="secondaryButton" type="button" onClick={onResumeToday}>もう少しやる</button>
    </div>
  ) : doNowCompletionHold ? (
    <div
      className="doNowContent doNowContent--hold"
      data-project-color={resolveProjectColorId(
        doNowCompletionHold.projectId,
        doNowCompletionHold.colorId,
      )}
    >
      <Landscape />
      <div className="doNowCopy">
        <div className="doNowKicker">
          <h2 id="do-now-title">今やる一手</h2>
          <span className="uiPill doNowProjectChip">
            <ProjectIdentity
              colorId={doNowCompletionHold.colorId}
              iconId={doNowCompletionHold.iconId}
              compact
              name={doNowCompletionHold.projectName}
              projectId={doNowCompletionHold.projectId}
            />
          </span>
        </div>
        <strong className="doNowHoldTitle" role="status">✓ 一手進みました</strong>
        <span className="doNowHoldTask">{doNowCompletionHold.taskText}</span>
        {doNowCompletionHold.minutes > 0 && (
          <span className="doNowHoldMinutes">実行 {doNowCompletionHold.minutes}分</span>
        )}
      </div>
                            <div className="doNowFooter">
        <button
          className="mainActionButton mainActionButton--neutral doNowHoldButton"
          disabled={doNowCompletionSaving}
          onClick={() => void acknowledgeDoNowCompletion()}
          type="button"
        >
          次の一手を見る
          <UiIcon name="chevronRight" size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  ) : data.candidatesPending ? (
    <div className="doNowContent" aria-busy="true">
      <Landscape />
      <div className="doNowCopy">
        <div className="doNowKicker"><h2 id="do-now-title">今やる一手</h2></div>
      </div>
    </div>
  ) : doNowSelection ? (
    <div
      className="doNowContent doNowContent--active"
      data-project-color={resolveProjectColorId(
        doNowSelection.project.id,
        doNowSelection.project.colorId,
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openContextMenu(
          menuTarget(doNowSelection.project),
          event.clientX,
          event.clientY,
          event.currentTarget,
        );
      }}
      onKeyDown={(event) => {
        const project = doNowSelection.project;
        if (handleRowShortcutKey(event, { edit: () => openNextStepEditor(project) })) return;
        openContextMenuFromKeyboard(event, menuTarget(project));
      }}
      aria-keyshortcuts="F2"
      tabIndex={0}
    >
      <Landscape />
      <motion.div
        animate={{ opacity: 1, x: 0 }}
        className="doNowCopy"
        initial={doNowCopyShouldAnimate ? { opacity: 0, x: 12 * direction } : false}
        key={doNowCopyKey ?? undefined}
        transition={springSnappy}
      >
        <div className="doNowKicker">
          <span aria-hidden="true" className="doNowStatusDot" />
          <h2 id="do-now-title">今やる一手</h2>
          <span className="uiPill doNowProjectChip">
            <ProjectIdentity
              colorId={doNowSelection.project.colorId}
              iconId={doNowSelection.project.iconId}
              compact
              name={doNowSelection.project.name}
              projectId={doNowSelection.project.id}
            />
          </span>
          <span className="doNowReason">{doNowReason}</span>
        </div>
        <strong {...tip(doNowSelection.project.nextStep?.text, { overflow: true })}>
          {doNowSelection.project.nextStep?.text}
        </strong>
        {(() => {
          const resumeNote = doNowSelection.project.nextStep?.resumeNote?.trim();
          return resumeNote ? (
            <p className="doNowResume">
              <span className="doNowResumeLabel">次はここから</span>
              <span className="doNowResumeText" {...tip(resumeNote, { overflow: true })}>
                {resumeNote}
              </span>
            </p>
          ) : null;
        })()}
        {(() => {
          const openButtons = (doNowSelection.project.nextStep?.buttonIds ?? [])
            .map((id) => buttonsById.get(id))
            .filter((button): button is LauncherButton => Boolean(button));
          const trigger = doNowSelection.project.nextStep?.trigger?.trim();
          const instructionName = doNowInstructionPath
            ?.split(/[\\/]/)
            .filter(Boolean)
            .pop();
          const instructionMissing = missingInstructionProjectIds.has(
            doNowSelection.project.id,
          );
          if (!openButtons.length && !doNowInstructionPath && !trigger) return null;
          return (
            <div className="doNowMeta">
              {trigger ? (
                <span className="doNowMetaItem doNowTrigger" {...tip(trigger, { overflow: true })}>
                  <UiIcon name="clock" size={16} />
                  {trigger}
                </span>
              ) : null}
              {trigger && (openButtons.length || doNowInstructionPath) ? (
                <span aria-hidden="true" className="doNowDivider" />
              ) : null}
              {openButtons.length || doNowInstructionPath ? (
                <span className="doNowMetaLabel">始めると一緒に開く</span>
              ) : null}
              {openButtons.map((button) => {
                const missing = missingButtonIds.has(button.id);
                return (
                  <span
                    className={
                      missing
                        ? "doNowOpenChip doNowOpenChip--missing"
                        : "doNowOpenChip"
                    }
                    key={button.id}
                    {...tip(missing
                        ? "見つかりません。次の一手の編集で選び直してください"
                        : undefined)}
                  >
                    <UiIcon name={missing ? "alert" : "external"} size={12} />
                    {button.label}
                    {missing && (
                      <span className="doNowMissingText">見つかりません</span>
                    )}
                  </span>
                );
              })}
              {doNowInstructionPath ? (
                <button
                  className={
                    instructionMissing
                      ? "doNowOpenChip doNowOpenChip--button doNowOpenChip--missing"
                      : "doNowOpenChip doNowOpenChip--button"
                  }
                  onClick={() => {
                    void openInstructionWindow({
                      path: doNowInstructionPath,
                      focus: true,
                    }).catch((error) => {
                      showToast(
                        "error",
                        `手順書を開けません: ${error instanceof Error ? error.message : String(error)}`,
                      );
                    });
                  }}
                  aria-label={
                    doNowBookPage !== null && !instructionMissing
                      ? `${instructionName || "手順書"}、${doNowBookPage}ページから`
                      : undefined
                  }
                  {...tip(instructionMissing
                      ? "見つかりません。次の一手の編集で選び直してください"
                      : undefined)}
                  type="button"
                >
                  <UiIcon name={instructionMissing ? "alert" : "book"} size={12} />
                  {instructionName || "手順書"}
                  {doNowBookPage !== null && !instructionMissing ? (
                    <span className="doNowOpenChipPage">p.{doNowBookPage}</span>
                  ) : null}
                  {instructionMissing && (
                    <span className="doNowMissingText">見つかりません</span>
                  )}
                </button>
              ) : null}
            </div>
          );
        })()}
      </motion.div>
      <div className="doNowFooter">
        <div className="doNowActions">
          <>
              <button
                aria-label={`短時間タイマー${doNowShortTimerMinutes}分で始める`}
                className="doNowStartPrimary"
                onClick={() => startDoNowProject(doNowSelection.project, "short")}
                type="button"
              >
                <span className="timerStartDuration">
                  <UiIcon name="play" size={16} /> {doNowShortTimerMinutes}分で始める
                </span>
              </button>
              {minutes}
              <button
                aria-label="時間を決めずに計測"
                className="doNowMeasureButton"
                onClick={() => startDoNowProject(doNowSelection.project, "measure")}
                {...tip("時間を決めずに計測")}
                type="button"
              >
                <UiIcon name="clock" size={16} />
                <span>計測</span>
              </button>
          </>
        </div>
        {doNowCandidates.length > 1 && <div className="doNowSecondaryActions">
          <button
              ref={alternate}
              className="uiSmallButton doNowAlternateButton"
              onClick={() => showNextDoNowCandidate()}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                showNextDoNowCandidate(-1);
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                showNextDoNowCandidate(event.key === "ArrowLeft" ? -1 : 1);
              }}
              {...tip("クリックで次へ、右クリックで前へ。ホイール・左右キーでも切り替え") }
              type="button"
            >
              <UiIcon name="refresh" size={16} />
              他の一手
            </button>
        </div>}
      </div>
    </div>
  ) : emptyHome || (
      <div className="doNowEmpty">
        <Landscape />
        <div className="doNowEmptyContent">
          <h2 id="do-now-title"><UiIcon name="flag" size={16} />今やる一手</h2>
          <strong>
            {doNowOnlyExcluded
              ? "ほかの候補はありません"
              : nextStepSetupProject
              ? `「${nextStepSetupProject.name}」の一手を決める`
              : "何から始めますか？"}
          </strong>
          <span>
            {doNowOnlyExcluded
              ? "さっき取り組んだ一手を、もう一度表示できます。"
              : nextStepSetupProject
              ? "今すぐ取りかかれることをひとつ。"
              : "やりたいことは「今日の3件」からも選べます。"}
          </span>
          <div className="doNowEmptyActions">
            <button
              className={doNowOnlyExcluded
                ? "mainActionButton mainActionButton--neutral"
                : "mainActionButton mainActionButton--gold"}
              onClick={() => {
                if (doNowOnlyExcluded) {
                  setDoNowExcludedProjectId(null);
                  setDoNowPickedProjectId(null);
                } else if (nextStepSetupProject) {
                  openNextStepEditor(nextStepSetupProject);
                } else {
                  openProjectAddDialog();
                }
              }}
              type="button"
            >
              <UiIcon name={doNowOnlyExcluded ? "refresh" : "add"} size={16} />
              {doNowOnlyExcluded
                ? "候補をもう一度見る"
                : nextStepSetupProject ? "次の一手を設定" : "プロジェクトを追加"}
            </button>
            {!doNowOnlyExcluded && (
              <button
                className="mainActionButton mainActionButton--neutral"
                onClick={(event) => openImportDialog("", null, event.currentTarget)}
                {...tip("ChatGPTやClaudeに作ってもらった内容を、まとめて足します")}
                type="button"
              >
                <UiIcon name="download" size={16} />
                まとめて取り込む
              </button>
            )}
          </div>
        </div>
      </div>
  )}
</section>
  );
}
