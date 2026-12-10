import { useState, type MutableRefObject, type ReactNode } from "react";
import type { AppConfig, LauncherButton, LauncherProject, OverlayPage } from "../types";
import type { InstructionChoice, ProjectEditDraft } from "../app/dashboardTypes";
import { probeRender } from "../app/renderProbe";
import { useDialogDraft } from "../app/useDialogDraft";
import { PROJECT_COLOR_IDS, PROJECT_COLOR_LABELS } from "../projectIdentity";
import { UiIcon } from "./UiIcon";
import type { ExitPresenceAttributes } from "./ExitPresence";
import { tip } from "../tooltip/tooltip";
import { NextStepOpenTogether, type NextStepOpenTogetherPicker } from "./NextStepOpenTogether";
import { SectionCollapse } from "./SectionCollapse";

// V163-A2: the Project edit dialog, moved out of App.tsx (same DOM, text and handlers).

/** V170 X3: what 「行動」 needs to show the Next Step's buttons and instruction (as the Next Step editor). */
export type ProjectEditNextStepData = {
  buttonsById: Map<string, LauncherButton>;
  instructionChoices: InstructionChoice[];
  instructionChoicesError: string | null;
  instructionChoicesLoading: boolean;
  missingButtonIds: Set<string>;
  missingInstructionProjectIds: Set<string>;
  overlayPages: OverlayPage[];
  projectSelectableButtons: LauncherButton[];
  refreshInstructionChoices: () => void;
  renderButtonIcon: (button: LauncherButton, className: string) => ReactNode;
};

export type ProjectEditDialogProps = {
  config: AppConfig;
  nextStepData: ProjectEditNextStepData;
  projectEditDraft: ProjectEditDraft;
  projectEditSaving: boolean;
  setProjectEditDraft: (next: ProjectEditDraft) => void;
  setProjectWeeklyFocus: (checked: boolean) => void;
  closeProjectEditDialog: (afterSuccessfulSave?: boolean) => void;
  requestProjectDeletion: (project: LauncherProject) => void;
  saveProjectEdit: () => void;
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};

export function ProjectEditDialog(props: ProjectEditDialogProps) {
  const {
    closeProjectEditDialog,
    config,
    projectEditDraft,
    projectEditSaving,
    requestProjectDeletion,
    saveProjectEdit,
    setProjectEditDraft,
    setProjectWeeklyFocus,
    exitProps,
    nextStepData,
  } = props;
  // V170 X3: 「行動」 starts closed; the menu and the pickers belong to this dialog only.
  const [actionsOpen, setActionsOpen] = useState(false);
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const [openPicker, setOpenPicker] = useState<NextStepOpenTogetherPicker>(null);
  const editedNextStep = projectEditDraft.nextStep;
  const savedProject = config.projects.find((project) => project.id === projectEditDraft.id);

  return (
    <div className="modalBackdrop" role="presentation" {...exitProps}>
      <div aria-hidden="true" className="modalDragBand" data-tauri-drag-region="" />
      <section
        aria-label={projectEditDraft.isNew ? "プロジェクトを追加" : "プロジェクトを編集"}
        aria-modal="true"
        className="dropDialog editDialog modalLongForm app-scrollbar"
        role="dialog"
        tabIndex={-1}
      >
        <div className="modalTitleRow">
          <div>
            <p className="eyebrow">Project</p>
            <h2>{projectEditDraft.isNew ? "プロジェクトを追加" : "プロジェクトを編集"}</h2>
            {projectEditDraft.isNew && (
              <p className="dialogLead">継続して進めるテーマを登録します。</p>
            )}
          </div>
          <button
            aria-label={`${projectEditDraft.isNew ? "プロジェクトを追加" : "プロジェクトを編集"}を閉じる`}
            className="iconButton"
            disabled={projectEditSaving}
            onClick={() => closeProjectEditDialog()}
            {...tip("閉じる")}
            type="button"
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <h3 className="formSectionHeading">基本</h3>
        <label className="fieldStack">
          <span>プロジェクト名</span>
          <input autoComplete="off"
            autoFocus={projectEditDraft.isNew}
            className="textInput"
            maxLength={48}
            onChange={(event) =>
              setProjectEditDraft({ ...projectEditDraft, name: event.target.value })
            }
            value={projectEditDraft.name}
          />
        </label>

        <label className="fieldStack">
          <span>目標（任意）</span>
          <input autoComplete="off"
            className="textInput"
            maxLength={60}
            onChange={(event) =>
              setProjectEditDraft({ ...projectEditDraft, northStar: event.target.value })
            }
            placeholder="EPを1枚完成させる"
            value={projectEditDraft.northStar}
          />
          <small className="fieldHint">このプロジェクトで実現したい目標を1行で書きます。</small>
        </label>

        <label className="projectWeeklyFocusToggle">
          <input
            checked={projectEditDraft.weeklyFocus}
            onChange={(event) => setProjectWeeklyFocus(event.target.checked)}
            type="checkbox"
          />
          <span>今週の重点にする</span>
        </label>

        <h3 className="formSectionHeading">見た目</h3>
        <div className="fieldStack">
          <span>プロジェクトカラー</span>
          <div
            aria-label="プロジェクトカラー"
            className="projectColorPalette"
            role="radiogroup"
          >
            {PROJECT_COLOR_IDS.map((colorId) => (
              <button
                aria-checked={projectEditDraft.colorId === colorId}
                aria-label={PROJECT_COLOR_LABELS[colorId]}
                className={
                  projectEditDraft.colorId === colorId
                    ? "projectColorSwatch projectColorSwatch--selected"
                    : "projectColorSwatch"
                }
                data-project-color={colorId}
                key={colorId}
                onClick={() => setProjectEditDraft({ ...projectEditDraft, colorId })}
                role="radio"
                {...tip(PROJECT_COLOR_LABELS[colorId])}
                type="button"
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>

        {!projectEditDraft.isNew && editedNextStep && (
          <section className="projectActions" data-open={actionsOpen ? "true" : "false"}>
            <h3 className="formSectionHeading projectActionsHeading">
              <button
                aria-controls="project-actions-body"
                aria-expanded={actionsOpen}
                className="projectActionsToggle"
                onClick={() => {
                  if (!actionsOpen) nextStepData.refreshInstructionChoices();
                  setActionsOpen(!actionsOpen);
                  setOpenMenuOpen(false);
                }}
                type="button"
              >
                <span>行動</span>
                <span className="projectActionsSummary">
                  {editedNextStep.text.trim() || "次の一手は未設定"}
                </span>
                <UiIcon name="chevronDown" size={16} />
              </button>
            </h3>
            {/* v1.8.0 F3: opens and closes with the sections' motion (SectionCollapse), not at once. */}
            <SectionCollapse open={actionsOpen} dragActive={false}>
              <div className="projectActionsBody" id="project-actions-body">
                <label className="fieldStack">
                  <span>次の一手</span>
                  <input
                    autoComplete="off"
                    className="textInput"
                    maxLength={120}
                    onChange={(event) =>
                      setProjectEditDraft({
                        ...projectEditDraft,
                        nextStep: { ...editedNextStep, text: event.target.value },
                      })
                    }
                    placeholder="次に着手する具体的な一手"
                    value={editedNextStep.text}
                  />
                </label>
                <NextStepOpenTogether
                  buttonsById={nextStepData.buttonsById}
                  heading="label"
                  instructionChoices={nextStepData.instructionChoices}
                  instructionChoicesError={nextStepData.instructionChoicesError}
                  instructionChoicesLoading={nextStepData.instructionChoicesLoading}
                  instructionPathMissing={Boolean(
                    savedProject &&
                      nextStepData.missingInstructionProjectIds.has(savedProject.id) &&
                      editedNextStep.instructionPath ===
                        (savedProject.nextStep?.instructionPath ?? ""),
                  )}
                  menuOpen={openMenuOpen}
                  missingButtonIds={nextStepData.missingButtonIds}
                  onChange={(next) =>
                    setProjectEditDraft({
                      ...projectEditDraft,
                      nextStep: { ...editedNextStep, ...next },
                    })
                  }
                  overlayPages={nextStepData.overlayPages}
                  picker={openPicker}
                  projectSelectableButtons={nextStepData.projectSelectableButtons}
                  refreshInstructionChoices={nextStepData.refreshInstructionChoices}
                  renderButtonIcon={nextStepData.renderButtonIcon}
                  setMenuOpen={setOpenMenuOpen}
                  setPicker={setOpenPicker}
                  value={{
                    buttonIds: editedNextStep.buttonIds,
                    instructionPath: editedNextStep.instructionPath,
                    instructionOpenOnStart: editedNextStep.instructionOpenOnStart,
                  }}
                />
              </div>
            </SectionCollapse>
          </section>
        )}

        {!projectEditDraft.isNew && (
          <section className="projectDangerZone" aria-labelledby="project-danger-zone-title">
            <h3 id="project-danger-zone-title">危険な操作</h3>
            <p>
              このプロジェクトと現在登録されている関連項目を削除します。
            </p>
            <button
              className="dangerButton projectDeleteButton"
              disabled={projectEditSaving}
              onClick={() => {
                const project = config.projects.find(
                  (candidate) => candidate.id === projectEditDraft.id,
                );
                if (project) requestProjectDeletion(project);
              }}
              type="button"
            >
              プロジェクトを削除
            </button>
          </section>
        )}

        <div className="dialogActions formDialogActions">
          <button
            className="primaryButton"
            disabled={!projectEditDraft.name.trim() || projectEditSaving}
            onClick={saveProjectEdit}
            type="button"
          >
            {projectEditSaving
              ? "保存しています…"
              : projectEditDraft.isNew
                ? "プロジェクトを追加"
                : "保存"}
          </button>
          <button
            className="secondaryButton dialogCancelButton"
            disabled={projectEditSaving}
            onClick={() => closeProjectEditDialog()}
            type="button"
          >
            キャンセル
          </button>
        </div>
      </section>
    </div>
  );
}

// V170 A5: the dialog keeps the draft being edited. App keeps only the value it was opened with
// (also its "open" flag). App's closeProjectEditDialog asks isDirtyRef whether to confirm first.
export type ProjectEditHostProps = Omit<
  ProjectEditDialogProps,
  "projectEditDraft" | "setProjectEditDraft" | "setProjectWeeklyFocus" | "saveProjectEdit"
> & {
  opened: ProjectEditDraft;
  canSetProjectWeeklyFocus: (projectId: string, checked: boolean) => boolean;
  onSave: (draft: ProjectEditDraft) => void;
  /** Set on every render; true when the draft differs from the value the dialog was opened with. */
  isDirtyRef: MutableRefObject<() => boolean>;
};

export function ProjectEditHost({
  opened,
  canSetProjectWeeklyFocus,
  onSave,
  isDirtyRef,
  ...rest
}: ProjectEditHostProps) {
  probeRender("ProjectEditHost");
  const [projectEditDraft, setProjectEditDraft] = useDialogDraft(opened);
  isDirtyRef.current = () => JSON.stringify(projectEditDraft) !== JSON.stringify(opened);
  return (
    <ProjectEditDialog
      {...rest}
      projectEditDraft={projectEditDraft}
      saveProjectEdit={() => onSave(projectEditDraft)}
      setProjectEditDraft={setProjectEditDraft}
      setProjectWeeklyFocus={(checked) => {
        if (canSetProjectWeeklyFocus(projectEditDraft.id, checked)) {
          setProjectEditDraft({ ...projectEditDraft, weeklyFocus: checked });
        }
      }}
    />
  );
}
