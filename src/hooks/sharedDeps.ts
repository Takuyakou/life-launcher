import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { ConfirmDialogRequest } from "../components/ConfirmDialog";
import type { PersistResult } from "../app/saveQueue";
import type {
  ActiveTimer,
  ActiveView,
  CompletionFeedback,
  DoNowCompletionHold,
  ManualSessionDraft,
  ProjectEditDraft,
  SessionEditDraft,
  TimerCompletionPrompt,
  ToastOptions,
  ToastTone,
} from "../app/dashboardTypes";
import type { AppConfig } from "../types";

// V170 T2: the App values that more than one hook takes, typed once. Each hook's Deps picks the
// keys it uses from here (`extends Pick<SharedDeps, ...>`) and adds its own.

/** The timer stopped before its end, waiting for 「完了」 or 「続ける」 (App's `earlyStopRef`). */
export type EarlyStop = {
  timer: ActiveTimer;
  sourceKey: string;
  stoppedAt: number;
  recorded: boolean;
} | null;

export interface SharedDeps {
  activeTimer: ActiveTimer | null;
  activeTimerRef: MutableRefObject<ActiveTimer | null>;
  activeView: ActiveView;
  completionPrompt: TimerCompletionPrompt | null;
  config: AppConfig | null;
  configRef: MutableRefObject<AppConfig | null>;
  confirmDialog: ConfirmDialogRequest | null;
  earlyStop: EarlyStop;
  earlyStopRef: MutableRefObject<EarlyStop>;
  finishingTimerRef: MutableRefObject<number | null>;
  helpGuideOpen: boolean;
  mainScrollAreaRef: MutableRefObject<HTMLDivElement | null>;
  manualSessionDraft: ManualSessionDraft | null;
  persistConfig: (
    nextConfig: AppConfig,
    applySettingsAfterSave?: boolean,
    options?: { errorToastMessage?: string },
  ) => Promise<PersistResult>;
  plannedCommitRef: MutableRefObject<boolean>;
  projectEditDraft: ProjectEditDraft | null;
  refreshDoNow: () => Promise<boolean>;
  refreshRecords: () => Promise<void>;
  refreshTodayActivity: () => Promise<void>;
  requestConfirmation: (request: ConfirmDialogRequest) => void;
  returnToMain: () => Promise<void>;
  sessionEditDraft: SessionEditDraft | null;
  setActiveTimer: Dispatch<SetStateAction<ActiveTimer | null>>;
  setCompletionPrompt: Dispatch<SetStateAction<TimerCompletionPrompt | null>>;
  setDoNowCompletionHold: Dispatch<SetStateAction<DoNowCompletionHold | null>>;
  setDoNowExcludedProjectId: Dispatch<SetStateAction<string | null>>;
  setDoNowPickedProjectId: Dispatch<SetStateAction<string | null>>;
  setEarlyStop: Dispatch<SetStateAction<EarlyStop>>;
  setNow: (value: number) => void;
  showCompletionFeedback: (feedback: CompletionFeedback) => void;
  showToast: (tone: ToastTone, message: string, options?: ToastOptions) => number;
  sourceEditBusyRef: MutableRefObject<string | null>;
}
