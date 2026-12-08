//! The session log (sessions.jsonl), today's notes and the summaries made from them.

use super::*;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLogInput {
    pub project_id: Option<String>,
    pub label: String,
    pub started_at: String,
    pub minutes: u32,
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualSessionInput {
    pub project_id: Option<String>,
    pub label: String,
    pub date: String,
    pub started_at: String,
    pub minutes: u32,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLogEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub date: String,
    pub project_id: Option<String>,
    pub label: String,
    pub started_at: String,
    pub minutes: u32,
    #[serde(default)]
    pub note: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub manual: bool,
}

pub(super) fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTotalResponse {
    pub date: String,
    pub total_minutes: u32,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayNotesResponse {
    pub date: String,
    pub items: Vec<String>,
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayNotesInput {
    pub items: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSessionTotal {
    pub project_id: Option<String>,
    pub label: String,
    pub active_days: u32,
    pub total_minutes: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentSessionEntry {
    pub row_key: String,
    pub id: Option<String>,
    pub date: String,
    pub project_id: Option<String>,
    pub label: String,
    pub started_at: String,
    pub minutes: u32,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummaryResponse {
    pub date: String,
    pub today_minutes: u32,
    pub week_minutes: u32,
    pub active_days: u32,
    pub projects: Vec<ProjectSessionTotal>,
    pub all_time_projects: Vec<ProjectSessionTotal>,
    pub recent_sessions: Vec<RecentSessionEntry>,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewProjectSummary {
    pub project_id: Option<String>,
    pub label: String,
    pub session_count: u32,
    pub total_minutes: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyReviewResponse {
    pub week_key: String,
    pub previous_week_start: String,
    pub previous_week_end: String,
    pub total_minutes: u32,
    pub active_days: u32,
    pub projects: Vec<WeeklyReviewProjectSummary>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEntriesFilter {
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub date_scope: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEntryRow {
    pub row_key: String,
    pub id: Option<String>,
    pub date: String,
    pub project_id: Option<String>,
    pub label: String,
    pub started_at: String,
    pub minutes: u32,
    pub note: String,
    pub manual: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEntriesResponse {
    pub date: String,
    pub entries: Vec<SessionEntryRow>,
    pub path: String,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSessionEntryInput {
    pub row_key: String,
    pub date: String,
    pub project_id: Option<String>,
    pub label: String,
    pub started_at: String,
    pub minutes: u32,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSessionEntryInput {
    pub row_key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesHistoryEntry {
    pub date: String,
    pub items: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesHistoryResponse {
    pub entries: Vec<NotesHistoryEntry>,
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotesForDateInput {
    pub date: String,
    pub items: Vec<String>,
}
