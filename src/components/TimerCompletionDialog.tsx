import type { KeyboardEvent } from "react";
import { Landscape } from "./Scenery";
import { ExtensionMinutes } from "./ExtensionMinutes";
import type { TimerCompletionPrompt } from "../app/dashboardTypes";
import { timerActionText } from "../app/miniWindow";
import type { LauncherProject } from "../types";
import { ProjectIdentity } from "./ProjectIdentity";
import { UiIcon } from "./UiIcon";
import type { ExitPresenceAttributes } from "./ExitPresence";

type TimerCompletionDialogProps = {
  prompt: TimerCompletionPrompt;
  project: LauncherProject | undefined;
  canEditResume: boolean;
  resumeDraft: string;
  saving: boolean;
  onResumeDraftChange: (value: string) => void;
  extendDraft: string;
  extendMinutes: number;
  onExtendChange: (value: string) => void;
  onContinue: () => void;
  onFinish: () => void;
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};

// The window can come to the front while the user is typing in another app.
// Only route keys from the neutral surface. Fields and buttons keep their own keys.
function selectAction(event: KeyboardEvent<HTMLElement>) {
  if (event.target !== event.currentTarget || event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const first = event.key === "ArrowLeft" || event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey);
  const last = event.key === "ArrowRight" || event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey);
  if (!first && !last) return;
  event.preventDefault();
  const actions = event.currentTarget.querySelectorAll<HTMLButtonElement>(".dialogActions button:enabled");
  actions[first ? 0 : actions.length - 1]?.focus();
}

/** Prompt shown when a countdown timer reaches its planned duration. */
export function TimerCompletionDialog({
  prompt,
  project,
  canEditResume,
  resumeDraft,
  saving,
  onResumeDraftChange,
  extendDraft,
  extendMinutes,
  onExtendChange,
  onContinue,
  onFinish,
  exitProps,
}: TimerCompletionDialogProps) {
  return (
    <div className="modalBackdrop" role="presentation" {...exitProps}>
      <div aria-hidden="true" className="modalDragBand" data-tauri-drag-region="" />
      <section
        aria-label="タイマー満了"
        aria-modal="true"
        className="dropDialog timerCompleteDialog"
        data-initial-focus=""
        onKeyDown={selectAction}
        role="dialog"
        tabIndex={-1}
      >
        <header className="timerCompleteHeader">
          <Landscape />
          <span className="timerCompleteMinutes">
            <UiIcon name="clock" size={16} /> 予定 {prompt.targetMinutes}分
          </span>
          <h2 className="timerCompleteText">おつかれさまでした</h2>
        </header>

        <div className="timerCompleteSubject">
          {project && (
            <ProjectIdentity
              colorId={project.colorId}
              iconId={project.iconId}
              compact
              name={project.name}
              projectId={project.id}
            />
          )}
          <strong className="timerCompleteHeading">{timerActionText(prompt)}</strong>
        </div>

        {canEditResume && (
          <>
            <label className="fieldStack timerResumeField">
              <span>次はここから(任意)</span>
              <input
                autoComplete="off"
                aria-label="次はここから(任意)"
                className="textInput"
                disabled={saving}
                maxLength={80}
                onChange={(event) => onResumeDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing &&
                    event.keyCode !== 229
                  ) {
                    event.preventDefault();
                    onFinish();
                  }
                }}
                placeholder="例: 3章の途中から"
                value={resumeDraft}
              />
            </label>
            <p className="timerResumeHint">
              書くと、次に「今やる一手」に出たときに、行動の下に出ます。
            </p>
          </>
        )}

        <ExtensionMinutes value={extendDraft} onChange={onExtendChange} disabled={saving} />
        <div className="dialogActions">
          <button
            className="confirmDialogButton confirmDialogButton--positive"
            aria-label={extendMinutes ? "続ける(+" + extendMinutes + "分)" : "続ける"}
            disabled={saving || !extendMinutes}
            onClick={onContinue}
            type="button"
          >
            <UiIcon name="play" size={16} /> 続ける
          </button>
          <button
            className="secondaryButton secondaryButton--finish"
            disabled={saving}
            onClick={onFinish}
            type="button"
          >
            終わる
          </button>
        </div>
      </section>
    </div>
  );
}
