//! v1.8.0 C1: clip collections. A collection is a folder `名前.clips` inside a registered
//! instruction folder: clips.json (the only source of truth), clips.md (written again from
//! clips.json on every save) and media (the saved images and videos). The tree shows the folder
//! as one item and never opens it.

use super::*;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

mod import;
mod markdown;
mod model;
mod net;
mod pdf;
mod web;
mod x;
mod xarticle;
mod xpage;
#[cfg(windows)]
mod xview;

pub use import::*;
pub use model::*;
pub use pdf::{clip_ai_copy_exists, copy_clips_for_ai, remove_clip_ai_copy, reveal_clip_pdf};
pub use web::*;
pub use xarticle::{save_clip_x_article, save_clip_x_post_text};

const CLIPS_JSON: &str = "clips.json";
const CLIPS_MARKDOWN: &str = "clips.md";
const CLIPS_MEDIA_DIR: &str = "media";
/// Unicode scalar values, shared by imported X post text and manual translations.
const POST_TEXT_MAX_CHARS: usize = 30_000;

/// v1.8.0 C2: one writer at a time for every collection (the edits read clips.json again inside).
static CLIP_WRITE_LOCK: Mutex<()> = Mutex::new(());

/// clips.json.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ClipCollectionFile {
    pub(super) version: u32,
    #[serde(default)]
    pub(super) auto_import: bool,
    #[serde(default)]
    pub(super) items: Vec<ClipItem>,
}

/// What the viewer gets: the collection, its media size and clips.json's time (for the external
/// check).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipCollectionResponse {
    pub name: String,
    pub path: String,
    pub version: u32,
    pub auto_import: bool,
    pub items: Vec<ClipItem>,
    pub media_bytes: u64,
    pub modified_at: u64,
}

/// v1.8.0 C2: the changes the viewer asks for. Each is applied to clips.json as it is on disk.
#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ClipEdit {
    ArticleTranslation {
        id: String,
        url: String,
        body_saved_at: Option<String>,
        expected: Option<ClipArticleTranslation>,
        value: Option<ClipArticleTranslation>,
    },
    Translation {
        id: String,
        expected: Option<String>,
        value: Option<String>,
    },
    Favorite {
        id: String,
        value: bool,
    },
    Move {
        id: String,
        to_index: usize,
    },
    Remove {
        id: String,
    },
    AutoImport {
        value: bool,
    },
    /// v1.8.0 C6: 「動画を消して最初のコマだけ残す」. The saved videos of the clip go to the recycle
    /// bin; their first frames stay.
    DropVideo {
        id: String,
    },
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
    markdown::render_clips_markdown(title, &[])
}

/// The collection's name without `.clips` (the heading of clips.md).
fn collection_title(dir: &Path) -> String {
    let name = dir
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();
    let suffix_len = CLIP_COLLECTION_EXTENSION.len() + 1;
    if name.len() > suffix_len && has_clip_collection_extension(Path::new(&name)) {
        name[..name.len() - suffix_len].to_string()
    } else {
        name
    }
}

#[tauri::command(async)]
pub fn read_clip_collection(
    app: AppHandle,
    path: String,
) -> Result<ClipCollectionResponse, String> {
    let roots = read_configured_root_strings()?;
    let loaded = load_clip_collection(Path::new(&path), &roots)?;
    // The saved images and videos are read through the asset protocol, like an HTML
    // instruction's pictures.
    app.asset_protocol_scope()
        .allow_directory(&loaded.root, true)
        .map_err(|error| format!("failed to allow clip media: {error}"))?;
    loaded.into_response()
}

// Read without the asset scope (the command adds it); only the tests read a collection this way.
#[cfg(test)]
pub(super) fn read_clip_collection_for_roots(
    path: &Path,
    roots: &[String],
) -> Result<ClipCollectionResponse, String> {
    load_clip_collection(path, roots)?.into_response()
}

#[tauri::command]
pub fn edit_clip_collection(
    path: String,
    edit: ClipEdit,
) -> Result<ClipCollectionResponse, String> {
    let roots = read_configured_root_strings()?;
    edit_clip_collection_for_roots(Path::new(&path), edit, &roots)
}

pub(super) fn edit_clip_collection_for_roots(
    path: &Path,
    edit: ClipEdit,
    roots: &[String],
) -> Result<ClipCollectionResponse, String> {
    let _guard = CLIP_WRITE_LOCK
        .lock()
        .map_err(|_| "failed to lock clip collection writes".to_string())?;
    let mut loaded = load_clip_collection(path, roots)?;
    let recycle = apply_clip_edit(&mut loaded.file, &loaded.dir, edit)?;
    save_clip_collection(&loaded.dir, &loaded.file)?;
    recycle_media_files(&loaded.dir, &recycle);
    load_clip_collection(path, roots)?.into_response()
}

/// Applies one edit; returns the media files that are no longer used (they go to the recycle bin
/// once clips.json is saved).
pub(super) fn apply_clip_edit(
    file: &mut ClipCollectionFile,
    dir: &Path,
    edit: ClipEdit,
) -> Result<Vec<String>, String> {
    let index_of = |items: &[ClipItem], id: &str| {
        items
            .iter()
            .position(|item| item.id == id)
            .ok_or_else(|| "the clip is no longer in the collection".to_string())
    };
    match edit {
        ClipEdit::ArticleTranslation {
            id,
            url,
            body_saved_at,
            expected,
            value,
        } => {
            let index = index_of(&file.items, &id)?;
            let article = file.items[index]
                .post
                .as_mut()
                .and_then(|post| post.x_article.as_mut())
                .ok_or_else(|| "翻訳する X の記事が見つかりません。".to_string())?;
            if article.url != url
                || article.body_saved_at != body_saved_at
                || article.translation != expected
            {
                return Err(
                    "記事または翻訳が更新されています。開き直して内容を確認してください。".into(),
                );
            }
            article.translation = match value {
                None => None,
                Some(value) => {
                    let text = value.text.trim();
                    let title = value.title.trim();
                    if text.is_empty() {
                        return Err("訳文を入力してください。".into());
                    }
                    if text.chars().nth(100_000).is_some() {
                        return Err("記事の訳文は100,000字以内で入力してください。".into());
                    }
                    if title.chars().nth(500).is_some() || title.contains(['\n', '\r']) {
                        return Err("タイトルは500字以内の1行で入力してください。".into());
                    }
                    Some(ClipArticleTranslation {
                        title: title.to_string(),
                        text: text.to_string(),
                    })
                }
            };
            Ok(Vec::new())
        }
        ClipEdit::Translation {
            id,
            expected,
            value,
        } => {
            let index = index_of(&file.items, &id)?;
            let post = file.items[index]
                .post
                .as_mut()
                .ok_or_else(|| "翻訳するポストが見つかりません。".to_string())?;
            if post.translation != expected {
                return Err("翻訳が更新されています。開き直して内容を確認してください。".into());
            }
            post.translation = match value {
                Some(text) if text.trim().is_empty() => {
                    return Err("訳文を入力してください。".into())
                }
                Some(text) if text.trim().chars().nth(POST_TEXT_MAX_CHARS).is_some() => {
                    return Err("訳文は30,000字以内で入力してください。".into())
                }
                Some(text) => Some(text.trim().to_string()),
                None => None,
            };
            Ok(Vec::new())
        }
        ClipEdit::Favorite { id, value } => {
            let index = index_of(&file.items, &id)?;
            file.items[index].favorite = value;
            Ok(Vec::new())
        }
        ClipEdit::Move { id, to_index } => {
            let index = index_of(&file.items, &id)?;
            let item = file.items.remove(index);
            let to_index = to_index.min(file.items.len());
            file.items.insert(to_index, item);
            Ok(Vec::new())
        }
        ClipEdit::Remove { id } => {
            let index = index_of(&file.items, &id)?;
            Ok(file.items.remove(index).media_files())
        }
        ClipEdit::AutoImport { value } => {
            file.auto_import = value;
            Ok(Vec::new())
        }
        ClipEdit::DropVideo { id } => {
            let index = index_of(&file.items, &id)?;
            let mut dropped = Vec::new();
            if let Some(post) = file.items[index].post.as_mut() {
                drop_post_videos(post, &dir.join(CLIPS_MEDIA_DIR), &mut dropped);
            }
            if dropped.is_empty() {
                return Err("the clip has no saved video".to_string());
            }
            Ok(dropped)
        }
    }
}

/// Forgets the saved video files of a post and of the post it quotes (the first frames stay).
/// v1.8.1 X4: an X article's videos too.
fn drop_post_videos(post: &mut ClipPost, media_dir: &Path, dropped: &mut Vec<String>) {
    let body = post
        .x_article
        .iter_mut()
        .flat_map(|article| article.body.iter_mut())
        .filter_map(|block| block.image.as_mut());
    for media in post.media.iter_mut().chain(body) {
        if media.kind == ClipMediaKind::Photo {
            continue;
        }
        if let Some(name) = media.file.take() {
            let size = if is_safe_media_name(&name) {
                fs::metadata(media_dir.join(&name))
                    .map(|metadata| metadata.len())
                    .unwrap_or(0)
            } else {
                0
            };
            media.bytes = media.bytes.saturating_sub(size);
            if media.remote_bytes.is_none() && size > 0 {
                media.remote_bytes = Some(size);
            }
            dropped.push(name);
        }
    }
    if let Some(quoted) = post.quoted.as_mut() {
        drop_post_videos(quoted, media_dir, dropped);
    }
}

/// A collection read from disk: its folder, its registered root and clips.json.
pub(super) struct LoadedClipCollection {
    pub(super) root: PathBuf,
    pub(super) dir: PathBuf,
    pub(super) file: ClipCollectionFile,
    pub(super) modified_at: u64,
}

impl LoadedClipCollection {
    pub(super) fn into_response(mut self) -> Result<ClipCollectionResponse, String> {
        for item in &mut self.file.items {
            item.validate_media();
        }
        let media_bytes = self.file.items.iter().map(ClipItem::media_bytes).sum();
        Ok(ClipCollectionResponse {
            name: file_name_text(&self.dir)?,
            path: path_for_response(&self.dir),
            version: self.file.version,
            auto_import: self.file.auto_import,
            items: self.file.items,
            media_bytes,
            modified_at: self.modified_at,
        })
    }
}

pub(super) fn clip_collection_targets(
    path: &Path,
    roots: &[String],
) -> Result<(ValidatedTarget, ValidatedTarget), String> {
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
    let json = validate_existing_target(&json_path, roots)?;
    if !json.metadata.is_file() {
        return Err("clips.json is not a file".to_string());
    }
    if json.metadata.len() > CLIP_COLLECTION_JSON_MAX_BYTES {
        return Err("clips.json exceeds the 64 MiB limit".to_string());
    }
    Ok((target, json))
}

pub(super) fn load_clip_collection(
    path: &Path,
    roots: &[String],
) -> Result<LoadedClipCollection, String> {
    let (target, mut json) = clip_collection_targets(path, roots)?;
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
    let file = parse_clip_collection(&bytes)?;
    Ok(LoadedClipCollection {
        root: target.root,
        dir: target.path,
        file,
        modified_at: modified_at_millis(&json.metadata)?,
    })
}

/// Writes clips.json, then clips.md, each through a temporary file in the folder.
pub(super) fn save_clip_collection(dir: &Path, file: &ClipCollectionFile) -> Result<(), String> {
    let json = serde_json::to_string_pretty(file)
        .map_err(|error| format!("failed to write clips.json: {error}"))?;
    if json.len() as u64 > CLIP_COLLECTION_JSON_MAX_BYTES {
        return Err("clips.json would exceed the 64 MiB limit".to_string());
    }
    write_file_atomically(&dir.join(CLIPS_JSON), format!("{json}\n").as_bytes())?;
    let markdown = markdown::render_clips_markdown(&collection_title(dir), &file.items);
    write_file_atomically(&dir.join(CLIPS_MARKDOWN), markdown.as_bytes())
}

fn write_file_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("{} has no parent folder", path.display()))?;
    let temp_path = unique_temp_path(parent);
    let result = (|| {
        let mut temp = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp_path)
            .map_err(|error| format!("failed to create a temporary file: {error}"))?;
        temp.write_all(bytes)
            .and_then(|_| temp.flush())
            .and_then(|_| temp.sync_all())
            .map_err(|error| format!("failed to write a temporary file: {error}"))?;
        drop(temp);
        if path.exists() {
            replace_file_atomically(path, &temp_path)
        } else {
            fs::rename(&temp_path, path)
                .map_err(|error| format!("failed to write {}: {error}", path.display()))
        }
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    result
}

/// The removed clip's saved files go to the recycle bin. A file that cannot be moved stays (it is
/// no longer counted, and nothing points at it).
pub(super) fn recycle_clip_media(dir: &Path, item: &ClipItem) {
    recycle_media_files(dir, &item.media_files());
}

fn plain_media_file(dir: &Path, name: &str) -> Option<fs::Metadata> {
    if !is_safe_media_name(name) {
        return None;
    }
    let folder = fs::symlink_metadata(dir).ok()?;
    if !folder.is_dir() || is_blocked_reparse_point(dir, &folder) {
        return None;
    }
    let file = dir.join(name);
    let metadata = fs::symlink_metadata(&file).ok()?;
    (metadata.is_file() && !is_blocked_reparse_point(&file, &metadata)).then_some(metadata)
}

pub(super) fn recycle_media_files(dir: &Path, names: &[String]) {
    for name in names {
        if !is_safe_media_name(name) {
            continue;
        }
        let path = dir.join(CLIPS_MEDIA_DIR).join(name);
        if plain_media_file(&dir.join(CLIPS_MEDIA_DIR), name).is_some() {
            let _ = recycle_path(path);
        }
    }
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

    fn link_item(id: &str) -> ClipItem {
        ClipItem {
            id: id.to_string(),
            kind: ClipKind::Link,
            url: format!("https://example.com/{id}"),
            saved_at: "2026-12-10T00:00:00Z".to_string(),
            favorite: false,
            post: None,
            article: None,
            failure: Some("取り込めませんでした".to_string()),
        }
    }

    #[test]
    fn reads_the_collection_json_and_refuses_newer_or_broken_files() {
        let parsed = parse_clip_collection(
            b"\xEF\xBB\xBF{\"version\":1,\"autoImport\":true,\"items\":[{\"id\":\"web-1\",\"kind\":\"link\",\"url\":\"https://example.com/\",\"savedAt\":\"2026-12-10T00:00:00Z\"}]}",
        )
        .expect("parse with BOM");
        assert!(parsed.auto_import);
        assert_eq!(parsed.items.len(), 1);
        assert!(!parsed.items[0].favorite);
        let defaults = parse_clip_collection(b"{\"version\":1}").expect("parse defaults");
        assert!(!defaults.auto_import);
        assert!(defaults.items.is_empty());
        assert!(parse_clip_collection(b"{\"version\":2,\"items\":[]}")
            .unwrap_err()
            .contains("newer"));
        assert!(parse_clip_collection(b"{\"version\":0,\"items\":[]}").is_err());
        assert!(parse_clip_collection(b"{\"items\":[]}").is_err());
        assert!(parse_clip_collection(b"{\"version\":1,\"items\":{}}").is_err());
        assert!(parse_clip_collection(b"{\"version\":1,\"items\":[{\"id\":\"a\"}]}").is_err());
        assert!(parse_clip_collection(b"not json").is_err());
    }

    #[test]
    fn edits_favorite_move_remove_and_the_auto_switch() {
        let mut file = ClipCollectionFile {
            version: 1,
            auto_import: false,
            items: vec![link_item("a"), link_item("b"), link_item("c")],
        };
        let ids = |file: &ClipCollectionFile| {
            file.items
                .iter()
                .map(|item| item.id.clone())
                .collect::<Vec<_>>()
        };
        apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::Favorite {
                id: "b".into(),
                value: true,
            },
        )
        .unwrap();
        assert!(file.items[1].favorite);
        apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::Move {
                id: "c".into(),
                to_index: 0,
            },
        )
        .unwrap();
        assert_eq!(ids(&file), ["c", "a", "b"]);
        apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::Move {
                id: "c".into(),
                to_index: 99,
            },
        )
        .unwrap();
        assert_eq!(ids(&file), ["a", "b", "c"]);
        let removed = apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::Remove { id: "a".into() },
        )
        .unwrap();
        assert!(removed.is_empty(), "a link clip has no media");
        assert_eq!(ids(&file), ["b", "c"]);
        apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::AutoImport { value: true },
        )
        .unwrap();
        assert!(file.auto_import);
        assert!(apply_clip_edit(
            &mut file,
            Path::new("unused"),
            ClipEdit::Remove { id: "zz".into() }
        )
        .is_err());

        let edit: ClipEdit =
            serde_json::from_str("{\"type\":\"move\",\"id\":\"b\",\"toIndex\":1}").unwrap();
        assert!(matches!(edit, ClipEdit::Move { to_index: 1, .. }));
    }

    #[test]
    fn collection_response_filters_media_paths_without_losing_the_post() {
        let item: ClipItem = serde_json::from_str(
            r#"{"id":"x-1","kind":"post","url":"https://x.com/a/status/1","savedAt":"2026-12-10T00:00:00Z",
            "post":{"id":"1","createdAt":"2026-12-10T00:00:00Z","author":{"name":"A","screenName":"a","avatar":{"kind":"photo","file":"../other.jpg"}},
            "media":[{"kind":"photo","file":"photo-1.jpg"},
            {"kind":"video","file":"C:\\PublicDemo\\a.mp4","poster":"../poster.jpg"}]}}"#,
        ).unwrap();
        let response = LoadedClipCollection {
            dir: PathBuf::from("Test.clips"),
            root: PathBuf::new(),
            modified_at: 0,
            file: ClipCollectionFile {
                version: 1,
                auto_import: false,
                items: vec![item],
            },
        }
        .into_response()
        .unwrap();
        assert_eq!(response.items[0].media_files(), ["photo-1.jpg"]);
    }

    #[test]
    fn dropping_a_video_keeps_its_first_frame() {
        let root = temp_dir("drop-video");
        fs::create_dir_all(root.join(CLIPS_MEDIA_DIR)).expect("media dir");
        fs::write(root.join(CLIPS_MEDIA_DIR).join("x-1-video.mp4"), [0u8; 10]).expect("video");
        fs::write(root.join(CLIPS_MEDIA_DIR).join("x-1-poster.jpg"), [0u8; 4]).expect("poster");
        let item: ClipItem = serde_json::from_str(
            r#"{"id":"x-1","kind":"post","url":"https://x.com/a/status/1","savedAt":"2026-12-10T00:00:00Z",
            "post":{"id":"1","createdAt":"2026-12-10T00:00:00Z","author":{"name":"A","screenName":"a"},
            "media":[{"kind":"photo","file":"x-1-photo.jpg","bytes":3,"remoteUrl":"https://pbs.twimg.com/p.jpg"},
            {"kind":"video","file":"x-1-video.mp4","poster":"x-1-poster.jpg","bytes":14,"remoteUrl":"https://video.twimg.com/v.mp4"}]}}"#,
        )
        .expect("item");
        let mut file = ClipCollectionFile {
            version: 1,
            auto_import: false,
            items: vec![item, link_item("b")],
        };
        let dropped =
            apply_clip_edit(&mut file, &root, ClipEdit::DropVideo { id: "x-1".into() }).unwrap();
        assert_eq!(dropped, ["x-1-video.mp4"]);
        let media = &file.items[0].post.as_ref().unwrap().media;
        assert_eq!(
            media[0].file.as_deref(),
            Some("x-1-photo.jpg"),
            "photos stay"
        );
        assert_eq!(media[1].file, None);
        assert_eq!(media[1].poster.as_deref(), Some("x-1-poster.jpg"));
        assert_eq!(media[1].bytes, 4);
        assert_eq!(media[1].remote_bytes, Some(10));
        assert!(
            apply_clip_edit(&mut file, &root, ClipEdit::DropVideo { id: "x-1".into() }).is_err(),
            "no saved video is left"
        );
        let edit: ClipEdit =
            serde_json::from_str("{\"type\":\"dropVideo\",\"id\":\"x-1\"}").unwrap();
        assert!(matches!(edit, ClipEdit::DropVideo { .. }));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn saving_writes_json_and_markdown_again() {
        let root = temp_dir("save");
        let destination = root.join("Reading.clips");
        write_new_clip_collection(&destination, "Reading").expect("create collection");
        let file = ClipCollectionFile {
            version: 1,
            auto_import: true,
            items: vec![link_item("x-1")],
        };
        save_clip_collection(&destination, &file).expect("save");
        let parsed =
            parse_clip_collection(&fs::read(destination.join(CLIPS_JSON)).unwrap()).unwrap();
        assert!(parsed.auto_import);
        assert_eq!(parsed.items, file.items);
        let markdown = fs::read_to_string(destination.join(CLIPS_MARKDOWN)).unwrap();
        assert!(markdown.contains("# Reading\n"));
        assert!(markdown.contains("## https://example.com/x-1"));
        let leftovers: Vec<_> = fs::read_dir(&destination)
            .unwrap()
            .flatten()
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "no temporary file is left");
        assert_eq!(collection_title(&destination), "Reading");
        fs::remove_dir_all(root).expect("remove temp dir");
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

    /// v1.8.0 C6: the PDFs of 「AI に渡す形でコピー」, with the system font, in the order asked.
    #[cfg(windows)]
    #[test]
    fn writes_the_pdfs_of_the_clips_asked_for_in_their_order() {
        let root = temp_dir("pdf-roots");
        let roots = vec![path_for_response(&root)];
        let entry =
            create_clip_collection_for_roots(&root, "Reading", &roots).expect("create collection");
        let dir = PathBuf::from(&entry.path);
        let file = ClipCollectionFile {
            version: 1,
            auto_import: false,
            items: vec![link_item("a"), link_item("b"), link_item("c")],
        };
        save_clip_collection(&dir, &file).expect("save");
        // A build server may have no Japanese font; on a PC it must be found.
        let font = match pdf::system_font() {
            Ok(font) => font,
            Err(_) if std::env::var_os("CI").is_some() => return,
            Err(error) => panic!("a Japanese system font: {error}"),
        };
        let out = temp_dir("pdf-out");
        let files = pdf::write_clip_pdfs(
            &dir,
            &["c".to_string(), "a".to_string(), "c".to_string()],
            &roots,
            &font,
            &out,
            false,
        )
        .expect("write the PDF")
        .pdfs;
        assert_eq!(files.len(), 1);
        assert_eq!(
            files[0].file_name().and_then(|name| name.to_str()),
            Some("Reading - 2件.pdf")
        );
        let bytes = fs::read(&files[0]).expect("read the PDF");
        assert!(bytes.starts_with(b"%PDF-1.7"));
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.contains("/ToUnicode") && text.contains("/FontFile2"));
        assert!(
            pdf::write_clip_pdfs(&dir, &["zz".to_string()], &roots, &font, &out, false).is_err(),
            "no PDF of clips that are not there"
        );
        assert!(pdf::checked_pdf_path(&files[0], &out).is_ok());
        let _ = fs::remove_dir_all(root);
        let _ = fs::remove_dir_all(out);
    }

    /// v1.8.0 G2: with videos, the saved videos are handed over next to the PDF under the names
    /// the PDF gives them; a reply goes in under its post.
    #[cfg(windows)]
    #[test]
    fn hands_over_the_videos_of_the_clips_next_to_their_pdf() {
        let root = temp_dir("pdf-videos");
        let roots = vec![path_for_response(&root)];
        let entry =
            create_clip_collection_for_roots(&root, "Reading", &roots).expect("create collection");
        let dir = PathBuf::from(&entry.path);
        let post = |id: &str, post_id: &str, reply: &str| -> ClipItem {
            serde_json::from_str(&format!(
                r#"{{"id":"{id}","kind":"post","url":"https://x.com/a/status/{post_id}","savedAt":"2026-12-10T00:00:00Z",
                "post":{{"id":"{post_id}","createdAt":"2026-12-09T13:31:33Z","author":{{"name":"a","screenName":"a"}}{reply},
                "segments":[{{"kind":"text","text":"本文"}}],
                "media":[{{"kind":"video","file":"{id}-1.mp4","bytes":5,"remoteUrl":"x","durationMs":42000}}]}}}}"#
            ))
            .expect("item")
        };
        let file = ClipCollectionFile {
            version: 1,
            auto_import: false,
            items: vec![
                post("x-1", "1", ""),
                post("x-2", "2", r#","replyTo":{"id":"1","screenName":"a"}"#),
            ],
        };
        save_clip_collection(&dir, &file).expect("save");
        fs::write(dir.join(CLIPS_MEDIA_DIR).join("x-1-1.mp4"), b"first").expect("video");
        fs::write(dir.join(CLIPS_MEDIA_DIR).join("x-2-1.mp4"), b"reply!").expect("video");
        let font = match pdf::system_font() {
            Ok(font) => font,
            Err(_) if std::env::var_os("CI").is_some() => return,
            Err(error) => panic!("a Japanese system font: {error}"),
        };
        let out = temp_dir("pdf-videos-out");
        let ids = ["x-1".to_string(), "x-2".to_string()];
        let written =
            pdf::write_clip_pdfs(&dir, &ids, &roots, &font, &out, true).expect("write with videos");
        assert_eq!(written.pdfs.len(), 1);
        let names: Vec<String> = written
            .videos
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().to_string())
            .collect();
        assert_eq!(
            names,
            ["Reading - 2件 - 動画 1.mp4", "Reading - 2件 - 動画 2.mp4"]
        );
        assert_eq!(written.video_bytes, 11);
        assert_eq!(fs::read(&written.videos[1]).unwrap(), b"reply!");
        assert!(
            dir.join(CLIPS_MEDIA_DIR).join("x-1-1.mp4").is_file(),
            "the saved one stays"
        );
        let without =
            pdf::write_clip_pdfs(&dir, &ids, &roots, &font, &out, false).expect("write without");
        assert!(without.videos.is_empty() && without.video_bytes == 0);
        let _ = fs::remove_dir_all(root);
        let _ = fs::remove_dir_all(out);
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
        assert!(read.items.is_empty());
        assert_eq!(read.media_bytes, 0);
        let edited = edit_clip_collection_for_roots(
            Path::new(&entry.path),
            ClipEdit::AutoImport { value: true },
            &roots,
        )
        .expect("edit collection");
        assert!(edited.auto_import);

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
