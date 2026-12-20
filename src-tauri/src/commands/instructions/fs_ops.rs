//! File operations: list, search, read, write, rename, create and move instruction files.

use super::*;

// Keep viewer reads off the window thread so slow files cannot block the first show.
#[tauri::command(async)]
pub fn list_instruction_directory(path: String) -> Result<Vec<InstructionEntry>, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_existing_target(Path::new(&path), &roots)?;
    if !target.metadata.is_dir() || is_clip_collection_dir(&target.path, &target.metadata) {
        return Err("instruction path is not a directory".to_string());
    }

    let mut entries = Vec::new();
    for entry in fs::read_dir(&target.path)
        .map_err(|error| format!("failed to read {}: {error}", target.path.display()))?
    {
        let entry = entry.map_err(|error| format!("failed to read directory entry: {error}"))?;
        let entry_path = entry.path();
        let metadata = match fs::symlink_metadata(&entry_path) {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        if is_blocked_reparse_point(&entry_path, &metadata) {
            continue;
        }
        if metadata.is_dir() || (metadata.is_file() && is_instruction_file(&entry_path)) {
            entries.push(entry_from_metadata(&entry_path, &metadata)?);
        }
    }
    sort_entries(&mut entries);
    Ok(entries)
}

#[tauri::command(async)]
pub fn search_instruction_files(query: String) -> Result<Vec<InstructionEntry>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if query.chars().count() > 128 {
        return Err("instruction search query is too long".to_string());
    }
    let query = query.to_lowercase();
    let configured = read_configured_root_strings()?;
    let mut roots = Vec::new();
    for configured_root in configured {
        if let Ok(root) = validate_root_path(Path::new(&configured_root)) {
            roots.push(root);
        }
    }
    if roots.is_empty() {
        return Ok(Vec::new());
    }

    roots.sort_by_key(|root| path_key(&root.to_string_lossy()).len());
    let mut distinct_roots: Vec<PathBuf> = Vec::new();
    for root in roots {
        if !distinct_roots
            .iter()
            .any(|existing| path_is_within(&root, existing))
        {
            distinct_roots.push(root);
        }
    }

    search_instruction_files_in_roots(&query, distinct_roots)
}

pub(super) fn search_instruction_files_in_roots(
    query: &str,
    roots: Vec<PathBuf>,
) -> Result<Vec<InstructionEntry>, String> {
    let mut results = Vec::new();
    let mut scanned = 0usize;
    let mut stack: Vec<(PathBuf, PathBuf)> =
        roots.into_iter().map(|root| (root.clone(), root)).collect();
    while let Some((directory, root)) = stack.pop() {
        let read_dir = match fs::read_dir(&directory) {
            Ok(read_dir) => read_dir,
            Err(_) => continue,
        };
        for entry in read_dir.flatten() {
            scanned += 1;
            if scanned > SEARCH_ENTRY_LIMIT {
                return Err(format!(
                    "instruction search exceeded the {SEARCH_ENTRY_LIMIT} item safety limit"
                ));
            }
            let path = entry.path();
            let metadata = match fs::symlink_metadata(&path) {
                Ok(metadata) => metadata,
                Err(_) => continue,
            };
            if is_blocked_reparse_point(&path, &metadata) {
                continue;
            }

            let name_matches = path_matches_instruction_search(&path, &root, query);
            if metadata.is_dir() {
                if name_matches {
                    results.push(entry_from_metadata(&path, &metadata)?);
                }
                // v1.8.0 C1: a clip collection is one item; its clips.md and media are not
                // instructions of their own.
                if !is_clip_collection_dir(&path, &metadata) {
                    stack.push((path, root.clone()));
                }
            } else if metadata.is_file() && is_instruction_file(&path) && name_matches {
                results.push(entry_from_metadata(&path, &metadata)?);
            }
            if results.len() >= SEARCH_RESULT_LIMIT {
                sort_entries(&mut results);
                return Ok(results);
            }
        }
    }
    sort_entries(&mut results);
    Ok(results)
}

pub(super) fn path_matches_instruction_search(path: &Path, root: &Path, query: &str) -> bool {
    root.file_name()
        .is_some_and(|name| name.to_string_lossy().to_lowercase().contains(query))
        || path.strip_prefix(root).is_ok_and(|relative| {
            relative.components().any(|component| {
                component
                    .as_os_str()
                    .to_string_lossy()
                    .to_lowercase()
                    .contains(query)
            })
        })
}

#[tauri::command(async)]
pub fn read_instruction(app: AppHandle, path: String) -> Result<InstructionReadResponse, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_instruction_file(Path::new(&path), &roots)?;
    app.asset_protocol_scope()
        .allow_directory(&target.root, true)
        .map_err(|error| format!("failed to allow instruction assets: {error}"))?;
    read_instruction_for_roots(&target.path, &roots)
}

/// Metadata only. MHTML is read as bytes, so its content is not part of this response.
#[tauri::command(async)]
pub fn read_instruction_info(path: String) -> Result<InstructionFileInfo, String> {
    let roots = read_configured_root_strings()?;
    instruction_file_info_for_roots(Path::new(&path), &roots)
}

/// MHTML is returned as raw bytes so the webview can decode the declared charsets.
#[tauri::command(async)]
pub fn read_instruction_bytes(
    app: AppHandle,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_instruction_file(Path::new(&path), &roots)?;
    app.asset_protocol_scope()
        .allow_directory(&target.root, true)
        .map_err(|error| format!("failed to allow instruction assets: {error}"))?;
    let bytes = read_mhtml_bytes_for_roots(&target.path, &roots)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn write_instruction(
    path: String,
    content: String,
    expected_modified_at: u64,
) -> Result<InstructionWriteResponse, String> {
    let roots = read_configured_root_strings()?;
    write_instruction_for_roots(Path::new(&path), &content, expected_modified_at, &roots)
}

#[tauri::command]
pub fn create_instruction_file(
    parent: String,
    name: String,
    extension: String,
) -> Result<InstructionEntry, String> {
    validate_instruction_name(&name)?;
    let extension = normalize_extension(&extension)?;
    let roots = read_configured_root_strings()?;
    let parent = validate_existing_target(Path::new(&parent), &roots)?;
    if !parent.metadata.is_dir() || is_clip_collection_dir(&parent.path, &parent.metadata) {
        return Err("instruction parent is not a directory".to_string());
    }
    let destination = parent.path.join(format!("{name}.{extension}"));
    ensure_destination_within_root(&parent.root, &destination)?;
    validate_existing_target(&parent.path, &roots)?;

    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&destination)
        .map_err(|error| format!("failed to create {}: {error}", destination.display()))?;
    let sync_result = file
        .flush()
        .and_then(|_| file.sync_all())
        .map_err(|error| format!("failed to sync {}: {error}", destination.display()));
    drop(file);
    if let Err(error) = sync_result {
        let _ = fs::remove_file(&destination);
        return Err(error);
    }
    let metadata = fs::symlink_metadata(&destination)
        .map_err(|error| format!("failed to inspect {}: {error}", destination.display()))?;
    entry_from_metadata(&destination, &metadata)
}

#[tauri::command]
pub fn create_instruction_folder(parent: String, name: String) -> Result<InstructionEntry, String> {
    validate_instruction_name(&name)?;
    reject_clip_collection_folder_name(&name)?;
    let roots = read_configured_root_strings()?;
    let parent = validate_existing_target(Path::new(&parent), &roots)?;
    if !parent.metadata.is_dir() || is_clip_collection_dir(&parent.path, &parent.metadata) {
        return Err("instruction parent is not a directory".to_string());
    }
    let destination = parent.path.join(name);
    ensure_destination_within_root(&parent.root, &destination)?;
    validate_existing_target(&parent.path, &roots)?;
    fs::create_dir(&destination)
        .map_err(|error| format!("failed to create {}: {error}", destination.display()))?;
    let metadata = fs::symlink_metadata(&destination)
        .map_err(|error| format!("failed to inspect {}: {error}", destination.display()))?;
    entry_from_metadata(&destination, &metadata)
}

#[tauri::command]
pub fn rename_instruction_file(
    path: String,
    new_name: String,
) -> Result<InstructionRenameResponse, String> {
    rename_instruction(Path::new(&path), &new_name, false)
}

#[tauri::command]
pub fn rename_instruction_folder(
    path: String,
    new_name: String,
) -> Result<InstructionRenameResponse, String> {
    rename_instruction(Path::new(&path), &new_name, true)
}

#[tauri::command]
pub fn inspect_instruction_folder(path: String) -> Result<InstructionFolderSummary, String> {
    let roots = read_configured_root_strings()?;
    let target = validate_existing_target(Path::new(&path), &roots)?;
    if !target.metadata.is_dir() {
        return Err("instruction path is not a directory".to_string());
    }

    summarize_instruction_folder(&target.path)
}

pub(super) fn summarize_instruction_folder(
    path: &Path,
) -> Result<InstructionFolderSummary, String> {
    let mut summary = InstructionFolderSummary {
        instruction_count: 0,
        folder_count: 0,
    };
    let mut scanned = 0usize;
    let mut stack = vec![path.to_path_buf()];
    while let Some(directory) = stack.pop() {
        let entries = fs::read_dir(&directory)
            .map_err(|error| format!("failed to read {}: {error}", directory.display()))?;
        for entry in entries {
            scanned += 1;
            if scanned > SEARCH_ENTRY_LIMIT {
                return Err(format!(
                    "instruction folder inspection exceeded the {SEARCH_ENTRY_LIMIT} item safety limit"
                ));
            }
            let entry =
                entry.map_err(|error| format!("failed to read directory entry: {error}"))?;
            let entry_path = entry.path();
            let metadata = match fs::symlink_metadata(&entry_path) {
                Ok(metadata) => metadata,
                Err(_) => continue,
            };
            if is_blocked_reparse_point(&entry_path, &metadata) {
                continue;
            }
            if is_clip_collection_dir(&entry_path, &metadata) {
                summary.instruction_count += 1;
            } else if metadata.is_dir() {
                summary.folder_count += 1;
                stack.push(entry_path);
            } else if metadata.is_file() && is_instruction_file(&entry_path) {
                summary.instruction_count += 1;
            }
        }
    }
    Ok(summary)
}

/// V160-B1: validate a book path exactly like the other instruction files and require `.zip`.
pub(crate) fn validate_instruction_book_path(
    path: &Path,
    roots: &[String],
) -> Result<PathBuf, String> {
    let target = validate_instruction_file(path, roots)?;
    if instruction_extension(&target.path).as_deref() != Some("zip") {
        return Err("instruction file is not a ZIP".to_string());
    }
    Ok(target.path)
}

/// v1.8.0 E2 (敵対的レビュー M-6): the ZIP opened for reading, checked to be the very file that
/// was checked to be inside a registered folder (nothing put in its place between the check and
/// the opening). The file is opened the ordinary way, so it can still be replaced while a book is
/// open.
pub(crate) fn open_instruction_book_file(
    path: &Path,
    roots: &[String],
) -> Result<(PathBuf, File), String> {
    let canonical = validate_instruction_book_path(path, roots)?;
    let file = File::open(&canonical)
        .map_err(|error| format!("failed to open {}: {error}", canonical.display()))?;
    let checked = validate_instruction_file(&canonical, roots)?;
    let same = checked
        .file
        .as_ref()
        .is_some_and(|checked| crate::launch_targets::same_open_file(checked, &file));
    if !same || checked.path != canonical {
        return Err("the ZIP changed while it was being opened".to_string());
    }
    Ok((canonical, file))
}

pub(super) fn read_instruction_for_roots(
    path: &Path,
    roots: &[String],
) -> Result<InstructionReadResponse, String> {
    let mut target = validate_instruction_file(path, roots)?;
    if instruction_extension(&target.path).as_deref() == Some("zip") {
        return Err("ZIP instruction files are read as a book".to_string());
    }
    if is_mhtml_instruction(&target.path) {
        return Err("MHTML instruction files must be read as bytes".to_string());
    }
    if target.metadata.len() > INSTRUCTION_FILE_MAX_BYTES {
        return Err("instruction file exceeds the 2 MiB limit".to_string());
    }
    let mut bytes = Vec::with_capacity(target.metadata.len() as usize);
    target
        .file
        .as_mut()
        .ok_or_else(|| "instruction file handle is unavailable".to_string())?
        .take(INSTRUCTION_FILE_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("failed to read {}: {error}", target.path.display()))?;
    if bytes.len() as u64 > INSTRUCTION_FILE_MAX_BYTES {
        return Err("instruction file exceeds the 2 MiB limit".to_string());
    }
    if bytes.contains(&0) {
        return Err("instruction file appears to be binary".to_string());
    }
    let text_bytes = bytes.strip_prefix(UTF8_BOM).unwrap_or(&bytes);
    let content = String::from_utf8(text_bytes.to_vec())
        .map_err(|_| "instruction file is not valid UTF-8".to_string())?;
    Ok(InstructionReadResponse {
        name: file_name_text(&target.path)?,
        path: path_for_response(&target.path),
        content,
        modified_at: modified_at_millis(&target.metadata)?,
        size: target.metadata.len(),
        read_only: instruction_read_only(&target.path, &target.metadata),
    })
}

pub(super) fn instruction_file_info_for_roots(
    path: &Path,
    roots: &[String],
) -> Result<InstructionFileInfo, String> {
    if has_clip_collection_extension(path) {
        let (target, json) = clip_collection_targets(path, roots)?;
        return Ok(InstructionFileInfo {
            name: file_name_text(&target.path)?,
            path: path_for_response(&target.path),
            modified_at: modified_at_millis(&json.metadata)?,
            size: json.metadata.len(),
            read_only: true,
        });
    }
    let target = validate_instruction_file(path, roots)?;
    Ok(InstructionFileInfo {
        name: file_name_text(&target.path)?,
        path: path_for_response(&target.path),
        modified_at: modified_at_millis(&target.metadata)?,
        size: target.metadata.len(),
        read_only: instruction_read_only(&target.path, &target.metadata),
    })
}

/// Read MHTML as raw bytes. It is decoded on the webview side because each MIME part
/// declares its own charset (Shift_JIS, EUC-JP, ...), which UTF-8-only reading would lose.
pub(super) fn read_mhtml_bytes_for_roots(path: &Path, roots: &[String]) -> Result<Vec<u8>, String> {
    let mut target = validate_instruction_file(path, roots)?;
    if !is_mhtml_instruction(&target.path) {
        return Err("only .mhtml and .mht files can be read as MHTML".to_string());
    }
    if target.metadata.len() > INSTRUCTION_MHTML_MAX_BYTES {
        return Err("instruction file exceeds the 20 MiB limit".to_string());
    }
    let mut bytes = Vec::with_capacity(target.metadata.len() as usize);
    target
        .file
        .as_mut()
        .ok_or_else(|| "instruction file handle is unavailable".to_string())?
        .take(INSTRUCTION_MHTML_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("failed to read {}: {error}", target.path.display()))?;
    if bytes.len() as u64 > INSTRUCTION_MHTML_MAX_BYTES {
        return Err("instruction file exceeds the 20 MiB limit".to_string());
    }
    Ok(bytes)
}

pub(super) fn instruction_read_only(path: &Path, metadata: &Metadata) -> bool {
    metadata.permissions().readonly()
        || matches!(
            instruction_extension(path).as_deref(),
            Some("html" | "mhtml" | "mht" | "zip")
        )
}

pub(super) fn write_instruction_for_roots(
    path: &Path,
    content: &str,
    expected_modified_at: u64,
    roots: &[String],
) -> Result<InstructionWriteResponse, String> {
    if content.len() as u64 > INSTRUCTION_FILE_MAX_BYTES {
        return Err("instruction content exceeds the 2 MiB limit".to_string());
    }
    if content.as_bytes().contains(&0) {
        return Err("instruction content contains a binary NUL byte".to_string());
    }
    let target = validate_instruction_file(path, roots)?;
    if !is_editable_instruction_file(&target.path) {
        return Err("HTML and MHTML instruction files are read-only in Life Launcher".to_string());
    }
    let locked_metadata = target
        .file
        .as_ref()
        .ok_or_else(|| "instruction file handle is unavailable".to_string())?
        .metadata()
        .map_err(|error| format!("failed to inspect locked instruction file: {error}"))?;
    ensure_expected_mtime(&locked_metadata, expected_modified_at)?;
    let parent = target
        .path
        .parent()
        .ok_or_else(|| "instruction file has no parent directory".to_string())?;
    let temp_path = unique_temp_path(parent);

    let result = (|| {
        let mut temp = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp_path)
            .map_err(|error| format!("failed to create temporary instruction file: {error}"))?;
        temp.write_all(content.as_bytes())
            .and_then(|_| temp.flush())
            .and_then(|_| temp.sync_all())
            .map_err(|error| format!("failed to sync temporary instruction file: {error}"))?;
        drop(temp);

        let revalidated = validate_instruction_file(&target.path, roots)?;
        let revalidated_metadata = revalidated
            .file
            .as_ref()
            .ok_or_else(|| "instruction file handle is unavailable".to_string())?
            .metadata()
            .map_err(|error| format!("failed to inspect locked instruction file: {error}"))?;
        ensure_expected_mtime(&revalidated_metadata, expected_modified_at)?;
        replace_file_atomically(&target.path, &temp_path)?;
        let metadata = fs::metadata(&target.path)
            .map_err(|error| format!("failed to inspect saved instruction: {error}"))?;
        Ok(InstructionWriteResponse {
            path: path_for_response(&target.path),
            modified_at: modified_at_millis(&metadata)?,
            size: metadata.len(),
        })
    })();

    if result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    result
}

pub(super) fn rename_instruction(
    path: &Path,
    new_name: &str,
    expect_directory: bool,
) -> Result<InstructionRenameResponse, String> {
    let roots = read_configured_root_strings()?;
    rename_instruction_for_roots(path, new_name, expect_directory, &roots)
}

pub(crate) fn rename_instruction_for_roots(
    path: &Path,
    new_name: &str,
    expect_directory: bool,
    roots: &[String],
) -> Result<InstructionRenameResponse, String> {
    validate_instruction_name(new_name)?;
    if expect_directory {
        reject_clip_collection_folder_name(new_name)?;
    }
    let target = validate_existing_target(path, roots)?;
    if paths_equal(&target.root, &target.path) {
        return Err("registered instruction roots cannot be renamed".to_string());
    }
    // v1.8.0 C1: a clip collection is a folder that is renamed like a file (it keeps `.clips`).
    let clip_collection = is_clip_collection_dir(&target.path, &target.metadata);
    if (target.metadata.is_dir() && !clip_collection) != expect_directory {
        return Err(if expect_directory {
            "instruction path is not a directory".to_string()
        } else {
            "instruction path is not a file".to_string()
        });
    }
    if !expect_directory && !clip_collection && !is_instruction_file(&target.path) {
        return Err(
            "only .md, .txt, .html, .mhtml, .mht, and .zip instruction files are supported"
                .to_string(),
        );
    }

    let parent = target
        .path
        .parent()
        .ok_or_else(|| "instruction path has no parent directory".to_string())?;
    let destination_name = if expect_directory {
        new_name.to_string()
    } else if clip_collection {
        format!("{new_name}.{CLIP_COLLECTION_EXTENSION}")
    } else {
        let extension = instruction_extension(&target.path)
            .ok_or_else(|| "instruction file has an unsupported extension".to_string())?;
        format!("{new_name}.{extension}")
    };
    let destination = parent.join(destination_name);
    ensure_destination_within_root(&target.root, &destination)?;
    if paths_equal(&target.path, &destination) && target.path.file_name() == destination.file_name()
    {
        return Err("new instruction name is unchanged".to_string());
    }
    if destination.exists() && !paths_equal(&target.path, &destination) {
        return Err("an instruction item with that name already exists".to_string());
    }

    validate_existing_target(&target.path, roots)?;
    crate::commands::instruction_books::evict_books_under_path(&target.path);
    rename_without_replacing(&target.path, &destination).map_err(|error| {
        format!(
            "failed to rename {} to {}: {error}",
            target.path.display(),
            destination.display()
        )
    })?;
    let new_path = fs::canonicalize(&destination).unwrap_or(destination);
    Ok(InstructionRenameResponse {
        old_path: path_for_response(&target.path),
        new_path: path_for_response(&new_path),
    })
}

/// v1.8.0 E2 (敵対的レビュー M-6): a rename that never writes over a file that appeared under the
/// new name after the check above (Windows' plain rename replaces it). A rename that only
/// changes letter case is the same file and still goes through.
#[cfg(windows)]
fn rename_without_replacing(from: &Path, to: &Path) -> std::io::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

    unsafe {
        MoveFileExW(
            &HSTRING::from(from.as_os_str()),
            &HSTRING::from(to.as_os_str()),
            MOVE_FILE_FLAGS(0),
        )
    }
    .map_err(|error| std::io::Error::from_raw_os_error(error.code().0 & 0xffff))
}

#[cfg(not(windows))]
fn rename_without_replacing(from: &Path, to: &Path) -> std::io::Result<()> {
    if to.exists() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            "the new name is taken",
        ));
    }
    fs::rename(from, to)
}

pub(super) fn entry_from_metadata(
    path: &Path,
    metadata: &Metadata,
) -> Result<InstructionEntry, String> {
    if is_clip_collection_dir(path, metadata) {
        // v1.8.0 C1: the tree shows a clip collection as one item, like a file.
        Ok(InstructionEntry {
            name: file_name_text(path)?,
            path: path_for_response(path),
            kind: "file".to_string(),
            extension: Some(CLIP_COLLECTION_EXTENSION.to_string()),
            modified_at: modified_at_millis(metadata).ok(),
            size: None,
            read_only: metadata.permissions().readonly(),
        })
    } else if metadata.is_dir() {
        Ok(InstructionEntry {
            name: file_name_text(path)?,
            path: path_for_response(path),
            kind: "folder".to_string(),
            extension: None,
            modified_at: modified_at_millis(metadata).ok(),
            size: None,
            read_only: metadata.permissions().readonly(),
        })
    } else if metadata.is_file() && is_instruction_file(path) {
        Ok(InstructionEntry {
            name: file_name_text(path)?,
            path: path_for_response(path),
            kind: "file".to_string(),
            extension: instruction_extension(path),
            modified_at: Some(modified_at_millis(metadata)?),
            size: Some(metadata.len()),
            read_only: metadata.permissions().readonly(),
        })
    } else {
        Err("unsupported instruction entry".to_string())
    }
}

pub(super) fn sort_entries(entries: &mut [InstructionEntry]) {
    entries.sort_by(|left, right| {
        let left_folder = left.kind == "folder";
        let right_folder = right.kind == "folder";
        right_folder
            .cmp(&left_folder)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
            .then_with(|| left.path.cmp(&right.path))
    });
}

pub(super) fn modified_at_millis(metadata: &Metadata) -> Result<u64, String> {
    let modified = metadata
        .modified()
        .map_err(|error| format!("failed to read instruction modified time: {error}"))?;
    modified
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .map_err(|_| "instruction modified time is before the Unix epoch".to_string())
}

pub(super) fn ensure_expected_mtime(metadata: &Metadata, expected: u64) -> Result<(), String> {
    let actual = modified_at_millis(metadata)?;
    if actual != expected {
        Err(format!(
            "conflict: instruction was modified externally (expected {expected}, found {actual})"
        ))
    } else {
        Ok(())
    }
}

pub(super) fn unique_temp_path(parent: &Path) -> PathBuf {
    let sequence = TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    parent.join(format!(
        ".life-launcher-instruction-{}-{time}-{sequence}.tmp",
        std::process::id()
    ))
}

#[cfg(windows)]
pub(super) fn replace_file_atomically(
    destination: &Path,
    replacement: &Path,
) -> Result<(), String> {
    let destination_wide: Vec<u16> = destination
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let replacement_wide: Vec<u16> = replacement
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        ReplaceFileW(
            PCWSTR(destination_wide.as_ptr()),
            PCWSTR(replacement_wide.as_ptr()),
            PCWSTR::null(),
            REPLACE_FILE_FLAGS(0),
            None,
            None,
        )
        .map_err(|error| format!("failed to atomically replace instruction file: {error}"))
    }
}

#[cfg(not(windows))]
pub(super) fn replace_file_atomically(
    destination: &Path,
    replacement: &Path,
) -> Result<(), String> {
    fs::rename(replacement, destination)
        .map_err(|error| format!("failed to atomically replace instruction file: {error}"))
}

#[cfg(test)]
mod rename_tests {
    use super::rename_without_replacing;

    #[test]
    fn a_rename_never_writes_over_another_file_but_may_change_letter_case() {
        // v1.8.0 E2 (敵対的レビュー M-6).
        let root = std::env::temp_dir().join(format!(
            "life-launcher-e2-rename-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_nanos())
                .unwrap_or_default()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let from = root.join("guide.md");
        let taken = root.join("other.md");
        std::fs::write(&from, b"guide").unwrap();
        std::fs::write(&taken, b"other").unwrap();
        assert!(rename_without_replacing(&from, &taken).is_err());
        assert_eq!(std::fs::read(&taken).unwrap(), b"other");
        assert_eq!(std::fs::read(&from).unwrap(), b"guide");

        let renamed = root.join("Guide.md");
        rename_without_replacing(&from, &renamed).unwrap();
        assert_eq!(std::fs::read(&renamed).unwrap(), b"guide");
        let _ = std::fs::remove_dir_all(&root);
    }
}
