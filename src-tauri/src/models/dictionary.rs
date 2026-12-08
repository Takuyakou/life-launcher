//! The dictionary (overlay) pages and their colors.

use super::*;

pub const OVERLAY_PAGE_NAME_MAX_CHARS: usize = 24;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverlayPage {
    pub id: String,
    pub name: String,
    // V165 PR 4a.4: an optional color for a custom dictionary page (one of the twelve project
    // colors). Missing in every config written before this version, and untouched when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OverlayFixedPageColors {
    // V165 PR 4a.5: the color of the fixed "すべて" tab (missing means no color).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all: Option<String>,
    // V165 PR 4a.5: the color of the fixed "未分類" tab (missing means no color).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unclassified: Option<String>,
}
