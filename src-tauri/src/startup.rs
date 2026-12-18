use std::path::Path;
use std::str::FromStr;
use std::sync::mpsc;
use std::time::Instant;

use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
#[cfg(desktop)]
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use crate::commands::config::{config_path, load_config_for_query, load_startup_settings};
use crate::state::{AppState, RegisteredShortcutAction};

#[tauri::command]
pub fn reapply_dashboard_settings(app: AppHandle) -> Result<(), String> {
    app.state::<AppState>()
        .shortcuts_suspended
        .store(false, std::sync::atomic::Ordering::Release);
    apply_dashboard_settings(&app)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutRegistrationStatus {
    main: bool,
    launcher: bool,
    mini: bool,
    instruction: bool,
}

#[tauri::command]
pub fn shortcut_registration_status(app: AppHandle) -> Result<ShortcutRegistrationStatus, String> {
    let settings = load_config_for_query()?.config.settings;
    let state = app.state::<AppState>();
    let registered = state
        .registered_shortcuts
        .lock()
        .map_err(|_| "failed to lock shortcut state".to_string())?;
    let is_active = |action, configured: Option<&str>| {
        configured
            .and_then(|hotkey| Shortcut::from_str(hotkey.trim()).ok())
            .is_some_and(|shortcut| {
                registered.contains(&(shortcut, action))
                    && app.global_shortcut().is_registered(shortcut)
            })
    };
    Ok(ShortcutRegistrationStatus {
        main: is_active(
            RegisteredShortcutAction::Main,
            settings.focus_hotkey.as_deref(),
        ),
        launcher: is_active(
            RegisteredShortcutAction::Launcher,
            settings.launcher_hotkey.as_deref(),
        ),
        mini: is_active(
            RegisteredShortcutAction::Mini,
            settings.mini_hotkey.as_deref(),
        ),
        instruction: is_active(
            RegisteredShortcutAction::Instruction,
            settings.instruction_hotkey.as_deref(),
        ),
    })
}

#[tauri::command]
pub fn suspend_dashboard_shortcuts(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let mut registered = state
        .registered_shortcuts
        .lock()
        .map_err(|_| "failed to lock shortcut state".to_string())?;
    app.global_shortcut()
        .unregister_all()
        .map_err(|error| format!("failed to suspend shortcuts: {error}"))?;
    registered.clear();
    state
        .shortcuts_suspended
        .store(true, std::sync::atomic::Ordering::Release);
    Ok(())
}

#[tauri::command]
pub fn resume_dashboard_shortcuts(app: AppHandle) -> Result<(), String> {
    app.state::<AppState>()
        .shortcuts_suspended
        .store(false, std::sync::atomic::Ordering::Release);
    apply_dashboard_settings_with_shortcut_policy(&app, false)
}

#[tauri::command]
pub fn focus_dashboard_window(app: AppHandle) -> Result<(), String> {
    focus_main_window(&app);
    Ok(())
}

pub fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn apply_dashboard_settings(app: &AppHandle) -> Result<(), String> {
    apply_dashboard_settings_with_shortcut_policy(app, true)
}

pub fn apply_dashboard_settings_at_startup(app: &AppHandle) -> Result<(), String> {
    apply_dashboard_settings_with_shortcut_policy(app, false)
}

fn apply_dashboard_settings_with_shortcut_policy(
    app: &AppHandle,
    shortcut_errors_are_fatal: bool,
) -> Result<(), String> {
    let settings = load_startup_settings()?;
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(settings.always_on_top)
            .map_err(|error| error.to_string())?;
    }

    sync_autostart(app, settings.auto_start);
    let shortcut_result = register_shortcuts(
        app,
        settings.focus_hotkey.as_deref(),
        settings.launcher_hotkey.as_deref(),
        settings.mini_hotkey.as_deref(),
        settings.instruction_hotkey.as_deref(),
        !shortcut_errors_are_fatal,
    );
    if let Err(error) = shortcut_result {
        if shortcut_errors_are_fatal {
            return Err(error);
        }
        eprintln!("shortcut registration skipped during startup: {error}");
    }
    Ok(())
}

pub fn start_config_watcher(app: AppHandle) -> Result<(), String> {
    let path = config_path()?;
    let parent = path
        .parent()
        .ok_or_else(|| "config path has no parent directory".to_string())?
        .to_path_buf();
    std::fs::create_dir_all(&parent).map_err(|error| error.to_string())?;

    let (tx, rx) = mpsc::channel();
    let mut watcher = RecommendedWatcher::new(
        move |result| {
            let _ = tx.send(result);
        },
        Config::default(),
    )
    .map_err(|error| error.to_string())?;

    watcher
        .watch(&parent, RecursiveMode::NonRecursive)
        .map_err(|error| error.to_string())?;

    *app.state::<AppState>()
        .config_watcher
        .lock()
        .map_err(|_| "failed to lock config watcher state".to_string())? = Some(watcher);
    std::thread::spawn(move || {
        while let Ok(event) = rx.recv() {
            let Ok(event) = event else {
                continue;
            };
            let relevant = event
                .paths
                .iter()
                .any(|event_path| is_config_file_event(event_path, &path));
            let changed = matches!(
                event.kind,
                EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
            );
            if !relevant || !changed {
                continue;
            }
            // v1.8.0 E2 (敵対的レビュー M-3): one save is several events (write, rename); wait a
            // moment and take the rest, so the settings are applied once.
            std::thread::sleep(CONFIG_RELOAD_SETTLE);
            while rx.try_recv().is_ok() {}

            if app.state::<AppState>().software_reset_in_progress() {
                continue;
            }

            let suppressed = app
                .state::<AppState>()
                .suppress_reload_until
                .lock()
                .ok()
                .and_then(|until| *until)
                .is_some_and(|until| until > Instant::now());

            if suppressed {
                continue;
            }

            let main_thread_app = app.clone();
            if let Err(error) = app.run_on_main_thread(move || {
                let _ = apply_dashboard_settings(&main_thread_app);
                let _ = main_thread_app.emit("config-changed", ());
            }) {
                eprintln!("failed to dispatch config reload: {error}");
            }
        }
    });

    Ok(())
}

const CONFIG_RELOAD_SETTLE: std::time::Duration = std::time::Duration::from_millis(150);

/// v1.8.0 E2 (敵対的レビュー M-3): Windows file names do not care about letter case, and the
/// watcher may report the path in another case or form (`Config.json`, `\\?\C:\…`). Only the
/// config's own folder is watched (not the folders below it), so its file name is enough.
fn is_config_file_event(event_path: &Path, config_path: &Path) -> bool {
    match (event_path.file_name(), config_path.file_name()) {
        (Some(left), Some(right)) => left
            .to_string_lossy()
            .eq_ignore_ascii_case(&right.to_string_lossy()),
        _ => false,
    }
}

pub fn shortcut_action(app: &AppHandle, shortcut: &Shortcut) -> Option<RegisteredShortcutAction> {
    app.state::<AppState>()
        .registered_shortcuts
        .lock()
        .ok()
        .and_then(|shortcuts| {
            shortcuts
                .iter()
                .find(|(registered, _)| registered == shortcut)
                .map(|(_, action)| *action)
        })
}

/// 登録しようとするショートカットを決める。書き方の誤り・重なりがあった時、`best_effort` なら
/// その 1 つを飛ばして残りを返し、そうでなければ `Err`(設定を保存する時は全部そろうか前のまま)。
fn plan_shortcuts(
    requested: &[(RegisteredShortcutAction, Option<&str>)],
    best_effort: bool,
) -> Result<Vec<(Shortcut, RegisteredShortcutAction)>, String> {
    let mut parsed: Vec<(Shortcut, RegisteredShortcutAction)> = Vec::new();
    for (action, hotkey) in requested {
        let Some(hotkey) = hotkey.map(str::trim).filter(|value| !value.is_empty()) else {
            continue;
        };
        let shortcut = match Shortcut::from_str(hotkey) {
            Ok(shortcut) => shortcut,
            Err(error) => {
                let message = format!("invalid shortcut `{hotkey}`: {error}");
                if best_effort {
                    eprintln!("{message}; skipped");
                    continue;
                }
                return Err(message);
            }
        };
        if parsed.iter().any(|(current, _)| current == &shortcut) {
            let message = format!("duplicate shortcut: `{hotkey}`");
            if best_effort {
                eprintln!("{message}; skipped");
                continue;
            }
            return Err(message);
        }
        parsed.push((shortcut, *action));
    }
    Ok(parsed)
}

fn register_shortcuts(
    app: &AppHandle,
    main_hotkey: Option<&str>,
    launcher_hotkey: Option<&str>,
    mini_hotkey: Option<&str>,
    instruction_hotkey: Option<&str>,
    best_effort: bool,
) -> Result<(), String> {
    if !should_register_shortcuts(crate::app_paths::is_test_profile()) {
        return Ok(());
    }
    let state = app.state::<AppState>();
    let mut registered = state
        .registered_shortcuts
        .lock()
        .map_err(|_| "failed to lock shortcut state".to_string())?;

    // A config watcher event can arrive while the shortcut recorder owns the keyboard.
    if state
        .shortcuts_suspended
        .load(std::sync::atomic::Ordering::Acquire)
    {
        return Ok(());
    }
    let requested = [
        (RegisteredShortcutAction::Main, main_hotkey),
        (RegisteredShortcutAction::Launcher, launcher_hotkey),
        (RegisteredShortcutAction::Mini, mini_hotkey),
        (RegisteredShortcutAction::Instruction, instruction_hotkey),
    ];
    let parsed = plan_shortcuts(&requested, best_effort)?;

    if parsed == *registered
        && parsed
            .iter()
            .all(|(shortcut, _)| app.global_shortcut().is_registered(*shortcut))
    {
        return Ok(());
    }

    let previous = registered.clone();
    app.global_shortcut()
        .unregister_all()
        .map_err(|error| format!("failed to clear registered shortcuts: {error}"))?;

    let mut next = Vec::new();
    for (shortcut, action) in parsed {
        if let Err(error) = app.global_shortcut().register(shortcut) {
            if best_effort {
                // 起動の時は、ぶつかった 1 つだけを飛ばして、残りは登録する。
                eprintln!("failed to register shortcut: {error}; skipped");
                continue;
            }
            for (registered_shortcut, _) in &next {
                let _ = app.global_shortcut().unregister(*registered_shortcut);
            }
            let mut restored = Vec::new();
            let mut rollback_errors = Vec::new();
            for (previous_shortcut, previous_action) in &previous {
                match app.global_shortcut().register(*previous_shortcut) {
                    Ok(()) => restored.push((*previous_shortcut, *previous_action)),
                    Err(rollback_error) => rollback_errors.push(rollback_error.to_string()),
                }
            }
            *registered = restored;
            let rollback_detail = if rollback_errors.is_empty() {
                String::new()
            } else {
                format!(
                    "; failed to restore prior shortcuts: {}",
                    rollback_errors.join(", ")
                )
            };
            return Err(format!(
                "failed to register shortcut: {error}{rollback_detail}"
            ));
        }
        next.push((shortcut, action));
    }
    *registered = next;

    Ok(())
}

/// 自動起動の登録を触ってよいか。テスト用の起動では、普段のアプリの登録を書き換えないよう、
/// 一切触らない（設定の値はテスト用の config.json に保存するだけ）。
pub(crate) fn should_sync_autostart(test_profile: bool) -> bool {
    !test_profile
}

/// グローバルショートカットを OS に登録してよいか。テスト用の起動では、普段のアプリの
/// ショートカットを奪わないよう登録しない（設定の値は保存できる）。
fn should_register_shortcuts(test_profile: bool) -> bool {
    !test_profile
}

/// v1.8.0 E2 (H-13): the screen turns autostart on and off through this command, not through the
/// autostart plugin itself: the test start never touches the real entry (the plugin's commands
/// are no longer allowed to the screen), and the entry is written with the exe in quotes.
#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    if crate::app_paths::is_test_profile() {
        return Err("テスト用の起動では自動起動を変えません".to_string());
    }
    #[cfg(desktop)]
    {
        let manager = app.autolaunch();
        if enabled {
            manager.enable().map_err(|error| error.to_string())?;
            crate::autostart_path::quote_registered_command(&app.package_info().name)?;
        } else if manager.is_enabled().unwrap_or(false) {
            manager.disable().map_err(|error| error.to_string())?;
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, enabled);
    }
    Ok(())
}

fn sync_autostart(app: &AppHandle, enabled: bool) {
    if !should_sync_autostart(crate::app_paths::is_test_profile()) {
        return;
    }
    #[cfg(desktop)]
    {
        let manager = app.autolaunch();
        let current = manager.is_enabled().unwrap_or(false);
        if enabled && !current {
            if let Err(error) = manager.enable() {
                eprintln!("failed to enable autoStart: {error}");
            }
        } else if enabled && current {
            // V165 PR 4a: the standalone exe lost its version in its name. Move the entry to this
            // exe when it points to a missing exe, or to another exe in this exe's folder.
            let registered = crate::autostart_path::registered_command(&app.package_info().name)
                .as_deref()
                .and_then(crate::autostart_path::registered_exe_from_command);
            if let (Some(registered), Ok(exe)) = (registered, std::env::current_exe()) {
                if crate::autostart_path::should_reregister(&registered, &exe, registered.exists())
                {
                    if let Err(error) = manager.enable() {
                        eprintln!("failed to move autoStart to this exe: {error}");
                    }
                }
            }
        } else if !enabled && current {
            if let Err(error) = manager.disable() {
                eprintln!("failed to disable autoStart: {error}");
            }
        }
        if enabled {
            if let Err(error) =
                crate::autostart_path::quote_registered_command(&app.package_info().name)
            {
                eprintln!("{error}");
            }
        }
    }

    #[cfg(not(desktop))]
    {
        let _ = (app, enabled);
    }
}

#[cfg(test)]
mod test_profile_tests {
    use super::{
        is_config_file_event, plan_shortcuts, should_register_shortcuts, should_sync_autostart,
    };
    use crate::state::RegisteredShortcutAction;
    use std::path::Path;

    /// 起動の時(best_effort)は、誤りの 1 つだけが飛ばされて残りが残る。保存の時は Err。
    #[test]
    fn the_config_file_is_found_whatever_the_letter_case() {
        // v1.8.0 E2 (敵対的レビュー M-3).
        let config = Path::new("data").join("config.json");
        assert!(is_config_file_event(
            &Path::new("DATA").join("Config.JSON"),
            &config
        ));
        assert!(!is_config_file_event(
            &Path::new("data").join("config.json.tmp"),
            &config
        ));
        assert!(!is_config_file_event(
            &Path::new("data").join("notes.json"),
            &config
        ));
    }

    #[test]
    fn startup_skips_a_bad_shortcut_but_a_save_rejects_it() {
        let requested = [
            (RegisteredShortcutAction::Main, Some("Ctrl+Alt+K")),
            (RegisteredShortcutAction::Launcher, Some("not a shortcut")),
            (RegisteredShortcutAction::Mini, Some("Ctrl+Alt+K")),
            (RegisteredShortcutAction::Instruction, Some("Ctrl+Alt+J")),
        ];
        let kept = plan_shortcuts(&requested, true).expect("best effort");
        let actions = kept.iter().map(|(_, action)| *action).collect::<Vec<_>>();
        assert_eq!(
            actions,
            [
                RegisteredShortcutAction::Main,
                RegisteredShortcutAction::Instruction
            ]
        );
        assert!(plan_shortcuts(&requested, false).is_err());
    }

    /// テスト用の起動では、自動起動の登録とショートカットの登録をしない。
    #[test]
    fn the_test_profile_does_not_touch_autostart_or_shortcuts() {
        assert!(!should_sync_autostart(true));
        assert!(!should_register_shortcuts(true));
    }

    /// 普段の起動では、今までどおり登録する。
    #[test]
    fn the_normal_profile_keeps_autostart_and_shortcuts() {
        assert!(should_sync_autostart(false));
        assert!(should_register_shortcuts(false));
    }
}
