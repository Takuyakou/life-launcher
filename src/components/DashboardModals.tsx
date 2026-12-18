import { lazy } from "react";
import { LazyDialog } from "./LazyDialog";
import { AnimatePresence } from "motion/react";
import { timerActionText } from "../app/miniWindow";
import { CompletionNextStepDialog } from "./CompletionNextStepDialog";
import type { CompletionNextStepDialogProps } from "./CompletionNextStepDialog";
import { CompletionFollowupDialog } from "./CompletionFollowupDialog";
import type { CompletionFollowupDialogProps } from "./CompletionFollowupDialog";
import type { ButtonEditHostProps } from "./ButtonEditDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import type { DropRegisterHostProps } from "./DropRegisterDialog";
import { ExitPresence } from "./ExitPresence";
import { ExpandedTimerOverlay } from "./ExpandedTimerOverlay";
import type { ActiveTimer, CompletionFollowup, TimerCompletionPrompt } from "../app/dashboardTypes";
import type { ConfirmDialogRequest } from "./ConfirmDialog";
import type { EarlyStop } from "../hooks/sharedDeps";
import type { AppConfig, LauncherProject } from "../types";
import type { ComponentProps, Dispatch, RefObject, SetStateAction } from "react";
import { GroupNameHost } from "./GroupNameDialog";
import { InboxEditHost } from "./InboxEditDialog";
import type { InboxEditHostProps } from "./InboxEditDialog";
import { InboxAddHost } from "./InboxAddDialog";
import type { InboxAddHostProps } from "./InboxAddDialog";
import { ManualSessionDialogHost, SessionEditDialogHost } from "./SessionDialogs";
import type { ManualSessionDialogHostProps, SessionEditDialogHostProps } from "./SessionDialogs";
import { NextStepEditHost } from "./NextStepEditDialog";
import type { NextStepEditDialogProps, NextStepEditHostProps } from "./NextStepEditDialog";
import { ProjectEditHost } from "./ProjectEditDialog";
import type { ProjectEditHostProps } from "./ProjectEditDialog";
import { ProjectIdentity } from "./ProjectIdentity";
import { SearchPaletteHost } from "./SearchPaletteHost";
import type { SearchPaletteHostProps } from "./SearchPaletteHost";
import type { SettingsHostProps } from "./SettingsDialog";
import {
  SoftwareResetChoiceDialog,
  SoftwareResetProgressDialog,
} from "./SoftwareResetDialogs";
import type { TodayPickerHostProps } from "./TodayPickerDialog";
import { probeRender } from "../app/renderProbe";

const ButtonEditHost = lazy(() =>
  import("./ButtonEditDialog").then((module) => ({ default: module.ButtonEditHost })),
);
const DropRegisterHost = lazy(() =>
  import("./DropRegisterDialog").then((module) => ({ default: module.DropRegisterHost })),
);
const HelpGuideDialog = lazy(() =>
  import("./HelpGuideDialog").then((module) => ({ default: module.HelpGuideDialog })),
);
const ImportDialog = lazy(() =>
  import("./ImportDialog").then((module) => ({ default: module.ImportDialog })),
);
const SettingsHost = lazy(() =>
  import("./SettingsDialog").then((module) => ({ default: module.SettingsHost })),
);
const TodayPickerHost = lazy(() =>
  import("./TodayPickerDialog").then((module) => ({ default: module.TodayPickerHost })),
);

// V165 PR 2.6: the Settings and session dialog boundaries are typed from the child components
// themselves, so a prop that stops being passed is a compile error here instead of a dialog that
// silently loses a value. V170 T3: every other dialog has its boundary typed the same way.
type SettingsBoundaryProps = Pick<SettingsHostProps, "config"> &
  SettingsHostProps["data"] &
  SettingsHostProps["actions"] &
  SettingsHostProps["maintenance"] & {
    /** V170 A6: the value the dialog was opened with; null = closed (the gate below reads it). */
    settingsDraft: SettingsHostProps["opened"] | null;
    settingsLiveRef: SettingsHostProps["liveRef"];
  };

type ManualSessionBoundaryProps = {
  /** The value the dialog was opened with (V170 A2: the draft being typed lives in the dialog). */
  manualSessionDraft: ManualSessionDialogHostProps["opened"] | null;
  saveManualSession: ManualSessionDialogHostProps["onSave"];
  setManualSessionDraft: (next: ManualSessionDialogHostProps["opened"] | null) => void;
};

type SessionEditBoundaryProps = {
  saveSessionEdit: SessionEditDialogHostProps["onSave"];
  /** The value the dialog was opened with (V170 A2: the draft being typed lives in the dialog). */
  sessionEditDraft: SessionEditDialogHostProps["opened"] | null;
  setSessionEditDraft: (next: SessionEditDialogHostProps["opened"] | null) => void;
};

// V165 PR 2.7: the timer / mini window boundary the clock isolation touches. The overlay draws its
// own live clock, so it needs the timer itself and no longer a clock string.
type TimerBoundaryProps = {
  activeTimer: ActiveTimer | null;
  expandedTimerProject: LauncherProject | undefined;
  idleTimerMinutes: number;
  startExpandedTimer?: () => void;
  completionPrompt: TimerCompletionPrompt | null;
  expandTimerButtonRef: RefObject<HTMLButtonElement>;
  expandedTimerOpen: boolean;
  expandedTimerPlanLabel: string;
  finishActiveTimer: (timer: ActiveTimer) => void;
  setExpandedTimerOpen: Dispatch<SetStateAction<boolean>>;
  toggleMiniMode: () => Promise<void>;
};

type ConfirmBoundaryProps = {
  confirmDialog: ConfirmDialogRequest | null;
  onCancel: ComponentProps<typeof ConfirmDialog>["onCancel"];
};

type ImportProps = ComponentProps<typeof ImportDialog>;
type ImportBoundaryProps = {
  config: AppConfig;
  closeImportDialog: ImportProps["onClose"];
  handleImported: ImportProps["onImported"];
  importDialogOpen: boolean;
  importInitialError: string | null;
  importInitialText: string;
  showToast: ImportProps["onNotify"];
};

type InboxAddProps = InboxAddHostProps;
type InboxAddBoundaryProps = {
  addInboxItem: () => Promise<void>;
  closeInboxAddDialog: () => void;
  inboxAddError: InboxAddProps["error"];
  inboxAddOpen: boolean;
  inboxAddProjectId: InboxAddProps["projectId"];
  inboxAddSaving: boolean;
  /** V170 A7: the add dialog keeps the line being typed; App reaches it through this. */
  inboxAddTextLiveRef: InboxAddHostProps["textLiveRef"];
  setInboxAddError: Dispatch<SetStateAction<string | null>>;
  setInboxAddProjectId: InboxAddProps["onProjectIdChange"];
};

type InboxEditBoundaryProps = Omit<InboxEditHostProps, "exitProps" | "openedText" | "textLiveRef"> & {
  inboxEditingIndex: number | null;
  /** V170 A7: the text the edit dialog was opened with, and the link to the text being typed. */
  inboxEditDraft: string;
  inboxEditTextLiveRef: InboxEditHostProps["textLiveRef"];
};

type TodayPickerBoundaryProps = Omit<TodayPickerHostProps, "exitProps" | "rows"> &
  TodayPickerHostProps["rows"] & {
    todayPickerOpen: boolean;
  };

type GroupBoundaryProps = {
  confirmGroupAddition: (groupName: string, alsoPage: boolean) => void;
  confirmGroupRename: (draft: { from: string; to: string }) => void;
  /** V170 A7: the values the two group dialogs were opened with; null = closed. */
  groupDraft: string | null;
  groupRenameDraft: { from: string; to: string } | null;
  setGroupDraft: Dispatch<SetStateAction<string | null>>;
  setGroupRenameDraft: Dispatch<SetStateAction<{ from: string; to: string } | null>>;
};

type ButtonEditBoundaryProps = Pick<
  ButtonEditHostProps,
  "actionDragId" | "groupNames" | "overlayPages" | "setActionDragId" | "requestDiscardConfirmation"
> & {
  /** V170 A4: the value the dialog was opened with; null = closed. */
  buttonEditDraft: ButtonEditHostProps["opened"] | null;
  setButtonEditDraft: (next: ButtonEditHostProps["opened"] | null) => void;
  saveButtonEdit: ButtonEditHostProps["onSave"];
  buttonEditRequestCloseRef: ButtonEditHostProps["requestCloseRef"];
};

type CompletionNextStepBoundaryProps = CompletionNextStepDialogProps["actions"] & {
  completionFollowup: CompletionFollowup | null;
  completionFollowupChoice: CompletionNextStepDialogProps["choice"];
  configRef: CompletionNextStepDialogProps["configRef"];
  setCompletionFollowup: CompletionNextStepDialogProps["setFollowup"];
  setCompletionFollowupChoice: CompletionNextStepDialogProps["setChoice"];
};

type NextStepEditBoundaryProps = NextStepEditHostProps["draft"] &
  NextStepEditDialogProps["data"] &
  NextStepEditHostProps["actions"] & {
    /** V170 A5: the value the dialog was opened with; null = closed. */
    nextStepEditDraft: NextStepEditHostProps["opened"] | null;
    nextStepEditLiveRef: NextStepEditHostProps["liveRef"];
  };

type ProjectEditBoundaryProps = Pick<
  ProjectEditHostProps,
  | "canSetProjectWeeklyFocus"
  | "closeProjectEditDialog"
  | "projectEditSaving"
  | "requestProjectDeletion"
> & {
  /** V170 A5: the value the dialog was opened with; null = closed. */
  projectEditDraft: ProjectEditHostProps["opened"] | null;
  saveProjectEdit: ProjectEditHostProps["onSave"];
  projectEditIsDirtyRef: ProjectEditHostProps["isDirtyRef"];
};

type CompletionPromptBoundaryProps = Omit<
  CompletionFollowupDialogProps,
  "exitProps" | "completionPrompt"
>;

type DropBoundaryProps = Pick<DropRegisterHostProps, "groupNames" | "overlayPages"> & {
  /** V170 A3: the value the dialog was opened with; null = closed. */
  dropOpening: DropRegisterHostProps["opening"] | null;
  setDropOpening: (next: DropRegisterHostProps["opening"] | null) => void;
  persistConfig: DropRegisterHostProps["persistConfig"];
  refreshButtonIcon: DropRegisterHostProps["refreshButtonIcon"];
};

type SoftwareResetBoundaryProps = {
  closeSoftwareResetChoice: () => void;
  continueSoftwareReset: (withBackup: boolean) => Promise<void>;
  softwareResetChoiceBusy: boolean;
  softwareResetChoiceOpen: boolean;
  softwareResetProgressRef: ComponentProps<typeof SoftwareResetProgressDialog>["progressRef"];
};

type SearchBoundaryProps = {
  searchPaletteInputs: SearchPaletteHostProps["inputs"];
  searchOpenRef: SearchPaletteHostProps["searchOpenRef"];
};

type HelpAndEarlyStopBoundaryProps = {
  earlyStop: EarlyStop;
  earlyStopSaving: boolean;
  helpGuideOpen: boolean;
  resolveEarlyStop: (complete: boolean) => Promise<boolean>;
  togglePause: ComponentProps<typeof ExpandedTimerOverlay>["onPause"];
};

type Props = SettingsBoundaryProps &
  ManualSessionBoundaryProps &
  SessionEditBoundaryProps &
  TimerBoundaryProps &
  ConfirmBoundaryProps &
  ImportBoundaryProps &
  InboxAddBoundaryProps &
  InboxEditBoundaryProps &
  TodayPickerBoundaryProps &
  GroupBoundaryProps &
  ButtonEditBoundaryProps &
  CompletionNextStepBoundaryProps &
  NextStepEditBoundaryProps &
  ProjectEditBoundaryProps &
  CompletionPromptBoundaryProps &
  DropBoundaryProps &
  SoftwareResetBoundaryProps &
  SearchBoundaryProps &
  HelpAndEarlyStopBoundaryProps;

// V165 (C5): the surfaces below keep the document order they had in App.tsx.
// ConfirmDialog closes on Escape only while it is the last aria-modal dialog in the DOM, so the
// confirm block stays after every dialog that can open it, and before the import surface.
export function DashboardModals(props: Props) {
  probeRender("DashboardModals");
  const {
    confirmDialog,
    searchPaletteInputs,
    searchOpenRef,
    onCancel,
    config,
    importDialogOpen,
    importInitialError,
    importInitialText,
    closeImportDialog,
    handleImported,
    showToast,
    inboxAddOpen,
    inboxAddTextLiveRef,
    inboxAddError,
    inboxAddProjectId,
    inboxAddSaving,
    closeInboxAddDialog,
    setInboxAddError,
    setInboxAddProjectId,
    addInboxItem,
    inboxEditingIndex,
    inboxEditDraft,
    inboxEditProjectId,
    inboxEditButtonIds,
    inboxEditInstructionPath,
    inboxEditInstructionOpenOnStart,
    instructionChoices,
    instructionChoicesError,
    instructionChoicesLoading,
    overlayPages,
    projectSelectableButtons,
    renderButtonIcon,
    inboxEditTextLiveRef,
    setInboxEditProjectId,
    setInboxEditButtonIds,
    setInboxEditInstructionPath,
    setInboxEditInstructionOpenOnStart,
    refreshInstructionChoices,
    closeInboxEditDialog,
    commitInboxEdit,
    sourceEditSaving,
    buttonsById,
    closeNextStepEditDialog,
    missingButtonIds,
    missingInstructionProjectIds,
    nextStepEditDraft,
    nextStepOpenMenuOpen,
    nextStepOpenPicker,
    numberInputDragging,
    projectNextStepSuggestions,
    nextStepEditLiveRef,
    setNextStepOpenMenuOpen,
    setNextStepOpenPicker,
    cancelNumberInputDrag,
    chooseLegacyNextStepSettings,
    finishNumberInputDrag,
    saveNextStepEdit,
    selectNextStepDecisionMode,
    selectNextStepProject,
    selectPromotedWishlist,
    startNumberInputDrag,
    updateNumberInputDrag,
    todayPickerOpen,
    todayPickerDraftItems,
    todayPickerDragIndex,
    todayPickerFilter,
    todayPickerPills,
    todayPickerQuickProject,
    quickTextLiveRef,
    todayPickerSaving,
    todayPickerVisibleNextSteps,
    todayPickerVisibleWishlist,
    setTodayPickerFilter,
    addTodayPickerQuickWish,
    requestCloseTodayPicker,
    saveTodayPickerDraft,
    activeTimer,
    chooseTodayCandidate,
    moveTodayPickerItem,
    projectsById,
    removeTodayPickerDraftItem,
    setTodayPickerDragIndex,
    todayPickerCandidateSelected,
    settingsDraft,
    settingsLiveRef,
    settingsSection,
    dailyActivityCopying,
    instructionSettingsBusy,
    shortcutRecordingField,
    softwareResetStage,
    testProfile,
    beginShortcutRecording,
    finishShortcutRecording,
    requestCloseSettings,
    saveSettingsCenter,
    setHelpGuideOpen,
    setSettingsSection,
    addInstructionFolder,
    chooseBackupFolder,
    chooseBackupZipForRestore,
    copyTodayActivityLog,
    openBackupFolder,
    openRuntimeDataFolder,
    reloadInstructionList,
    removeInstructionFolder,
    requestClearBackupFolder,
    requestIconCacheRegeneration,
    requestInstructionWindowPositionReset,
    requestMiniWindowPositionReset,
    requestSoftwareReset,
    requestTaskReset,
    dropOpening,
    groupNames,
    persistConfig,
    refreshButtonIcon,
    setDropOpening,
    helpGuideOpen,
    earlyStop,
    earlyStopSaving,
    resolveEarlyStop,
    expandedTimerOpen,
    completionPrompt,
    expandedTimerProject,
    idleTimerMinutes,
    startExpandedTimer,
    setExpandedTimerOpen,
    expandTimerButtonRef,
    finishActiveTimer,
    toggleMiniMode,
    togglePause,
    expandedTimerPlanLabel,
    completionFollowup,
    completionFollowupChoice,
    setCompletionFollowupChoice,
    setCompletionFollowup,
    configRef,
    openNextStepEditor,
    promoteInboxToNextStep,
    completionProject,
    completionCanEditResume,
    completionExtendDraft,
    completionExtendMinutes,
    completionResumeSaving,
    timerResumeDraft,
    setCompletionExtendDraft,
    setTimerResumeDraft,
    continueCompletedTimer,
    submitCompletedTimer,
    manualSessionDraft,
    setManualSessionDraft,
    saveManualSession,
    sessionEditDraft,
    setSessionEditDraft,
    saveSessionEdit,
    projectEditDraft,
    projectEditSaving,
    projectEditIsDirtyRef,
    canSetProjectWeeklyFocus,
    closeProjectEditDialog,
    requestProjectDeletion,
    saveProjectEdit,
    groupDraft,
    setGroupDraft,
    confirmGroupAddition,
    groupRenameDraft,
    setGroupRenameDraft,
    confirmGroupRename,
    actionDragId,
    buttonEditDraft,
    buttonEditRequestCloseRef,
    requestDiscardConfirmation,
    saveButtonEdit,
    setActionDragId,
    setButtonEditDraft,
    softwareResetChoiceOpen,
    softwareResetChoiceBusy,
    closeSoftwareResetChoice,
    continueSoftwareReset,
    softwareResetProgressRef,
  } = props;
  return (
    <>
      <AnimatePresence initial={false}>
        {inboxEditingIndex !== null && config.inbox[inboxEditingIndex] && (
          <ExitPresence key="inbox-edit">
            {(_exiting, exitProps) => (
              <InboxEditHost
                exitProps={exitProps}
                config={config}
                openedText={inboxEditDraft}
                textLiveRef={inboxEditTextLiveRef}
                inboxEditProjectId={inboxEditProjectId}
                inboxEditButtonIds={inboxEditButtonIds}
                inboxEditInstructionPath={inboxEditInstructionPath}
                inboxEditInstructionOpenOnStart={inboxEditInstructionOpenOnStart}
                instructionChoices={instructionChoices}
                instructionChoicesError={instructionChoicesError}
                instructionChoicesLoading={instructionChoicesLoading}
                overlayPages={overlayPages}
                projectSelectableButtons={projectSelectableButtons}
                renderButtonIcon={renderButtonIcon}
                setInboxEditProjectId={setInboxEditProjectId}
                setInboxEditButtonIds={setInboxEditButtonIds}
                setInboxEditInstructionPath={setInboxEditInstructionPath}
                setInboxEditInstructionOpenOnStart={setInboxEditInstructionOpenOnStart}
                refreshInstructionChoices={refreshInstructionChoices}
                closeInboxEditDialog={closeInboxEditDialog}
                commitInboxEdit={commitInboxEdit}
                sourceEditSaving={sourceEditSaving}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {todayPickerOpen && (
          <LazyDialog key="today-picker">
            {(_exiting, exitProps) => (
              <TodayPickerHost
                exitProps={exitProps}
                quickTextLiveRef={quickTextLiveRef}
                todayPickerDraftItems={todayPickerDraftItems}
                todayPickerDragIndex={todayPickerDragIndex}
                todayPickerFilter={todayPickerFilter}
                todayPickerPills={todayPickerPills}
                todayPickerQuickProject={todayPickerQuickProject}
                todayPickerSaving={todayPickerSaving}
                todayPickerVisibleNextSteps={todayPickerVisibleNextSteps}
                todayPickerVisibleWishlist={todayPickerVisibleWishlist}
                setTodayPickerFilter={setTodayPickerFilter}
                addTodayPickerQuickWish={addTodayPickerQuickWish}
                requestCloseTodayPicker={requestCloseTodayPicker}
                rows={{
                  activeTimer,
                  chooseTodayCandidate,
                  moveTodayPickerItem,
                  projectsById,
                  removeTodayPickerDraftItem,
                  setTodayPickerDragIndex,
                  todayPickerCandidateSelected,
                }}
                saveTodayPickerDraft={saveTodayPickerDraft}
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {groupDraft !== null && (
          <ExitPresence key="group-add">
            {(_exiting, exitProps) => (
              <GroupNameHost
                exitProps={exitProps}
                mode="add"
                onCancel={() => setGroupDraft(null)}
                onConfirm={confirmGroupAddition}
                opened={groupDraft}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {groupRenameDraft && (
          <ExitPresence key="group-rename">
            {(_exiting, exitProps) => (
              <GroupNameHost
                exitProps={exitProps}
                mode="rename"
                onCancel={() => setGroupRenameDraft(null)}
                onConfirm={(to) => confirmGroupRename({ ...groupRenameDraft, to })}
                opened={groupRenameDraft.to}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {settingsDraft && (
          <LazyDialog key="settings">
            {(_exiting, exitProps) => (
              <SettingsHost
                exitProps={exitProps}
                config={config}
                opened={settingsDraft}
                liveRef={settingsLiveRef}
                data={{
                  dailyActivityCopying,
                  instructionSettingsBusy,
                  numberInputDragging,
                  settingsSection,
                  shortcutRecordingField,
                  softwareResetStage,
                  testProfile,
                }}
                actions={{
                  beginShortcutRecording,
                  cancelNumberInputDrag,
                  finishNumberInputDrag,
                  finishShortcutRecording,
                  requestCloseSettings,
                  saveSettingsCenter,
                  setHelpGuideOpen,
                  setSettingsSection,
                  showToast,
                  startNumberInputDrag,
                  updateNumberInputDrag,
                }}
                maintenance={{
                  addInstructionFolder,
                  chooseBackupFolder,
                  chooseBackupZipForRestore,
                  copyTodayActivityLog,
                  openBackupFolder,
                  openRuntimeDataFolder,
                  reloadInstructionList,
                  removeInstructionFolder,
                  requestClearBackupFolder,
                  requestIconCacheRegeneration,
                  requestInstructionWindowPositionReset,
                  requestMiniWindowPositionReset,
                  requestSoftwareReset,
                  requestTaskReset,
                }}
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {manualSessionDraft && (
          <ExitPresence key="manual-session">
            {(_exiting, exitProps) => (
              <ManualSessionDialogHost
                exitProps={exitProps}
                opened={manualSessionDraft}
                onCancel={() => setManualSessionDraft(null)}
                onSave={saveManualSession}
                projects={config.projects}
                projectsById={projectsById}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {sessionEditDraft && (
          <ExitPresence key="session-edit">
            {(_exiting, exitProps) => (
              <SessionEditDialogHost
                exitProps={exitProps}
                opened={sessionEditDraft}
                onCancel={() => setSessionEditDraft(null)}
                onSave={saveSessionEdit}
                projects={config.projects}
                projectsById={projectsById}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {buttonEditDraft && (
          <LazyDialog key="button-edit">
            {(_exiting, exitProps) => (
              <ButtonEditHost
                exitProps={exitProps}
                actionDragId={actionDragId}
                opened={buttonEditDraft}
                groupNames={groupNames}
                onClose={() => setButtonEditDraft(null)}
                onSave={saveButtonEdit}
                overlayPages={overlayPages}
                requestCloseRef={buttonEditRequestCloseRef}
                requestDiscardConfirmation={requestDiscardConfirmation}
                setActionDragId={setActionDragId}
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {inboxAddOpen && (
          <ExitPresence key="inbox-add">
            {(_exiting, exitProps) => (
              <InboxAddHost
                exitProps={exitProps}
                error={inboxAddError}
                onClose={() => closeInboxAddDialog()}
                onTyped={() => {
                  if (inboxAddError) setInboxAddError(null);
                }}
                textLiveRef={inboxAddTextLiveRef}
                onProjectIdChange={setInboxAddProjectId}
                onSubmit={() => void addInboxItem()}
                projectId={inboxAddProjectId}
                projects={config.projects}
                saving={inboxAddSaving}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {completionFollowup?.source.kind === "nextStep" && (
          <ExitPresence key="completion-next-step">
            {(_exiting, exitProps) => (
              <CompletionNextStepDialog
                actions={{
                  openNextStepEditor,
                  projectSelectableButtons,
                  promoteInboxToNextStep,
                  showToast,
                }}
                choice={completionFollowupChoice}
                config={config}
                configRef={configRef}
                exitProps={exitProps}
                followup={completionFollowup}
                setChoice={setCompletionFollowupChoice}
                setFollowup={setCompletionFollowup}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {nextStepEditDraft && (
          <ExitPresence key="next-step-edit">
            {(_exiting, exitProps) => (
              <NextStepEditHost
                exitProps={exitProps}
                config={config}
                opened={nextStepEditDraft}
                liveRef={nextStepEditLiveRef}
                draft={{
                  nextStepOpenMenuOpen,
                  nextStepOpenPicker,
                }}
                data={{
                  buttonsById,
                  instructionChoices,
                  instructionChoicesError,
                  instructionChoicesLoading,
                  missingButtonIds,
                  missingInstructionProjectIds,
                  numberInputDragging,
                  overlayPages,
                  projectNextStepSuggestions,
                  projectSelectableButtons,
                  sourceEditSaving,
                }}
                actions={{
                  cancelNumberInputDrag,
                  chooseLegacyNextStepSettings,
                  closeNextStepEditDialog,
                  finishNumberInputDrag,
                  refreshInstructionChoices,
                  renderButtonIcon,
                  saveNextStepEdit,
                  selectNextStepDecisionMode,
                  selectNextStepProject,
                  selectPromotedWishlist,
                  setNextStepOpenMenuOpen,
                  setNextStepOpenPicker,
                  startNumberInputDrag,
                  updateNumberInputDrag,
                }}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {projectEditDraft && (
          <ExitPresence key="project-edit">
            {(_exiting, exitProps) => (
              <ProjectEditHost
                exitProps={exitProps}
                config={config}
                opened={projectEditDraft}
                projectEditSaving={projectEditSaving}
                canSetProjectWeeklyFocus={canSetProjectWeeklyFocus}
                closeProjectEditDialog={closeProjectEditDialog}
                isDirtyRef={projectEditIsDirtyRef}
                requestProjectDeletion={requestProjectDeletion}
                onSave={saveProjectEdit}
                nextStepData={{
                  buttonsById,
                  instructionChoices,
                  instructionChoicesError,
                  instructionChoicesLoading,
                  missingButtonIds,
                  missingInstructionProjectIds,
                  overlayPages,
                  projectSelectableButtons,
                  refreshInstructionChoices,
                  renderButtonIcon,
                }}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {expandedTimerOpen && (
          <ExitPresence key="expanded-timer">
            {(_exiting, exitProps) => (
              <ExpandedTimerOverlay
                activeTimer={activeTimer}
                idleMinutes={idleTimerMinutes}
                onStart={activeTimer ? undefined : startExpandedTimer}
                exitProps={exitProps}
                complete={Boolean(completionPrompt)}
                identity={expandedTimerProject ? (
                  <ProjectIdentity
                    colorId={expandedTimerProject.colorId}
                    iconId={expandedTimerProject.iconId}
                    compact
                    name={expandedTimerProject.name}
                    projectId={expandedTimerProject.id}
                  />
                ) : undefined}
                label={activeTimer ? timerActionText(activeTimer) : expandedTimerProject?.nextStep?.text ?? "通常タイマー"}
                onClose={() => {
                  setExpandedTimerOpen(false);
                  window.requestAnimationFrame(() =>
                    expandTimerButtonRef.current?.focus({ preventScroll: true }),
                  );
                }}
                onFinish={activeTimer ? () => {
                  setExpandedTimerOpen(false);
                  finishActiveTimer(activeTimer);
                } : undefined}
                onMini={activeTimer || config.settings.miniMode ? () => {
                  setExpandedTimerOpen(false);
                  void toggleMiniMode();
                } : undefined}
                onPause={togglePause}
                paused={activeTimer?.paused ?? false}
                planLabel={expandedTimerPlanLabel}
                status={
                  !activeTimer ? "待機中" : activeTimer.paused
                    ? "一時停止中"
                    : activeTimer.mode === "measure"
                      ? "計測中"
                      : "実行中"
                }
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {completionPrompt && (
          <ExitPresence key="completion-prompt">
            {(_exiting, exitProps) => (
              <CompletionFollowupDialog
                exitProps={exitProps}
                completionPrompt={completionPrompt}
                completionProject={completionProject}
                completionCanEditResume={completionCanEditResume}
                completionExtendDraft={completionExtendDraft}
                completionExtendMinutes={completionExtendMinutes}
                completionResumeSaving={completionResumeSaving}
                timerResumeDraft={timerResumeDraft}
                setCompletionExtendDraft={setCompletionExtendDraft}
                setTimerResumeDraft={setTimerResumeDraft}
                continueCompletedTimer={continueCompletedTimer}
                submitCompletedTimer={submitCompletedTimer}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {dropOpening && (
          <LazyDialog key="drop-register">
            {(_exiting, exitProps) => (
              <DropRegisterHost
                exitProps={exitProps}
                opening={dropOpening}
                config={config}
                persistConfig={persistConfig}
                refreshButtonIcon={refreshButtonIcon}
                showToast={showToast}
                onClose={() => setDropOpening(null)}
                groupNames={groupNames}
                overlayPages={overlayPages}
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {softwareResetChoiceOpen && (
          <ExitPresence key="reset-choice">
            {(_exiting, exitProps) => (
              <SoftwareResetChoiceDialog
                exitProps={exitProps}
                busy={softwareResetChoiceBusy}
                onClose={() => closeSoftwareResetChoice()}
                onContinue={(withBackup) => void continueSoftwareReset(withBackup)}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {confirmDialog && (
          <ExitPresence key="confirm-dialog">
            {(_exiting, exitProps) => (
              <ConfirmDialog {...confirmDialog} onCancel={onCancel} exitProps={exitProps} open />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {softwareResetStage !== "idle" && (
          <ExitPresence key="reset-progress">
            {(_exiting, exitProps) => (
              <SoftwareResetProgressDialog
                exitProps={exitProps}
                progressRef={softwareResetProgressRef}
                stage={softwareResetStage}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <SearchPaletteHost inputs={searchPaletteInputs} searchOpenRef={searchOpenRef} />
      <AnimatePresence initial={false}>
        {helpGuideOpen && (
          <LazyDialog key="help">
            {(_exiting, exitProps) => (
              <HelpGuideDialog
                exitProps={exitProps}
                onClose={() => setHelpGuideOpen(false)}
                onCopyResult={(ok) =>
                  showToast(
                    ok ? "ok" : "error",
                    ok
                      ? "コピーしました"
                      : "コピーできませんでした。テキストを選択してコピーしてください。",
                  )
                }
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {earlyStop && (
          <ExitPresence key="early-stop">
            {(_exiting, exitProps) => (
              <ConfirmDialog
                exitProps={exitProps}
                open
                title="今日の分は完了にしますか？"
                message="ここまでの実行は記録されます。"
                note="Esc で閉じると未完了のまま終了します。"
                finishOnCancel
                confirmLabel="今日の分は完了"
                cancelLabel="未完了のまま終了"
                tone="positive"
                initialFocus="cancel"
                isProcessing={earlyStopSaving}
                onConfirm={() => resolveEarlyStop(true)}
                onCancel={() => {
                  void resolveEarlyStop(false);
                }}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {importDialogOpen && (
          <LazyDialog key="import-dialog" onPendingEscape={closeImportDialog}>
            {(_exiting, exitProps) => (
              <ImportDialog
                exitProps={exitProps}
                config={config}
                initialError={importInitialError}
                initialText={importInitialText}
                onClose={closeImportDialog}
                onImported={handleImported}
                onNotify={showToast}
              />
            )}
          </LazyDialog>
        )}
      </AnimatePresence>
    </>
  );
}
