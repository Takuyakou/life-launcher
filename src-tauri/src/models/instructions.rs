//! Instruction folders and files: limits, roots, entries and the responses of the file commands.

use super::*;

// v1.6.6: 5 → 10, v1.7.0 X4: 10 → 50 (利用者 2026-12-10). The same number as INSTRUCTION_FOLDER_LIMIT in src/types.ts.
pub const INSTRUCTION_FOLDER_LIMIT: usize = 50;
pub const INSTRUCTION_NAME_MAX_CHARS: usize = 48;
pub const INSTRUCTION_FILE_MAX_BYTES: u64 = 2 * 1024 * 1024;
/// MHTML (single-file web page) is mostly images, so it gets its own, larger limit.
pub const INSTRUCTION_MHTML_MAX_BYTES: u64 = 20 * 1024 * 1024;
/// v1.8.0 C1: a clip collection is a folder `名前.clips` inside a registered instruction folder.
pub const CLIP_COLLECTION_EXTENSION: &str = "clips";
/// v1.8.0 C1: the version of clips.json that this build writes and reads.
pub const CLIP_COLLECTION_VERSION: u32 = 1;
/// v1.8.0 C1: clips.json holds text and media names only (the media are files beside it), so a
/// file this large is broken or not ours; it is not read whole.
pub const CLIP_COLLECTION_JSON_MAX_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstructionFolderIdentity {
    pub path: String,
    pub identity: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionRoot {
    pub name: String,
    pub path: String,
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstructionEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extension: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionReadResponse {
    pub name: String,
    pub path: String,
    pub content: String,
    pub modified_at: u64,
    pub size: u64,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionFileInfo {
    pub name: String,
    pub path: String,
    pub modified_at: u64,
    pub size: u64,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionWriteResponse {
    pub path: String,
    pub modified_at: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionRenameResponse {
    pub old_path: String,
    pub new_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionRecycleResponse {
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionFolderSummary {
    pub instruction_count: u64,
    pub folder_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionReferenceUpdateResponse {
    pub project_names: Vec<String>,
    pub changed: bool,
}

/// v1.8.0 C1: what the viewer needs to show a clip collection. `modified_at` is clips.json's.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipCollectionResponse {
    pub name: String,
    pub path: String,
    pub version: u32,
    pub auto_import: bool,
    pub item_count: usize,
    pub modified_at: u64,
}
