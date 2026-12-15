import { DEFAULT_EXTEND_TIMER_MINUTES } from "../constants";
import type { AppConfig } from "../types";
import type { SettingsCenterDraft } from "./dashboardTypes";

/** The tab markers, save button and discard confirmation share this comparison. */
export function changedSettingsSections(config: AppConfig, settingsDraft: SettingsCenterDraft) {
  return {
    basic:
      settingsDraft.mainDisplaySize !== (config.settings.mainDisplaySize ?? "standard") ||
      settingsDraft.defaultTimerMinutes !== String(config.settings.defaultTimerMinutes) ||
      settingsDraft.shortTimerMinutes !== String(config.settings.shortTimerMinutes) ||
      settingsDraft.extendTimerMinutes !==
        String(config.settings.extendTimerMinutes ?? DEFAULT_EXTEND_TIMER_MINUTES) ||
      settingsDraft.dayStartHour !== String(config.settings.dayStartHour) ||
      JSON.stringify([...settingsDraft.weeklyFocusProjectIds].sort()) !==
        JSON.stringify(
          config.projects
            .filter((project) => project.weeklyFocus === true)
            .map((project) => project.id).sort(),
        ) ||
      settingsDraft.alwaysOnTop !== config.settings.alwaysOnTop ||
      settingsDraft.autoStart !== config.settings.autoStart ||
      settingsDraft.miniMode !== config.settings.miniMode ||
      settingsDraft.restartShortFirst !== (config.settings.restartShortFirst ?? true),
    shortcuts:
      settingsDraft.focusHotkey !== (config.settings.focusHotkey ?? "") ||
      settingsDraft.launcherHotkey !== (config.settings.launcherHotkey ?? "") ||
      settingsDraft.miniHotkey !== (config.settings.miniHotkey ?? "") ||
      settingsDraft.instructionHotkey !== (config.settings.instructionHotkey ?? ""),
    instructions:
      JSON.stringify(settingsDraft.instructionFolders) !==
      JSON.stringify(config.settings.instructionFolders),
    backup:
      settingsDraft.backupFolder !== (config.settings.backupFolder ?? "") ||
      settingsDraft.backupKeep !== String(config.settings.backupKeep ?? 30),
    maintenance: false,
  };
}

export function settingsDraftHasChanges(config: AppConfig, settingsDraft: SettingsCenterDraft) {
  return Object.values(changedSettingsSections(config, settingsDraft)).some(Boolean);
}
