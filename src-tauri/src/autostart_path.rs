//! V165 PR 4a: 自動起動の登録を、今の exe に付け替えるかどうか。
//!
//! v1.6.5 から単体 exe の名前に版が付かなくなった(`Life-Launcher-windows-x64.exe`)。
//! 前の名前(`Life-Launcher-v1.6.4-windows-x64.exe`)の exe で自動起動を入れていた人が新しい exe に
//! 替えると、登録は古い exe を指したまま残る。自動起動の部品は「登録があるか」しか見ないので、
//! ここで登録された exe を読み、次の時だけ今の exe で登録し直す:
//!
//! - 登録された exe が無い(消した・動かした)
//! - 登録された exe が、今の exe と同じフォルダにある別の名前の exe(古い版を同じ場所に置いていた)
//!
//! 別のフォルダにある、まだある exe(インストールした方など)を指している時は触らない。
//! 開発用の exe や別の場所に置いた exe を動かしただけで、普段の自動起動を奪わないため。
//! テスト用の起動では、呼ぶ側(`startup.rs`)がそもそも自動起動に触らない。

use std::path::{Path, PathBuf};

/// 自動起動の部品(auto-launch)が書く値は `<exe のパス> <引数>`(パスは引用符なし)。
/// 引用符で囲まれていればその中を、無ければ最初の `.exe` までを exe のパスとして返す。
pub fn registered_exe_from_command(command: &str) -> Option<PathBuf> {
    let command = command.trim();
    if let Some(rest) = command.strip_prefix('"') {
        let end = rest.find('"')?;
        let path = rest[..end].trim();
        return (!path.is_empty()).then(|| PathBuf::from(path));
    }
    let end = exe_end(command)?;
    let path = command[..end].trim();
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Where the exe's path ends in an unquoted command: the first `.exe` that ends the command or is
/// followed by a space. v1.8.0 E2 (敵対的レビュー H-13): a `.exe` inside a folder's name
/// (`…\tools.exe.d\…`) is not taken for the end any more.
fn exe_end(command: &str) -> Option<usize> {
    let lower = command.to_ascii_lowercase();
    lower.match_indices(".exe").find_map(|(index, _)| {
        let end = index + ".exe".len();
        command[end..]
            .chars()
            .next()
            .is_none_or(char::is_whitespace)
            .then_some(end)
    })
}

/// Windows のパスとして比べる形(大文字小文字と `/` `\` の違いを無視する)。
fn normalized(path: &Path) -> String {
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

/// そのパスのフォルダ(Windows の区切りで見る。どの OS で動かしても同じ結果にするため)。
fn folder_of(path: &str) -> Option<&str> {
    path.rfind('\\').map(|index| &path[..index])
}

/// 今の exe で登録し直すか。`registered_exists` は登録された exe が今あるか。
pub fn should_reregister(registered: &Path, current: &Path, registered_exists: bool) -> bool {
    let registered = normalized(registered);
    let current = normalized(current);
    if registered == current {
        return false;
    }
    if !registered_exists {
        return true;
    }
    match (folder_of(&registered), folder_of(&current)) {
        (Some(left), Some(right)) => left == right,
        _ => false,
    }
}

/// HKCU の Run に、`app_name` の名前で書かれた自動起動の値を読む。
#[cfg(windows)]
pub fn registered_command(app_name: &str) -> Option<String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};

    let run_key = w!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run");
    let name = HSTRING::from(app_name);
    let mut size: u32 = 0;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            run_key,
            &name,
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS || size == 0 {
        return None;
    }
    let mut buffer = vec![0u16; (size as usize).div_ceil(2)];
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            run_key,
            &name,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let length = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..length]))
}

#[cfg(not(windows))]
pub fn registered_command(_app_name: &str) -> Option<String> {
    None
}

/// v1.8.0 E2 (H-13): the same command with the exe's path in quotes. The autostart part writes
/// the path without them, and Windows then reads a path with spaces (`…\Life Launcher\…`) as
/// several tries, the first of which (`…\Life.exe`) could be another program. `None` when it is
/// already quoted or has no `.exe` in it.
pub fn quoted_command(command: &str) -> Option<String> {
    let trimmed = command.trim();
    if trimmed.starts_with('"') {
        return None;
    }
    let end = exe_end(trimmed)?;
    let (exe, rest) = trimmed.split_at(end);
    Some(format!("\"{}\"{rest}", exe.trim()))
}

/// v1.8.0 E2 (H-13): puts the quotes into the Run value, when they are missing.
#[cfg(windows)]
pub fn quote_registered_command(app_name: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    let Some(command) = registered_command(app_name) else {
        return Ok(());
    };
    let Some(quoted) = quoted_command(&command) else {
        return Ok(());
    };
    let data: Vec<u16> = quoted.encode_utf16().chain(std::iter::once(0)).collect();
    let status = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run"),
            &HSTRING::from(app_name),
            REG_SZ.0,
            Some(data.as_ptr().cast()),
            (data.len() * std::mem::size_of::<u16>()) as u32,
        )
    };
    if status == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(format!("failed to quote the autostart entry: {status:?}"))
    }
}

#[cfg(not(windows))]
pub fn quote_registered_command(_app_name: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{quoted_command, registered_exe_from_command, should_reregister};

    #[test]
    fn the_exe_of_the_autostart_entry_is_put_in_quotes() {
        // v1.8.0 E2 (H-13).
        assert_eq!(
            quoted_command(r"C:\PublicDemo\Programs\Life Launcher\life-launcher.exe").as_deref(),
            Some(r#""C:\PublicDemo\Programs\Life Launcher\life-launcher.exe""#)
        );
        assert_eq!(
            quoted_command(r"C:\PublicDemo\Apps\Life Launcher\Life-Launcher.EXE --autostart")
                .as_deref(),
            Some(r#""C:\PublicDemo\Apps\Life Launcher\Life-Launcher.EXE" --autostart"#)
        );
        assert_eq!(quoted_command(r#""C:\PublicDemo\Apps\a.exe""#), None);
        assert_eq!(quoted_command("no program here"), None);
        // What is written is still read back as the same exe.
        let quoted = quoted_command(r"C:\PublicDemo\Apps\Life Launcher\a.exe -x").unwrap();
        assert_eq!(
            registered_exe_from_command(&quoted),
            Some(std::path::PathBuf::from(
                r"C:\PublicDemo\Apps\Life Launcher\a.exe"
            ))
        );
    }
    use std::path::{Path, PathBuf};

    #[test]
    fn reads_the_exe_from_what_the_autostart_part_writes() {
        assert_eq!(
            registered_exe_from_command(
                r"C:\PublicDemo\Apps\Life Launcher\Life-Launcher-v1.6.4-windows-x64.exe "
            ),
            Some(PathBuf::from(
                r"C:\PublicDemo\Apps\Life Launcher\Life-Launcher-v1.6.4-windows-x64.exe"
            ))
        );
        assert_eq!(
            registered_exe_from_command(
                r#""C:\PublicDemo\Apps\Life Launcher\life-launcher.EXE" --flag"#
            ),
            Some(PathBuf::from(
                r"C:\PublicDemo\Apps\Life Launcher\life-launcher.EXE"
            ))
        );
        assert_eq!(registered_exe_from_command(""), None);
        assert_eq!(registered_exe_from_command("no program here"), None);
        // v1.8.0 E2 (H-13): a `.exe` in a folder's name is not the end of the exe's path.
        assert_eq!(
            registered_exe_from_command(r"C:\PublicDemo\tools.exe.d\Life Launcher\app.exe --x"),
            Some(PathBuf::from(
                r"C:\PublicDemo\tools.exe.d\Life Launcher\app.exe"
            ))
        );
    }

    #[test]
    fn an_old_exe_in_the_same_folder_moves_to_the_new_name() {
        let old = Path::new(r"C:\PublicDemo\Apps\LL\Life-Launcher-v1.6.4-windows-x64.exe");
        let new = Path::new(r"C:\PublicDemo\Apps\LL\Life-Launcher-windows-x64.exe");
        assert!(should_reregister(old, new, true));
        assert!(should_reregister(old, new, false));
    }

    #[test]
    fn a_missing_exe_anywhere_moves_to_the_running_one() {
        let gone = Path::new(r"E:\Old\Life-Launcher-v1.6.3-windows-x64.exe");
        let new = Path::new(r"C:\PublicDemo\Apps\LL\Life-Launcher-windows-x64.exe");
        assert!(should_reregister(gone, new, false));
    }

    #[test]
    fn an_existing_exe_in_another_folder_is_left_alone() {
        let installed = Path::new(r"C:\Program Files\Life Launcher\life-launcher.exe");
        let dev = Path::new(r"E:\work\app\src-tauri\target\release\life-launcher.exe");
        assert!(!should_reregister(installed, dev, true));
    }

    #[test]
    fn the_same_exe_is_not_written_again() {
        let path = Path::new(r"C:\PublicDemo\Apps\LL\Life-Launcher-windows-x64.exe");
        let same = Path::new("c:/apps/ll/LIFE-LAUNCHER-WINDOWS-X64.EXE");
        assert!(!should_reregister(path, same, true));
    }
}
