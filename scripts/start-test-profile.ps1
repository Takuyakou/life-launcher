# テスト用の起動（普段のデータから切り離した起動）を始めるスクリプト。
#
#   powershell -ExecutionPolicy Bypass -File scripts/start-test-profile.ps1 -Exe <EXE のパス> [-Profile <フォルダ>] [-CopyCurrentData]
#
# -Profile を省くと release-candidate/native-check/profiles/<日時> を使う（.gitignore 済み）。
# リポジトリがユーザーのフォルダの中にある時は、そこは使えないので <システムのドライブ>\LifeLauncher-test-profiles\<日時> を使う。
# 環境変数 LIFE_LAUNCHER_TEST_PROFILE は、起動する EXE のプロセスにだけ渡す
# （ユーザーやシステムの環境変数には書かない）。
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$Profile,
  [switch]$CopyCurrentData
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Identifier = "com.takuyakou.lifelauncher"
$DataDirName = "life-launcher"
$DataFiles = @("config.json", "notes.json", "sessions.jsonl", "config.schema.json")

function Resolve-FullPath([string]$Path) {
  $full = [System.IO.Path]::GetFullPath($Path)
  if (Test-Path -LiteralPath $full) {
    return (Resolve-Path -LiteralPath $full).Path
  }
  # まだ無いフォルダは、いちばん近い存在する親を解決してから残りを足す。
  $rest = @()
  $current = $full
  while ($current -and -not (Test-Path -LiteralPath $current)) {
    $rest = @([System.IO.Path]::GetFileName($current)) + $rest
    $parent = [System.IO.Path]::GetDirectoryName($current)
    if ($parent -eq $current) { break }
    $current = $parent
  }
  $resolved = if ($current -and (Test-Path -LiteralPath $current)) { (Resolve-Path -LiteralPath $current).Path } else { $full }
  foreach ($name in $rest) { $resolved = Join-Path $resolved $name }
  return $resolved
}

# v1.8.0 E4 (敵対的レビュー H-19): ジャンクションやシンボリックリンクを通るテスト用のフォルダは使わない
# （普段の保存先へつながっていても、名前の比べでは見分けられないため）。今あるところまでの各段を確かめる。
function Assert-NoReparsePoint([string]$Path) {
  $current = [System.IO.Path]::GetFullPath($Path)
  while ($current) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force
      if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw "テスト用のフォルダの道にジャンクションかリンクがあります: $current"
      }
    }
    $parent = [System.IO.Path]::GetDirectoryName($current)
    if (-not $parent -or $parent -eq $current) { break }
    $current = $parent
  }
}

function Test-Within([string]$Child, [string]$Parent) {
  $childPath = (Resolve-FullPath $Child).TrimEnd("\")
  $parentPath = (Resolve-FullPath $Parent).TrimEnd("\")
  if ($parentPath -eq "") { return $false }
  $childPath = $childPath.ToLowerInvariant()
  $parentPath = $parentPath.ToLowerInvariant()
  return ($childPath -eq $parentPath) -or $childPath.StartsWith($parentPath + "\")
}

if (-not (Test-Path -LiteralPath $Exe)) {
  throw "EXE が見つかりません: $Exe"
}
$Exe = (Resolve-Path -LiteralPath $Exe).Path

$roaming = [System.Environment]::GetFolderPath("ApplicationData")
$local = [System.Environment]::GetFolderPath("LocalApplicationData")
$userProfile = [System.Environment]::GetFolderPath("UserProfile")

if (-not $Profile) {
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $Profile = Join-Path $RepoRoot "release-candidate\native-check\profiles\$stamp"
  # v1.8.0 E4 (H-19): ユーザーのフォルダの中は使えない（アプリも断る）ので、その時はリポジトリの外にする。
  if ($userProfile -and (Test-Within $Profile $userProfile)) {
    $systemDrive = if ($env:SystemDrive) { $env:SystemDrive } else { "C:" }
    $Profile = Join-Path "$systemDrive\" "LifeLauncher-test-profiles\$stamp"
  }
}

# テスト用のフォルダの検証（Rust 側と同じ判定）。
$rawProfile = $Profile.Trim()
if ($rawProfile -eq "") { throw "テスト用のフォルダが空です" }
if ($rawProfile -notmatch '^[A-Za-z]:[\\/]') { throw "テスト用のフォルダはローカルドライブ上の絶対パスで指定してください" }
if (-not [System.IO.Path]::IsPathRooted($rawProfile)) { throw "テスト用のフォルダは絶対パスで指定してください: $rawProfile" }
if ($rawProfile -match '(^|[\\/])\.\.([\\/]|$)') { throw "テスト用のフォルダに .. は使えません: $rawProfile" }

Assert-NoReparsePoint $rawProfile
$profilePath = Resolve-FullPath $rawProfile
$protected = @(
  (Join-Path $roaming $DataDirName),
  (Join-Path $roaming $Identifier),
  (Join-Path $local $Identifier),
  $roaming,
  $local,
  $userProfile
)
foreach ($guard in $protected) {
  if (-not $guard) { continue }
  if (Test-Within $profilePath $guard) { throw "テスト用のフォルダが普段の保存先の中にあります: $profilePath (普段の保存先: $guard)" }
  if (Test-Within $guard $profilePath) { throw "テスト用のフォルダが普段の保存先を含んでいます: $profilePath (普段の保存先: $guard)" }
}
if ([System.IO.Path]::GetPathRoot($profilePath).TrimEnd("\") -eq $profilePath.TrimEnd("\")) {
  throw "ドライブのルートはテスト用のフォルダに使えません: $profilePath"
}

$dataDir = Join-Path $profilePath $DataDirName
Assert-NoReparsePoint $dataDir
New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
$probe = Join-Path $profilePath ([System.IO.Path]::GetRandomFileName())
try {
  $stream = [System.IO.FileStream]::new($probe, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None, 4096, [System.IO.FileOptions]::DeleteOnClose)
  $stream.Dispose()
} catch {
  throw "テスト用のフォルダに書けません: $profilePath : $($_.Exception.Message)"
}

if ($CopyCurrentData) {
  $source = Join-Path $roaming $DataDirName
  if ((Test-Path -LiteralPath (Join-Path $source 'config.json')) -and -not (Get-Command node -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'テスト用に設定をコピーするには Node.js が必要です'
  }
  foreach ($name in $DataFiles) {
    $from = Join-Path $source $name
    if (Test-Path -LiteralPath $from) {
      $destination = Join-Path $dataDir $name
      Assert-NoReparsePoint $destination
      if ($name -eq "config.json") {
        # Keep all values (including opaque ids and timestamps) intact except the daily backup destination.
        'const fs=require("fs"); const c=JSON.parse(fs.readFileSync(process.argv[2],"utf8")); if(c.settings) c.settings.backupFolder=null; fs.writeFileSync(process.argv[3],JSON.stringify(c,null,2));' | node - $from $destination
        if ($LASTEXITCODE -ne 0) { throw "テスト用設定を準備できません" }
      } else {
        Copy-Item -LiteralPath $from -Destination $destination -Force
      }
    }
  }
  Write-Host "普段のデータをコピーしました（元のファイルは変更していません）: $source"
}

$startInfo = New-Object System.Diagnostics.ProcessStartInfo
$startInfo.FileName = $Exe
$startInfo.UseShellExecute = $false
$startInfo.EnvironmentVariables["LIFE_LAUNCHER_TEST_PROFILE"] = $profilePath
$process = [System.Diagnostics.Process]::Start($startInfo)

Write-Host "テスト用の起動を始めました"
Write-Host "  プロファイル: $profilePath"
Write-Host "  データ: $dataDir"
Write-Host "  EXE: $Exe"
Write-Host "  プロセス ID: $($process.Id)"
Write-Host ""
Write-Host "終了するときは、タスクトレイのアイコンを右クリックして「終了」を選びます。"
