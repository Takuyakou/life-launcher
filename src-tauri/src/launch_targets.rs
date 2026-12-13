//! v1.8.0 D6: finding a registered folder, file or app again after it (or a folder above it) was
//! renamed or moved (利用者 2026-12-11:「名前変わったら開けなくなるのどうにかしてほしい」).
//!
//! - Every path a button opens gets its file's identity (`file_id`): the volume's serial number
//!   and the 128-bit file ID of NTFS (and ReFS). A rename or a move inside the same drive keeps
//!   it, so Windows opens the file by its ID (`OpenFileById`) and tells the path it has now.
//!   A path in the recycle bin does not count as found.
//! - A path registered before this, without an identity, is looked for by its name: from the
//!   nearest folder that still exists, a renamed folder is one whose name holds the old name (or,
//!   above the last part, whose name the old name holds) and the rest of the path is under it.
//!   Only one answer counts; two or more, or none, leave the path as it is.
//!
//! The screen keeps the identities in the config (`launchTargetIds`: path → identity) and writes
//! a found path back to the buttons through the ordinary save.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::commands::actions::expand_env_path;

/// The longest folder this looks through for a renamed name (a larger one is not looked into).
const NAME_SEARCH_DIR_MAX_ENTRIES: usize = 5_000;
/// The shortest old name looked for by its name (one letter would match nearly everything).
const NAME_SEARCH_MIN_CHARS: usize = 2;

/// What became of one path: found where it was (with its identity), or found again elsewhere.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchTarget {
    /// The path as the config has it.
    pub path: String,
    /// Its identity now (none when it cannot be read: missing, not local, not NTFS).
    pub file_id: Option<String>,
    /// The path it has now, when it was not where the config said.
    pub relocated_path: Option<String>,
    /// v2.0.1 R1 (敵対的レビュー H-03): found again only by a similar name, not by its identity. An
    /// app or a script found this way is neither run nor written back until the user says it is
    /// the right one (another file with a similar name may be there).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub guessed: bool,
}

/// A path that is looked at: local, with no `%VARIABLE%` left and not a network path.
fn local_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let expanded = expand_env_path(trimmed);
    if expanded.is_empty()
        || expanded.contains('%')
        || expanded.starts_with(r"\\")
        || expanded.starts_with("//")
    {
        return None;
    }
    Some(expanded)
}

/// Where a registered path is now. `known_id` is the identity the config keeps for it.
pub fn locate(raw: &str, known_id: Option<&str>) -> LaunchTarget {
    let mut target = LaunchTarget {
        path: raw.to_string(),
        file_id: None,
        relocated_path: None,
        guessed: false,
    };
    let Some(expanded) = local_path(raw) else {
        return target;
    };
    let path = Path::new(&expanded);
    if matches!(path.try_exists(), Ok(true)) {
        target.file_id = platform::file_identity(path);
        return target;
    }
    if !matches!(path.try_exists(), Ok(false)) {
        return target;
    }
    let by_identity = known_id
        .and_then(platform::path_of_identity)
        .filter(|found| !is_in_recycle_bin(found));
    let guessed = by_identity.is_none();
    if let Some(found) = by_identity.or_else(|| find_renamed(path)) {
        target.file_id = platform::file_identity(&found);
        target.relocated_path = Some(found.to_string_lossy().to_string());
        target.guessed = guessed;
    }
    target
}

/// Every path at once (the screen's check after a config change).
pub fn locate_all(paths: &[String], ids: &HashMap<String, String>) -> Vec<LaunchTarget> {
    paths
        .iter()
        .map(|path| locate(path, ids.get(path).map(String::as_str)))
        .collect()
}

#[tauri::command]
pub async fn inspect_launch_targets(
    paths: Vec<String>,
    target_ids: Option<HashMap<String, String>>,
) -> Result<Vec<LaunchTarget>, String> {
    let ids = target_ids.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || locate_all(&paths, &ids))
        .await
        .map_err(|error| format!("failed to check launch targets: {error}"))
}

pub fn is_in_recycle_bin(path: &Path) -> bool {
    path.to_string_lossy()
        .to_lowercase()
        .replace('/', "\\")
        .contains("\\$recycle.bin\\")
}

fn lower(text: &str) -> String {
    text.to_lowercase()
}

/// A missing path looked for by its name; `None` unless there is exactly one answer.
pub fn find_renamed(path: &Path) -> Option<PathBuf> {
    let mut missing: Vec<String> = Vec::new();
    let mut base = path.to_path_buf();
    while !matches!(base.try_exists(), Ok(true)) {
        missing.push(base.file_name()?.to_string_lossy().to_string());
        base = base.parent()?.to_path_buf();
    }
    if missing.is_empty() {
        return None;
    }
    missing.reverse();
    let mut found = Vec::new();
    search(&base, &missing, &mut found);
    if found.len() == 1 {
        found.pop()
    } else {
        None
    }
}

/// Looks for `segments` under `dir`, keeping up to two answers (two mean "not sure").
fn search(dir: &Path, segments: &[String], found: &mut Vec<PathBuf>) {
    if found.len() >= 2 {
        return;
    }
    let Some((segment, rest)) = segments.split_first() else {
        found.push(dir.to_path_buf());
        return;
    };
    let exact = dir.join(segment);
    if matches!(exact.try_exists(), Ok(true)) {
        search(&exact, rest, found);
        return;
    }
    let last = rest.is_empty();
    let old = Path::new(segment);
    // The last part keeps its kind: a name with an extension is a file with the same extension.
    let old_extension = if last {
        old.extension()
            .map(|extension| lower(&extension.to_string_lossy()))
    } else {
        None
    };
    let old_name = match (&old_extension, old.file_stem()) {
        (Some(_), Some(stem)) => lower(&stem.to_string_lossy()),
        _ => lower(segment),
    };
    if old_name.chars().count() < NAME_SEARCH_MIN_CHARS {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut candidates = Vec::new();
    for (count, entry) in entries.flatten().enumerate() {
        if count >= NAME_SEARCH_DIR_MAX_ENTRIES {
            return;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().to_string();
        let candidate = entry.path();
        if is_in_recycle_bin(&candidate) {
            continue;
        }
        let matches = match &old_extension {
            Some(extension) => {
                kind.is_file()
                    && Path::new(&name)
                        .extension()
                        .map(|own| lower(&own.to_string_lossy()) == *extension)
                        .unwrap_or(false)
                    && Path::new(&name)
                        .file_stem()
                        .map(|stem| lower(&stem.to_string_lossy()).contains(&old_name))
                        .unwrap_or(false)
            }
            None if last => kind.is_dir() && lower(&name).contains(&old_name),
            None => {
                let new_name = lower(&name);
                kind.is_dir()
                    && (new_name.contains(&old_name)
                        || (new_name.chars().count() >= NAME_SEARCH_MIN_CHARS
                            && old_name.contains(&new_name)))
            }
        };
        if matches {
            candidates.push(candidate);
        }
    }
    for candidate in candidates {
        search(&candidate, rest, found);
        if found.len() >= 2 {
            return;
        }
    }
}

pub(crate) use platform::same_open_file;

#[cfg(windows)]
mod platform {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle};
    use std::path::{Path, PathBuf};

    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        ExtendedFileIdType, FileIdInfo, GetDriveTypeW, GetFileInformationByHandleEx,
        GetFinalPathNameByHandleW, GetLogicalDrives, OpenFileById, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_ID_128, FILE_ID_DESCRIPTOR, FILE_ID_DESCRIPTOR_0, FILE_ID_INFO, FILE_NAME_NORMALIZED,
        FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };

    /// DRIVE_FIXED, DRIVE_REMOVABLE and DRIVE_RAMDISK (GetDriveTypeW). Network and CD drives are
    /// not looked through.
    const LOOKED_DRIVE_TYPES: [u32; 3] = [3, 2, 6];

    fn open_for_attributes(path: &Path) -> Option<std::fs::File> {
        OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES.0)
            .share_mode((FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE).0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
            .open(path)
            .ok()
    }

    fn id_info(file: &std::fs::File) -> Option<FILE_ID_INFO> {
        let mut info = FILE_ID_INFO::default();
        unsafe {
            GetFileInformationByHandleEx(
                HANDLE(file.as_raw_handle()),
                FileIdInfo,
                (&mut info as *mut FILE_ID_INFO).cast(),
                std::mem::size_of::<FILE_ID_INFO>() as u32,
            )
        }
        .ok()?;
        Some(info)
    }

    /// v1.8.0 E2 (敵対的レビュー M-6): whether two open files are the same file on disk.
    pub fn same_open_file(left: &std::fs::File, right: &std::fs::File) -> bool {
        match (id_info(left), id_info(right)) {
            (Some(left), Some(right)) => {
                left.VolumeSerialNumber == right.VolumeSerialNumber
                    && left.FileId.Identifier == right.FileId.Identifier
            }
            _ => false,
        }
    }

    /// `<volume serial, 16 hex>-<file id, 32 hex>`.
    pub fn file_identity(path: &Path) -> Option<String> {
        let info = id_info(&open_for_attributes(path)?)?;
        let id: String = info
            .FileId
            .Identifier
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if id.chars().all(|digit| digit == '0') {
            return None;
        }
        Some(format!("{:016x}-{id}", info.VolumeSerialNumber))
    }

    fn parse_identity(identity: &str) -> Option<(u64, [u8; 16])> {
        let (serial, id) = identity.split_once('-')?;
        if serial.len() != 16 || id.len() != 32 {
            return None;
        }
        let serial = u64::from_str_radix(serial, 16).ok()?;
        let mut bytes = [0u8; 16];
        for (index, byte) in bytes.iter_mut().enumerate() {
            *byte = u8::from_str_radix(id.get(index * 2..index * 2 + 2)?, 16).ok()?;
        }
        Some((serial, bytes))
    }

    /// The root of the drive with this serial number, opened.
    fn volume_root(serial: u64) -> Option<std::fs::File> {
        let drives = unsafe { GetLogicalDrives() };
        for index in 0..26u32 {
            if drives & (1 << index) == 0 {
                continue;
            }
            let letter = char::from(b'A' + index as u8);
            let root = format!("{letter}:\\");
            let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();
            let kind = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
            if !LOOKED_DRIVE_TYPES.contains(&kind) {
                continue;
            }
            let Some(file) = open_for_attributes(Path::new(&root)) else {
                continue;
            };
            if id_info(&file).map(|info| info.VolumeSerialNumber) == Some(serial) {
                return Some(file);
            }
        }
        None
    }

    fn final_path(file: &std::fs::File) -> Option<PathBuf> {
        let handle = HANDLE(file.as_raw_handle());
        let mut buffer = vec![0u16; 1024];
        let mut length =
            unsafe { GetFinalPathNameByHandleW(handle, &mut buffer, FILE_NAME_NORMALIZED) }
                as usize;
        if length > buffer.len() {
            buffer = vec![0u16; length + 1];
            length = unsafe { GetFinalPathNameByHandleW(handle, &mut buffer, FILE_NAME_NORMALIZED) }
                as usize;
        }
        if length == 0 || length > buffer.len() {
            return None;
        }
        let text = String::from_utf16_lossy(&buffer[..length]);
        let plain = if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{rest}")
        } else if let Some(rest) = text.strip_prefix(r"\\?\") {
            rest.to_string()
        } else {
            text
        };
        Some(PathBuf::from(plain))
    }

    /// Where the file with this identity is now (same drive only).
    pub fn path_of_identity(identity: &str) -> Option<PathBuf> {
        let (serial, id) = parse_identity(identity)?;
        let root = volume_root(serial)?;
        let descriptor = FILE_ID_DESCRIPTOR {
            dwSize: std::mem::size_of::<FILE_ID_DESCRIPTOR>() as u32,
            Type: ExtendedFileIdType,
            Anonymous: FILE_ID_DESCRIPTOR_0 {
                ExtendedFileId: FILE_ID_128 { Identifier: id },
            },
        };
        let handle = unsafe {
            OpenFileById(
                HANDLE(root.as_raw_handle()),
                &descriptor,
                FILE_READ_ATTRIBUTES.0,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                None,
                FILE_FLAG_BACKUP_SEMANTICS,
            )
        }
        .ok()?;
        // The handle is closed when this File is dropped.
        let file = unsafe { std::fs::File::from_raw_handle(handle.0) };
        final_path(&file)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn an_identity_is_read_back() {
            let id = format!("{:016x}-{}", 0x1234_u64, "0a".repeat(16));
            let (serial, bytes) = parse_identity(&id).unwrap();
            assert_eq!(serial, 0x1234);
            assert_eq!(bytes, [0x0a; 16]);
            assert!(parse_identity("x").is_none());
            assert!(parse_identity("0000-0000").is_none());
        }

        // On the PC: a folder renamed (and a file in it) is found by its identity.
        #[test]
        fn a_renamed_folder_and_its_file_are_found_by_identity() {
            let root =
                std::env::temp_dir().join(format!("life-launcher-d6-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let before = root.join("Music");
            std::fs::create_dir_all(&before).unwrap();
            let file = before.join("song.txt");
            std::fs::write(&file, "x").unwrap();
            let folder_id = file_identity(&before).expect("a folder identity");
            let file_id = file_identity(&file).expect("a file identity");
            let after = root.join("05_Music-songs");
            std::fs::rename(&before, &after).unwrap();
            let found_folder = path_of_identity(&folder_id).expect("the folder is found");
            let found_file = path_of_identity(&file_id).expect("the file is found");
            assert_eq!(
                std::fs::canonicalize(found_folder).unwrap(),
                std::fs::canonicalize(&after).unwrap()
            );
            assert_eq!(
                std::fs::canonicalize(found_file).unwrap(),
                std::fs::canonicalize(after.join("song.txt")).unwrap()
            );
            let _ = std::fs::remove_dir_all(&root);
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use std::os::unix::fs::MetadataExt;
    use std::path::{Path, PathBuf};

    pub fn same_open_file(left: &std::fs::File, right: &std::fs::File) -> bool {
        match (left.metadata(), right.metadata()) {
            (Ok(left), Ok(right)) => left.dev() == right.dev() && left.ino() == right.ino(),
            _ => false,
        }
    }

    pub fn file_identity(_path: &Path) -> Option<String> {
        None
    }

    pub fn path_of_identity(_identity: &str) -> Option<PathBuf> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_handles_of_one_file_are_the_same_file() {
        // v1.8.0 E2 (敵対的レビュー M-6): what the ZIP book uses to see the checked file is opened.
        let scratch = Scratch::new("same-file");
        let first = scratch.0.join("a.zip");
        let second = scratch.0.join("b.zip");
        std::fs::write(&first, b"one").unwrap();
        std::fs::write(&second, b"two").unwrap();
        let open = |path: &PathBuf| std::fs::File::open(path).unwrap();
        assert!(same_open_file(&open(&first), &open(&first)));
        assert!(!same_open_file(&open(&first), &open(&second)));
    }

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir().join(format!(
                "life-launcher-d6-names-{name}-{}",
                std::process::id()
            ));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            Self(root)
        }

        fn dir(&self, relative: &str) -> PathBuf {
            let path = self.0.join(relative);
            std::fs::create_dir_all(&path).unwrap();
            path
        }

        fn file(&self, relative: &str) -> PathBuf {
            let path = self.0.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, "x").unwrap();
            path
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_renamed_folder_above_is_found_by_its_name() {
        let scratch = Scratch::new("above");
        let found = scratch.file("05_Music-作曲系/曲A/曲A.flp");
        scratch.dir("06_Draw-絵");
        assert_eq!(
            find_renamed(&scratch.0.join("Music/曲A/曲A.flp")),
            Some(found.clone())
        );
        // A folder that only got shorter is found too (the old name holds the new one).
        let shorter = scratch.file("Draw/絵.png");
        assert_eq!(
            find_renamed(&scratch.0.join("Draw-絵とイラスト/絵.png")),
            Some(shorter)
        );
        // The registered folder itself renamed.
        assert_eq!(
            find_renamed(&scratch.0.join("Music")),
            Some(scratch.0.join("05_Music-作曲系"))
        );
    }

    #[test]
    fn a_renamed_file_keeps_its_extension_and_kind() {
        let scratch = Scratch::new("file");
        let found = scratch.file("Docs/01_report.pdf");
        scratch.file("Docs/report.txt");
        assert_eq!(
            find_renamed(&scratch.0.join("Docs/report.pdf")),
            Some(found)
        );
        // A folder name is not taken for a file, nor a file for a folder.
        scratch.dir("Docs/notes-old");
        assert_eq!(find_renamed(&scratch.0.join("Docs/notes.md")), None);
        assert_eq!(find_renamed(&scratch.0.join("Docs/report")), None);
    }

    #[test]
    fn a_path_found_by_its_name_is_marked_as_guessed() {
        // v2.0.1 R1 (敵対的レビュー H-03): the screen asks before it runs an app or a script found so.
        let scratch = Scratch::new("guessed");
        let found = scratch.file("Tools/backup-old.ps1");
        let missing = scratch.0.join("Tools/backup.ps1");
        let target = locate(&missing.to_string_lossy(), None);
        // The answer comes back with this platform's separators; `found` keeps the "/" it was made with.
        let expected = found
            .to_string_lossy()
            .replace('/', std::path::MAIN_SEPARATOR_STR);
        assert_eq!(target.relocated_path, Some(expected));
        assert!(target.guessed);
        let json = serde_json::to_value(&target).unwrap();
        assert_eq!(json["guessed"], serde_json::json!(true));
        // A path that is where it was is not a guess (and does not say so).
        let here = locate(&found.to_string_lossy(), None);
        assert!(!here.guessed);
        assert!(serde_json::to_value(&here)
            .unwrap()
            .get("guessed")
            .is_none());
    }

    #[test]
    fn two_answers_or_none_leave_the_path_alone() {
        let scratch = Scratch::new("unsure");
        scratch.file("01_Music-a/曲.flp");
        scratch.file("02_Music-b/曲.flp");
        assert_eq!(find_renamed(&scratch.0.join("Music/曲.flp")), None);
        // The rest of the path must be there.
        scratch.dir("03_Draw-絵");
        assert_eq!(find_renamed(&scratch.0.join("Draw/無い.png")), None);
        // One letter is not looked for.
        scratch.dir("A-folder");
        assert_eq!(find_renamed(&scratch.0.join("A")), None);
    }

    #[test]
    fn a_path_in_the_recycle_bin_is_not_found() {
        assert!(is_in_recycle_bin(Path::new(
            r"C:\PublicDemo\$Recycle.Bin\S-1-5\$R1.txt"
        )));
        assert!(is_in_recycle_bin(Path::new(
            "C:/PublicDemo/$RECYCLE.BIN/x/y"
        )));
        assert!(!is_in_recycle_bin(Path::new(r"C:\PublicDemo\Recycle\x")));
    }

    #[test]
    fn a_path_where_it_was_is_not_relocated() {
        let scratch = Scratch::new("there");
        let path = scratch.file("Music/a.txt");
        let target = locate(&path.to_string_lossy(), None);
        assert_eq!(target.relocated_path, None);
        let gone = locate(&scratch.0.join("Nothing/here.txt").to_string_lossy(), None);
        assert_eq!(gone.relocated_path, None);
        assert_eq!(gone.file_id, None);
        // A network path or one with a variable left is not looked at.
        assert_eq!(locate(r"\\server\share\x", None).relocated_path, None);
        assert_eq!(
            locate("%NO_SUCH_VARIABLE_D6%\\x", None).relocated_path,
            None
        );
    }

    #[test]
    fn a_moved_path_is_found_and_reported() {
        let scratch = Scratch::new("moved");
        let found = scratch.file("07_AI-LLM-開発/memo.txt");
        let target = locate(&scratch.0.join("AI-LLM/memo.txt").to_string_lossy(), None);
        // The answer comes back with this platform's separators; `found` keeps the "/" it was made with.
        let expected = found
            .to_string_lossy()
            .replace('/', std::path::MAIN_SEPARATOR_STR);
        assert_eq!(target.relocated_path, Some(expected));
    }
}
