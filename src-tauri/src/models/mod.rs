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
    pub candidates: Vec<DoNowCandidate>,
}
