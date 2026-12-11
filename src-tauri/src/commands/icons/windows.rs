//! Windows icons: taking the icon out of an executable, a shortcut or the recycle bin.

use super::*;

#[cfg(windows)]
pub(super) const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
pub(super) const ICON_SOURCE_ENV: &str = "LIFE_LAUNCHER_ICON_SOURCE";

#[cfg(windows)]
pub(super) const ICON_OUTPUT_ENV: &str = "LIFE_LAUNCHER_ICON_OUTPUT";

/// v1.8.0 E2 (敵対的レビュー H-14): how long an icon's PowerShell may run before it is stopped.
#[cfg(windows)]
pub(super) const ICON_HELPER_TIMEOUT: Duration = Duration::from_secs(20);

#[cfg(windows)]
pub(super) fn powershell_icon_command(script: &str, source: &OsStr, output: &Path) -> Command {
    let mut command = Command::new(crate::system_exe::powershell());
    command
        .arg("-NoProfile")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Command")
        .arg(script)
        .env(ICON_SOURCE_ENV, source)
        .env(ICON_OUTPUT_ENV, output);
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

#[cfg(windows)]
pub(super) fn extract_recycle_bin_icon(output: &Path) -> Result<(), String> {
    let script = r#"
$ErrorActionPreference = "Stop"
$outputPath = $env:LIFE_LAUNCHER_ICON_OUTPUT
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;

public static class RecycleBinIcon {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SHFILEINFO {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)]
    public string szTypeName;
  }

  [DllImport("Shell32.dll")]
  public static extern int SHGetKnownFolderIDList(ref Guid rfid, uint dwFlags, IntPtr hToken, out IntPtr ppidl);

  [DllImport("Shell32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SHGetFileInfo(IntPtr pidl, uint fileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint flags);

  [DllImport("User32.dll")]
  public static extern bool DestroyIcon(IntPtr hIcon);

  [DllImport("Ole32.dll")]
  public static extern void CoTaskMemFree(IntPtr pv);
}
'@

$folderId = [Guid]::Parse("b7534046-3ecb-4c18-be4e-64cd4cb7d6ac")
$pidl = [IntPtr]::Zero
$info = New-Object RecycleBinIcon+SHFILEINFO
try {
  $hr = [RecycleBinIcon]::SHGetKnownFolderIDList([ref]$folderId, 0, [IntPtr]::Zero, [ref]$pidl)
  if ($hr -lt 0 -or $pidl -eq [IntPtr]::Zero) { throw "SHGetKnownFolderIDList failed: $hr" }

  $result = [RecycleBinIcon]::SHGetFileInfo($pidl, 0, [ref]$info, [System.Runtime.InteropServices.Marshal]::SizeOf($info), 0x108)
  if ($result -eq [IntPtr]::Zero -or $info.hIcon -eq [IntPtr]::Zero) { throw "SHGetFileInfo failed" }

  $icon = [System.Drawing.Icon]::FromHandle($info.hIcon)
  try {
    $bitmap = $icon.ToBitmap()
    try { $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $bitmap.Dispose() }
  }
  finally {
    $icon.Dispose()
    [RecycleBinIcon]::DestroyIcon($info.hIcon) | Out-Null
  }
}
finally {
  if ($pidl -ne [IntPtr]::Zero) { [RecycleBinIcon]::CoTaskMemFree($pidl) }
}
"#;

    let mut command = Command::new(crate::system_exe::powershell());
    command
        .arg("-NoProfile")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Command")
        .arg(script)
        .env(ICON_OUTPUT_ENV, output);
    command.creation_flags(CREATE_NO_WINDOW);
    let result = crate::system_exe::output_with_timeout(&mut command, super::ICON_HELPER_TIMEOUT)
        .map_err(|error| format!("failed to extract recycle bin icon: {error}"))?;
    if !result.status.success() {
        let message = String::from_utf8_lossy(&result.stderr).trim().to_string();
        return Err(if message.is_empty() {
            "failed to extract recycle bin icon".to_string()
        } else {
            message
        });
    }
    Ok(())
}

#[cfg(not(windows))]
pub(super) fn extract_recycle_bin_icon(_output: &Path) -> Result<(), String> {
    Err("recycle bin icon is only available on Windows".to_string())
}

#[cfg(windows)]
pub(super) fn extract_shell_icon(source: &Path, output: &Path) -> Result<(), String> {
    let script = r#"
$sourcePath = $env:LIFE_LAUNCHER_ICON_SOURCE
$outputPath = $env:LIFE_LAUNCHER_ICON_OUTPUT
Add-Type -AssemblyName System.Drawing

function Save-IconPng($icon, $path) {
  try {
    $bitmap = $icon.ToBitmap()
    try {
      $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $bitmap.Dispose()
    }
  } finally {
    $icon.Dispose()
  }
}

$extension = [System.IO.Path]::GetExtension($sourcePath).ToLowerInvariant()
Add-Type @"
using System;
using System.Runtime.InteropServices;

public class ShellIcon {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
  public struct SHFILEINFO {
    public IntPtr hIcon;
    public int iIcon;
    public uint dwAttributes;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szDisplayName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)]
    public string szTypeName;
  }

  [DllImport("Shell32.dll", CharSet = CharSet.Auto)]
  public static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);

  [DllImport("User32.dll")]
  public static extern bool DestroyIcon(IntPtr hIcon);
}
"@

$attributes = 0x80
if (Test-Path -LiteralPath $sourcePath -PathType Container) {
  $attributes = 0x10
}

$info = New-Object ShellIcon+SHFILEINFO
$flags = 0x100 -bor 0x400
$readEmbeddedIcon = $extension -eq ".ico" -or $extension -eq ".exe" -or $extension -eq ".dll"
if (-not $readEmbeddedIcon) {
  $flags = $flags -bor 0x10
}
$result = [ShellIcon]::SHGetFileInfo($sourcePath, $attributes, [ref]$info, [System.Runtime.InteropServices.Marshal]::SizeOf($info), $flags)
if ($result -eq [IntPtr]::Zero -or $info.hIcon -eq [IntPtr]::Zero) {
  throw "SHGetFileInfo failed"
}

$icon = [System.Drawing.Icon]::FromHandle($info.hIcon)
try {
  Save-IconPng $icon $outputPath
} finally {
  [ShellIcon]::DestroyIcon($info.hIcon) | Out-Null
}
"#;

    let output = crate::system_exe::output_with_timeout(
        &mut powershell_icon_command(script, source.as_os_str(), output),
        super::ICON_HELPER_TIMEOUT,
    )
    .map_err(|error| format!("failed to extract shell icon: {error}"))?;

    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if message.is_empty() {
            "failed to extract shell icon".to_string()
        } else {
            message
        });
    }

    Ok(())
}

#[cfg(not(windows))]
pub(super) fn extract_shell_icon(_source: &Path, _output: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn icon_source_is_passed_only_through_environment() {
        let source = OsStr::new(r"C:\Media\sample video.mp4");
        let output = Path::new(r"C:\Cache\button.png");
        let command = powershell_icon_command("Write-Output 'icon'", source, output);
        let args: Vec<_> = command.get_args().collect();

        assert!(!args.contains(&source));
        assert!(!args.contains(&output.as_os_str()));
        assert!(command
            .get_envs()
            .any(|(key, value)| key == ICON_SOURCE_ENV && value == Some(source)));
        assert!(command
            .get_envs()
            .any(|(key, value)| { key == ICON_OUTPUT_ENV && value == Some(output.as_os_str()) }));
    }

    #[cfg(windows)]
    #[test]
    fn extracts_executable_icon_as_png() {
        let source = std::env::current_exe().expect("current exe");
        let output = std::env::temp_dir().join(format!(
            "life-launcher-icon-test-{}.png",
            std::process::id()
        ));
        let _ = fs::remove_file(&output);

        extract_shell_icon(&source, &output).expect("extract executable icon");
        assert!(fs::metadata(&output).expect("icon metadata").len() > 0);

        fs::remove_file(output).expect("remove test icon");
    }
}
