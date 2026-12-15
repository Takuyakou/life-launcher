#[cfg(windows)]
use std::ffi::OsStr;
use std::fs;
#[cfg(windows)]
use std::io::Read;
#[cfg(windows)]
use std::net::{SocketAddr, ToSocketAddrs};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;
#[cfg(windows)]
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use regex::Regex;
#[cfg(windows)]
use reqwest::blocking::{Client, Response};
#[cfg(windows)]
use reqwest::header::{CONTENT_LENGTH, CONTENT_TYPE, LOCATION, USER_AGENT};
#[cfg(windows)]
use reqwest::{redirect::Policy, Url};

use tauri::{AppHandle, Manager, State};

use crate::commands::config::config_dir_path;
use crate::models::{Action, LauncherButton, ShellSpecialItem};
use crate::state::AppState;

mod web;
mod windows;

use web::*;
use windows::*;

#[tauri::command]
pub async fn ensure_button_icon_cache(
    app: AppHandle,
    button: LauncherButton,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let _reset_guard = state.begin_app_write()?;
        ensure_button_icon_cache_blocking(&button)
    })
    .await
    .map_err(|error| format!("failed to join icon task: {error}"))?
}

#[tauri::command]
pub fn delete_button_icon_cache(
    state: State<'_, AppState>,
    button_id: String,
) -> Result<(), String> {
    let _reset_guard = state.begin_app_write()?;
    let path = icon_cache_path(&button_id)?;
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|error| format!("failed to remove {}: {error}", path.display()))?;
    }
    Ok(())
}

fn ensure_button_icon_cache_blocking(button: &LauncherButton) -> Result<Option<String>, String> {
    let cache_path = icon_cache_path(&button.id)?;
    if cache_path.exists() {
        return Ok(Some(cache_path.to_string_lossy().to_string()));
    }

    let icons_dir = cache_path
        .parent()
        .ok_or_else(|| "failed to resolve icons directory".to_string())?;
    fs::create_dir_all(icons_dir)
        .map_err(|error| format!("failed to create {}: {error}", icons_dir.display()))?;

    let mut created = false;
    if button.actions.iter().any(|action| {
        matches!(
            action,
            Action::OpenShellSpecial {
                item: ShellSpecialItem::RecycleBin
            }
        )
    }) {
        #[cfg(windows)]
        {
            if extract_recycle_bin_icon(&cache_path).is_err() {
                return Ok(None);
            }
            created = true;
        }
        #[cfg(not(windows))]
        {
            return Ok(None);
        }
    }

    if let Some(source_path) = icon_source_path(button) {
        let source = PathBuf::from(&source_path);
        if source.exists() {
            extract_shell_icon(&source, &cache_path)?;
            created = true;
        }
    }

    if !created && !cache_path.exists() {
        let Some(url) = favicon_source_url(button) else {
            return Ok(None);
        };
        fetch_favicon(&url, &cache_path)?;
    }

    if cache_path.exists() {
        Ok(Some(cache_path.to_string_lossy().to_string()))
    } else {
        Ok(None)
    }
}

fn icon_source_path(button: &LauncherButton) -> Option<String> {
    if let Some(icon_source) = button.icon_source.as_deref() {
        let clean = icon_source.trim();
        if !clean.is_empty() && is_safe_local_icon_source(clean) {
            return Some(clean.to_string());
        }
    }

    button.actions.iter().find_map(|action| match action {
        Action::OpenApp { path, .. }
        | Action::OpenFolder { path }
        | Action::OpenFile { path }
        | Action::RunScript { path, .. } => {
            Some(path.trim().to_string()).filter(|path| is_safe_local_icon_source(path))
        }
        Action::OpenUrl { .. } | Action::OpenShellSpecial { .. } => None,
    })
}

fn is_safe_local_icon_source(path: &str) -> bool {
    let expanded = super::actions::expand_env_path(path);
    let bytes = expanded.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'/' | b'\\')
}

fn favicon_source_url(button: &LauncherButton) -> Option<String> {
    button.actions.iter().find_map(|action| match action {
        Action::OpenUrl { url } => {
            let clean_url = url.trim();
            if clean_url.starts_with("http://") || clean_url.starts_with("https://") {
                Some(clean_url.to_string())
            } else {
                None
            }
        }
        _ => None,
    })
}

fn icon_cache_path(button_id: &str) -> Result<PathBuf, String> {
    Ok(config_dir_path()?
        .join("icons")
        .join(format!("{}.png", safe_icon_file_stem(button_id))))
}

fn safe_icon_file_stem(button_id: &str) -> String {
    let stem: String = button_id
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();

    if stem.trim_matches('_').is_empty() {
        "button".to_string()
    } else {
        stem
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_icon_file_stem_replaces_path_unsafe_chars() {
        assert_eq!(safe_icon_file_stem("abc-DEF_123"), "abc-DEF_123");
        assert_eq!(safe_icon_file_stem("HK/unsafe:name"), "HK_unsafe_name");
        assert_eq!(safe_icon_file_stem("///"), "button");
    }

    fn source_button(icon_source: Option<&str>, actions: Vec<Action>) -> LauncherButton {
        LauncherButton {
            id: "button".to_string(),
            label: "Button".to_string(),
            icon: None,
            icon_source: icon_source.map(str::to_string),
            group: None,
            show_in_sidebar: true,
            show_in_overlay: true,
            overlay_page_id: None,
            aliases: Vec::new(),
            description: None,
            actions,
        }
    }

    #[test]
    fn icon_source_path_prefers_explicit_source_then_first_local_action() {
        let cases = [
            (
                "skip URL and use folder",
                source_button(
                    None,
                    vec![
                        Action::OpenUrl {
                            url: "https://example.com".to_string(),
                        },
                        Action::OpenFolder {
                            path: "C:/Work".to_string(),
                        },
                    ],
                ),
                "C:/Work",
            ),
            (
                "explicit shortcut overrides executable",
                source_button(
                    Some("C:/Users/Me/Desktop/App.lnk"),
                    vec![Action::OpenApp {
                        path: "C:/Program Files/App/app.exe".to_string(),
                        args: Vec::new(),
                    }],
                ),
                "C:/Users/Me/Desktop/App.lnk",
            ),
            (
                "open file supplies shell icon",
                source_button(
                    None,
                    vec![Action::OpenFile {
                        path: "C:/Work/sample.mid".to_string(),
                    }],
                ),
                "C:/Work/sample.mid",
            ),
        ];
        for (label, button, expected) in cases {
            assert_eq!(
                icon_source_path(&button).as_deref(),
                Some(expected),
                "{label}"
            );
        }
    }

    #[test]
    fn favicon_source_url_uses_first_http_url() {
        let button = source_button(
            None,
            vec![
                Action::OpenUrl {
                    url: "mailto:test@example.com".to_string(),
                },
                Action::OpenUrl {
                    url: "https://example.com/page".to_string(),
                },
            ],
        );

        assert_eq!(
            favicon_source_url(&button),
            Some("https://example.com/page".to_string())
        );
    }
}
