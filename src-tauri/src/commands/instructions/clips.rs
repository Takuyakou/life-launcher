//! v1.8.0 C1: clip collections. A collection is a folder `名前.clips` inside a registered
//! instruction folder: clips.json (the only source of truth), clips.md (written again from
//! clips.json on every save) and media (the saved images and videos). The tree shows the folder
//! as one item and never opens it.

use super::*;
use serde::Deserialize;

const CLIPS_JSON: &str = "clips.json";
const CLIPS_MARKDOWN: &str = "clips.md";
const CLIPS_MEDIA_DIR: &str = "media";

/// The parts of clips.json that this build reads. The items are kept as they are; the card model
/// comes with the import.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClipCollectionFile {
    pub(super) version: u32,
    #[serde(default)]
    pub(super) auto_import: bool,
    #[serde(default)]
    pub(super) items: Vec<Value>,
}

pub(super) fn has_clip_collection_extension(path: &Path) -> bool {
    path.extension().is_some_and(|extension| {
        extension
            .to_string_lossy()
            .eq_ignore_ascii_case(CLIP_COLLECTION_EXTENSION)
    })
}

pub(super) fn is_clip_collection_dir(path: &Path, metadata: &Metadata) -> bool {
    metadata.is_dir() && has_clip_collection_extension(path)
}

/// A folder may not take the collection suffix: it would turn into a collection without
/// clips.json.
pub(super) fn reject_clip_collection_folder_name(name: &str) -> Result<(), String> {
    if has_clip_collection_extension(Path::new(name)) {
        return Err("folder names cannot end with .clips".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn create_clip_collection(parent: String, name: String) -> Result<InstructionEntry, String> {
    let roots = read_configured_root_strings()?;
    create_clip_collection_for_roots(Path::new(&parent), &name, &roots)
}

pub(super) fn create_clip_collection_for_roots(
    parent: &Path,
    name: &str,
    roots: &[String],
) -> Result<InstructionEntry, String> {
    validate_instruction_name(name)?;
    let parent = validate_existing_target(parent, roots)?;
    if !parent.metadata.is_dir() || is_clip_collection_dir(&parent.path, &parent.metadata) {
        return Err("clip collection parent is not a folder".to_string());
    }
    let destination = parent
        .path
        .join(format!("{name}.{CLIP_COLLECTION_EXTENSION}"));
    ensure_destination_within_root(&parent.root, &destination)?;
    validate_existing_target(&parent.path, roots)?;
    write_new_clip_collection(&destination, name)?;
    let metadata = fs::symlink_metadata(&destination)
        .map_err(|error| format!("failed to inspect {}: {error}", destination.display()))?;
    entry_from_metadata(&destination, &metadata)
}

/// Makes the folder and its three parts. When a part fails, the folder made here is removed again
/// so that no half-made collection is left in the tree.
pub(super) fn write_new_clip_collection(destination: &Path, title: &str) -> Result<(), String> {
    fs::create_dir(destination).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            "an instruction item with that name already exists".to_string()
        } else {
            format!("failed to create {}: {error}", destination.display())
        }
    })?;
    let result = (|| {
        let media = destination.join(CLIPS_MEDIA_DIR);
        fs::create_dir(&media)
            .map_err(|error| format!("failed to create {}: {error}", media.display()))?;
        write_new_file(
            &destination.join(CLIPS_JSON),
            initial_clips_json().as_bytes(),
        )?;
        write_new_file(
            &destination.join(CLIPS_MARKDOWN),
            initial_clips_markdown(title).as_bytes(),
        )
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(destination);
    }
    result
}

fn write_new_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|error| format!("failed to create {}: {error}", path.display()))?;
    file.write_all(bytes)
        .and_then(|_| file.flush())
        .and_then(|_| file.sync_all())
        .map_err(|error| format!("failed to write {}: {error}", path.display()))
}

pub(super) fn initial_clips_json() -> String {
    format!(
        "{{\n  \"version\": {CLIP_COLLECTION_VERSION},\n  \"autoImport\": false,\n  \"items\": []\n}}\n"
    )
}

pub(super) fn initial_clips_markdown(title: &str) -> String {
    format!(
        "<!-- Life Launcher のクリップ集の書き出しです。正は同じフォルダの clips.json で、保存のたびにこのファイルを作り直します(ここを直しても、次の保存で上書きされます)。 -->\n\n# {title}\n\nクリップはまだありません。\n"
    )
}

#[tauri::command]
pub fn read_clip_collection(path: String) -> Result<ClipCollectionResponse, String> {
    let roots = read_configured_root_strings()?;
    read_clip_collection_for_roots(Path::new(&path), &roots)
}

pub(super) fn read_clip_collection_for_roots(
    path: &Path,
    roots: &[String],
) -> Result<ClipCollectionResponse, String> {
    let target = validate_existing_target(path, roots)?;
    if !is_clip_collection_dir(&target.path, &target.metadata) {
        return Err("instruction path is not a clip collection".to_string());
    }
    let json_path = target.path.join(CLIPS_JSON);
    match fs::symlink_metadata(&json_path) {
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err("clips.json was not found in the clip collection".to_string());
        }
        Err(error) => {
            return Err(format!(
                "failed to inspect {}: {error}",
                json_path.display()
            ));
        }
    }
    let mut json = validate_existing_target(&json_path, roots)?;
    if !json.metadata.is_file() {
        return Err("clips.json is not a file".to_string());
    }
    if json.metadata.len() > CLIP_COLLECTION_JSON_MAX_BYTES {
        return Err("clips.json exceeds the 64 MiB limit".to_string());
    }
    let mut bytes = Vec::with_capacity(json.metadata.len() as usize);
    json.file
        .as_mut()
        .ok_or_else(|| "clips.json handle is unavailable".to_string())?
        .take(CLIP_COLLECTION_JSON_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("failed to read {}: {error}", json.path.display()))?;
    if bytes.len() as u64 > CLIP_COLLECTION_JSON_MAX_BYTES {
        return Err("clips.json exceeds the 64 MiB limit".to_string());
    }
    let collection = parse_clip_collection(&bytes)?;
    Ok(ClipCollectionResponse {
        name: file_name_text(&target.path)?,
        path: path_for_response(&target.path),
        version: collection.version,
        auto_import: collection.auto_import,
        item_count: collection.items.len(),
        modified_at: modified_at_millis(&json.metadata)?,
    })
}

pub(super) fn parse_clip_collection(bytes: &[u8]) -> Result<ClipCollectionFile, String> {
    let bytes = bytes.strip_prefix(UTF8_BOM).unwrap_or(bytes);
    let collection: ClipCollectionFile = serde_json::from_slice(bytes)
        .map_err(|error| format!("clips.json is not a valid clip collection: {error}"))?;
    if collection.version == 0 {
        return Err("clips.json has no valid version".to_string());
    }
    if collection.version > CLIP_COLLECTION_VERSION {
        return Err(format!(
            "clips.json was written by a newer Life Launcher (version {})",
            collection.version
        ));
    }
    Ok(collection)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "life-launcher-clips-{label}-{}-{}",
            std::process::id(),
            TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&root).expect("create temp dir");
        fs::canonicalize(root).expect("canonicalize temp dir")
    }

    #[test]
    fn recognizes_the_collection_suffix_in_any_case() {
        assert!(has_clip_collection_extension(Path::new("Reading.clips")));
        assert!(has_clip_collection_extension(Path::new("Reading.CLIPS")));
        assert!(!has_clip_collection_extension(Path::new(
            "Reading.clips.md"
        )));
        assert!(!has_clip_collection_extension(Path::new(".clips")));
        assert!(reject_clip_collection_folder_name("Notes.Clips").is_err());
        assert!(reject_clip_collection_folder_name("Clips").is_ok());
    }

    #[test]
    fn a_new_collection_has_an_empty_json_a_markdown_note_and_a_media_folder() {
        let root = temp_dir("new");
        let destination = root.join("Reading.clips");
        write_new_clip_collection(&destination, "Reading").expect("create collection");

        let json = fs::read(destination.join(CLIPS_JSON)).expect("read clips.json");
        let parsed = parse_clip_collection(&json).expect("parse clips.json");
        assert_eq!(parsed.version, CLIP_COLLECTION_VERSION);
        assert!(!parsed.auto_import);
        assert!(parsed.items.is_empty());
        let value: Value = serde_json::from_slice(&json).expect("clips.json is JSON");
        assert_eq!(
            value,
            serde_json::json!({ "version": 1, "autoImport": false, "items": [] })
        );

        let markdown = fs::read_to_string(destination.join(CLIPS_MARKDOWN)).expect("read clips.md");
        assert!(markdown.starts_with("<!-- "));
        assert!(markdown.contains("clips.json"));
        assert!(markdown.contains("\n# Reading\n"));
        assert!(destination.join(CLIPS_MEDIA_DIR).is_dir());

        let metadata = fs::symlink_metadata(&destination).expect("inspect collection");
        let entry = entry_from_metadata(&destination, &metadata).expect("collection entry");
        assert_eq!(entry.kind, "file");
        assert_eq!(entry.name, "Reading.clips");
        assert_eq!(entry.extension.as_deref(), Some("clips"));
        assert_eq!(entry.size, None);

        assert_eq!(
            write_new_clip_collection(&destination, "Reading").unwrap_err(),
            "an instruction item with that name already exists"
        );
        assert!(
            destination.join(CLIPS_JSON).is_file(),
            "the existing one is kept"
        );
        fs::remove_dir_all(root).expect("remove temp dir");
    }

    #[test]
    fn reads_the_collection_json_and_refuses_newer_or_broken_files() {
        let parsed = parse_clip_collection(
            b"\xEF\xBB\xBF{\"version\":1,\"autoImport\":true,\"items\":[{},{}]}",
        )
        .expect("parse with BOM");
        assert!(parsed.auto_import);
        assert_eq!(parsed.items.len(), 2);
        let defaults = parse_clip_collection(b"{\"version\":1}").expect("parse defaults");
        assert!(!defaults.auto_import);
        assert!(defaults.items.is_empty());
        assert!(parse_clip_collection(b"{\"version\":2,\"items\":[]}")
            .unwrap_err()
            .contains("newer"));
        assert!(parse_clip_collection(b"{\"version\":0,\"items\":[]}").is_err());
        assert!(parse_clip_collection(b"{\"items\":[]}").is_err());
        assert!(parse_clip_collection(b"{\"version\":1,\"items\":{}}").is_err());
        assert!(parse_clip_collection(b"not json").is_err());
    }

    #[test]
    fn search_and_folder_summary_treat_a_collection_as_one_instruction() {
        let root = temp_dir("search");
        write_new_clip_collection(&root.join("Reading.clips"), "Reading").expect("collection");
        fs::write(root.join("guide.md"), "guide").expect("write guide");

        let summary = summarize_instruction_folder(&root).expect("summarize");
        assert_eq!(summary.instruction_count, 2);
        assert_eq!(summary.folder_count, 0);

        let by_name = search_instruction_files_in_roots("reading", vec![root.clone()])
            .expect("search by name");
        assert_eq!(by_name.len(), 1);
        assert_eq!(by_name[0].kind, "file");
        assert_eq!(by_name[0].extension.as_deref(), Some("clips"));

        // clips.md and media are parts of the collection, not instructions of their own.
        let inside = search_instruction_files_in_roots("clips.md", vec![root.clone()])
            .expect("search inside");
        assert!(inside.is_empty());
        let media =
            search_instruction_files_in_roots("media", vec![root.clone()]).expect("search media");
        assert!(media.is_empty());
        fs::remove_dir_all(root).expect("remove temp dir");
    }

    #[cfg(windows)]
    #[test]
    fn creates_reads_and_renames_a_collection_inside_a_registered_folder() {
        let root = temp_dir("roots");
        let roots = vec![path_for_response(&root)];
        let entry =
            create_clip_collection_for_roots(&root, "Reading", &roots).expect("create collection");
        assert_eq!(entry.name, "Reading.clips");

        let read = read_clip_collection_for_roots(Path::new(&entry.path), &roots)
            .expect("read collection");
        assert_eq!(read.name, "Reading.clips");
        assert_eq!(read.version, CLIP_COLLECTION_VERSION);
        assert!(!read.auto_import);
        assert_eq!(read.item_count, 0);

        assert!(read_clip_collection_for_roots(&root, &roots).is_err());
        assert!(create_clip_collection_for_roots(&root, "bad:name", &roots).is_err());
        assert!(
            create_clip_collection_for_roots(Path::new(&entry.path), "Nested", &roots).is_err(),
            "a collection is not a folder to create in"
        );

        let renamed = rename_instruction_for_roots(Path::new(&entry.path), "Saved", false, &roots)
            .expect("rename collection");
        assert!(renamed.new_path.ends_with("Saved.clips"));
        assert!(
            rename_instruction_for_roots(Path::new(&renamed.new_path), "Other", true, &roots)
                .is_err(),
            "a collection is renamed as a file"
        );
        let folder = root.join("Folder");
        fs::create_dir(&folder).expect("create folder");
        assert!(rename_instruction_for_roots(&folder, "Folder.clips", true, &roots).is_err());

        fs::remove_file(root.join("Saved.clips").join(CLIPS_JSON)).expect("remove clips.json");
        assert_eq!(
            read_clip_collection_for_roots(&root.join("Saved.clips"), &roots).unwrap_err(),
            "clips.json was not found in the clip collection"
        );
        fs::remove_dir_all(root).expect("remove temp dir");
    }
}
