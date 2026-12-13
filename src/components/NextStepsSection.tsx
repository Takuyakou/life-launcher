import type {
  KeyboardEvent,
  MutableRefObject,
  PointerEvent,
} from "react";
import { TODAY_ITEM_LIMIT } from "../constants";
import type {
  ContextMenuTarget,
  InboxDragPreview,
  ProjectDragPreview,
} from "../app/dashboardTypes";
import { resolveProjectColorId } from "../projectIdentity";
import { SOURCE_LOCK_REASON, sourceLockedByUnfinishedToday } from "../sourceEdit";
import type { TodayCandidate } from "../todayCandidates";
import type { AppConfig, LauncherProject } from "../types";
import type { NextStepEditorOptions } from "./CompletionNextStepDialog";
import { ProjectIdentity } from "./ProjectIdentity";
import { SectionCollapse } from "./SectionCollapse";
import { UiIcon } from "./UiIcon";
import { probeRender } from "../app/renderProbe";
import { tip } from "../tooltip/tooltip";

// V164-A3: the 「次の一手」 band, moved out of App.tsx (same DOM, text and handlers).

export type NextStepsSectionProps = {
  emptyHome: React.ReactNode;
  actions: {
    addCandidateToToday: (candidate: TodayCandidate, insertionIndex?: number) => Promise<boolean>;
    cancelProjectPointerDrag: () => void;
    clearProjectNextStep: (project: LauncherProject) => void;
    finishProjectPointerDrag: (event: PointerEvent<HTMLElement>) => void;
    handleRowShortcutKey: (
      event: KeyboardEvent<HTMLElement>,
      handlers: { activate?: () => void; edit?: () => void; remove?: () => void },
    ) => boolean;
    markNextStepReviewed: (projectId: string) => Promise<unknown>;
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
    openNextStepEditor: (project: LauncherProject, options?: NextStepEditorOptions) => void;
    openProjectAddDialog: () => void;
    openAppearance: (project: LauncherProject) => void;
    sourceEditBlockReason: (key: string, allowTodaySourceSync?: boolean) => string | null;
    sourceEditBlocked: (key: string, allowTodaySourceSync?: boolean) => boolean;
    startProjectPointerDrag: (event: PointerEvent<HTMLElement>, projectId: string) => void;
    startProjectShort: (project: LauncherProject) => void;
    todayCandidateSelected: (candidate: TodayCandidate) => boolean;
    updateProjectPointerDrag: (event: PointerEvent<HTMLElement>) => void;
  };
  config: AppConfig;
  drag: {
    inboxPointerDrag: InboxDragPreview | null;
    projectPointerDrag: ProjectDragPreview | null;
  };
  dragActive: boolean;
  nextStepReviewBusy: string | null;
  projectListAnchorRef: MutableRefObject<{ id: string; index: number } | null>;
  projectsOpen: boolean;
  rawTodayBuilderCandidates: TodayCandidate[];
  staleNextStepMap: Map<string, number>;
  visibleProjects: LauncherProject[];
};

export function NextStepsSection({
  emptyHome,
  actions,
  config,
  drag,
  dragActive,
  nextStepReviewBusy,
  projectListAnchorRef,
  projectsOpen,
  rawTodayBuilderCandidates,
  staleNextStepMap,
  visibleProjects,
}: NextStepsSectionProps) {
  probeRender("NextStepsSection");
  const {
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
    openAppearance,
    sourceEditBlockReason,
    sourceEditBlocked,
    startProjectPointerDrag,
    startProjectShort,
    todayCandidateSelected,
    updateProjectPointerDrag,
  } = actions;
  const { inboxPointerDrag, projectPointerDrag } = drag;
  void SOURCE_LOCK_REASON;
  void sourceLockedByUnfinishedToday;
  return (
<section
  className="projectsBand"
  onContextMenu={(event) => {
    event.preventDefault();
    openContextMenu(
      { kind: "projects" },
      event.clientX,
      event.clientY,
      event.currentTarget,
    );
  }}
  tabIndex={-1}
>
  <SectionCollapse open={projectsOpen} dragActive={dragActive}>
    <div
      className={
        config.projects.length === 0
          ? "nextStepBody nextStepBody--empty"
          : "nextStepBody"
      }
    >
      {emptyHome || (config.projects.length === 0 && (
        <div className="sectionEmptyState">
          <div className="sectionEmptyStateContent">
            <strong>プロジェクトを設定しましょう</strong>
            <span>取り組みたいことをまとめると、次の一手を決められます</span>
            <button
              className="mainActionButton mainActionButton--gold"
              onClick={openProjectAddDialog}
              type="button"
            >
              <UiIcon name="add" size={16} />
              プロジェクトを設定
            </button>
          </div>
        </div>
      ))}
      {!visibleProjects.length && config.projects.length > 0 && <p>今日の3件を隠しています</p>}
      <div className="projectGrid">
        {visibleProjects.map((project, position) => {
          const projectSourceKey = `project:${project.id}`;
          const placeholderActionable =
            !project.nextStep?.text.trim() && !sourceEditBlocked(projectSourceKey);
          const sourceLocked = Boolean(
            project.nextStep &&
            sourceLockedByUnfinishedToday(config, projectSourceKey),
          );
          const todayCandidate = rawTodayBuilderCandidates.find(
            (candidate) => candidate.sourceKey === projectSourceKey,
          );
          const alreadySelected = Boolean(
            todayCandidate && todayCandidateSelected(todayCandidate),
          );
          return (
            <article
              className={[
                "nextStepRow sourceListRow",
                "nextStepCard",
                projectPointerDrag?.id === project.id
                  ? "nextStepRow--dragging"
                  : "",
                inboxPointerDrag?.nextStepTargetProjectId === project.id
                  ? "nextStepCard--dropTarget"
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
              data-project-color={resolveProjectColorId(
                project.id,
                project.colorId,
              )}
              aria-posinset={position + 1}
              data-project-id={project.id}
              key={project.id}
              onContextMenu={(event) => {
                event.preventDefault();
                openContextMenu(
                  { kind: "nextStep", project },
                  event.clientX,
                  event.clientY,
                  event.currentTarget,
                );
              }}
              onFocus={() => {
                const index = visibleProjects.findIndex(
                  (item) => item.id === project.id,
                );
                projectListAnchorRef.current = { id: project.id, index };
              }}
              onBlur={(event) => {
                if (!(event.relatedTarget instanceof Node) ||
                    !event.currentTarget.contains(event.relatedTarget)) {
                  projectListAnchorRef.current = null;
                }
              }}
              onKeyDown={(event) => {
                if (
                  handleRowShortcutKey(event, {
                    activate: () => startProjectShort(project),
                    edit: () => openNextStepEditor(project),
                    remove: () => clearProjectNextStep(project),
                  })
                )
                  return;
                openContextMenuFromKeyboard(event, { kind: "nextStep", project });
              }}
              onPointerCancel={cancelProjectPointerDrag}
              onLostPointerCapture={cancelProjectPointerDrag}
              onPointerDown={(event) => startProjectPointerDrag(event, project.id)}
              onPointerMove={updateProjectPointerDrag}
              onPointerUp={finishProjectPointerDrag}
              tabIndex={0}
            >
              {/* P10-14 (§4.4): one horizontal row: Project / action text / actions. */}
              <div
                className="nextStepProjectRegion"
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openContextMenu(
                    { kind: "nextStep", project },
                    event.clientX,
                    event.clientY,
                    event.currentTarget,
                  );
                }}
                onKeyDown={(event) =>
                  openContextMenuFromKeyboard(event, { kind: "nextStep", project })
                }
                tabIndex={0}
              >
                <h3>
                  <ProjectIdentity
                    onEditAppearance={() => openAppearance(project)}
                    compact
                    colorId={project.colorId}
                    iconId={project.iconId}
                    name={project.name}
                    projectId={project.id}
                  />
                </h3>
              </div>
              <div
                className="nextStepActionRegion"
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openContextMenu(
                    { kind: "nextStep", project },
                    event.clientX,
                    event.clientY,
                    event.currentTarget,
                  );
                }}
                onKeyDown={(event) =>
                  openContextMenuFromKeyboard(event, { kind: "nextStep", project })
                }
                tabIndex={0}
              >
                <div className="nextStepTextRegion">
                  <p
                    className={
                      project.nextStep?.text.trim()
                        ? ""
                        : placeholderActionable
                          ? "projectNextStepPlaceholder projectNextStepPlaceholder--action"
                          : "projectNextStepPlaceholder"
                    }
                    onClick={
                      placeholderActionable
                        ? (event) => {
                            event.stopPropagation();
                            openNextStepEditor(project);
                          }
                        : undefined
                    }
                    onPointerDown={
                      placeholderActionable
                        ? (event) => event.stopPropagation()
                        : undefined
                    }
                  >
                    {project.nextStep?.trigger?.trim() && (
                      <span className="projectNextStepTrigger">
                        {project.nextStep.trigger.trim()} ▸{" "}
                      </span>
                    )}
                    {project.nextStep?.text.trim() || "まだ次の一手がありません"}
                  </p>
                  {staleNextStepMap.has(project.id) && (
                    <div className="nextStepFreshness">
                      <span>
                        {staleNextStepMap.get(project.id)}日同じ一手です。大きすぎるかもしれません
                      </span>
                      <span className="nextStepFreshnessActions">
                        <button
                          className="uiSmallButton nextStepFreshnessButton"
                          onClick={() => openNextStepEditor(project, { mode: "edit" })}
                          onPointerDown={(event) => event.stopPropagation()}
                          type="button"
                        >
                          小さくする
                        </button>
                        <button
                          className="uiSmallButton nextStepFreshnessButton"
                          disabled={nextStepReviewBusy === project.id}
                          onClick={() => void markNextStepReviewed(project.id)}
                          onPointerDown={(event) => event.stopPropagation()}
                          type="button"
                        >
                          このまま
                        </button>
                      </span>
                    </div>
                  )}
                </div>
                <div className="nextStepRowMeta">
                  {sourceLocked && (
                    <span
                      aria-label="今日の3件で使用中のためロック中"
                      className="sourceLockBadge"
                      tabIndex={0}
                      {...tip(SOURCE_LOCK_REASON)}
                    >
                      <UiIcon name="lock" size={16} />
                    </span>
                  )}
                  {alreadySelected && (
                    <span className="uiPill uiPill--good nextStepTodayStatus">✓ 今日の3件</span>
                  )}
                  {project.nextStep?.text.trim() ? (
                    !sourceLocked && (
                      <div className="nextStepCardActions">
                        <button
                          className="uiSmallButton nextStepRowAction nextStepRowAction--change mainActionButton mainActionButton--neutral"
                          disabled={sourceEditBlocked(projectSourceKey)}
                          onClick={(event) => {
                            event.stopPropagation();
                            openNextStepEditor(project);
                          }}
                          onPointerDown={(event) => event.stopPropagation()}
                          {...(sourceEditBlocked(projectSourceKey)
                            ? tip(sourceEditBlockReason(projectSourceKey))
                            : tip(null, { key: "F2" }))}
                          type="button"
                        >
                          編集
                        </button>
                        <button
                          className="nextStepTodayAdd mainActionButton mainActionButton--neutral"
                          disabled={
                            !todayCandidate ||
                            alreadySelected
                          }
                          onClick={(event) => {
                            event.stopPropagation();
                            if (todayCandidate)
                              void addCandidateToToday(todayCandidate);
                          }}
                          onPointerDown={(event) => event.stopPropagation()}
                          {...tip(
                            alreadySelected
                              ? "今日の3件にあります"
                              : config.today.items.length >= TODAY_ITEM_LIMIT
                                ? "今日の3件を入れ替える"
                                : undefined,
                          )}
                          type="button"
                        >
                          ＋ 今日へ
                        </button>
                      </div>
                    )
                  ) : (
                    <button
                      className="uiSmallButton nextStepRowAction nextStepRowAction--set mainActionButton mainActionButton--neutral"
                      disabled={sourceEditBlocked(projectSourceKey)}
                      onClick={(event) => {
                        event.stopPropagation();
                        openNextStepEditor(project);
                      }}
                      onPointerDown={(event) => event.stopPropagation()}
                      {...tip(sourceEditBlockReason(projectSourceKey))}
                      type="button"
                    >
                      次の一手を設定
                    </button>
                  )}
                </div>
                <span aria-hidden="true" className="uiKey rowKeyHint">
                  Enter
                </span>
                <button
                  aria-label={`${project.name}の次の一手の操作`}
                  aria-haspopup="menu"
                  className="sourceRowMenu nextStepRegionMenu"
                  onClick={(event) => {
                    event.stopPropagation();
                    const rect = event.currentTarget.getBoundingClientRect();
                    openContextMenu(
                      { kind: "nextStep", project },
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
              </div>
            </article>
          );
        })}
      </div>
      {projectPointerDrag?.targetIndicator && (
        <div
          aria-hidden="true"
          className="projectDropIndicator"
          style={projectPointerDrag.targetIndicator}
        />
      )}
      {projectPointerDrag?.todayTargetIndicator && (
        <div
          aria-hidden="true"
          className="todayDropIndicator"
          style={projectPointerDrag.todayTargetIndicator}
        />
      )}
      {projectPointerDrag && (
        <div
          aria-hidden="true"
          className={
            projectPointerDrag.todayTargetIndex !== undefined
              ? "projectDragGhost projectDragGhost--today"
              : "projectDragGhost"
          }
          style={{
            left: projectPointerDrag.pointerX - projectPointerDrag.offsetX,
            top: projectPointerDrag.pointerY - projectPointerDrag.offsetY,
            width: Math.min(300, projectPointerDrag.width),
          }}
        >
          {(() => {
            const project = config.projects.find(
              (item) => item.id === projectPointerDrag.id,
            );
            return project ? (
              <>
                <ProjectIdentity
                  colorId={project.colorId}
                  iconId={project.iconId}
                  compact
                  name={project.name}
                  projectId={project.id}
                />
                <strong>{project.nextStep?.text || "次の一手を書く"}</strong>
              </>
            ) : null;
          })()}
        </div>
      )}
    </div>
  </SectionCollapse>
</section>
  );
}
