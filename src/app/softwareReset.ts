import { GROUP_COLLAPSE_STORAGE_KEY, WEEKLY_REVIEW_SEEN_STORAGE_KEY } from "../constants";
import { SoftwareResetStorageSnapshot } from "../types";
import { loadSoftwareResetRecovery } from "../tauri";

export const SOFTWARE_RESET_TIMER_MESSAGE = "実行中のタイマーを終了してからリセットしてください。";
/** V165 PR 3.8: 「タスクを初期化」 keeps the sidebar, dictionary and settings, so only the Today builder memory goes. */
export const TASK_RESET_TIMER_MESSAGE = "実行中のタイマーを終了してから初期化してください。";
/** v2.0.1 R2 (敵対的レビュー H-11): a restore waits for the timer like the resets. */
export const BACKUP_RESTORE_TIMER_MESSAGE = "実行中のタイマーを終了してから復元してください。";
export const TASK_RESET_STORAGE_KEYS = [
  "life-launcher-v2-rest-v1",
  "life-launcher-today-builder-order",
  "life-launcher-today-builder-dismissed",
] as const;
export const SOFTWARE_RESET_STORAGE_KEYS = [
  "life-launcher-v2-rest-v1",
  "life-launcher-v2-display-v1",
  GROUP_COLLAPSE_STORAGE_KEY,
  WEEKLY_REVIEW_SEEN_STORAGE_KEY,
  "life-launcher-mini-position",
  "life-launcher-today-builder-order",
  "life-launcher-instruction-always-on-top",
  "life-launcher-instruction-last-opened-path",
  "life-launcher-instruction-expanded-folders",
  "life-launcher-instruction-tree-order-v1",
  "life-launcher-instruction-library-v1",
  "life-launcher.dictionary-focus-lock",
  "life-launcher-instruction-focus-lock",
  "life-launcher-today-builder-dismissed",
] as const;

export let softwareResetRecoveryPromise: ReturnType<typeof loadSoftwareResetRecovery> | null = null;

export function getSoftwareResetRecoveryForBoot() {
  softwareResetRecoveryPromise ??= loadSoftwareResetRecovery();
  return softwareResetRecoveryPromise;
}

export function captureSoftwareResetStorage(): SoftwareResetStorageSnapshot {
  return Object.fromEntries(
    SOFTWARE_RESET_STORAGE_KEYS.map((key) => [key, window.localStorage.getItem(key)]),
  );
}

export function clearSoftwareResetStorage() {
  SOFTWARE_RESET_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
}

export function restoreSoftwareResetStorage(snapshot: SoftwareResetStorageSnapshot) {
  SOFTWARE_RESET_STORAGE_KEYS.forEach((key) => {
    const value = snapshot[key];
    if (value === null || value === undefined) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  });
}
