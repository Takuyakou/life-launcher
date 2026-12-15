use serde::{Deserialize, Serialize};

mod config;
mod dictionary;
mod drop;
mod instructions;
mod sessions;

pub use config::*;
pub use dictionary::*;
pub use drop::*;
pub use instructions::*;
pub use sessions::*;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub index: usize,
    pub action_type: String,
    pub ok: bool,
    pub message: String,
    /// v1.8.0 D6: the path in the config, when the action opened it where it is now instead.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relocated_from: Option<String>,
    /// v1.8.0 D6: where it is now (written back to the config by the screen).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relocated_path: Option<String>,
    /// v1.8.0 D6: its identity, for the config's `launchTargetIds`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_id: Option<String>,
    /// v2.0.1 R1 (敵対的レビュー H-03): an app or a script was found only by a similar name, so it was
    /// not run; `relocated_path` is the file found, for the screen to ask about.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub needs_confirmation: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DoNowCandidate {
    pub project_id: String,
    pub reason: String,
    pub restart_eligible: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DoNowResponse {
    pub date: String,
    pub total_minutes: u32,
    pub warning: Option<String>,
    pub candidates: Vec<DoNowCandidate>,
}
