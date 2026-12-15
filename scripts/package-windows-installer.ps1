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
$BundleDir = Join-Path $RepoRoot "src-tauri\target\release\bundle\nsis"
$InstallerTarget = Join-Path $CandidateRoot "Life-Launcher-v$Version-windows-x64-setup.exe"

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
Assert-PathInsideRepo $InstallerTarget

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
  Invoke-NativeBuild { npm.cmd run tauri -- build --bundles nsis -- --locked }
  if ($LASTEXITCODE -ne 0) {
    throw "Tauri NSIS build failed with exit code $LASTEXITCODE"
  }
}

if (-not (Test-Path -LiteralPath $BundleDir)) {
  throw "NSIS bundle directory not found: $BundleDir"
}

# v1.8.0 E4 (adversarial review M-11): only an installer of this version (Tauri names it
# <product>_<version>_x64-setup.exe), never an older one left in the folder.
$Installers = @(Get-ChildItem -LiteralPath $BundleDir -Filter "*.exe" -File |
  Where-Object { $_.Name.Contains("_$($Version)_") } |
  Sort-Object LastWriteTime -Descending)

if ($Installers.Count -eq 0) {
  throw "NSIS installer of v$Version not found in: $BundleDir"
}

Write-Host "Created installer:"
Write-Host $Installers[0].FullName

New-Item -ItemType Directory -Force -Path $CandidateRoot | Out-Null
Copy-Item -LiteralPath $Installers[0].FullName -Destination $InstallerTarget -Force
Write-Host "Copied installer to:"
Write-Host $InstallerTarget
