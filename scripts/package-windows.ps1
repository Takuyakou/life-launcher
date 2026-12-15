param(
  [switch]$SkipBuild,
  [string]$CandidateRoot
)

$ErrorActionPreference = "Stop"

# The build output is taken from src-tauri\target; a different target dir would package stale files.
if ($env:CARGO_TARGET_DIR) { throw "CARGO_TARGET_DIR is set. This script packages the build output in src-tauri\target; unset CARGO_TARGET_DIR and run it again." }

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Package = Get-Content -Raw (Join-Path $RepoRoot "package.json") | ConvertFrom-Json
$Version = $Package.version
if (-not $CandidateRoot) {
  $CandidateRoot = Join-Path $RepoRoot "release-candidate\v$Version"
}
$CandidateRoot = [System.IO.Path]::GetFullPath($CandidateRoot)
$ExeSource = Join-Path $RepoRoot "src-tauri\target\release\life-launcher.exe"
# v1.6.5: the standalone exe has no version in its name, so replacing it in the same place keeps
# shortcuts, a taskbar pin and autostart working. The installer and the ZIP keep their version.
$ExeTarget = Join-Path $CandidateRoot "Life-Launcher-windows-x64.exe"
$ZipPath = Join-Path $CandidateRoot "Life-Launcher-v$Version-windows-x64-portable.zip"
$PortableStage = Join-Path $CandidateRoot ".portable-stage"

# v1.6.7: Windows PowerShell 5.1 turns each line a native command writes to stderr into an error
# record when this script's own output is redirected (a tool or terminal that captures it, `2>&1`).
# With $ErrorActionPreference = "Stop" that stopped the script on Tauri's normal progress lines while
# the build itself went on and succeeded. Around the build only, those lines are shown as plain text
# and never stop the script: the build's exit code alone decides, as before.
function Invoke-NativeBuild([scriptblock]$Command) {
  $previousPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  # v1.8.0 E4 (adversarial review M-11): a build that never started (npm not found) must not pass
  # on an exit code left over from an earlier command.
  $global:LASTEXITCODE = 1
  try {
    & $Command 2>&1 | ForEach-Object { Write-Host "$_" }
  } finally {
    $ErrorActionPreference = $previousPreference
  }
}

function Assert-PlainPackageTree([string]$Path) {
  Assert-PathInsideRepo $Path
  foreach ($child in Get-ChildItem -LiteralPath $Path -Force -ErrorAction Stop) {
    if ($child.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw "Reparse point in staging tree" }
    if ($child.PSIsContainer) { Assert-PlainPackageTree $child.FullName }
  }
}

function Assert-PathInsideRepo([string]$Path) {
  $fullPath = [System.IO.Path]::GetFullPath($Path).TrimEnd('\')
  $repo = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\') + '\'
  if (-not $fullPath.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to touch path outside repo: $fullPath"
  }
  $current = $fullPath
  while ($current -and $current.StartsWith($repo, [System.StringComparison]::OrdinalIgnoreCase)) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
      if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw "Refusing to package through a reparse point: $current"
      }
    }
    $current = [System.IO.Path]::GetDirectoryName($current)
  }
}

Assert-PathInsideRepo $CandidateRoot
Assert-PathInsideRepo $ExeTarget
Assert-PathInsideRepo $ZipPath
Assert-PathInsideRepo $PortableStage

Set-Location $RepoRoot

$ReleaseRustFlags = [string[]]@(
  "--remap-path-prefix=$env:USERPROFILE=<USERPROFILE>",
  "--remap-path-prefix=$RepoRoot=<SOURCE_ROOT>"
)
if ($env:CARGO_HOME) {
  $ReleaseRustFlags += "--remap-path-prefix=$env:CARGO_HOME=<CARGO_HOME>"
}
if ($env:RUSTUP_HOME) {
  $ReleaseRustFlags += "--remap-path-prefix=$env:RUSTUP_HOME=<RUSTUP_HOME>"
}
if ($env:CARGO_TARGET_DIR) {
  $ReleaseRustFlags += "--remap-path-prefix=$env:CARGO_TARGET_DIR=<CARGO_TARGET_DIR>"
}
$env:CARGO_ENCODED_RUSTFLAGS = $ReleaseRustFlags -join [char]0x1f

$CargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if (Test-Path (Join-Path $CargoBin "cargo.exe")) {
  $env:Path = "$CargoBin;$env:Path"
}

if (-not $SkipBuild) {
  # v2.0.1 R3 (adversarial review M-39): cargo builds exactly what Cargo.lock names.
  Invoke-NativeBuild { npm.cmd run tauri -- build --no-bundle -- --locked }
  if ($LASTEXITCODE -ne 0) {
    throw "Tauri standalone build failed with exit code $LASTEXITCODE"
  }
}

if (-not (Test-Path -LiteralPath $ExeSource)) {
  throw "Built exe not found: $ExeSource"
}

New-Item -ItemType Directory -Force -Path $CandidateRoot | Out-Null
if (Test-Path -LiteralPath $ExeTarget) {
  Remove-Item -LiteralPath $ExeTarget -Force
}
if (Test-Path -LiteralPath $ZipPath) {
  Remove-Item -LiteralPath $ZipPath -Force
}
if (Test-Path -LiteralPath $PortableStage) {
  Assert-PlainPackageTree $PortableStage
  Remove-Item -LiteralPath $PortableStage -Recurse -Force
}

New-Item -ItemType Directory -Force -Path $PortableStage | Out-Null
Copy-Item -LiteralPath $ExeSource -Destination $ExeTarget -Force
Copy-Item -LiteralPath $ExeTarget -Destination (Join-Path $PortableStage (Split-Path $ExeTarget -Leaf)) -Force

$PortableReadme = @"
Life Launcher v$Version - Portable ZIP

1. Extract this ZIP to a folder.
2. Run Life-Launcher-windows-x64.exe.

Microsoft Edge WebView2 Runtime is required. User data is stored outside this folder
under %APPDATA%\life-launcher. This package does not contain user data.
"@
Set-Content -LiteralPath (Join-Path $PortableStage "README.txt") -Value $PortableReadme -Encoding UTF8
# v1.8.0 E4 (M-11): not Compress-Archive -Path, which reads [ ] in a folder name as a pattern.
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($PortableStage, $ZipPath)
Assert-PlainPackageTree $PortableStage
Remove-Item -LiteralPath $PortableStage -Recurse -Force

Write-Host "Created standalone executable:"
Write-Host $ExeTarget
Write-Host "Created portable ZIP:"
Write-Host $ZipPath
