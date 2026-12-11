//! V165 PR 3.11: 辞書だけをタスクバーに置く。
//!
//! - `--dictionary` を付けて起動すると、メインの窓は出さずに辞書だけを開く。もう動いている時は、
//!   2 つ目の起動から知らせを受けて、動いている方が辞書を開く。
//! - 設定から、スタートメニューに「Life Launcher 辞書」のショートカットを作る。そのショートカット
//!   (`--dictionary` 付き・辞書のアイコン・本体とは別の AppUserModelID)をタスクバーにピン留めすると、
//!   本体のボタンとは別の、辞書だけを開くボタンになる。Windows はアプリから直接ピン留めできないので、
//!   ピン留めは利用者がスタートメニューから行う。
//! - V165 PR 4a.6: 本体は起動したらすぐ自分の AppUserModelID をはっきり決める。決めないと Windows は
//!   同じ exe を指すショートカット(辞書のショートカット)を見つけて、本体の窓まで辞書のボタン
//!   (辞書の名前とアイコン)として出してしまう。
//! - V165 PR 4a.7: 辞書は出ている間、自分のタスクバーのボタン(辞書のアイコン・辞書の
//!   AppUserModelID)を持つ。ピン留めした辞書のボタンと同じ物として光る。本体から開いた時も
//!   持つ(本体の子の窓のままなので、本体より手前に出て、本体を最小化すると一緒に隠れる)。
//!   辞書を隠したらボタンも消す。
//! - V165 PR 4a.9: ショートカットキーで辞書を出す時は、マウスカーソルの位置に出す。ただし今使っている
//!   窓(前面の窓)が別のモニターにある時は、そのモニターの真ん中に出す(キーを押した時、手は
//!   キーボードにあり、マウスは置きっぱなしのことが多いため)。
//! - V165 PR 4a.8: 4a.7 ではボタンが出なかった。tao は窓を出す時に拡張スタイルを書き直し、
//!   出す前に足した WS_EX_APPWINDOW を消していた。名乗りは出す前に付け、ボタンは出した後に出す。
//! - v1.8.0 G1: 手順書ビューアーも自分のボタン(手順書のアイコン・手順書の AppUserModelID)を
//!   持つ。ビューアーは本体の子の窓ではない(もともとボタンを持つ)ので、作った直後(まだ隠れて
//!   いる間)に名乗りを 1 回付けるだけ。ボタンを右クリックしてピン留めすると、`--instructions`
//!   付きで起動する手順書だけのボタンになる。

use std::sync::Mutex;

use serde::Serialize;

/// 辞書だけを開く起動の印。
pub const DICTIONARY_ARG: &str = "--dictionary";
/// 本体の AppUserModelID(tauri.conf.json の identifier と同じ)。
pub const MAIN_APP_USER_MODEL_ID: &str = "com.takuyakou.lifelauncher";
/// テスト用の起動の AppUserModelID。普段のアプリのボタンとまとめない。
pub const TEST_APP_USER_MODEL_ID: &str = "com.takuyakou.lifelauncher.test";
/// 辞書だけを開くショートカットの AppUserModelID。本体と別のボタンにする。
pub const DICTIONARY_APP_USER_MODEL_ID: &str = "com.takuyakou.lifelauncher.dictionary";
/// 辞書の窓のラベル(src/dictionaryWindow.ts と同じ)。
const DICTIONARY_WINDOW_LABEL: &str = "dictionary";
/// 起動の知らせ。動いている方のメインの窓へ送る。
pub const LAUNCH_REQUEST_EVENT: &str = "launch-request";
/// 起動の知らせの中身(辞書)。
pub const DICTIONARY_LAUNCH_REQUEST: &str = "dictionary";
/// v1.8.0 G1: 手順書ビューアーだけを開く起動の印。
pub const INSTRUCTIONS_ARG: &str = "--instructions";
/// v1.8.0 G1: 手順書ビューアーの AppUserModelID。本体・辞書と別のボタンにする。
pub const INSTRUCTIONS_APP_USER_MODEL_ID: &str = "com.takuyakou.lifelauncher.instructions";
/// v1.8.0 G1: 起動の知らせの中身(手順書ビューアー)。
pub const INSTRUCTIONS_LAUNCH_REQUEST: &str = "instructions";
/// v1.8.0 G1: 手順書ビューアーの窓のラベル(src/instructionWindow.ts と同じ)。
const INSTRUCTION_WINDOW_LABEL: &str = "life-launcher-instruction";

/// v1.8.0 G1: 自分のタスクバーのボタンを持つ窓の名乗り(辞書・手順書ビューアー)。
pub struct OwnButton {
    /// ピン留めしたボタンから起動する時の印。
    pub arg: &'static str,
    pub app_user_model_id: &'static str,
    /// スタートメニューとタスクバーに出る名前。
    pub display_name: &'static str,
    /// データのフォルダに書くアイコンのファイルの名前と中身。
    pub icon_file_name: &'static str,
    pub icon_bytes: &'static [u8],
}

pub static DICTIONARY_BUTTON: OwnButton = OwnButton {
    arg: DICTIONARY_ARG,
    app_user_model_id: DICTIONARY_APP_USER_MODEL_ID,
    display_name: "Life Launcher 辞書",
    icon_file_name: "dictionary.ico",
    icon_bytes: include_bytes!("../icons/dictionary.ico"),
};

pub static INSTRUCTIONS_BUTTON: OwnButton = OwnButton {
    arg: INSTRUCTIONS_ARG,
    app_user_model_id: INSTRUCTIONS_APP_USER_MODEL_ID,
    display_name: "Life Launcher 手順書",
    icon_file_name: "instructions.ico",
    icon_bytes: include_bytes!("../icons/instructions.ico"),
};

/// 起動した時の知らせ。画面の準備ができた時に 1 回だけ渡す。
#[derive(Default)]
pub struct LaunchRequestState(pub Mutex<Option<&'static str>>);

/// 起動の引数から、辞書だけ・手順書ビューアーだけを開く知らせかどうかを決める
/// (両方ある時は辞書)。
pub fn launch_request_from_args<I, S>(args: I) -> Option<&'static str>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let args: Vec<S> = args.into_iter().collect();
    if args.iter().any(|arg| arg.as_ref() == DICTIONARY_ARG) {
        Some(DICTIONARY_LAUNCH_REQUEST)
    } else if args.iter().any(|arg| arg.as_ref() == INSTRUCTIONS_ARG) {
        Some(INSTRUCTIONS_LAUNCH_REQUEST)
    } else {
        None
    }
}

/// 本体の窓に使う AppUserModelID。
pub fn main_app_user_model_id(test_profile: bool) -> &'static str {
    if test_profile {
        TEST_APP_USER_MODEL_ID
    } else {
        MAIN_APP_USER_MODEL_ID
    }
}

/// V165 PR 4a.6: 窓を作る前に 1 回だけ呼ぶ。失敗しても起動は止めない。
pub fn use_main_app_user_model_id(test_profile: bool) {
    if let Err(error) =
        platform::set_process_app_user_model_id(main_app_user_model_id(test_profile))
    {
        eprintln!("failed to set the AppUserModelID: {error}");
    }
}

/// V165 PR 4a.7: 辞書を出す直前(隠れている間)に呼ぶ。辞書の窓に名乗り(AppUserModelID など)を
/// 付ける。付けたら true。同期のコマンドなので、窓を扱う UI のスレッドで動く。
#[tauri::command]
pub fn prepare_dictionary_taskbar_button(app: tauri::AppHandle) -> Result<bool, String> {
    use tauri::Manager;

    let Some(dictionary) = app.get_webview_window(DICTIONARY_WINDOW_LABEL) else {
        return Ok(false);
    };
    let own_button = dictionary_has_own_button(crate::app_paths::is_test_profile());
    platform::set_identity(&dictionary, &DICTIONARY_BUTTON, own_button)?;
    Ok(own_button)
}

/// V165 PR 4a.8: 辞書を出した**後**に呼ぶ。タスクバーに辞書のボタンを出す。
/// 窓を出す知らせより後に UI のスレッドで動くように、run_on_main_thread で順番に並べる。
#[tauri::command]
pub fn show_dictionary_taskbar_button(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;

    if !dictionary_has_own_button(crate::app_paths::is_test_profile()) {
        return Ok(());
    }
    let Some(dictionary) = app.get_webview_window(DICTIONARY_WINDOW_LABEL) else {
        return Ok(());
    };
    app.run_on_main_thread(move || {
        // 開いてすぐ閉じた時、遅れて動くこの「出す」が、消した後にボタンを残さないよう、
        // 辞書が見えている時だけ出す。
        if !dictionary.is_visible().unwrap_or(false) {
            return;
        }
        if let Err(error) = platform::set_dictionary_tab(&dictionary, true) {
            eprintln!("failed to show the dictionary taskbar button: {error}");
        }
    })
    .map_err(|error| error.to_string())
}

/// V165 PR 4a.7: 辞書を隠した後と、アプリを終える時に呼ぶ。辞書のボタンを消し、名乗りも外す。
#[tauri::command]
pub fn clear_dictionary_taskbar_button(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;

    let Some(dictionary) = app.get_webview_window(DICTIONARY_WINDOW_LABEL) else {
        return Ok(());
    };
    let tab = platform::set_dictionary_tab(&dictionary, false);
    let identity = platform::set_identity(&dictionary, &DICTIONARY_BUTTON, false);
    tab.and(identity)
}

/// v1.8.0 G1: 手順書ビューアーを作った直後(まだ隠れている間)に 1 回呼ぶ。窓に手順書の名乗り
/// (AppUserModelID・ピン留めした時の起動・名前・アイコン)を付け、窓のアイコンも手順書のアイコンに
/// する。付けたら true。テスト用の起動では付けない(本体のボタンのまま)。
#[tauri::command]
pub fn prepare_instruction_taskbar_button(app: tauri::AppHandle) -> Result<bool, String> {
    use tauri::Manager;

    if crate::app_paths::is_test_profile() {
        return Ok(false);
    }
    let Some(viewer) = app.get_webview_window(INSTRUCTION_WINDOW_LABEL) else {
        return Ok(false);
    };
    platform::set_identity(&viewer, &INSTRUCTIONS_BUTTON, true)?;
    Ok(true)
}

/// v1.8.0 G1: 手順書ビューアーを閉じる時と、アプリを終える時に呼ぶ。名乗りを外す
/// (Windows は、窓を閉じる前に外すよう求めている)。
pub fn clear_instruction_taskbar_button(app: &tauri::AppHandle) {
    use tauri::Manager;

    if crate::app_paths::is_test_profile() {
        return;
    }
    if let Some(viewer) = app.get_webview_window(INSTRUCTION_WINDOW_LABEL) {
        if let Err(error) = platform::set_identity(&viewer, &INSTRUCTIONS_BUTTON, false) {
            eprintln!("failed to clear the instruction viewer's taskbar identity: {error}");
        }
    }
}

/// v1.8.0 D4: ショートカットキーで辞書を出し入れする時は、Windows の窓の出し入れの動き
/// (薄くなって出る・消える)を止めて、すぐ出し、すぐ消す(instant = true)。ほかの出し方・
/// 閉じ方(本体のボタン・外を押す・×など)の前には false に戻す。出す・隠す前に呼ぶ。
#[tauri::command]
pub fn set_dictionary_window_motion(app: tauri::AppHandle, instant: bool) -> Result<(), String> {
    use tauri::Manager;

    let Some(dictionary) = app.get_webview_window(DICTIONARY_WINDOW_LABEL) else {
        return Ok(());
    };
    platform::set_window_transitions(&dictionary, !instant)
}

/// V165 PR 4a.9: ショートカットキーで辞書を出す位置(物理ピクセル。辞書の真ん中をここに合わせる)。
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
pub struct DictionaryAnchor {
    pub x: i32,
    pub y: i32,
}

/// V165 PR 4a.9: ショートカットキーで辞書を出す位置を返す。Windows 以外と、取れない時は None
/// (その時は今までどおり前の位置に出す)。同期のコマンドなので UI のスレッドで動く。
#[tauri::command]
pub fn dictionary_shortcut_anchor() -> Option<DictionaryAnchor> {
    platform::shortcut_anchor()
}

/// 決め方(Windows から切り離してテストする)。
/// - 前面の窓が無い・デスクトップやタスクバーの時、または前面の窓とカーソルが同じモニターの時は
///   カーソルの位置。
/// - 前面の窓が別のモニターにある時は、そのモニターの作業領域の真ん中。
pub fn choose_dictionary_anchor(
    cursor: DictionaryAnchor,
    cursor_monitor: isize,
    foreground: Option<(isize, DictionaryAnchor)>,
) -> DictionaryAnchor {
    match foreground {
        Some((monitor, center)) if monitor != cursor_monitor => center,
        _ => cursor,
    }
}

/// デスクトップとタスクバーの窓(前面にあっても「今使っている窓」とみなさない)。
pub fn is_shell_window_class(class_name: &str) -> bool {
    matches!(
        class_name,
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
    )
}

/// 辞書が自分のボタンを持つか。テスト用の起動では持たない(辞書のショートカットも作らない)。
pub fn dictionary_has_own_button(test_profile: bool) -> bool {
    !test_profile
}

#[tauri::command]
pub fn take_launch_request(state: tauri::State<'_, LaunchRequestState>) -> Option<String> {
    state
        .0
        .lock()
        .ok()
        .and_then(|mut request| request.take())
        .map(str::to_string)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DictionaryShortcutStatus {
    /// このアプリで作れるか(Windows で、テスト用の起動ではない)。
    pub supported: bool,
    /// スタートメニューにもうあるか。
    pub exists: bool,
}

#[tauri::command]
pub fn dictionary_shortcut_status() -> DictionaryShortcutStatus {
    if crate::app_paths::is_test_profile() {
        return DictionaryShortcutStatus {
            supported: false,
            exists: false,
        };
    }
    platform::status()
}

#[tauri::command]
pub async fn create_dictionary_shortcut() -> Result<(), String> {
    if crate::app_paths::is_test_profile() {
        return Err("テスト用の起動では作れません".to_string());
    }
    tauri::async_runtime::spawn_blocking(platform::create)
        .await
        .map_err(|error| error.to_string())?
}

/// 起動した時、ショートカットがあるのにアイコンのファイルが無い(ソフトウェアリセットの後など)なら
/// 書き直す。失敗しても起動は止めない。
pub fn repair_dictionary_shortcut_icon() {
    if crate::app_paths::is_test_profile() {
        return;
    }
    if let Err(error) = platform::repair_icon() {
        eprintln!("failed to repair the dictionary shortcut icon: {error}");
    }
}

#[cfg(windows)]
mod platform {
    use std::mem::ManuallyDrop;
    use std::path::PathBuf;
    use std::sync::Mutex;

    use windows::core::{Interface, HSTRING, PWSTR};
    use windows::Win32::Foundation::{E_OUTOFMEMORY, HWND, LPARAM, POINT, PROPERTYKEY, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, MONITORINFO,
        MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL,
    };
    use windows::Win32::Storage::EnhancedStorage::{
        PKEY_AppUserModel_ID, PKEY_AppUserModel_RelaunchCommand,
        PKEY_AppUserModel_RelaunchDisplayNameResource, PKEY_AppUserModel_RelaunchIconResource,
    };
    use windows::Win32::System::Com::StructuredStorage::{
        PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoTaskMemAlloc, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER,
    };
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreForWindow,
    };
    use windows::Win32::UI::Shell::{
        FOLDERID_Programs, IShellLinkW, SHGetKnownFolderPath,
        SetCurrentProcessExplicitAppUserModelID, ShellLink, KF_FLAG_DEFAULT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetCursorPos, GetForegroundWindow, GetSystemMetrics, GetWindowLongPtrW,
        LoadImageW, SendMessageW, SetWindowLongPtrW, GWL_EXSTYLE, ICON_BIG, ICON_SMALL, IMAGE_ICON,
        LR_LOADFROMFILE, SM_CXICON, SM_CXSMICON, SM_CYICON, SM_CYSMICON, WM_SETICON,
        WS_EX_APPWINDOW,
    };

    use super::{
        choose_dictionary_anchor, is_shell_window_class, DictionaryAnchor,
        DictionaryShortcutStatus, OwnButton, DICTIONARY_BUTTON,
    };

    const SHORTCUT_FILE_NAME: &str = "Life Launcher 辞書.lnk";
    const SHORTCUT_DESCRIPTION: &str = "Life Launcher の辞書だけを開く";

    fn shortcut_path() -> Result<PathBuf, String> {
        unsafe {
            let raw = SHGetKnownFolderPath(&FOLDERID_Programs, KF_FLAG_DEFAULT, None)
                .map_err(|error| format!("スタートメニューの場所が分かりません: {error}"))?;
            let folder = raw.to_string();
            CoTaskMemFree(Some(raw.0.cast()));
            let folder = folder.map_err(|error| error.to_string())?;
            Ok(PathBuf::from(folder).join(SHORTCUT_FILE_NAME))
        }
    }

    fn icon_path(button: &OwnButton) -> Result<PathBuf, String> {
        Ok(crate::app_paths::data_dir()?.join(button.icon_file_name))
    }

    fn write_icon(button: &OwnButton) -> Result<PathBuf, String> {
        let path = icon_path(button)?;
        let current = std::fs::read(&path).ok();
        if current.as_deref() != Some(button.icon_bytes) {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            std::fs::write(&path, button.icon_bytes).map_err(|error| {
                format!("{}のアイコンを書けません: {error}", button.display_name)
            })?;
        }
        Ok(path)
    }

    /// PKEY_AppUserModel_ID は VT_LPWSTR で渡す(BSTR は受け付けない)。
    /// 文字列は CoTaskMemAlloc で取り、PROPVARIANT の Drop(PropVariantClear)で放す。
    fn lpwstr_propvariant(value: &str) -> windows::core::Result<PROPVARIANT> {
        let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let buffer = CoTaskMemAlloc(wide.len() * std::mem::size_of::<u16>()) as *mut u16;
            if buffer.is_null() {
                return Err(E_OUTOFMEMORY.into());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), buffer, wide.len());
            Ok(PROPVARIANT {
                Anonymous: PROPVARIANT_0 {
                    Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                        vt: VT_LPWSTR,
                        wReserved1: 0,
                        wReserved2: 0,
                        wReserved3: 0,
                        Anonymous: PROPVARIANT_0_0_0 {
                            pwszVal: PWSTR(buffer),
                        },
                    }),
                },
            })
        }
    }

    pub fn set_process_app_user_model_id(id: &str) -> Result<(), String> {
        unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(id)) }
            .map_err(|error| error.to_string())
    }

    /// 窓(辞書・手順書ビューアー)の「名乗り」を付ける(on)か、外す(off)。出す前(隠れている間)に
    /// 呼ぶ。
    /// - on:ピン留めした時の起動のしかた・名前・アイコンを先に、AppUserModelID を最後に付ける。
    ///   窓のアイコンもその窓のアイコンにする。
    /// - off:AppUserModelID を先に外し、残りも外す。
    pub fn set_identity(
        window: &tauri::WebviewWindow,
        button: &'static OwnButton,
        on: bool,
    ) -> Result<(), String> {
        let hwnd = window.hwnd().map_err(|error| error.to_string())?;
        let store: IPropertyStore = unsafe { SHGetPropertyStoreForWindow(hwnd) }
            .map_err(|error| format!("{}の窓の設定を開けません: {error}", button.display_name))?;
        if on {
            let exe = std::env::current_exe().map_err(|error| error.to_string())?;
            let icon = write_icon(button)?;
            set_text(
                &store,
                &PKEY_AppUserModel_RelaunchCommand,
                &format!("\"{}\" {}", exe.display(), button.arg),
            )?;
            set_text(
                &store,
                &PKEY_AppUserModel_RelaunchDisplayNameResource,
                button.display_name,
            )?;
            set_text(
                &store,
                &PKEY_AppUserModel_RelaunchIconResource,
                &format!("{},0", icon.display()),
            )?;
            set_text(&store, &PKEY_AppUserModel_ID, button.app_user_model_id)?;
            set_window_icon(hwnd, button, &icon);
        } else {
            for key in [
                &PKEY_AppUserModel_ID,
                &PKEY_AppUserModel_RelaunchCommand,
                &PKEY_AppUserModel_RelaunchDisplayNameResource,
                &PKEY_AppUserModel_RelaunchIconResource,
            ] {
                unsafe { store.SetValue(key, &PROPVARIANT::default()) }
                    .map_err(|error| error.to_string())?;
            }
        }
        Ok(())
    }

    /// 辞書のボタンをタスクバーに出す(on)か、消す(off)。on は窓を出した**後**に呼ぶ。
    /// 辞書は本体の子の窓なので、そのままではボタンが出ない。tao は窓を出す時などに拡張スタイルを
    /// 書き直して WS_EX_APPWINDOW を消すため、出した後に WS_EX_APPWINDOW を足し、
    /// タスクバーにも直接ボタンを足す(ITaskbarList::AddTab。tao の set_skip_taskbar(false))。
    pub fn set_dictionary_tab(window: &tauri::WebviewWindow, on: bool) -> Result<(), String> {
        let hwnd = window.hwnd().map_err(|error| error.to_string())?;
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let app_window = WS_EX_APPWINDOW.0 as isize;
            let next = if on {
                style | app_window
            } else {
                style & !app_window
            };
            if next != style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
            }
        }
        // tao も「タスクバーに出すか」を覚える(エクスプローラーの再起動の時に使われる)。
        window
            .set_skip_taskbar(!on)
            .map_err(|error| error.to_string())
    }

    /// v1.8.0 D4: Windows の窓の出し入れの動きを付ける(on)か、止める(off)。
    /// DWMWA_TRANSITIONS_FORCEDISABLED は BOOL(4 バイトの整数)。1 で止める。
    pub fn set_window_transitions(window: &tauri::WebviewWindow, on: bool) -> Result<(), String> {
        let hwnd = window.hwnd().map_err(|error| error.to_string())?;
        let disabled: i32 = if on { 0 } else { 1 };
        unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_TRANSITIONS_FORCEDISABLED,
                (&disabled as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            )
        }
        .map_err(|error| error.to_string())
    }

    pub fn shortcut_anchor() -> Option<DictionaryAnchor> {
        let mut cursor = POINT::default();
        unsafe { GetCursorPos(&mut cursor) }.ok()?;
        let cursor_monitor = unsafe { MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST) };
        let foreground = foreground_monitor_center();
        Some(choose_dictionary_anchor(
            DictionaryAnchor {
                x: cursor.x,
                y: cursor.y,
            },
            cursor_monitor.0 as isize,
            foreground,
        ))
    }

    /// 前面の窓があるモニターと、その作業領域の真ん中。デスクトップ・タスクバーなら None。
    fn foreground_monitor_center() -> Option<(isize, DictionaryAnchor)> {
        let window = unsafe { GetForegroundWindow() };
        if window.is_invalid() {
            return None;
        }
        let mut class_name = [0u16; 64];
        let length = unsafe { GetClassNameW(window, &mut class_name) };
        let class_name = String::from_utf16_lossy(&class_name[..length.max(0) as usize]);
        if is_shell_window_class(&class_name) {
            return None;
        }
        let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONULL) };
        if monitor.is_invalid() {
            return None;
        }
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
            return None;
        }
        let work = info.rcWork;
        Some((
            monitor.0 as isize,
            DictionaryAnchor {
                x: work.left + (work.right - work.left) / 2,
                y: work.top + (work.bottom - work.top) / 2,
            },
        ))
    }

    fn set_text(store: &IPropertyStore, key: &PROPERTYKEY, value: &str) -> Result<(), String> {
        let value = lpwstr_propvariant(value).map_err(|error| error.to_string())?;
        unsafe { store.SetValue(key, &value) }
            .map_err(|error| format!("タスクバーのボタンを作れません: {error}"))
    }

    /// 窓のアイコン(タスクバーと Alt+Tab)をその窓のアイコンにする。読めなければ今のまま。
    /// アイコンは窓ごとに最初に 1 回だけ読み、そのまま持っておく(窓が使い続けるため。開くたびに
    /// 読まない)。
    fn set_window_icon(hwnd: HWND, button: &'static OwnButton, icon: &std::path::Path) {
        static LOADED: Mutex<Vec<(&'static str, [isize; 2])>> = Mutex::new(Vec::new());
        let Ok(mut all) = LOADED.lock() else {
            return;
        };
        let index = match all
            .iter()
            .position(|(name, _)| *name == button.icon_file_name)
        {
            Some(index) => index,
            None => {
                all.push((button.icon_file_name, [0, 0]));
                all.len() - 1
            }
        };
        let loaded = &mut all[index].1;
        let path = HSTRING::from(icon);
        for (slot, (kind, width, height)) in [
            (ICON_BIG, SM_CXICON, SM_CYICON),
            (ICON_SMALL, SM_CXSMICON, SM_CYSMICON),
        ]
        .into_iter()
        .enumerate()
        {
            if loaded[slot] == 0 {
                let handle = unsafe {
                    LoadImageW(
                        None,
                        &path,
                        IMAGE_ICON,
                        GetSystemMetrics(width),
                        GetSystemMetrics(height),
                        LR_LOADFROMFILE,
                    )
                };
                if let Ok(handle) = handle {
                    loaded[slot] = handle.0 as isize;
                }
            }
            if loaded[slot] != 0 {
                unsafe {
                    SendMessageW(
                        hwnd,
                        WM_SETICON,
                        Some(WPARAM(kind as usize)),
                        Some(LPARAM(loaded[slot])),
                    );
                }
            }
        }
    }

    pub fn status() -> DictionaryShortcutStatus {
        let exists = shortcut_path().map(|path| path.is_file()).unwrap_or(false);
        DictionaryShortcutStatus {
            supported: true,
            exists,
        }
    }

    pub fn create() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|error| error.to_string())?;
        let working_dir = exe.parent().map(|dir| dir.to_path_buf());
        let icon = write_icon(&DICTIONARY_BUTTON)?;
        let target = shortcut_path()?;
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }

        unsafe {
            let _guard = crate::win32_com::init_apartment()
                .map_err(|error| format!("ショートカットを作る準備ができません: {error}"))?;
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| format!("ショートカットを作れません: {error}"))?;
            link.SetPath(&HSTRING::from(exe.as_path()))
                .map_err(|error| error.to_string())?;
            link.SetArguments(&HSTRING::from(DICTIONARY_BUTTON.arg))
                .map_err(|error| error.to_string())?;
            if let Some(dir) = &working_dir {
                link.SetWorkingDirectory(&HSTRING::from(dir.as_path()))
                    .map_err(|error| error.to_string())?;
            }
            link.SetDescription(&HSTRING::from(SHORTCUT_DESCRIPTION))
                .map_err(|error| error.to_string())?;
            link.SetIconLocation(&HSTRING::from(icon.as_path()), 0)
                .map_err(|error| error.to_string())?;

            let store: IPropertyStore = link.cast().map_err(|error| error.to_string())?;
            let app_id = lpwstr_propvariant(DICTIONARY_BUTTON.app_user_model_id)
                .map_err(|error| error.to_string())?;
            store
                .SetValue(&PKEY_AppUserModel_ID, &app_id)
                .map_err(|error| format!("辞書のボタンの名前を付けられません: {error}"))?;
            store.Commit().map_err(|error| error.to_string())?;

            let file: IPersistFile = link.cast().map_err(|error| error.to_string())?;
            file.Save(&HSTRING::from(target.as_path()), true)
                .map_err(|error| format!("ショートカットを保存できません: {error}"))?;
        }
        Ok(())
    }

    pub fn repair_icon() -> Result<(), String> {
        if shortcut_path()?.is_file() {
            write_icon(&DICTIONARY_BUTTON)?;
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::DictionaryShortcutStatus;

    pub fn set_process_app_user_model_id(_id: &str) -> Result<(), String> {
        Ok(())
    }

    pub fn set_identity(
        _window: &tauri::WebviewWindow,
        _button: &'static super::OwnButton,
        _on: bool,
    ) -> Result<(), String> {
        Ok(())
    }

    pub fn set_dictionary_tab(_window: &tauri::WebviewWindow, _on: bool) -> Result<(), String> {
        Ok(())
    }

    pub fn set_window_transitions(_window: &tauri::WebviewWindow, _on: bool) -> Result<(), String> {
        Ok(())
    }

    pub fn shortcut_anchor() -> Option<super::DictionaryAnchor> {
        None
    }

    pub fn status() -> DictionaryShortcutStatus {
        DictionaryShortcutStatus {
            supported: false,
            exists: false,
        }
    }

    pub fn create() -> Result<(), String> {
        Err("この機能は Windows だけで使えます".to_string())
    }

    pub fn repair_icon() -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dictionary_arg_asks_for_the_dictionary() {
        assert_eq!(
            launch_request_from_args(["C:/Apps/Life-Launcher-windows-x64.exe", "--dictionary"]),
            Some(DICTIONARY_LAUNCH_REQUEST)
        );
    }

    #[test]
    fn instructions_arg_asks_for_the_instruction_viewer() {
        // v1.8.0 G1: 手順書だけのボタンからの起動。辞書の印もある時は辞書。
        assert_eq!(
            launch_request_from_args(["C:/Apps/Life-Launcher-windows-x64.exe", "--instructions"]),
            Some(INSTRUCTIONS_LAUNCH_REQUEST)
        );
        assert_eq!(
            launch_request_from_args(["app.exe", "--instructions", "--dictionary"]),
            Some(DICTIONARY_LAUNCH_REQUEST)
        );
        assert_eq!(launch_request_from_args(["--instructions-other"]), None);
    }

    #[test]
    fn each_own_button_has_its_own_name_and_icon() {
        // v1.8.0 G1: 本体・辞書・手順書は別々のボタン。アイコンは本物の .ico。
        for button in [&DICTIONARY_BUTTON, &INSTRUCTIONS_BUTTON] {
            assert_ne!(button.app_user_model_id, MAIN_APP_USER_MODEL_ID);
            assert_ne!(button.app_user_model_id, TEST_APP_USER_MODEL_ID);
            assert_eq!(&button.icon_bytes[..4], &[0, 0, 1, 0]);
            assert!(button.icon_file_name.ends_with(".ico"));
        }
        assert_ne!(
            DICTIONARY_BUTTON.app_user_model_id,
            INSTRUCTIONS_BUTTON.app_user_model_id
        );
        assert_ne!(
            DICTIONARY_BUTTON.icon_file_name,
            INSTRUCTIONS_BUTTON.icon_file_name
        );
        assert_ne!(DICTIONARY_BUTTON.arg, INSTRUCTIONS_BUTTON.arg);
    }

    #[test]
    fn plain_start_asks_for_nothing() {
        assert_eq!(
            launch_request_from_args(["C:/Apps/Life-Launcher-windows-x64.exe"]),
            None
        );
        assert_eq!(launch_request_from_args(Vec::<String>::new()), None);
        assert_eq!(launch_request_from_args(["--dictionary-other"]), None);
    }

    #[test]
    fn the_main_window_keeps_its_own_button() {
        // 本体・テスト用・辞書の 3 つは別々のボタン。本体は tauri.conf.json の identifier と同じ。
        assert_eq!(main_app_user_model_id(false), MAIN_APP_USER_MODEL_ID);
        assert_eq!(main_app_user_model_id(true), TEST_APP_USER_MODEL_ID);
        assert_ne!(MAIN_APP_USER_MODEL_ID, DICTIONARY_APP_USER_MODEL_ID);
        assert_ne!(TEST_APP_USER_MODEL_ID, DICTIONARY_APP_USER_MODEL_ID);
        assert_ne!(MAIN_APP_USER_MODEL_ID, TEST_APP_USER_MODEL_ID);
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], MAIN_APP_USER_MODEL_ID);
    }

    #[test]
    fn the_shortcut_puts_the_dictionary_where_the_work_is() {
        let cursor = DictionaryAnchor { x: 300, y: 200 };
        let center_of_other = DictionaryAnchor { x: 2880, y: 520 };
        // 前面の窓が無い(デスクトップ・タスクバーを含む)時はカーソルの位置。
        assert_eq!(choose_dictionary_anchor(cursor, 1, None), cursor);
        // 前面の窓とカーソルが同じモニターならカーソルの位置。
        assert_eq!(
            choose_dictionary_anchor(cursor, 1, Some((1, center_of_other))),
            cursor
        );
        // 前面の窓が別のモニターなら、そのモニターの真ん中。
        assert_eq!(
            choose_dictionary_anchor(cursor, 1, Some((2, center_of_other))),
            center_of_other
        );
        assert!(is_shell_window_class("Progman"));
        assert!(is_shell_window_class("WorkerW"));
        assert!(is_shell_window_class("Shell_TrayWnd"));
        assert!(is_shell_window_class("Shell_SecondaryTrayWnd"));
        assert!(!is_shell_window_class("Chrome_WidgetWin_1"));
    }

    #[test]
    fn the_dictionary_has_its_own_button_except_in_the_test_profile() {
        // 辞書は自分のボタンを持つ(本体から開いた時も)。テスト用の起動では持たない。
        assert!(dictionary_has_own_button(false));
        assert!(!dictionary_has_own_button(true));
    }

    #[test]
    fn the_request_is_taken_once() {
        let state = LaunchRequestState(Mutex::new(Some(DICTIONARY_LAUNCH_REQUEST)));
        let first = state.0.lock().unwrap().take();
        let second = state.0.lock().unwrap().take();
        assert_eq!(first, Some(DICTIONARY_LAUNCH_REQUEST));
        assert_eq!(second, None);
    }
}
