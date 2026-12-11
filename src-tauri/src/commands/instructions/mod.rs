#[cfg(test)]
mod tests;

mod clips;
mod fs_ops;
mod roots;
mod shell_win;

pub use clips::*;
pub use fs_ops::*;
pub use roots::*;
pub use shell_win::*;

use std::collections::HashSet;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::Value;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::models::{
    InstructionEntry, InstructionFileInfo, InstructionFolderIdentity, InstructionFolderSummary,
    InstructionReadResponse, InstructionRecycleResponse, InstructionRenameResponse,
    InstructionRoot, InstructionWriteResponse, CLIP_COLLECTION_EXTENSION,
    CLIP_COLLECTION_JSON_MAX_BYTES, CLIP_COLLECTION_VERSION, INSTRUCTION_FILE_MAX_BYTES,
    INSTRUCTION_FOLDER_LIMIT, INSTRUCTION_MHTML_MAX_BYTES, INSTRUCTION_NAME_MAX_CHARS,
};

use super::config::{config_path, load_config_internal};
use crate::state::AppState;
use tauri::State;

#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
#[cfg(windows)]
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
#[cfg(windows)]
use std::os::windows::io::AsRawHandle;
#[cfg(all(windows, test))]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use windows::Win32::Foundation::{ERROR_CANCELLED, HANDLE, HWND};
#[cfg(windows)]
use windows::Win32::Storage::FileSystem::{
    FileAttributeTagInfo, FileIdInfo, GetDriveTypeW, GetFileInformationByHandle,
    GetFileInformationByHandleEx, ReplaceFileW, BY_HANDLE_FILE_INFORMATION,
    FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_ID_INFO, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, REPLACE_FILE_FLAGS,
};
#[cfg(windows)]
use windows::Win32::System::Com::{
    CoCreateInstance, CoTaskMemFree, IBindCtx, CLSCTX_INPROC_SERVER,
};
#[cfg(windows)]
use windows::Win32::System::SystemServices::{IO_REPARSE_TAG_CLOUD, IO_REPARSE_TAG_CLOUD_MASK};
#[cfg(windows)]
use windows::Win32::UI::Shell::{
    FileOpenDialog, FileOperation, IFileOpenDialog, IFileOperation, IFileOperationProgressSink,
    IShellItem, SHCreateItemFromParsingName, FOFX_RECYCLEONDELETE, FOF_NOCONFIRMATION,
    FOF_NOERRORUI, FOF_NORECURSEREPARSE, FOF_SILENT, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR,
    FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
};
#[cfg(windows)]
use windows_core::PCWSTR;

const UTF8_BOM: &[u8] = b"\xEF\xBB\xBF";
const SEARCH_RESULT_LIMIT: usize = 500;
const SEARCH_ENTRY_LIMIT: usize = 50_000;
#[cfg(windows)]
const FILE_ATTRIBUTE_REPARSE_POINT_VALUE: u32 = 0x0000_0400;
#[cfg(all(windows, test))]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);
struct ValidatedTarget {
    root: PathBuf,
    path: PathBuf,
    metadata: Metadata,
    file: Option<File>,
}

#[cfg(windows)]
fn open_instruction_file_handle(path: &Path) -> Result<File, String> {
    OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_DELETE.0)
        .open(path)
        .map_err(|error| {
            format!(
                "failed to lock instruction file {}: {error}",
                path.display()
            )
        })
}

#[cfg(not(windows))]
fn open_instruction_file_handle(path: &Path) -> Result<File, String> {
    File::open(path).map_err(|error| format!("failed to open {}: {error}", path.display()))
}

#[cfg(windows)]
fn ensure_single_link(file: &File) -> Result<(), String> {
    let mut information = BY_HANDLE_FILE_INFORMATION::default();
    unsafe {
        GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut information)
            .map_err(|error| format!("failed to inspect instruction file links: {error}"))?;
    }
    if information.nNumberOfLinks > 1 {
        return Err("instruction files with hard links are not supported".to_string());
    }
    Ok(())
}

#[cfg(not(windows))]
fn ensure_single_link(_file: &File) -> Result<(), String> {
    Ok(())
}

fn validate_existing_target(path: &Path, roots: &[String]) -> Result<ValidatedTarget, String> {
    reject_parent_components(path)?;
    if normalize_local_drive_path_text(&path.to_string_lossy()).is_none() {
        return Err("instruction path must be an absolute local drive path".to_string());
    }

    let mut candidates: Vec<&String> = roots
        .iter()
        .filter(|root| path_is_within_text(path, Path::new(root)))
        .collect();
    candidates.sort_by_key(|root| std::cmp::Reverse(path_key(root).len()));
    if candidates.is_empty() {
        return Err("instruction path is outside the registered roots".to_string());
    }

    let mut last_root_error = None;
    for configured_root in candidates {
        let root = match validate_root_path(Path::new(configured_root)) {
            Ok(root) => root,
            Err(error) => {
                last_root_error = Some(error);
                continue;
            }
        };
        ensure_no_reparse_chain(Path::new(configured_root), path)?;
        let canonical = fs::canonicalize(path)
            .map_err(|error| format!("failed to canonicalize instruction path: {error}"))?;
        if !path_is_within(&canonical, &root) {
            return Err("canonical instruction path is outside the registered root".to_string());
        }
        ensure_no_reparse_chain(&root, &canonical)?;
        let metadata = fs::symlink_metadata(&canonical)
            .map_err(|error| format!("failed to inspect {}: {error}", canonical.display()))?;
        if is_blocked_reparse_point(&canonical, &metadata) {
            return Err(
                "instruction path cannot be a symlink, junction, or unsupported reparse point"
                    .to_string(),
            );
        }
        let file = if metadata.is_file() {
            let file = open_instruction_file_handle(&canonical)?;
            ensure_single_link(&file)?;
            Some(file)
        } else {
            None
        };
        return Ok(ValidatedTarget {
            root,
            path: canonical,
            metadata,
            file,
        });
    }

    Err(last_root_error
        .unwrap_or_else(|| "no registered instruction root is available".to_string()))
}

fn validate_instruction_file(path: &Path, roots: &[String]) -> Result<ValidatedTarget, String> {
    let target = validate_existing_target(path, roots)?;
    if !target.metadata.is_file() {
        return Err("instruction path is not a file".to_string());
    }
    if !is_instruction_file(&target.path) {
        return Err(
            "only .md, .txt, .html, .mhtml, .mht, and .zip instruction files are supported"
                .to_string(),
        );
    }
    Ok(target)
}

fn validate_instruction_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("instruction name cannot be empty".to_string());
    }
    if name.chars().count() > INSTRUCTION_NAME_MAX_CHARS {
        return Err(format!(
            "instruction name exceeds {INSTRUCTION_NAME_MAX_CHARS} characters"
        ));
    }
    if name == "." || name == ".." || name.contains("..") && name.chars().all(|c| c == '.') {
        return Err("instruction name cannot be . or ..".to_string());
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Err("instruction name cannot end with a dot or space".to_string());
    }
    if name.chars().any(|character| {
        character < ' '
            || matches!(
                character,
                '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
            )
    }) {
        return Err("instruction name contains a forbidden Windows character".to_string());
    }
    if is_reserved_device_name(name) {
        return Err("instruction name is reserved by Windows".to_string());
    }
    Ok(())
}

/// A name Windows keeps for a device (`CON`, `NUL`, `COM1`, `LPT¹`, `CONIN$` …), with or without
/// an extension (`nul.txt` is the device too). v1.8.0 E2 (敵対的レビュー M-6): the superscript
/// numbers and `CONIN$` / `CONOUT$` are included, and any part of a path is checked with it.
fn is_reserved_device_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or(name)
        .trim_end_matches(' ')
        .to_uppercase();
    let numbered = |prefix: &str| {
        stem.strip_prefix(prefix).is_some_and(|number| {
            matches!(
                number,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    };
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || numbered("COM")
        || numbered("LPT")
}

fn normalize_extension(extension: &str) -> Result<String, String> {
    let extension = extension
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();
    if matches!(extension.as_str(), "md" | "txt") {
        Ok(extension)
    } else {
        Err("instruction extension must be md or txt".to_string())
    }
}

fn is_instruction_file(path: &Path) -> bool {
    instruction_extension(path).is_some()
}

fn is_editable_instruction_file(path: &Path) -> bool {
    matches!(instruction_extension(path).as_deref(), Some("md" | "txt"))
}

fn instruction_extension(path: &Path) -> Option<String> {
    let extension = path.extension()?.to_string_lossy().to_ascii_lowercase();
    matches!(
        extension.as_str(),
        "md" | "txt" | "html" | "mhtml" | "mht" | "zip"
    )
    .then_some(extension)
}

fn is_mhtml_instruction(path: &Path) -> bool {
    matches!(
        instruction_extension(path).as_deref(),
        Some("mhtml" | "mht")
    )
}

fn ensure_destination_within_root(root: &Path, destination: &Path) -> Result<(), String> {
    reject_parent_components(destination)?;
    if !path_is_within(destination, root) {
        return Err("instruction destination is outside the registered root".to_string());
    }
    Ok(())
}

fn ensure_no_reparse_chain(root: &Path, target: &Path) -> Result<(), String> {
    if !path_is_within_text(target, root) {
        return Err("instruction path is outside the registered root".to_string());
    }
    let root_key = path_key(&root.to_string_lossy());
    let mut current = Some(target);
    while let Some(path) = current {
        let metadata = fs::symlink_metadata(path)
            .map_err(|error| format!("failed to inspect {}: {error}", path.display()))?;
        if is_blocked_reparse_point(path, &metadata) {
            return Err(format!(
                "instruction path contains a symlink, junction, or unsupported reparse point: {}",
                path.display()
            ));
        }
        if path_key(&path.to_string_lossy()) == root_key {
            return Ok(());
        }
        current = path.parent();
    }
    Err("instruction path did not resolve back to its registered root".to_string())
}

#[cfg(windows)]
fn is_blocked_reparse_point(path: &Path, metadata: &Metadata) -> bool {
    if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT_VALUE == 0 {
        return false;
    }
    reparse_tag(path).is_none_or(|tag| !is_cloud_reparse_tag(tag))
}

#[cfg(windows)]
fn reparse_tag(path: &Path) -> Option<u32> {
    let metadata = fs::symlink_metadata(path).ok()?;
    let mut flags = FILE_FLAG_OPEN_REPARSE_POINT.0;
    if metadata.is_dir() {
        flags |= FILE_FLAG_BACKUP_SEMANTICS.0;
    }
    let handle = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0 | FILE_SHARE_DELETE.0)
        .custom_flags(flags)
        .open(path)
        .ok()?;
    let mut information = FILE_ATTRIBUTE_TAG_INFO::default();
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(handle.as_raw_handle()),
            FileAttributeTagInfo,
            (&mut information as *mut FILE_ATTRIBUTE_TAG_INFO).cast(),
            std::mem::size_of::<FILE_ATTRIBUTE_TAG_INFO>() as u32,
        )
        .ok()?;
    }
    Some(information.ReparseTag)
}

#[cfg(windows)]
fn is_cloud_reparse_tag(tag: u32) -> bool {
    tag & !IO_REPARSE_TAG_CLOUD_MASK == IO_REPARSE_TAG_CLOUD
}

#[cfg(not(windows))]
fn is_blocked_reparse_point(_path: &Path, metadata: &Metadata) -> bool {
    metadata.file_type().is_symlink()
}

fn reject_parent_components(path: &Path) -> Result<(), String> {
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("instruction path cannot contain .. traversal".to_string());
    }
    Ok(())
}

fn normalize_local_drive_path_text(path: &str) -> Option<String> {
    let mut normalized = path.trim().replace('/', "\\");
    if normalized
        .get(..8)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("\\\\?\\UNC\\"))
        || normalized.starts_with("\\\\.\\")
    {
        return None;
    }
    if let Some(stripped) = normalized.strip_prefix("\\\\?\\") {
        normalized = stripped.to_string();
    }
    if normalized.starts_with("\\\\") {
        return None;
    }
    let bytes = normalized.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' {
        return None;
    }
    while normalized.len() > 3 && normalized.ends_with('\\') {
        normalized.pop();
    }
    // v1.8.0 E2 (敵対的レビュー M-6): no `:` after the drive (an NTFS stream, `file.txt:hidden`),
    // and no part of the path named like a device (`…\NUL`).
    if normalized[2..].contains(':') {
        return None;
    }
    if normalized[3..]
        .split('\\')
        .any(|part| !part.is_empty() && is_reserved_device_name(part))
    {
        return None;
    }
    let path = Path::new(&normalized);
    if path
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return None;
    }
    Some(normalized)
}

fn path_key(path: &str) -> String {
    normalize_local_drive_path_text(path)
        .unwrap_or_else(|| path.trim().replace('/', "\\"))
        .to_lowercase()
}

fn path_is_within_text(path: &Path, root: &Path) -> bool {
    let path = path_key(&path.to_string_lossy());
    let root = path_key(&root.to_string_lossy());
    path == root
        || path
            .strip_prefix(&root)
            .is_some_and(|rest| root.ends_with('\\') || rest.starts_with('\\'))
}

pub(crate) fn path_is_within(path: &Path, root: &Path) -> bool {
    path_is_within_text(path, root)
}

fn paths_equal(left: &Path, right: &Path) -> bool {
    path_key(&left.to_string_lossy()) == path_key(&right.to_string_lossy())
}

pub(crate) fn path_for_response(path: &Path) -> String {
    normalize_local_drive_path_text(&path.to_string_lossy())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

fn file_name_text(path: &Path) -> Result<String, String> {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .ok_or_else(|| format!("instruction path has no file name: {}", path.display()))
}

fn root_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| path_for_response(path))
}
