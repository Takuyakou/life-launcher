use serde::{Deserialize, Serialize};

pub const CONFIG_VERSION: u8 = 3;
pub const TODAY_ITEM_LIMIT: usize = 3;
pub const WEEKLY_FOCUS_LIMIT: usize = 3;
pub const EXECUTION_TRIGGER_MAX_CHARS: usize = 40;
pub const OVERLAY_PAGE_NAME_MAX_CHARS: usize = 24;
pub const DEFAULT_TIMER_MINUTES: u16 = 25;
pub const SHORT_TIMER_MINUTES: u16 = 5;
pub const DEFAULT_DAY_START_HOUR: u8 = 4;
pub const DEFAULT_BACKUP_KEEP: u16 = 30;
// v1.6.6: 5 → 10 (利用者 2026-12-07). The same number as INSTRUCTION_FOLDER_LIMIT in src/types.ts.
pub const INSTRUCTION_FOLDER_LIMIT: usize = 10;
pub const INSTRUCTION_NAME_MAX_CHARS: usize = 48;
pub const INSTRUCTION_FILE_MAX_BYTES: u64 = 2 * 1024 * 1024;
/// MHTML (single-file web page) is mostly images, so it gets its own, larger limit.
pub const INSTRUCTION_MHTML_MAX_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(rename = "$schema", default, skip_serializing_if = "Option::is_none")]
    pub schema: Option<String>,
    pub version: u8,
    #[serde(default)]
    pub groups: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overlay_pages: Option<Vec<OverlayPage>>,
    // V165 PR 4a.5: the colors of the two fixed dictionary tabs ("すべて" / "未分類").
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overlay_fixed_page_colors: Option<OverlayFixedPageColors>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dictionary_order: Option<Vec<String>>,
    pub buttons: Vec<LauncherButton>,
    pub projects: Vec<Project>,
    pub today: Today,
    pub inbox: Vec<InboxItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source_completions: Vec<SourceCompletion>,
    pub settings: Settings,
}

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherButton {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(default = "default_button_visibility")]
    pub show_in_sidebar: bool,
    #[serde(default = "default_button_visibility")]
    pub show_in_overlay: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub overlay_page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub actions: Vec<Action>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyProjectV2 {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub north_star: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weekly_focus: Option<bool>,
    pub next_step: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_step_trigger: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_step_updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_step_reviewed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub button_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub button_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_note_template: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_open_on_start: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NextStepV3 {
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_wishlist_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reviewed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resume_note: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub button_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expand_timer_on_start: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_note_template: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_open_on_start: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NextStepExecutionSettingsV3 {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub button_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expand_timer_on_start: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_note_template: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_open_on_start: Option<bool>,
}

impl NextStepExecutionSettingsV3 {
    pub fn is_empty(&self) -> bool {
        self.button_ids.is_empty()
            && self.default_timer_minutes.is_none()
            && self.short_timer_minutes.is_none()
            && self.expand_timer_on_start.is_none()
            && self.start_note_template.is_none()
            && self.instruction_path.is_none()
            && self.instruction_open_on_start.is_none()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectV3 {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub north_star: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weekly_focus: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_step: Option<NextStepV3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legacy_next_step_settings: Option<NextStepExecutionSettingsV3>,
}

pub type Project = ProjectV3;

impl From<LegacyProjectV2> for ProjectV3 {
    fn from(project: LegacyProjectV2) -> Self {
        let LegacyProjectV2 {
            id,
            name,
            north_star,
            weekly_focus,
            next_step,
            next_step_trigger,
            next_step_updated_at,
            next_step_reviewed_at,
            button_id,
            mut button_ids,
            default_timer_minutes,
            short_timer_minutes,
            start_note_template,
            color_id,
            instruction_path,
            instruction_open_on_start,
        } = project;
        if let Some(button_id) = button_id {
            let clean = button_id.trim();
            if !clean.is_empty() && !button_ids.iter().any(|id| id == clean) {
                button_ids.push(clean.to_string());
            }
        }
        let execution = NextStepExecutionSettingsV3 {
            button_ids,
            default_timer_minutes,
            short_timer_minutes,
            expand_timer_on_start: None,
            start_note_template,
            instruction_path,
            instruction_open_on_start,
        };
        let has_step = !next_step.trim().is_empty();
        let next_step = has_step.then(|| NextStepV3 {
            text: next_step,
            generation_id: None,
            source_wishlist_id: None,
            trigger: next_step_trigger,
            updated_at: next_step_updated_at,
            reviewed_at: next_step_reviewed_at,
            resume_note: None,
            button_ids: execution.button_ids.clone(),
            default_timer_minutes: execution.default_timer_minutes,
            short_timer_minutes: execution.short_timer_minutes,
            expand_timer_on_start: execution.expand_timer_on_start,
            start_note_template: execution.start_note_template.clone(),
            instruction_path: execution.instruction_path.clone(),
            instruction_open_on_start: execution.instruction_open_on_start,
        });
        let legacy_next_step_settings = (!has_step && !execution.is_empty()).then_some(execution);
        Self {
            id,
            name,
            north_star,
            weekly_focus,
            color_id,
            next_step,
            legacy_next_step_settings,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Today {
    pub date: String,
    #[serde(default)]
    pub victory: TodayVictory,
    #[serde(default)]
    pub items: Vec<TodayItem>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub candidate_excluded_source_keys: Vec<String>,
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty")]
    pub selection_mutation_tokens: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceCompletion {
    pub id: String,
    pub source_type: String,
    pub source_identity: String,
    pub text_snapshot: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_name_snapshot: Option<String>,
    pub completed_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayVictory {
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TodayItem {
    pub text: String,
    pub done: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_generation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trigger: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub button_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_open_on_start: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_timer_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expand_timer_on_start: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoTodaySelectionInput {
    pub operation_id: String,
    pub day_key: String,
    pub source_key: String,
    pub item: Option<TodayItem>,
    pub previous_source_key: Option<String>,
    pub next_source_key: Option<String>,
    pub source_snapshot: Option<serde_json::Value>,
    pub restore_exclusion: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxItem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub button_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_open_on_start: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniWindowPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstructionFolderIdentity {
    pub path: String,
    pub identity: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub always_on_top: bool,
    pub focus_hotkey: Option<String>,
    #[serde(default = "default_launcher_hotkey")]
    pub launcher_hotkey: Option<String>,
    #[serde(default)]
    pub mini_hotkey: Option<String>,
    #[serde(default)]
    pub auto_start: bool,
    #[serde(default = "default_timer_minutes")]
    pub default_timer_minutes: u16,
    #[serde(default = "short_timer_minutes")]
    pub short_timer_minutes: u16,
    #[serde(default = "default_day_start_hour")]
    pub day_start_hour: u8,
    #[serde(default)]
    pub backup_folder: Option<String>,
    #[serde(default = "default_backup_keep")]
    pub backup_keep: u16,
    #[serde(default = "default_mini_mode")]
    pub mini_mode: bool,
    #[serde(default)]
    pub mini_window_position: Option<MiniWindowPosition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restart_short_first: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_display_size: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_folders: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_folder_identities: Option<Vec<InstructionFolderIdentity>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_hotkey: Option<String>,
    /// P10-11: when the first-run guide was finished (or any save happened).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_run_done_at: Option<String>,
    /// V163-B4: minutes added by "続ける" when a timer reaches its planned time (None = 15).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extend_timer_minutes: Option<u16>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "type", content = "payload")]
pub enum Action {
    OpenApp {
        path: String,
        #[serde(default)]
        args: Vec<String>,
    },
    OpenUrl {
        url: String,
    },
    OpenFolder {
        path: String,
    },
    OpenFile {
        path: String,
    },
    RunScript {
        path: String,
        #[serde(default)]
        args: Vec<String>,
    },
    OpenShellSpecial {
        item: ShellSpecialItem,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ShellSpecialItem {
    RecycleBin,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadConfigResponse {
    pub config: AppConfig,
    pub path: String,
    pub backup_path: String,
    pub error: Option<String>,
    pub backup_error: Option<String>,
    pub changed: bool,
    pub save_blocked: bool,
    pub morning_victory_suggestion: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveConfigResponse {
    pub config: AppConfig,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub index: usize,
    pub action_type: String,
    pub ok: bool,
    pub message: String,
}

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

fn is_false(value: &bool) -> bool {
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NextStepFreshnessResponse {
    pub stale_project_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingLaunchTargetsResponse {
    pub missing_button_ids: Vec<String>,
    pub missing_instruction_project_ids: Vec<String>,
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

pub fn default_timer_minutes() -> u16 {
    DEFAULT_TIMER_MINUTES
}

pub fn short_timer_minutes() -> u16 {
    SHORT_TIMER_MINUTES
}

pub fn default_day_start_hour() -> u8 {
    DEFAULT_DAY_START_HOUR
}

pub fn default_backup_keep() -> u16 {
    DEFAULT_BACKUP_KEEP
}

pub fn default_mini_mode() -> bool {
    true
}

pub fn default_launcher_hotkey() -> Option<String> {
    Some("Ctrl+K".to_string())
}

pub fn default_focus_hotkey() -> Option<String> {
    Some("Ctrl+Alt+Space".to_string())
}

pub fn default_button_visibility() -> bool {
    true
}

fn default_settings() -> Settings {
    Settings {
        always_on_top: false,
        focus_hotkey: default_focus_hotkey(),
        launcher_hotkey: default_launcher_hotkey(),
        mini_hotkey: None,
        auto_start: false,
        default_timer_minutes: DEFAULT_TIMER_MINUTES,
        short_timer_minutes: SHORT_TIMER_MINUTES,
        day_start_hour: DEFAULT_DAY_START_HOUR,
        backup_folder: None,
        backup_keep: DEFAULT_BACKUP_KEEP,
        mini_mode: true,
        mini_window_position: None,
        restart_short_first: Some(true),
        main_display_size: None,
        instruction_folders: None,
        instruction_folder_identities: None,
        instruction_hotkey: None,
        first_run_done_at: None,
        extend_timer_minutes: None,
    }
}

pub fn initial_config() -> AppConfig {
    AppConfig {
        schema: Some("./config.schema.json".to_string()),
        version: CONFIG_VERSION,
        groups: Vec::new(),
        overlay_pages: Some(Vec::new()),
        overlay_fixed_page_colors: None,
        dictionary_order: Some(Vec::new()),
        buttons: Vec::new(),
        projects: Vec::new(),
        today: Today {
            date: crate::datetime::today_date(DEFAULT_DAY_START_HOUR),
            victory: TodayVictory::default(),
            items: Vec::new(),
            candidate_excluded_source_keys: Vec::new(),
            selection_mutation_tokens: std::collections::HashMap::new(),
        },
        inbox: Vec::new(),
        source_completions: Vec::new(),
        settings: default_settings(),
    }
}

#[cfg(test)]
pub fn sample_config() -> AppConfig {
    AppConfig {
        schema: Some("./config.schema.json".to_string()),
        version: CONFIG_VERSION,
        groups: vec!["サンプル学習".to_string(), "資料".to_string()],
        overlay_pages: Some(vec![
            OverlayPage {
                id: "overlay-page-1".to_string(),
                name: "サンプル学習".to_string(),
                color_id: None,
            },
            OverlayPage {
                id: "overlay-page-2".to_string(),
                name: "資料".to_string(),
                color_id: None,
            },
        ]),
        overlay_fixed_page_colors: None,
        dictionary_order: Some(vec!["music-web".to_string(), "documents".to_string()]),
        buttons: vec![
            LauncherButton {
                id: "music-web".to_string(),
                label: "Sample Notes".to_string(),
                icon: Some("♪".to_string()),
                icon_source: None,
                group: Some("サンプル学習".to_string()),
                show_in_sidebar: true,
                show_in_overlay: true,
                overlay_page_id: Some("overlay-page-1".to_string()),
                aliases: Vec::new(),
                description: None,
                actions: vec![Action::OpenUrl {
                    url: "https://example.invalid/sample".to_string(),
                }],
            },
            LauncherButton {
                id: "documents".to_string(),
                label: "Documents".to_string(),
                icon: Some("□".to_string()),
                icon_source: None,
                group: Some("資料".to_string()),
                show_in_sidebar: true,
                show_in_overlay: true,
                overlay_page_id: Some("overlay-page-2".to_string()),
                aliases: Vec::new(),
                description: None,
                actions: vec![Action::OpenFolder {
                    path: "%USERPROFILE%/Documents".to_string(),
                }],
            },
        ],
        projects: vec![
            Project {
                id: "compose".to_string(),
                name: "サンプル学習".to_string(),
                north_star: None,
                weekly_focus: None,
                color_id: None,
                next_step: Some(NextStepV3 {
                    text: "資料を1ページ読む".to_string(),
                    generation_id: None,
                    source_wishlist_id: None,
                    trigger: None,
                    updated_at: None,
                    reviewed_at: None,
                    resume_note: None,
                    button_ids: vec!["music-web".to_string()],
                    default_timer_minutes: None,
                    short_timer_minutes: None,
                    expand_timer_on_start: None,
                    start_note_template: None,
                    instruction_path: None,
                    instruction_open_on_start: None,
                }),
                legacy_next_step_settings: None,
            },
            Project {
                id: "organize".to_string(),
                name: "整理".to_string(),
                north_star: None,
                weekly_focus: None,
                color_id: None,
                next_step: Some(NextStepV3 {
                    text: "サンプルフォルダを開く".to_string(),
                    generation_id: None,
                    source_wishlist_id: None,
                    trigger: None,
                    updated_at: None,
                    reviewed_at: None,
                    resume_note: None,
                    button_ids: vec!["documents".to_string()],
                    default_timer_minutes: None,
                    short_timer_minutes: None,
                    expand_timer_on_start: None,
                    start_note_template: None,
                    instruction_path: None,
                    instruction_open_on_start: None,
                }),
                legacy_next_step_settings: None,
            },
        ],
        today: Today {
            date: crate::datetime::today_date(DEFAULT_DAY_START_HOUR),
            victory: TodayVictory::default(),
            candidate_excluded_source_keys: Vec::new(),
            selection_mutation_tokens: std::collections::HashMap::new(),
            items: vec![
                TodayItem {
                    text: "最初の一手を決める".to_string(),
                    done: false,
                    source_key: None,
                    source_generation_id: None,
                    trigger: None,
                    project_id: None,
                    button_ids: Vec::new(),
                    instruction_path: None,
                    instruction_open_on_start: None,
                    default_timer_minutes: None,
                    short_timer_minutes: None,
                    expand_timer_on_start: None,
                },
                TodayItem {
                    text: "起動ボタンを1つ試す".to_string(),
                    done: false,
                    source_key: None,
                    source_generation_id: None,
                    trigger: None,
                    project_id: None,
                    button_ids: Vec::new(),
                    instruction_path: None,
                    instruction_open_on_start: None,
                    default_timer_minutes: None,
                    short_timer_minutes: None,
                    expand_timer_on_start: None,
                },
            ],
        },
        source_completions: Vec::new(),
        inbox: vec![InboxItem {
            id: None,
            text: "よく使うアプリのパスをconfig.jsonに足す".to_string(),
            project_id: None,
            button_ids: Vec::new(),
            instruction_path: None,
            instruction_open_on_start: None,
        }],
        settings: default_settings(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_legacy_project() -> LegacyProjectV2 {
        LegacyProjectV2 {
            id: "compose".to_string(),
            name: "サンプル学習".to_string(),
            north_star: None,
            weekly_focus: None,
            next_step: "資料を1ページ読む".to_string(),
            next_step_trigger: None,
            next_step_updated_at: None,
            next_step_reviewed_at: None,
            button_id: None,
            button_ids: vec!["music-web".to_string()],
            default_timer_minutes: None,
            short_timer_minutes: None,
            start_note_template: None,
            color_id: None,
            instruction_path: None,
            instruction_open_on_start: None,
        }
    }

    #[test]
    fn initial_config_is_a_generic_empty_shell() {
        let config = initial_config();

        assert!(config.groups.is_empty());
        assert!(config.buttons.is_empty());
        assert!(config.projects.is_empty());
        assert!(config.today.victory.text.is_empty());
        assert!(config.today.items.is_empty());
        assert!(config.inbox.is_empty());
        assert_eq!(config.settings.default_timer_minutes, DEFAULT_TIMER_MINUTES);
        assert_eq!(config.settings.short_timer_minutes, SHORT_TIMER_MINUTES);
        assert_eq!(
            config.settings.focus_hotkey.as_deref(),
            Some("Ctrl+Alt+Space")
        );
    }

    #[test]
    fn expanded_timer_preference_round_trips_without_a_schema_bump() {
        let mut config = sample_config();
        config.projects[0]
            .next_step
            .as_mut()
            .expect("next step")
            .expand_timer_on_start = Some(true);
        config.today.items[0].expand_timer_on_start = Some(true);

        let json = serde_json::to_value(&config).expect("serialize config");
        assert_eq!(json["projects"][0]["nextStep"]["expandTimerOnStart"], true);
        assert_eq!(json["today"]["items"][0]["expandTimerOnStart"], true);
        let restored: AppConfig = serde_json::from_value(json).expect("deserialize config");
        assert_eq!(restored.version, config.version);
        assert_eq!(
            restored.projects[0]
                .next_step
                .as_ref()
                .unwrap()
                .expand_timer_on_start,
            Some(true)
        );
        assert_eq!(restored.today.items[0].expand_timer_on_start, Some(true));

        let legacy: AppConfig = serde_json::from_value(
            serde_json::to_value(sample_config()).expect("serialize legacy config"),
        )
        .expect("deserialize legacy config");
        assert_eq!(
            legacy.projects[0]
                .next_step
                .as_ref()
                .unwrap()
                .expand_timer_on_start,
            None
        );
        assert_eq!(legacy.today.items[0].expand_timer_on_start, None);
    }

    #[test]
    fn date_key_changes_at_the_configured_day_start_hour() {
        let before_start =
            crate::datetime::parse_rfc3339("2026-07-05T03:59:00+09:00").expect("datetime");
        let at_start =
            crate::datetime::parse_rfc3339("2026-07-05T04:00:00+09:00").expect("datetime");

        assert_eq!(crate::datetime::date_key_at(before_start, 4), "2026-07-04");
        assert_eq!(crate::datetime::date_key_at(at_start, 4), "2026-07-05");
        assert_eq!(crate::datetime::date_key_at(before_start, 0), "2026-07-05");
    }

    #[test]
    fn week_start_is_monday() {
        let sunday = crate::datetime::parse_date("2026-07-12").expect("date");
        let monday = crate::datetime::parse_date("2026-07-06").expect("date");

        assert_eq!(crate::datetime::week_start_date(sunday), monday);
        assert_eq!(crate::datetime::week_start_date(monday), monday);
    }

    #[test]
    fn v2_project_with_next_step_moves_every_execution_field_to_v3_step() {
        let mut project = sample_legacy_project();
        project.next_step_trigger = Some("PCを開いたら".to_string());
        project.default_timer_minutes = Some(45);
        project.short_timer_minutes = Some(7);
        project.start_note_template = Some("前回の続き".to_string());
        project.instruction_path = Some("C:\\guide.html".to_string());
        project.instruction_open_on_start = Some(true);

        let migrated = ProjectV3::from(project);
        let step = migrated.next_step.expect("active next step");
        assert_eq!(step.text, "資料を1ページ読む");
        assert_eq!(step.trigger.as_deref(), Some("PCを開いたら"));
        assert_eq!(step.button_ids, vec!["music-web"]);
        assert_eq!(step.default_timer_minutes, Some(45));
        assert_eq!(step.short_timer_minutes, Some(7));
        assert_eq!(step.start_note_template.as_deref(), Some("前回の続き"));
        assert_eq!(step.instruction_path.as_deref(), Some("C:\\guide.html"));
        assert_eq!(step.instruction_open_on_start, Some(true));
        assert!(migrated.legacy_next_step_settings.is_none());
    }

    #[test]
    fn v2_empty_next_step_preserves_execution_fields_as_pending_settings() {
        let mut project = sample_legacy_project();
        project.next_step.clear();
        project.button_ids = vec!["music-web".to_string()];
        project.short_timer_minutes = Some(8);
        project.instruction_path = Some("C:\\guide.html".to_string());

        let migrated = ProjectV3::from(project);
        assert!(migrated.next_step.is_none());
        let pending = migrated
            .legacy_next_step_settings
            .expect("pending execution settings");
        assert_eq!(pending.button_ids, vec!["music-web"]);
        assert_eq!(pending.short_timer_minutes, Some(8));
        assert_eq!(pending.instruction_path.as_deref(), Some("C:\\guide.html"));
    }

    #[test]
    fn v2_empty_next_step_without_execution_fields_creates_no_phantom_state() {
        let mut project = sample_legacy_project();
        project.next_step = "   ".to_string();
        project.button_ids.clear();

        let migrated = ProjectV3::from(project);
        assert!(migrated.next_step.is_none());
        assert!(migrated.legacy_next_step_settings.is_none());
    }
}
