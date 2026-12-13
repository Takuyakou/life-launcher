#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::fs;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(desktop)]
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;

use super::config::{
    atomic_write_bytes, config_dir_path, config_schema_json, create_forced_user_backup,
};
use crate::models::{initial_config, AppConfig, CONFIG_VERSION};
use crate::startup::suspend_dashboard_shortcuts;
use crate::state::AppState;

const RESET_MARKER_FILE: &str = "reset-transaction.json";
const RESET_RECOVERY_FILE: &str = "reset-recovery.json";
const RUNTIME_FILES: [&str; 4] = [
    "config.json",
    "sessions.jsonl",
    "notes.json",
    "config.schema.json",
];
const LOCAL_STORAGE_KEYS: [&str; 13] = [
    "life-launcher-v2-rest-v1",
    "life-launcher-v2-display-v1",
    "life-launcher.sidebar-groups",
    "life-launcher.weekly-review-seen",
    "life-launcher-mini-position",
    "life-launcher-today-builder-order",
    "life-launcher-instruction-always-on-top",
    "life-launcher-instruction-last-opened-path",
    "life-launcher-instruction-expanded-folders",
    "life-launcher-instruction-tree-order-v1",
    "life-launcher.dictionary-focus-lock",
    "life-launcher-instruction-focus-lock",
    "life-launcher-today-builder-dismissed",
];
const TIMER_GUARD_MESSAGE: &str = "実行中のタイマーを終了してからリセットしてください。";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareResetInput {
    #[serde(default)]
    pub create_user_backup: bool,
    #[serde(default)]
    pub timer_state: Option<SoftwareResetTimerState>,
    #[serde(default)]
    pub local_storage_snapshot: BTreeMap<String, Option<String>>,
    #[serde(default)]
    pub local_storage_cleared: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SoftwareResetTimerState {
    Running,
    Paused,
    CompletionPrompt,
    EarlyStopConfirmation,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalStorageRollbackPayload {
    values: BTreeMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum ResetPhase {
    Prepared,
    Committing,
    CommittedAwaitingRestartValidation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct FileSnapshot {
    name: String,
    existed: bool,
    byte_len: u64,
    checksum: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct TreeSnapshot {
    existed: bool,
    directories: Vec<String>,
    files: Vec<FileSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct ByteSnapshot {
    existed: bool,
    byte_len: u64,
    checksum: u32,
}

impl ByteSnapshot {
    fn from_bytes(bytes: Option<&[u8]>) -> Self {
        match bytes {
            Some(bytes) => Self {
                existed: true,
                byte_len: bytes.len() as u64,
                checksum: crc32(bytes),
            },
            None => Self {
                existed: false,
                byte_len: 0,
                checksum: crc32(&[]),
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResetMarker {
    version: u8,
    transaction_id: String,
    phase: ResetPhase,
    snapshot_dir: String,
    files: Vec<FileSnapshot>,
    icons: TreeSnapshot,
    window_state: ByteSnapshot,
    autostart_enabled: bool,
    local_storage_snapshot: BTreeMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareResetRecovery {
    pub message: String,
    pub local_storage_snapshot: BTreeMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareResetBackupResponse {
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareResetResponse {
    pub restart_requested: bool,
}

struct ResetPaths {
    data_dir: PathBuf,
    backups_dir: PathBuf,
    marker: PathBuf,
    recovery: PathBuf,
    window_state: PathBuf,
}

trait ResetPlatform {
    fn autostart_enabled(&self) -> Result<bool, String>;
    fn set_autostart(&self, enabled: bool) -> Result<(), String>;
    fn close_auxiliary_windows(&self) -> Result<(), String>;
    fn remove_window_state_plugin(&self) -> bool;
}

struct TauriResetPlatform<'a> {
    app: &'a AppHandle,
}

fn reconcile_autostart_state(
    enabled: bool,
    update: impl FnOnce() -> Result<(), String>,
    read: impl Fn() -> Result<bool, String>,
) -> Result<(), String> {
    let update_error = update().err();
    let actual = read().map_err(|error| format!("failed to verify autostart: {error}"))?;
    if actual == enabled {
        return Ok(());
    }
    if let Some(error) = update_error {
        return Err(format!("failed to update autostart: {error}"));
    }
    Err("autostart verification failed".to_string())
}

impl ResetPlatform for TauriResetPlatform<'_> {
    fn autostart_enabled(&self) -> Result<bool, String> {
        // テスト用の起動は、普段のアプリの自動起動の登録を読まない・変えない。
        if !crate::startup::should_sync_autostart(crate::app_paths::is_test_profile()) {
            return Ok(false);
        }
        #[cfg(desktop)]
        {
            self.app
                .autolaunch()
                .is_enabled()
                .map_err(|error| format!("failed to read autostart state: {error}"))
        }
        #[cfg(not(desktop))]
        {
            Ok(false)
        }
    }

    fn set_autostart(&self, enabled: bool) -> Result<(), String> {
        if !crate::startup::should_sync_autostart(crate::app_paths::is_test_profile()) {
            return Ok(());
        }
        #[cfg(desktop)]
        {
            let manager = self.app.autolaunch();
            reconcile_autostart_state(
                enabled,
                || {
                    if enabled {
                        manager.enable()
                    } else {
                        manager.disable()
                    }
                    .map_err(|error| error.to_string())
                },
                || manager.is_enabled().map_err(|error| error.to_string()),
            )?;
        }
        #[cfg(not(desktop))]
        let _ = enabled;
        Ok(())
    }

    fn close_auxiliary_windows(&self) -> Result<(), String> {
        for label in [
            "life-launcher-mini",
            "dictionary",
            "life-launcher-instruction",
        ] {
            if let Some(window) = self.app.get_webview_window(label) {
                window
                    .destroy()
                    .map_err(|error| format!("failed to close {label}: {error}"))?;
            }
        }
        Ok(())
    }

    fn remove_window_state_plugin(&self) -> bool {
        self.app.remove_plugin("window-state")
    }
}

trait FailureInjector {
    fn check(&self, point: &str) -> Result<(), String>;
}

struct NoFailures;
impl FailureInjector for NoFailures {
    fn check(&self, _point: &str) -> Result<(), String> {
        Ok(())
    }
}

#[tauri::command]
pub fn create_software_reset_backup(
    state: State<'_, AppState>,
) -> Result<SoftwareResetBackupResponse, String> {
    let _snapshot_guard = state.begin_app_snapshot()?;
    let _config_guard = state
        .config_write_lock
        .lock()
        .map_err(|_| "failed to lock config writes".to_string())?;
    let config_path = config_dir_path()?.join("config.json");
    let config: AppConfig = serde_json::from_slice(
        &fs::read(&config_path)
            .map_err(|error| format!("failed to read {}: {error}", config_path.display()))?,
    )
    .map_err(|error| format!("invalid config for backup: {error}"))?;
    let path = create_forced_user_backup(&config)?;
    Ok(SoftwareResetBackupResponse {
        path: path.to_string_lossy().to_string(),
    })
}

/// Clears the "reset in progress" mark when dropped, unless the reset finished (`keep`).
struct ResetFlagGuard<'a> {
    state: &'a AppState,
    keep: bool,
}

impl Drop for ResetFlagGuard<'_> {
    fn drop(&mut self) {
        if !self.keep {
            self.state.cancel_software_reset();
        }
    }
}

#[tauri::command]
pub fn software_reset(
    app: AppHandle,
    state: State<'_, AppState>,
    input: SoftwareResetInput,
) -> Result<SoftwareResetResponse, String> {
    if input.timer_state.is_some() {
        return Err(TIMER_GUARD_MESSAGE.to_string());
    }
    validate_local_storage_input(&input)?;
    let guard = state.begin_software_reset()?;
    // v1.8.0 E2 (敵対的レビュー M-3): if the reset stops part way (an error or a panic), the app is
    // not left refusing every write until it is restarted.
    let reset_flag = ResetFlagGuard {
        state: &state,
        keep: false,
    };
    let platform = TauriResetPlatform { app: &app };
    let result = (|| {
        let _config_guard = state
            .config_write_lock
            .lock()
            .map_err(|_| "failed to lock config writes".to_string())?;
        let paths = ResetPaths::production(&app)?;
        software_reset_at_paths(&paths, &platform, &input, &NoFailures)
    })();
    if let Err(error) = result {
        drop(reset_flag);
        drop(guard);
        let _ = app.emit(
            "software-reset-rollback-local-storage",
            LocalStorageRollbackPayload {
                values: input.local_storage_snapshot,
            },
        );
        return Err(error);
    }
    // Done: writes stay refused until the restart.
    let mut reset_flag = reset_flag;
    reset_flag.keep = true;
    drop(reset_flag);
    drop(guard);
    if let Err(error) = suspend_dashboard_shortcuts(app.clone()) {
        eprintln!("failed to release shortcuts before restart: {error}");
    }
    app.request_restart();
    Ok(SoftwareResetResponse {
        restart_requested: true,
    })
}

#[tauri::command]
pub fn prepare_software_reset(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if state.software_reset_in_progress() {
        return Err("software reset is already in progress".to_string());
    }
    TauriResetPlatform { app: &app }.close_auxiliary_windows()
}

#[tauri::command]
pub fn load_software_reset_recovery() -> Result<Option<SoftwareResetRecovery>, String> {
    let path = config_dir_path()?.join(RESET_RECOVERY_FILE);
    load_recovery_at(&path)
}

#[tauri::command]
pub fn acknowledge_software_reset_recovery() -> Result<(), String> {
    acknowledge_recovery_at(&config_dir_path()?.join(RESET_RECOVERY_FILE))
}

fn load_recovery_at(path: &Path) -> Result<Option<SoftwareResetRecovery>, String> {
    if !path.exists() {
        return Ok(None);
    }
    read_last_valid_json_record(path, "software reset recovery").map(Some)
}

fn acknowledge_recovery_at(path: &Path) -> Result<(), String> {
    remove_if_exists(path)
}

pub fn recover_interrupted_software_reset(app: &AppHandle) -> Result<(), String> {
    let paths = ResetPaths::production(app)?;
    if !paths.marker.exists() {
        return Ok(());
    }
    let marker = read_marker(&paths.marker)?;
    let platform = TauriResetPlatform { app };
    if marker.phase == ResetPhase::CommittedAwaitingRestartValidation
        && validate_fresh_state(&paths, &marker, &platform, true).is_ok()
    {
        return remove_if_exists(&paths.marker);
    }
    rollback(&paths, &marker, &platform)?;
    append_json_record(
        &paths.recovery,
        &SoftwareResetRecovery {
            message: "中断されたソフトウェアリセットを復元しました。".to_string(),
            local_storage_snapshot: marker.local_storage_snapshot,
        },
    )?;
    remove_if_exists(&paths.marker)
}

/// v1.8.0 E2 (H-13): a recovery that fails at the start no longer stops the app from starting
/// (it did, at every start, while the marker stayed). The app starts; the screen shows this
/// message once; the marker and the snapshot stay, so a reset is still refused until it is
/// recovered.
pub fn note_failed_software_reset_recovery(error: &str) {
    let Ok(dir) = config_dir_path() else {
        return;
    };
    let _ = append_json_record(
        &dir.join(RESET_RECOVERY_FILE),
        &SoftwareResetRecovery {
            message: format!(
                "中断されたソフトウェアリセットを元に戻せませんでした({error})。リセットの前の状態は、データのフォルダの backups に残っています。"
            ),
            local_storage_snapshot: BTreeMap::new(),
        },
    );
}

fn software_reset_at_paths(
    paths: &ResetPaths,
    platform: &dyn ResetPlatform,
    input: &SoftwareResetInput,
    failures: &dyn FailureInjector,
) -> Result<(), String> {
    if paths.marker.exists() {
        return Err("unfinished software reset requires recovery".to_string());
    }
    // v1.8.0 E2 (敵対的レビュー M-4): a broken config.json no longer blocks a reset made without a
    // backup; its bytes are still kept as they are in the reset's own copy (`pre-reset-…`).
    // A backup needs the settings (where to put it), so that one still needs a readable config.
    match read_current_config(paths) {
        Ok(current_config) => {
            validate_backup_folder_outside_reset_targets(paths, &current_config)?;
            fs::create_dir_all(&paths.backups_dir)
                .map_err(|error| format!("failed to create backup directory: {error}"))?;
            if input.create_user_backup {
                create_forced_user_backup(&current_config)?;
            }
        }
        Err(error) if input.create_user_backup => return Err(error),
        Err(_) => fs::create_dir_all(&paths.backups_dir)
            .map_err(|error| format!("failed to create backup directory: {error}"))?,
    }

    failures.check("snapshot")?;
    let mut marker = prepare_snapshot(paths, platform, &input.local_storage_snapshot)?;
    let result = (|| {
        failures.check("stage")?;
        stage_fresh_state(&marker)?;
        marker.phase = ResetPhase::Committing;
        write_marker(paths, &marker)?;
        for name in RUNTIME_FILES {
            failures.check(&format!("commit:{name}"))?;
            let bytes = fs::read(snapshot_path(&marker).join("stage").join(name))
                .map_err(|error| format!("failed to read staged {name}: {error}"))?;
            atomic_write_bytes(&paths.data_dir.join(name), &bytes)?;
        }
        failures.check("commit:icons")?;
        replace_icons_with_empty(&paths.data_dir.join("icons"))?;
        failures.check("commit:autostart")?;
        platform.set_autostart(false)?;
        failures.check("validate")?;
        validate_fresh_state(paths, &marker, platform, false)?;
        failures.check("commit:windows")?;
        platform.close_auxiliary_windows()?;
        remove_if_exists(&paths.window_state)?;
        if paths.window_state.exists() {
            return Err("window-state file still exists after removal".to_string());
        }
        failures.check("commit:plugin")?;
        if !platform.remove_window_state_plugin() {
            return Err("window-state plugin removal failed".to_string());
        }
        // v1.8.0 E2 (敵対的レビュー H-13): the reset counts as done only after its last step. Written
        // before it, a failed step whose rollback also failed left a marker that the next start
        // took for a finished reset.
        marker.phase = ResetPhase::CommittedAwaitingRestartValidation;
        write_marker(paths, &marker)?;
        Ok(())
    })();
    if let Err(error) = result {
        if let Err(rollback_error) = rollback(paths, &marker, platform) {
            return Err(format!(
                "reset failed: {error}; rollback failed: {rollback_error}; snapshot retained at {}",
                marker.snapshot_dir
            ));
        }
        remove_if_exists(&paths.marker)?;
        return Err(format!("reset failed and was rolled back: {error}"));
    }
    Ok(())
}

impl ResetPaths {
    fn production(app: &AppHandle) -> Result<Self, String> {
        let data_dir = config_dir_path()?;
        let app_config_dir = app
            .path()
            .app_config_dir()
            .map_err(|error| format!("failed to resolve app config directory: {error}"))?;
        let window_state =
            reset_window_state_path(crate::app_paths::window_state_file(), &app_config_dir);
        Ok(Self {
            backups_dir: data_dir.join("backups"),
            marker: data_dir.join(RESET_MARKER_FILE),
            recovery: data_dir.join(RESET_RECOVERY_FILE),
            data_dir,
            window_state,
        })
    }
}

/// 窓の状態のファイルの場所。テスト用の起動ではテスト用のフォルダの中(普段の物に触らない)。
fn reset_window_state_path(test_file: Option<PathBuf>, app_config_dir: &Path) -> PathBuf {
    test_file.unwrap_or_else(|| app_config_dir.join(tauri_plugin_window_state::DEFAULT_FILENAME))
}

fn read_current_config(paths: &ResetPaths) -> Result<AppConfig, String> {
    let path = paths.data_dir.join("config.json");
    serde_json::from_slice(
        &fs::read(&path).map_err(|error| format!("failed to read config for reset: {error}"))?,
    )
    .map_err(|error| format!("invalid config for reset: {error}"))
}

fn validate_backup_folder_outside_reset_targets(
    paths: &ResetPaths,
    config: &AppConfig,
) -> Result<(), String> {
    let Some(folder) = config.settings.backup_folder.as_deref() else {
        return Ok(());
    };
    let backup_folder = PathBuf::from(folder);
    let icons = paths.data_dir.join("icons");
    if !backup_folder.exists() || !icons.exists() {
        return Ok(());
    }
    let backup_folder = backup_folder
        .canonicalize()
        .map_err(|error| format!("failed to resolve configured backup folder: {error}"))?;
    let icons = icons
        .canonicalize()
        .map_err(|error| format!("failed to resolve icon cache: {error}"))?;
    if backup_folder.starts_with(&icons) {
        return Err(
            "configured backup folder is inside the icon cache and would be removed by reset"
                .to_string(),
        );
    }
    Ok(())
}

fn validate_local_storage_input(input: &SoftwareResetInput) -> Result<(), String> {
    if !input.local_storage_cleared {
        return Err("localStorage reset acknowledgement is required".to_string());
    }
    if input
        .local_storage_snapshot
        .keys()
        .any(|key| !LOCAL_STORAGE_KEYS.contains(&key.as_str()))
    {
        return Err("localStorage snapshot contains an unapproved key".to_string());
    }
    Ok(())
}

fn prepare_snapshot(
    paths: &ResetPaths,
    platform: &dyn ResetPlatform,
    local_storage: &BTreeMap<String, Option<String>>,
) -> Result<ResetMarker, String> {
    let id = format!(
        "{}-{}",
        crate::datetime::format_file_stamp_nanos(crate::datetime::now_local()),
        std::process::id()
    );
    let root = paths.backups_dir.join(format!("pre-reset-{id}"));
    let files_dir = root.join("files");
    fs::create_dir_all(&files_dir)
        .map_err(|error| format!("failed to create snapshot: {error}"))?;
    let mut files = Vec::new();
    for name in RUNTIME_FILES {
        let live = paths.data_dir.join(name);
        let existed = live.is_file();
        let bytes = if existed {
            fs::read(&live).map_err(|error| format!("failed to snapshot {name}: {error}"))?
        } else {
            Vec::new()
        };
        if existed {
            write_synced(&files_dir.join(name), &bytes)?;
        }
        files.push(FileSnapshot {
            name: name.to_string(),
            existed,
            byte_len: bytes.len() as u64,
            checksum: crc32(&bytes),
        });
    }
    let icons_path = paths.data_dir.join("icons");
    let icons = capture_tree_snapshot(&icons_path)?;
    if icons.existed {
        copy_tree(&icons_path, &root.join("icons"))?;
        verify_tree_snapshot(&root.join("icons"), &icons)?;
    }
    let window_state_bytes = if paths.window_state.is_file() {
        Some(
            fs::read(&paths.window_state)
                .map_err(|error| format!("failed to snapshot window-state: {error}"))?,
        )
    } else {
        None
    };
    let window_state = ByteSnapshot::from_bytes(window_state_bytes.as_deref());
    if let Some(bytes) = window_state_bytes.as_deref() {
        write_synced(&root.join("window-state.json"), bytes)?;
    }
    let marker = ResetMarker {
        version: 2,
        transaction_id: id,
        phase: ResetPhase::Prepared,
        snapshot_dir: root.to_string_lossy().to_string(),
        files,
        icons,
        window_state,
        autostart_enabled: platform.autostart_enabled()?,
        local_storage_snapshot: local_storage.clone(),
    };
    write_json_synced(&root.join("manifest.json"), &marker)?;
    verify_snapshot(&marker)?;
    write_marker(paths, &marker)?;
    Ok(marker)
}

fn verify_snapshot(marker: &ResetMarker) -> Result<(), String> {
    let root = snapshot_path(marker);
    let expected_names = RUNTIME_FILES.to_vec();
    let actual_names = marker
        .files
        .iter()
        .map(|file| file.name.as_str())
        .collect::<Vec<_>>();
    if actual_names != expected_names {
        return Err("snapshot runtime file manifest is invalid".to_string());
    }
    for file in &marker.files {
        if file.existed {
            let bytes = fs::read(root.join("files").join(&file.name))
                .map_err(|error| format!("failed to verify {}: {error}", file.name))?;
            if bytes.len() as u64 != file.byte_len || crc32(&bytes) != file.checksum {
                return Err(format!("snapshot verification failed: {}", file.name));
            }
        }
    }
    verify_tree_snapshot(&root.join("icons"), &marker.icons)?;
    verify_byte_snapshot(
        &root.join("window-state.json"),
        &marker.window_state,
        "window-state snapshot",
    )?;
    Ok(())
}

fn stage_fresh_state(marker: &ResetMarker) -> Result<(), String> {
    let stage = snapshot_path(marker).join("stage");
    fs::create_dir_all(&stage).map_err(|error| format!("failed to create stage: {error}"))?;
    let fresh = initial_config();
    write_synced(
        &stage.join("config.json"),
        &serde_json::to_vec_pretty(&fresh)
            .map_err(|error| format!("failed to serialize initial config: {error}"))?,
    )?;
    write_synced(&stage.join("sessions.jsonl"), b"")?;
    write_synced(&stage.join("notes.json"), b"{}")?;
    write_synced(
        &stage.join("config.schema.json"),
        config_schema_json().as_bytes(),
    )?;
    let parsed: AppConfig = serde_json::from_slice(
        &fs::read(stage.join("config.json"))
            .map_err(|error| format!("failed to read staged config: {error}"))?,
    )
    .map_err(|error| format!("staged config is invalid: {error}"))?;
    if parsed.version != CONFIG_VERSION
        || serde_json::to_value(parsed).map_err(|error| error.to_string())?
            != serde_json::to_value(fresh).map_err(|error| error.to_string())?
    {
        return Err("staged config differs from initial_config".to_string());
    }
    validate_support_files(&stage)
}

fn validate_fresh_state(
    paths: &ResetPaths,
    marker: &ResetMarker,
    platform: &dyn ResetPlatform,
    require_window_state_absent: bool,
) -> Result<(), String> {
    let config: AppConfig = serde_json::from_slice(
        &fs::read(paths.data_dir.join("config.json"))
            .map_err(|error| format!("failed to read reset config: {error}"))?,
    )
    .map_err(|error| format!("reset config is invalid: {error}"))?;
    let staged: AppConfig = serde_json::from_slice(
        &fs::read(snapshot_path(marker).join("stage").join("config.json"))
            .map_err(|error| format!("failed to read staged reset config: {error}"))?,
    )
    .map_err(|error| format!("staged reset config is invalid: {error}"))?;
    if serde_json::to_value(config).map_err(|error| error.to_string())?
        != serde_json::to_value(staged).map_err(|error| error.to_string())?
    {
        return Err("reset config differs from its staged config".to_string());
    }
    validate_support_files(&paths.data_dir)?;
    let icons = paths.data_dir.join("icons");
    if !icons.is_dir()
        || fs::read_dir(&icons)
            .map_err(|error| format!("failed to read icons: {error}"))?
            .next()
            .is_some()
    {
        return Err("icon cache is not empty".to_string());
    }
    if platform.autostart_enabled()? {
        return Err("autostart is still enabled".to_string());
    }
    if require_window_state_absent && paths.window_state.exists() {
        return Err("window-state file still exists after reset".to_string());
    }
    Ok(())
}

fn validate_support_files(root: &Path) -> Result<(), String> {
    if !fs::read(root.join("sessions.jsonl"))
        .map_err(|error| format!("failed to read sessions: {error}"))?
        .is_empty()
    {
        return Err("sessions are not empty".to_string());
    }
    let notes: serde_json::Value = serde_json::from_slice(
        &fs::read(root.join("notes.json"))
            .map_err(|error| format!("failed to read notes: {error}"))?,
    )
    .map_err(|error| format!("notes are invalid: {error}"))?;
    if notes.as_object().is_none_or(|value| !value.is_empty()) {
        return Err("notes are not empty".to_string());
    }
    let schema: serde_json::Value = serde_json::from_slice(
        &fs::read(root.join("config.schema.json"))
            .map_err(|error| format!("failed to read schema: {error}"))?,
    )
    .map_err(|error| format!("schema is invalid: {error}"))?;
    if !schema.is_object() {
        return Err("schema root is not an object".to_string());
    }
    Ok(())
}

fn rollback(
    paths: &ResetPaths,
    marker: &ResetMarker,
    platform: &dyn ResetPlatform,
) -> Result<(), String> {
    verify_snapshot(marker)?;
    let root = snapshot_path(marker);
    let mut errors = Vec::new();
    for file in &marker.files {
        let live = paths.data_dir.join(&file.name);
        let result = if file.existed {
            fs::read(root.join("files").join(&file.name))
                .map_err(|error| error.to_string())
                .and_then(|bytes| atomic_write_bytes(&live, &bytes))
        } else {
            remove_if_exists(&live)
        };
        if let Err(error) = result {
            errors.push(format!("{}: {error}", file.name));
        }
    }
    if let Err(error) = restore_icons(paths, marker) {
        errors.push(format!("icons: {error}"));
    }
    if let Err(error) = restore_window_state(paths, marker) {
        errors.push(format!("window-state: {error}"));
    }
    if let Err(error) = platform.set_autostart(marker.autostart_enabled) {
        errors.push(format!("autostart: {error}"));
    }
    if let Err(error) = validate_rollback(paths, marker, platform) {
        errors.push(format!("validation: {error}"));
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

fn validate_rollback(
    paths: &ResetPaths,
    marker: &ResetMarker,
    platform: &dyn ResetPlatform,
) -> Result<(), String> {
    for file in &marker.files {
        let live = paths.data_dir.join(&file.name);
        if live.exists() != file.existed {
            return Err(format!("{} existence changed", file.name));
        }
        if file.existed {
            let bytes =
                fs::read(&live).map_err(|error| format!("failed to read rollback: {error}"))?;
            if bytes.len() as u64 != file.byte_len || crc32(&bytes) != file.checksum {
                return Err(format!("{} bytes changed", file.name));
            }
        }
    }
    verify_tree_snapshot(&paths.data_dir.join("icons"), &marker.icons)
        .map_err(|error| format!("icon rollback validation failed: {error}"))?;
    verify_byte_snapshot(
        &paths.window_state,
        &marker.window_state,
        "window-state rollback",
    )?;
    if platform.autostart_enabled()? != marker.autostart_enabled {
        return Err("autostart state changed".to_string());
    }
    Ok(())
}

fn restore_icons(paths: &ResetPaths, marker: &ResetMarker) -> Result<(), String> {
    let live = paths.data_dir.join("icons");
    remove_tree_if_exists(&live)?;
    if marker.icons.existed {
        copy_tree(&snapshot_path(marker).join("icons"), &live)?;
    }
    Ok(())
}

fn restore_window_state(paths: &ResetPaths, marker: &ResetMarker) -> Result<(), String> {
    if marker.window_state.existed {
        atomic_write_bytes(
            &paths.window_state,
            &fs::read(snapshot_path(marker).join("window-state.json"))
                .map_err(|error| format!("failed to read window snapshot: {error}"))?,
        )
    } else {
        remove_if_exists(&paths.window_state)
    }
}

fn replace_icons_with_empty(path: &Path) -> Result<(), String> {
    remove_tree_if_exists(path)?;
    fs::create_dir_all(path).map_err(|error| format!("failed to create icons: {error}"))
}

fn copy_tree(source: &Path, destination: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(source)
        .map_err(|error| format!("failed to inspect {}: {error}", source.display()))?;
    if metadata.file_type().is_symlink() {
        return Err(format!("refusing to follow link: {}", source.display()));
    }
    fs::create_dir_all(destination)
        .map_err(|error| format!("failed to create {}: {error}", destination.display()))?;
    for entry in fs::read_dir(source)
        .map_err(|error| format!("failed to read {}: {error}", source.display()))?
    {
        let entry = entry.map_err(|error| error.to_string())?;
        let kind = entry.file_type().map_err(|error| error.to_string())?;
        let target = destination.join(entry.file_name());
        if kind.is_symlink() {
            return Err(format!(
                "refusing to follow link: {}",
                entry.path().display()
            ));
        } else if kind.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else if kind.is_file() {
            write_synced(
                &target,
                &fs::read(entry.path()).map_err(|error| error.to_string())?,
            )?;
        } else {
            return Err(format!(
                "unsupported cache entry: {}",
                entry.path().display()
            ));
        }
    }
    Ok(())
}

fn capture_tree_snapshot(path: &Path) -> Result<TreeSnapshot, String> {
    if !path.exists() {
        return Ok(TreeSnapshot {
            existed: false,
            directories: Vec::new(),
            files: Vec::new(),
        });
    }
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("failed to inspect {}: {error}", path.display()))?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(format!(
            "snapshot tree is not a regular directory: {}",
            path.display()
        ));
    }

    let mut directories = Vec::new();
    let mut files = Vec::new();
    collect_tree_snapshot(path, path, &mut directories, &mut files)?;
    directories.sort();
    files.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(TreeSnapshot {
        existed: true,
        directories,
        files,
    })
}

fn collect_tree_snapshot(
    root: &Path,
    current: &Path,
    directories: &mut Vec<String>,
    files: &mut Vec<FileSnapshot>,
) -> Result<(), String> {
    let mut entries = fs::read_dir(current)
        .map_err(|error| format!("failed to read {}: {error}", current.display()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let kind = entry.file_type().map_err(|error| error.to_string())?;
        if kind.is_symlink() {
            return Err(format!(
                "refusing to follow link: {}",
                entry.path().display()
            ));
        }
        let relative = entry
            .path()
            .strip_prefix(root)
            .map_err(|error| error.to_string())?
            .to_path_buf();
        let relative_name = relative.to_string_lossy().to_string();
        if kind.is_dir() {
            directories.push(relative_name);
            collect_tree_snapshot(root, &entry.path(), directories, files)?;
        } else if kind.is_file() {
            let bytes = fs::read(entry.path()).map_err(|error| error.to_string())?;
            files.push(FileSnapshot {
                name: relative_name,
                existed: true,
                byte_len: bytes.len() as u64,
                checksum: crc32(&bytes),
            });
        } else {
            return Err(format!(
                "unsupported cache entry: {}",
                entry.path().display()
            ));
        }
    }
    Ok(())
}

fn verify_tree_snapshot(path: &Path, expected: &TreeSnapshot) -> Result<(), String> {
    let actual = capture_tree_snapshot(path)?;
    if &actual != expected {
        return Err(format!("tree snapshot differs: {}", path.display()));
    }
    Ok(())
}

fn verify_byte_snapshot(path: &Path, expected: &ByteSnapshot, label: &str) -> Result<(), String> {
    if path.is_file() != expected.existed {
        return Err(format!("{label} existence changed"));
    }
    if expected.existed {
        let bytes = fs::read(path).map_err(|error| format!("failed to read {label}: {error}"))?;
        if bytes.len() as u64 != expected.byte_len || crc32(&bytes) != expected.checksum {
            return Err(format!("{label} bytes changed"));
        }
    }
    Ok(())
}

fn write_marker(paths: &ResetPaths, marker: &ResetMarker) -> Result<(), String> {
    append_json_record(&paths.marker, marker)?;
    write_json_synced(&snapshot_path(marker).join("manifest.json"), marker)
}

fn read_marker(path: &Path) -> Result<ResetMarker, String> {
    let marker: ResetMarker = read_last_valid_json_record(path, "reset marker")?;
    if marker.version != 2 {
        return Err(format!(
            "unsupported reset marker version: {}",
            marker.version
        ));
    }
    let snapshot = snapshot_path(&marker);
    let backup_root = path
        .parent()
        .unwrap_or(Path::new(""))
        .join("backups")
        .canonicalize()
        .map_err(|error| format!("failed to resolve backup root: {error}"))?;
    let resolved = snapshot
        .canonicalize()
        .map_err(|error| format!("failed to resolve snapshot: {error}"))?;
    if !resolved.starts_with(backup_root) {
        return Err("reset snapshot is outside the backup root".to_string());
    }
    Ok(marker)
}

fn snapshot_path(marker: &ResetMarker) -> PathBuf {
    PathBuf::from(&marker.snapshot_dir)
}

fn append_json_record<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("failed to create {}: {error}", parent.display()))?;
    }
    let mut bytes = serde_json::to_vec(value)
        .map_err(|error| format!("failed to serialize {}: {error}", path.display()))?;
    bytes.push(b'\n');
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|error| format!("failed to open {}: {error}", path.display()))?;
    file.write_all(&bytes)
        .map_err(|error| format!("failed to append {}: {error}", path.display()))?;
    file.sync_all()
        .map_err(|error| format!("failed to sync {}: {error}", path.display()))
}

fn read_last_valid_json_record<T>(path: &Path, label: &str) -> Result<T, String>
where
    T: for<'de> Deserialize<'de>,
{
    let bytes = fs::read(path).map_err(|error| format!("failed to read {label}: {error}"))?;
    bytes
        .rsplit(|byte| *byte == b'\n')
        .find_map(|line| {
            (!line.iter().all(u8::is_ascii_whitespace))
                .then(|| serde_json::from_slice::<T>(line).ok())
                .flatten()
        })
        .ok_or_else(|| format!("{label} has no valid record"))
}

fn write_json_synced<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    write_synced(
        path,
        &serde_json::to_vec_pretty(value)
            .map_err(|error| format!("failed to serialize {}: {error}", path.display()))?,
    )
}

fn write_synced(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let mut file = fs::File::create(path).map_err(|error| error.to_string())?;
    file.write_all(bytes).map_err(|error| error.to_string())?;
    file.sync_all().map_err(|error| error.to_string())
}

fn remove_if_exists(path: &Path) -> Result<(), String> {
    if path.exists() {
        fs::remove_file(path)
            .map_err(|error| format!("failed to remove {}: {error}", path.display()))?;
    }
    Ok(())
}

fn remove_tree_if_exists(path: &Path) -> Result<(), String> {
    // リンク(ジャンクション)は、指す先を消さないよう消さずに断る。
    if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(format!(
            "refusing to remove a linked folder: {}",
            path.display()
        ));
    }
    if path.exists() {
        let resolved = path
            .canonicalize()
            .map_err(|error| format!("failed to resolve {}: {error}", path.display()))?;
        let parent = path
            .parent()
            .ok_or_else(|| "refusing to remove a root path".to_string())?
            .canonicalize()
            .map_err(|error| format!("failed to resolve parent: {error}"))?;
        if resolved == parent || !resolved.starts_with(&parent) {
            return Err(format!("refusing unsafe removal: {}", path.display()));
        }
        fs::remove_dir_all(resolved).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for byte in data {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            let mask = 0u32.wrapping_sub(crc & 1);
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
}
