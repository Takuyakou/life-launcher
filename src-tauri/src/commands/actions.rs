use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

use crate::launch_targets;
use crate::models::{Action, ActionResult, ShellSpecialItem};

/// v1.8.0 D6: `target_ids` is the config's `launchTargetIds` (path → identity). A path that is not
/// where it was is looked for (by its identity, else by its name) and opened where it is now; the
/// result tells the new path so the screen writes it back.
#[tauri::command]
pub fn execute_actions(
    app: AppHandle,
    actions: Vec<Action>,
    target_ids: Option<HashMap<String, String>>,
) -> Result<Vec<ActionResult>, String> {
    let ids = target_ids.unwrap_or_default();
    let mut results = Vec::with_capacity(actions.len());

    for (index, action) in actions.iter().enumerate() {
        let action_type = action_type(action).to_string();
        let (action, moved) = relocate_action(action, &ids);
        if let Some(target) = moved
            .as_ref()
            .filter(|target| confirm_before_running(&action, target))
        {
            results.push(ActionResult {
                index,
                action_type,
                ok: false,
                message: guessed_message(target),
                relocated_from: Some(target.path.clone()),
                relocated_path: target.relocated_path.clone(),
                file_id: target.file_id.clone(),
                needs_confirmation: true,
            });
            continue;
        }
        let result = execute_one(&app, &action);
        let ok = result.is_ok();
        results.push(ActionResult {
            index,
            action_type,
            ok,
            message: result.unwrap_or_else(|error| error),
            relocated_from: moved
                .as_ref()
                .filter(|_| ok)
                .map(|target| target.path.clone()),
            relocated_path: moved
                .as_ref()
                .filter(|_| ok)
                .and_then(|target| target.relocated_path.clone()),
            file_id: moved.filter(|_| ok).and_then(|target| target.file_id),
            needs_confirmation: false,
        });
    }

    Ok(results)
}

/// v2.0.1 R1 (敵対的レビュー H-03): an app or a script found only by a similar name is not run
/// until the user says it is the right one. Found by its identity (the same file, renamed or
/// moved), it runs as before. Ordinary documents and folders still open without a prompt.
fn confirm_before_running(action: &Action, target: &launch_targets::LaunchTarget) -> bool {
    target.guessed
        && match action {
            Action::OpenApp { .. } | Action::RunScript { .. } => true,
            Action::OpenFile { path } => Path::new(path)
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| {
                    matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "exe"
                            | "com"
                            | "bat"
                            | "cmd"
                            | "ps1"
                            | "vbs"
                            | "vbe"
                            | "js"
                            | "jse"
                            | "wsf"
                            | "wsh"
                            | "hta"
                            | "msi"
                            | "msp"
                            | "scr"
                            | "lnk"
                            | "url"
                            | "reg"
                            | "cpl"
                            | "pif"
                            | "msc"
                            | "jar"
                    )
                }),
            _ => false,
        }
}

fn guessed_message(target: &launch_targets::LaunchTarget) -> String {
    // The last part of the path, read the same way on every system (the tests run on Linux too).
    let name = |path: &str| {
        path.trim_end_matches(['\\', '/'])
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or(path)
            .to_string()
    };
    format!(
        "「{}」が見つかりません。名前の似た「{}」は、確かめるまで開きません",
        name(&target.path),
        name(target.relocated_path.as_deref().unwrap_or_default())
    )
}

/// v1.8.0 D6: the same action with its path where the file is now, when it moved.
fn relocate_action(
    action: &Action,
    ids: &HashMap<String, String>,
) -> (Action, Option<launch_targets::LaunchTarget>) {
    let path = match action {
        Action::OpenApp { path, .. }
        | Action::OpenFolder { path }
        | Action::OpenFile { path }
        | Action::RunScript { path, .. } => path,
        Action::OpenUrl { .. } | Action::OpenShellSpecial { .. } => return (action.clone(), None),
    };
    let expanded = expand_env_path(path);
    if check_local_path(&expanded).is_err() || Path::new(&expanded).exists() {
        return (action.clone(), None);
    }
    let target = launch_targets::locate(path, ids.get(path).map(String::as_str));
    let Some(found) = target.relocated_path.clone() else {
        return (action.clone(), None);
    };
    let moved = match action {
        Action::OpenApp { args, .. } => Action::OpenApp {
            path: found,
            args: args.clone(),
        },
        Action::OpenFolder { .. } => Action::OpenFolder { path: found },
        Action::OpenFile { .. } => Action::OpenFile { path: found },
        Action::RunScript { args, .. } => Action::RunScript {
            path: found,
            args: args.clone(),
        },
        other => other.clone(),
    };
    (moved, Some(target))
}

fn execute_one(app: &AppHandle, action: &Action) -> Result<String, String> {
    match action {
        Action::OpenApp { path, args } => spawn_path(path, args).map(|_| "spawned app".to_string()),
        Action::OpenUrl { url } => app
            .opener()
            .open_url(
                super::drop::normalize_http_url(url)
                    .ok_or("URL は http または https で指定してください")?,
                None::<&str>,
            )
            .map(|_| "opened url".to_string())
            .map_err(|error| error.to_string()),
        Action::OpenFolder { path } => {
            let expanded = folder_to_open(path)?;
            app.opener()
                .open_path(expanded, None::<&str>)
                .map(|_| "opened folder".to_string())
                .map_err(|error| error.to_string())
        }
        Action::OpenFile { path } => {
            let expanded = expand_env_path(path);
            ensure_exists(&expanded)?;
            app.opener()
                .open_path(expanded, None::<&str>)
                .map(|_| "opened file".to_string())
                .map_err(|error| error.to_string())
        }
        Action::RunScript { path, args } => {
            spawn_script(path, args).map(|_| "spawned script".to_string())
        }
        Action::OpenShellSpecial { item } => match item {
            ShellSpecialItem::RecycleBin => {
                open_recycle_bin().map(|_| "opened recycle bin".to_string())
            }
        },
    }
}

/// v1.8.0 E1 (C-2): "open a folder" opens a folder; a program that lives there is not started.
fn folder_to_open(path: &str) -> Result<String, String> {
    let expanded = expand_env_path(path);
    ensure_exists(&expanded)?;
    if !Path::new(&expanded).is_dir() {
        return Err(format!("path is not a folder: {expanded}"));
    }
    Ok(expanded)
}
fn spawn_path(path: &str, args: &[String]) -> Result<(), String> {
    let expanded = expand_env_path(path);
    ensure_exists(&expanded)?;
    Command::new(expanded)
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn spawn_script(path: &str, args: &[String]) -> Result<(), String> {
    let expanded = expand_env_path(path);
    ensure_exists(&expanded)?;
    let extension = Path::new(&expanded)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    // v1.8.0 E1 (C-1):
    // - A batch file is started as itself: Rust runs it through cmd.exe with its own quoting, which
    //   keeps `&`, `^`, `%` and the like in its path and arguments from being read as commands
    //   (passing the path to `cmd.exe /C` did not quote a path without spaces).
    // - PowerShell is the one in the Windows folder, not whatever `powershell.exe` is found first.
    // - `-ExecutionPolicy Bypass` stays: the user registered this script to run it, and the
    //   default policy would refuse every script.
    let mut command = match extension.as_str() {
        "ps1" => {
            let mut command = Command::new(crate::system_exe::powershell());
            command
                .arg("-NoProfile")
                .arg("-ExecutionPolicy")
                .arg("Bypass")
                .arg("-File")
                .arg(&expanded);
            command
        }
        _ => Command::new(&expanded),
    };

    command
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

pub(crate) fn check_local_path(path: &str) -> Result<(), String> {
    let normalized = path.trim_start().replace('/', "\\");
    // Windows also uses a verbatim prefix for long local drive paths.
    if let Some(drive) = normalized.strip_prefix(r"\\?\") {
        if matches!(drive.as_bytes(), [letter, b':', b'\\', ..] if letter.is_ascii_alphabetic()) {
            return Ok(());
        }
    }
    if normalized.starts_with(r"\\") {
        return Err("ローカルの場所を指定してください".into());
    }
    Ok(())
}

fn ensure_exists(path: &str) -> Result<(), String> {
    check_local_path(path)?;
    if Path::new(path).exists() {
        Ok(())
    } else {
        Err(format!("path does not exist: {path}"))
    }
}

pub(crate) fn expand_env_path(path: &str) -> String {
    let mut expanded = path.to_string();
    for (key, value) in std::env::vars() {
        let needle = format!("%{key}%");
        if expanded.contains(&needle) {
            expanded = expanded.replace(&needle, &value);
        }
    }
    expanded
}

fn action_type(action: &Action) -> &'static str {
    match action {
        Action::OpenApp { .. } => "open_app",
        Action::OpenUrl { .. } => "open_url",
        Action::OpenFolder { .. } => "open_folder",
        Action::OpenFile { .. } => "open_file",
        Action::RunScript { .. } => "run_script",
        Action::OpenShellSpecial { .. } => "open_shell_special",
    }
}

#[cfg(windows)]
fn open_recycle_bin() -> Result<(), String> {
    use windows::Win32::UI::Shell::{
        FOLDERID_RecycleBinFolder, ILFree, SHGetKnownFolderIDList, ShellExecuteExW,
        SEE_MASK_IDLIST, SHELLEXECUTEINFOW,
    };

    unsafe {
        let pidl = SHGetKnownFolderIDList(&FOLDERID_RecycleBinFolder, 0, None)
            .map_err(|error| error.to_string())?;
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_IDLIST,
            lpIDList: pidl.cast(),
            nShow: 1,
            ..Default::default()
        };
        let result = ShellExecuteExW(&mut info).map_err(|error| error.to_string());
        ILFree(Some(pidl));
        result
    }
}

#[cfg(not(windows))]
fn open_recycle_bin() -> Result<(), String> {
    Err("ごみ箱はWindowsでのみ開けます".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_launch_paths_include_long_drive_paths_but_not_shares() {
        assert!(check_local_path(r"C:\Docs").is_ok());
        assert!(check_local_path(r"\\?\C:\Docs").is_ok());
        assert!(check_local_path(r"\\server\share").is_err());
        assert!(check_local_path("//server/share").is_err());
        assert!(check_local_path(r"\\?\UNC\server\share").is_err());
    }

    fn target(guessed: bool) -> launch_targets::LaunchTarget {
        launch_targets::LaunchTarget {
            path: r"C:\Tools\backup.ps1".to_string(),
            file_id: None,
            relocated_path: Some(r"C:\Tools\backup-old.ps1".to_string()),
            guessed,
        }
    }

    #[test]
    fn an_app_or_a_script_found_by_its_name_waits_for_the_user() {
        // v2.0.1 R1 (敵対的レビュー H-03).
        let script = Action::RunScript {
            path: r"C:\Tools\backup-old.ps1".to_string(),
            args: Vec::new(),
        };
        let app = Action::OpenApp {
            path: r"C:\Tools\backup-old.exe".to_string(),
            args: Vec::new(),
        };
        let file = Action::OpenFile {
            path: r"C:\Tools\backup-old.ps1".to_string(),
        };
        let folder = Action::OpenFolder {
            path: r"C:\Tools".to_string(),
        };
        assert!(confirm_before_running(&script, &target(true)));
        assert!(confirm_before_running(&app, &target(true)));
        // Found by its identity (the same file, renamed or moved): it runs as before.
        assert!(!confirm_before_running(&script, &target(false)));
        assert!(confirm_before_running(&file, &target(true)));
        assert!(!confirm_before_running(&file, &target(false)));
        assert!(!confirm_before_running(
            &Action::OpenFile {
                path: "notes.txt".into()
            },
            &target(true)
        ));
        for extension in ["pif", "MSC", "jar"] {
            let file = Action::OpenFile {
                path: format!("example.{extension}"),
            };
            assert!(confirm_before_running(&file, &target(true)));
            assert!(!confirm_before_running(&file, &target(false)));
        }
        assert!(!confirm_before_running(&folder, &target(true)));
        assert_eq!(
            guessed_message(&target(true)),
            "「backup.ps1」が見つかりません。名前の似た「backup-old.ps1」は、確かめるまで開きません"
        );
    }
}
