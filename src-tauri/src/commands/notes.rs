use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::commands::config::configured_day_start_hour;
use crate::datetime;
use crate::models::{
    NotesForDateInput, NotesHistoryEntry, NotesHistoryResponse, TodayNotesInput, TodayNotesResponse,
};
use crate::state::AppState;

const NOTES_FILE_NAME: &str = "notes.json";
const NOTE_ITEM_LIMIT: usize = 3;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct NotesDay {
    #[serde(default)]
    items: Vec<String>,
}

#[tauri::command]
pub fn load_today_notes(_app: AppHandle) -> Result<TodayNotesResponse, String> {
    let path = notes_path()?;
    let date = datetime::today_date(configured_day_start_hour());
    let notes = read_notes_file(&path)?;
    let items = notes
        .get(&date)
        .map(|day| sanitize_note_items(&day.items))
        .unwrap_or_default();

    Ok(TodayNotesResponse {
        date,
        items,
        path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn save_today_notes(
    _app: AppHandle,
    state: State<'_, AppState>,
    input: TodayNotesInput,
) -> Result<TodayNotesResponse, String> {
    let _reset_guard = state.begin_app_write()?;
    let path = notes_path()?;
    let date = datetime::today_date(configured_day_start_hour());
    let items = sanitize_note_items(&input.items);
    save_day(&state, &path, &date, &items)?;

    Ok(TodayNotesResponse {
        date,
        items,
        path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn load_notes_history(_app: AppHandle) -> Result<NotesHistoryResponse, String> {
    let path = notes_path()?;
    let notes = read_notes_file(&path)?;

    Ok(NotesHistoryResponse {
        entries: notes_to_history(notes),
        path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn save_notes_for_date(
    _app: AppHandle,
    state: State<'_, AppState>,
    input: NotesForDateInput,
) -> Result<NotesHistoryResponse, String> {
    let _reset_guard = state.begin_app_write()?;
    let path = notes_path()?;
    let date = input.date.trim();
    if crate::datetime::parse_date(date).is_none() {
        return Err(format!("invalid note date: {}", input.date));
    }

    let items = sanitize_note_items(&input.items);
    let notes = save_day(&state, &path, date, &items)?;

    Ok(NotesHistoryResponse {
        entries: notes_to_history(notes),
        path: path.to_string_lossy().to_string(),
    })
}

// Today's editor and history update the same file. Lock the entire read/modify/write.
fn save_day(
    state: &AppState,
    path: &Path,
    date: &str,
    items: &[String],
) -> Result<BTreeMap<String, NotesDay>, String> {
    let _notes_guard = state
        .notes_write_lock
        .lock()
        .map_err(|_| "failed to lock note writes".to_string())?;
    let mut notes = read_notes_file(path)?;
    if items.is_empty() {
        notes.remove(date);
    } else {
        notes.insert(
            date.to_string(),
            NotesDay {
                items: items.to_vec(),
            },
        );
    }
    write_notes_file(path, &notes)?;
    Ok(notes)
}

fn notes_path() -> Result<PathBuf, String> {
    // 保存先は起動の最初に1回だけ決める（app_paths）。ここで %APPDATA% を直接読まない。
    Ok(crate::app_paths::data_dir()?.join(NOTES_FILE_NAME))
}

fn read_notes_file(path: &Path) -> Result<BTreeMap<String, NotesDay>, String> {
    if !path.exists() {
        return Ok(BTreeMap::new());
    }

    let raw = fs::read_to_string(path)
        .map_err(|error| format!("failed to read {}: {error}", path.display()))?;
    if raw.trim().is_empty() {
        return Ok(BTreeMap::new());
    }

    serde_json::from_str(&raw).map_err(|error| format!("notes.json is not valid JSON: {error}"))
}

fn write_notes_file(path: &Path, notes: &BTreeMap<String, NotesDay>) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("failed to create {}: {error}", parent.display()))?;
    }

    // v1.8.0 E1 (H-10): the config's way of writing (a new file, flushed, put in place in one
    // step); a failed rename no longer removes the old notes first.
    let json = serde_json::to_string_pretty(notes)
        .map_err(|error| format!("failed to serialize notes: {error}"))?;
    crate::commands::config::atomic_write_bytes(path, json.as_bytes())
}

fn sanitize_note_items(items: &[String]) -> Vec<String> {
    items
        .iter()
        .map(|item| item.trim())
        .filter(|item| !item.is_empty())
        .take(NOTE_ITEM_LIMIT)
        .map(ToString::to_string)
        .collect()
}

fn notes_to_history(notes: BTreeMap<String, NotesDay>) -> Vec<NotesHistoryEntry> {
    notes
        .into_iter()
        .rev()
        .filter_map(|(date, day)| {
            let items = sanitize_note_items(&day.items);
            if items.is_empty() {
                None
            } else {
                Some(NotesHistoryEntry { date, items })
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_edits_to_different_days_are_preserved() {
        let state = AppState::default();
        let path = std::env::temp_dir().join(format!(
            "life-launcher-notes-{}-{}.json",
            std::process::id(),
            datetime::timestamp_nanos(datetime::now_local())
        ));
        let dates = ["2026-01-01", "2026-01-02", "2026-01-03"];
        let ready = std::sync::Barrier::new(dates.len());
        std::thread::scope(|scope| {
            for date in dates {
                let (state, path, ready) = (&state, &path, &ready);
                scope.spawn(move || {
                    ready.wait();
                    save_day(state, path, date, &[date.into()]).unwrap();
                });
            }
        });
        let notes = read_notes_file(&path).unwrap();
        let _ = fs::remove_file(path);
        for date in dates {
            assert_eq!(notes[date].items, [date]);
        }
    }

    #[test]
    fn sanitizes_note_items() {
        let cases = [
            (vec!["", "  "], Vec::<&str>::new()),
            (vec![" 1つできた "], vec!["1つできた"]),
            (vec!["1", "2", "3", "4"], vec!["1", "2", "3"]),
        ];

        for (input, expected) in cases {
            let input = input.into_iter().map(str::to_string).collect::<Vec<_>>();
            let expected = expected.into_iter().map(str::to_string).collect::<Vec<_>>();
            assert_eq!(sanitize_note_items(&input), expected);
        }
    }
}
