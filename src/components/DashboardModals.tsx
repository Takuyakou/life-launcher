import { AnimatePresence } from "motion/react";
import { timerActionText } from "../app/miniWindow";
import { CompletionNextStepDialog } from "./CompletionNextStepDialog";
import type { CompletionNextStepDialogProps } from "./CompletionNextStepDialog";
import { CompletionFollowupDialog } from "./CompletionFollowupDialog";
import type { CompletionFollowupDialogProps } from "./CompletionFollowupDialog";
import { ButtonEditDialog } from "./ButtonEditDialog";
import type { ButtonEditDialogProps } from "./ButtonEditDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { DropRegisterDialog } from "./DropRegisterDialog";
import type { DropRegisterDialogProps } from "./DropRegisterDialog";
import { ExitPresence } from "./ExitPresence";
import { ExpandedTimerOverlay } from "./ExpandedTimerOverlay";
import type { ActiveTimer, CompletionFollowup, TimerCompletionPrompt } from "../app/dashboardTypes";
import type { ConfirmDialogRequest } from "./ConfirmDialog";
import type { EarlyStop } from "../hooks/sharedDeps";
import type { AppConfig, LauncherProject } from "../types";
import type { ComponentProps, Dispatch, RefObject, SetStateAction } from "react";
import { GroupNameDialog } from "./GroupNameDialog";
import { HelpGuideDialog } from "./HelpGuideDialog";
import { ImportDialog } from "./ImportDialog";
import { InboxEditDialog } from "./InboxEditDialog";
import type { InboxEditDialogProps } from "./InboxEditDialog";
import { InboxAddDialog } from "./InboxAddDialog";
import { ManualSessionDialog, SessionEditDialog } from "./SessionDialogs";
import type { ManualSessionDialogProps, SessionEditDialogProps } from "./SessionDialogs";
import { NextStepEditDialog } from "./NextStepEditDialog";
import type { NextStepEditDialogProps } from "./NextStepEditDialog";
import { ProjectEditDialog } from "./ProjectEditDialog";
import type { ProjectEditDialogProps } from "./ProjectEditDialog";
import { ProjectIdentity } from "./ProjectIdentity";
import { SearchPalette } from "./SearchPalette";
import { SettingsDialog } from "./SettingsDialog";
import type { SettingsDialogProps } from "./SettingsDialog";
import {
  SoftwareResetChoiceDialog,
  SoftwareResetProgressDialog,
} from "./SoftwareResetDialogs";
import { TodayPickerDialog } from "./TodayPickerDialog";
import type { TodayPickerDialogProps } from "./TodayPickerDialog";
import { probeRender } from "../app/renderProbe";
// V165 PR 2.6: the Settings and session dialog boundaries are typed from the child components
// themselves, so a prop that stops being passed is a compile error here instead of a dialog that
// silently loses a value. V170 T3: every other dialog has its boundary typed the same way.
type SettingsBoundaryProps = Pick<SettingsDialogProps, "config"> &
  Omit<SettingsDialogProps["data"], "settingsDraft"> &
  SettingsDialogProps["actions"] &
  SettingsDialogProps["maintenance"] & {
    /** Null while the dialog is closed; the gate below reads it. */
    settingsDraft: SettingsDialogProps["data"]["settingsDraft"] | null;
  };

type ManualSessionBoundaryProps = {
  manualSessionDraft: ManualSessionDialogProps["draft"] | null;
  saveManualSession: ManualSessionDialogProps["onSave"];
  setManualSessionDraft: (next: ManualSessionDialogProps["draft"] | null) => void;
};

type SessionEditBoundaryProps = {
  saveSessionEdit: SessionEditDialogProps["onSave"];
  sessionEditDraft: SessionEditDialogProps["draft"] | null;
  setSessionEditDraft: (next: SessionEditDialogProps["draft"] | null) => void;
};

// V165 PR 2.7: the timer / mini window boundary the clock isolation touches. The overlay draws its
// own live clock, so it needs the timer itself and no longer a clock string.
type TimerBoundaryProps = {
  activeTimer: ActiveTimer | null;
  activeTimerProject: LauncherProject | undefined;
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

type InboxAddProps = ComponentProps<typeof InboxAddDialog>;
type InboxAddBoundaryProps = {
  addInboxItem: () => Promise<void>;
  closeInboxAddDialog: () => void;
  inboxAddError: InboxAddProps["error"];
  inboxAddOpen: boolean;
  inboxAddProjectId: InboxAddProps["projectId"];
  inboxAddSaving: boolean;
  inboxDraft: InboxAddProps["draft"];
  setInboxAddError: Dispatch<SetStateAction<string | null>>;
  setInboxAddProjectId: InboxAddProps["onProjectIdChange"];
  setInboxDraft: InboxAddProps["onDraftChange"];
};

type InboxEditBoundaryProps = Omit<InboxEditDialogProps, "exitProps"> & {
  inboxEditingIndex: number | null;
};

type TodayPickerBoundaryProps = Omit<TodayPickerDialogProps, "exitProps" | "rows"> &
  TodayPickerDialogProps["rows"] & {
    todayPickerOpen: boolean;
  };

type GroupNameProps = ComponentProps<typeof GroupNameDialog>;
type GroupBoundaryProps = {
  confirmGroupAddition: GroupNameProps["onConfirm"];
  confirmGroupRename: GroupNameProps["onConfirm"];
  groupDraft: string | null;
  groupRenameDraft: { from: string; to: string } | null;
  setGroupDraft: Dispatch<SetStateAction<string | null>>;
  setGroupRenameDraft: Dispatch<SetStateAction<{ from: string; to: string } | null>>;
};

type ButtonEditBoundaryProps = Omit<ButtonEditDialogProps, "exitProps" | "buttonEditDraft"> & {
  buttonEditDraft: ButtonEditDialogProps["buttonEditDraft"] | null;
};

type CompletionNextStepBoundaryProps = CompletionNextStepDialogProps["actions"] & {
  completionFollowup: CompletionFollowup | null;
  completionFollowupChoice: CompletionNextStepDialogProps["choice"];
  configRef: CompletionNextStepDialogProps["configRef"];
  setCompletionFollowup: CompletionNextStepDialogProps["setFollowup"];
  setCompletionFollowupChoice: CompletionNextStepDialogProps["setChoice"];
};

type NextStepEditBoundaryProps = Omit<NextStepEditDialogProps["draft"], "nextStepEditDraft"> &
  NextStepEditDialogProps["data"] &
  NextStepEditDialogProps["actions"] & {
    nextStepEditDraft: NextStepEditDialogProps["draft"]["nextStepEditDraft"] | null;
  };

type ProjectEditBoundaryProps = Omit<ProjectEditDialogProps, "exitProps" | "projectEditDraft"> & {
  projectEditDraft: ProjectEditDialogProps["projectEditDraft"] | null;
};

type CompletionPromptBoundaryProps = Omit<
  CompletionFollowupDialogProps,
  "exitProps" | "completionPrompt"
>;

type DropBoundaryProps = Omit<DropRegisterDialogProps, "exitProps" | "dropDraft"> & {
  dropDraft: DropRegisterDialogProps["dropDraft"] | null;
};

type SoftwareResetBoundaryProps = {
  closeSoftwareResetChoice: () => void;
  continueSoftwareReset: (withBackup: boolean) => Promise<void>;
  softwareResetChoiceBusy: boolean;
  softwareResetChoiceOpen: boolean;
  softwareResetProgressRef: ComponentProps<typeof SoftwareResetProgressDialog>["progressRef"];
};

type SearchProps = ComponentProps<typeof SearchPalette>;
type SearchBoundaryProps = {
  closeSearchPalette: SearchProps["onClose"];
  runSearchItem: (...args: Parameters<SearchProps["onActivate"]>) => Promise<void>;
  searchBusy: boolean;
  searchOpen: boolean;
  searchQuery: SearchProps["query"];
  searchSections: SearchProps["sections"];
  setSearchQuery: SearchProps["onQueryChange"];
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
    onCancel,
    config,
    importDialogOpen,
    importInitialError,
    importInitialText,
    closeImportDialog,
    handleImported,
    showToast,
    inboxAddOpen,
    inboxDraft,
    inboxAddError,
    inboxAddProjectId,
    inboxAddSaving,
    closeInboxAddDialog,
    setInboxDraft,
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
    setInboxEditDraft,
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
    setNextStepEditDraft,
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
    todayPickerQuickText,
    todayPickerSaving,
    todayPickerVisibleNextSteps,
    todayPickerVisibleWishlist,
    setTodayPickerFilter,
    setTodayPickerQuickText,
    addTodayPickerQuickWish,
    moveTodayPickerItemToIndex,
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
    settingsHaveUnsavedChanges,
    settingsSection,
    dailyActivityCopying,
    instructionSettingsBusy,
    shortcutConflicts,
    shortcutRecordingField,
    softwareResetStage,
    testProfile,
    beginShortcutRecording,
    finishShortcutRecording,
    requestCloseSettings,
    saveSettingsCenter,
    setHelpGuideOpen,
    setSettingsDraft,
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
    dropDraft,
    builderBusy,
    builderKind,
    builderSource,
    confirmDropRegistration,
    groupNames,
    pickBuilderSource,
    setBuilderKind,
    setBuilderLabelTouched,
    setBuilderModeDrafts,
    setDropDraft,
    switchBuilderKind,
    updateBuilderSource,
    helpGuideOpen,
    earlyStop,
    earlyStopSaving,
    resolveEarlyStop,
    searchOpen,
    searchBusy,
    searchQuery,
    searchSections,
    setSearchQuery,
    runSearchItem,
    closeSearchPalette,
    expandedTimerOpen,
    completionPrompt,
    activeTimerProject,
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
    setProjectEditDraft,
    setProjectWeeklyFocus,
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
    moveButtonAction,
    moveButtonActionTo,
    requestCloseButtonEdit,
    saveButtonEdit,
    setActionDragId,
    setButtonEditDraft,
    updateButtonAction,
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
              <InboxEditDialog
                exitProps={exitProps}
                config={config}
                inboxEditDraft={inboxEditDraft}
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
                setInboxEditDraft={setInboxEditDraft}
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
          <ExitPresence key="today-picker">
            {(_exiting, exitProps) => (
              <TodayPickerDialog
                exitProps={exitProps}
                todayPickerDraftItems={todayPickerDraftItems}
                todayPickerDragIndex={todayPickerDragIndex}
                todayPickerFilter={todayPickerFilter}
                todayPickerPills={todayPickerPills}
                todayPickerQuickProject={todayPickerQuickProject}
                todayPickerQuickText={todayPickerQuickText}
                todayPickerSaving={todayPickerSaving}
                todayPickerVisibleNextSteps={todayPickerVisibleNextSteps}
                todayPickerVisibleWishlist={todayPickerVisibleWishlist}
                setTodayPickerFilter={setTodayPickerFilter}
                setTodayPickerQuickText={setTodayPickerQuickText}
                addTodayPickerQuickWish={addTodayPickerQuickWish}
                moveTodayPickerItemToIndex={moveTodayPickerItemToIndex}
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
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {groupDraft !== null && (
          <ExitPresence key="group-add">
            {(_exiting, exitProps) => (
              <GroupNameDialog
                exitProps={exitProps}
                mode="add"
                onCancel={() => setGroupDraft(null)}
                onChange={setGroupDraft}
                onConfirm={confirmGroupAddition}
                value={groupDraft}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {groupRenameDraft && (
          <ExitPresence key="group-rename">
            {(_exiting, exitProps) => (
              <GroupNameDialog
                exitProps={exitProps}
                mode="rename"
                onCancel={() => setGroupRenameDraft(null)}
                onChange={(to) => setGroupRenameDraft({ ...groupRenameDraft, to })}
                onConfirm={confirmGroupRename}
                value={groupRenameDraft.to}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {settingsDraft && (
          <ExitPresence key="settings">
            {(_exiting, exitProps) => (
              <SettingsDialog
                exitProps={exitProps}
                config={config}
                data={{
                  dailyActivityCopying,
                  instructionSettingsBusy,
                  numberInputDragging,
                  settingsDraft,
                  settingsHaveUnsavedChanges,
                  settingsSection,
                  shortcutConflicts,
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
                  setSettingsDraft,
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
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {manualSessionDraft && (
          <ExitPresence key="manual-session">
            {(_exiting, exitProps) => (
              <ManualSessionDialog
                exitProps={exitProps}
                draft={manualSessionDraft}
                onCancel={() => setManualSessionDraft(null)}
                onDraftChange={setManualSessionDraft}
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
              <SessionEditDialog
                exitProps={exitProps}
                draft={sessionEditDraft}
                onCancel={() => setSessionEditDraft(null)}
                onDraftChange={setSessionEditDraft}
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
          <ExitPresence key="button-edit">
            {(_exiting, exitProps) => (
              <ButtonEditDialog
                exitProps={exitProps}
                actionDragId={actionDragId}
                buttonEditDraft={buttonEditDraft}
                groupNames={groupNames}
                moveButtonAction={moveButtonAction}
                moveButtonActionTo={moveButtonActionTo}
                overlayPages={overlayPages}
                requestCloseButtonEdit={requestCloseButtonEdit}
                saveButtonEdit={saveButtonEdit}
                setActionDragId={setActionDragId}
                setButtonEditDraft={setButtonEditDraft}
                updateButtonAction={updateButtonAction}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {inboxAddOpen && (
          <ExitPresence key="inbox-add">
            {(_exiting, exitProps) => (
              <InboxAddDialog
                exitProps={exitProps}
                draft={inboxDraft}
                error={inboxAddError}
                onClose={() => closeInboxAddDialog()}
                onDraftChange={(value) => {
                  setInboxDraft(value);
                  if (inboxAddError) setInboxAddError(null);
                }}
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
              <NextStepEditDialog
                exitProps={exitProps}
                config={config}
                draft={{
                  nextStepEditDraft,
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
                  setNextStepEditDraft,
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
              <ProjectEditDialog
                exitProps={exitProps}
                config={config}
                projectEditDraft={projectEditDraft}
                projectEditSaving={projectEditSaving}
                setProjectEditDraft={setProjectEditDraft}
                setProjectWeeklyFocus={setProjectWeeklyFocus}
                closeProjectEditDialog={closeProjectEditDialog}
                requestProjectDeletion={requestProjectDeletion}
                saveProjectEdit={saveProjectEdit}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {expandedTimerOpen && activeTimer && (
          <ExitPresence key="expanded-timer">
            {(_exiting, exitProps) => (
              <ExpandedTimerOverlay
                activeTimer={activeTimer}
                exitProps={exitProps}
                complete={Boolean(completionPrompt)}
                identity={activeTimerProject ? (
                  <ProjectIdentity
                    colorId={activeTimerProject.colorId}
                    compact
                    name={activeTimerProject.name}
                    projectId={activeTimerProject.id}
                  />
                ) : undefined}
                label={timerActionText(activeTimer)}
                onClose={() => {
                  setExpandedTimerOpen(false);
                  window.requestAnimationFrame(() =>
                    expandTimerButtonRef.current?.focus({ preventScroll: true }),
                  );
                }}
                onFinish={() => {
                  setExpandedTimerOpen(false);
                  finishActiveTimer(activeTimer);
                }}
                onMini={() => {
                  setExpandedTimerOpen(false);
                  void toggleMiniMode();
                }}
                onPause={togglePause}
                paused={activeTimer.paused}
                planLabel={expandedTimerPlanLabel}
                status={
                  activeTimer.paused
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
                config={config}
                completionPrompt={completionPrompt}
                completionProject={completionProject}
                completionCanEditResume={completionCanEditResume}
                completionExtendDraft={completionExtendDraft}
                completionExtendMinutes={completionExtendMinutes}
                completionResumeSaving={completionResumeSaving}
                timerResumeDraft={timerResumeDraft}
                numberInputDragging={numberInputDragging}
                setCompletionExtendDraft={setCompletionExtendDraft}
                setTimerResumeDraft={setTimerResumeDraft}
                cancelNumberInputDrag={cancelNumberInputDrag}
                finishNumberInputDrag={finishNumberInputDrag}
                updateNumberInputDrag={updateNumberInputDrag}
                startNumberInputDrag={startNumberInputDrag}
                continueCompletedTimer={continueCompletedTimer}
                submitCompletedTimer={submitCompletedTimer}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {dropDraft && (
          <ExitPresence key="drop-register">
            {(_exiting, exitProps) => (
              <DropRegisterDialog
                exitProps={exitProps}
                builderBusy={builderBusy}
                builderKind={builderKind}
                builderSource={builderSource}
                confirmDropRegistration={confirmDropRegistration}
                dropDraft={dropDraft}
                groupNames={groupNames}
                overlayPages={overlayPages}
                pickBuilderSource={pickBuilderSource}
                setBuilderKind={setBuilderKind}
                setBuilderLabelTouched={setBuilderLabelTouched}
                setBuilderModeDrafts={setBuilderModeDrafts}
                setDropDraft={setDropDraft}
                switchBuilderKind={switchBuilderKind}
                updateBuilderSource={updateBuilderSource}
              />
            )}
          </ExitPresence>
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
      <AnimatePresence initial={false}>
        {searchOpen && (
          <ExitPresence key="search">
            {(_exiting, exitProps) => (
              <SearchPalette
                exitProps={exitProps}
                busy={searchBusy}
                onActivate={(item, mode) => void runSearchItem(item, mode)}
                onClose={closeSearchPalette}
                onQueryChange={setSearchQuery}
                query={searchQuery}
                sections={searchSections}
              />
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {helpGuideOpen && (
          <ExitPresence key="help">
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
          </ExitPresence>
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
      <ImportDialog
        config={config}
        initialError={importInitialError}
        initialText={importInitialText}
        onClose={closeImportDialog}
        onImported={handleImported}
        onNotify={showToast}
        open={importDialogOpen}
      />
    </>
  );
}
