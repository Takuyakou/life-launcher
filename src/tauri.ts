import type { SwapRequest } from "./todaySwap";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";

export function setDisplayAwake(leaseId: string, active: boolean): Promise<void> {
  return invoke("set_display_awake", { leaseId, active });
}
import {
  ActionResult,
  LaunchTarget,
  AppConfig,
  AppConfigSchema,
  ClipCollection,
  XArticleDraft,
  XPostDraft,
  ClipEdit,
  ClipArticleDraft,
  ClipImportResult,
  ClipPageResult,
  ClipPdfResult,
  DropButtonDraft,
  DropResolveInput,
  InstructionBookOpenResult,
  InstructionBookState,
  InstructionDocument,
  InstructionEntry,
  InstructionFileInfo,
  InstructionFolderSummary,
  InstructionPathChange,
  InstructionRecycleResult,
  InstructionRoot,
  InstructionReferenceUpdateResult,
  InstructionWriteResult,
  ImportCommitResponse,
  ImportPreviewResponse,
  ImportUndoResponse,
  LauncherAction,
  LauncherButton,
  LoadConfigResponse,
  ManualSessionInput,
  MissingLaunchTargetsResponse,
  NotesForDateInput,
  NotesHistoryResponse,
  NextStepFreshnessResponse,
  SaveConfigResponse,
  DeleteSessionEntryInput,
  DoNowResponse,
  SessionEntriesFilter,
  SessionEntriesResponse,
  SessionLogInput,
  SessionSummaryResponse,
  SessionTotalResponse,
  SoftwareResetBackupResponse,
  SoftwareResetInput,
  SoftwareResetResponse,
  SoftwareResetStorageSnapshot,
  UpdateSessionEntryInput,
  TodayNotesInput,
  TodayNotesResponse,
  UndoTodaySelectionInput,
  WeeklyReviewResponse,
} from "./types";

export function runDailyBackup(): Promise<void> {
  return invoke<void>("run_daily_backup");
}

export async function loadConfig(): Promise<LoadConfigResponse> {
  const response = await invoke<LoadConfigResponse>("load_config");
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export async function saveConfig(config: AppConfig, swap?: SwapRequest): Promise<SaveConfigResponse> {
  const response = await invoke<SaveConfigResponse>("save_config", { config, swap });
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export async function previewImport(json: string): Promise<ImportPreviewResponse> {
  return invoke("preview_import", { json });
}

export async function commitImport(
  json: string,
  fingerprint: string,
  excluded: string[],
): Promise<ImportCommitResponse> {
  const response = await invoke<ImportCommitResponse>("commit_import", {
    json,
    fingerprint,
    excluded,
  });
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export async function undoImport(
  importId: string,
  fingerprint: string,
): Promise<ImportUndoResponse> {
  const response = await invoke<ImportUndoResponse>("undo_import", { importId, fingerprint });
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export async function readImportJson(path: string): Promise<string> {
  return invoke("read_import_json", { path });
}

export async function undoTodaySelection(
  input: UndoTodaySelectionInput,
): Promise<SaveConfigResponse> {
  const response = await invoke<SaveConfigResponse>("undo_today_selection", { input });
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export async function saveConfigAndNotifyDashboard(config: AppConfig): Promise<SaveConfigResponse> {
  const response = await saveConfig(config);
  await emitTo("main", "config-changed").catch(() => undefined);
  return response;
}

/** V163-C8: tell the Dictionary window that the main window saved the config. */
export async function notifyDictionaryConfigChanged(): Promise<void> {
  // Nothing to tell when the Dictionary window is not open.
  await emitTo("dictionary", "config-changed").catch(() => undefined);
}

/** V165 PR 3.12: the dictionary read these icons again; the main window shows the new ones. */
export const BUTTON_ICONS_REFRESHED_EVENT = "button-icons-refreshed";

export async function notifyMainButtonIconsRefreshed(buttonIds: string[]): Promise<void> {
  await emitTo("main", BUTTON_ICONS_REFRESHED_EVENT, buttonIds).catch(() => undefined);
}

/** v1.8.0 D6: `targetIds` (the config's `launchTargetIds`) lets a moved path be opened where it
    is now; the results then say where (see src/launchTargets.ts). */
export async function executeActions(
  actions: LauncherAction[],
  targetIds?: Record<string, string>,
): Promise<ActionResult[]> {
  return invoke<ActionResult[]>(
    "execute_actions",
    targetIds ? { actions, targetIds } : { actions },
  );
}

/** v1.8.0 D6: where each path is now, with its identity. */
export async function inspectLaunchTargets(
  paths: string[],
  targetIds: Record<string, string> | undefined,
): Promise<LaunchTarget[]> {
  const response = await invoke<LaunchTarget[] | null>("inspect_launch_targets", {
    paths,
    targetIds: targetIds ?? null,
  });
  return Array.isArray(response) ? response : [];
}

/** v1.8.0 D6: the dictionary opened moved paths; the main window writes them back. */
export const LAUNCH_TARGETS_RELOCATED_EVENT = "launch-targets-relocated";

export async function notifyMainLaunchTargetsRelocated(targets: LaunchTarget[]): Promise<void> {
  await emitTo("main", LAUNCH_TARGETS_RELOCATED_EVENT, targets).catch(() => undefined);
}

/** v1.8.0 E2 (H-13): autostart on or off, through Rust (which quotes the exe's path and never
    touches the entry from the test start). */
export async function setAutostart(enabled: boolean): Promise<void> {
  await invoke("set_autostart", { enabled });
}

export async function reapplyDashboardSettings(): Promise<void> {
  await invoke("reapply_dashboard_settings");
  await emitTo("life-launcher-instruction", "config-changed").catch(() => undefined);
}

export type ShortcutRegistrationStatus = {
  main: boolean;
  launcher: boolean;
  mini: boolean;
  instruction: boolean;
};

export async function loadShortcutRegistrationStatus(): Promise<ShortcutRegistrationStatus> {
  return invoke<ShortcutRegistrationStatus>("shortcut_registration_status");
}

export async function suspendDashboardShortcuts(): Promise<void> {
  await invoke("suspend_dashboard_shortcuts");
}

export async function resumeDashboardShortcuts(): Promise<void> {
  await invoke("resume_dashboard_shortcuts");
}

export async function focusDashboardWindow(): Promise<void> {
  await invoke("focus_dashboard_window");
}

export async function enableMainShellDrop(): Promise<void> {
  await invoke("enable_main_shell_drop");
}

export async function loadTodaySessionTotal(): Promise<SessionTotalResponse> {
  return invoke<SessionTotalResponse>("load_today_session_total");
}

export async function recordSession(session: SessionLogInput): Promise<SessionTotalResponse> {
  return invoke<SessionTotalResponse>("record_session", { session });
}

export async function recordManualSession(
  session: ManualSessionInput,
): Promise<SessionSummaryResponse> {
  return invoke<SessionSummaryResponse>("record_manual_session", { session });
}

export async function loadSessionSummary(): Promise<SessionSummaryResponse> {
  return invoke<SessionSummaryResponse>("load_session_summary");
}

export async function loadDoNowCandidates(): Promise<DoNowResponse> {
  return invoke<DoNowResponse>("load_do_now_candidates");
}

export async function loadWeeklyReview(): Promise<WeeklyReviewResponse> {
  return invoke<WeeklyReviewResponse>("load_weekly_review");
}

export async function loadNextStepFreshness(): Promise<NextStepFreshnessResponse> {
  return invoke<NextStepFreshnessResponse>("load_next_step_freshness");
}

export async function loadMissingLaunchTargets(): Promise<MissingLaunchTargetsResponse> {
  return invoke<MissingLaunchTargetsResponse>("load_missing_launch_targets");
}

export async function loadSessionEntries(
  filter?: SessionEntriesFilter,
): Promise<SessionEntriesResponse> {
  return invoke<SessionEntriesResponse>("load_session_entries", { filter });
}

export async function updateSessionEntry(
  input: UpdateSessionEntryInput,
): Promise<SessionEntriesResponse> {
  return invoke<SessionEntriesResponse>("update_session_entry", { input });
}

export async function deleteSessionEntry(
  input: DeleteSessionEntryInput,
): Promise<SessionEntriesResponse> {
  return invoke<SessionEntriesResponse>("delete_session_entry", { input });
}

export async function loadNextStepSuggestions(projectId: string): Promise<string[]> {
  return invoke<string[]>("load_next_step_suggestions", { projectId });
}

export async function loadTodayNotes(): Promise<TodayNotesResponse> {
  return invoke<TodayNotesResponse>("load_today_notes");
}

export async function saveTodayNotes(input: TodayNotesInput): Promise<TodayNotesResponse> {
  return invoke<TodayNotesResponse>("save_today_notes", { input });
}

export async function loadNotesHistory(): Promise<NotesHistoryResponse> {
  return invoke<NotesHistoryResponse>("load_notes_history");
}

export async function saveNotesForDate(input: NotesForDateInput): Promise<NotesHistoryResponse> {
  return invoke<NotesHistoryResponse>("save_notes_for_date", { input });
}

export async function resolveDropItem(input: DropResolveInput): Promise<DropButtonDraft> {
  return invoke<DropButtonDraft>("resolve_drop_item", { input });
}

export async function chooseLauncherTarget(kind: "file" | "folder"): Promise<string | null> {
  return invoke<string | null>("choose_launcher_target", { kind });
}

export async function ensureButtonIconCache(button: LauncherButton): Promise<string | null> {
  const path = await invoke<string | null>("ensure_button_icon_cache", { button });
  return path ? convertFileSrc(path) : null;
}

export async function deleteButtonIconCache(buttonId: string): Promise<void> {
  await invoke("delete_button_icon_cache", { buttonId });
}

export async function revealLauncherItem(buttonId: string): Promise<string> {
  return invoke<string>("reveal_launcher_item", { buttonId });
}

export async function openConfigBackups(): Promise<string> {
  return invoke<string>("open_config_backups");
}

export async function openDataFolder(): Promise<string> {
  return invoke<string>("open_data_folder");
}

export async function createSoftwareResetBackup(): Promise<SoftwareResetBackupResponse> {
  return invoke<SoftwareResetBackupResponse>("create_software_reset_backup");
}

export async function softwareReset(input: SoftwareResetInput): Promise<SoftwareResetResponse> {
  return invoke<SoftwareResetResponse>("software_reset", { input });
}

export async function prepareSoftwareReset(): Promise<void> {
  return invoke<void>("prepare_software_reset");
}

export async function loadSoftwareResetRecovery(): Promise<{
  message: string;
  localStorageSnapshot: SoftwareResetStorageSnapshot;
} | null> {
  return invoke("load_software_reset_recovery");
}

export async function acknowledgeSoftwareResetRecovery(): Promise<void> {
  return invoke<void>("acknowledge_software_reset_recovery");
}

export async function selectBackupFolder(): Promise<string | null> {
  return invoke<string | null>("select_backup_folder");
}

export async function selectBackupZip(): Promise<string | null> {
  return invoke<string | null>("select_backup_zip");
}

export async function restoreBackup(zipPath: string): Promise<LoadConfigResponse> {
  const response = await invoke<LoadConfigResponse>("restore_backup", { zipPath });
  return {
    ...response,
    config: AppConfigSchema.parse(response.config),
  };
}

export function loadInstructionRootListing() {
  return invoke<{ roots: InstructionRoot[]; hotkeys: (string | null)[] }>("list_instruction_roots");
}

export async function listInstructionRoots(): Promise<InstructionRoot[]> {
  return (await loadInstructionRootListing()).roots;
}

export async function listInstructionDirectory(path: string): Promise<InstructionEntry[]> {
  return invoke<InstructionEntry[]>("list_instruction_directory", { path });
}

export async function searchInstructionFiles(query: string): Promise<InstructionEntry[]> {
  return invoke<InstructionEntry[]>("search_instruction_files", { query });
}

function instructionDirectoryPath(path: string): string {
  const separatorIndex = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  if (separatorIndex < 0) return path;
  return path.slice(0, separatorIndex + 1);
}

export async function readInstruction(path: string): Promise<InstructionDocument> {
  const document = await invoke<Omit<InstructionDocument, "assetBaseUrl">>("read_instruction", {
    path,
  });
  return {
    ...document,
    assetBaseUrl: instructionAssetBaseUrl(document.path),
  };
}

/** The asset URL of the folder that contains the instruction file. */
export function instructionAssetBaseUrl(path: string): string {
  return convertFileSrc(instructionDirectoryPath(path));
}

export async function readInstructionInfo(path: string): Promise<InstructionFileInfo> {
  return invoke<InstructionFileInfo>("read_instruction_info", { path });
}

/** MHTML is read as raw bytes so its per-part charsets (Shift_JIS, EUC-JP, ...) survive. */
export async function readInstructionBytes(path: string): Promise<ArrayBuffer> {
  const result = await invoke<ArrayBuffer | Uint8Array>("read_instruction_bytes", { path });
  if (result instanceof ArrayBuffer) return result;
  return result.buffer.slice(
    result.byteOffset,
    result.byteOffset + result.byteLength,
  ) as ArrayBuffer;
}

function asArrayBuffer(result: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (result instanceof ArrayBuffer) return result;
  return result.buffer.slice(
    result.byteOffset,
    result.byteOffset + result.byteLength,
  ) as ArrayBuffer;
}

/** V160-B1: open an instruction ZIP and return its page count. */
export async function openInstructionBook(path: string): Promise<InstructionBookOpenResult> {
  return invoke<InstructionBookOpenResult>("open_instruction_book", { path });
}

/** V161-B3: release a cached ZIP file handle when leaving or reloading a book. */
export async function closeInstructionBook(path: string): Promise<void> {
  return invoke<void>("close_instruction_book", { path });
}

/** V161-B3: release every cached ZIP file handle when closing the instruction window. */
export async function releaseInstructionBooks(): Promise<void> {
  return invoke<void>("release_instruction_books");
}

/** V160-B1: one page as `[type byte][image bytes]`; the type is decided in Rust from the head. */
export async function readInstructionBookPage(path: string, index: number): Promise<ArrayBuffer> {
  const result = await invoke<ArrayBuffer | Uint8Array>("read_instruction_book_page", {
    path,
    index,
  });
  return asArrayBuffer(result);
}

export async function loadInstructionBookState(path: string): Promise<InstructionBookState> {
  return invoke<InstructionBookState>("load_instruction_book_state", { path });
}

export async function saveInstructionBookState(
  path: string,
  state: InstructionBookState,
): Promise<InstructionBookState> {
  return invoke<InstructionBookState>("save_instruction_book_state", { path, state });
}

export async function writeInstruction(
  path: string,
  content: string,
  expectedModifiedAt: number,
): Promise<InstructionWriteResult> {
  return invoke<InstructionWriteResult>("write_instruction", {
    path,
    content,
    expectedModifiedAt,
  });
}

export async function createInstructionFile(
  parent: string,
  name: string,
  extension: string,
): Promise<InstructionEntry> {
  return invoke<InstructionEntry>("create_instruction_file", { parent, name, extension });
}

export async function createInstructionFolder(
  parent: string,
  name: string,
): Promise<InstructionEntry> {
  return invoke<InstructionEntry>("create_instruction_folder", { parent, name });
}

/** v1.8.0 C1: make `名前.clips` (clips.json, clips.md and media) in an instruction folder. */
export async function createClipCollection(
  parent: string,
  name: string,
): Promise<InstructionEntry> {
  return invoke<InstructionEntry>("create_clip_collection", { parent, name });
}

export async function readClipCollection(path: string): Promise<ClipCollection> {
  return invoke<ClipCollection>("read_clip_collection", { path });
}

/** v1.8.0 C2: one change to clips.json (favorite, order, removal, the auto switch). */
export async function editClipCollection(path: string, edit: ClipEdit): Promise<ClipCollection> {
  return invoke<ClipCollection>("edit_clip_collection", { path, edit });
}

/** v1.8.0 C3: take one link into a collection (X posts). */
export async function importClip(
  path: string,
  url: string,
  options: { replace?: boolean; allowLargeVideo?: boolean } = {},
): Promise<ClipImportResult> {
  return invoke<ClipImportResult>("import_clip", {
    path,
    url,
    replace: options.replace ?? false,
    allowLargeVideo: options.allowLargeVideo ?? false,
  });
}

/** v1.8.0 C4: read a web page for an article (the guarded fetch; nothing is kept yet). */
export async function fetchClipPage(
  path: string,
  url: string,
  replace = false,
): Promise<ClipPageResult> {
  return invoke<ClipPageResult>("fetch_clip_page", { path, url, replace });
}

/** v1.8.0 C4: keep what was read from the page (or, with null, the link only). */
export async function saveClipArticle(
  path: string,
  url: string,
  replace: boolean,
  article: ClipArticleDraft | null,
): Promise<ClipImportResult> {
  return invoke<ClipImportResult>("save_clip_article", { path, url, replace, article });
}

/** v1.8.0 C5: the text of a file dropped on a collection (text files up to 2MB). */
export async function readLinkFile(path: string): Promise<string> {
  return invoke<string>("read_link_file", { path });
}

/** v1.8.0 C6: the clips `ids` as PDFs on the clipboard (as files, ready to paste into an AI chat).
    v1.8.0 G2: `withVideos` puts their saved videos on the clipboard too. */
export async function copyClipsForAi(
  path: string,
  ids: string[],
  withVideos = false,
): Promise<ClipPdfResult> {
  return invoke<ClipPdfResult>(
    "copy_clips_for_ai",
    withVideos ? { path, ids, withVideos: true } : { path, ids },
  );
}

/** v1.8.1 X1: an X article's whole text (from the bookmark) into the clip of that article. */
export async function saveClipXArticle(
  path: string,
  article: XArticleDraft,
): Promise<ClipImportResult> {
  return invoke<ClipImportResult>("save_clip_x_article", { path, article });
}

/** v1.8.1 X2: a long post's whole text (from the bookmark) into the clip of that post. */
export async function saveClipXPostText(path: string, post: XPostDraft): Promise<ClipImportResult> {
  return invoke<ClipImportResult>("save_clip_x_post_text", { path, post });
}

/** v1.8.0 G3: whether a PDF of 「AI に渡す形でコピー」 is still there (in the app's PDF folder). */
export async function clipAiCopyExists(path: string): Promise<boolean> {
  return invoke<boolean>("clip_ai_copy_exists", { path });
}

/** v1.8.0 G3: removes a copy for an AI: the folder of that PDF (its PDFs and videos). The clips
    themselves are not touched. */
export async function removeClipAiCopy(path: string): Promise<void> {
  return invoke<void>("remove_clip_ai_copy", { path });
}

/** v1.8.0 C6: a PDF of 「AI に渡す形でコピー」 selected in Explorer. */
export async function revealClipPdf(path: string): Promise<void> {
  return invoke<void>("reveal_clip_pdf", { path });
}

/** v1.8.0 C3: save the videos a clip was kept without (over 100MB). */
export async function saveClipVideos(path: string, id: string): Promise<ClipImportResult> {
  return invoke<ClipImportResult>("save_clip_videos", { path, id });
}

/** v1.8.0 C3: 「止める」 for the import that is running. */
export async function cancelClipImport(): Promise<void> {
  return invoke<void>("cancel_clip_import");
}

/** v1.8.0 C2: the asset URL of a file in a collection's media folder. */
export function clipMediaUrl(collectionPath: string, file: string): string {
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}$/.test(file) || file.includes("..")) return "data:,";
  return convertFileSrc(`${collectionPath}\\media\\${file}`);
}

export async function renameInstructionFile(
  path: string,
  newName: string,
): Promise<InstructionPathChange> {
  return invoke<InstructionPathChange>("rename_instruction_file", { path, newName });
}

export async function renameInstructionFolder(
  path: string,
  newName: string,
): Promise<InstructionPathChange> {
  return invoke<InstructionPathChange>("rename_instruction_folder", { path, newName });
}

export async function moveInstructionToRecycleBin(path: string): Promise<InstructionRecycleResult> {
  return invoke<InstructionRecycleResult>("move_instruction_to_recycle_bin", { path });
}

export async function inspectInstructionFolder(path: string): Promise<InstructionFolderSummary> {
  return invoke<InstructionFolderSummary>("inspect_instruction_folder", { path });
}

export async function backupConfigBeforeInstructionChange(): Promise<void> {
  return invoke("backup_config_before_instruction_change");
}

export async function updateInstructionReferences(
  oldPath: string,
  newPath: string | null,
  unregisterRoot = false,
): Promise<InstructionReferenceUpdateResult> {
  return invoke<InstructionReferenceUpdateResult>("update_instruction_references", {
    oldPath,
    newPath,
    unregisterRoot,
  });
}

export async function openInstructionInDefaultEditor(path: string): Promise<string> {
  return invoke<string>("open_instruction_in_default_editor", { path });
}

export async function openInstructionFolder(path: string): Promise<string> {
  return invoke<string>("open_instruction_folder", { path });
}

export async function revealInstructionInExplorer(path: string): Promise<string> {
  return invoke<string>("reveal_instruction_in_explorer", { path });
}

export async function validateInstructionRoot(path: string): Promise<InstructionRoot> {
  return invoke<InstructionRoot>("validate_instruction_root", { path });
}

export async function chooseInstructionRoot(): Promise<InstructionRoot | null> {
  return invoke<InstructionRoot | null>("choose_instruction_root");
}

export function listenForConfigChanges(onChange: () => void): Promise<() => void> {
  return listen("config-changed", () => onChange());
}

/// テスト用の起動かどうか（保存先を普段のデータから切り離しているか）。
export type TestProfileInfo = {
  testProfile: boolean;
  profilePath: string | null;
  webviewDataDir: string | null;
};

let testProfileInfoPromise: Promise<TestProfileInfo> | null = null;

/// テスト用の起動かどうかを、1回だけ Rust に聞いて覚えておく。
export function loadTestProfileInfo(): Promise<TestProfileInfo> {
  testProfileInfoPromise ??= invoke<TestProfileInfo>("test_profile_info").catch(() => ({
    testProfile: false,
    profilePath: null,
    webviewDataDir: null,
  }));
  return testProfileInfoPromise;
}

/// 窓を作るときに渡す WebView2 のデータのフォルダ（テスト用の起動のときだけ）。
export async function testProfileWebviewDataDir(): Promise<string | undefined> {
  const info = await loadTestProfileInfo();
  return info.testProfile && info.webviewDataDir ? info.webviewDataDir : undefined;
}
/// V165 PR 3.11: 起動した時の知らせ(辞書だけのボタンから起動されたら "dictionary")。1 回だけ返る。
export function takeLaunchRequest(): Promise<string | null> {
  return invoke<string | null>("take_launch_request").catch(() => null);
}

export type DictionaryShortcutStatus = {
  /** このアプリで作れるか(Windows で、テスト用の起動ではない)。 */
  supported: boolean;
  /** スタートメニューにもうあるか。 */
  exists: boolean;
};

/// V165 PR 3.11: スタートメニューの「Life Launcher 辞書」があるか。
export function loadDictionaryShortcutStatus(): Promise<DictionaryShortcutStatus> {
  return invoke<DictionaryShortcutStatus>("dictionary_shortcut_status");
}

/// V165 PR 3.11: スタートメニューに「Life Launcher 辞書」を作る(あれば作り直す)。
export function createDictionaryShortcut(): Promise<void> {
  return invoke<void>("create_dictionary_shortcut");
}

export function setTodayRetryPending(pending: boolean) {
  return invoke<void>("set_today_retry_pending", {pending});
}
