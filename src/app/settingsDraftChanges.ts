import { DEFAULT_EXTEND_TIMER_MINUTES } from "../constants";
import type { AppConfig } from "../types";
import type { SettingsCenterDraft } from "./dashboardTypes";

/**
 * V170 A6: whether the settings draft differs from the saved settings. The expression is the one
 * useSettingsAndMaintenance kept as `settingsHaveUnsavedChanges`; it moved here so the settings
 * dialog (which now holds the draft) and the close check can both use it.
 */
export function settingsDraftHasChanges(config: AppConfig, settingsDraft: SettingsCenterDraft) {
  return (
    settingsDraft.mainDisplaySize !== (config.settings.mainDisplaySize ?? "standard") ||
    settingsDraft.defaultTimerMinutes !== String(config.settings.defaultTimerMinutes) ||
    settingsDraft.shortTimerMinutes !== String(config.settings.shortTimerMinutes) ||
    settingsDraft.extendTimerMinutes !==
      String(config.settings.extendTimerMinutes ?? DEFAULT_EXTEND_TIMER_MINUTES) ||
    settingsDraft.dayStartHour !== String(config.settings.dayStartHour) ||
    settingsDraft.focusHotkey !== (config.settings.focusHotkey ?? "") ||
    settingsDraft.launcherHotkey !== (config.settings.launcherHotkey ?? "") ||
    settingsDraft.miniHotkey !== (config.settings.miniHotkey ?? "") ||
    settingsDraft.instructionHotkey !== (config.settings.instructionHotkey ?? "") ||
    JSON.stringify(settingsDraft.instructionFolders) !==
      JSON.stringify(config.settings.instructionFolders) ||
    JSON.stringify(settingsDraft.weeklyFocusProjectIds) !==
      JSON.stringify(
        config.projects
          .filter((project) => project.weeklyFocus === true)
          .map((project) => project.id),
      ) ||
    settingsDraft.alwaysOnTop !== config.settings.alwaysOnTop ||
    settingsDraft.autoStart !== config.settings.autoStart ||
    settingsDraft.miniMode !== config.settings.miniMode ||
    settingsDraft.restartShortFirst !== (config.settings.restartShortFirst ?? true) ||
    settingsDraft.backupFolder !== (config.settings.backupFolder ?? "") ||
    settingsDraft.backupKeep !== String(config.settings.backupKeep ?? 30)
  );
}
