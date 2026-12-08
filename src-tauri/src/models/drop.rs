//! Dropping a file or link onto the window: the input and the button draft made from it.

use super::*;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DropResolveInput {
    pub kind: String,
    pub value: String,
    #[serde(default)]
    pub suggested_label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropButtonDraft {
    pub label: String,
    pub group: Option<String>,
    pub icon_source: Option<String>,
    pub action: Action,
    pub source: String,
}
