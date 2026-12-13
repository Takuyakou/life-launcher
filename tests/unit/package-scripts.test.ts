import { expect, test } from "vitest";
import { readFileSync } from "node:fs";

// v1.6.7: Windows PowerShell 5.1 turned Tauri's normal stderr lines into errors when a script's
// output was redirected, and $ErrorActionPreference = "Stop" then stopped the packaging script while
// the build itself succeeded. Both packaging scripts run the build through Invoke-NativeBuild, which
// only lets the exit code decide. This guard keeps a bare build call from coming back.
const SCRIPTS = ["scripts/package-windows.ps1", "scripts/package-windows-installer.ps1"];

for (const path of SCRIPTS) {
  test(`${path} runs the Tauri build through Invoke-NativeBuild and checks its exit code`, () => {
    const source = readFileSync(path, "utf8");
    expect(source).toContain('$ErrorActionPreference = "Stop"');
    expect(source).toMatch(/function Invoke-NativeBuild\(\[scriptblock\]\$Command\) \{/);
    // Inside the helper: stderr becomes plain text, and the old preference comes back.
    expect(source).toContain('$ErrorActionPreference = "Continue"');
    expect(source).toContain("$ErrorActionPreference = $previousPreference");

    const buildLines = source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.includes("npm.cmd run tauri"));
    expect(buildLines.length).toBe(1);
    expect(buildLines[0]).toMatch(/^Invoke-NativeBuild \{ npm\.cmd run tauri -- build .+ \}$/);
    // v2.0.1 R3 (敵対的レビュー M-39): cargo builds exactly what Cargo.lock names.
    expect(buildLines[0]).toMatch(/ -- --locked \}$/);

    // The exit code still decides, right after the build.
    const lines = source.split(/\r?\n/).map((line) => line.trim());
    const buildIndex = lines.findIndex((line) => line.startsWith("Invoke-NativeBuild {"));
    expect(lines[buildIndex + 1]).toBe("if ($LASTEXITCODE -ne 0) {");
  });
}

// v1.6.7 R6: a sibling folder whose name continues the repo's ("…-dev2") must not pass as inside
// the repo, and a CARGO_TARGET_DIR elsewhere must not let stale files in src-tauri\target be packaged.
const GUARDED_SCRIPTS = [...SCRIPTS, "scripts/prepare-release-candidate.ps1"];

for (const path of GUARDED_SCRIPTS) {
  test(`${path} compares paths against the repo root with a trailing separator`, () => {
    const source = readFileSync(path, "utf8");
    expect(source).toContain("$fullPath = [System.IO.Path]::GetFullPath($Path).TrimEnd('\\')");
    expect(source).toContain(
      "$repo = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\\') + '\\'",
    );
  });
}

for (const path of SCRIPTS) {
  test(`${path} refuses to run when CARGO_TARGET_DIR is set`, () => {
    const lines = readFileSync(path, "utf8").split(/\r?\n/).map((line) => line.trim());
    expect(lines.some((line) => /^if \(\$env:CARGO_TARGET_DIR\) \{ throw ".+" \}$/.test(line))).toBe(
      true,
    );
  });
}

// v2.0.1 R3 (敵対的レビュー M-39 / L-18): CI builds what Cargo.lock names and keeps no token.
test("CI runs cargo with --locked and checks out without keeping a token", () => {
  // A Windows checkout can turn the line ends into CRLF; the checks read LF.
  const source = readFileSync(".github/workflows/ci.yml", "utf8").replace(/\r\n/g, "\n");
  const cargoRuns = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^- run: cargo (check|clippy|test)\b/.test(line));
  expect(cargoRuns).toHaveLength(3);
  for (const line of cargoRuns) expect(line).toContain(" --locked ");
  const checkouts = source.match(
    /uses: actions\/checkout@[^\n]*\n\s+with:\n\s+persist-credentials: false/g,
  );
  expect(checkouts?.length).toBe(source.match(/uses: actions\/checkout@/g)?.length);
});
