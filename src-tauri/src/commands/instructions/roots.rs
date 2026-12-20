//! Instruction folders (roots): checking, choosing (with the folder picker) and matching the settings.

use super::*;

#[tauri::command]
pub fn validate_instruction_root(path: String) -> Result<InstructionRoot, String> {
    let configured = read_configured_root_strings()?;
    let canonical = validate_root_path(Path::new(&path))?;
    let canonical_text = path_for_response(&canonical);
    if configured.iter().any(|existing| {
        validate_root_path(Path::new(existing))
            .map(|root| paths_equal(&root, &canonical))
            .unwrap_or_else(|_| path_key(existing) == path_key(&canonical_text))
    }) {
        return Err("instruction root is already registered".to_string());
    }
    if configured.len() >= INSTRUCTION_FOLDER_LIMIT {
        return Err(format!(
            "instruction folder limit is {INSTRUCTION_FOLDER_LIMIT}"
        ));
    }
    Ok(available_root(canonical))
}

#[tauri::command]
pub async fn choose_instruction_root(
    window: tauri::WebviewWindow,
) -> Result<Option<InstructionRoot>, String> {
    #[cfg(windows)]
    let owner_hwnd = window
        .hwnd()
        .map_err(|error| format!("failed to identify instruction window: {error}"))?
        .0 as isize;
    #[cfg(not(windows))]
    let owner_hwnd = {
        let _ = window;
        0
    };

    tauri::async_runtime::spawn_blocking(move || choose_instruction_root_blocking(owner_hwnd))
        .await
        .map_err(|error| format!("instruction folder picker task failed: {error}"))?
}

pub(super) fn choose_instruction_root_blocking(
    _owner_hwnd: isize,
) -> Result<Option<InstructionRoot>, String> {
    #[cfg(windows)]
    {
        std::thread::spawn(move || choose_instruction_root_sta(_owner_hwnd))
            .join()
            .map_err(|_| "instruction folder picker thread panicked".to_string())?
    }

    #[cfg(not(windows))]
    Err("instruction folder picker is unsupported on this platform".to_string())
}

#[cfg(windows)]
pub(super) fn choose_instruction_root_sta(
    owner_hwnd: isize,
) -> Result<Option<InstructionRoot>, String> {
    unsafe {
        let _guard = crate::win32_com::init_apartment()
            .map_err(|error| format!("failed to initialize instruction folder picker: {error}"))?;
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
            .map_err(|error| format!("failed to create instruction folder picker: {error}"))?;
        let options = dialog.GetOptions().map_err(|error| {
            format!("failed to read instruction folder picker options: {error}")
        })?;
        dialog
            .SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR)
            .map_err(|error| format!("failed to configure instruction folder picker: {error}"))?;
        let owner = HWND(owner_hwnd as *mut std::ffi::c_void);
        if let Err(error) = dialog.Show(Some(owner)) {
            if error.code() == windows_core::HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(None);
            }
            return Err(format!("instruction folder picker failed: {error}"));
        }
        let item = dialog
            .GetResult()
            .map_err(|error| format!("failed to read instruction folder selection: {error}"))?;
        let selected = item
            .GetDisplayName(SIGDN_FILESYSPATH)
            .map_err(|error| format!("failed to read instruction folder path: {error}"))?;
        let selected_text = selected.to_string();
        CoTaskMemFree(Some(selected.0.cast()));
        let selected_text = selected_text
            .map_err(|error| format!("instruction folder picker returned invalid text: {error}"))?;
        validate_instruction_root(selected_text).map(Some)
    }
}

#[derive(serde::Serialize)]
pub struct InstructionRootListing {
    roots: Vec<InstructionRoot>,
    hotkeys: [Option<String>; 4],
}

// Share the settings read with the viewer's Ctrl+W check. File operations still
// validate their own paths against the current configuration.
#[tauri::command(async)]
pub fn list_instruction_roots(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<InstructionRootListing, String> {
    let _reset_guard = state.begin_app_write()?;
    let _write_guard = state
        .config_write_lock
        .lock()
        .map_err(|_| "failed to lock config writes".to_string())?;
    let settings = load_config_internal(&app)?.config.settings;
    let roots = settings
        .instruction_folders
        .unwrap_or_default()
        .into_iter()
        .map(
            |configured| match validate_root_path(Path::new(&configured)) {
                Ok(root) => available_root(root),
                Err(error) => InstructionRoot {
                    name: root_name(Path::new(&configured)),
                    path: configured,
                    available: false,
                    error: Some(error),
                },
            },
        )
        .collect();
    Ok(InstructionRootListing {
        roots,
        hotkeys: [
            settings.focus_hotkey,
            settings.launcher_hotkey,
            settings.mini_hotkey,
            settings.instruction_hotkey,
        ],
    })
}

pub(crate) fn normalize_instruction_folder_settings(folders: &[String]) -> Vec<String> {
    let mut normalized = Vec::new();
    let mut seen = HashSet::new();
    for folder in folders {
        let Some(folder) = normalize_local_drive_path_text(folder) else {
            continue;
        };
        if seen.insert(path_key(&folder)) {
            normalized.push(folder);
        }
        if normalized.len() >= INSTRUCTION_FOLDER_LIMIT {
            break;
        }
    }
    normalized
}

pub(crate) struct InstructionFolderReconciliation {
    pub folders: Vec<String>,
    pub identities: Vec<InstructionFolderIdentity>,
    pub renamed: Vec<(String, String)>,
}

pub(crate) fn reconcile_instruction_folder_settings(
    folders: &[String],
    identities: &[InstructionFolderIdentity],
) -> InstructionFolderReconciliation {
    let folders = normalize_instruction_folder_settings(folders);
    let mut resolved_folders = Vec::new();
    let mut resolved_identities = Vec::new();
    let mut renamed = Vec::new();
    let mut seen = HashSet::new();

    for folder in folders {
        let saved_identity = identities
            .iter()
            .find(|identity| path_key(&identity.path) == path_key(&folder))
            .filter(|identity| valid_instruction_folder_identity(&identity.identity));
        let existing = validate_root_path(Path::new(&folder)).ok();
        let resolved = existing.or_else(|| {
            saved_identity.and_then(|identity| {
                find_renamed_instruction_root(Path::new(&folder), &identity.identity)
            })
        });
        let resolved_path = resolved
            .as_deref()
            .map(path_for_response)
            .unwrap_or_else(|| folder.clone());
        if !seen.insert(path_key(&resolved_path)) {
            continue;
        }
        if path_key(&resolved_path) != path_key(&folder) {
            renamed.push((folder.clone(), resolved_path.clone()));
        }
        let identity = resolved
            .as_deref()
            .and_then(instruction_folder_identity)
            .or_else(|| saved_identity.map(|identity| identity.identity.clone()));
        if let Some(identity) = identity {
            resolved_identities.push(InstructionFolderIdentity {
                path: resolved_path.clone(),
                identity,
            });
        }
        resolved_folders.push(resolved_path);
    }

    InstructionFolderReconciliation {
        folders: resolved_folders,
        identities: resolved_identities,
        renamed,
    }
}

pub(super) fn valid_instruction_folder_identity(identity: &str) -> bool {
    (identity.len() == 25
        && identity.as_bytes().get(8) == Some(&b':')
        && identity
            .bytes()
            .enumerate()
            .all(|(index, byte)| index == 8 || byte.is_ascii_hexdigit()))
        || valid_extended_instruction_folder_identity(identity)
}

pub(super) fn valid_extended_instruction_folder_identity(identity: &str) -> bool {
    identity.len() == 49
        && identity.as_bytes().get(16) == Some(&b':')
        && identity
            .bytes()
            .enumerate()
            .all(|(index, byte)| index == 16 || byte.is_ascii_hexdigit())
}

#[cfg(windows)]
pub(super) fn instruction_folder_identity(path: &Path) -> Option<String> {
    let directory = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)
        .ok()?;
    let mut information = FILE_ID_INFO::default();
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(directory.as_raw_handle()),
            FileIdInfo,
            (&mut information as *mut FILE_ID_INFO).cast(),
            std::mem::size_of::<FILE_ID_INFO>() as u32,
        )
        .ok()?;
    }
    let file_id = information
        .FileId
        .Identifier
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect::<String>();
    Some(format!("{:016X}:{file_id}", information.VolumeSerialNumber))
}

#[cfg(windows)]
pub(super) fn legacy_instruction_folder_identity(path: &Path) -> Option<String> {
    let directory = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)
        .ok()?;
    let mut information = BY_HANDLE_FILE_INFORMATION::default();
    unsafe {
        GetFileInformationByHandle(HANDLE(directory.as_raw_handle()), &mut information).ok()?;
    }
    let volume = information.dwVolumeSerialNumber;
    let file_index =
        (u64::from(information.nFileIndexHigh) << 32) | u64::from(information.nFileIndexLow);
    Some(format!("{volume:08X}:{file_index:016X}"))
}

#[cfg(not(windows))]
pub(super) fn instruction_folder_identity(_path: &Path) -> Option<String> {
    None
}

#[cfg(windows)]
pub(super) fn instruction_folder_identity_matches(path: &Path, expected_identity: &str) -> bool {
    instruction_folder_identity(path).as_deref() == Some(expected_identity)
        || legacy_instruction_folder_identity(path).as_deref() == Some(expected_identity)
}

#[cfg(not(windows))]
pub(super) fn instruction_folder_identity_matches(_path: &Path, _expected_identity: &str) -> bool {
    false
}

pub(super) fn find_renamed_instruction_root(
    path: &Path,
    expected_identity: &str,
) -> Option<PathBuf> {
    let parent = path.parent()?;
    for entry in fs::read_dir(parent).ok()?.take(10_000).flatten() {
        let candidate = entry.path();
        if !instruction_folder_identity_matches(&candidate, expected_identity) {
            continue;
        }
        if let Ok(validated) = validate_root_path(&candidate) {
            return Some(validated);
        }
    }
    None
}

pub(super) fn read_configured_root_strings() -> Result<Vec<String>, String> {
    let path = config_path()?;
    let raw = fs::read_to_string(&path)
        .map_err(|error| format!("failed to read {}: {error}", path.display()))?;
    let value: Value = serde_json::from_str(&raw)
        .map_err(|error| format!("config.json is not valid JSON: {error}"))?;
    let Some(folders) = value
        .get("settings")
        .and_then(|settings| settings.get("instructionFolders"))
    else {
        return Ok(Vec::new());
    };
    let folders = folders
        .as_array()
        .ok_or_else(|| "settings.instructionFolders must be an array".to_string())?;
    if folders.len() > INSTRUCTION_FOLDER_LIMIT {
        return Err(format!(
            "settings.instructionFolders exceeds the {INSTRUCTION_FOLDER_LIMIT} folder limit"
        ));
    }

    let mut result = Vec::new();
    let mut seen = HashSet::new();
    for folder in folders {
        let raw = folder
            .as_str()
            .ok_or_else(|| "settings.instructionFolders contains a non-string value".to_string())?;
        let normalized = normalize_local_drive_path_text(raw).ok_or_else(|| {
            format!("registered instruction root is not a local drive path: {raw}")
        })?;
        if !seen.insert(path_key(&normalized)) {
            return Err("settings.instructionFolders contains a duplicate path".to_string());
        }
        result.push(normalized);
    }
    Ok(result)
}

pub(super) fn available_root(path: PathBuf) -> InstructionRoot {
    InstructionRoot {
        name: root_name(&path),
        path: path_for_response(&path),
        available: true,
        error: None,
    }
}

pub(super) fn validate_root_path(path: &Path) -> Result<PathBuf, String> {
    let raw = path.to_string_lossy();
    if normalize_local_drive_path_text(&raw).is_none() {
        return Err("instruction root must be an absolute local drive path".to_string());
    }
    if !is_local_drive_path(path) {
        return Err("instruction root must be on a local Windows drive".to_string());
    }
    reject_parent_components(path)?;
    let metadata = fs::symlink_metadata(path).map_err(|error| {
        format!(
            "failed to inspect instruction root {}: {error}",
            path.display()
        )
    })?;
    if is_blocked_reparse_point(path, &metadata) {
        return Err(
            "instruction root cannot be a symlink, junction, or unsupported reparse point"
                .to_string(),
        );
    }
    if !metadata.is_dir() {
        return Err("instruction root is not a directory".to_string());
    }
    let canonical = fs::canonicalize(path)
        .map_err(|error| format!("failed to canonicalize instruction root: {error}"))?;
    if normalize_local_drive_path_text(&canonical.to_string_lossy()).is_none() {
        return Err("canonical instruction root is not a local drive path".to_string());
    }
    Ok(canonical)
}

#[cfg(windows)]
pub(super) fn is_local_drive_path(path: &Path) -> bool {
    let Some(normalized) = normalize_local_drive_path_text(&path.to_string_lossy()) else {
        return false;
    };
    let drive_root = &normalized[..3];
    let wide: Vec<u16> = std::ffi::OsStr::new(drive_root)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let drive_type = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
    !matches!(drive_type, 0 | 1 | 4)
}

#[cfg(not(windows))]
pub(super) fn is_local_drive_path(_path: &Path) -> bool {
    false
}

/// V160-B1: the configured roots, for the ZIP book commands (same read as the other commands).
pub(crate) fn configured_instruction_roots() -> Result<Vec<String>, String> {
    read_configured_root_strings()
}
