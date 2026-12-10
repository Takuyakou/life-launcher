import type { Dispatch, RefObject, SetStateAction } from "react";
import { AnimatePresence } from "motion/react";
import { ExitPresence } from "../ExitPresence";
import type { InstructionRoot } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { UiIcon } from "../UiIcon";
import { tip } from "../../tooltip/tooltip";
import {
  instructionFileIcon,
  instructionFileTone,
  type OperationDialogState,
  type ConfirmState,
  type ProjectLinkDialogState,
} from "./instructionTreeUtils";
type InstructionTreeDialogsProps = {
  roots: InstructionRoot[];
  operationDialog: OperationDialogState | null;
  setOperationDialog: Dispatch<SetStateAction<OperationDialogState | null>>;
  operationDialogRef: RefObject<HTMLElement>;
  operationName: string;
  setOperationName: Dispatch<SetStateAction<string>>;
  operationNameRef: RefObject<HTMLInputElement>;
  operationExtension: "md" | "txt";
  setOperationExtension: Dispatch<SetStateAction<"md" | "txt">>;
  operationParent: string;
  setOperationParent: Dispatch<SetStateAction<string>>;
  operationError: string | null;
  operationSubmitting: boolean;
  submitOperationDialog: () => Promise<boolean>;
  projectLinkDialog: ProjectLinkDialogState | null;
  setProjectLinkDialog: Dispatch<SetStateAction<ProjectLinkDialogState | null>>;
  projectLinkDialogRef: RefObject<HTMLElement>;
  projectLinkSelectRef: RefObject<HTMLSelectElement>;
  projectLinkSubmitting: boolean;
  projectLinkError: string | null;
  setProjectLinkError: Dispatch<SetStateAction<string | null>>;
  submitProjectLink: () => Promise<void>;
  selectedProjectLinkTarget: ProjectLinkDialogState["projects"][number] | null;
  confirmState: ConfirmState | null;
  setConfirmState: Dispatch<SetStateAction<ConfirmState | null>>;
  runConfirmedOperation: () => Promise<boolean>;
};

/** The tree's dialogs: create and rename, link to a next step, and the unregister confirmation. */
export function InstructionTreeDialogs({
  roots,
  operationDialog,
  setOperationDialog,
  operationDialogRef,
  operationName,
  setOperationName,
  operationNameRef,
  operationExtension,
  setOperationExtension,
  operationParent,
  setOperationParent,
  operationError,
  operationSubmitting,
  submitOperationDialog,
  projectLinkDialog,
  setProjectLinkDialog,
  projectLinkDialogRef,
  projectLinkSelectRef,
  projectLinkSubmitting,
  projectLinkError,
  setProjectLinkError,
  submitProjectLink,
  selectedProjectLinkTarget,
  confirmState,
  setConfirmState,
  runConfirmedOperation,
}: InstructionTreeDialogsProps) {
  return (
    <>
      <AnimatePresence initial={false}>
        {operationDialog && (
          <ExitPresence key="instruction-operation-dialog">
            {(_exiting, exitProps) => (
              <div
                className="modalBackdrop instructionOperationBackdrop"
                role="presentation"
                {...exitProps}
              >
                <section
                  aria-label="手順書操作"
                  aria-modal="true"
                  className="dropDialog instructionOperationDialog"
                  ref={operationDialogRef}
                  role="dialog"
                  tabIndex={-1}
                >
                  <div className="confirmDialogHeader">
                    <h2>
                      {operationDialog.kind === "create-file"
                        ? "新しい手順書"
                        : operationDialog.kind === "create-folder"
                          ? "新しいフォルダ"
                          : operationDialog.kind === "create-clips"
                            ? "新しいクリップ集"
                            : "名前を変更"}
                    </h2>
                    <button
                      aria-label="操作を閉じる"
                      {...tip("閉じる")}
                      className="confirmDialogClose"
                      disabled={operationSubmitting}
                      onClick={() => setOperationDialog(null)}
                      type="button"
                    >
                      <UiIcon name="close" size={16} />
                    </button>
                  </div>
                  <form
                    className="instructionOperationForm"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitOperationDialog();
                    }}
                  >
                    {operationDialog.kind.startsWith("create") && !operationDialog.parentPath ? (
                      <label className="fieldStack">
                        <span>作成先</span>
                        <select
                          disabled={operationSubmitting}
                          onChange={(event) => setOperationParent(event.target.value)}
                          value={operationParent}
                        >
                          {roots
                            .filter((root) => root.available)
                            .map((root) => (
                              <option key={root.path} value={root.path}>
                                {root.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    ) : null}
                    <label className="fieldStack">
                      <span>名前</span>
                      <input
                        autoComplete="off"
                        disabled={operationSubmitting}
                        maxLength={48}
                        onChange={(event) => setOperationName(event.target.value)}
                        ref={operationNameRef}
                        value={operationName}
                      />
                    </label>
                    {operationDialog.kind === "create-file" ? (
                      <label className="fieldStack">
                        <span>形式</span>
                        <select
                          disabled={operationSubmitting}
                          onChange={(event) =>
                            setOperationExtension(event.target.value as "md" | "txt")
                          }
                          value={operationExtension}
                        >
                          <option value="md">Markdown (.md)</option>
                          <option value="txt">Text (.txt)</option>
                        </select>
                      </label>
                    ) : operationDialog.kind === "rename-file" ? (
                      <div className="instructionOperationExtension">
                        拡張子: .{operationDialog.extension}
                      </div>
                    ) : null}
                    {operationError ? (
                      <p className="fieldError" role="alert">
                        {operationError}
                      </p>
                    ) : null}
                    <div className="dialogActions formDialogActions">
                      <button
                        className="primaryButton"
                        disabled={operationSubmitting || !operationName.trim()}
                        type="submit"
                      >
                        {operationSubmitting
                          ? "処理中…"
                          : operationDialog.kind.startsWith("create")
                            ? "作成"
                            : "変更"}
                      </button>
                      <button
                        className="secondaryButton dialogCancelButton"
                        disabled={operationSubmitting}
                        onClick={() => setOperationDialog(null)}
                        type="button"
                      >
                        キャンセル
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {projectLinkDialog && (
          <ExitPresence key="instruction-project-link-dialog">
            {(_exiting, exitProps) => (
              <div
                className="modalBackdrop instructionOperationBackdrop"
                role="presentation"
                {...exitProps}
              >
                <section
                  aria-label="次の一手に手順書を紐づける"
                  aria-modal="true"
                  className="dropDialog instructionProjectLinkDialog"
                  ref={projectLinkDialogRef}
                  role="dialog"
                  tabIndex={-1}
                >
                  <div className="instructionProjectLinkHeader">
                    <div>
                      <p className="eyebrow">Instruction</p>
                      <h2>次の一手に紐づける</h2>
                    </div>
                    <button
                      aria-label="紐付けを閉じる"
                      {...tip("閉じる")}
                      className="confirmDialogClose"
                      disabled={projectLinkSubmitting}
                      onClick={() => {
                        setProjectLinkError(null);
                        setProjectLinkDialog(null);
                      }}
                      type="button"
                    >
                      <UiIcon name="close" size={16} />
                    </button>
                  </div>
                  <form
                    className="instructionProjectLinkForm"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitProjectLink();
                    }}
                  >
                    <div className="instructionProjectLinkBody">
                      <section className="instructionProjectLinkSource">
                        <span className="instructionProjectLinkLabel">手順書</span>
                        <div className="instructionProjectLinkSourceCard">
                          <span
                            aria-hidden="true"
                            className={`instructionTreeFileIcon instructionTreeFileIcon--${instructionFileTone(projectLinkDialog.name)}`}
                          >
                            <UiIcon name={instructionFileIcon(projectLinkDialog.name)} size={18} />
                          </span>
                          <span className="instructionProjectLinkSourceCopy">
                            <strong {...tip(projectLinkDialog.name, { overflow: true })}>
                              {projectLinkDialog.name}
                            </strong>
                            <small>この手順書を紐づけます</small>
                          </span>
                        </div>
                      </section>

                      <span aria-hidden="true" className="instructionProjectLinkArrow">
                        ↓
                      </span>

                      <section className="instructionProjectLinkTarget">
                        <label className="fieldStack">
                          <span>紐づけ先</span>
                          {projectLinkDialog.projects.length > 0 ? (
                            <select
                              disabled={projectLinkSubmitting}
                              onChange={(event) => {
                                setProjectLinkError(null);
                                setProjectLinkDialog({
                                  ...projectLinkDialog,
                                  projectId: event.target.value,
                                });
                              }}
                              ref={projectLinkSelectRef}
                              value={projectLinkDialog.projectId}
                            >
                              {projectLinkDialog.projects.map((project) => (
                                <option key={project.id} value={project.id}>
                                  {project.name} — {project.nextStepText}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="instructionProjectLinkEmpty">
                              <strong>紐づけられる「次の一手」がありません。</strong>
                              <small>先にプロジェクトの「次の一手」を設定してください。</small>
                            </span>
                          )}
                        </label>

                        {selectedProjectLinkTarget ? (
                          <div
                            aria-label={`${selectedProjectLinkTarget.name}の次の一手`}
                            className="instructionProjectLinkPreview"
                            data-project-color={selectedProjectLinkTarget.colorId}
                          >
                            <span className="instructionProjectLinkProject">
                              <i aria-hidden="true" />
                              {selectedProjectLinkTarget.name}
                            </span>
                            <strong>{selectedProjectLinkTarget.nextStepText}</strong>
                          </div>
                        ) : null}
                        <p className="instructionProjectLinkHelper">
                          プロジェクト名と「次の一手」の内容を確認して選べます。
                        </p>
                      </section>

                      {selectedProjectLinkTarget?.instructionPath ? (
                        <p className="instructionProjectLinkNotice">
                          現在の手順書設定は、この手順書へ置き換わります。
                        </p>
                      ) : null}
                      <p className="instructionProjectLinkInfo">
                        紐づけると、この次の一手を開始するときに手順書を開けるようになります。
                        既存の「開始時に手順書を開く」設定がある場合は、その設定に従います。
                      </p>
                      {projectLinkError ? (
                        <p className="fieldError" role="alert">
                          {projectLinkError}
                        </p>
                      ) : null}
                    </div>
                    <div className="dialogActions formDialogActions instructionProjectLinkFooter">
                      <button
                        className="primaryButton"
                        disabled={projectLinkSubmitting || !projectLinkDialog.projectId}
                        type="submit"
                      >
                        {projectLinkSubmitting ? "保存中…" : "紐づける"}
                      </button>
                      <button
                        className="secondaryButton dialogCancelButton"
                        disabled={projectLinkSubmitting}
                        onClick={() => {
                          setProjectLinkError(null);
                          setProjectLinkDialog(null);
                        }}
                        type="button"
                      >
                        キャンセル
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>

      <ConfirmDialog
        confirmLabel="登録を解除"
        message={confirmState?.message}
        onCancel={() => setConfirmState(null)}
        onConfirm={runConfirmedOperation}
        open={Boolean(confirmState)}
        subject={confirmState ? `「${confirmState.target.name}」` : undefined}
        title="手順書フォルダの登録を解除しますか？"
        tone="warning"
      />
    </>
  );
}
