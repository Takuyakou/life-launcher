import { expect, test } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

test("exact artifact permissions retain content and unknown-path checks", () => {
  // V165 PR 2: this ran under Playwright's test.info().outputPath(); the unit layer only needs a
  // throwaway directory of its own.
  const parent = resolve(tmpdir());
  const root = mkdtempSync(join(parent, "life-launcher-p72-safety-"));
  try {
    mkdirSync(join(root, "scripts"));
    copyFileSync("scripts/check-public-safety.mjs", join(root, "scripts/check-public-safety.mjs"));
    copyFileSync("scripts/public-safety-rules.mjs", join(root, "scripts/public-safety-rules.mjs"));
    copyFileSync(
      "scripts/public-safety-private-terms.mjs",
      join(root, "scripts/public-safety-private-terms.mjs"),
    );
    const directory = join(root, "docs/archive/phases/phase7.2/screenshots/baseline");
    mkdirSync(directory, { recursive: true });
    const allowed = join(directory, "timer-1440.json");
    // V165 PR 4a: the scan needs a private word list; a synthetic one, kept away from any real
    // list in the home folder.
    const run = () => spawnSync(process.execPath, ["scripts/check-public-safety.mjs"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PUBLIC_SAFETY_PRIVATE_TERMS: `synthetic-${process.pid}-${Date.now().toString(36)}`,
        PUBLIC_SAFETY_PRIVATE_TERMS_FILE: join(root, "no-such-list.txt"),
      },
    });
    writeFileSync(allowed, '{"synthetic":true}\n');
    expect(run().status).toBe(0);
    const auditDirectory = join(root, "docs/archive/phases/phase8.2");
    mkdirSync(auditDirectory, { recursive: true });
    const audit = join(auditDirectory, "00-baseline-audit.md");
    writeFileSync(audit, "# Synthetic public audit\n");
    expect(run().status).toBe(0);
    const unknown = join(directory, "unreviewed.json");
    writeFileSync(unknown, "{}");
    const rejectedPath = run();
    expect(rejectedPath.status).toBe(1);
    expect(rejectedPath.stderr).toContain("internal report or historical artifact is prohibited");
    rmSync(unknown);
    const syntheticCases = [
      { value: "gh" + "p_" + "a".repeat(24), reason: "token-like value" },
      { value: "C:" + "\\" + ["Users", "Synthetic", "file.txt"].join("\\"), reason: "Windows user profile path" },
    ];
    const targets = [
      { path: allowed, relative: "docs/archive/phases/phase7.2/screenshots/baseline/timer-1440.json" },
      { path: audit, relative: "docs/archive/phases/phase8.2/00-baseline-audit.md" },
    ];
    // Swap the payloads to cover both detectors on both paths in two CLI runs.
    for (const cases of [syntheticCases, [...syntheticCases].reverse()]) {
      for (const [index, target] of targets.entries()) {
        writeFileSync(target.path, cases[index].value);
      }
      const rejectedBody = run();
      expect(rejectedBody.status).toBe(1);
      for (const [index, target] of targets.entries()) {
        expect(rejectedBody.stderr).toContain(`${target.relative}: ${cases[index].reason}`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // v1.6.6: five runs of the checker as child processes. About 1.5 s on a normal machine, but 8.2 s
  // on a slow GitHub runner (2026-12-08, the whole unit suite took 22.9 s instead of 4.0 s), which
  // missed Vitest's default 5 s. The checks are the same; only the time it may take is longer.
}, 30_000);
