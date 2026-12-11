//! Calls into the Windows shell: the recycle bin, showing in Explorer and opening with the default app.

use super::*;

#[tauri::command]
pub fn move_instruction_to_recycle_bin(path: String) -> Result<InstructionRecycleResponse, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_existing_target(Path::new(&path), &roots)?;
    if paths_equal(&target.root, &target.path) {
        return Err("registered instruction roots cannot be moved to the recycle bin".to_string());
    }
    if target.metadata.is_file() && !is_instruction_file(&target.path) {
        return Err(
            "only .md, .txt, .html, .mhtml, .mht, and .zip instruction files are supported"
                .to_string(),
        );
    }
    if !target.metadata.is_file() && !target.metadata.is_dir() {
        return Err("instruction path is neither a file nor a directory".to_string());
    }
    let response_path = path_for_response(&target.path);
    let revalidated = validate_existing_target(&target.path, &roots)?;
    crate::commands::instruction_books::evict_books_under_path(&revalidated.path);
    recycle_path(revalidated.path)?;
    Ok(InstructionRecycleResponse {
        path: response_path,
    })
}

#[tauri::command]
pub fn open_instruction_in_default_editor(app: AppHandle, path: String) -> Result<String, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_instruction_file(Path::new(&path), &roots)?;
    let response_path = path_for_response(&target.path);
    validate_instruction_file(&target.path, &roots)?;
    app.opener()
        .open_path(response_path.clone(), None::<&str>)
        .map_err(|error| format!("failed to open instruction: {error}"))?;
    Ok(response_path)
}

#[tauri::command]
pub fn open_instruction_folder(app: AppHandle, path: String) -> Result<String, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_existing_target(Path::new(&path), &roots)?;
    if !target.metadata.is_dir() {
        return Err("instruction path is not a directory".to_string());
    }
    let response_path = path_for_response(&target.path);
    validate_existing_target(&target.path, &roots)?;
    app.opener()
        .open_path(response_path.clone(), None::<&str>)
        .map_err(|error| format!("failed to open instruction folder: {error}"))?;
    Ok(response_path)
}

pub(super) fn instruction_explorer_folder(target: &ValidatedTarget) -> Result<PathBuf, String> {
    if target.metadata.is_dir() {
        return Ok(target.path.clone());
    }
    target
        .path
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "instruction file has no parent folder".to_string())
}

#[tauri::command]
pub fn reveal_instruction_in_explorer(path: String) -> Result<String, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_existing_target(Path::new(&path), &roots)?;
    if target.metadata.is_file() && !is_instruction_file(&target.path) {
        return Err(
            "only .md, .txt, .html, .mhtml, .mht, and .zip instruction files are supported"
                .to_string(),
        );
    }
    validate_existing_target(&target.path, &roots)?;
    let folder = instruction_explorer_folder(&target)?;
    validate_existing_target(&folder, &roots)?;
    let response_path = path_for_response(&folder);

    #[cfg(windows)]
    {
        std::process::Command::new(crate::system_exe::explorer())
            .arg(&response_path)
            .spawn()
            .map_err(|error| format!("failed to open instruction folder: {error}"))?;
        Ok(response_path)
    }

    #[cfg(not(windows))]
    Err("revealing instruction paths is unsupported on this platform".to_string())
}

#[cfg(windows)]
pub(super) fn recycle_path(path: PathBuf) -> Result<(), String> {
    std::thread::spawn(move || recycle_path_sta(&path))
        .join()
        .map_err(|_| "recycle bin operation thread panicked".to_string())?
}

/// A path the shell can parse: canonical paths carry a `\\?\` prefix that the shell item
/// refuses, so the prefix is taken off (and the UNC spelling is put back).
#[cfg(windows)]
fn plain_shell_path(path: &Path) -> String {
    let text = path.to_string_lossy().to_string();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text
    }
}

#[cfg(windows)]
pub(super) fn recycle_path_sta(path: &Path) -> Result<(), String> {
    // The tree's paths are canonicalized with a `\\?\` prefix the shell item refuses; without
    // this the video of a clip would stay on disk while clips.json forgets it.
    let parsed = plain_shell_path(path);
    let path_wide: Vec<u16> = parsed.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let _guard = crate::win32_com::init_apartment()
            .map_err(|error| format!("failed to initialize recycle bin COM operation: {error}"))?;
        let item: IShellItem =
            SHCreateItemFromParsingName(PCWSTR(path_wide.as_ptr()), None::<&IBindCtx>)
                .map_err(|error| format!("failed to create recycle bin shell item: {error}"))?;
        let operation: IFileOperation =
            CoCreateInstance(&FileOperation, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| format!("failed to create recycle bin operation: {error}"))?;
        operation
            .SetOperationFlags(
                FOFX_RECYCLEONDELETE
                    | FOF_NOCONFIRMATION
                    | FOF_NOERRORUI
                    | FOF_NORECURSEREPARSE
                    | FOF_SILENT,
            )
            .map_err(|error| format!("failed to configure recycle bin operation: {error}"))?;
        operation
            .DeleteItem(&item, None::<&IFileOperationProgressSink>)
            .map_err(|error| format!("failed to queue recycle bin operation: {error}"))?;
        operation
            .PerformOperations()
            .map_err(|error| format!("recycle bin operation failed: {error}"))?;
        if operation
            .GetAnyOperationsAborted()
            .map_err(|error| format!("failed to verify recycle bin operation: {error}"))?
            .as_bool()
        {
            return Err("recycle bin operation was aborted".to_string());
        }
    }
    if path.exists() {
        return Err("recycle bin operation did not move the instruction path".to_string());
    }
    Ok(())
}

#[cfg(not(windows))]
pub(super) fn recycle_path(_path: PathBuf) -> Result<(), String> {
    Err("moving instructions to the recycle bin is unsupported on this platform".to_string())
}
