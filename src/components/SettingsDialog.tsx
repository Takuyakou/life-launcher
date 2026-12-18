import type { Dispatch, MutableRefObject, PointerEvent, SetStateAction } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AppConfig } from "../types";
import { INSTRUCTION_FOLDER_LIMIT } from "../types";
import { executeActions, type TestProfileInfo } from "../tauri";
import { DictionaryTaskbarSetting } from "./DictionaryTaskbarSetting";
import { DEFAULT_EXTEND_TIMER_MINUTES, WEEKLY_FOCUS_LIMIT } from "../constants";
import { SHORTCUT_DRAFT_FIELDS } from "../app/constants";
import {
  type NumberInputDragField,
  type SettingsCenterDraft,
  type SettingsSectionKey,
  type ShortcutDraftField,
} from "../app/dashboardTypes";
import { shortcutValidationMessage } from "../app/helpers";
import { probeRender } from "../app/renderProbe";
import { changedSettingsSections } from "../app/settingsDraftChanges";
import { useDialogDraft, type DialogDraftLink } from "../app/useDialogDraft";
import { findShortcutConflicts, type ShortcutConflict } from "../shortcutConflicts";
import type { useToasts } from "../hooks/useToasts";
import { APP_VERSION } from "../version";
import { ProjectIdentity } from "./ProjectIdentity";
import { SlidingFace } from "./SlidingFace";
import { UiIcon, type UiIconName } from "./UiIcon";
import type { ExitPresenceAttributes } from "./ExitPresence";
import { tip } from "../tooltip/tooltip";

// V163-A1: the Settings dialog, moved out of App.tsx. The inside is the same DOM, text and handlers.

export type SettingsDialogProps = {
  config: AppConfig;
  data: {
    dailyActivityCopying: boolean;
    instructionSettingsBusy: boolean;
    numberInputDragging: NumberInputDragField | null;
    settingsDraft: SettingsCenterDraft;
    settingsSection: SettingsSectionKey;
    shortcutConflicts: ShortcutConflict<ShortcutDraftField>[];
    shortcutRecordingField: ShortcutDraftField | null;
    softwareResetStage: "idle" | "resetting" | "restart";
    testProfile: TestProfileInfo | null;
  };
  actions: {
    beginShortcutRecording: (field: ShortcutDraftField) => void;
    cancelNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
    finishNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
    finishShortcutRecording: () => void;
    requestCloseSettings: () => void;
    saveSettingsCenter: () => void;
    setHelpGuideOpen: Dispatch<SetStateAction<boolean>>;
    setSettingsDraft: Dispatch<SetStateAction<SettingsCenterDraft>>;
    setSettingsSection: Dispatch<SetStateAction<SettingsSectionKey>>;
    showToast: ReturnType<typeof useToasts>["showToast"];
    startNumberInputDrag: (
      event: PointerEvent<HTMLElement>,
      field: NumberInputDragField,
      value: number,
    ) => void;
    updateNumberInputDrag: (event: PointerEvent<HTMLElement>) => void;
  };
  maintenance: {
    addInstructionFolder: () => void;
    chooseBackupFolder: () => void;
    chooseBackupZipForRestore: () => void;
    copyTodayActivityLog: () => void;
    openBackupFolder: () => void;
    openRuntimeDataFolder: () => void;
    reloadInstructionList: () => void;
    removeInstructionFolder: (path: string) => void;
    requestClearBackupFolder: () => void;
    requestIconCacheRegeneration: () => void;
    requestInstructionWindowPositionReset: () => void;
    requestMiniWindowPositionReset: () => void;
    requestSoftwareReset: () => void;
    /** V165 PR 3.8: empties the tasks and keeps the sidebar, dictionary, settings and records. */
    requestTaskReset: () => void;
  };
  /** V164 (E1): attributes for the close motion; the backdrop is removed when it ends. */
  exitProps?: ExitPresenceAttributes;
};

function MaintenanceAction({
  icon,
  label,
  detail,
  disabled,
  onClick,
}: {
  icon: UiIconName;
  label: string;
  detail: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const description = useId();
  return (
    <button
      type="button"
      className="secondaryButton settingsButton--neutral maintenanceAction"
      aria-label={label}
      aria-describedby={description}
      disabled={disabled}
      onClick={onClick}
    >
      <span>
        <UiIcon name={icon} size={16} />
        {label}
      </span>
      <small id={description}>{detail}</small>
    </button>
  );
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { actions, config, data, exitProps, maintenance } = props;
  const {
    dailyActivityCopying,
    instructionSettingsBusy,
    numberInputDragging,
    settingsDraft,
    settingsSection,
    shortcutConflicts,
    shortcutRecordingField,
    softwareResetStage,
    testProfile,
  } = data;
  const {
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
  } = actions;
  const {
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
  } = maintenance;

  // V165 PR 2.6: the save button is only emphasised and enabled while the draft differs from the
  // saved settings. Recording a shortcut keeps it disabled even then.
  const changed = changedSettingsSections(config, settingsDraft);
  const settingsHaveUnsavedChanges = Object.values(changed).some(Boolean);
  const saveDisabled = Boolean(shortcutRecordingField) || !settingsHaveUnsavedChanges;

  // V165 PR 2.6: the section is the real scroll container. The bottom fade is only shown while
  // there is more below, so a half-visible last row reads as "scroll for more", not as the end.
  const sectionsRef = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  const syncScrollFade = useCallback(() => {
    const section = sectionsRef.current?.querySelector<HTMLElement>(
      ".settingsSection:not(.settingsSection--hidden)",
    );
    setMoreBelow(
      Boolean(section && section.scrollTop + section.clientHeight < section.scrollHeight - 1),
    );
  }, []);

  useEffect(() => {
    const section = sectionsRef.current?.querySelector<HTMLElement>(
      ".settingsSection:not(.settingsSection--hidden)",
    );
    syncScrollFade();
    if (!section) return;
    section.addEventListener("scroll", syncScrollFade, { passive: true });
    const observer = new ResizeObserver(syncScrollFade);
    observer.observe(section);
    for (const child of section.children) observer.observe(child);
    return () => {
      observer.disconnect();
      section.removeEventListener("scroll", syncScrollFade);
    };
  }, [settingsSection, syncScrollFade]);

  return (
    <div className="modalBackdrop" role="presentation" {...exitProps}>
      <div aria-hidden="true" className="modalDragBand" data-tauri-drag-region="" />
      <section
        aria-label="設定"
        aria-modal="true"
        className="dropDialog settingsDialog"
        role="dialog"
        tabIndex={-1}
      >
        <div className="modalTitleRow">
          <h2>
            <UiIcon name="settings" size={20} />
            設定
          </h2>
          {settingsHaveUnsavedChanges && <span className="settingsUnsaved">未保存の変更あり</span>}
          <button
            aria-label="設定を閉じる"
            className="iconButton"
            onClick={requestCloseSettings}
            {...tip("閉じる")}
            type="button"
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <div className="settingsTabs" role="tablist" aria-label="設定カテゴリ">
          {(
            [
              ["basic", "基本", "list"],
              ["shortcuts", "ショートカット", "grid"],
              ["instructions", "手順書", "book"],
              ["backup", "バックアップ", "folder"],
              ["maintenance", "メンテナンス", "refresh"],
            ] as const
          ).map(([key, label, icon]) => (
            <button
              aria-selected={settingsSection === key}
              aria-description={changed[key] ? "未保存の変更あり" : undefined}
              data-changed={changed[key] || undefined}
              className={
                settingsSection === key ? "settingsTab settingsTab--active" : "settingsTab"
              }
              key={key}
              onClick={() => {
                if (shortcutRecordingField) {
                  void finishShortcutRecording();
                }
                setSettingsSection(key as SettingsSectionKey);
              }}
              role="tab"
              type="button"
            >
              {settingsSection === key && (
                <SlidingFace className="settingsTabFace" layoutId="settings-tab-face" />
              )}
              <span className="settingsTabLabel">
                <UiIcon name={icon} size={16} />
                {label}
              </span>
            </button>
          ))}
        </div>

        <div
          className={moreBelow ? "settingsSections settingsSections--more" : "settingsSections"}
          ref={sectionsRef}
        >
          <div
            className={
              settingsSection === "basic"
                ? "settingsSection app-scrollbar"
                : "settingsSection settingsSection--hidden app-scrollbar"
            }
          >
            <div className="settingsGuideRow">
              <div>
                <h3>タイマー</h3>
                <p>上下ドラッグでも変更できます</p>
              </div>
              <button
                className="secondaryButton settingsGuideButton"
                onClick={() => setHelpGuideOpen(true)}
                type="button"
              >
                <UiIcon name="help" size={16} />
                使い方を開く
              </button>
            </div>
            <div className="settingsGrid settingsGrid--timers">
              <label
                className={
                  numberInputDragging === "settingsShort"
                    ? "fieldStack fieldStack--numberDrag fieldStack--numberDragging"
                    : "fieldStack fieldStack--numberDrag"
                }
                onPointerCancel={cancelNumberInputDrag}
                onLostPointerCapture={cancelNumberInputDrag}
                onPointerDown={(event) =>
                  startNumberInputDrag(
                    event,
                    "settingsShort",
                    Number.parseInt(settingsDraft.shortTimerMinutes, 10) || 5,
                  )
                }
                onPointerMove={updateNumberInputDrag}
                onPointerUp={finishNumberInputDrag}
                {...tip("上下にドラッグして分数を調整")}
              >
                <span>
                  <UiIcon name="bolt" size={16} />
                  短時間
                </span>
                <span className="numberDragInput">
                  <input
                    autoComplete="off"
                    aria-label="短時間タイマー分数"
                    className="textInput"
                    max={240}
                    min={1}
                    onChange={(event) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        shortTimerMinutes: event.target.value,
                      })
                    }
                    type="number"
                    value={settingsDraft.shortTimerMinutes}
                  />
                  <span aria-hidden="true" className="numberDragAffordance" />
                </span>
              </label>
              <label
                className={
                  numberInputDragging === "settingsDefault"
                    ? "fieldStack fieldStack--numberDrag fieldStack--numberDragging"
                    : "fieldStack fieldStack--numberDrag"
                }
                onPointerCancel={cancelNumberInputDrag}
                onLostPointerCapture={cancelNumberInputDrag}
                onPointerDown={(event) =>
                  startNumberInputDrag(
                    event,
                    "settingsDefault",
                    Number.parseInt(settingsDraft.defaultTimerMinutes, 10) || 25,
                  )
                }
                onPointerMove={updateNumberInputDrag}
                onPointerUp={finishNumberInputDrag}
                {...tip("上下にドラッグして分数を調整")}
              >
                <span>
                  <UiIcon name="clock" size={16} />
                  通常
                </span>
                <span className="numberDragInput">
                  <input
                    autoComplete="off"
                    aria-label="通常タイマー分数"
                    className="textInput"
                    max={240}
                    min={1}
                    onChange={(event) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultTimerMinutes: event.target.value,
                      })
                    }
                    type="number"
                    value={settingsDraft.defaultTimerMinutes}
                  />
                  <span aria-hidden="true" className="numberDragAffordance" />
                </span>
              </label>
              <label
                className={
                  numberInputDragging === "settingsExtend"
                    ? "fieldStack fieldStack--numberDrag fieldStack--numberDragging"
                    : "fieldStack fieldStack--numberDrag"
                }
                onPointerCancel={cancelNumberInputDrag}
                onLostPointerCapture={cancelNumberInputDrag}
                onPointerDown={(event) =>
                  startNumberInputDrag(
                    event,
                    "settingsExtend",
                    Number.parseInt(settingsDraft.extendTimerMinutes, 10) ||
                      DEFAULT_EXTEND_TIMER_MINUTES,
                  )
                }
                onPointerMove={updateNumberInputDrag}
                onPointerUp={finishNumberInputDrag}
                {...tip("上下にドラッグして分数を調整")}
              >
                <span>
                  <UiIcon name="add" size={16} />
                  延長
                </span>
                <span className="numberDragInput">
                  <input
                    autoComplete="off"
                    aria-label="延長タイマー分数"
                    className="textInput"
                    max={240}
                    min={1}
                    onChange={(event) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        extendTimerMinutes: event.target.value,
                      })
                    }
                    type="number"
                    value={settingsDraft.extendTimerMinutes}
                  />
                  <span aria-hidden="true" className="numberDragAffordance" />
                </span>
              </label>
              <label
                className={
                  numberInputDragging === "settingsDayStart"
                    ? "fieldStack fieldStack--numberDrag fieldStack--numberDragging"
                    : "fieldStack fieldStack--numberDrag"
                }
                onPointerCancel={cancelNumberInputDrag}
                onLostPointerCapture={cancelNumberInputDrag}
                onPointerDown={(event) =>
                  startNumberInputDrag(
                    event,
                    "settingsDayStart",
                    Number.parseInt(settingsDraft.dayStartHour, 10) || 0,
                  )
                }
                onPointerMove={updateNumberInputDrag}
                onPointerUp={finishNumberInputDrag}
                {...tip("上下にドラッグして時刻を調整")}
              >
                <span>
                  <UiIcon name="clock" size={16} />
                  日付切替時刻
                </span>
                <span className="numberDragInput">
                  <input
                    autoComplete="off"
                    className="textInput"
                    max={23}
                    min={0}
                    onChange={(event) =>
                      setSettingsDraft({ ...settingsDraft, dayStartHour: event.target.value })
                    }
                    type="number"
                    value={settingsDraft.dayStartHour}
                  />
                  <span aria-hidden="true" className="numberDragUnit">
                    時
                  </span>
                  <span aria-hidden="true" className="numberDragAffordance" />
                </span>
              </label>
            </div>
            <h3>表示と起動</h3>
            <div className="settingsToggleGrid">
              <label className="settingsToggle">
                <input
                  checked={settingsDraft.alwaysOnTop}
                  onChange={(event) =>
                    setSettingsDraft({ ...settingsDraft, alwaysOnTop: event.target.checked })
                  }
                  type="checkbox"
                />
                <span>
                  <UiIcon name="pin" size={16} />
                  常に手前
                </span>
              </label>
              <label className="settingsToggle">
                <input
                  checked={settingsDraft.autoStart}
                  onChange={(event) =>
                    setSettingsDraft({ ...settingsDraft, autoStart: event.target.checked })
                  }
                  type="checkbox"
                />
                <span>
                  <UiIcon name="power" size={16} />
                  Windows自動起動
                </span>
                {testProfile?.testProfile && (
                  <small className="settingsNote">
                    テスト用の起動では、自動起動に登録しません（設定の値だけ保存します）
                  </small>
                )}
              </label>
              <label className="settingsToggle">
                <input
                  checked={settingsDraft.miniMode}
                  onChange={(event) =>
                    setSettingsDraft({ ...settingsDraft, miniMode: event.target.checked })
                  }
                  type="checkbox"
                />
                <span>
                  <UiIcon name="miniMode" size={16} />
                  ミニタイマーを使う
                </span>
              </label>
              <label className="settingsToggle settingsToggle--wide">
                <input
                  checked={settingsDraft.restartShortFirst}
                  onChange={(event) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      restartShortFirst: event.target.checked,
                    })
                  }
                  type="checkbox"
                />
                <span>
                  <UiIcon name="bolt" size={16} />
                  長く空いたプロジェクトでは短時間開始を優先表示する
                </span>
              </label>
            </div>
            <section className="settingsDisplay" aria-labelledby="settings-display-title">
              <h4 id="settings-display-title">表示</h4>
              <fieldset className="settingsDisplayFieldset">
                <legend>メイン表示サイズ</legend>
                <div className="settingsDisplayChoices">
                  {(["standard", "large", "xlarge"] as const).map((size) => (
                    <label key={size}>
                      <input
                        checked={settingsDraft.mainDisplaySize === size}
                        name="main-display-size"
                        onChange={() =>
                          setSettingsDraft({ ...settingsDraft, mainDisplaySize: size })
                        }
                        type="radio"
                        value={size}
                      />
                      <span>{size === "standard" ? "標準" : size === "large" ? "大" : "特大"}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p>メイン画面の文字・カード・操作部の大きさを変更します。</p>
            </section>
            <section className="settingsWeeklyFocus" aria-labelledby="settings-weekly-focus-title">
              <div className="settingsWeeklyFocusHeading">
                <div>
                  <h4 id="settings-weekly-focus-title">今週の重点</h4>
                  <p>今やる一手で優先するプロジェクトを最大3件選びます。</p>
                </div>
                <span>
                  {settingsDraft.weeklyFocusProjectIds.length}/{WEEKLY_FOCUS_LIMIT}
                </span>
              </div>
              {config.projects.length > 0 ? (
                <div className="weeklyFocusChecklist settingsWeeklyFocusChecklist">
                  {config.projects.map((project) => {
                    const checked = settingsDraft.weeklyFocusProjectIds.includes(project.id);
                    return (
                      <label key={project.id}>
                        <input
                          aria-label={`${project.name}を今週の重点にする`}
                          checked={checked}
                          disabled={
                            !checked &&
                            settingsDraft.weeklyFocusProjectIds.length >= WEEKLY_FOCUS_LIMIT
                          }
                          onChange={(event) => {
                            const nextIds = event.target.checked
                              ? [...settingsDraft.weeklyFocusProjectIds, project.id]
                              : settingsDraft.weeklyFocusProjectIds.filter(
                                  (projectId) => projectId !== project.id,
                                );
                            setSettingsDraft({
                              ...settingsDraft,
                              weeklyFocusProjectIds: nextIds,
                            });
                          }}
                          type="checkbox"
                        />
                        <ProjectIdentity
                          colorId={project.colorId}
                          iconId={project.iconId}
                          compact
                          name={project.name}
                          projectId={project.id}
                        />
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="quietText">プロジェクトを追加すると選択できます。</p>
              )}
            </section>
          </div>

          <div
            className={
              settingsSection === "shortcuts"
                ? "settingsSection app-scrollbar"
                : "settingsSection settingsSection--hidden app-scrollbar"
            }
          >
            <h3>ショートカットの割り当て</h3>
            {shortcutConflicts.map((conflict) => (
              <p className="shortcutConflictWarning" key={conflict.chord} role="alert">
                {conflict.chord} は{" "}
                {conflict.bindings.map(({ label }) => `「${label}」`).join("・")}
                に設定されています。いずれかを変更してください。
              </p>
            ))}
            <div className="settingsGrid">
              {SHORTCUT_DRAFT_FIELDS.map(({ field, label }) => {
                const value = settingsDraft[field];
                const recording = shortcutRecordingField === field;
                const conflict = shortcutConflicts.find((item) =>
                  item.bindings.some((binding) => binding.field === field),
                );
                const others =
                  conflict?.bindings
                    .filter((binding) => binding.field !== field)
                    .map((binding) => binding.label) ?? [];
                return (
                  <div
                    className={
                      conflict
                        ? "fieldStack shortcutCaptureField shortcutCaptureField--conflict"
                        : "fieldStack shortcutCaptureField"
                    }
                    key={field}
                  >
                    <span>{label}</span>
                    <div
                      className={
                        recording
                          ? "shortcutCaptureControl shortcutCaptureControl--recording"
                          : "shortcutCaptureControl"
                      }
                    >
                      <div aria-live="polite" className="shortcutCaptureValue">
                        <kbd>{recording ? "入力待ち…" : value || "未設定"}</kbd>
                      </div>
                      <button
                        aria-invalid={Boolean(conflict)}
                        aria-pressed={recording}
                        className="secondaryButton shortcutCaptureButton"
                        onClick={() => void beginShortcutRecording(field)}
                        type="button"
                      >
                        {recording ? "待機中" : "登録"}
                      </button>
                      <button
                        aria-label={`${label}のショートカットを解除`}
                        className="shortcutCaptureClear"
                        disabled={!value || recording}
                        onClick={() => setSettingsDraft({ ...settingsDraft, [field]: "" })}
                        {...tip("ショートカットを解除")}
                        type="button"
                      >
                        <UiIcon name="close" size={16} />
                      </button>
                    </div>
                    {(recording || value.trim()) && (
                      <small className="quietText quietText--small">
                        {recording
                          ? "キーの組み合わせを押してください。Escapeで取消"
                          : shortcutValidationMessage(value, others)}
                      </small>
                    )}
                  </div>
                );
              })}
            </div>
            <DictionaryTaskbarSetting />
          </div>

          <div
            className={
              settingsSection === "instructions"
                ? "settingsSection app-scrollbar"
                : "settingsSection settingsSection--hidden app-scrollbar"
            }
          >
            <h3 className="folderCount">
              <span>手順書フォルダ（最大{INSTRUCTION_FOLDER_LIMIT}件）</span>
              <small>
                {settingsDraft.instructionFolders.length} / {INSTRUCTION_FOLDER_LIMIT}
              </small>
            </h3>
            <div className="fieldStack">
              <p className="quietText quietText--small">
                登録したフォルダのファイルを手順書の一覧に表示します。
              </p>
              {settingsDraft.instructionFolders.length > 0 ? (
                <div className="instructionFolderSettingsList">
                  {settingsDraft.instructionFolders.map((folder) => (
                    <div className="instructionFolderSettingsRow" key={folder}>
                      <UiIcon name="folder" size={16} />
                      <span {...tip(folder, { overflow: true })}>{folder}</span>
                      <button
                        className="dangerButton settingsButton--danger"
                        disabled={instructionSettingsBusy}
                        onClick={() => removeInstructionFolder(folder)}
                        type="button"
                      >
                        解除
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="quietText quietText--small">
                  MarkdownまたはTextファイルを置くローカルフォルダを登録してください。
                </p>
              )}
              <button
                className="secondaryButton settingsButton--neutral instructionFolderAddButton"
                disabled={
                  instructionSettingsBusy ||
                  settingsDraft.instructionFolders.length >= INSTRUCTION_FOLDER_LIMIT
                }
                onClick={() => void addInstructionFolder()}
                {...tip(
                  settingsDraft.instructionFolders.length >= INSTRUCTION_FOLDER_LIMIT
                    ? `手順書フォルダは最大${INSTRUCTION_FOLDER_LIMIT}件です`
                    : undefined,
                )}
                type="button"
              >
                ＋ フォルダを追加
              </button>
              <p className="quietText quietText--small">解除しても元のファイルは残ります。</p>
            </div>
          </div>

          <div
            className={
              settingsSection === "backup"
                ? "settingsSection app-scrollbar"
                : "settingsSection settingsSection--hidden app-scrollbar"
            }
          >
            <h3>バックアップ</h3>
            <label className="fieldStack backupSetting">
              <span>保存先フォルダ</span>
              <div className="folderPickerRow">
                <input
                  autoComplete="off"
                  className="textInput"
                  placeholder="未設定"
                  readOnly
                  value={settingsDraft.backupFolder}
                />
                <button
                  className="secondaryButton settingsButton--neutral"
                  onClick={chooseBackupFolder}
                  type="button"
                >
                  選択
                </button>
              </div>
            </label>
            {!settingsDraft.backupFolder && (
              <p className="quietText quietText--small">
                バックアップは未設定です。データ保護のため保存先の設定を推奨します。
              </p>
            )}
            <label className="fieldStack backupSetting">
              <span>保持世代数</span>
              <input
                autoComplete="off"
                className="textInput"
                min={1}
                onChange={(event) =>
                  setSettingsDraft({ ...settingsDraft, backupKeep: event.target.value })
                }
                type="number"
                value={settingsDraft.backupKeep}
              />
            </label>
            <div className="settingsButtonRow">
              <button
                className="dangerButton settingsButton--danger"
                onClick={requestClearBackupFolder}
                type="button"
              >
                バックアップを未設定にする
              </button>
              <div className="restoreSetting">
                <div>
                  <h3>復元</h3>
                  <p className="quietText quietText--small">
                    復元するバックアップのZIPファイルを選択します。
                  </p>
                </div>
                <button
                  className="dangerButton settingsButton--danger"
                  onClick={chooseBackupZipForRestore}
                  type="button"
                >
                  バックアップから復元
                </button>
              </div>
            </div>
          </div>

          <div
            className={
              settingsSection === "maintenance"
                ? "settingsSection app-scrollbar"
                : "settingsSection settingsSection--hidden app-scrollbar"
            }
          >
            <h3>メンテナンス</h3>
            <p className="quietText quietText--small">
              設定の保存は不要です。表示の修復と初期化は、実行前に確認画面が開きます。
            </p>
            <div className="maintenanceGroups">
              <section aria-labelledby="maintenance-data-heading" className="maintenanceGroup">
                <h4 id="maintenance-data-heading">データ・フォルダ</h4>
                <div className="settingsButtonRow maintenanceActions">
                  <MaintenanceAction
                    icon="copy"
                    label={dailyActivityCopying ? "コピー中" : "今日の活動ログをコピー"}
                    detail="今日の記録をクリップボードへ"
                    disabled={dailyActivityCopying}
                    onClick={() => void copyTodayActivityLog()}
                  />
                  <MaintenanceAction
                    icon="folder"
                    label="データフォルダを開く"
                    detail="設定や記録の保存場所を確認"
                    onClick={openRuntimeDataFolder}
                  />
                  <MaintenanceAction
                    icon="folder"
                    label="バックアップフォルダを開く"
                    detail="バックアップの保存場所を確認"
                    onClick={openBackupFolder}
                  />
                </div>
              </section>
              <section aria-labelledby="maintenance-display-heading" className="maintenanceGroup">
                <h4 id="maintenance-display-heading">表示を直す</h4>
                <div className="settingsButtonRow maintenanceActions">
                  <MaintenanceAction
                    icon="grid"
                    label="アイコンを作り直す"
                    detail="画像が古い、表示されないときに"
                    onClick={requestIconCacheRegeneration}
                  />
                  <MaintenanceAction
                    icon="miniMode"
                    label="ミニの位置を戻す"
                    detail="次回はミニを初期位置で開きます"
                    onClick={requestMiniWindowPositionReset}
                  />
                  <MaintenanceAction
                    icon="window"
                    label="手順書の位置を戻す"
                    detail="標準サイズで画面の中央へ"
                    onClick={requestInstructionWindowPositionReset}
                  />
                </div>
              </section>
              <section
                aria-labelledby="maintenance-instructions-heading"
                className="maintenanceGroup"
              >
                <h4 id="maintenance-instructions-heading">手順書</h4>
                <div className="settingsButtonRow maintenanceActions">
                  <MaintenanceAction
                    icon="refresh"
                    label="手順書一覧を再読み込み"
                    detail="追加・移動したファイルを一覧に反映します"
                    onClick={() => void reloadInstructionList()}
                  />
                </div>
              </section>

              <section
                aria-labelledby="maintenance-reset-heading"
                className="maintenanceGroup maintenanceGroup--reset"
              >
                <h4 id="maintenance-reset-heading">初期化</h4>
                <div className="settingsButtonRow maintenanceResetButtons">
                  <div className="maintenanceResetCard">
                    <strong><UiIcon name="list" size={16} />タスクだけを消す</strong>
                    <p id="task-reset-scope">
                      プロジェクト・次の一手・今日の3件・勝利条件・やりたいことを消します。<span>サイドバーのボタン・辞書・設定・記録は残ります。</span>
                    </p>
                    <small id="task-reset-backup">初期化の前に自動でバックアップします。</small>
                    <button
                      aria-describedby="task-reset-scope task-reset-backup"
                      className="dangerButton taskResetButton"
                      disabled={softwareResetStage !== "idle"}
                      onClick={requestTaskReset}
                      type="button"
                    >
                      タスクを初期化
                    </button>
                  </div>
                  <div className="maintenanceResetCard">
                    <strong><UiIcon name="refresh" size={16} />設定・記録も含めて初期化</strong>
                    <p id="software-reset-scope">
                      Life Launcherを初回起動時の状態へ戻します。サイドバーや辞書の登録も消えます。<span>元のファイル・手順書・バックアップは残ります。</span>
                    </p>
                    <small id="software-reset-backup">次の画面でバックアップするか選べます。</small>
                    <button
                      aria-describedby="software-reset-scope software-reset-backup"
                      className="dangerButton softwareResetButton"
                      disabled={softwareResetStage !== "idle"}
                      onClick={requestSoftwareReset}
                      type="button"
                    >
                      ソフトウェアリセット
                    </button>
                  </div>
                </div>
              </section>
            </div>
            <p className="quietText quietText--small settingsVersion">
              <span>
                <img alt="" draggable={false} src="/life-launcher-icon.svg" />
                <strong>Life Launcher</strong>
                バージョン {APP_VERSION}
              </span>
              <button
                className="settingsReleaseLink"
                onClick={() => {
                  void executeActions([
                    {
                      type: "open_url",
                      payload: { url: "https://github.com/Takuyakou/life-launcher/releases" },
                    },
                  ])
                    .then((results) => {
                      if (!results[0]?.ok) {
                        showToast("error", "リリースページを開けませんでした");
                      }
                    })
                    .catch(() => {
                      showToast("error", "リリースページを開けませんでした");
                    });
                }}
                {...tip("https://github.com/Takuyakou/life-launcher/releases")}
                type="button"
              >
                リリースページを開く
                <UiIcon name="external" size={12} />
              </button>
            </p>
          </div>
        </div>

        <div className="dialogActions settingsDialogActions">
          <button
            aria-disabled={saveDisabled}
            className={
              settingsHaveUnsavedChanges
                ? "secondaryButton settingsSaveButton"
                : "secondaryButton settingsSaveButton settingsSaveButton--inactive"
            }
            disabled={saveDisabled}
            onClick={saveSettingsCenter}
            type="button"
          >
            保存
          </button>
          <button
            className="dangerButton settingsCancelButton"
            onClick={requestCloseSettings}
            type="button"
          >
            キャンセル
          </button>
        </div>
      </section>
    </div>
  );
}

// V170 A6: the dialog keeps the draft being edited. App keeps only the value it was opened with
// (also its "open" flag); App's code that reads or changes the draft while the dialog is open (the
// shortcut recording, the number drag, folders, backups, the task reset, saving and closing) goes
// through liveRef. The two values derived from the draft (unsaved changes, shortcut conflicts)
// are worked out here, with the same expressions App and useSettingsAndMaintenance used.
export type SettingsHostProps = Omit<SettingsDialogProps, "data" | "actions"> & {
  opened: SettingsCenterDraft;
  liveRef: MutableRefObject<DialogDraftLink<SettingsCenterDraft> | null>;
  data: Omit<SettingsDialogProps["data"], "settingsDraft" | "shortcutConflicts">;
  actions: Omit<SettingsDialogProps["actions"], "setSettingsDraft">;
};

export function SettingsHost({ opened, liveRef, data, actions, ...rest }: SettingsHostProps) {
  probeRender("SettingsHost");
  const [settingsDraft, setSettingsDraft] = useDialogDraft(opened);
  liveRef.current = { get: () => settingsDraft, update: setSettingsDraft };
  const shortcutConflicts = findShortcutConflicts(
    SHORTCUT_DRAFT_FIELDS.map(({ field, label }) => ({
      field,
      label,
      value: settingsDraft[field],
    })),
  );
  return (
    <SettingsDialog
      {...rest}
      data={{
        ...data,
        settingsDraft,
        shortcutConflicts,
      }}
      actions={{ ...actions, setSettingsDraft }}
    />
  );
}
