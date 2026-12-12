import type { Dispatch, SetStateAction } from "react";
import type { LauncherProject } from "../types";
import type { TimerCompletionPrompt } from "../app/dashboardTypes";
import { TimerCompletionDialog } from "./TimerCompletionDialog";
import type { ExitPresenceAttributes } from "./ExitPresence";

// V163-A4: the 「一手進みました」 dialog, moved out of App.tsx (same DOM, text and handlers).

export type CompletionFollowupDialogProps = {
  completionPrompt: TimerCompletionPrompt;
  completionProject: LauncherProject | undefined;
  completionCanEditResume: boolean;
  completionExtendDraft: string;
  completionExtendMinutes: number;
  completionResumeSaving: boolean;
  timerResumeDraft: string;
  setCompletionExtendDraft: Dispatch<SetStateAction<string>>;
  setTimerResumeDraft: Dispatch<SetStateAction<string>>;
  continueCompletedTimer: () => void;
  submitCompletedTimer: () => void;
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};

export function CompletionFollowupDialog(props: CompletionFollowupDialogProps) {
  const {
    completionCanEditResume,
    completionExtendDraft,
    completionExtendMinutes,
    completionProject,
    completionPrompt,
    completionResumeSaving,
    continueCompletedTimer,
    setCompletionExtendDraft,
    setTimerResumeDraft,
    submitCompletedTimer,
    timerResumeDraft,
    exitProps,
  } = props;

  return (
    <TimerCompletionDialog
      exitProps={exitProps}
      canEditResume={completionCanEditResume}
      extendDraft={completionExtendDraft}
      extendMinutes={completionExtendMinutes}
      onContinue={continueCompletedTimer}
      onExtendChange={setCompletionExtendDraft}
      onFinish={() => void submitCompletedTimer()}
      onResumeDraftChange={setTimerResumeDraft}
      project={completionProject}
      prompt={completionPrompt}
      resumeDraft={timerResumeDraft}
      saving={completionResumeSaving}
    />
  );
}
